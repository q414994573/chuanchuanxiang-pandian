"""Read public Pages assets only. Compare the complete bytes with this checkout."""
import concurrent.futures
import email.utils
import hashlib
import json
import subprocess
import urllib.error
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://q414994573.github.io/chuanchuanxiang-pandian/'
ASSETS = json.loads(subprocess.check_output(
    ['node', '-p', "JSON.stringify(require('./scripts/site-files.cjs'))"], cwd=ROOT))
PRIVATE_PATHS = ['docs/工作日志.md', 'tests/history-vault.mjs', 'redesign-preview/preview.js',
                 'firestore.release.rules', 'old-website-backup-2026-10-19.html',
                 'cloud-test/index.html', 'redesign-preview/index.html']


def unavailable(name):
    from urllib.parse import quote
    try:
        with urllib.request.urlopen(BASE + quote(name) + '?verify=' + str(time.time_ns()), timeout=15) as res:
            print('UNEXPECTEDLY PUBLISHED', name, res.status, flush=True)
    except urllib.error.HTTPError as err:
        print(name, err.code, flush=True)
        return err.code == 404
    except OSError as err:
        print(name, type(err).__name__, flush=True)
    return False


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

def check_clock():
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + 'ordering/firebase-config.json?clock=' + str(time.time_ns()),
                                         method='HEAD', headers={'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=10) as res:
                stamp = email.utils.parsedate_to_datetime(res.headers['Date']).timestamp()
                age = int(res.headers.get('Age', 0))
                if 0 <= age <= 5 and abs(stamp + age - time.time()) < 25:
                    print('Public Pages clock verified', res.headers['Date'], 'age', age, flush=True)
                    return True
        except (OSError, TypeError, ValueError) as err:
            print('Clock', type(err).__name__, flush=True)
        if attempt < 3:
            time.sleep(2)
    return False

if __name__ == '__main__':
    if not check_clock():
        raise SystemExit('No usable public server date')
    if '--clock-only' in sys.argv:
        raise SystemExit(0)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        checked = list(pool.map(check, ASSETS))
        hidden = list(pool.map(unavailable, PRIVATE_PATHS))
    print('Excluded', sum(hidden), 'of', len(hidden))
    print('Verified', sum(checked), 'of', len(checked))
    raise SystemExit(0 if all(checked) and all(hidden) else 1)
