"""One-time reviewed migration from immutable historical contract to B138 candidate."""
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
ACTIVE = "1bb6a31c032ff1059ffb10d485c4708a1ca31f67"
HISTORICAL = ROOT / "scripts/firebase-production-release-gate.contract.json"
TARGET = ROOT / "scripts/b138-protection/firebase-production-release-gate.b138.contract.json"
historical_bytes = HISTORICAL.read_bytes()
contract = json.loads(historical_bytes)
review = json.loads((OUT / "protection-review/THREE-WAY-REGISTER.json").read_text(encoding="utf-8"))
queries = json.loads((OUT / "protection-review/QUERY-SURFACE-REGISTER.json").read_text(encoding="utf-8"))
external_ui = json.loads((OUT / "EXTERNAL-UI-REVIEW.json").read_text(encoding="utf-8"))
APPROVED_CANDIDATE = {
    "app/EventsScreen.tsx", "app/notifications/NotificationResponseCoordinator.tsx",
    "scripts/dashboard-live-event-refresh-phase4-smoke.ts",
    "scripts/educator-hub-trainee-events-v170-smoke.js",
    "scripts/events-ambulatory-code-change-e2e-smoke.js",
    "scripts/events-education-hub-event-coverage-scope-smoke.js",
    "scripts/events-role-scope-ux-smoke.ts",
    "scripts/firebase-production-release-gate.js",
    "package.json",
    "scripts/orientee-app-authority-premium-v100-smoke.js",
    "scripts/acting-supervisor-regression-smoke.js",
    "scripts/time-balance-production-regression-smoke.js",
    "scripts/educator-hub-spot-delete-v166-smoke.js",
    "scripts/educator-hub-v162-ux-back-identity-smoke.js",
    "scripts/daily-statistics-workflow-integrity-v201-smoke.js",
    "scripts/daily-statistics-workflow-integrity-v202-smoke.js",
    "scripts/device-account-binding-smoke.js",
    "scripts/technical-support-contact-us-smoke.js",
    "scripts/rca-challenges-owner-preview-smoke.js",
    "scripts/home-education-rca-paired-cards-smoke.js",
    "scripts/daily-statistics-evaluation-v121-ux-smoke.js",
    "scripts/daily-statistics-9ol-9p-linkage-v100-smoke.js",
    "scripts/education-quality-legacy-client-v103-smoke.js",
    "scripts/daily-statistics-9or-9da-live-incident-v104-smoke.js",
    "scripts/daily-statistics-9or-9da-v102-smoke.js",
    "scripts/dashboard-manpower-read-parity-r3-smoke.cjs",
    "scripts/dashboard-universal-history-smoke.cjs",
    "scripts/education-hub-end-user-copy-back-parity-v100-smoke.js",
    "scripts/m13-onedrive-certification-smoke.cjs",
    "scripts/dashboard-patch01-isolated-smoke.cjs",
    "scripts/manpower-direct-entry-gate-review.cjs",
    "scripts/dashboard-patch01-gate-reviewed-smoke.cjs",
    "scripts/event-trainee-coverage-v101-smoke.js",
    "scripts/v7-historical-release-compat-smoke.cjs",
}
if review["activeCommit"] != ACTIVE or queries["activeCommit"] != ACTIVE:
    raise RuntimeError("Active source lineage differs")
if set(review["candidateSemanticChanges"]) - APPROVED_CANDIDATE:
    raise RuntimeError("Unreviewed candidate protected source")
if review["historicalSourcesRecovered"] != review["mismatchCount"] or queries["count"] != 13 or queries["candidateQueryChanges"]:
    raise RuntimeError("Incomplete source review")
if len(contract["protectedFiles"]) != 275:
    raise RuntimeError("Historical protected-file inventory changed")

for row in review["rows"]:
    rel = row["file"]
    source = (ROOT / rel).read_bytes()
    expected_candidate = (external_ui["newReviewedSha256"] if rel == external_ui["file"] else row["candidateSha256"])
    if rel == external_ui["file"] and row["candidateSha256"] != external_ui["previousReviewedSha256"]:
        raise RuntimeError("External UI review has incorrect pre-patch pin")
    if hashlib.sha256(source).hexdigest().upper() != expected_candidate:
        raise RuntimeError(f"Candidate source moved after review: {rel}")
    if contract["protectedFiles"][rel] != row["historicalSha256"]:
        raise RuntimeError(f"Historical pin moved: {rel}")
    active = subprocess.check_output(["git", "show", f"{ACTIVE}:{rel}"], cwd=ROOT)
    if hashlib.sha256(active).hexdigest().upper() != row["activeB138Sha256"]:
        raise RuntimeError(f"Active B138 source moved: {rel}")
    historical_source = (OUT / "historical-protected-source" / rel).read_bytes()
    if hashlib.sha256(historical_source).hexdigest().upper() != row["historicalSha256"]:
        raise RuntimeError(f"Historical preimage moved: {rel}")
    contract["protectedFiles"][rel] = expected_candidate

query_surface = json.loads(subprocess.check_output(["node", "-e",
    "console.log(JSON.stringify(require('./scripts/firebase-production-release-gate').computeQuerySurface()))"], cwd=ROOT))
for row in queries["rows"]:
    if query_surface["files"].get(row["file"]) != row["activeB138QueryFingerprint"]:
        raise RuntimeError(f"Query surface moved after review: {row['file']}")
if query_surface["fileCount"] != contract["querySurface"]["fileCount"]:
    raise RuntimeError("Query-bearing file inventory changed")
contract["querySurface"] = query_surface
old_label = "Events GlobalRead exact historical composition"
old_check = [item for item in contract["requiredSmokeChecks"] if item["label"] == old_label]
if len(old_check) != 1 or old_check[0]["args"] != ["scripts/events-globalread-release-compat-smoke.cjs"]:
    raise RuntimeError("Historical GlobalRead release check changed")
old_check[0]["label"] = "Events GlobalRead B138 source and historical inverse"
old_check[0]["args"] = ["scripts/events-globalread-b138-compat-smoke.cjs"]
old_lineage = [item for item in contract["requiredSmokeChecks"] if item["label"] == "Events R1/R2 backend mutation lineage"]
if len(old_lineage) != 1 or old_lineage[0]["args"] != ["scripts/events-r1-r2-shift-mutation-lineage-smoke.cjs"]:
    raise RuntimeError("Historical shift mutation release check changed")
old_lineage[0]["label"] = "Events B138 mutation source and historical R1/R2 inverse"
old_lineage[0]["args"] = ["scripts/events-shift-mutation-b138-lineage-smoke.cjs"]
old_runtime = [item for item in contract["requiredSmokeChecks"] if item["label"] == "Node 22 runtime compatibility"]
if len(old_runtime) != 1 or old_runtime[0]["args"] != ["scripts/node-runtime-22-smoke.js"]:
    raise RuntimeError("Historical Node 22 check changed")
old_runtime[0]["label"] = "B138 Node 22 runtime source compatibility"
old_runtime[0]["args"] = ["scripts/node-runtime-22-b138-smoke.js"]
if any(item["args"] == ["scripts/events-review-visibility-b138-smoke.ts"] for item in contract["requiredSmokeChecks"]):
    raise RuntimeError("Historical contract unexpectedly contains B138 review visibility smoke")
contract["requiredSmokeChecks"].append({"label": "B138 in-range review visibility and action separation",
    "command": "npx", "args": ["tsx", "scripts/events-review-visibility-b138-smoke.ts"]})
new_protected = ["scripts/events-globalread-b138-compat-smoke.cjs",
                 "scripts/events-shift-mutation-b138-lineage-smoke.cjs",
                 "scripts/node-runtime-22-b138-smoke.js",
                 "scripts/firebase-production-release-gate-b138-smoke.js",
                 "scripts/events-review-visibility-b138-smoke.ts"]
for rel in new_protected:
    if rel in contract["protectedFiles"]:
        raise RuntimeError(f"Unexpected historical protection entry: {rel}")
    contract["protectedFiles"][rel] = hashlib.sha256((ROOT / rel).read_bytes()).hexdigest().upper()
contract["lastReviewedChange"] = {
    "changeId": "B138_EVENT_INTELLIGENCE_INDEPENDENT_REVIEW_CANDIDATE",
    "source": "OWNER_AUTHORIZED_THREE_WAY_SOURCE_REVIEW_20261219",
    "activeB138Commit": ACTIVE,
    "activeB138OtaGroup": "f71a0463-5aee-43e8-97bb-b1f48ddd3050",
    "historicalContractSha256": hashlib.sha256(historical_bytes).hexdigest().upper(),
    "historicalContractPath": "scripts/firebase-production-release-gate.contract.json",
    "reviewRegister": "artifacts/event-intelligence-20261218/protection-review/THREE-WAY-REGISTER.json",
    "queryRegister": "artifacts/event-intelligence-20261218/protection-review/QUERY-SURFACE-REGISTER.json",
    "externalUiReview": "artifacts/event-intelligence-20261218/EXTERNAL-UI-REVIEW.json",
    "protectedFilesReviewed": review["mismatchCount"],
    "querySurfacesReviewed": queries["count"],
    "approvedCandidateProtectedPaths": sorted(APPROVED_CANDIDATE),
    "newB138ProtectedPaths": new_protected,
    "productionPublicationApproved": False,
}
TARGET.parent.mkdir(parents=True, exist_ok=True)
TARGET.write_text(json.dumps(contract, indent=2) + "\n", encoding="utf-8")
print(f"b138_contract={TARGET.relative_to(ROOT)} protected={len(contract['protectedFiles'])} query_files={query_surface['fileCount']}")
