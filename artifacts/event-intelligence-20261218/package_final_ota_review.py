"""Build one source-complete, read-only B138 approval archive. Never publish."""
import datetime as dt
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EV = Path(__file__).resolve().parent
OUT = Path(r"C:\Users\abdul\Downloads\DutySync-B138-Final-Closure-Evidence.zip")
BASE = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
START = "f0c862e69283c97449179decd36fe87108aaebb9"
CAND = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)

def sha(data):
    return hashlib.sha256(data).hexdigest().upper()

secret = re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{60,}|ya29\.[A-Za-z0-9_-]{30,}")
records = []
written = set()

def add(z, name, data):
    if name in written:
        raise RuntimeError("Duplicate entry: " + name)
    if secret.search(data):
        raise RuntimeError("Credential pattern found in " + name)
    written.add(name)
    z.writestr(name, data, compress_type=zipfile.ZIP_STORED if name.endswith((".zip", ".hbc", ".png")) else zipfile.ZIP_DEFLATED)
    records.append({"path": name, "bytes": len(data), "sha256": sha(data)})

evidence = [
    "FINAL-ACCEPTANCE-CHECKLIST.json", "FINAL-ACCEPTANCE-CHECKLIST.md", "RESULT.json",
    "RELEASE-BLOCKERS.json", "MISSING-EVIDENCE.json", "REVIEW-INDEX.md", "REVIEW-MANIFEST.json",
    "SOURCE-PROVENANCE.json", "VISUAL-EVIDENCE-INDEX.json", "USER-FACING-TEXT-AUDIT.json",
    "ACCESS-MATRIX-BEFORE.json", "ACCESS-MATRIX-AFTER.json", "ACCESS-PARITY-DIFF.json",
    "LIVE-BUILD-PROVENANCE.json", "REVIEWED-LIVE-INFRASTRUCTURE.json",
    "LIVE-174-CURRENT-RECONCILIATION.json", "B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json",
    "LIVE-174-PER-FUNCTION-DECISION.json",
    "FINAL-GATE-RESULTS.json", "BUNDLE-HASHES.json", "FILE-SHA256.json",
    "SEVEN-REGRESSION-CLASSIFICATION.json", "PHYSICAL-DEVICE-QA.md", "ROLLBACK-PLAN.md",
    "FIREBASE-LIVE-EVIDENCE-RECOVERY.json", "MASTER-FINAL-REVIEW.md",
    "CHANGED-FILE-INVENTORY.txt", "historical-archive-recovery.json", "historical-pin-recovery.json",
    "b138-live-contract-negative-smoke.cjs", "b138-live-contract-negative.log",
    "portal-current-negative-smoke.cjs", "portal-current-negative.log", "portal-current-integration.log",
    "drive-current-auth-shape-smoke.cjs", "drive-current-auth-shape.log",
    "b138-final-login.png", "b138-final-events.png", "b138-final-live.png",
    "b138-final-detail.png", "b138-final-live-dark.png", "b138-final-week.png",
    "b138-final-history-dark.png",
    "final-event-notification-contract.log", "final-remaining-metro.log", "final-remaining-metro-sw.log",
    "final-reinstall-metro.log", "final-reinstall-screen.png",
    "remaining-current4.png", "remaining-sw.png", "FINAL-OTA-ZIP-RECEIPT.json",
]
evidence += [p.name for p in EV.glob("final-*-20261220.log")]
evidence += [p.name for p in EV.glob("live-source-*.zip")]
evidence += [p.name for p in EV.glob("live-build-*.json")]
evidence += [p.name for p in EV.glob("live-functions-*.json")]
evidence += [p.name for p in EV.glob("live-iam-*.json")]
evidence += [p.name for p in EV.glob("live-run-iam-*.json")]
evidence += ["seven-regressions/" + p.name for p in (EV / "seven-regressions").glob("*") if p.is_file()]
for platform in ("android", "ios"):
    evidence += [p.relative_to(EV).as_posix() for p in (EV / f"export-{platform}-final-approval").rglob("*") if p.is_file()]
    evidence += [f"export-{platform}-final-approval.log"]

with zipfile.ZipFile(OUT, "w", allowZip64=True, compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    readme = (
        f"# DutySync B138 final remaining-gates closure\n\nActive baseline: {BASE}\n"
        f"Candidate: {CAND}\nRuntime: 1.28.88; build: B138. No OTA/Firebase publication.\n\n"
        "Source trees and git-archive ZIPs are complete. This is a review package, not a release approval. "
        "The 174 live Functions are individually reconciled in LIVE-174-PER-FUNCTION-DECISION.json. "
        "Strict live Firebase contract remains blocked pending authorization provenance for historical runtime/generation changes. "
        "Additional emulator QA stalled in the local debug loader after earlier current-source screenshots. "
        "Physical Android/iOS and real push qualification remain unverified. See evidence/RELEASE-BLOCKERS.json.\n"
    )
    add(z, "README.md", readme.encode())
    for label, commit in (("candidate", CAND), ("active-b138", BASE)):
        archive = git("archive", "--format=zip", commit)
        add(z, f"source-archives/{label}-{commit[:8]}.zip", archive)
        with zipfile.ZipFile(io.BytesIO(archive)) as src:
            for name in src.namelist():
                if not name.endswith("/"):
                    add(z, f"source/{label}/{name}", src.read(name))
    for name, a, b in (("ACTIVE-B138-to-CANDIDATE.patch", BASE, CAND), ("f0c862e-to-CANDIDATE.patch", START, CAND),
                       ("EXTERNAL-SAFE-ERROR.patch", "d6a332e3911f7e4dd709e687ca385299ab45464f", CAND)):
        args = ["diff", "--binary", a, b]
        if name == "EXTERNAL-SAFE-ERROR.patch":
            args += ["--", "app/ui/userFacingError.cjs", "scripts/user-facing-error-copy-behavior-smoke.cjs"]
        add(z, "diff/" + name, git(*args))
    add(z, "diff/CUMULATIVE-NAME-STATUS.txt", git("diff", "--name-status", BASE, CAND))
    for item in sorted(set(evidence)):
        p = EV / item
        if p.is_file():
            add(z, "evidence/" + item, p.read_bytes())
    downloads = Path(r"C:\Users\abdul\Downloads")
    for folder in ("DutySync-B138-PortalReceipt-04f51eae9d30",
                   "DutySync-B138-Portal-Status-Closure-V4",
                   "DutySync-B138-Node24-Authority-Closure-V17",
                   "DutySync-B138-Node24-Historical-Lineage-Recovery-V18",
                   "DutySync-B138-Node24-Lifecycle-Install-V24",
                   "DutySync-B138-Node24-Integrated-Release-Rehearsal-V26",
                   "DutySync-Node24-V84-ZGuVcX"):
        base = downloads / folder
        if base.is_dir():
            for p in sorted(base.rglob("*")):
                if p.is_file() and p.suffix.lower() in (".json", ".md", ".txt", ".log"):
                    add(z, "historical-receipts/" + folder + "/" + p.relative_to(base).as_posix(), p.read_bytes())
    manifest = {"createdUtc": dt.datetime.now(dt.timezone.utc).isoformat(), "candidateCommit": CAND,
                "activeB138Commit": BASE, "fileCount": len(records), "files": records}
    data = json.dumps(manifest, indent=2).encode()
    z.writestr("FILE-HASHES.json", data)
    z.writestr("FILE-HASHES.sha256", sha(data) + "  FILE-HASHES.json\n")

with zipfile.ZipFile(OUT) as z:
    assert z.testzip() is None
receipt = {"zip": str(OUT), "sha256": sha(OUT.read_bytes()), "bytes": OUT.stat().st_size,
           "entries": len(records) + 2, "candidateCommit": CAND, "published": False}
(EV / "FINAL-CLOSURE-ZIP-RECEIPT.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
OUT.with_suffix(OUT.suffix + ".sha256").write_text(receipt["sha256"] + "  " + OUT.name + "\n")
print(json.dumps(receipt, indent=2))
