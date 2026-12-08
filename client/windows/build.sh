#!/usr/bin/env bash
# Build the Windows installer: one .exe with the folder client/linux/pack.sh makes inside.
# Usage: client/windows/build.sh [packed folder, default ~/kenshi-client] [output, default ~/kenshi-download/ArtOfWarKenshi.exe]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); in=${1:-$HOME/kenshi-client}; out=${2:-$HOME/kenshi-download/ArtOfWarKenshi.exe}
[ -f "$in/files/KenshiAoW.dll" ] || { echo "$in has no files/KenshiAoW.dll: run client/linux/pack.sh first"; exit 1; }
# The Steam 1.0.68 executable the plugin was checked with (build/locate)
sha=${KENSHI_SHA256:-a596ab4e407c67b58599c54ffb32dc1bf2b64510cdebd3fa9359ef05a576aeb1}
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; mkdir -p "$(dirname "$out")"
python3 - "$in" "$t" "$sha" "$(head -1 "$in/server" 2>/dev/null || true)" <<'P'
import os, sys
src, t, sha, server = sys.argv[1:]; files = []
for d, _, names in os.walk(src + '/files'): files += [(os.path.join(d, n), os.path.relpath(os.path.join(d, n), src + '/files')) for n in names]
files += [(f'{src}/{n}', f'KenshiAoW_licenses/{n}.txt') for n in os.listdir(src) if n.startswith('LICENSE.')]
files.sort(key=lambda f: f[1])
with open(t + '/payload.h', 'w') as h:
    h.write('#pragma once\nstruct Payload { int id; const wchar_t* path; };\nstatic const Payload PAYLOAD[] = {\n')
    for i, (_, to) in enumerate(files): h.write('  {%d, L"%s"},\n' % (100 + i, to.replace('/', '\\\\')))
    h.write('};\nstatic const char EXE_SHA256[] = "%s", SERVER[] = "%s";\n' % (sha, server))
with open(t + '/app.rc', 'w') as r:
    r.write('1 24 "app.manifest"\n')
    for i, (f, _) in enumerate(files): r.write('%d 10 "%s"\n' % (100 + i, f))
open(t + '/app.manifest', 'w').write('''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
<requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo></assembly>''')
P
( cd "$t" && x86_64-w64-mingw32-windres app.rc -O coff -o app.o )
x86_64-w64-mingw32-g++ -std=c++17 -O2 -s -static -municode -Wall -Wextra -I"$t" -o "$out" "$here/installer.cpp" "$t/app.o" -lbcrypt -ladvapi32 -lshell32
echo "ready: $out ($(stat -c %s "$out") bytes)"
