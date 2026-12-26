"""One-shot verification receipts for the frozen local B138 candidate."""
import datetime as dt
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
logdir = out / "frozen-candidate-logs"
logdir.mkdir(exist_ok=True)
checks = [
    ("release-verify", ["npm.cmd", "run", "release:verify"]),
    ("scheduling", ["npm.cmd", "run", "scheduling:smoke"]),
    ("firebase-migration", ["npm.cmd", "run", "firebase:release-gate:smoke"]),
    ("notification-lifecycle", ["npx.cmd", "tsx", "scripts/notification-lifecycle-smoke.ts"]),
    ("notification-budget", ["npx.cmd", "tsx", "scripts/notification-read-write-budget-smoke.ts"]),
    ("notification-ownership", ["node", "scripts/notification-ownership-closure-smoke.cjs"]),
]
for row in json.loads((out / "final-nine-results.json").read_text(encoding="utf-8")):
    name = row["name"]
    checks.append((name, (["npx.cmd", "tsx"] if name.endswith(".ts") else ["node"]) + ["scripts/" + name]))
for row in json.loads((out / "additional-gates-final-results.json").read_text(encoding="utf-8")):
    name = row["name"]
    checks.append((name, (["npx.cmd", "tsx"] if name.endswith(".ts") else ["node"]) + ["scripts/" + name]))
results = []
for index, (name, command) in enumerate(checks):
    started = dt.datetime.now(dt.timezone.utc).isoformat()
    try:
        run = subprocess.run(command, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=240, shell=False)
        body = run.stdout.decode("utf-8", errors="replace")
        code = run.returncode
    except subprocess.TimeoutExpired as e:
        body = (e.stdout or b"").decode("utf-8", errors="replace") + "\nTIMEOUT 240s\n"
        code = 124
    logfile = f"{index:02d}-{name.replace('.', '-')}.log"
    (logdir / logfile).write_text(body, encoding="utf-8")
    results.append({"name": name, "command": command, "startedUtc": started,
                    "endedUtc": dt.datetime.now(dt.timezone.utc).isoformat(), "exit": code,
                    "log": "frozen-candidate-logs/" + logfile, "last": body.splitlines()[-5:]})
    print(name, "PASS" if code == 0 else "FAIL", flush=True)
(out / "frozen-candidate-results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
