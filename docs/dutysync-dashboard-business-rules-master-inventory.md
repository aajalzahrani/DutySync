# DutySync Dashboard and Business Rules Master Inventory

Audit date: 2026-07-15 (Asia/Riyadh)

Repository: `C:\projects\DutySync`

Branch: `master`

Audited HEAD: `160b884641bb72f70f9a07237197ab322b0b13c5` (`Fix swap inbox layout on narrow screens`)

Scope: read-only source and Git-history audit. No Firebase runtime data was read or written.

The working tree was already dirty before this report. The pre-existing changes are preserved: modified `functions/rosterSync.js`; untracked `audit-input-period5/`, `audit-output/`, `docs/audits/DutySync-notifications-ota-preflight.md`, `docs/operations-dashboard-current-state-audit.md`, `scripts/audit-dashboard-excel-firestore-20260714.js`, `scripts/audit-roster-import-regression.js`, `scripts/dashboard-live-audit.cjs`, and `scripts/extract-jul14-roster-audit.js`. The working-tree `functions/rosterSync.js` adds explicit `DGC/NGC/DCC/NCC` classification and extra `__debug` exports; those changes are not in the audited HEAD and were not altered by this audit.

## 1. Executive summary

The dashboard is a 4,847-line screen that owns loading, caching, seven-date live listeners, coverage aggregation, event and Booking overlays, Load Stats, Education matching, manual trainer assignments, quick code changes, export launch, and four nested/full-screen modals. Its production data source is `rosterDailyCoverage/{date}_{cc|gc|admin|ambulatory}` plus settings, Load Stats, events, Bookings, requests, swaps, uploads, and on-call documents.

Confirmed healthy behavior:

- Manual trainer selection currently allows cross-area assignment. Date comes from the selected coverage tile, shift is a hard filter, and area is only a sort preference.
- The shared Education card/modal helper `getEducationOrienteesForCoverageDay()` deduplicates the same date/person/code and is used by both surfaces.
- The dashboard rejects a missing or wrong-context Load Stats document. The shared key is date + shift + group.
- The 06:00 Function explicitly uses the Riyadh calendar date and does not use operational/service date.
- A valid manual assignment is counted as matched, and no 06:00 notification is generated when `unmatched + unassigned === 0`.

Highest-risk findings:

1. There is no canonical 9-duty-equivalent list. There are eight independent runtime code-rule loci, including three near-copies of the roster classifier.
2. A 9-prefixed orientee rule is not implemented. The orientee parser accepts only codes beginning with `O`; manual selection then accepts every available same-shift trainer.
3. `BR` and `RH` are not roster-import equivalents; only exact `BR1` and `RH1` are. `C1` is imported as RACD but has no dashboard tile. Other modules accept broader `BR*`/`RH*` patterns.
4. Dashboard Education matching applies confirmed Booking leave and active `shiftEvents`; the 06:00 backend evaluates raw coverage and therefore can count a trainer whom the UI removed.
5. Dashboard and Load Stats tabs are role-gated, but the global `Dashboard`/`LoadStats` stack routes are not screen-guarded and Firestore rules allow every authenticated user to read and write every document.

Decision: do not refactor the screen until characterization tests lock down date/shift context, code classification, Education matching, Booking/event parity, and permissions. The first implementation artifact should be a shared, versioned code-classification contract consumed by app and Functions.

## 2. Exact current code lists

Eight independent runtime code-rule loci were found: `app/useRoster.ts`, `functions/rosterSync.js`, `app/components/RosterImport.tsx`, `app/OperationsDashboardScreen.tsx`, `app/orienteeUtils.ts`, `functions/orienteeMatching.js`, `app/EventsScreen.tsx`, and `app/officialScheduleExport.ts`. The first three contain near-duplicate roster lists/classifiers.

| Rule/List | Exact values or patterns | File/function/line | Consumers | Duplicates/conflicts |
|---|---|---|---|---|
| Coverage document groups | `cc`, `gc`, `admin`, `ambulatory` | `app/OperationsDashboardScreen.tsx:48`, `loadCoverageDocsByDates()` | Dashboard, Education UI | Same four IDs in `functions/index.js:1994-1997` |
| Clinic code map | `P1`, `P7`, `P11`, `P15` -> PFT; `RH1` -> PR; `BR1` -> Bronchoscopy; `C1` -> RACD | `app/useRoster.ts:121-129`; `functions/rosterSync.js:30-38`; `app/components/RosterImport.tsx:1572-1576` | Roster parsing, labels, coverage | Triplicated; `C1` not displayed by dashboard; export/event logic accepts broader prefixes |
| Education import predicate | `^9D\d+$` (at least one digit) | `app/useRoster.ts:131`; `functions/rosterSync.js:251`; `app/components/RosterImport.tsx:1529` | Shift/type classification and imported `educator9D` | Backend reminder uses `startsWith("9D")`, so bare `9D` differs |
| General admin-day predicate | normalized code `startsWith("9")` after Education check | `app/useRoster.ts:217`; `functions/rosterSync.js:267`; import summary `app/components/RosterImport.tsx:2199` | Schedule label/time/count | Includes arbitrary `9*`; no explicit approved values |
| Short day | normalized code `startsWith("6")`; 10:00-16:00 | `app/useRoster.ts:218,237`; `functions/rosterSync.js:268,285` | Schedule classification | Export treats `6`/`6*` as admin-like |
| Education UI member | category/area `educator9d`, or `^9D\d+$`, or category `education` plus shift `education` | `isEducator9DMember()`, `app/OperationsDashboardScreen.tsx:1627-1635` | Cards, modal, recalculation | Broader by stored category but narrower than backend for bare `9D` |
| 06:00 recipient | normalized code `startsWith("9D")` | `isEducation9DCode()`, `functions/orienteeMatching.js:30-32`; `collectEducation9DStaff()`, `functions/index.js:1971-1991` | Reminder recipients | Includes bare `9D` and any `9D...`, unlike import/UI regex |
| Supervisor day | `DS`, `AD`, `PD` | `app/useRoster.ts:209,257-264`; `functions/rosterSync.js:40,259`; importer `:1528` | Day coverage classification | Duplicated |
| Supervisor night | `NS`, `AN`, `PN` | same functions | Night coverage classification | Duplicated |
| Day coverage patterns | `D`, `D<number>`; `DC`, `DC<number>`; `DG`, `DG<number>`; exact `CC`, `GC`; supervisor day; clinic map; `ED`; 9D | `classifyShift()`, `app/useRoster.ts:202-220`; backend counterpart `functions/rosterSync.js:253-270` | Personal schedule, roster sync | Operational dashboard later uses stored arrays, not this helper |
| Night coverage patterns | `N`, `N<number>`; `NC`, `NC<number>`; `NG`, `NG<number>`; supervisor night | same functions | Personal schedule, roster sync | `D/N >= 40` reclassified as ER during coverage analysis |
| ER pattern | `D40..D45` and `N40..N45` in dashboard inference; importer considers any number `>=40` ER | `app/OperationsDashboardScreen.tsx:1668-1673,1699-1708`; `functions/rosterSync.js:420-421`; `EventsScreen.tsx:1355-1364` | Coverage, quick code changes, events | Upper bound differs: importer has no `<=45`; export restricts 40-45 |
| CC assignable codes | `D1..D39` or `N1..N39` | `getAssignableShiftCodesForTile()`, dashboard `:1699-1708` | Quick code change/manual coverage | This is an editing list, not import classification |
| GC assignable codes | `D1..D30` or `N1..N30` | same | Quick code change/manual coverage | Overlaps CC codes; area context disambiguates |
| ER assignable codes | `D40..D45` or `N40..N45` | same | Quick code change/manual coverage | Import accepts >45 as ER |
| Orientee predicate | `O` or `^O[A-Z0-9]*$`, excluding `OFF*` | `app/orienteeUtils.ts:73-86`; Function copy `functions/orienteeMatching.js:21-28`; importer `functions/rosterSync.js:325-359` | UI, backend reminder, import | App special C/G routing only for ambulatory source; importer routes C/G from any source |
| Leave/non-coverage | `R, EL, V, EF, EA, HL, ND, FD, RD, PB9, PB12, SL, TO, OT, OR, PL, BL, STL, EXL, UL, DL, ML, PTL, MTL, MTEL, ACL, MX, GSO, BLS, NRP, ACLS, PALS, O, OFF` | `functions/rosterSync.js:10-28`; importer copy `app/components/RosterImport.tsx:1522-1526`; labels in `app/useRoster.ts:147-180` | Import, personal schedule | `ED` is a non-coverage label in Function map but explicitly classified as day before that check |
| Dashboard unavailable events | `sick_leave`, `emergency_leave`, `annual_leave`, `death_leave`, `accompany_leave`, `absence`; Booking adds `booking_leave` | dashboard `:49-62`; `bookingScheduleImpact.ts:65-80` | Removes staff from all matching lists | Backend reminder does not apply them |
| Dashboard support events | `overtime`, `time_owing` | dashboard `:62`, `applyEventImpactsToCoverageDay()` | Adds staff | Backend reminder does not apply them |
| Active event statuses | `pending_operation_review`, `approved_schedule_pending_update`, `pending_line_manager_approval`, `line_manager_approved`, `schedule_updated_pending_line_manager_followup`, `schedule_updated_pending_operation_closure`, `schedule_updated_pending_line_manager_closure`, `line_manager_followup_completed`, `operation_closed`, `line_manager_closed` | dashboard `:49-60`; duplicated in `app/useRoster.ts:132-143` | Event query/filter | Duplicated |
| CC areas | `GICU`, `NCCU`, `CVICU`, `CCU`, `PCVICU`, `Old PICU`, `New PICU`, `NICU`, `ICU D` | `app/coverageSettings.ts:32,38-48` | Settings and Load Stats | Separate from numeric code map |
| GC areas | `MH`, `CH`, `WSH`, `RH`, `Adult CCRT`, `Peds CCRT` | `app/coverageSettings.ts:33,50-57` | Settings and Load Stats | `RH` here means Rehabilitation Hospital, while `RH1` means PR Clinic |
| Clinic areas | `pft`, `pr`, `bronchoscopy`, `ambulatory` | `app/coverageSettings.ts:34,65-70` | Dashboard cards/settings | RACD/C1 absent |
| Canonical roles | `employee`, `orientee`, `supervisor`, `line_manager`, `operation`, `owner` | `app/roles.ts:3,15`; aliases in `functions/shared/roleAliases.json` | Tabs and UI actions | Firestore rules do not enforce these roles |
| Dashboard roles | owner, operation, line manager, supervisor | `app/roles.ts:32-42`; `App.tsx:85-132` | Tab visibility | Global route remains registered |
| Manual trainer managers | owner, operation, line manager, supervisor | dashboard `:2334-2341` | Select/change trainer | No backend role check on direct Firestore write |

Git history: the clinic map and `^9D\d+$` copies were introduced together in commit `cb1cdbfe` on 2026-07-07. Manual candidate selection began in `bd230396` and was expanded in `cb1cdbfe` to make code/area suggestions non-blocking. No later commit introduced a canonical 9-duty-equivalent contract.

## 3. Full 9D-equivalent code list

There is **no single current list** that implements the confirmed rule. The exact effective definitions are:

| Current interpretation | Exact values/patterns | Result |
|---|---|---|
| Education 9D in roster import/personal schedule | `^9D\d+$` | `9D1`, `9D2`, etc. are Education day, 07:00-16:00. Bare `9D` does not match this predicate and falls through to generic `9*` admin day. |
| Generic 9-type shift | any normalized code beginning `9` | Admin day, 07:00-16:00. No bounded list exists. |
| Explicit Education day | exact `ED` | Day, 07:00-16:00, but not a 9D reminder recipient. |
| Exact clinic 07:00-16:00 codes | `P1`, `P7`, `P11`, `P15`, `RH1`, `BR1`, `C1` | Day clinic/coverage codes. These are not connected to a 9-orientee eligibility filter. |
| Other exact 07:00-16:00 codes | `CC`, `GC` | Given nine-hour display times, but semantically coverage-area codes, not configured 9-duty equivalents. |
| Reminder recipient | any normalized code beginning `9D` | Bare `9D`, `9D1`, and even nonnumeric suffixes are accepted. |
| Export strict admin | exact `9`, `6`, `9B`, `9C`, or `^9D\d*$` | `app/officialScheduleExport.ts:801-804`; differs from import. |

Therefore the most precise list of codes that the current app visibly configures as 9-hour/9-type candidates is: pattern `9*` (with `9D<digits>` specially classified), exact `ED`, and exact clinic codes `P1`, `P7`, `P11`, `P15`, `RH1`, `BR1`, `C1`. Bare `BR` and `RH` are **not** recognized by roster import or `AMBULATORY_LABELS`; broader export/event inference accepts `BR*`/`RH*`. `C1` is recognized during ambulatory import but is absent from dashboard clinic cards and Load Stats clinic areas.

No trainer-selection function consumes any of these as an eligibility list. The confirmed 9-prefixed orientee restriction is therefore absent.

## 4. Code classification table

| Example code | Current meaning | Area | Effective shift | Education/9 eligible | Orientee | Trainer eligibility/source rule |
|---|---|---|---|---|---|---|
| `9D` | Generic admin day in import classifier; Education recipient in Function | admin/UI may depend on stored category | day, 07:00-16:00 | Backend yes; importer/dashboard regex no | No | Manual: any same-shift trainer |
| `9D1`, `9D2` | Educator 9D | education | day, 07:00-16:00 | Yes | No | Included in trainer pool unless category normalizes to admin; no special orientee filter |
| `9B`, `9C`, `9PE`, arbitrary `9*` | Generic admin day; export has narrower special cases | admin | day, 07:00-16:00 | Not Education recipient unless starts `9D` | No | Dashboard trainer pool removes normalized area `admin` |
| `BR` | Not recognized by roster import map; export/event inference says ambulatory/day | inconsistent | other in core classifier | No | No | May appear only if upstream stored it |
| `BR1` | Bronchoscopy clinic | ambulatory/bronchoscopy | day, 07:00-16:00 | No explicit 9-equivalent link | No | Eligible for any manual day orientee |
| `RH` | GC Rehabilitation Hospital area name; bare shift code not clinic import | GC area/inconsistent | other as shift code | No | No | Ambiguous token |
| `RH1` | PR clinic | ambulatory/pr | day, 07:00-16:00 | No explicit 9-equivalent link | No | Eligible for any manual day orientee |
| `C1` | RACD coordinator only when source roster is ambulatory | ambulatory/racd | day, 07:00-16:00 | No explicit 9-equivalent link | No | In coverage staff; no RACD dashboard tile |
| `P1/P7/P11/P15` | PFT clinics | ambulatory/pft | day, 07:00-16:00 | No explicit 9-equivalent link | No | Eligible for any manual day orientee |
| `D`, `D1..D39` | Day coverage; area derives from roster/group | CC or GC | day, 07:00-19:00 | No | No | Automatic match by number/code + area + shift; manual by shift only |
| `N`, `N1..N39` | Night coverage | CC or GC | night, 19:00-07:00 | No | No | Same |
| `D40..D45` / `N40..N45` | ER in dashboard/editor/export | ER | day/night | No | No | Automatic can match target ER; importer also treats >45 as ER |
| `DC*`, `DG*` | Explicit CC/GC day | CC/GC | day | No | No | Area-bearing classifier |
| `NC*`, `NG*` | Explicit CC/GC night | CC/GC | night | No | No | Area-bearing classifier |
| `DS/AD/PD` | Supervisor day | source roster area | day | No | No | May enter on-duty trainer pool unless stored area is admin |
| `NS/AN/PN` | Supervisor night | source roster area | night | No | No | Same |
| `O` | Orientee, no trainer number | source area | `current`, resolved from selected context | No | Yes | Unassigned unless valid manual assignment |
| `O21` | Orientee targeting trainer number 21 | source area | current/selected, or night if suffix contains N | No | Yes | Automatic exact number + area + shift; manual same shift |
| `OC21` | Ambulatory source routes to CC day trainer 21 | CC | day | No | Yes | App routing only when source is ambulatory; importer routes C from any source |
| `ONC21` / `OCN21` | Ambulatory source routes to CC night trainer 21 | CC | night | No | Yes | Same |
| `OG21` | Ambulatory source routes to GC day trainer 21 | GC | day | No | Yes | Same |
| `ONG21` / `OGN21` | Ambulatory source routes to GC night trainer 21 | GC | night | No | Yes | Same |
| `O9`, `O9D` | Valid orientee syntax; numeric target may be 9 | source area | selected/current | No special rule | Yes | No 9-duty filter; `O9D` is treated as a specific trainer code target for automatic matching |
| Code beginning `9` without `O` | Staff/admin code, not orientee | admin/education | day | Depends on 9D predicate | No | Cannot invoke an orientee-specific rule today |
| Leave list above | Non-coverage/vacation | none | none | No | `O` is separately parsed before leave in new Function importer | No |

All principal parsers trim, uppercase, remove whitespace, and usually strip non-alphanumeric characters. Numeric employee IDs and trainer numbers have leading zeros removed. Code behavior is not universally identical: export extracts a token from labels, event inference uses broad prefixes, while roster import relies on exact maps and regexes.

## 5. Trainer eligibility matrix

| Rule | Automatic | Manual | Education UI | 06:00 backend | Conflict |
|---|---|---|---|---|---|
| Date | Selected coverage-day document | Selected tile date; assignment stores same date | Tile day, normally `weeklyCoverage[n].date` | Riyadh calendar date | UI Education labels are service-date-relative, backend is calendar-date |
| Shift | Required by `trainerMatchesOrienteeShift()` | Hard required | Education tile itself forces default day, but explicit night targets remain night | `selectedShift="day"`, but explicit night target wins | Education can contain both day and night orientees |
| Area | Required | Not required; same area sorted first | All coverage groups are pooled | Required for automatic matching | Manual cross-area agrees with confirmed rule |
| Trainer number/code | Required | Suggestion only | Status derives from auto/manual | Required for automatic | Manual intentionally overrides |
| 9-duty special filter | None | None | None | None for matching; recipient filter is only `9D*` | Confirmed rule missing |
| Excluded/admin/orientee removal | Excluded and orientee removed; normalized admin removed from pool | Same pool | Same | Excluded/orientee/admin removed from raw pool | Stored area quality affects admin removal |
| Dedupe | Pool by person+code; orientees by date/person/code in Education | Pool by person+code; already-taken trainers removed | Same | Pool by person+code; recipients by employee ID | One person on two codes remains two pool entries |
| Booking leave | Applied before UI pool | Applied before UI pool | Applied | Not applied | Backend/UI parity defect |
| `shiftEvents` | Applied before UI pool | Applied before UI pool | Applied | Not applied | Backend/UI parity defect |
| Imported trainer name only | Not a match | Stored manual name without present same-shift member is unmatched | Unmatched | Unmatched | Correctly avoids name-only success |
| One trainer for multiple orientees | Automatic matcher can reuse the same trainer | Candidate UI hides trainers already used by another row | Mixed | Automatic can reuse | Owner decision required |

Automatic matching is implemented in `orienteeMatchesTrainer()` (`app/orienteeUtils.ts:290-329`) and duplicated in `functions/orienteeMatching.js:143-160`. Manual candidates are built in `getAvailableTrainersForOrientee()` (`app/OperationsDashboardScreen.tsx:2794-2871`).

## 6. Orientee code matrix

| Pattern | Imported/stored fields | Effective context | UI/reminder behavior |
|---|---|---|---|
| `O` | `trainerNumber=""`, source roster, `targetShift="current"`, unassigned | `current` resolves to selected tile/card shift | Included in Education all-area list; unassigned absent valid manual assignment |
| `O<number>` | Number stripped of leading zeros; source area; current shift | Selected context, unless stored explicit shift | Automatic number match; otherwise unmatched |
| `OC<number>` | Importer: CC/day; app helper: CC/day only for ambulatory source | CC/day | Cross-area auto match possible from ambulatory source |
| `ONC<number>`/`OCN<number>` | CC/night | CC/night | Included even in Education tile because Education does not filter target shift |
| `OG<number>` | GC/day | GC/day | Same |
| `ONG<number>`/`OGN<number>` | GC/night | GC/night | Same |
| Ambulatory `O<letters><number>` without C/G/N | Target ambulatory if residual letters+digits, otherwise unassigned | day | Automatic may require exact derived code |
| 9-prefixed code | Not an orientee unless it begins with `O` | none | Special confirmed rule is not reachable |
| Education-specific orientee | No dedicated pattern exists | All valid O-codes from all coverage docs | Reminder and Education UI collect the same general orientee population |

`current` is a stored legacy/import value meaning "use the selected operational/card context." It is resolved by `resolveOrienteeTargetContext()` (`app/orienteeUtils.ts:231-262`) and the backend copy. Raw `current` can remain in Firestore and manual-assignment keys; UI rows convert it to Day/Night. Legacy manual assignments with `targetShift=current` are accepted in the selected context.

The same person can acquire different contexts if multiple source rows/codes exist. `collectOrienteeStaff()` initially distinguishes code+target fields, while Education dedupe later collapses by date+employee ID+code, ignoring target area/shift. Education does not truly force every orientee to Day: it supplies Day as fallback, but stored night targets remain night. Thus Night-target orientees are included in the Education totals and reminder.

## 7. Matched/unmatched/unassigned matrix

Definitions are aligned between `buildOrienteeDetailsRows()` (`app/OperationsDashboardScreen.tsx:2053-2123`) and `evaluateEducationMatches()` (`functions/orienteeMatching.js:246-271`):

| Location/status | Matched | Unmatched | Unassigned | Manual |
|---|---|---|---|---|
| App | Valid automatic trainer in pool | Number or manual reference exists, but no valid trainer | No number/reference and no trainer | Valid referenced trainer is present on target shift |
| Function | Same | Same | Same | Same |

| Case | Dashboard UI | 06:00 backend |
|---|---|---|
| No trainer number | Unassigned | Unassigned |
| Number exists; trainer absent | Unmatched | Unmatched |
| Imported/free-text trainer name exists only on orientee row | Not consulted; without number, unassigned | Same |
| Manual assignment name/ID exists; trainer absent | Unmatched | Unmatched |
| Manual assignment; trainer present on target shift | Manual, counted matched | Manual, counted matched |
| Manual assignment; trainer present only on wrong shift | Unmatched | Unmatched |
| Cross-area manual assignment, same shift | Manual/matched | Manual/matched |
| 9-prefixed/O9 orientee with non-9 day trainer | Manual/matched if same shift; no special check | Same |
| Duplicate date/person/code rows | One Education row | One row |
| Trainer removed by confirmed Booking | Unmatched/unassigned based on reference | Still potentially matched from raw coverage |
| Trainer removed by active `shiftEvent` | Unmatched/unassigned | Still potentially matched from raw coverage |

## 8. Manual trainer flow

1. Education/coverage tile opens `CoverageStaffModal`; it reads up to 200 active `orienteeManualAssignments` for the tile date (`:2489-2495`).
2. `buildOrienteeDetailsRows()` resolves each orientee's date, target area, target shift, auto trainer, and current manual trainer.
3. Select/Change Trainer opens a nested transparent modal (`:3481-3609`).
4. `getAvailableTrainersForOrientee()` pools the selected tile's adjusted day, night, and coverage staff; removes excluded, orientee, and admin members; deduplicates person+code; and removes trainers already assigned to another displayed orientee.
5. Target shift is a hard filter. Code match and target area only add "Suggested" and sorting priority. Cross-area candidates remain visible.
6. Search is local over name, IDs, area/category/roster, shift, code, and label.
7. Selection opens a confirmation state. Selecting the unchanged current manual trainer exits without a write.
8. Save writes one merged document to `orienteeManualAssignments/{date}_{sanitized-orientee-key}`. The logical key is `date|targetArea|targetShift|orienteeCode|person` (`:1941-1950`, `:2904-2945`).
9. Change Trainer updates the same document when its ID is known. No delete/deactivate UI exists.
10. Firestore trigger `notifyOrienteeTrainerAssignmentChanged` sends a notification only when trainer identity changed and orientee code starts with `O`.

Current answers: cross-area yes; selected date yes; same effective shift yes; special 9-duty filter no; area affects order only; unavailable trainers removed only when the app's adjusted pool removes them; assignment fallback requires same date+target area+target shift and cannot reuse another context.

## 9. Date/shift matrix

Test anchor: Tuesday 2026-07-14, Asia/Riyadh. App calculations use device-local `Date`; the values below assume the device timezone is Riyadh.

| Time | Calendar date | Current service slot | Next slot | Education `Today 9D` / `Tomorrow 9D` | Default Load Stats | 06:00 reminder |
|---|---|---|---|---|---|---|
| 05:59 | Jul 14 | Jul 13 NIGHT | Jul 14 DAY | Jul 13 / Jul 14 | Jul 13 NIGHT | Not running |
| 06:00 | Jul 14 | Jul 13 NIGHT | Jul 14 DAY | Jul 13 / Jul 14 | Jul 13 NIGHT | Inspects Jul 14 calendar date |
| 06:59 | Jul 14 | Jul 13 NIGHT | Jul 14 DAY | Jul 13 / Jul 14 | Jul 13 NIGHT | Scheduled run already targeted Jul 14 |
| 07:00 | Jul 14 | Jul 14 DAY | Jul 14 NIGHT | Jul 14 / Jul 15 | Jul 14 DAY | n/a |
| 18:59 | Jul 14 | Jul 14 DAY | Jul 14 NIGHT | Jul 14 / Jul 15 | Jul 14 DAY | n/a |
| 19:00 | Jul 14 | Jul 14 NIGHT | Jul 15 DAY | Jul 14 / Jul 15 | Jul 14 NIGHT | n/a |
| 23:59 | Jul 14 | Jul 14 NIGHT | Jul 15 DAY | Jul 14 / Jul 15 | Jul 14 NIGHT | n/a |

Sources: `getOperationalShiftContext()`/`getOperationalShiftSlots()` in `app/shiftTiming.ts:35-84`; Education uses `weeklyCoverage[0]` and `[1]` (`dashboard :720-742`); weekly coverage starts at current service date (`:823-832`); Function uses `toRiyadhIsoDate()` and `.timeZone("Asia/Riyadh")` (`functions/index.js:2053-2082`). Clinics use the next non-Friday/Saturday dates. Route-supplied Load Stats date/shift overrides the clock.

Boundary risks: `loadDashboard()` captures slots at `:367`, but `loadWeeklyRosterCoverage()` and `loadOperationalCoveragePair()` call `new Date()` independently (`:824`, `:916`), and `buildCoverageDay()` calls it again (`:935`). A 07:00 or 19:00 crossing during one load can combine contexts before stale-response protection notices, because the request key is based only on the first capture.

## 10. Dashboard component/page map

```text
MainTabs/DashboardTab
  OperationsDashboardScreen
    Live summary + refresh
    CoverageShiftBlock -> CoverageTile
    WeeklyBar rail
    ClinicsDayCard -> ClinicTile
    Education -> ClinicTile Today/Tomorrow
    On-call rail
    Requests summary
    Schedule status
    OfficialScheduleExportModal
    CoverageStaffModal (full screen)
      Staff List tab
      Load Stats tab
      Education rows and Refresh Matches
      Trainer selector modal
      Staff action modal
      Quick-code modal
```

| Card/action | Data source | Date/shift/area | Result |
|---|---|---|---|
| Live Day/Night | adjusted current/next coverage | operational slots, all CC+GC+ER | Summary only |
| Coverage CC/GC/ER | adjusted `rosterDailyCoverage` + Load Stats | exact current/next slot and group | Full-screen staff/load modal |
| Weekly View | seven adjusted coverage days | service date forward | Visual only |
| Clinics | coverage staff + clinic Load Stats | next business dates, clinic category | Same modal |
| Education | coverage staff + all-area orientees | weekly index 0/1; fallback day | Same modal with matching actions |
| On-call | `onCallDaily/{calendar date}` | calendar date forward seven | Display only |
| Requests | latest 200 requests + 160 swaps | not date-scoped | Display only |
| Schedule status | four `rosterUploads` summary docs | latest upload | Display only |
| Export | shared export modal | user-selected | Separate modal/service |

The summary dashboard should retain live totals, key gaps, and links. Coverage Staff, Education matching, Load Stats editing, Clinics, and export are naturally separate pages because they own searches, writes, tabs, and large state. Shared selectors/services should remain reusable. `OperationsDashboardScreen` currently owns too much state: 31 `useState` calls plus 10 effects, 14 memos, cache refs, and modal internals in one 4,847-line file.

## 11. Safe Area audit

| Screen/modal | Top safe area | Bottom safe area | Status bar | Risk |
|---|---|---|---|---|
| Main dashboard | `edges=['top']` | Not an edge; shared scroll has 120px bottom padding | Global non-translucent | Generally visible above floating tab, but fixed padding is not inset-derived |
| CoverageStaffModal | top+bottom edges plus explicit `insets.top+8` and `insets.bottom` padding | yes, duplicated | Full-screen modal | Safe from notch/home indicator; can over-pad because SafeAreaView and manual insets both apply |
| Trainer selector | top+bottom safe wrapper | yes | `statusBarTranslucent` | Close control is safe, but search/list has no `KeyboardAvoidingView`; keyboard can cover candidates/actions |
| Staff action modal | top+bottom | yes | translucent | Nested modal stacking/accessibility and max-height risk |
| Quick-code modal | top+bottom | yes | translucent | Multiline reason input has no keyboard avoidance |
| LoadStatsScreen | top+bottom | yes | global non-translucent | Inputs are scrollable but no keyboard avoidance; otherwise safe |
| Home | top+bottom | yes | global non-translucent | Low risk |
| Official export modal | safe-area and keyboard handling in its own module | yes | modal-specific | Lower risk than dashboard nested sheets |

Main close buttons are inside safe wrappers and should not overlap a notch. The modal wrapper is safe on iOS/Android but inconsistent and duplicated. The most concrete risks are keyboard overlap in trainer/quick-code sheets, fixed 120px tab clearance rather than actual bottom inset, double inset padding in the full-screen modal, and nested transparent modal behavior on narrow/landscape devices.

## 12. Load Stats trace

- Canonical key helper: `loadStatsContextId(date, shift, group)` -> `${date}_${SHIFT}_${GROUP}` (`app/loadStatsContext.ts:7-8`).
- Dashboard reads six exact CC/GC/ER documents for current+next slots and validates stored `date`, `shift`, and `group` (`dashboard :1383-1404`). Missing or wrong payload is omitted and rendered as no submitted stats.
- Clinic modal reads exact `${date}_CLINIC_CLINICS` but does not validate stored payload fields (`:2544-2568`).
- `LoadStatsScreen` reads the exact key and clears inputs before applying a found document (`:92-123`), but does not call `isExactLoadStatsContext()` on the payload.
- Save merges exact date/shift/group, areas, totals, timestamp, and updater (`LoadStatsScreen.tsx:139-171`).
- The screen has no request sequence/cancellation guard. A slower prior selection can overwrite a newer group's state. Group change clears hours, but asynchronous completion can still race.
- Route context is authoritative while `routeContextActive` is true; choosing period/shift exits route context.

Context carry-over proof:

| Transition | Key changes | Dashboard protection | LoadStats screen protection |
|---|---|---|---|
| Jul 14 Day CC -> Jul 14 Night CC | yes | exact key+payload validation | exact key read; no payload validation/race guard |
| Jul 14 Day CC -> Jul 15 Day CC | yes | same | same |
| CC -> GC | yes | same | hours reset; async race remains |
| Prior card -> new dashboard card | yes | selected modal effect resets by date/shift/area | `viewSelected` can remain an object snapshot if background summary refreshes without changing the selected prop |

Normal exact-key behavior prevents intentional fallback/carry-over. Residual risks are malformed data at the correct document ID, races, and stale selected object snapshots, not "latest document" fallback.

## 13. Bookings/shiftEvents impact

| Impact source | Dashboard coverage | Trainer UI | Education UI | 06:00 backend |
|---|---|---|---|---|
| Confirmed Booking leave | Removes employee on affected dates | Removed from pool | Counts/matches recalculated | Ignored |
| Unavailable `shiftEvents` | Removes by date and optional shift | Removed | Recalculated | Ignored |
| `code_change` | Moves/updates member if source member found | New code/area/shift feeds pool | May add/remove Education classification | Ignored |
| `overtime`, `time_owing` | Adds support member | Added | May affect pool | Ignored |

Booking statuses accepted: `approved`, `confirmed`, `accepted`, `completed`, plus normalized text containing approved/confirmed. Explicitly blocked: pending, rejected, cancelled/canceled, withdrawn, draft, deleted, confirmation sent. Booking leave types are further gated by `isScheduleImpactingBookingLeave()` and converted to leave abbreviations. Queries use `periodLabels array-contains` with limit 300 per period (`app/bookingScheduleImpact.ts:99-125`).

Dashboard event statuses are the ten active values listed in section 2. Event queries are per date with `array-contains affectedDates`, status `in`, limit 120. The live listeners and explicit load queries duplicate those date queries.

## 14. Education trace

- `Today 9D`: `weeklyCoverage[0]`, which is current **service date**, not guaranteed calendar date before 07:00.
- `Tomorrow 9D`: `weeklyCoverage[1]`, one calendar day after service-date start.
- Educator count: filtered `coverageStaff` using `isEducator9DMember()`; excluded members removed.
- Orientees: all valid O-code rows from all four coverage documents for that day, deduped by date + normalized employee ID + code (or name+code+source when no ID).
- Card and modal both call `getEducationOrienteesForCoverageDay()` (`:2126-2151`), so they share the same total.
- Modal rows include automatic and manual matches. Trainer pool spans all areas and both shifts, then matching applies each orientee's target shift.
- Both day and explicit night orientees are included. Education uses Day only as fallback for `current`.
- Current 9D UI and 06:00 recipient definitions differ: UI supports category metadata/`^9D\d+$`; backend accepts `startsWith('9D')` only.

Confirmed bugs/conflicts: no 9-prefixed orientee trainer restriction; backend lacks Booking/event parity; bare `9D` predicate mismatch; C1/RACD hidden from cards; service-date Education labels differ from confirmed calendar-date reminder semantics. Whether Education UI itself should be calendar-date based is an owner decision; only the 06:00 rule is already confirmed.

## 15. Notification trace

### Education 06:00

`dailyOrienteeEducationMatchingReminder` runs `0 6 * * *` in `Asia/Riyadh` (`functions/index.js:2053-2101`). It reads four exact calendar-date coverage documents, collects every O-code orientee, collects recipients whose raw schedule code starts `9D`, reads up to 200 active manual assignments, and evaluates matching with Day fallback. It sends only when unmatched+unassigned is nonzero.

One deterministic notification document is created per date+recipient using a SHA-1-derived ID. A transaction checks both current and legacy IDs, so retries do not duplicate the notification. Message contains aggregate unmatched/unassigned counts. It does not apply Bookings or `shiftEvents`; cross-area valid manual matches count; 9-hour clinic equivalents do not receive it; only `9D*` does.

### Trainer assignment

`notifyOrienteeTrainerAssignmentChanged` watches `orienteeManualAssignments/{assignmentId}`. It ignores inactive/deleted/non-O assignments and unchanged trainer identity. It resolves the orientee recipient by ID, then name fallbacks, checks access eligibility, and creates a deduped `trainer_updated` in-app/push notification. The message includes trainer display name.

### Push delivery

`sendPushOnNotificationCreated` checks recipient/access, resolves enabled device targets, submits Expo push tickets, records ticket/failure metadata, and queues receipt checks. `processPushDeliveryReceipts` runs every 30 minutes and disables invalid targets. Delivery retries exist at the receipt layer; notification-document dedupe prevents repeated Education logical events.

## 16. Permissions matrix

Legend: UI means normal visible path. Direct means a registered route can be addressed with a signed-in session. Firestore rules currently authorize every authenticated read/write.

| Feature | Owner | Operation | Supervisor | Line manager | Employee | Orientee |
|---|---|---|---|---|---|---|
| Dashboard tab | yes | yes | yes | yes | no | no |
| Direct `Dashboard` route | registered; no screen guard | same | same | same | route can render | route can render if navigated directly |
| Load Stats card/view | yes | yes | yes | yes | no normal card | no |
| Load Stats edit | yes | yes | yes | yes | screen has no save-role guard | screen has no save-role guard |
| Education view | yes | yes | yes | yes | direct route can view | direct route can view |
| Select/change trainer | yes | yes | yes | yes | hidden by screen role check | hidden |
| Refresh Matches | visible in Education regardless manager check | same | same | same | direct route can invoke read | direct route can invoke read |
| Export | yes | yes | no | no | no | no |
| Add event/quick code change | yes | yes | yes | yes | no | no |
| Legacy staff adjustment | disabled for everyone (`canAdjust=false`) | disabled | disabled | disabled | disabled | disabled |
| Direct Firestore read/write | authenticated user allowed globally | same | same | same | same | same |

UI gating is not a security boundary. `firestore.rules:4-6` is `allow read, write: if request.auth != null`; it does not enforce owner/operation/supervisor/line-manager distinctions, document context, or employee ownership. The backend assignment trigger validates notification eligibility, not authorization of the originating assignment write.

## 17. Firebase consumption

Counts below are source-level operations, not billed-document guarantees. Query result sizes affect billed reads.

| Action | Reads | Writes | Listeners/limits | Duplicate/risk |
|---|---|---|---|---|
| Open dashboard, valid cache/cooldown | 4 upload docs + requests query 200 + swaps query 160 | AsyncStorage only | Up to 7 event listeners after summary | Cache path still hits live summary/status data |
| Full dashboard load | 51-55 direct doc reads plus 7 event queries, 1-2 Booking period queries, 2 request/swap queries; about 61-66 source calls | AsyncStorage only | 7 live event listeners, each limit 120 | Current/next coverage docs duplicate weekly reads; event query duplicates listener source |
| Manual refresh | Same authoritative loader; force bypasses cooldown | AsyncStorage metadata | Existing in-flight same request key dedupe | Forced vs normal keys can coexist |
| Open coverage/Education card | Manual assignments query for date, limit 200 | none | no listener | Runs even when tile has no orientees |
| Open clinic card | Above + one clinic Load Stats doc | none | limit 200 assignment query | Clinic payload not exact-validated |
| Switch Staff/List Stats tab | no new read | none | none | Data already loaded |
| Refresh Matches | one manual-assignment query | none | limit 200 | Client-side context filtering |
| Open trainer selector | none | none | none | Uses in-memory pool |
| Save/change trainer | none before write | one merged assignment write | Trigger may read employee and create notification | No backend authorization; unchanged current manual selection skips write |
| Add event | none before write | one `shiftEvents` add | Live listeners force dashboard reload | Can fan out into repeated dashboard reads |
| Quick code change | adjustment read then event write path | event/adjustment depending action | role only in UI | Screen contains legacy adjustment write code although `canAdjust=false` |
| Open standalone Load Stats | settings doc + exact stats doc | none | no listener | No stale-response sequence |
| Save Load Stats | save, then settings+stats reread | one merged write | none | Any authenticated user can write by rules |
| 06:00 reminder | 4 coverage docs; manual query up to 200; transaction reads 2 notification IDs per recipient; push path reads employee/devices | one notification per recipient plus push metadata/receipt writes | scheduled Function | Ignores event/Booking overlays |

Dashboard cache is AsyncStorage schema `v4`. Summary validity requires `coverageSource='rosterDailyCoverage'`, a parseable refresh timestamp, today/next objects, non-empty weekly array, and exact operational slots (`:4025-4046`). In-flight key/promise dedupe and request-sequence stale guards exist, but independently sampled clock boundaries and forced-vs-normal keys remain risks.

## 18. Data ownership

| Field/data | OneDrive roster | Staff Data | Orientee Data | Firebase app | Manual action |
|---|---|---|---|---|---|
| Employee ID | Workbook row ID, normalized into roster rows | Primary identity source and canonical normalized ID | Orientee identity source | Account linkage/preserved auth fields | Employee management may preserve overrides |
| Name | Snapshot stored with roster rows/coverage | Source-owned `fullName` when active unless override | Source-owned orientee display name when active | Effective identity/cache | Explicit `manualOverrides.fullName` wins |
| Email | Not schedule-owned | Staff email | KFMC orientee email | Auth/contact linkage | `manualOverrides.email` wins |
| Role | Not owned | Import resolves employee/orientee defaults without downgrading protected roles | Orientee default only | Owner/management role assignment | Protected/manual role remains |
| Working area | Roster source/type and daily row area | Staff `workingAreas` directory field | Training profile metadata | May hold management overrides | Event/transfer affects operational view, not source directory |
| Shift code | Authoritative uploaded schedule for period/date | none | none | Stored in roster documents/coverage | `shiftEvents` code change or adjustment overlays |
| Trainer code/number | Encoded in O-code and imported fields | none | none | Parsed into coverage orientee row | Manual assignment overrides matching |
| Orientee target | O-code + source roster | none | Identity/training dates, not daily target | Parsed `targetArea/targetShift` | Manual trainer does not rewrite target |
| Employment status/last working date | none | authoritative imported Staff fields | none | Dynamic effective access | Manual date/status overrides when present |
| Orientee start/finish/graduation | none | none | authoritative profile fields | Effective access and directory | Manual date overrides when present |
| Manual assignment | none | none | none | `orienteeManualAssignments` | Owner/operation/line manager/supervisor UI |
| Load Stats | none | none | none | `loadStatsShifts` | User entry |
| Events/Bookings | none for runtime overlay | none | none | `shiftEvents` and `bookings` | Workflow users create/approve |
| Notifications | none | recipient eligibility fields influence delivery | same | Functions create and deliver | Read/mark actions |

Roster import writes normalized day summaries and arrays to `rosterDailyCoverage`; it does not transfer ownership of identity/email/role to schedule files. Employee IDs remain strings through these paths, although numeric IDs are canonicalized by stripping leading zeros.

## 19. Duplicate logic register

| Logic | Implementations | Differences/current consumers | Recommended canonical owner |
|---|---|---|---|
| Full roster code map | `useRoster.ts`, `functions/rosterSync.js`, `components/RosterImport.tsx` | Near copies; dirty Function version adds DGC/etc.; UI importer lacks those | `shared/domain/shiftCodes` contract + generated CommonJS adapter |
| 9D predicate | import regex, dashboard predicate, backend startsWith, event regex, export regex/group | Bare `9D`, metadata category, and arbitrary suffix behavior differ | Shared `isEducationDutyCode` |
| 9-duty equivalents | No actual list; inferred across shift-time and clinic maps | Manual selection consumes none | Shared explicit `NINE_HOUR_DUTY_CODES/PATTERNS` |
| Area classification | importer, dashboard events, Events screen, export, orientee helpers | ER bounds and BR/RH/C1 behavior differ | Shared `classifyScheduleCode` |
| Shift classification | useRoster, Function import, UI importer, dashboard trainer fallback, export | Any non-night unknown can become Day in trainer matching | Shared classifier with explicit unknown |
| Operational date | `shiftTiming.ts` plus dashboard local wrappers and LoadStats local logic | Multiple `new Date()` samples; backend calendar helper separate by design | `shiftTiming.ts` + injected clock/context |
| Calendar date | dashboard local `toIsoDate`, Booking UTC slicing, backend Riyadh formatter | Device-local vs UTC vs explicit Riyadh | Separate named calendar/service-date APIs |
| Load Stats key | `loadStatsContextId`, `LoadStatsScreen.loadStatsDocId`, clinic string literals | Same format, payload validation only in dashboard | `loadStatsContext.ts` |
| Orientee parser | `orienteeUtils.ts`, `functions/orienteeMatching.js`, `functions/rosterSync.js` | Ambulatory C/G routing differs | Shared pure orientee domain module distributed to Functions |
| Trainer eligibility | app automatic, Function automatic, dashboard manual | Automatic area/code hard; manual suggestion only; no 9 rule | Shared `trainerEligibility` with auto/manual policy modes |
| Match statuses | dashboard rows and Function evaluator | Currently close copies | Shared pure evaluator |
| Orientee dedupe | dashboard collection, Education helper, Function collector, importer summary | Keys differ by target/source | Shared identity/context key functions |
| Manual assignment key | dashboard `orienteeKeyForEntry`/doc ID and Function fallback parser | Function understands current/legacy keys | Shared schema/key module |
| Education recipients | dashboard `isEducator9DMember`; Function `isEducation9DCode` | Metadata vs code-only | Shared recipient predicate |
| Safe-area wrappers | main screen, full modal, three nested modals, Load Stats, export | Top-only, doubled insets, translucent nested sheets | Shared page/sheet layout components |
| Role checks | `roles.ts`, App tab building, dashboard local arrays, LoadStats local array | Direct routes and Firestore rules bypass UI | Central capabilities + Firestore claims/rules |

Duplicate code-list count used by this audit: **8 independent runtime code-rule loci**, of which **3** are near-duplicate full roster classifiers.

## 20. Product-owner questions

Only unresolved questions are listed; confirmed rules from the task are not repeated.

| Group/question | Why it matters | Current behavior | Options |
|---|---|---|---|
| A. What is the exact approved 9-duty-equivalent set: bare `BR/RH`, exact `BR1/RH1/C1`, PFT codes, `ED`, arbitrary `9*`, `CC/GC`, or a subset? | Cannot implement confirmed special filter without a canonical set | No set exists | Approve exact values/prefixes and effective dates |
| A. May one trainer automatically cover multiple orientees on the same shift? | Auto and manual differ | Auto can reuse; manual picker prevents reuse | One-to-one / capped / unlimited |
| B. Is Education intended to include every O-code in all four rosters or only a subset linked to Education? | Drives totals and reminder | All O-codes across all areas | All / Education-tagged / selected targets |
| B. Should explicit Night-target orientees appear in Education and the 06:00 Day reminder? | Current fallback does not exclude them | Included and matched against night pool | Include / separate / exclude |
| B. Should bare `9D` be valid Education or must a numeric suffix exist? | App and backend disagree | Backend yes, import regex no | Bare valid / numeric required |
| C. Should Education UI "Today" mean calendar date like the reminder, or operational service date like coverage? | Before 07:00 labels differ | Service-date-relative | Calendar / service / explicit labels |
| D. Which roles may edit Load Stats, add events, and quick-change codes? | UI arrays and rules are overbroad/inconsistent | Four management roles; rules allow all auth | Per-action capability matrix |
| E. Should clinic Load Stats include RACD/C1 and Ambulatory, not only PFT/BRONCH/PR? | Imported C1 has no load row | Three clinic inputs | Add RACD/AMB / retain three |
| F. Which detailed tools must become pages versus modal sheets? | Affects navigation/deep links and state ownership | Everything embedded in dashboard modal | Coverage/Education/Load Stats/Clinics page choices |
| G. Should 06:00 recipients include all approved 9-duty equivalents or only Education-assigned staff? | Confirmed text says eligible 9D/Education but source only `9D*` | `9D*` only | Shared equivalent set / Education-only subset |
| H. How long should inactive manual assignments and notifications be retained? | No deletion UI/policy is visible | Active/inactive docs persist | Fixed retention / archive / indefinite |
| I. How long must legacy `targetShift=current` and legacy assignment keys be supported? | Determines migration/removal timing | Accepted indefinitely | Migration date + compatibility window |

## 21. Conflict register

| ID | Intended rule | Current code | Conflict | Severity | Smallest safe fix |
|---|---|---|---|---|---|
| C1 | Cross-area manual same-date/same-shift | Area only sorts; shift filters | None; agrees | None | Characterization test only |
| C2 | 9-prefixed orientee sees only 9/equivalent trainers | Orientee must start O; manual shows all same-shift | Missing rule | Critical | Canonical predicate/list then one manual hard filter |
| C3 | Include BR/RH/C1 and configured equivalents | Exact `BR1/RH1/C1` only in import; broad prefixes elsewhere; no shared list | Inconsistent/unknown | High | Owner-approved list in shared contract |
| C4 | 06:00 uses Riyadh calendar date | Explicit Riyadh helper | None | None | Keep test |
| C5 | 06:00 recipients use same eligible Education definition | Backend `startsWith(9D)`; UI/import differ | Predicate mismatch | High | Shared recipient predicate |
| C6 | Reminder match state reflects operational availability | UI applies Bookings/events; backend raw coverage | False matched/unmatched parity | Critical | Apply same pure impact projection or consume authoritative adjusted snapshot |
| C7 | Load Stats exact context only | Dashboard validates exact; screen/clinic only exact ID | Malformed payload/race risk, no fallback | Medium | Shared read helper + request sequence |
| C8 | `current` resolves to effective selected shift | Helpers resolve it; raw persists in storage/keys | Mostly compatible, migration ambiguity | Low | Keep compatibility tests, plan migration |
| C9 | Selected card reflects refreshed dashboard | Modal owns object snapshot | Background refresh can leave stale open modal | Medium | Re-select by stable context key from current summary |
| C10 | Only authorized roles access/write operations data | Tabs gated; global routes and rules broad | Security boundary absent | Critical | Screen guards then claims-based Firestore rules |
| C11 | Safe sheets remain usable on all devices | Safe edges exist, but double padding/no keyboard avoidance/nested modals | Usability risk | Medium | Shared keyboard-aware sheet after screenshots/tests |
| C12 | One authoritative code classification | Eight loci | Drift already present | High | Shared contract with parity tests |
| C13 | Dashboard load uses one operational context | Several independent `new Date()` calls | Boundary mix possible | High | Pass captured slots/clock through loaders |
| C14 | Imported C1 is operationally visible | Count stored as RACD, no tile/settings/load row | Hidden data | Medium | Owner decision, then RACD summary surface |

Top five: C2 9-prefixed rule missing; C6 backend/UI availability parity; C10 authorization; C12 duplicated classifiers; C13 multi-clock boundary race.

## 22. Target architecture

Recommended shape, without changing behavior first:

```text
app/dashboard/
  DashboardScreen.tsx              # summary and navigation only
  dashboardContext.ts              # one captured date/shift/group context
  dashboardTypes.ts
  dashboardDataService.ts          # cache + authoritative reads
  coverage/CoverageScreen.tsx
  loadStats/loadStatsService.ts
  education/EducationScreen.tsx
  trainers/TrainerSelectionSheet.tsx
  modals/StaffActionSheet.tsx

shared/domain/
  shiftCodes.ts                     # canonical classification contract
  dashboardContext.ts               # pure calendar/service slot functions
  trainerEligibility.ts             # auto/manual policy modes
  orienteeMatching.ts               # parser, keys, dedupe, statuses

functions/
  educationReminder.js              # orchestration only; consumes shared contract
```

Canonical context should contain: captured `now`, timezone (`Asia/Riyadh`), calendarDate, current `{serviceDate, shift}`, next `{serviceDate, shift}`, selected date/shift/group, coverage document IDs, roster upload/version ID, and source mode (cache/server). Objects should be immutable and keyed by stable scalar values.

Code lists belong in `shared/domain/shiftCodes.ts` with explicit exact sets and regexes, a schema version, and exhaustive table tests. Because Functions are CommonJS today, use a build-compatible shared plain-JS/JSON contract or generated adapters; do not hand-copy lists. UI and Function consumers should call the same pure predicates. Backend orchestration should not duplicate match-status logic.

Summary-only dashboard: current/next totals, critical gaps, Education attention count, clinic status, refresh metadata, and navigation. Detailed staff search/actions, Load Stats editing, Education matching, trainer selection, and export should own separate route state while sharing data services/selectors.

## 23. Phased cleanup plan

| Phase | Exact scope/files | Behavior change | Tests | Release/rollback |
|---|---|---|---|---|
| 0 Characterization | Add tests around `shiftTiming.ts`, `orienteeUtils.ts`, dashboard pure helpers, `functions/orienteeMatching.js`; fixture current lists | None | Boundary matrix, code matrix, 10 match cases, role/route assertions | Test-only commit; revert tests if assumptions rejected |
| 1 Canonical contract | New `shared/domain/shiftCodes` and adapters; update `useRoster`, `rosterSync`, UI importer, Events, export | Intended only after owner approves exact equivalents | App/Function parity table and import regression | Expo + Functions if consumers change; revert adapters |
| 2 DashboardContext | New context module; pass one captured slot set through dashboard loaders | Removes boundary races | Fake-clock 06:59/07:00/18:59/19:00 | Expo update; retain old helper behind flag |
| 3 Load Stats service | Consolidate `loadStatsContextId`, exact payload validation, cancellation/sequence | Prevent stale/malformed context | Four transition tests and delayed-read race | Expo; rollback service adapter |
| 4 Coverage selectors | Extract pure aggregation/event/Booking selectors from screen | No intentional visual change | Golden coverage totals and dedupe | Expo; compare old/new selector output |
| 5 Education matching | Shared parser/dedupe/status evaluator; decide calendar/service UI semantics | Fix predicate/parity only when approved | UI/Function identical fixtures | Expo + Functions; versioned evaluator rollback |
| 6 Manual assignment | Shared eligibility policy; implement confirmed cross-area and special 9 filter; preserve key schema | Intended trainer-list correction | Cross-area, 9/equivalent, taken/unavailable, unchanged write tests | Expo; no Firestore migration; revert policy |
| 7 Separate pages/modals | Extract Coverage, Education, Load Stats detail, trainer sheet; keep stable routes | Navigation/UI only | iOS/Android/narrow/landscape/keyboard screenshots | Expo; old modal retained temporarily behind flag |
| 8 Backend reminder parity | Move reminder orchestration to module; apply shared match/availability policy | Fix 06:00 parity | Emulator/unit tests, dedupe/retry tests | Functions deploy; retain previous export for rollback |
| 9 Permissions/rules | Add screen route guards, callable/admin enforcement where needed, claims-based Firestore rules and index review | Security hardening | Rules emulator role matrix, deep-link tests | Rules + possibly Functions + Expo; staged rollout |
| 10 Remove legacy | Remove copied classifiers, stale modal code, legacy key support only after migration window | Cleanup | Dead-export/import scans and full smoke | Normal release; deletion only after telemetry/rollback window |

Do not combine phases 1, 5, 6, 8, and 9 into one release. Phase 0 and owner decisions are exit criteria for behavior-changing work. No collection or document-shape migration is required for phases 0-7 if existing assignment keys and payloads remain compatible.

## 24. Validation results

| Check | Result |
|---|---|
| `git status` | Passed as an audit observation; tree was already dirty as listed in the report preface |
| `git log -20 --oneline` | Captured; HEAD `160b884`, prior relevant `2419367 Fix load stats context and orientee education matching` |
| `npm run typecheck` | PASS, `tsc --noEmit`, exit 0 |
| `node --check functions\index.js` | PASS, exit 0 |
| `node --check functions\orienteeMatching.js` | PASS, exit 0 |
| `npx tsx scripts/load-stats-orientee-reminder-smoke.ts` | PASS, 14 focused checks |
| `git diff --check` | PASS, exit 0; only existing LF-to-CRLF warning for dirty `functions/rosterSync.js` |
| Deploy/Firestore | Not run; no Firebase data access or write |
| Source changes | None; this report is the only audit-created file |

Final audit facts:

- Exact current 9-hour/9-type rule surface: `9*` (with `9D<digits>` special), exact `ED`, and exact `P1/P7/P11/P15/RH1/BR1/C1`; bare `BR/RH` are not core import codes. `CC/GC` also receive 07:00-16:00 times but are area coverage codes, not an approved equivalent list.
- Duplicate code-rule loci: 8; near-duplicate full roster classifiers: 3.
- Cross-area manual assignment: allowed for the selected date and same effective shift; area is sort-only.
- Special 9-prefixed orientee eligibility: not implemented.
- Safe-area status: generally inset-safe, with keyboard overlap, fixed bottom padding, double inset, and nested-modal risks.
- No Expo update, Firebase deploy, or native build is required for this report.

AUDIT COMPLETE
SOURCE FILES CHANGED: NONE
REPORT FILE CREATED: docs/dutysync-dashboard-business-rules-master-inventory.md
NO EXPO UPDATE REQUIRED
NO FIREBASE DEPLOY REQUIRED
NO NEW BUILD REQUIRED
