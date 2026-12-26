import hashlib
import json
import pathlib
import re
import subprocess
import zipfile

root = pathlib.Path(__file__).resolve().parents[2]
out = pathlib.Path(__file__).resolve().parent
target = pathlib.Path(r"C:\Users\abdul\Downloads\DutySync-B138-Event-Intelligence-Master-Final-Review.zip")
files = [
    "MASTER-FINAL-REVIEW.md", "FINAL-ACCEPTANCE-CHECKLIST.md", "RESULT.json",
    "MASTER-AUDIT-CHECKPOINT.json", "DIAGNOSTICS-VIEWAS-REVIEW.json",
    "SEVEN-REGRESSION-CLASSIFICATION.json", "MASTER-CANDIDATE.patch",
    "master-23-regression-final.log", "master-audit-offline-final.log",
    "master-audit-typecheck-final.log", "master-final-export-android.log",
    "master-final-export-ios.log", "master-audit-android-local-build.log",
    "REVIEWED-LIVE-INFRASTRUCTURE.json", "FIREBASE-LIVE-EVIDENCE-RECOVERY.json",
    "RELEASE-BLOCKERS.json", "MISSING-EVIDENCE.json", "VISUAL-EVIDENCE-INDEX.json",
    "seven-regressions/results.json",
]
bundles = list((out / "master-final-export-android" / "_expo" / "static" / "js" / "android").glob("*.hbc"))
bundles += list((out / "master-final-export-ios" / "_expo" / "static" / "js" / "ios").glob("*.hbc"))
if len(bundles) != 2:
    raise SystemExit("Expected exactly two final Hermes bundles")
paths = [out / p for p in files] + bundles
for path in paths:
    if not path.is_file():
        raise SystemExit(f"Missing evidence: {path}")
secret = re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|AIza[0-9A-Za-z_-]{25,}|ya29\.[0-9A-Za-z_-]{20,}")
for path in paths:
    if path.suffix.lower() not in {".hbc", ".png", ".apk"} and secret.search(path.read_bytes()):
        raise SystemExit(f"Potential secret in {path}")
commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
receipt = {
    "candidateCommit": commit,
    "activeHistoricalB138Source": "1bb6a31c032ff1059ffb10d485c4708a1ca31f67",
    "delivery": "B138 OTA only after independent review and owner approval",
    "productionPublished": False,
    "visualQualified": False,
    "sourcePatch": "MASTER-CANDIDATE.patch",
    "files": [
        {"path": str(path.relative_to(out)).replace("\\", "/"),
         "size": path.stat().st_size,
         "sha256": hashlib.sha256(path.read_bytes()).hexdigest().upper()}
        for path in paths
    ],
}
receipt_path = out / "MASTER-CANDIDATE-RECEIPT.json"
receipt_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for path in paths + [receipt_path]:
        archive.write(path, str(path.relative_to(out)).replace("\\", "/"))
with zipfile.ZipFile(target) as archive:
    bad = archive.testzip()
    if bad:
        raise SystemExit(f"Corrupt member: {bad}")
print(json.dumps({"zip": str(target), "bytes": target.stat().st_size,
                  "sha256": hashlib.sha256(target.read_bytes()).hexdigest().upper(),
                  "commit": commit, "files": len(paths) + 1}, indent=2))
