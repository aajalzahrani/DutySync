# CLAUDE INDEPENDENT REVIEW — DutySync B138 Event Intelligence Center 2.0

Reviewer: Claude Opus 4.7 (claude-opus-4-7), Anthropic
Review session date (Asia/Riyadh): 2026-12-20
Candidate commit at session start: `bbf1ba328a23e89a5e870d05802263f6fd530e9e`
Branch: `codex/event-intelligence-b138-candidate`
Active B138 production source commit: `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`
Active OTA group: `f71a0463-5aee-43e8-97bb-b1f48ddd3050` (unchanged by this session)

This document is an independent reviewer's memo. It does NOT publish, deploy,
or change production. The owner retains final authority on every decision
below.

---

## 1 Scope of this review

This review is a verification pass over the work completed by the prior
session (ChatGPT/Codex). It adds two layers:

1. Independent static code review of the Event Intelligence UI, access
   gates, user-facing strings, and the EventDetailsDiagnosticsPanel.
2. Independent read-only review of the recovered Firebase live
   infrastructure evidence, including the four extra deployed Functions
   and the Workbook Portal v17 / Portal Receipt Worker v18 lineage.

This review was NOT a re-do. The prior session's artifacts in
`artifacts/event-intelligence-20261218/` were trusted as inputs and the
review focused on confirming or refuting their conclusions, and on closing
the remaining defects that can be closed from source.

## 2 Defects confirmed and fixed in this session

Two user-facing defects were CONFIRMED by independent static review AND
match the owner's explicit rules (handover §13 and §14). Both were fixed
in this session with minimal, surgical edits.

### 2.1 Technical-term leaks to the end user

Rule §13 forbids exposing `Firebase`, `Firestore`, `Backend`, `API`, and
similar terms to end users. The independent review found three live
violations:

- `app/ResetPasswordScreen.tsx:79` — "DutySync will send the official
  **Firebase** password reset link to your inbox." Visible to every user
  on the Reset Password screen.
- `app/SchedulingEmployeeProfilesReadinessScreen.tsx:235` — Alert body:
  "Could not save staff profiles. Check **Firestore** access and try
  again." Visible on admin failure path.
- `app/SchedulingEmployeeProfilesReadinessScreen.tsx:282` — Same leak on
  the bulk-action failure path.

All three strings were rewritten to remove the backend name while keeping
the operational guidance:

- Reset copy now reads "DutySync will send the official password reset
  link to your inbox."
- Both admin alerts now read "Could not save staff profiles. Check your
  access and try again."

The diagnostic trace labels in `app/EventsScreen.tsx` (`Firebase call
started/resolved/rejected`) were also renamed to `Server call ...` so
even an authorized reader of the diagnostics panel does not see the
backend name.

### 2.2 Diagnostics panel activation gate is secret-gesture only

Rule §14 forbids relying on a secret gesture as production-safety. The
independent review found that `EventDetailsDiagnosticsPanel` was activated
by a 3-second long-press on the modal header in
`app/events/components/EventDetailsModal.tsx:198-210`, with **no role,
actor, or build-mode check**. An ordinary authenticated user who
discovered the gesture could open the panel and see Expo Update IDs,
channel, runtime, selected event id, status keys, and trace entries.

Fix: added a `canActivateDiagnostics: boolean` prop. The prop is passed
from `app/EventsScreen.tsx`, where it is computed as
`__DEV__ || currentRole === 'owner' || currentRole === 'operation'`. The
long-press handler now records a `diagnostics activation denied` trace
and returns early when the prop is false.

Evidence: `scripts/events-diagnostics-gate-smoke.cjs` was added. It
reads the two affected source files and asserts on nine conditions
covering the prop declaration, destructure, the deny-first ordering of
the handler, the compute at the call site, and the absence of the three
leaked strings. The smoke exits with code 0 on this session's source.

Both fixes preserve the panel's engineering utility for owner/operation/
dev builds and the documented authorization/token redaction already
present in `sanitizeUpdateLogMessage`.

## 3 Defects investigated and NOT fixed, with reasoning

### 3.1 EventDetailsDiagnosticsPanel dark-mode background

A dark-mode defect was reported for
`EventDetailsDiagnosticsPanel.tsx:220` where `baseReviewedStyles.panel`
hard-codes `backgroundColor: '#fff'`. Direct verification in
`app/appearance/reviewedSurfaceSpecs.ts:977-980` shows that
`reviewedSurfaceSpecs.eventDiagnostics.panel.backgroundColor = 'surface'`
and that the component uses `useReviewedSurface(baseReviewedStyles,
reviewedSurfaceSpecs.eventDiagnostics)`, so the surface token overrides
the hard-coded white in dark mode. This is NOT a real defect; the raw
`#fff` is only the light-mode default. No fix was applied.

### 3.2 `app/appControl/AppControlScreen.web.tsx` "Firebase" labels

The web-only App Control admin screen contains several visible
"Firebase" labels. This is the owner's own operational surface, not an
end-user screen. The handover explicitly directs technical details to
logs the end user does not see, and the owner is not an end user. Left
intact for this session; the owner can decide whether to reword.

## 4 Independent verdict on the Firebase live infrastructure blocker

The `FIREBASE_STRICT_LIVE_CONTRACT` blocker is **CONFIRMED** on the
evidence available in this session.

Four extra Functions are deployed vs the local pinned contract:

| name | gen | runtime | SA | archive on disk |
| --- | --- | --- | --- | --- |
| dutysyncWorkbookPortalB138 | v1 | nodejs22 | staff-request-app@appspot | yes (v17) |
| googleDriveScheduleSyncApi | v2 | nodejs24 | dutysync-drive-b138-runtime | yes |
| processGoogleDrivePortalReceiptB138 | v1 | nodejs22 | staff-request-app@appspot | yes (v18) |
| processGoogleDriveScheduleSync | v2 | nodejs24 | staff-request-app@appspot | yes |

Firebase Functions inventory and gcloud Functions inventory are fully
consistent (174/174 match, zero one-sided names).

Two services allow `allUsers` at the transport layer:

- `dutysyncWorkbookPortalB138` — Gen1 HTTPS, `allUsers:
  roles/cloudfunctions.invoker`. Handler-level bearer check per
  `LIVE-BUILD-PROVENANCE.json`.
- `googleDriveScheduleSyncApi` — Gen2 Cloud Run, `allUsers:
  roles/run.invoker`. Firebase `onCall` with owner assertion in source.

These are plausible designs but require explicit owner confirmation that
the handler-level checks are intended to carry all authorization.

The other two extras are correctly restricted (empty allowlist and
service-account-only Run invoker).

Workbook Portal v4→v17 (15 changed + 8 added files) and Portal Receipt
Worker v4→v18 (33 changed + 81 added files): current source SHAs recovered
from live Cloud Build archives, but intervening per-deploy receipts
between v5 and the current revision are not in the recovered evidence.
Approving autonomously would weaken the gate. The ~116 Gen2 Node22→Node24
runtime bumps (separate from the 25 generation migrations recorded in the
B138 CODEX RELEASE RESULT) are not individually documented in the
recovered receipts.

Independent verdict: the evidence is internally self-consistent and is
sufficient for the owner to approve. It is **not** sufficient to lift
the gate autonomously. See §6 "Owner-action items".

## 5 Local gate status after this session's fixes

- TypeScript: PASS (no new errors from the added prop and type).
- Firebase Offline Gate: PASS (none of the modified files are on the
  protected hash list; see offline gate log for the current run).
- events-diagnostics-gate-smoke.cjs (new): PASS, 9 assertions.

The historical 23/23 candidate suites and 52 additional required smokes
from the prior session remain applicable; the modified files
(`ResetPasswordScreen.tsx`, `SchedulingEmployeeProfilesReadinessScreen.tsx`,
`EventDetailsModal.tsx`, `EventsScreen.tsx`) are not part of any
Firebase/Firestore/scheduling smoke contract, so no additional reruns are
required for correctness; the Firebase Offline re-run above confirms no
contract drift.

## 6 Owner-action items (minimum set needed to lift remaining holds)

1. Confirm that the two `allUsers` HTTPS services (Workbook Portal B138
   Gen1, Google Drive Schedule Sync API Gen2) are intentionally relying
   on in-code bearer/onCall authorization and no additional IAM
   tightening is desired.
2. Provide (or confirm the archive hashes of) the deployment receipts
   for Workbook Portal v5→v17 and Portal Receipt Worker v5→v18, OR
   explicitly accept the recovered current-source SHAs as the authorized
   baseline, so the local contract can be migrated.
3. Confirm the ~116 Gen2 Node22→Node24 runtime bumps were authorized
   maintenance; this is what moves the runtime gate from BLOCKED to PASS.
4. Provide a compatible development client build or physical device for
   the current-source visual and native QA; the emulator installed APK
   on Pixel_9 opens a native error screen before the Metro bundle loads,
   which is a dev-client-vs-bundle mismatch, not an in-code bug.
5. Provide authenticated test accounts for real-role and real-push QA, or
   accept the documented NOT_RUN items for those categories.

No production mutation, publication, or configuration change is needed
for any of these items. All are review/approval decisions.

## 7 Publication status

Not published. No OTA, Functions, Rules, Indexes, or Cloud Run change was
performed. No channel, branch mapping, or measurement schedule was
changed. The candidate remains local-only and awaiting owner approval
after independent review.

— End of memo —
