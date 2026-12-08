// The little of Discord that this bot needs: requests that respect its limits, and the connection over which commands and buttons arrive.
import WebSocket from 'ws';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export class DiscordError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

export class Rest {
  constructor({ token, api = 'https://discord.com/api/v10' }) { this.token = token; this.api = api; this.until = new Map(); this.all = 0; }
  // files: [{ name, data }]. Waits when Discord says so, and tries again when Discord has a bad moment.
  async call(method, path, body = null, files = []) {
    const bucket = path.split('?')[0].replace(/\/messages\/\d+/, '/messages').replace(/(webhooks|interactions)\/(\d+)\/.*/, '$1/$2');
    for (let n = 0; ; n++) {
      const pause = Math.max(this.all, this.until.get(bucket) ?? 0) - Date.now(); if (pause > 0) await wait(pause);
      const headers = { 'user-agent': 'DiscordBot (crimson-caravan, 1.0)' }; if (!path.startsWith('/interactions/') && !path.startsWith('/webhooks/')) headers.authorization = `Bot ${this.token}`;
      let data; if (files.length) { data = new FormData(); data.append('payload_json', JSON.stringify(body)); files.forEach((f, i) => data.append(`files[${i}]`, new Blob([f.data], { type: 'image/png' }), f.name)); } else if (body != null) { headers['content-type'] = 'application/json'; data = JSON.stringify(body); }
      let r; try { r = await fetch(this.api + path, { method, headers, body: data, signal: AbortSignal.timeout(15000) }); } catch (e) { if (n >= 3 || path.startsWith('/interactions/')) throw e; await wait(1000 * 2 ** n); continue; }
      if (r.headers.get('x-ratelimit-remaining') === '0') this.until.set(bucket, Date.now() + Number(r.headers.get('x-ratelimit-reset-after') ?? 1) * 1000);
      const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* an error page */ }
      if (r.status === 429 && n < 6) { const until = Date.now() + Math.min(60, Number(j?.retry_after ?? 1)) * 1000 + 50; if (j?.global) this.all = until; else this.until.set(bucket, until); continue; }
      if (r.status >= 500 && n < 3) { await wait(1000 * 2 ** n); continue; }
      if (!r.ok) throw new DiscordError(r.status, j?.code ?? 0, `Discord refused ${method} ${bucket}: ${r.status} ${j?.message ?? ''}`);
      return j;
    }
  }
}

// Calls on(event, data). Comes back by itself after a lost connection, and gives up only when Discord will never let it in.
export class Gateway {
  constructor({ token, url, on, log = console.log, retry = 1000 }) { Object.assign(this, { token, url, on, log, retry }); this.seq = null; this.session = null; this.resume = null; this.closed = false; this.fails = 0; }
  start() {
    const ws = this.ws = new WebSocket(`${this.resume ?? this.url}/?v=10&encoding=json`); let beat = null, heard = true; const send = (op, d) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ op, d })); };
    const pulse = () => { if (!heard) return ws.terminate(); heard = false; send(1, this.seq); };
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; } if (m.s != null) this.seq = m.s;
      if (m.op === 10) { beat = setTimeout(() => { pulse(); beat = setInterval(pulse, m.d.heartbeat_interval); }, m.d.heartbeat_interval * Math.random()); if (this.session) send(6, { token: this.token, session_id: this.session, seq: this.seq }); else send(2, { token: this.token, intents: 0, properties: { os: 'linux', browser: 'crimson-caravan', device: 'crimson-caravan' }, presence: { status: 'online', afk: false, since: null, activities: [{ name: 'the roads', type: 3 }] } }); }
      else if (m.op === 11) heard = true; else if (m.op === 1) send(1, this.seq); else if (m.op === 7) ws.close(4000); else if (m.op === 9) { if (!m.d) this.session = this.resume = this.seq = null; setTimeout(() => ws.close(4000), this.retry); }
      else if (m.op === 0) { if (m.t === 'READY') { this.session = m.d.session_id; this.resume = m.d.resume_gateway_url; this.fails = 0; } if (m.t === 'RESUMED') this.fails = 0; Promise.resolve().then(() => this.on(m.t, m.d)).catch((e) => this.log(`${m.t}: ${e.message}`)); }
    });
    ws.on('error', (e) => this.log(`gateway: ${e.message}`));
    ws.on('close', (code) => {
      clearInterval(beat); if (this.closed) return;
      if ([4004, 4010, 4011, 4012, 4013, 4014].includes(code)) { this.closed = true; this.log(`gateway: Discord refuses the bot (${code}${code === 4004 ? ', the token is wrong' : ''})`); this.on('REFUSED', { code }); return; }
      if ([4007, 4009].includes(code)) this.session = this.resume = this.seq = null;
      setTimeout(() => { if (!this.closed) this.start(); }, Math.min(60000, this.retry * 2 ** this.fails++));
    });
    return this;
  }
  stop() { this.closed = true; this.ws?.close(1000); }
}
