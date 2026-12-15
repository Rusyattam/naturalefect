import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = execFileSync("rg", ["-l", "api\\.telegram\\.org", root, "-g", "*.html"], { encoding: "utf8" })
  .trim().split(/\r?\n/).filter(Boolean);
const entries = [];
for (const file of files) {
  const source = await readFile(file, "utf8");
  const tokens = [...source.matchAll(/\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g)].map((m) => m[0]);
  entries.push({ file, source, tokens: [...new Set(tokens)] });
}

const tokenHashes = [...new Set(entries.flatMap((entry) => entry.tokens))]
  .map((token) => [createHash("sha256").update(token).digest("hex"), token])
  .sort(([a], [b]) => a.localeCompare(b));
const keyByToken = new Map(tokenHashes.map(([, token], index) => [token, `BOT_${String.fromCharCode(65 + index)}`]));
const routes = {};

for (const entry of entries) {
  const rel = relative(root, entry.file).split(sep).join("/");
  const path = `/${rel.replace(/\/index\.html$/, "")}`;
  const route = path.endsWith("/") ? path.slice(0, -1) : path;
  const group = entry.tokens[0] && keyByToken.get(entry.tokens[0]);
  if (group) {
    routes[route || "/"] = group;
    routes[`${route || ""}/`] = group;
  }

  let output = entry.source
    .replace(/`https:\/\/api\.telegram\.org\/bot\$\{[^}]+\}\/sendMessage`/g, "`/api/order?page=${encodeURIComponent(location.pathname)}`")
    .replace(/(['"])https:\/\/api\.telegram\.org\/bot\1\s*\+\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?\s*\+\s*(['"])\/sendMessage\2/g, "'/api/order?page=' + encodeURIComponent(location.pathname)")
    .replace(/\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g, "");
  if (output === entry.source) throw new Error(`No change produced for ${rel}`);
  await writeFile(entry.file, output, "utf8");
}

await writeFile(resolve(root, "analytics-bot-routes.json"), `${JSON.stringify(routes, null, 2)}\n`, "utf8");
console.log(`Updated ${entries.length} pages; removed ${tokenHashes.length} distinct exposed token values; wrote route map for ${Object.keys(routes).length} page paths.`);
const missing = entries.filter((entry) => !entry.tokens.length).map((entry) => relative(root, entry.file).split(sep).join("/"));
if (missing.length) console.log(`Pages requiring a bot route review: ${missing.join(", ")}`);
