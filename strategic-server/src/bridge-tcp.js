// TCP transport for the bridge: newline-delimited JSON, one message per line.
// Defensive on purpose: lines are length-limited, bad JSON is counted, slow readers are dropped.
import net from 'node:net';
import { MAX_LINE } from './bridge.js';

export function startBridgeServer(bridge, { host = '127.0.0.1', port = 4042 } = {}) {
  const server = net.createServer((socket) => {
    socket.setNoDelay(true); socket.setKeepAlive(true, 30000); socket.setEncoding('utf8');
    let buf = '', bad = 0, session = null;
    const transport = {
      send(obj) {
        if (socket.destroyed) return;
        if (socket.writableLength > 1 << 20) { socket.destroy(); return; } // a reader that cannot keep up is dropped, not buffered forever
        socket.write(JSON.stringify(obj) + '\n');
      },
      close() { socket.end(); setTimeout(() => socket.destroy(), 2000).unref(); },
    };
    const reject = (code, message) => { transport.send({ t: 'error', code, message }); socket.destroy(); };
    session = bridge.connect(transport, socket.remoteAddress || 'unknown');
    if (!session) return;
    socket.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        if (line.length > MAX_LINE) return reject('line_too_long', `a message may be at most ${MAX_LINE} bytes`);
        let msg;
        try { msg = JSON.parse(line); } catch { if (++bad > 5) return reject('bad_json', 'too many unparseable lines'); transport.send({ t: 'error', code: 'bad_json', message: 'that line is not valid JSON' }); continue; }
        bridge.receive(session, msg);
      }
      if (buf.length > MAX_LINE) reject('line_too_long', `a message may be at most ${MAX_LINE} bytes`);
    });
    socket.on('close', () => bridge.disconnect(session));
    socket.on('error', () => { /* the close event does the cleanup */ });
  });
  server.listen(port, host);
  return server;
}
