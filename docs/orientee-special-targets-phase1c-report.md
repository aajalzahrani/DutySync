# Orientee Special Targets Phase 1C Report

## 1. Files Changed

- `functions/shared/domain/scheduleCodes.js`
- `functions/shared/domain/scheduleCodes.d.ts`
- `functions/rosterSync.js`
- `functions/orienteeMatching.js`
- `app/orienteeUtils.ts`
- `app/OperationsDashboardScreen.tsx`
- `scripts/orientee-context-resolution-smoke.ts`
- `docs/orientee-context-resolution-phase1b-report.md`
- `docs/orientee-special-targets-phase1c-report.md`

`app/scheduleCodeContract.ts` and `scripts/dashboard-phase0-characterization.ts` were inspected and require no Phase 1C code change. They already consume the shared contract and cover the surrounding behavior.

## 2. Parser Precedence

`resolveOrienteeTrainerTarget` now applies this order without partial matching:

1. Protected non-orientee codes: `OR`, `OT`, `OFF`.
2. Special targets: `^O\d+(AD|DS|PD)$` and exact `OBR`.
3. Ambulatory `OC/OG/ONC/OCN/ONG/OGN` routing.
4. Plain numeric `O<number>`.
5. Unsupported O-prefixed syntax.

The special target is classified through `classifyScheduleCode`. Its canonical area, shift, category, and duration are returned as `targetArea`, `targetShift`, `targetCategory`, and `targetDurationHours`. The source sheet cannot replace the explicit special target.

## 3. O12AD Result

- `valid: true`, `canonical: true`
- `targetResolutionType: special_schedule_code`
- `specialTargetCode: AD`
- `derivedTargetTrainerCode: AD`
- `trainerNumber: ""`
- `orienteeMetadataNumber: "12"`
- CC source classification: CC, Day, `supervisor_day`, 12 hours

`O1AD` and `O999AD` produce the same exact target while preserving metadata values `1` and `999` respectively.

## 4. O12DS Result

The exact target is `DS`, with Day supervisor classification. The metadata number remains `12`; it cannot produce `D12` or participate in automatic trainer matching.

## 5. O12PD Result

The exact target is `PD`, with Day supervisor classification. It cannot match `AD` or `DS`.

## 6. OBR Result

`OBR` resolves to exact target `BR1`. Canonical classification supplies Ambulatory, Day, Bronchoscopy, and 9 hours. It cannot match `BR` or `P1` and no numeric trainer value is invented.

## 7. Numeric Portion And Matching

For `O<digits>AD/DS/PD`, the digits are retained only in `orienteeMetadataNumber`. `trainerNumber` is deliberately empty. Existing stale `trainerNumber` data is ignored whenever the shared resolver identifies a special target. `originalDutyCode` remains independent and is never populated from these codes.

## 8. Automatic Matching Tests

The smoke matrix verifies exact App and Functions matches for `AD`, `DS`, `PD`, and `BR1`; rejects `AD/DS/PD` substitutions, `BR`, `P1`, wrong shift, wrong area, and wrong date; and confirms the same trainer remains reusable. Manual same-date, same-shift, cross-area behavior remains unchanged.

## 9. Local Workbook Rescan

Read-only scanning used repository-local period workbook copies and emitted no employee names or IDs.

| Metric | Count |
|---|---:|
| CC O-code rows | 44 |
| GC O-code rows | 0 |
| Ambulatory O-code rows | 165 |
| Total O-code rows | 209 |
| Canonically resolved rows | 209 |
| Special schedule-code rows | 14 |
| Legacy N-syntax rows | 0 |
| Unresolved rows | 0 |

## 10. Remaining Unresolved Patterns

None in the 209 locally scanned O-code rows.

## 11. App/Functions Parity

React Native and Firebase Functions call the same `functions/shared/domain/scheduleCodes.js` resolver. Their adapters carry the same resolution type, special target, metadata, target classification, and derived exact code. Automatic matching on both sides compares the employee's current schedule code with `derivedTargetTrainerCode` exactly.

## 12. Re-Import Requirement

A controlled re-import of affected CC schedules is required after backend deployment to replace previously unresolved persisted orientee summaries with special-target metadata. Re-importing CC, GC, and Ambulatory together remains the safest period-level release procedure after Phase 1B/1C. No standalone data migration is required.

## 13. Deployment Requirement

No deployment occurred. After review, deploy:

`firebase deploy --only functions:importScheduleManually,functions:processOneDriveScheduleSyncQueue,functions:dailyOrienteeEducationMatchingReminder`

Then publish the app JavaScript through the normal EAS Update process and perform the controlled period re-import. No native build is required because no dependency or native configuration changed.

## 14. Validation Results

- `npm run typecheck`: passed.
- Required Node syntax checks: passed.
- Dashboard Phase 0 characterization: 41/41 passed.
- Load Stats/orientee/reminder smoke: 14/14 passed.
- Schedule-code contract smoke: 58/58 passed.
- Orientee context-resolution smoke: 45/45 passed.
- Roster code census: 157 observed unique codes, zero unknowns.
- `git diff --check`: passed; line-ending warnings only.

New Firestore reads: 0. New listeners: 0. New write paths: 0. Existing import writes carry the new derived fields after re-import. Production Firebase was not accessed.
