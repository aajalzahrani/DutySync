"""Build an immutable, self-contained B138 pre-release review ZIP; never publish."""
import datetime as dt
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
evidence = Path(__file__).resolve().parent
active = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
candidate = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
assert candidate == "317e253f3ea275020dd950ebd2dbbf1a44135be2"
name = "DutySync-B138-Event-Intelligence-Independent-Review.zip"
target = evidence / name
created = dt.datetime.now(dt.timezone.utc).isoformat()
results = json.loads((evidence / "frozen-candidate-results.json").read_text(encoding="utf-8"))
remaining = json.loads((evidence / "remaining-gate-smokes-results.json").read_text(encoding="utf-8"))
failures = [r for r in remaining if r["exit"] != 0]
assert len(failures) == 13
assert all(r["exit"] == 0 for r in results)

bundle_receipts = []
for platform in ("ios", "android"):
    directory = evidence / f"export-{platform}-review"
    bundles = list((directory / "_expo/static/js" / platform).glob("*.hbc"))
    assert len(bundles) == 1
    bundle = bundles[0]
    metadata = directory / "metadata.json"
    bundle_receipts.append({"platform": platform, "sourceCommit": candidate,
        "bundle": str(bundle.relative_to(evidence)).replace("\\", "/"),
        "bundleBytes": bundle.stat().st_size,
        "bundleSha256": hashlib.sha256(bundle.read_bytes()).hexdigest(),
        "metadata": str(metadata.relative_to(evidence)).replace("\\", "/"),
        "metadataSha256": hashlib.sha256(metadata.read_bytes()).hexdigest(),
        "exportLog": f"export-{platform}-review.log"})

missing = [
    {"item": "Physical Android/iOS device and real push interaction", "reason": "No physical device was available; emulator/demo and static tests do not prove OS push or deep-link behavior."},
    {"item": "Complete Firebase offline/strict release gate", "reason": "13 required regressions fail; first offline gate failure is Event Trainee Coverage exact B137 rules pin. Full logs included."},
    {"item": "Full operational and access parity on production data", "reason": "No production mutation or deployment authorized; local synthetic contracts and source review are not live end-to-end proof."},
    {"item": "Node 22 executable runtime qualification", "reason": "Source syntax and metadata pass under installed Node 24; Node 22 execution not evidenced."},
    {"item": "Full Ultra Premium visual and copy sign-off", "reason": "Android emulator light/dark Event views captured, but exhaustive device, accessibility and all-role visual review remain outstanding."},
    {"item": "Independent source review and owner approval", "reason": "This ZIP is submitted for review; neither review nor approval has occurred."},
]
blockers = {"status": "INDEPENDENT_REVIEW_PACKAGE_READY_RELEASE_BLOCKED", "candidateCommit": candidate,
    "firebaseGate": "BLOCKED", "failedRequiredRegressions": [{"index": r["index"], "label": r["label"], "log": r["log"], "last": r["last"]} for r in failures],
    "other": missing, "productionPublication": "NOT_PERFORMED"}
manifest = {"createdUtc": created, "activeB138Commit": active, "candidateCommit": candidate,
    "candidateBranch": "codex/event-intelligence-b138-candidate", "status": blockers["status"],
    "sourceProvenance": "EAS group f71a0463-5aee-43e8-97bb-b1f48ddd3050, runtime 1.28.88, clean Git publication",
    "candidateChecksPassed": len(results), "remainingFirebaseChecksPassed": len(remaining)-len(failures),
    "remainingFirebaseChecksFailed": len(failures), "exports": bundle_receipts,
    "productionPublication": False, "measurementSchedulesChanged": False}
report = f"""# B138 independent engineering review

Active B138 source: `{active}`; frozen local candidate: `{candidate}`. The EAS receipt links the active iOS and Android group to the clean active commit. The ZIP contains full Git tracked source for both commits, their binary-safe diff, source lineage and review evidence.

## Confirmed local fixes

- Notification response denial now clears the handled OS response and pending marker, preventing repeat replay after account changes or restart.
- Scheduling smoke now asserts the current server-focused calendar projection and the intentionally deferred callable boundary.
- Notification lifecycle, read budget, ownership and OTA pin checks reflect the current authenticated server routes. B138 pin migration verifies old and active source and retains negative tamper checks.
- Several old smoke fixtures were updated for current server transactions, effective preceptor authority, current Rules and source provenance. Production behavior and original B137 manifests were preserved.

## Qualification

- Release verify, scheduling, B138 migration, three notification checks, nine Events suites and eight additional Events suites all pass on the frozen candidate; see individual logs.
- Firebase offline gate passes protected-file and 13 query-surface checks but fails at the first old B137-pinned regression. Separate execution of the remaining 51 required smokes yields 38 passes and 13 failures. These failures are release blockers, not bypassed.
- iOS and Android local export bundles were regenerated from the frozen candidate. Bundle hashes and metadata are in the candidate receipt.
- Android emulator visual evidence covers demo Events views in light and dark modes; physical push/device and complete design sign-off remain unverified.

## Release decision

`INDEPENDENT_REVIEW_PACKAGE_READY_RELEASE_BLOCKED`. No OTA, Firebase, Cloud Run or production deployment, channel change, or measurement schedule change was performed. Independent review and explicit owner approval are required before any publication, and the failed mandatory gates still need resolution.
"""
index = """# Independent review contents

00: Index, manifests, missing evidence and blockers. 01: Full active B138 source. 02: Full frozen candidate source. 03: Binary-safe Git diff and commit history. 04: Protection lineage, historical preimages, query patches and candidate contract. 05-10: Access, integration, visual, identity, copy and performance evidence. 11: Complete available test logs. 12: Candidate export receipts and metadata. 13: Engineering report.

This package is pre-release evidence. It does not assert production qualification or authorize publication.
"""

sha_manifest = {}
def add(z, arc, data):
    if isinstance(data, str):
        data = data.encode("utf-8")
    z.writestr(arc, data, compress_type=zipfile.ZIP_DEFLATED)
    sha_manifest[arc] = hashlib.sha256(data).hexdigest()

def add_file(z, arc, path):
    add(z, arc, path.read_bytes())

def add_tree(z, prefix, directory, selected=None):
    if not directory.exists():
        return
    for path in directory.rglob("*"):
        if not path.is_file():
            continue
        if selected and not selected(path):
            continue
        add_file(z, prefix + "/" + str(path.relative_to(directory)).replace("\\", "/"), path)

def add_git_archive(z, commit, prefix):
    raw = subprocess.check_output(["git", "archive", "--format=zip", commit], cwd=root)
    count = 0
    with zipfile.ZipFile(io.BytesIO(raw)) as src:
        for item in src.infolist():
            if item.is_dir():
                continue
            path = item.filename
            if re.search(r"(^|/)(\.env($|\.)|.*\.(pem|p12|pfx|keystore)$|service-account.*\.json$)", path, re.I):
                raise RuntimeError("Potential secret in tracked source path: " + path)
            data = src.read(item)
            if b"-----BEGIN PRIVATE KEY-----" in data and b"-----END PRIVATE KEY-----" in data:
                raise RuntimeError("Potential credential in tracked source: " + path)
            add(z, prefix + "/" + path, data)
            count += 1
    return count

with zipfile.ZipFile(target, "w", allowZip64=True) as z:
    add(z, "00-REVIEW-INDEX/REVIEW-INDEX.md", index)
    add(z, "00-REVIEW-INDEX/REVIEW-MANIFEST.json", json.dumps(manifest, indent=2))
    add(z, "00-REVIEW-INDEX/RESULT.json", json.dumps({"status": blockers["status"], "engineering": "PARTIALLY_QUALIFIED", "design": "PARTIALLY_QUALIFIED", "localTests": "PARTIAL", "device": "UNVERIFIED", "independentReview": "PENDING", "ownerApproval": "PENDING", "productionPublication": "NOT_PERFORMED", "candidateCommit": candidate}, indent=2))
    add(z, "00-REVIEW-INDEX/MISSING-EVIDENCE.json", json.dumps(missing, indent=2))
    add(z, "00-REVIEW-INDEX/RELEASE-BLOCKERS.json", json.dumps(blockers, indent=2))
    add_file(z, "00-REVIEW-INDEX/SOURCE-PROVENANCE.json", evidence / "active-b138-source-provenance.json")
    active_count = add_git_archive(z, active, "01-ACTIVE-B138-BASELINE-SOURCE")
    candidate_count = add_git_archive(z, candidate, "02-FINAL-CANDIDATE-SOURCE")
    diff = subprocess.check_output(["git", "diff", "--binary", active, candidate], cwd=root)
    add(z, "03-COMPLETE-GIT-DIFF/active-to-candidate.patch", diff)
    add(z, "03-COMPLETE-GIT-DIFF/commits.txt", subprocess.check_output(["git", "log", "--oneline", f"{active}..{candidate}"], cwd=root))
    add_file(z, "04-PROTECTION-BASELINE-MIGRATION/historical-contract.json", root / "scripts/firebase-production-release-gate.contract.json")
    add_file(z, "04-PROTECTION-BASELINE-MIGRATION/b138-candidate-contract.json", root / "scripts/b138-protection/firebase-production-release-gate.b138.contract.json")
    add_file(z, "04-PROTECTION-BASELINE-MIGRATION/notification-routing-lineage.json", root / "scripts/b138-protection/notification-routing-lineage.json")
    add_tree(z, "04-PROTECTION-BASELINE-MIGRATION/protection-review", evidence / "protection-review")
    add_tree(z, "04-PROTECTION-BASELINE-MIGRATION/historical-protected-source", evidence / "historical-protected-source")
    add_tree(z, "04-PROTECTION-BASELINE-MIGRATION/historical-query-source", evidence / "historical-query-source")
    for item in ("historical-archive-recovery.json", "historical-query-recovery.json", "historical-pin-recovery.json"):
        if (evidence / item).exists():
            add_file(z, "04-PROTECTION-BASELINE-MIGRATION/" + item, evidence / item)
    add(z, "05-ACCESS-AND-PERMISSIONS/README.md", "Current Rules, function access tests and 13 query patches are included in source and test evidence. Full live role parity remains unverified; see blockers.\n")
    add(z, "06-OPERATIONAL-INTEGRATION/README.md", "Scheduling and Events local integration tests pass. Production operational integration was not mutated or live-qualified.\n")
    for file in ("emulator-events-dark.png", "emulator-event-detail-dark-final.png", "emulator-demo-entry.png", "emulator-candidate-loaded.png"):
        if (evidence / file).exists():
            add_file(z, "07-DESIGN-AND-VISUAL-EVIDENCE/" + file, evidence / file)
    add(z, "07-DESIGN-AND-VISUAL-EVIDENCE/README.md", "Android emulator demo visual captures; not physical device or complete design sign-off.\n")
    add(z, "08-DESIGN-IDENTITY/README.md", "Candidate UI source and emulator captures are provided for independent identity review; exhaustive audit remains open.\n")
    add(z, "09-USER-FACING-TEXT-AUDIT/README.md", "Targeted smoke checks cover selected end-user copy. Complete role/language text audit remains open.\n")
    add(z, "10-PERFORMANCE-EVIDENCE/README.md", "Events first-entry action queue avoids one independent range dataset load invocation; synthetic test proof in Events budget logs. No production savings claimed.\n")
    add_file(z, "11-COMPLETE-TEST-EVIDENCE/frozen-candidate-results.json", evidence / "frozen-candidate-results.json")
    add_file(z, "11-COMPLETE-TEST-EVIDENCE/remaining-gate-smokes-results.json", evidence / "remaining-gate-smokes-results.json")
    add_file(z, "11-COMPLETE-TEST-EVIDENCE/firebase-gate-frozen.log", evidence / "firebase-gate-frozen.log")
    add_tree(z, "11-COMPLETE-TEST-EVIDENCE/frozen-candidate-logs", evidence / "frozen-candidate-logs")
    add_tree(z, "11-COMPLETE-TEST-EVIDENCE/remaining-gate-smokes", evidence / "remaining-gate-smokes")
    for platform in ("ios", "android"):
        add_file(z, f"12-RELEASE-CANDIDATE/export-{platform}-metadata.json", evidence / f"export-{platform}-review/metadata.json")
        add_file(z, f"12-RELEASE-CANDIDATE/export-{platform}.log", evidence / f"export-{platform}-review.log")
    add(z, "12-RELEASE-CANDIDATE/export-receipts.json", json.dumps(bundle_receipts, indent=2))
    add(z, "12-RELEASE-CANDIDATE/release-status.json", json.dumps({"candidateCommit": candidate, "activeB138Commit": active, "firebaseGate": "BLOCKED", "releaseVerify": "PASS", "runtimeVersion": "1.28.88", "productionPublication": False, "rollback": "No deployment occurred; active B138 group and its source remain unchanged."}, indent=2))
    add(z, "13-FINAL-ENGINEERING-REPORT/REPORT.md", report)
    add(z, "00-REVIEW-INDEX/FILE-SHA256.json", json.dumps({"note": "Self-hash intentionally omitted", "files": sha_manifest}, indent=2))

with zipfile.ZipFile(target) as z:
    bad = z.testzip()
    assert bad is None, bad
    contents = set(z.namelist())
    assert "00-REVIEW-INDEX/FILE-SHA256.json" in contents
print(json.dumps({"path": str(target), "bytes": target.stat().st_size,
                  "sha256": hashlib.sha256(target.read_bytes()).hexdigest(),
                  "activeFiles": active_count, "candidateFiles": candidate_count,
                  "packageFiles": len(contents), "status": blockers["status"]}, indent=2))
