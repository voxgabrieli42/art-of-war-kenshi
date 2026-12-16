// The live map for the public: a page that draws it, and the few read-only answers it needs.
// It never passes on orders, chat, characters or keys: only GET of the map and the season, from the map API on this machine.
// Usage: PORT=4045 MAP=http://127.0.0.1:4043 node public-map/server.mjs      (then e.g. cloudflared tunnel --url http://localhost:4045)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), PORT = Number(process.env.PORT || 4045), HOST = process.env.HOST || '127.0.0.1', MAP = process.env.MAP || 'http://127.0.0.1:4043';
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" };

// What the public sees of the map: everything the API already shows to anyone, but players only as numbers.
const publicMap = (m) => ({ ...m, events: (m.events ?? []).slice(0, 40), players: undefined, playersOnline: (m.players ?? []).filter((p) => p.online).length, playersTotal: (m.players ?? []).length });
const cache = new Map(); // path -> { at, status, body }
async function upstream(p, shape) {
  const hit = cache.get(p); if (hit && Date.now() - hit.at < 3000) return hit;
  try {
    const r = await fetch(MAP + p, { signal: AbortSignal.timeout(8000) }); const text = await r.text();
    const out = { at: Date.now(), status: r.ok ? 200 : 502, body: r.ok ? JSON.stringify(shape(JSON.parse(text))) : JSON.stringify({ error: 'the war server answered ' + r.status }) };
    cache.set(p, out); return out;
  } catch { return { at: Date.now(), status: 502, body: JSON.stringify({ error: 'the war server is not answering' }) }; }
}

async function answer(req, res) {
  const send = (code, type, body, more = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...SAFE, ...more }); res.end(req.method === 'HEAD' ? undefined : body); };
  let url; try { url = new URL(req.url, 'http://x'); } catch { return send(400, 'text/plain', 'bad address'); } // e.g. "GET //[": new URL throws
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'only reading', { allow: 'GET, HEAD' });
  const f = FILES[url.pathname]; if (f) return send(200, f[1], fs.readFileSync(path.join(here, f[0])));
  if (url.pathname === '/api/map') { const r = await upstream('/v1/map?events=40', publicMap); return send(r.status, 'application/json', r.body); }
  if (url.pathname === '/api/season') { const r = await upstream('/v1/season', (s) => s); return send(r.status, 'application/json', r.body); }
  send(404, 'text/plain', 'not here');
}

// A rejected promise here would end the process (Node 15+), and with it the public map: every failure becomes a 500.
http.createServer((req, res) => answer(req, res).catch((e) => {
  console.error('public map:', e?.message ?? e);
  if (!res.headersSent) { res.writeHead(500, { 'content-type': 'text/plain', ...SAFE }); res.end('something broke'); } else res.destroy();
})).listen(PORT, HOST, () => console.log(`public map on http://${HOST}:${PORT} (reads ${MAP})`));
