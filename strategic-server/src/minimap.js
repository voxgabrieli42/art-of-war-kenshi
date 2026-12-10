// A small picture of one journey for the Discord channel: the land, the road, and where the hiver is now. Draws its own PNG.
import zlib from 'node:zlib';
import { FONT } from './font.js';
import { lengthOf, progress, whereIs } from './trade.js';

const W = 1040, H = 600, BAR = 52, Z = 2; // Z: how many pixels a dot of a letter takes
const glyphs = zlib.inflateSync(Buffer.from(FONT.data, 'base64')), starts = []; FONT.widths.reduce((at, w) => { starts.push(at); return at + w * FONT.height; }, 0);
const dot = (i) => (i % 2 ? glyphs[i >> 1] & 15 : glyphs[i >> 1] >> 4) / 15;
const RED = [226, 34, 34], DARK = [14, 12, 14], WHITE = [255, 255, 255], GOLD = [255, 196, 60];

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(raw, { level: 6 })), part('IEND', Buffer.alloc(0))]);
}
const colour = (h, s, l) => [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });

class Picture {
  px = Buffer.alloc(W * H * 3);
  put(x, y, c, a = 1) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return; const i = (y * W + x) * 3; for (let k = 0; k < 3; k++) this.px[i + k] += (c[k] - this.px[i + k]) * a; }
  box(x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.put(i, j, c); }
  disc(x, y, r, c, a = 1) { for (let j = Math.floor(y - r - 1); j <= y + r + 1; j++) for (let i = Math.floor(x - r - 1); i <= x + r + 1; i++) this.put(i, j, c, a * Math.max(0, Math.min(1, r + 0.5 - Math.hypot(i - x, j - y)))); }
  line(x0, y0, x1, y1, r, c, gap = r) { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / gap)); for (let i = 0; i <= n; i++) this.disc(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r, c); }
  width(t) { return [...t].reduce((a, c) => a + (FONT.widths[c.charCodeAt(0) - 32] ?? 6), 0) * Z; }
  write(t, x, y, c) {
    for (const [dx, dy, ink] of [[-2, 0, DARK], [2, 0, DARK], [0, -2, DARK], [0, 2, DARK], [0, 0, c]]) { // a dark edge first, then the letters
      let at = Math.round(x) + dx;
      for (const ch of t) {
        const k = ch.charCodeAt(0) - 32, gw = FONT.widths[k]; if (gw == null) { at += 6 * Z; continue; }
        for (let j = 0; j < FONT.height * Z; j++) for (let i = 0; i < gw * Z; i++) this.put(at + i, Math.round(y) + dy + j, ink, dot(starts[k] + (j / Z | 0) * gw + (i / Z | 0)));
        at += gw * Z;
      }
    }
  }
}

export function drawJourney(w, s) {
  const p = new Picture(), mh = H - BAR, all = [...new Set(s.legs.flatMap((l) => l.path))].map((id) => w.sites[id]), lo = (k) => Math.min(...all.map((q) => q[k])), hi = (k) => Math.max(...all.map((q) => q[k])), cx = (lo('x') + hi('x')) / 2, cy = (lo('y') + hi('y')) / 2;
  const unit = Math.max((hi('x') - lo('x') + 140) / W, (hi('y') - lo('y') + 110) / mh), X = (q) => (q.x - cx) / unit + W / 2, Y = (q) => (q.y - cy) / unit + mh / 2;
  // the land: every spot belongs to the nearest place
  const near = w.sites.filter((q) => Math.abs(X(q) - W / 2) < W && Math.abs(Y(q) - mh / 2) < mh * 1.5), B = 4, cols = W / B, land = [];
  for (let j = 0; j < mh; j += B) for (let i = 0; i < W; i += B) { let best = null, bd = Infinity; const x = (i - W / 2) * unit + cx, y = (j - mh / 2) * unit + cy; for (const q of near) { const d = (q.x - x) ** 2 + (q.y - y) ** 2; if (d < bd) { bd = d; best = q; } } land.push(best.owner); }
  land.forEach((o, k) => { const edge = (k % cols && land[k - 1] !== o) || (k >= cols && land[k - cols] !== o), c = o == null ? [58, 50, 42] : colour((o * 137.508) % 360, 0.28, 0.27); p.box((k % cols) * B, Math.floor(k / cols) * B, B, B, edge ? c.map((v) => v + 45) : c); });

  const l = s.legs[s.leg], me = whereIs(w, s);
  for (let k = 0; k < l.path.length - 1; k++) { const a = w.sites[l.path[k]], b = w.sites[l.path[k + 1]]; p.line(X(a), Y(a), X(b), Y(b), 4.5, DARK); p.line(X(a), Y(a), X(b), Y(b), 2.6, [222, 190, 168], 14); if (k < s.at) p.line(X(a), Y(a), X(b), Y(b), 3.4, RED); }
  p.line(X(w.sites[l.path[s.at]]), Y(w.sites[l.path[s.at]]), X(me), Y(me), 3.4, RED);
  for (const q of near) { p.disc(X(q), Y(q), 4, DARK); p.disc(X(q), Y(q), 2.6, [190, 184, 172]); }
  for (const i of s.incidents) { const q = w.sites[i.site], x = X(q), y = Y(q) - 18; for (const d of [-1, 1]) p.line(x - 7, y - 7 * d, x + 7, y + 7 * d, 2.6, i.won ? WHITE : GOLD); } // where he was attacked; gold: robbed
  const named = [...s.legs[0].rest.map((i) => [w.sites[s.legs[0].path[i]], [240, 205, 120]]), [w.sites[s.legs[0].from], WHITE], [w.sites[s.legs[0].to], WHITE]];
  for (const [q, c] of named) { const x = X(q), y = Y(q), tw = p.width(q.name), th = FONT.height * Z; p.disc(x, y, 10, DARK); p.disc(x, y, 7, c); p.write(q.name, Math.max(6, Math.min(W - tw - 6, x - tw / 2)), y + 14 + th > mh ? y - 16 - th : y + 12, c); }
  const x = X(me), y = Y(me); for (let r = 28; r > 14; r -= 3) p.disc(x, y, r, [255, 40, 40], 0.14); // the hiver: a red head with antennae
  for (const d of [-1, 1]) p.line(x + 5 * d, y - 9, x + 11 * d, y - 21, 1.8, RED);
  p.disc(x, y, 14, DARK); p.disc(x, y, 12, RED); for (const d of [-1, 1]) p.disc(x + 4.5 * d, y - 2, 2.4, [255, 238, 205]);

  // how far along he is; the white mark is the far end
  p.box(0, mh, W, BAR, [17, 14, 16]); const by = mh + BAR / 2, x0 = 28, len = W - 56, far = s.legs.map((g) => g.path.slice(1).reduce((d, id, i) => d + lengthOf(w, g.path[i], id), 0)), at = x0 + len * progress(w, s), half = x0 + (len * far[0]) / (far[0] + far[1]);
  p.line(x0, by, x0 + len, by, 7, [58, 44, 46]); p.line(x0, by, at, by, 7, RED); p.line(half, by - 13, half, by + 13, 2, WHITE); p.disc(at, by, 12, WHITE); p.disc(at, by, 8, RED);
  return png(W, H, p.px);
}
