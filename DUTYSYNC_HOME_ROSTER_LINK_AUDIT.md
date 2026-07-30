# DutySync Home Roster Link Audit

## Scope And Safety

- Project: `C:\projects\DutySync`
- Production project inspected read-only: `staff-request-app`
- Audit date: `2026-07-29`
- Timezone and operational slot source: `Asia/Riyadh`
- Production writes/deletes: 0
- Firestore Rules changes: 0
- Firebase deploys: 0
- Expo updates: 0
- Events changes: 0
- Personal names and employee IDs are omitted from this report.

## Confirmed Root Cause

The roster and trainer data were present and internally consistent. The false `Off Duty` result was caused by client identity normalization.

The previous `normalizeEmployeeId()` implementation in `app/useRoster.ts` removed every non-digit character. Production orientee IDs are letter-prefixed. A canonical ID such as `A...` was therefore changed into a different digits-only ID before:

1. direct `employeeRosters` document IDs were built;
2. the `employeeIdNormalized` fallback query ran;
3. the AsyncStorage roster cache key was built.

No roster document could match that altered identity, so `useRoster()` returned an empty timeline. `HomeScreen` then rendered its defensive empty state as `OFF`, even though Firestore held a scheduled orientee row.

A second, independent display gap existed in `HomeScreen`: the old `loadHeroTrainees()` path treated the logged-in person only as a possible trainer. It supported trainer-to-orientee display but did not resolve the logged-in orientee back to their trainer.

The suspected generic `result.isOrientee => OFF` branch was not the production-data failure on July 29. The current production roster documents already stored the audited orientee shifts as `DAY_SHIFT`. The app failed before reaching those documents because it queried with the wrong identity.

## Data Path Before The Fix

1. `AppSessionContext` resolves the signed-in `employees` document and stores canonical `employeeId` and `employeeIdNormalized`.
2. `HomeScreen` passes that employee ID to `useRoster`.
3. The old `useRoster.normalizeEmployeeId()` stripped the orientee ID prefix.
4. `currentRosterUploads` selected the current period/upload.
5. `useRoster` built non-existent direct roster document IDs and ran a fallback query with the altered ID.
6. The empty timeline produced no `todayShift`.
7. Home rendered `Off Duty / OFF / No shift today`.
8. Home's trainer loader also returned early because it required an existing `todayShift`.

## Read-Only Production Findings

The safe audit script is `scripts/audit-home-roster-link.ts`. It reads only the four date-scoped coverage documents, current upload metadata, date-scoped manual assignments, and employee-specific identity/roster documents. It contains no Firestore write, delete, or merge call.

Sanitized aggregate for `2026-07-29`:

| Check | Result |
|---|---:|
| Coverage documents found | 4 |
| Scheduled orientees | 10 |
| Orientee identities found | 10 / 10 |
| Orientee directory records found | 10 / 10 |
| Auth-linked orientee identities | 9 / 10 |
| Roster documents containing the date | 10 / 10 |
| Stored orientee rows classified as OFF | 0 |
| Trainers matched by exact existing matcher | 10 / 10 |
| Missing trainers | 0 |
| Active manual assignments read for the date | 0 |
| Raw/canonical employee-document collisions | 0 |
| Normal coverage staff records | 125 |
| Normal Day records | 41 |
| Normal Night records | 38 |
| Orientee IDs incorrectly present in `coverageStaff` | 0 |

All ten audited orientees came from the Ambulatory schedule table and resolved to exact CC Day trainer codes. The audit verified the code, source table, target area, target shift, roster document, upload key, and trainer match without publishing names or IDs.

## Files And Responsible Locations

- `app/useRoster.ts:136` - roster identity normalization now delegates to the alphanumeric canonical roster normalizer.
- `app/useRoster.ts:147` - roster operational slots now come from the existing Riyadh `DashboardContext` clock.
- `app/HomeScreen.tsx:79` - Home prefers `session.employeeId`.
- `app/HomeScreen.tsx:294` - one deduplicated, stale-guarded Home roster-link load reads the existing coverage documents.
- `app/HomeScreen.tsx:353` - Home calls the shared tested resolver.
- `app/HomeScreen.tsx:407` - the rendered Today's Shift card receives the resolved orientee projection.
- `app/homeRosterLink.ts:230` - canonical orientee-to-trainer and trainer-to-orientee resolver.
- `app/rosterIdentity.ts:1` - shared numeric/alphanumeric/Arabic-digit roster identity normalization.
- `app/currentRosterUploads.ts:236` - cache scope delegates to upload freshness policy.
- `app/rosterCacheScope.ts:7` - cache identity includes the upload timestamp as well as the period key.

## Implemented Correction

### Identity

- Numeric IDs still remove non-significant leading zeros: `001306` becomes `1306`.
- Letter-prefixed IDs preserve the prefix and significant zeros.
- Arabic digits and harmless roster punctuation normalize consistently.
- Home uses the canonical session employee ID before route fallback values.

### Orientee Home Projection

- Home locates the orientee by canonical employee ID first.
- Name matching is allowed only when both sides have no employee ID.
- The resolver reuses `resolveOrienteeTargetContext()` and `orienteeMatchesTrainer()`.
- The displayed card uses the real orientee code, resolved Day/Night, target area, and correct time.
- The trainer name and exact duty code are displayed.
- A missing scheduled trainer displays `Trainer: Not found (expected code)`.
- A genuinely unassigned trainer displays `Trainer: Not assigned`.
- Manual assignment lookup is bounded to the orientee's service date and overrides automatic matching when present.

### Coverage Isolation

The Home projection does not write to or merge with `coverageStaff`. `isCoverageCode()` remains false for orientee codes, and production audit found zero orientee identities in normal coverage staff.

### Cache Freshness

The cache scope now contains both the upload key and `uploadedAtMs`. Replacing a workbook for the same period therefore produces a new cache key. Existing `employeeRosters` listeners still provide live authoritative updates while the screen is mounted.

### Request Safety

Home uses a keyed in-memory single-flight/cooldown ref so focus and AppState callbacks cannot start identical parallel coverage loads. A request sequence guard prevents an older employee/date response from committing after a newer request.

## Firestore Read Impact

- Existing scheduled-employee Home behavior already read four date-scoped `rosterDailyCoverage` documents.
- Those same four reads are reused for the orientee projection.
- Normal employees add no new Firestore query.
- Orientee Home adds one bounded date-scoped `orienteeManualAssignments` query so a manual trainer assignment is not silently ignored.
- New listeners: 0
- New writes: 0
- New collections: 0
- Per-employee trainer queries: 0
- Polling/timers: 0

## Employee Regression Result

Normal Day, Night, and real Off records are returned unchanged by the new resolver. The production coverage audit found 41 Day and 38 Night staff records, and no orientee record leaked into normal coverage.

## Tests

- `npm run typecheck` - passed.
- `npx tsx scripts/home-roster-link-smoke.ts` - passed, 28 assertions.
- `npx tsx scripts/home-next-duty-smoke.ts` - passed, 27/27.
- `npx tsx scripts/home-orientee-personnel-file-smoke.ts` - passed, 6/6.
- `npx tsx scripts/orientee-context-resolution-smoke.ts` - passed, 45 checks.
- `npx tsx scripts/schedule-code-contract-smoke.ts` - passed, 58 checks.
- `npx tsx scripts/dashboard-context-smoke.ts` - passed, 26/26.
- `npx tsx scripts/load-stats-orientee-reminder-smoke.ts` - passed, 14 checks.

The focused smoke uses an anonymized snapshot with the same production `rosterDailyCoverage.orienteeStaff`, `coverageStaff`, and `employeeRosters` field structure observed on July 29. It is not a Demo fixture.

## Reupload And Release Impact

- Schedule reupload required: **No.** Current production data is already correct.
- Firebase Functions deploy required: **No.** This correction changes no Function.
- Native Android/iOS build required: **No.** No native dependency or configuration changed.
- Expo Update required: **Yes**, to deliver the client JavaScript correction to the matching runtime.

No update was published by this task. After review, the command is:

```powershell
Set-Location -LiteralPath 'C:\projects\DutySync'
eas update --channel production --environment production --platform all --message "Fix Home orientee roster linking"
```

## Selective ZIP Installation

Expected ZIP:

`C:\Users\abdul\Downloads\DutySync-Home-Roster-Link-Fix-20260729-v2.zip`

The ZIP contains no credentials, production data, `node_modules`, native files, Functions, or Firestore Rules. Dependencies are unchanged, so `npm install` is intentionally not run.

```powershell
$ErrorActionPreference = 'Stop'
$Project = 'C:\projects\DutySync'
$Zip = 'C:\Users\abdul\Downloads\DutySync-Home-Roster-Link-Fix-20260729-v2.zip'
$Extract = Join-Path $env:TEMP 'DutySync-Home-Roster-Link-Fix-20260729'
$Rules = Join-Path $Project 'firestore.rules'
$BeforeRulesHash = (Get-FileHash -LiteralPath $Rules -Algorithm SHA256).Hash

if (-not (Test-Path -LiteralPath $Zip)) { throw "ZIP not found: $Zip" }
if (Test-Path -LiteralPath $Extract) {
  $ResolvedExtract = (Resolve-Path -LiteralPath $Extract).Path
  $ResolvedTemp = (Resolve-Path -LiteralPath $env:TEMP).Path
  if (-not $ResolvedExtract.StartsWith($ResolvedTemp, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Unsafe extraction path: $ResolvedExtract"
  }
  Remove-Item -LiteralPath $ResolvedExtract -Recurse -Force
}
Expand-Archive -LiteralPath $Zip -DestinationPath $Extract -Force

$RejectedEntries = Get-ChildItem -LiteralPath $Extract -Recurse -File | Where-Object {
  $_.Name -eq 'firestore.rules' -or
  $_.FullName -match '[\\/](functions|node_modules|android|ios)[\\/]' -or
  $_.Name -match 'serviceAccount|\.env'
}
if ($RejectedEntries) { throw "Rejected ZIP content: $($RejectedEntries.FullName -join ', ')" }

$Files = @(
  'app\HomeScreen.tsx',
  'app\useRoster.ts',
  'app\currentRosterUploads.ts',
  'app\homeRosterLink.ts',
  'app\rosterIdentity.ts',
  'app\rosterCacheScope.ts',
  'scripts\audit-home-roster-link.ts',
  'scripts\home-roster-link-smoke.ts',
  'DUTYSYNC_HOME_ROSTER_LINK_AUDIT.md'
)

foreach ($Relative in $Files) {
  $Source = Join-Path $Extract $Relative
  $Target = Join-Path $Project $Relative
  if (-not (Test-Path -LiteralPath $Source)) { throw "Missing package file: $Relative" }
  $TargetDirectory = Split-Path -Parent $Target
  if (-not (Test-Path -LiteralPath $TargetDirectory)) {
    New-Item -ItemType Directory -Path $TargetDirectory | Out-Null
  }
  Copy-Item -LiteralPath $Source -Destination $Target -Force
}

$AfterRulesHash = (Get-FileHash -LiteralPath $Rules -Algorithm SHA256).Hash
if ($BeforeRulesHash -ne $AfterRulesHash) {
  throw "STOP: firestore.rules changed. Before=$BeforeRulesHash After=$AfterRulesHash"
}

Set-Location -LiteralPath $Project
npm run typecheck
npx tsx scripts/home-roster-link-smoke.ts
npx tsx scripts/home-next-duty-smoke.ts
npx tsx scripts/orientee-context-resolution-smoke.ts
npx tsx scripts/schedule-code-contract-smoke.ts
npx tsx scripts/dashboard-context-smoke.ts
npx tsx scripts/load-stats-orientee-reminder-smoke.ts
git diff --check
```
