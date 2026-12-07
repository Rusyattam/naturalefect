const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = __dirname;
const port = Number(process.env.PORT || 3000);
const chatId = process.env.TELEGRAM_CHAT_ID;
const token = process.env.TELEGRAM_BOT_TOKEN;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const compressible = new Set(['.html', '.css', '.js', '.svg']);

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/orders') {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method_not_allowed' });
    if (!token || !chatId) return send(res, 503, { ok: false, error: 'server_not_configured' });

    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 8192) {
        return send(res, 413, { ok: false, error: 'request_too_large' });
      }
    }

    let order;
    try {
      order = JSON.parse(raw);
    } catch {
      return send(res, 400, { ok: false, error: 'invalid_json' });
    }

    const name = String(order.name || '').trim().slice(0, 100);
    const phone = String(order.phone || '').trim().slice(0, 40);
    const age = String(order.age || '').trim().slice(0, 3);
    const city = String(order.city || '').trim().slice(0, 100);
    const line = String(order.line || '').replace(/[^\w.-]/g, '').slice(0, 20);
    if (!name || !phone) return send(res, 400, { ok: false, error: 'name_and_phone_required' });

    const message = [
      '🚀 Новая заявка: A9',
      line && `📍 Линия: ${line}`,
      `👤 Имя: ${name}`,
      age && `🎂 Возраст: ${age}`,
      city && `🏙️ Город: ${city}`,
      `📞 Телефон: ${phone}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: message }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) return send(res, 502, { ok: false, error: 'telegram_send_failed' });
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 502, { ok: false, error: 'telegram_unavailable' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, { ok: false });
  }

  const target = path.resolve(root, `.${pathname}`);
  if (target !== root && !target.startsWith(root + path.sep)) return send(res, 403, { ok: false });

  let file = target;
  try {
    const stat = await fs.promises.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
    const data = await fs.promises.readFile(file);
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    };

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (compressible.has(ext) && data.length > 1024 && /\bgzip\b/i.test(acceptEncoding)) {
      const gz = await new Promise((resolve, reject) =>
        zlib.gzip(data, (err, out) => (err ? reject(err) : resolve(out)))
      );
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      return res.end(req.method === 'HEAD' ? undefined : gz);
    }

    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    return send(res, 404, { ok: false, error: 'not_found' });
  }
});

server.listen(port, () => console.log(`A9 listening on port ${port}; order chat: ${chatId || 'not configured'}`));
