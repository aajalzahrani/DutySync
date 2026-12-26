"""Package the committed B138 candidate and exact, non-sensitive closure evidence."""
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EVIDENCE = Path(__file__).resolve().parent
BASE = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
CANDIDATE = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
DEST = Path(r"C:\Users\abdul\Downloads\DutySync-B138-Event-Intelligence-Closure-Review.zip")
entries = {}


def add(z, name, body):
    if re.search(r"(^|/)(\.env($|\.)|.*\.(pem|p12|pfx|keystore|db|sqlite|ini)$|service-account.*\.json$)", name, re.I):
        raise RuntimeError("Sensitive path: " + name)
    if b"-----BEGIN PRIVATE KEY-----" in body and b"-----END PRIVATE KEY-----" in body:
        raise RuntimeError("Credential content: " + name)
    z.writestr(name, body, compress_type=zipfile.ZIP_DEFLATED)
    entries[name] = hashlib.sha256(body).hexdigest().upper()


def file(z, name, path):
    if not path.is_file():
        raise RuntimeError("Missing evidence: " + str(path))
    add(z, name, path.read_bytes())


def archive(z, commit, prefix):
    data = subprocess.check_output(["git", "archive", "--format=zip", commit], cwd=ROOT)
    with zipfile.ZipFile(io.BytesIO(data)) as source:
        for item in source.infolist():
            if not item.is_dir():
                add(z, prefix + "/" + item.filename, source.read(item))


with zipfile.ZipFile(DEST, "w", allowZip64=True) as z:
    archive(z, BASE, "01-ACTIVE-B138-SOURCE")
    archive(z, CANDIDATE, "02-FINAL-CANDIDATE-SOURCE")
    add(z, "03-DIFF/active-to-candidate.patch", subprocess.check_output(
        ["git", "diff", "--binary", BASE, CANDIDATE], cwd=ROOT))
    add(z, "03-DIFF/commits.txt", subprocess.check_output(
        ["git", "log", "--oneline", f"{BASE}..{CANDIDATE}"], cwd=ROOT))
    file(z, "03-DIFF/EXTERNAL-UI-PATCH-4887.patch", EVIDENCE / "EXTERNAL-UI-PATCH-4887.patch")
    file(z, "03-DIFF/CHANGED-FILE-INVENTORY.txt", EVIDENCE / "CHANGED-FILE-INVENTORY.txt")
    for name in ("RESULT.json", "REVIEW-MANIFEST.json", "FINAL-ACCEPTANCE-CHECKLIST.json",
                 "FINAL-ACCEPTANCE-CHECKLIST.md", "RELEASE-BLOCKERS.json", "MISSING-EVIDENCE.json",
                 "SOURCE-PROVENANCE.json", "BUNDLE-HASHES.json", "EXTERNAL-UI-REVIEW.json",
                 "REVIEWED-LIVE-INFRASTRUCTURE.json", "LIVE-BUILD-PROVENANCE.json",
                 "USER-FACING-TEXT-AUDIT.json",
                 "VISUAL-EVIDENCE-INDEX.json", "PERFORMANCE-EVIDENCE.json",
                 "ACCESS-MATRIX-BEFORE.json", "ACCESS-MATRIX-AFTER.json", "ACCESS-PARITY-DIFF.json",
                 "PHYSICAL-DEVICE-QA.md", "ROLLBACK-PLAN.md", "REVIEW-INDEX.md"):
        file(z, "00-REVIEW/" + name, EVIDENCE / name)
    for name in ("firebase-production-release-gate.contract.json",
                 "b138-protection/firebase-production-release-gate.b138.contract.json"):
        file(z, "04-PROTECTION/" + name, ROOT / "scripts" / name)
    for name in ("firebase-offline-external-ui.log", "firebase-strict-closure.log",
                 "firebase-b138-migration-external-ui.log", "export-android-closure.log",
                 "export-ios-closure.log", "emulator-external-ui-loaded.xml",
                 "frozen-candidate-results.json", "remaining-gate-smokes-results.json"):
        file(z, "07-TESTS/" + name, EVIDENCE / name)
    for directory in ("frozen-candidate-logs", "remaining-gate-smokes"):
        for path in sorted((EVIDENCE / directory).glob("*.log")):
            file(z, "07-TESTS/" + directory + "/" + path.name, path)
    for name in ("emulator-events-light-final.png", "emulator-events-dark-final-candidate.png",
                 "emulator-under-review-detail-final.png", "emulator-external-ui-loaded.png"):
        file(z, "06-VISUAL/" + name, EVIDENCE / name)
    for platform in ("android", "ios"):
        directory = EVIDENCE / ("export-" + platform + "-closure")
        for path in sorted(directory.rglob("*")):
            if path.is_file():
                file(z, "08-EXPORTS/" + platform + "/" + path.relative_to(directory).as_posix(), path)
    add(z, "00-REVIEW/FILE-SHA256.json", json.dumps({
        "candidateCommit": CANDIDATE, "files": entries}, indent=2).encode())

with zipfile.ZipFile(DEST) as z:
    assert z.testzip() is None
receipt = {"path": str(DEST), "bytes": DEST.stat().st_size,
           "sha256": hashlib.sha256(DEST.read_bytes()).hexdigest().upper(),
           "candidateCommit": CANDIDATE, "fileCount": len(entries) + 1,
           "status": "REVIEW_CANDIDATE_LIVE_AND_VISUAL_HOLD"}
(EVIDENCE / "FINAL-ZIP-RECEIPT.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
print(json.dumps(receipt, indent=2))
