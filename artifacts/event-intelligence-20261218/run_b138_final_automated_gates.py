"""One final automated qualification pass on the source selected for B138 OTA."""
import datetime as dt
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
logdir = out / 'production-ota-final-gates'
logdir.mkdir(exist_ok=True)
checks = [
    ('typecheck', ['npm.cmd', 'run', 'typecheck']),
    ('user-facing-errors', ['node', 'scripts/user-facing-error-copy-behavior-smoke.cjs']),
    ('b138-master-regression', ['node', 'scripts/b138-master-regression-runner.cjs']),
    ('event-notification-contract', ['node', 'scripts/event-notification-contract-smoke.js']),
    ('firebase-offline', ['npm.cmd', 'run', 'firebase:release-gate:offline']),
    ('firebase-smoke', ['npm.cmd', 'run', 'firebase:release-gate:smoke']),
    ('production-baseline-negatives', ['python', 'scripts/b138-production-infrastructure-negative-smoke.py']),
    ('release-verify', ['npm.cmd', 'run', 'release:verify']),
    ('firebase-strict', ['npm.cmd', 'run', 'firebase:release-gate']),
]
results = []
for name, command in checks:
    began = dt.datetime.now(dt.timezone.utc).isoformat()
    try:
        run = subprocess.run(command, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=1800)
        content = run.stdout.decode('utf-8', errors='replace')
        code = run.returncode
    except subprocess.TimeoutExpired as error:
        content = (error.stdout or b'').decode('utf-8', errors='replace') + '\nTIMEOUT 1800s\n'
        code = 124
    log = logdir / f'{name}.log'
    log.write_text(content, encoding='utf-8')
    results.append({'name': name, 'command': command, 'startedUtc': began,
                    'endedUtc': dt.datetime.now(dt.timezone.utc).isoformat(),
                    'exit': code, 'log': str(log.relative_to(root)).replace('\\', '/'),
                    'lastLines': content.splitlines()[-8:]})
    (out / 'B138-PRODUCTION-OTA-FINAL-GATES.json').write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    print(name, 'PASS' if code == 0 else f'FAIL {code}', flush=True)
    if code:
        break
