// Where the Discord bot comes in. It speaks for any player who has linked their character, so it must show its key on every request.
import crypto from 'node:crypto';
import { BridgeError } from './bridge.js';
import { drawJourney } from './minimap.js';
import { tradeOf } from './trade.js';

export function botDoor({ caravan, getWorld, key }) {
  const want = crypto.createHash('sha256').update(`Bearer ${key}`).digest();
  const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  const refuse = (res, e) => { if (e instanceof BridgeError) return send(res, 409, { error: e.message, code: e.code }); console.error('discord bot:', e); return send(res, 500, { error: 'internal error', code: 'internal' }); };
  return (req, res, url) => {
    if (!crypto.timingSafeEqual(want, crypto.createHash('sha256').update(req.headers.authorization ?? '').digest())) return send(res, 401, { error: 'bad key', code: 'bad_key' });
    const what = url.pathname.slice('/api/caravan/'.length), map = /^map\/(\d{1,12})\.png$/.exec(what);
    if (req.method === 'GET') {
      try {
        if (what === 'state') return send(res, 200, caravan.state(Number(url.searchParams.get('since')) || 0));
        if (map) { const w = getWorld(), s = tradeOf(w).shipments.get(Number(map[1])); return s ? send(res, 200, drawJourney(w, s), 'image/png') : send(res, 404, { error: 'that journey is over', code: 'unknown' }); }
        if (what === 'profile') return send(res, 200, caravan.profile(url.searchParams.get('who')));
        if (what === 'mine') return send(res, 200, caravan.viewFor(url.searchParams.get('user')));
      } catch (e) { return refuse(res, e); }
      return send(res, 404, { error: 'not found', code: 'unknown' });
    }
    if (req.method !== 'POST' || what !== 'do') return send(res, 404, { error: 'not found', code: 'unknown' });
    const parts = []; let size = 0; req.on('data', (d) => { size += d.length; if (size <= 16384) parts.push(d); });
    req.on('end', () => {
      try { // { user, do: { type, … } }
        let b = null; try { b = size <= 16384 ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null; } catch { /* below */ } if (!b || typeof b !== 'object') throw new BridgeError('bad_request', 'bad JSON');
        send(res, 200, b.do?.type === 'link' ? caravan.link(b.user, b.do.code) : caravan.actFor(b.user, b.do));
      } catch (e) { refuse(res, e); }
    });
  };
}
