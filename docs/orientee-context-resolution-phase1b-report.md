# Orientee Context Resolution Phase 1B Report

> Phase 1C correction (2026-07-15): the previously unresolved `O12AD`, `O12DS`, `O12PD`, and `OBR` families now have approved exact schedule-code targets. The current local result is 209/209 O-code rows resolved and zero unsupported rows. See `docs/orientee-special-targets-phase1c-report.md`.

## 1. Final Source-Based Resolution Rules

The single pure resolver is `functions/shared/domain/scheduleCodes.js` function `resolveOrienteeTrainerTarget`. Its React Native adapter is `app/scheduleCodeContract.ts`.

- CC/GC rows: `sourceShift` or the `Day`/`Night` source sheet controls effective shift. Plain `O<number>` remains in the source roster. `OC<number>` targets CC and `OG<number>` targets GC.
- Ambulatory rows: `OC/OG` target Day; `ONC/OCN/ONG/OGN` target Night. Only this roster context permits the O-code `N` marker to select Night.
- A numeric target produces exactly `D<number>` or `N<number>`. `O` without a number remains a valid orientee with no automatic trainer.
- Automatic matching requires the same date coverage set, exact target area, exact target shift, and exact derived trainer code.
- Manual assignment remains same-date and same-shift, permits cross-area selection, and permits one trainer to serve multiple orientees.

The resolver returns `normalizedOrienteeCode`, `valid`, `canonical`, `sourceRosterType`, `sourceShift`, `targetArea`, `targetShift`, `trainerNumber`, `derivedTargetTrainerCode`, `usedAmbulatoryNightSyntax`, and `warnings`.

## 2. Why originalDutyCode Is Not Needed

`derivedTargetTrainerCode` is determined from source context plus O-code syntax. For example, `O31` on CC Night produces `N31`; no previous or adjacent duty is needed. `originalDutyCode` describes a different concept and remains empty when no independent source exists. The resolver never returns or invents it, and automatic matching does not read it.

## 3. CC Examples

| Source | O-code | Target |
|---|---|---|
| CC Day | `O31` or `OC31` | CC Day `D31` |
| CC Night | `O31` or `OC31` | CC Night `N31` |
| CC Day | `OG12` | GC Day `D12` |
| CC Night | `OG12` | GC Night `N12` |

## 4. GC Examples

| Source | O-code | Target |
|---|---|---|
| GC Day | `O12` or `OG12` | GC Day `D12` |
| GC Night | `O12` or `OG12` | GC Night `N12` |
| GC Day | `OC31` | CC Day `D31` |
| GC Night | `OC31` | CC Night `N31` |

## 5. Ambulatory Examples

| O-code | Target |
|---|---|
| `OC31` | CC Day `D31` |
| `OG12` | GC Day `D12` |
| `ONC31` or `OCN31` | CC Night `N31` |
| `ONG12` or `OGN12` | GC Night `N12` |

## 6. Legacy Compatibility

Outside Ambulatory, `ONC/OCN/ONG/OGN` still resolve a safe C/G target area, but they never override the source sheet shift. They return `canonical: false` and warning `legacy_n_syntax_outside_ambulatory`. Unsupported O-prefixed forms return no derived trainer code instead of guessing.

## 7. Files Changed

- `functions/shared/domain/scheduleCodes.js`
- `functions/shared/domain/scheduleCodes.d.ts`
- `app/scheduleCodeContract.ts`
- `functions/rosterSync.js`
- `functions/orienteeMatching.js`
- `app/orienteeUtils.ts`
- `app/OperationsDashboardScreen.tsx`
- `scripts/dashboard-phase0-characterization.ts`
- `scripts/orientee-context-resolution-smoke.ts`
- `docs/schedule-code-contract-phase1-report.md`
- `docs/orientee-context-resolution-phase1b-report.md`

`app/components/RosterImport.tsx` was inspected but not changed in Phase 1B. Its dormant local Firestore summary implementation does not create `orienteeStaff`; normal uploads use `importScheduleManually` and Functions.

## 8. App/Functions Parity

Both app and Functions import the same resolver implementation. `app/orienteeUtils.ts` and `functions/orienteeMatching.js` contain compatibility adapters only; neither duplicates the O-code resolution matrix. The smoke test compares both adapters against the same CC-to-GC Night case and exact automatic matching cases.

## 9. Local Roster Verification

Read-only verification used only the repository-local `audit-input-period5` copies. No employee names or IDs were emitted.

| Metric | Count |
|---|---:|
| CC O-code rows | 44 |
| GC O-code rows | 0 |
| Ambulatory O-code rows | 165 |
| Total O-code rows | 209 |
| Canonically resolved rows | 195 |
| Legacy N-syntax rows | 0 |
| Unresolved/noncanonical rows | 14 |

Unresolved patterns: `O12AD`, `O12DS`, `O12PD`, `OBR`. All occur outside Ambulatory in the CC Supervisors sheet and are not assigned an invented trainer. No `ONC/OCN/ONG/OGN` row was present in the local period workbooks.

## 10. Re-Import Requirement

Yes, a controlled re-import of affected CC, GC, and Ambulatory period workbooks is required after the corrected Functions are deployed. Existing coverage documents do not reliably retain source sheet/shift, so they cannot all be corrected safely at read time. Do not re-import before backend deployment.

## 11. Persisted Document Migration

No standalone migration is required. Existing documents remain readable. Future imports add source sheet/shift and derived resolution metadata to `orienteeStaff` entries through existing coverage writes; no collection name, document ID, listener, read, or new write path was added.

## 12. Remaining originalDutyCode Limitation

The future special 9-duty manual filter remains unavailable because no reliable independent source for `originalDutyCode` exists. `derivedTargetTrainerCode` must not be reused as original duty.

## 13. Deployment Steps

1. Re-run the validation commands in this report on the intended release commit.
2. Deploy the backend exports that execute corrected import/matching behavior: `firebase deploy --only functions:importScheduleManually,functions:processOneDriveScheduleSyncQueue,functions:dailyOrienteeEducationMatchingReminder`.
3. Publish the app JavaScript changes with the normal EAS Update release process. No native build is required because native dependencies/configuration did not change.
4. Re-import affected CC, GC, and Ambulatory workbooks once through the normal controlled import path.
5. Verify aggregate orientee matched/unmatched/unassigned results for representative Day and Night dates before broad release.

No deployment, Firebase access, or re-import occurred during Phase 1B.

## 14. Rollback Steps

1. Revert only the Phase 1B code in a reviewed rollback commit.
2. Redeploy the same three Functions exports and publish the corresponding app JavaScript rollback.
3. If corrected workbooks were already re-imported, re-import them only if restoration of old derived summaries is explicitly required; the added fields are backward-compatible and can otherwise remain.
4. Re-run characterization, reminder, contract, context-resolution, census, TypeScript, Node syntax, and diff checks.

## 15. Validation

- `npm run typecheck`: passed.
- Node syntax checks for `functions/index.js`, `functions/rosterSync.js`, `functions/orienteeMatching.js`, and `functions/shared/domain/scheduleCodes.js`: passed.
- Dashboard Phase 0 characterization: 41/41 passed.
- Load Stats/orientee/reminder smoke: 14/14 passed.
- Schedule-code contract smoke: 58/58 passed.
- Orientee context-resolution smoke: 37/37 passed.
- Roster code census: 157 observed unique codes; zero canonical classifier unknowns.
- `git diff --check`: required before release and recorded in the final task response.
