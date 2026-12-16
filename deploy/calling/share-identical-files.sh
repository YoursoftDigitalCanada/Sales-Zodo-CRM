#!/usr/bin/env bash
# Frees disk space without removing anything: files in older calling releases that are byte for byte the same as in the
# running release become one file on disk (hard links). The running release itself is not touched.
set -euo pipefail
df -h / | tail -1
python3 - <<'P'
import os, re, filecmp
base = '/var/www/ai-agent-platform-releases'
live = re.search(r"cwd: '(%s/[^/']+)/" % base, open('/var/www/ai-agent-platform-shared/apps.config.cjs').read()).group(1)
assert os.path.isdir(live)
saved = files = 0
for name in sorted(os.listdir(base)):
    old = os.path.join(base, name)
    if old == live or os.path.islink(old) or not os.path.isdir(old): continue
    for root, _, names in os.walk(old):
        for n in names:
            p = os.path.join(root, n); q = os.path.join(live, os.path.relpath(p, old))
            if os.path.islink(p) or os.path.islink(q) or not os.path.isfile(p) or not os.path.isfile(q): continue
            a, b = os.stat(p), os.stat(q)
            if a.st_ino == b.st_ino or a.st_size != b.st_size or a.st_mode != b.st_mode or a.st_uid != b.st_uid or a.st_size == 0: continue
            if not filecmp.cmp(p, q, shallow=False): continue
            t = p + '.share-tmp'; os.link(q, t); os.replace(t, p); files += 1
            if a.st_nlink == 1: saved += a.st_size
print('older copies now sharing files:', files, '| freed about', saved // 1048576, 'MB')
P
df -h / | tail -1; df -i / | tail -1
curl -fsS -o /dev/null http://127.0.0.1:4100/api/v1/health/live && echo 'calling service is healthy'; echo finished
