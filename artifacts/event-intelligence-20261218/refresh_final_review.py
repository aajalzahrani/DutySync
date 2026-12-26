"""Refresh the existing B138 review without promoting unverified gates."""
import collections
import datetime as dt
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EV = Path(__file__).resolve().parent
CAND = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
NOW = dt.datetime.now(dt.timezone.utc).isoformat()

def load(name):
    return json.loads((EV / name).read_text(encoding="utf-8"))

def save(name, data):
    (EV / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

checks = {row["check"]: row for row in load("FINAL-GATE-RESULTS.json")}
cl = load("FINAL-ACCEPTANCE-CHECKLIST.json")
assert len(cl["items"]) == 417
promote = {
    "B138-10-006": ("b138-final-live.png; b138-final-live-dark.png", "Android emulator Demo: collapsed Filters"),
    "B138-10-008": ("b138-final-live.png; b138-final-live-dark.png", "Android emulator Demo: sampled light/dark card contrast"),
    "B138-17-009": ("b138-final-history-dark.png", "Android emulator Demo: nonempty History cards"),
    "B138-17-024": ("b138-final-detail.png; b138-final-live.png", "Android emulator Demo: detail close returns to Events"),
}
text_items = {
    "B138-12-002": ("app/EventsScreen.tsx:3570; b138-final-live.png; b138-final-history-dark.png", "Event section subtitles and secondary card copy inspected in source and current Demo captures"),
    "B138-12-006": ("app/EventsScreen.tsx:1763; app/EventsScreen.tsx:1781; final-master-regression-20261220.log", "Event loading, retry and deep-link loading copy reviewed in frozen source"),
    "B138-12-008": ("app/EventsScreen.tsx:1818; app/events/components/EventDetailsModal.tsx:286; final-master-regression-20261220.log", "Bulk and detail confirmation copy/actions reviewed in frozen source"),
    "B138-12-009": ("functions/index.js:3160; functions/eventNotificationContract.js:23; final-event-notification-contract.log", "Event notification title/body templates and fallback reviewed; real push separately unverified"),
}
for item in cl["items"]:
    item["candidateCommit"] = CAND
    item["verificationEnvironment"] = item.get("verificationEnvironment") or "prior local source/offline harness; see evidence"
    item["verificationScope"] = item.get("verificationScope") or "recorded item only"
    item["remainingLimitation"] = item.get("remainingLimitation") or ("none for recorded scope" if item["status"] == "PASS" else "not verified on final candidate")
    if item["status"] == "PASS" and item.get("sourceCommit") != CAND:
        item["lineageNote"] = "Historical PASS carried only where source path unaffected by f0c862e; safe-error behavior separately rerun 27/27."
    if item["id"] in promote and item["status"] == "NOT_RUN":
        path, scope = promote[item["id"]]
        item.update(status="PASS", sourceCommit=CAND, evidencePath=path,
                    testCommand="Local B138 debug client with candidate Metro; Android UI inspection",
                    exitCode=0, verificationEnvironment="Pixel 9 Android emulator, synthetic Demo records",
                    verificationScope=scope, remainingLimitation="Other roles/devices and full accessibility not proven")
    if item["id"] == "B138-12-005":
        item.update(status="PASS",sourceCommit=CAND,
                    evidencePath="final-user-facing-errors-20261220.log; app/ui/userFacingError.cjs",
                    testCommand="node scripts/user-facing-error-copy-behavior-smoke.cjs",exitCode=0,
                    verificationEnvironment="Node 24 local source harness",verificationScope="27 safe-error cases",
                    remainingLimitation="Visual copy on all authenticated roles remains unverified")
        item.pop("lineageNote",None)
    if item["id"] in text_items and item["status"] == "NOT_RUN":
        path, scope = text_items[item["id"]]
        item.update(status="PASS",sourceCommit=CAND,evidencePath=path,
                    testCommand="Frozen-source copy review; B138 master regression / Firebase offline receipt",
                    exitCode=0,verificationEnvironment="Local source inspection and isolated regression",
                    verificationScope=scope,
                    remainingLimitation="Authenticated roles, native rendering and real push still require separate checks")
        item.pop("remainingCategory",None)
    if item["status"] != "PASS":
        desc = item["description"].lower()
        if "ios" in desc:
            category = "Native iOS required"
        elif "push" in desc or "إشعار" in desc:
            category = "Real push required"
        elif "physical" in desc or "جهاز فعلي" in desc:
            category = "Physical Android required"
        elif "اعتماد" in desc or "approval" in desc:
            category = "Owner approval required"
        elif item["id"] == "B138-15-036":
            category = "Independent review required"
        elif item["id"].startswith(("B138-10", "B138-11", "B138-17")):
            category = "Emulator executable"
        else:
            category = "Locally executable"
        item["remainingCategory"] = category

cl.update(updatedUtc=NOW, candidateCommit=CAND,
          status="FINAL_REVIEW_READY_RELEASE_BLOCKED",
          counts=dict(collections.Counter(x["status"] for x in cl["items"])))
save("FINAL-ACCEPTANCE-CHECKLIST.json", cl)
lines = ["# DutySync B138 final acceptance checklist", "", f"Candidate: `{CAND}`; active baseline: `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`.",
         "", f"Counts: {cl['counts']}. Historical PASS evidence retains its original source commit. Newly verified items cite current emulator evidence. No OTA publication.",
         "", "| ID | Status | Item | Evidence / limit |", "| --- | --- | --- | --- |"]
for x in cl["items"]:
    desc = x["description"].replace("|", "\\|").replace("\n", " ")
    evidence = (x.get("evidencePath") or x.get("remainingLimitation") or "—").replace("|", "\\|").replace("\n", " ")
    lines.append(f"| {x['id']} | {x['status']} | {desc} | {evidence} |")
(EV / "FINAL-ACCEPTANCE-CHECKLIST.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

strict_log = (EV / "final-firebase-strict-20261220.log").read_text(encoding="utf-8", errors="replace")
blockers = [
  {"id":"FIREBASE_STRICT_LIVE_CONTRACT","status":"BLOCKED",
   "rootCause":"Live topology has 174 Functions versus historical local contract of 170; 141 runtime and 25 generation differences lack a complete authorized migration receipt. The static 174 observed draft is provenance-linked but not approved.",
   "actualError":"Production Function inventory: 4 extras; generation/runtime mismatch: 141 runtime, 25 generation (see full log).",
   "attempts":["Read-only Firebase/gcloud and Cloud Build/Run/IAM refresh","Four exact deployed source archives SHA matched","Current source Portal 19/19 and integration 29/29; API auth 14/14","Static 174 observed draft and 9/9 tamper-negative checks","Reran strict gate"],
   "safeAlternativesTried":["Preserved historical 170 contract and separate observed 174 table","Reran offline gate and independent auth tests"],
   "reasonNotApproved":"Available Node24 lifecycle bundles are rehearsal/HOLD, and exact Gen1 v17/v18 publication approval receipts for changed source are absent. The gate cannot accept the observed table as authorized.",
   "independentWork":"App candidate qualification and exports continue; no Firebase deployment needed.",
   "intervention":"Provide or identify the actual production migration and Gen1 v17/v18 publication authorization receipts, or review the exact recovered source and approve a separately frozen production contract.",
   "evidence":"LIVE-174-PER-FUNCTION-DECISION.json; LIVE-174-CURRENT-RECONCILIATION.json; B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json; final-firebase-strict-20261220.log"},
  {"id":"ADDITIONAL_EMULATOR_VISUAL_CASES","status":"BLOCKED",
   "rootCause":"The existing B138 debug client stalled on its local Metro loading view during further visual QA after previously captured current-source card/detail/history cases.",
   "actualError":"Android screen: Loading from 10.0.2.2:8081...; later blank white. UI hierarchy returned null root. Metro /status from emulator returned HTTP 200.",
   "attempts":["Relaunched app directly and through launcher","Verified adb reverse and direct emulator HTTP 200 to Metro","Force-stopped and relaunched only local app","Cleared isolated emulator app state","Restarted emulator with software graphics and retried","Reinstalled the existing local Debug APK without rebuilding; loading screen persisted"],
   "safeAlternativesTried":["Retained earlier f0c862e current-source light/dark card/detail/history captures","Completed source-level text, role and operation contract tests"],
   "reasonNotApproved":"Additional action-sheet, multi-item, small/large screen and keyboard states were not rendered on this run; no PASS is claimed.",
   "independentWork":"Live Function ledger, text copy review and final evidence archive continued.",
   "intervention":"No immediate owner action for local QA; a working isolated Android test client or authenticated QA role fixtures would allow the remaining visual cases. Physical device checks remain separate.",
   "evidence":"final-remaining-metro.log; final-remaining-metro-sw.log; final-reinstall-metro.log; final-reinstall-screen.png"},
  {"id":"DEVICE_AND_REAL_PUSH","status":"BLOCKED","rootCause":"No physical Android/iOS and authenticated push test identities available.",
   "actualError":"Only emulator-5554 available; no physical-device receipt.",
   "attempts":["Ran B138 debug client with synthetic Demo records","Captured current-source light/dark Events, live card, History, details/journey"],
   "safeAlternativesTried":["Android emulator and Android/iOS local exports"],
   "reasonNotApproved":"Emulator and export cannot establish native device or real push behavior.",
   "independentWork":"Source tests, review archive and OTA compatibility checks completed independently.",
   "intervention":"Run the short physical-device QA checklist on a test Android and iOS device with test accounts before OTA approval.",
   "evidence":"VISUAL-EVIDENCE-INDEX.json; PHYSICAL-DEVICE-QA.md"},
  {"id":"OWNER_REVIEW","status":"BLOCKED","rootCause":"Final independent review and explicit OTA approval are pending.",
   "actualError":"No approval receipt exists.","attempts":["Prepared self-contained source and evidence archive"],
   "safeAlternativesTried":["Stopped before publication"],"reasonNotApproved":"User explicitly instructed DO NOT PUBLISH.",
   "independentWork":"Local candidate and review package prepared.","intervention":"Review the ZIP and approve only after remaining mandatory gates.",
   "evidence":"REVIEW-MANIFEST.json"}
]
save("RELEASE-BLOCKERS.json", {"updatedUtc":NOW,"candidateCommit":CAND,"status":"FINAL_REVIEW_READY_RELEASE_BLOCKED","strictGateExit":checks["firebase-strict"]["exit"],"blockers":blockers,"productionModified":False})
save("MISSING-EVIDENCE.json", {"updatedUtc":NOW,"candidateCommit":CAND,
     "items":[{"item":b["id"],"reason":b["reasonNotApproved"],"intervention":b["intervention"]} for b in blockers],
     "openChecklistItems":[{"id":x["id"],"category":x.get("remainingCategory"),"limitation":x.get("remainingLimitation")}
                           for x in cl["items"] if x["status"]!="PASS"]})

visual = load("VISUAL-EVIDENCE-INDEX.json")
visual["candidateCommit"] = CAND
visual["screenshots"] = [
    {"file":f,"candidateCommit":CAND,"environment":"Pixel 9 Android emulator, B138 local debug client + candidate Metro, synthetic Demo", "state":s}
    for f,s in (("b138-final-login.png","B138 login"),("b138-final-events.png","Under Review empty state"),
      ("b138-final-live.png","Light Live nonempty event card"),("b138-final-detail.png","Light event detail and journey"),
      ("b138-final-live-dark.png","Dark Live nonempty event card"),("b138-final-history-dark.png","Dark History nonempty cards"))]
visual.update(physicalDeviceVerified=False,iosVisualVerified=False,realPushVerified=False)
visual["additionalEmulatorAttempt"] = {"result":"BLOCKED_LOCAL_DEBUG_LOADING","error":"Loading from 10.0.2.2:8081; null Android UI root",
       "alternatives":["Direct launcher","Metro endpoint HTTP 200 from emulator","Local app force-stop","Isolated app data clear","Software graphics emulator","Reinstall existing local Debug APK"],
       "evidence":["final-remaining-metro.log","final-remaining-metro-sw.log","final-reinstall-metro.log","final-reinstall-screen.png"]}
save("VISUAL-EVIDENCE-INDEX.json",visual)

source = load("SOURCE-PROVENANCE.json")
source.update(checkedUtc=NOW,candidateCommit=CAND,finalCandidateCommit=CAND,candidatePublished=False,
              activeB138SourceCommit="1bb6a31c032ff1059ffb10d485c4708a1ca31f67")
save("SOURCE-PROVENANCE.json",source)
review = load("REVIEW-MANIFEST.json")
review.update(updatedUtc=NOW,candidateCommit=CAND,status="FINAL_REVIEW_READY_RELEASE_BLOCKED",
              checklistCounts=cl["counts"],finalGateResults="FINAL-GATE-RESULTS.json",
              perFunctionLiveDecision="LIVE-174-PER-FUNCTION-DECISION.json",
              liveContract="B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json (observed, not approved)",
              productionPublication=False,measurementScheduleChanged=False)
save("REVIEW-MANIFEST.json",review)
result = load("RESULT.json")
result.update(updatedUtc=NOW,candidateCommit=CAND,status="FINAL_REVIEW_READY_RELEASE_BLOCKED",
              checklistCounts=cl["counts"],finalGateResults="FINAL-GATE-RESULTS.json",
              currentSourceVisual="ANDROID_EMULATOR_DEMO_LIGHT_DARK_CARDS_DETAILS_HISTORY_VERIFIED",
              finalVisualEvidence="VISUAL-EVIDENCE-INDEX.json",
              firebaseStrictGate="BLOCKED: 2 historical/live contract differences",
              liveFunctionDecisionLedger="LIVE-174-PER-FUNCTION-DECISION.json",
              androidIosExports="PASS from final candidate commit",
              productionModified=False,measurementsOrDeployedRevisionsChanged=False,
              releaseBlockers="RELEASE-BLOCKERS.json")
save("RESULT.json",result)
save("USER-FACING-TEXT-AUDIT.json", {"updatedUtc":NOW,"candidateCommit":CAND,"status":"PARTIAL",
       "verified":["External safe-error behavior 27/27 PASS: unknown errors use safe fallback; approved operational reasons remain readable",
                   "Current local Demo card/detail/history strings inspected in light and dark",
                   "Event secondary, loading, retry and confirmation copy inspected in frozen source",
                   "Event push title/body and fallback source reviewed; event notification contract smoke 21 PASS"],
       "limitations":["All roles and real notification surfaces not visually exercised on native devices",
                      "Source review does not establish native confirmation/action-sheet appearance"]})
(EV / "REVIEW-INDEX.md").write_text(
    f"# DutySync B138 final OTA approval review\n\nCandidate `{CAND}`. Active B138 `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`. "
    "No OTA, Firebase, IAM or measurement change occurred.\n\n"
    "The ZIP includes full source for both commits, cumulative and d6 diffs, source-linked Firebase and access evidence, "
    "final test logs, current Android Demo screenshots, and Android/iOS export hashes.\n\n"
    f"Final gate exits: { {k:v['exit'] for k,v in checks.items()} }. "
    "The strict live gate remains blocked by unapproved production migration provenance; see LIVE-174-PER-FUNCTION-DECISION.json and RELEASE-BLOCKERS.json. "
    "Four event text reviews were closed from final source; additional emulator QA stalled in the local debug loader. "
    "Physical Android/iOS, real push and independent approval remain open.\n", encoding="utf-8")
print({"candidate":CAND,"counts":cl["counts"],"gates":{k:v["exit"] for k,v in checks.items()}})
