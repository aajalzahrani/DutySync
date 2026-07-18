# Phase 4B - On-Duty Supervisors Card and Fixed Call Actions

## 1. Current HEAD

`29e0974e8d5bb4b191e227563ccfe6e06b397fc4` (`Add on-duty supervisors card and call actions`).

## 2. Files Created

- `app/dashboard/supervisors/supervisorTypes.ts`
- `app/dashboard/supervisors/supervisorSelectors.ts`
- `app/dashboard/supervisors/supervisorContacts.ts`
- `app/dashboard/supervisors/OnDutySupervisorsCard.tsx`
- `scripts/dashboard-supervisors-card-smoke.ts`
- `docs/dashboard-supervisors-card-phase4b-report.md`

## 3. Files Changed

- `app/OperationsDashboardScreen.tsx`

The approved CC Night contract update additionally changes only:

- `app/dashboard/supervisors/supervisorSelectors.ts`
- `app/dashboard/supervisors/supervisorTypes.ts`
- `scripts/dashboard-supervisors-card-smoke.ts`
- `docs/dashboard-supervisors-card-phase4b-report.md`

`OperationsDashboardScreen.tsx` and the card UI are unchanged by the contract update.

No coverage selector, Load Stats, DashboardContext, Clinic, Education, Function, rule, index, or native/config file changed.

## 4. Card Placement

The `On-Duty Supervisors` section is inserted immediately after the complete Current/Next `Coverage` card and before `Weekly View`. Existing sections keep their previous relative order. The new section is therefore also before Clinics and Education as required.

## 5. Data Source

The card receives the already committed `today` and `nextCoverage` `CoverageDay` objects from `OperationsDashboardScreen`. `selectOnDutySupervisors()` reads only each object's existing `coverageStaff` array. Before matching codes, it partitions staff using the canonical `coverageStaff[].rosterType` field: only `rosterType === 'cc'` can populate CC rows and only `rosterType === 'gc'` can populate GC rows. Missing or unknown roster types are not inferred from supervisor codes and do not populate either section.

CC and GC records are never combined for supervisor matching, and neither section falls back to the other table. If the expected code is absent from its correct table, its row displays `Not assigned` even when the same code exists in the other table. The selector performs no Firestore read, directory lookup, listener, query, cache operation, or Load Stats derivation.

## 6. Current/Next Behavior

`OperationsDashboardScreen` passes `currentSlot` with `today` and `nextSlot` with `nextCoverage`. These are the same immutable operational slots and coverage days used by the Coverage section. The card does not sample the clock or calculate a date/shift independently.

The selector accepts the existing slot representations and normalizes only the supplied shift code to `DAY` or `NIGHT`. Before 07:00 and after 19:00 boundaries are covered using `buildDashboardContext()` fixtures.

## 7. Day/Night Hours

- Day Shift: `07:00 - 19:00`
- Night Shift: `19:00 - 07:00`

The selected state displays the explicit resolved date label, shift name, and hours.

## 8. CC Day Codes

Exact normalized schedule codes: `AD`, `PD`, `DS`.

## 9. CC Night Codes

Exact normalized schedule codes, in display order: `AN`, `PN`, `NS`.

## 10. GC Day Codes

Exact normalized schedule code: `DS`.

## 11. GC Night Codes

Exact normalized schedule code: `NS`.

No approximate, prefixed, inferred, or generic staff code is accepted.

## 12. Multiple-Name Behavior

All employees from the correct roster table with the same exact expected code are displayed. This includes multiple `AN`, `PN`, or `NS` employees from CC and multiple `DS` or `NS` employees from GC. Their relative order and duplicate representations remain the order supplied by the already loaded `coverageStaff`; the supervisor selector performs no sorting or deduplication.

## 13. Missing-Name Behavior

Every expected code always has a row. When no employee in the correct roster table has the exact expected code, that code badge remains visible and its row displays `Not assigned`. A match from the other table is intentionally ignored.

## 14. Adult CC Phone

`+966539418025`, stored only in `supervisorContacts.ts` under `adultCc`.

## 15. Pediatric CC Phone

`+966539417255`, stored only in `supervisorContacts.ts` under `pediatricCc`.

## 16. General Care Phone

`+966539418024`, stored only in `supervisorContacts.ts` under `generalCare`.

The numbers are service-line constants and are not attached to employee records or stored in Firestore.

## 17. Dial Confirmation Behavior

Each explicit call button opens the existing React Native `Alert.alert` confirmation pattern with `Cancel` and `Call`. Only the confirmed `Call` action proceeds to the corresponding `tel:` URL. The card itself and supervisor rows are not call targets.

## 18. Dial Failure Behavior

The call path checks `Linking.canOpenURL()` before `Linking.openURL()`. Unsupported dialing and thrown dialer errors show a friendly `Call unavailable` alert without exposing an exception or stack trace.

## 19. Accessibility Labels

- `Call Adult CC Supervisor`
- `Call Pediatric CC Supervisor`
- `Call General Care Supervisor`

Buttons include visible text, the fixed phone number, a call icon, `accessibilityRole="button"`, and a minimum height of 62. Current/Next controls expose tab roles, selection state, visible labels, and 44-point minimum height.

## 19A. Two-Column Visual Update

CC and GC now render as two equal-width columns inside the existing card, separated by a restrained vertical divider. Supervisor selection, code order, source-table isolation, and missing-name behavior are unchanged. Call actions use a filled coral treatment with high-contrast navy content, the existing action label, and the fixed phone number shown directly in the button. Long labels and numbers use bounded font fitting so they remain inside their columns on narrow phones.

## 20. Firebase Reads Added

0. The card is a pure projection of data already in dashboard memory.

## 21. Firebase Writes Added

0.

## 22. Listeners Added

0.

## 23. Coverage Calculation Impact

None. `app/dashboard/coverage/coverageSelectors.ts` was not modified. Coverage regression remained 41/41 with 134 old/new deep comparisons and zero mismatches. Supervisors remain excluded from CC/GC/ER coverage counts under the existing behavior.

## 24. Load Stats Impact

None. Phase 3B binding remained 18/18 with zero parity mismatches, Phase 3C freshness remained 16/16, and Load Stats service remained 27/27.

## 25. Functions/Rules/Indexes Impact

No Functions, Firestore rules, or Firestore indexes changed. The four requested Function syntax checks passed.

## 26. Safe Area Impact

None. `SafeAreaView`, edge selection, insets, modal presentation, and dashboard scroll behavior were not changed.

## 27. Test Results

- `npm run typecheck`: PASS.
- `dashboard-supervisors-card-smoke.ts`: 17/17 PASS.
- `load-stats-dashboard-freshness-smoke.ts`: 16/16 PASS.
- `load-stats-dashboard-binding-smoke.ts`: 18/18 PASS; 4 deep comparisons; 0 mismatches.
- `dashboard-coverage-selectors-smoke.ts`: 41/41 PASS; 134 comparisons; 0 mismatches.
- `dashboard-phase0-characterization.ts`: 41/41 PASS.
- `dashboard-context-smoke.ts`: 26/26 PASS.
- `dashboard-education-calendar-smoke.ts`: 15/15 PASS.
- `load-stats-service-smoke.ts`: 27/27 PASS.
- `load-stats-orientee-reminder-smoke.ts`: 14/14 PASS.
- `schedule-code-contract-smoke.ts`: 58/58 PASS.
- `orientee-context-resolution-smoke.ts`: 45/45 PASS.
- Four requested `node --check` commands: PASS.
- `git diff --check`: PASS with line-ending warning only.

The call confirmation and failure paths are covered by source-boundary smoke assertions. A physical dialer was not opened during automated validation and should be checked once on a real device before production release.

## 28. Deployment Requirement

This is an app-only TypeScript/UI change. It requires an EAS Update/OTA for compatible installed runtimes and does not require a native build, Firebase Functions deploy, Firestore rules/index deploy, migration, or data re-import.

## 29. Rollback Steps

Remove the `OnDutySupervisorsCard` import and inserted section from `OperationsDashboardScreen.tsx`, then remove the four `app/dashboard/supervisors` files, the Phase 4B smoke script, and this report. No data, cache, Function, rule, or migration rollback is required.

## 30. Phase 5 Readiness

The implementation and automated regression gates are complete. Phase 5 is safe to resume after the Phase 4B OTA is manually verified for Current/Next names, missing assignments, multiple names, confirmation dialogs, and real-device dialer behavior.

PHASE 4B COMPLETE
ON-DUTY SUPERVISORS CARD ADDED: YES
CURRENT/NEXT MATCH COVERAGE SLOTS: YES
DAY HOURS 07:00-19:00: YES
NIGHT HOURS 19:00-07:00: YES
CC DAY AD/PD/DS DISPLAYED: YES
CC NIGHT AN/PN/NS DISPLAYED: YES
GC DAY DS DISPLAYED: YES
GC NIGHT NS DISPLAYED: YES
MULTIPLE NAMES PER CODE SUPPORTED: YES
FIXED ADULT CC CALL ACTION: YES
FIXED PEDIATRIC CC CALL ACTION: YES
FIXED GENERAL CARE CALL ACTION: YES
CALL CONFIRMATION ADDED: YES
COVERAGE CALCULATIONS CHANGED: NO
LOAD STATS CHANGED: NO
DASHBOARD UI REDESIGNED: NO
SAFE AREA CHANGED: NO
FIREBASE READS ADDED: 0
FIREBASE WRITES ADDED: 0
LISTENERS ADDED: 0
FUNCTIONS CHANGED: NO
FIRESTORE RULES CHANGED: NO
FIRESTORE INDEXES CHANGED: NO
DEPLOY PERFORMED: NO
COMMIT PERFORMED: NO
PHASE 5 SAFE TO RESUME: YES
