const EVENT_TYPES = new Set(["page_view", "form_view", "form_submit"]);
const MAX_AGE_DAYS = 90;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

function sessionId(value) {
  return typeof value === "string" && /^[a-f0-9-]{20,64}$/i.test(value) ? value : null;
}

function cookieSession(request) {
  const value = request.headers.get("cookie")?.match(/(?:^|;\s*)ne_sid=([a-f0-9-]{20,64})/i)?.[1];
  return sessionId(value);
}

function safePath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 180) return "/";
  return value.replace(/[?#\u0000-\u001f]/g, "").replace(/\/{2,}/g, "/");
}

function safeSource(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    return url.hostname.slice(0, 120);
  } catch {
    return value.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 80) || null;
  }
}

async function parseBody(request) {
  const raw = await request.text();
  if (raw.length > 5000) throw new Error("too_large");
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { throw new Error("invalid_json"); }
}

async function saveEvent(db, event, path, sid, source = null) {
  await db.prepare(
    "INSERT INTO analytics_events (event_type, session_id, site_path, source) VALUES (?, ?, ?, ?)"
  ).bind(event, sid, safePath(path), safeSource(source)).run();
}

function botKeyForPath(path, routeMap) {
  const group = routeMap[path];
  if (!group || !/^BOT_[A-Z0-9_]+$/.test(group)) return null;
  return group;
}

async function track(request, env) {
  if (request.method !== "POST") return json({ ok: false }, 405);
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ ok: false }, 403);
  if (!env.DB) return json({ ok: false, error: "analytics_not_configured" }, 503);
  let body;
  try { body = await parseBody(request); } catch { return json({ ok: false }, 400); }
  if (!EVENT_TYPES.has(body.event) || !sessionId(body.sessionId)) return json({ ok: false }, 400);
  try {
    await saveEvent(env.DB, body.event, body.path, body.sessionId, body.referrer);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch {
    return json({ ok: false, error: "storage_error" }, 503);
  }
}

async function order(request, env) {
  if (request.method !== "POST") return json({ ok: false, description: "Method not allowed" }, 405);
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ ok: false, description: "Origin rejected" }, 403);
  if (!env.DB || !env.ALLOWED_CHAT_IDS || !env.ASSETS) return json({ ok: false, description: "Order service not configured" }, 503);

  let body;
  try { body = await parseBody(request); } catch { return json({ ok: false, description: "Invalid request" }, 400); }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const chatId = String(body.chat_id || body.chatId || "").trim();
  const sid = sessionId(body.sessionId) || cookieSession(request);
  if (text.length < 12 || text.length > 3500 || !/^[-0-9]{3,24}$/.test(chatId) || !sid) return json({ ok: false, description: "Invalid order" }, 400);

  const allowedChats = env.ALLOWED_CHAT_IDS.split(",").map((item) => item.trim()).filter(Boolean);
  if (!allowedChats.includes(chatId)) return json({ ok: false, description: "Order destination rejected" }, 403);
  let routes;
  try {
    const routeResponse = await env.ASSETS.fetch(new Request(new URL("/analytics-bot-routes.json", request.url)));
    routes = await routeResponse.json();
  } catch { return json({ ok: false, description: "Order service not configured" }, 503); }
  const pathname = new URL(request.url).searchParams.get("page") || "/";
  const botKey = botKeyForPath(safePath(pathname), routes);
  const token = botKey && env[botKey];
  if (!token) return json({ ok: false, description: "Order service not configured for this page" }, 503);

  try {
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM analytics_events WHERE event_type='order_attempt' AND session_id=? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')").bind(sid).first();
    if ((recent?.n || 0) >= 3) return json({ ok: false, description: "Too many attempts. Try again later." }, 429);
    await saveEvent(env.DB, "order_attempt", pathname, sid);
    const telegram = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: body.parse_mode === "Markdown" ? "Markdown" : undefined, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await telegram.json().catch(() => null);
    if (!telegram.ok || !result?.ok) return json({ ok: false, description: "Order delivery failed" }, 502);
    if (sid) {
      try { await saveEvent(env.DB, "order_confirmed", pathname, sid); } catch { /* Keep the successfully delivered order successful. */ }
    }
    return json({ ok: true, result: { message_id: result.result?.message_id } });
  } catch {
    return json({ ok: false, description: "Order delivery failed" }, 502);
  }
}

function authorized(request, env) {
  const key = env.ANALYTICS_ADMIN_TOKEN;
  return typeof key === "string" && key.length >= 24 && request.headers.get("authorization") === `Bearer ${key}`;
}

async function analytics(request, env) {
  if (request.method !== "GET") return json({ ok: false }, 405);
  if (!authorized(request, env)) return json({ ok: false }, 401);
  if (!env.DB) return json({ ok: false, error: "analytics_not_configured" }, 503);
  const rawDays = Number(new URL(request.url).searchParams.get("days") || 7);
  const days = Number.isInteger(rawDays) ? Math.max(1, Math.min(MAX_AGE_DAYS, rawDays)) : 7;
  const since = new Date(Date.now() - days * 86400000).toISOString();
  try {
    const [totals, pages, sites] = await Promise.all([
      env.DB.prepare(`SELECT
        COUNT(CASE WHEN event_type='page_view' THEN 1 END) AS page_views,
        COUNT(DISTINCT CASE WHEN event_type='page_view' THEN session_id END) AS visitors,
        COUNT(CASE WHEN event_type='form_view' THEN 1 END) AS form_views,
        COUNT(CASE WHEN event_type='form_submit' THEN 1 END) AS form_submits,
        COUNT(CASE WHEN event_type='order_confirmed' THEN 1 END) AS orders
        FROM analytics_events WHERE created_at >= ?`).bind(since).first(),
      env.DB.prepare(`SELECT site_path,
        COUNT(CASE WHEN event_type='page_view' THEN 1 END) AS page_views,
        COUNT(DISTINCT CASE WHEN event_type='page_view' THEN session_id END) AS visitors,
        COUNT(CASE WHEN event_type='form_view' THEN 1 END) AS form_views,
        COUNT(CASE WHEN event_type='form_submit' THEN 1 END) AS form_submits,
        COUNT(CASE WHEN event_type='order_confirmed' THEN 1 END) AS orders
        FROM analytics_events WHERE created_at >= ? GROUP BY site_path ORDER BY page_views DESC LIMIT 25`).bind(since).all(),
      env.DB.prepare(`SELECT
        CASE WHEN site_path='/' THEN 'other' ELSE substr(site_path, 2, instr(substr(site_path, 2) || '/', '/') - 1) END AS site_key,
        COUNT(CASE WHEN event_type='page_view' THEN 1 END) AS page_views,
        COUNT(DISTINCT CASE WHEN event_type='page_view' THEN session_id END) AS visitors,
        COUNT(CASE WHEN event_type='form_view' THEN 1 END) AS form_views,
        COUNT(CASE WHEN event_type='form_submit' THEN 1 END) AS form_submits,
        COUNT(CASE WHEN event_type='order_confirmed' THEN 1 END) AS orders
        FROM analytics_events WHERE created_at >= ? GROUP BY site_key ORDER BY visitors DESC, page_views DESC LIMIT 25`).bind(since).all(),
    ]);
    return json({ ok: true, days, totals, pages: pages.results || [], sites: sites.results || [] });
  } catch {
    return json({ ok: false, error: "storage_error" }, 503);
  }
}

function trackerScript() {
  return `<script defer src="/analytics.js"></script>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/track") return track(request, env);
    if (url.pathname === "/api/order") return order(request, env);
    if (url.pathname === "/api/analytics") return analytics(request, env);
    if (!env.ASSETS) return json({ ok: false }, 503);
  const response = await env.ASSETS.fetch(request);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("text/html") || url.pathname.startsWith("/analytics")) return response;
    const headers = new Headers(response.headers);
    headers.append("set-cookie", `ne_sid=${cookieSession(request) || crypto.randomUUID()}; Path=/; Max-Age=86400; Secure; SameSite=Lax`);
    return new HTMLRewriter().on("head", {
      element(element) {
        element.append(trackerScript(), { html: true });
      },
    }).transform(new Response(response.body, { status: response.status, statusText: response.statusText, headers }));
  },
};
