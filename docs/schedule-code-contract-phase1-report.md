# Schedule Code Contract Phase 1 Report

> Phase 1B correction (2026-07-15): automatic O-code trainer matching does not require `originalDutyCode`. The authoritative target is now derived by `resolveOrienteeTrainerTarget` from source roster, source sheet/shift, and O-code syntax. For CC/GC rows, source-sheet shift wins over any `N` inside the O-code; only Ambulatory O-code rows use `N` routing syntax to select Night. See `docs/orientee-context-resolution-phase1b-report.md`.

## 1. Shared Contract Location

The authoritative implementation is `functions/shared/domain/scheduleCodes.js`, with declarations beside it and a list-free React Native adapter at `app/scheduleCodeContract.ts`. It is inside the configured Firebase Functions source directory so the deployed Functions package contains the same file consumed by the app and scripts.

## 2. Exact Approved Rules

- `DCC/NCC` are CC Day/Night; `DGC/NGC` are GC Day/Night.
- ER is exactly `D40-D45` and `N40-N45`.
- `D50/N50` are 12-hour CCTT + Bronch Day/Night, never ER.
- `DA` and `DA<digits>` are 12-hour Day Respiratory Assistance duties.
- `OR` is a working 9-hour Operation Room Rotation; `OT` is overtime. Neither is an orientee.
- `PMAH` and `GRADUATION` are out-of-service markers effective from 00:00 on their first calendar occurrence.
- Education is exactly `^9D\d+$`; `9D` and `9DA` are generic 9-duty codes, not Education.
- 9-duty is starts-with-9 or exact `ED, P1, P7, P11, P15, RH1, BR1, C1, OR`. O-codes, `OT`, `PB9`, `BR`, `RH`, `CC`, and `GC` are excluded.

## 3. Consumers Migrated

- `app/useRoster.ts`: shift, time, label, source-label, and leave adapters.
- `functions/rosterSync.js`: normalization, shift/time/label, coverage analysis, orientee precedence, new categories, and cutoff projection.
- `app/components/RosterImport.tsx`: local analyzer delegates to the contract; public shift/time/label helpers already come from `useRoster`.
- `app/EventsScreen.tsx`: shift, area, and orientee inference.
- `app/officialScheduleExport.ts`: area, shift, admin, and export grouping inference.
- `app/OperationsDashboardScreen.tsx`: event code area inference only; UI/layout is unchanged.
- `app/orienteeUtils.ts` and `functions/orienteeMatching.js`: normalization, O-code precedence, parsing, and exact Education predicate.

## 4. Consumers Not Migrated And Why

- Presentation-only heuristics in `app/useRosterCalendar.ts` and swap/scheduling modules remain. They are outside the requested production classifier set and need separate behavior characterization before replacement.
- Events/export/dashboard area enums do not yet expose dedicated CCTT + Bronch or Respiratory Assistance screens. Their code inference is canonical, but existing UI grouping falls back to the stored roster/area or Other. Dashboard redesign was prohibited.
- The dormant local Firestore save implementation inside `RosterImport.tsx` was not expanded with new document fields; normal uploads call `importScheduleManually` and use Functions.

## 5. Before/After Classification Table

| Code | Old App | Old Function | New Canonical | Changed? | Reason |
|---|---|---|---|---|---|
| `9` | ADMIN_DAY; import=admin:day\|\| / ambulatory:day\|\| / cc:day\|\| | ADMIN_DAY; coverage=admin:day\|\| / ambulatory:day\|\| / cc:day\|\| | admin:nine_duty; shift=day; area=-; category=admin_day; hours=9 / ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 / cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9A` | ADMIN_DAY; import=cc:day\|\| / gc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| / gc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 / gc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9A1` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9A2` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9AD` | ADMIN_DAY; import=gc:day\|\| | ADMIN_DAY; coverage=gc:day\|\| | gc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9B` | ADMIN_DAY; import=admin:day\|\| | ADMIN_DAY; coverage=admin:day\|\| | admin:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9C` | ADMIN_DAY; import=admin:day\|\| | ADMIN_DAY; coverage=admin:day\|\| | admin:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9C1` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9CP1` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9D1` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D2` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D3` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D4` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D5` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D6` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9D7` | DAY_SHIFT; import=ambulatory:day\|\| | DAY_SHIFT; coverage=ambulatory:day\|\|education | ambulatory:education_9d; shift=day; area=education; category=education; hours=9 | Yes | Education metadata is now canonical across import consumers. |
| `9DA` | ADMIN_DAY; import=ambulatory:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9EM` | ADMIN_DAY; import=ambulatory:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9N1` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9O` | ADMIN_DAY; import=ambulatory:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9OEM` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9P` | ADMIN_DAY; import=ambulatory:day\|\| / cc:day\|\| / gc:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| / cc:day\|\| / gc:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 / cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 / gc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9P1` | ADMIN_DAY; import=cc:day\|\| | ADMIN_DAY; coverage=cc:day\|\| | cc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9PE` | ADMIN_DAY; import=gc:day\|\| | ADMIN_DAY; coverage=gc:day\|\| | gc:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9Q` | ADMIN_DAY; import=ambulatory:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `9Q1` | ADMIN_DAY; import=ambulatory:day\|\| | ADMIN_DAY; coverage=ambulatory:day\|\| | ambulatory:nine_duty; shift=day; area=-; category=admin_day; hours=9 | No | Parity/normalization only. |
| `ACLS` | VACATION; import=ambulatory:\|\| | VACATION; coverage=ambulatory:\|\| | ambulatory:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `AD` | SUPERVISOR_DAY; import=cc:day\|cc\| | SUPERVISOR_DAY; coverage=cc:day\|cc\| | cc:supervisor; shift=day; area=cc; category=supervisor_day; hours=12 | No | Parity/normalization only. |
| `AMB` | DAY_SHIFT; import=cc:day\|\|ambulatory | DAY_SHIFT; coverage=cc:day\|\|ambulatory | cc:ambulatory; shift=day; area=ambulatory; category=ambulatory; hours=9 | No | Parity/normalization only. |
| `AN` | SUPERVISOR_NIGHT; import=cc:night\|cc\| | SUPERVISOR_NIGHT; coverage=cc:night\|cc\| | cc:supervisor; shift=night; area=cc; category=supervisor_night; hours=12 | No | Parity/normalization only. |
| `BR1` | DAY_SHIFT; import=ambulatory:day\|\|bronchoscopy | DAY_SHIFT; coverage=ambulatory:day\|\|bronchoscopy | ambulatory:clinic; shift=day; area=ambulatory; category=bronchoscopy; hours=9 | No | Parity/normalization only. |
| `C1` | DAY_SHIFT; import=ambulatory:day\|\|racd | DAY_SHIFT; coverage=ambulatory:day\|\|racd | ambulatory:clinic; shift=day; area=ambulatory; category=racd; hours=9 | No | Parity/normalization only. |
| `CC` | DAY_SHIFT; import=ambulatory:day\|cc\| | DAY_SHIFT; coverage=ambulatory:day\|cc\| | ambulatory:area_day; shift=day; area=cc; category=coverage; hours=9 | No | Parity/normalization only. |
| `D` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D1` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D2` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D3` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D4` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D5` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D6` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D7` | DAY_SHIFT; import=gc:day\|gc\| | DAY_SHIFT; coverage=gc:day\|gc\| | gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D8` | DAY_SHIFT; import=gc:day\|gc\| | DAY_SHIFT; coverage=gc:day\|gc\| | gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D9` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D10` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D11` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D13` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D14` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D15` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D17` | DAY_SHIFT; import=gc:day\|gc\| | DAY_SHIFT; coverage=gc:day\|gc\| | gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D19` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D20` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D21` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D22` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D23` | DAY_SHIFT; import=gc:day\|gc\| | DAY_SHIFT; coverage=gc:day\|gc\| | gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D25` | DAY_SHIFT; import=gc:day\|gc\| | DAY_SHIFT; coverage=gc:day\|gc\| | gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D28` | DAY_SHIFT; import=cc:day\|cc\| / gc:day\|gc\| | DAY_SHIFT; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=day; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D29` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D31` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D32` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D35` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D36` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D39` | DAY_SHIFT; import=cc:day\|cc\| | DAY_SHIFT; coverage=cc:day\|cc\| | cc:standard_shift; shift=day; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `D40` | DAY_SHIFT; import=cc:day\|er\| | DAY_SHIFT; coverage=cc:day\|er\| | cc:er_coverage; shift=day; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `D41` | DAY_SHIFT; import=cc:day\|er\| | DAY_SHIFT; coverage=cc:day\|er\| | cc:er_coverage; shift=day; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `D44` | DAY_SHIFT; import=cc:day\|er\| | DAY_SHIFT; coverage=cc:day\|er\| | cc:er_coverage; shift=day; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `D50` | DAY_SHIFT; import=cc:day\|er\| | DAY_SHIFT; coverage=cc:day\|er\| | cc:cctt_bronch; shift=day; area=cctt_bronch; category=cctt_bronch; hours=12 | Yes | Approved CCTT + Bronch classification; no longer ER. |
| `DA` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:respiratory_assistance; shift=day; area=respiratory_assistance; category=respiratory_assistance; hours=12 | Yes | Approved 12-hour Respiratory Assistance duty. |
| `DA1` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:respiratory_assistance; shift=day; area=respiratory_assistance; category=respiratory_assistance; hours=12 | Yes | Approved 12-hour Respiratory Assistance duty. |
| `DA2` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:respiratory_assistance; shift=day; area=respiratory_assistance; category=respiratory_assistance; hours=12 | Yes | Approved 12-hour Respiratory Assistance duty. |
| `DA3` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:respiratory_assistance; shift=day; area=respiratory_assistance; category=respiratory_assistance; hours=12 | Yes | Approved 12-hour Respiratory Assistance duty. |
| `DCC` | OTHER; import=gc:\|\| | OTHER; coverage=gc:day\|cc\| | gc:composite_coverage; shift=day; area=cc; category=coverage; hours=12 | Yes | Approved composite area/shift alignment. |
| `DGC` | OTHER; import=cc:\|\| | OTHER; coverage=cc:day\|gc\| | cc:composite_coverage; shift=day; area=gc; category=coverage; hours=12 | Yes | Approved composite area/shift alignment. |
| `DL` | VACATION; import=cc:\|\| | VACATION; coverage=cc:\|\| | cc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `DS` | SUPERVISOR_DAY; import=cc:day\|cc\| / gc:day\|gc\| | SUPERVISOR_DAY; coverage=cc:day\|cc\| / gc:day\|gc\| | cc:supervisor; shift=day; area=cc; category=supervisor_day; hours=12 / gc:supervisor; shift=day; area=gc; category=supervisor_day; hours=12 | No | Parity/normalization only. |
| `EA` | VACATION; import=admin:\|\| / cc:\|\| / gc:\|\| | VACATION; coverage=admin:\|\| / cc:\|\| / gc:\|\| | admin:leave; shift=-; area=-; category=leave; hours=- / cc:leave; shift=-; area=-; category=leave; hours=- / gc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `ED` | DAY_SHIFT; import=cc:day\|\| | DAY_SHIFT; coverage=cc:day\|\| | cc:nine_duty_equivalent; shift=day; area=-; category=education_shift; hours=9 | No | Parity/normalization only. |
| `EF` | VACATION; import=ambulatory:\|\| / cc:\|\| / gc:\|\| | VACATION; coverage=ambulatory:\|\| / cc:\|\| / gc:\|\| | ambulatory:leave; shift=-; area=-; category=leave; hours=- / cc:leave; shift=-; area=-; category=leave; hours=- / gc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `EL` | VACATION; import=ambulatory:\|\| | VACATION; coverage=ambulatory:\|\| | ambulatory:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `GRADUATION` | OTHER; import=ambulatory:\|\| / cc:\|\| | OTHER; coverage=ambulatory:\|\| / cc:\|\| | ambulatory:out_of_service; shift=-; area=-; category=out_of_service; hours=- / cc:out_of_service; shift=-; area=-; category=out_of_service; hours=- | Yes | Approved out-of-service marker and cutoff derivation. |
| `MTL` | VACATION; import=cc:\|\| | VACATION; coverage=cc:\|\| | cc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `N` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N1` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N2` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N3` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N4` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N5` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N6` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N7` | NIGHT_SHIFT; import=gc:night\|gc\| | NIGHT_SHIFT; coverage=gc:night\|gc\| | gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N8` | NIGHT_SHIFT; import=gc:night\|gc\| | NIGHT_SHIFT; coverage=gc:night\|gc\| | gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N9` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N10` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N11` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N13` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N14` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N15` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N17` | NIGHT_SHIFT; import=gc:night\|gc\| | NIGHT_SHIFT; coverage=gc:night\|gc\| | gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N19` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N20` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N21` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N23` | NIGHT_SHIFT; import=gc:night\|gc\| | NIGHT_SHIFT; coverage=gc:night\|gc\| | gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N25` | NIGHT_SHIFT; import=gc:night\|gc\| | NIGHT_SHIFT; coverage=gc:night\|gc\| | gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N28` | NIGHT_SHIFT; import=cc:night\|cc\| / gc:night\|gc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| / gc:night\|gc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 / gc:standard_shift; shift=night; area=gc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N29` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N31` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N35` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N36` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N39` | NIGHT_SHIFT; import=cc:night\|cc\| | NIGHT_SHIFT; coverage=cc:night\|cc\| | cc:standard_shift; shift=night; area=cc; category=coverage; hours=12 | No | Parity/normalization only. |
| `N40` | NIGHT_SHIFT; import=cc:night\|er\| | NIGHT_SHIFT; coverage=cc:night\|er\| | cc:er_coverage; shift=night; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `N41` | NIGHT_SHIFT; import=cc:night\|er\| | NIGHT_SHIFT; coverage=cc:night\|er\| | cc:er_coverage; shift=night; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `N44` | NIGHT_SHIFT; import=cc:night\|er\| | NIGHT_SHIFT; coverage=cc:night\|er\| | cc:er_coverage; shift=night; area=er; category=coverage; hours=12 | No | Parity/normalization only. |
| `N50` | NIGHT_SHIFT; import=cc:night\|er\| / gc:night\|er\| | NIGHT_SHIFT; coverage=cc:night\|er\| / gc:night\|er\| | cc:cctt_bronch; shift=night; area=cctt_bronch; category=cctt_bronch; hours=12 / gc:cctt_bronch; shift=night; area=cctt_bronch; category=cctt_bronch; hours=12 | Yes | Approved CCTT + Bronch classification; no longer ER. |
| `NCC` | OTHER; import=gc:\|\| | OTHER; coverage=gc:night\|cc\| | gc:composite_coverage; shift=night; area=cc; category=coverage; hours=12 | Yes | Approved composite area/shift alignment. |
| `NGC` | OTHER; import=cc:\|\| | OTHER; coverage=cc:night\|gc\| | cc:composite_coverage; shift=night; area=gc; category=coverage; hours=12 | Yes | Approved composite area/shift alignment. |
| `NS` | SUPERVISOR_NIGHT; import=gc:night\|gc\| | SUPERVISOR_NIGHT; coverage=gc:night\|gc\| | gc:supervisor; shift=night; area=gc; category=supervisor_night; hours=12 | No | Parity/normalization only. |
| `O12AD` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `O12DS` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `O12PD` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `O28` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `O31` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OBR` | OTHER; import=cc:\|\| | OTHER; coverage=cc:\|\| | cc:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC1` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC3` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC4` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC5` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC9` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC10` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC11` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC13` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC14` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC15` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC19` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC20` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC21` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC28` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC31` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC35` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC36` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC39` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC40` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC41` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OC44` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OG8` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OG17` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OG25` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `OG28` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:orientee; shift=-; area=-; category=orientee; hours=- | Yes | RosterImport now uses canonical orientee precedence and metadata. |
| `P1` | DAY_SHIFT; import=ambulatory:day\|\|pft | DAY_SHIFT; coverage=ambulatory:day\|\|pft | ambulatory:clinic; shift=day; area=ambulatory; category=pft; hours=9 | No | Parity/normalization only. |
| `P11` | DAY_SHIFT; import=ambulatory:day\|\|pft | DAY_SHIFT; coverage=ambulatory:day\|\|pft | ambulatory:clinic; shift=day; area=ambulatory; category=pft; hours=9 | No | Parity/normalization only. |
| `P15` | DAY_SHIFT; import=ambulatory:day\|\|pft | DAY_SHIFT; coverage=ambulatory:day\|\|pft | ambulatory:clinic; shift=day; area=ambulatory; category=pft; hours=9 | No | Parity/normalization only. |
| `PALS` | VACATION; import=cc:\|\| | VACATION; coverage=cc:\|\| | cc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `PB9` | VACATION; import=admin:\|\| | VACATION; coverage=admin:\|\| | admin:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `PD` | SUPERVISOR_DAY; import=cc:day\|cc\| | SUPERVISOR_DAY; coverage=cc:day\|cc\| | cc:supervisor; shift=day; area=cc; category=supervisor_day; hours=12 | No | Parity/normalization only. |
| `PMAH` | OTHER; import=ambulatory:\|\| | OTHER; coverage=ambulatory:\|\| | ambulatory:out_of_service; shift=-; area=-; category=out_of_service; hours=- | Yes | Approved out-of-service marker and cutoff derivation. |
| `PN` | SUPERVISOR_NIGHT; import=cc:night\|cc\| | SUPERVISOR_NIGHT; coverage=cc:night\|cc\| | cc:supervisor; shift=night; area=cc; category=supervisor_night; hours=12 | No | Parity/normalization only. |
| `RH1` | DAY_SHIFT; import=ambulatory:day\|\|pr | DAY_SHIFT; coverage=ambulatory:day\|\|pr | ambulatory:clinic; shift=day; area=ambulatory; category=pr; hours=9 | No | Parity/normalization only. |
| `SL` | VACATION; import=ambulatory:\|\| / cc:\|\| / gc:\|\| | VACATION; coverage=ambulatory:\|\| / cc:\|\| / gc:\|\| | ambulatory:leave; shift=-; area=-; category=leave; hours=- / cc:leave; shift=-; area=-; category=leave; hours=- / gc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `TO` | VACATION; import=gc:\|\| | VACATION; coverage=gc:\|\| | gc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |
| `V` | VACATION; import=admin:\|\| / ambulatory:\|\| / cc:\|\| / gc:\|\| | VACATION; coverage=admin:\|\| / ambulatory:\|\| / cc:\|\| / gc:\|\| | admin:leave; shift=-; area=-; category=leave; hours=- / ambulatory:leave; shift=-; area=-; category=leave; hours=- / cc:leave; shift=-; area=-; category=leave; hours=- / gc:leave; shift=-; area=-; category=leave; hours=- | No | Parity/normalization only. |

## 6. Original Duty Code Availability

The workbook date cell contains only its current value. When that value is an O-code, no same-date field contains the prior/original duty. Source sheet, row identity, adjacent schedule history, employee profile, and current `rosterDailyCoverage.orienteeStaff` do not provide a deterministic original duty for that date. New orientee entries therefore expose `originalDutyCode: ""`; no value is inferred from the O-code. The special trainer filter remains unimplemented until an explicit upstream source is approved.

## 7. Out-Of-Service Date Handling

`findFirstOutOfServiceDate(scheduleByDate)` returns the earliest normalized calendar date containing PMAH or GRADUATION. Existing `employeeRosters` import writes will expose `outOfServiceEffectiveDate` and `outOfServiceSourceCode` after re-import. Coverage summaries exclude the employee on the marker date. No Firebase Auth or Directory status is changed; cached-user/login enforcement is a later access-control integration.

## 8. Unknown Codes Remaining

Observed canonical unknowns: none. Arbitrary unapproved values, including `DAN`, remain explicitly `unknown` and non-working.

## 9. Duplicate Lists Removed

The full leave, clinic, Education, supervisor, O-code precedence, 9-duty, ER-range, and composite classification lists were removed from `useRoster.ts`, `RosterImport.tsx`, and `rosterSync.js`. App and Functions orientee predicates now delegate to the same contract.

## 10. Duplicate Lists Remaining

Some screen-specific display/group lists and non-classification scheduling rules remain. They do not redefine the canonical result, but later phases should characterize `useRosterCalendar`, swap suggestions, scheduling-engine projections, and export text parsing before consolidation.

## 11. Behavior Changes

All 157 observed codes now have recognized canonical output. 50 observed codes intentionally differ from at least one Phase 0 consumer: composites, D50/N50, DA family, OR/OT, PMAH/GRADUATION, numeric 9D metadata, and O-code parsing in the local UI analyzer.

## 12. Firebase Read/Write Impact

New Firestore reads: 0. New listeners: 0. New write calls: 0. Existing roster-import writes produce corrected summaries and add derived cutoff fields plus an explicit empty `originalDutyCode` after a future re-import. No Firebase data was accessed in this phase.

## 13. Data Migration Requirement

No standalone migration is required. Existing documents remain readable. A controlled schedule re-import after Functions deployment is required to rebuild persisted coverage classifications and derived cutoff metadata.

## 14. Re-Import Requirement

Re-import the affected schedule period after deploying Functions if corrected D50/N50, DA, OR/OT, out-of-service, composite, and orientee summary data must be reflected in Firestore. Do not re-import before the backend contract is deployed.

## 15. Deployment Requirement

No deployment occurred. A later Firebase Functions deployment is required for backend import behavior. App JavaScript changes require an Expo/EAS Update; no native build is required because dependencies and native configuration did not change.

## 16. Risks

- Original duty remains unavailable for O-code cells, so the approved special trainer filter cannot safely run.
- Existing persisted coverage remains old until controlled re-import.
- CCTT + Bronch and Respiratory Assistance do not yet have dedicated dashboard/Event/export area options.
- Access enforcement for out-of-service cutoff is intentionally deferred; only schedule-derived metadata and coverage exclusion are implemented.
