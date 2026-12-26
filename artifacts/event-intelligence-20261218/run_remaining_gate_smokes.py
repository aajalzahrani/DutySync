"""Run remaining B138 gate smokes once to diagnose all independent failures."""
import datetime
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
checks = json.loads((ROOT / "scripts/b138-protection/firebase-production-release-gate.b138.contract.json").read_text(encoding="utf-8"))["requiredSmokeChecks"]
start = next(i for i, row in enumerate(checks) if row["label"] == "Educator Hub UX + Back + Identity Parity v1.6.2")
results = []
log_dir = OUT / "remaining-gate-smokes"
log_dir.mkdir(exist_ok=True)
for index in range(start, len(checks)):
    row = checks[index]
    if row["command"] != "node":
        raise RuntimeError("Unexpected smoke command")
    began = datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        run = subprocess.run([row["command"], *row["args"]], cwd=ROOT,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             timeout=180, check=False)
        output = run.stdout.decode("utf-8", errors="replace")
        exit_code = run.returncode
    except subprocess.TimeoutExpired as exc:
        output = (exc.stdout or b"").decode("utf-8", errors="replace") + "\nTIMEOUT 180s\n"
        exit_code = 124
    log_name = f"{index:02d}-{Path(row['args'][0]).stem}.log"
    (log_dir / log_name).write_text(output, encoding="utf-8")
    results.append({"index": index, "label": row["label"], "command": [row["command"], *row["args"]],
                    "startedUtc": began, "endedUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    "exit": exit_code, "log": "remaining-gate-smokes/" + log_name,
                    "last": output.splitlines()[-3:]})
    print(f"{index:02d} {'PASS' if exit_code == 0 else 'FAIL'} {row['label']}", flush=True)
(OUT / "remaining-gate-smokes-results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
print(f"passed={sum(r['exit']==0 for r in results)} failed={sum(r['exit']!=0 for r in results)}")
