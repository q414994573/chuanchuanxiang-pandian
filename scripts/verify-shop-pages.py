"""Read public Pages assets only. Compare the complete bytes with this checkout."""
import concurrent.futures
import hashlib
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://q414994573.github.io/chuanchuanxiang-pandian/'
ASSETS = ['ordering/index.html', 'index.html', 'ordering/manifest.webmanifest',
          'redesign-preview/index.html', 'redesign-preview/preview.bundle.js',
          'redesign-preview/keyboard-fit.js', 'redesign-preview/preview.css',
          'count-core.js', 'current-order.json', 'cloud-test/index.html',
          'old-website-backup-2026-10-19.html', 'ordering/firebase-config.json',
          'ordering/splash.js']
ASSETS += sorted(str(p.relative_to(ROOT)) for d in ('archive', 'backups')
                 for p in (ROOT / d).rglob('*.html'))

def check(name):
    expected = (ROOT / name).read_bytes()
    for attempt in range(5):
        try:
            req = urllib.request.Request(BASE + name + '?release=' + str(time.time_ns()),
                                         headers={'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=15) as res:
                body = res.read()
            if body == expected:
                print(name, hashlib.sha256(body).hexdigest(), flush=True)
                return True
        except (OSError, ValueError) as err:
            print(name, type(err).__name__, flush=True)
        if attempt < 4:
            time.sleep(5)
    print('MISMATCH OR UNREACHABLE', name, flush=True)
    return False

if __name__ == '__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        checked = list(pool.map(check, ASSETS))
    print('Verified', sum(checked), 'of', len(checked))
    raise SystemExit(0 if all(checked) else 1)
