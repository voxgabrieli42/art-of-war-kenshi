#!/usr/bin/env python3
"""Tests aow-discord.py with an imitation of Discord on a Unix socket. Takes about a minute. Usage: test_discord.py"""
import json, os, socket, struct, subprocess, sys, tempfile, time

here = os.path.dirname(os.path.abspath(__file__)); t = tempfile.TemporaryDirectory(); run = t.name + '/run'; os.makedirs(run + '/snap.discord'); path = t.name + '/a game/KenshiAoW.presence'; os.makedirs(os.path.dirname(path))
APP = '123456789012345678'


def write(activity):
    with open(path + '.new', 'w') as f: f.write(activity if isinstance(activity, str) else json.dumps({'app': APP, 'activity': activity}))
    os.replace(path + '.new', path)


def take(c):
    h = b''
    while len(h) < 8:
        x = c.recv(8 - len(h))
        if not x: return None
        h += x
    op, n = struct.unpack('<II', h); b = b''
    while len(b) < n: b += c.recv(n - len(b))
    return op, json.loads(b)


def put(c, op, body):
    b = json.dumps(body).encode(); c.sendall(struct.pack('<II', op, len(b))); time.sleep(0.05); c.sendall(b)


def listen():
    s = socket.socket(socket.AF_UNIX); s.bind(run + '/snap.discord/discord-ipc-0'); s.listen(); s.settimeout(25); return s


def greet(s):
    c, _ = s.accept(); c.settimeout(25); assert take(c) == (0, {'v': 1, 'client_id': APP}); put(c, 1, {'cmd': 'DISPATCH', 'evt': 'READY', 'data': {}}); return c


env = {**os.environ, 'XDG_RUNTIME_DIR': run, 'TMPDIR': t.name, 'TMP': t.name, 'TEMP': t.name}
p = subprocess.Popen([sys.executable, here + '/aow-discord.py', path], env=env, stdout=subprocess.PIPE, text=True)
try:
    s = listen(); write('{"app":"123'); time.sleep(4); assert p.poll() is None; print('ok   a half-written file is waited out')
    write({'details': 'Duque de Goldmere · Señor'}); c = greet(s); op, m = take(c); assert op == 1 and m['cmd'] == 'SET_ACTIVITY' and m['args']['activity'] == {'details': 'Duque de Goldmere · Señor'} and m['args']['pid'] == p.pid; print('ok   the activity reaches Discord (snap)')
    put(c, 3, {'x': 1}); assert take(c) == (4, {'x': 1}); print('ok   a ping is answered')
    write({'details': 'Emperor'}); assert take(c)[1]['args']['activity'] == {'details': 'Emperor'}; print('ok   a change is passed on')
    c.close(); c = greet(s); assert take(c)[1]['args']['activity'] == {'details': 'Emperor'}; print('ok   it comes back when Discord restarts')
    os.unlink(path); assert take(c) is None; print('ok   when the game is closed the activity is cleared')
    write({'details': 'again'}); c = greet(s); take(c); old = time.time() - 60; os.utime(path, (old, old)); assert take(c) is None; print('ok   also when the game crashed and left the file')
    for bad in ('[]', '{}', '{"app":1,"activity":{}}', '{"app":"../../x","activity":{}}', json.dumps({'app': APP, 'activity': [1]}), '\x00ÿ'): write(bad); time.sleep(3.2); assert p.poll() is None
    print('ok   nonsense in the file is ignored')
    p.terminate(); assert p.wait(5) == 0; print('ok   it stops when asked')
finally:
    p.kill(); print(p.stdout.read(), end='')
