#!/usr/bin/env python3
"""Show the Art Of War activity in Discord on Linux.

Kenshi runs inside Proton and cannot reach Discord's socket, so the plugin writes what to show to a file in Kenshi's folder
(KenshiAoW.presence, again every 10 s) and this program passes it on. When the file stops changing, the game is gone and the
activity is cleared. It talks to nothing but the Discord running on this computer.

Usage: aow-discord.py <path of KenshiAoW.presence>      (install.sh sets it up as a user service: aow-discord)
"""
import glob, json, os, re, select, signal, socket, struct, sys, time

POLL, OLD, AGAIN = 3, 40, 15  # seconds: look at the file, count it as abandoned, try Discord again


def wanted(path):
    """(application id, activity) or None."""
    try:
        if not 0 <= time.time() - os.stat(path).st_mtime + 5 < OLD: return None
        with open(path, 'rb') as f: j = json.loads(f.read(16384).decode('utf-8'))
        if re.fullmatch(r'\d{17,20}', j['app']) and isinstance(j['activity'], dict): return j['app'], j['activity']
    except (OSError, ValueError, KeyError, TypeError): pass  # not there, or being written
    return None


def sockets():
    """Discord as a normal package, a snap or a flatpak; also its test versions."""
    run = os.environ.get('XDG_RUNTIME_DIR') or f'/run/user/{os.getuid()}'
    temp = [os.environ[k] for k in ('TMPDIR', 'TMP', 'TEMP') if os.environ.get(k)]
    for d in dict.fromkeys((run, f'{run}/snap.discord*', f'{run}/app/com.discordapp.Discord*', f'{run}/.flatpak/com.discordapp.Discord*/xdg-run', *temp, '/tmp')):
        yield from sorted(glob.glob(f'{d}/discord-ipc-[0-9]'))


class Discord:
    def __init__(self, app):
        self.app, self.s, self.n = app, None, 0
        for p in sockets():
            s = socket.socket(socket.AF_UNIX); s.settimeout(5)
            try:
                if os.stat(p).st_uid != os.getuid(): raise OSError('somebody else\'s')
                s.connect(p); self.s = s; self.send(0, {'v': 1, 'client_id': app}); op, body = self.read()
                if op != 1 or body.get('evt') != 'READY': raise OSError(f'refused: {body.get("message", body)}')
                print(f'connected to Discord at {p}', flush=True); return
            except (OSError, ValueError) as e: s.close(); self.s = None; print(f'{p}: {e}', flush=True)
        raise OSError('Discord is not running')

    def send(self, op, body):
        b = json.dumps(body).encode(); self.s.sendall(struct.pack('<II', op, len(b)) + b)

    def exactly(self, n):
        b = b''
        while len(b) < n:
            c = self.s.recv(n - len(b))
            if not c: raise OSError('Discord closed the connection')
            b += c
        return b

    def read(self):
        op, n = struct.unpack('<II', self.exactly(8))
        if op > 4 or n > 1 << 20: raise OSError('that is not Discord')
        body = json.loads(self.exactly(n) or b'{}'); return op, body if isinstance(body, dict) else {}

    def answer(self):
        """Read what has arrived, so the pipe never fills up."""
        while select.select([self.s], [], [], 0)[0]:
            op, body = self.read()
            if op == 3: self.send(4, body)
            elif op == 2: raise OSError(f'Discord said goodbye: {body.get("message", "")}')
            elif body.get('evt') == 'ERROR': print(f'Discord refused: {(body.get("data") or {}).get("message")}', flush=True)

    def show(self, activity):
        self.n += 1; self.send(1, {'cmd': 'SET_ACTIVITY', 'nonce': str(self.n), 'args': {'pid': os.getpid(), 'activity': activity}})

    def close(self): self.s.close()


def main():
    if len(sys.argv) != 2: sys.exit(__doc__)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    path, d, shown, retry, said = sys.argv[1], None, None, 0, ''
    while True:
        want = wanted(path)
        try:
            if d and (not want or want[0] != d.app): d.close(); d = shown = None; print('activity cleared', flush=True)  # closing clears it
            if want and not d and time.time() >= retry: retry = time.time() + AGAIN; d = Discord(want[0]); said = ''
            if d:
                d.answer()
                if want[1] != shown: d.show(want[1]); shown = want[1]
        except (OSError, ValueError) as e:
            if d: d.close()
            d = shown = None
            if str(e) != said: said = str(e); print(said, flush=True)
        time.sleep(POLL)


if __name__ == '__main__': main()
