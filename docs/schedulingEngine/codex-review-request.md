# Scheduling Engine Codex Review Request

## Mode

REVIEW ONLY. DO NOT MODIFY CODE.

## Scope

Review only these paths:

```text
app/schedulingEngine/
app/SchedulingProfileReviewScreen.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
docs/schedulingEngine/
```

## Context

This is the DutySync / Staff Requests Scheduling Engine safe foundation.

Current target phase:

```text
Pre-real-data / Hidden-safe foundation
```

The goal is to confirm that the scheduling engine foundation is isolated, disabled by default, and safe before any hidden route, Firebase read-only adapter, Firebase writes, scheduler logic, or publish flow.

## Critical Safety Rules

The review must confirm all of these:

```text
No Firebase writes exist.
No Firebase imports exist inside app/schedulingEngine.
No real Firebase reads exist yet.
No navigation wiring exposes the screen yet.
Feature flags remain false by default.
No auto-scheduling exists.
No schedule calculation logic exists.
No publish behavior exists.
No current roster/sync/publish behavior is modified.
No existing Firebase employee collections are written.
No schedulingV1_employees collection exists.
Staff Directory / existing employees remains the source of truth.
Scheduling-specific profile data target remains schedulingV1_profiles.
employeeId remains a raw string and preserves leading zeros.
employeeIdNormalized is search/matching only, not primary document ID.
Department/Section must not determine homeGroup.
Existing confirmed profiles must not be overwritten by mapper logic.
Religion group remains Muslim / Non-Muslim / Unknown.
```

## Commands to Run

```powershell
cd C:\projects\DutySync
git status --short
npx tsc --noEmit
git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx docs/schedulingEngine
```

Search checks:

```powershell
Select-String -Path app\schedulingEngine\*.ts -Pattern "firebase|firestore|getFirestore|setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction" -CaseSensitive:$false
Select-String -Path app\schedulingEngine\*.ts,app\*.tsx -Pattern "schedulingV1_employees" -CaseSensitive:$false
Select-String -Path app\schedulingEngine\*.ts -Pattern "employeeIdNormalized|documentId|homeGroup|Department|Section" -CaseSensitive:$false
```

## Report Format Required

Please return:

```text
1. Executive summary
2. Files reviewed
3. TypeScript status
4. Isolation/safety status
5. Feature flag status
6. Firebase read/write status
7. Navigation exposure status
8. Employee ID and normalization status
9. Mapper correctness
10. Profile review/controller correctness
11. Hidden screen correctness
12. Read-only planning correctness
13. Smoke test registry correctness
14. Risks found
15. Required fixes before hidden route
16. Required fixes before Firebase read-only
17. Required fixes before Firebase writes
18. Verdict: PASS / PASS WITH FIXES / FAIL
```

## Do Not Approve If

```text
Any Firebase write exists.
Any Firebase import exists in app/schedulingEngine.
Any navigation route exposes scheduling UI to users.
Any feature flag is true by default.
Any code creates or references schedulingV1_employees as a collection.
Any code uses employeeIdNormalized as the document ID.
Any code modifies existing roster/sync/publish files.
Any code adds auto-scheduling or schedule calculation logic.
```
