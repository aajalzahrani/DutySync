# Operations Dashboard Full Current-State Architecture Audit

Audit date: 2026-07-15 (Asia/Riyadh)
Repository: `C:\projects\DutySync`
Branch/HEAD: `master` / `160b884641bb72f70f9a07237197ab322b0b13c5`

## Evidence conventions

- **Confirmed** means directly established by current source or a passing command.
- **Likely** means the source contains a deterministic risk but the timing/data condition was not reproduced against production.
- **Uncertain** means production data, navigation state, or notification delivery state is required.
- **Recommendation** is future work only; this audit made no application-source changes.
- Line references describe the audited HEAD plus the pre-existing uncommitted `functions/rosterSync.js` change. They can move after later edits.

## 1. Executive summary

The Operations Dashboard is a single 4,847-line screen containing the page, its full-screen staff/load modal, three nested action modals, cache policy, operational date logic, Firestore reads and writes, coverage/event merging, Load Stats attachment, Education/orientee matching, trainer assignment, request totals, clinics, on-call, and export entry. It has 31 React state variables, four refs, ten effects, fourteen memos, zero callbacks, four inline `<Modal>` elements, and 177 named function declarations. The main screen owns seven state variables; `CoverageStaffModal` owns the other 24.

The current dashboard coverage source is `rosterDailyCoverage/{date}_{cc|gc|admin|ambulatory}`. The initial-zero defect is fixed in current source: only a structurally valid summary cache can end loading (`OperationsDashboardScreen.tsx:405-428, 4025-4042`), same-key loads are deduplicated (`366-387`), and stale context responses are guarded (`390-398`). Legitimate zero coverage remains representable because validity is metadata/shape-based, not `total > 0`.

The strongest confirmed architecture defects are:

1. **Authorization is UI-only.** Dashboard tab visibility is role-gated, but the direct `Dashboard` and `LoadStats` stack routes are globally registered and neither screen enforces role access. Firestore rules allow every authenticated user to read and write every document (`App.tsx:95,126-132,652,662`; `LoadStatsScreen.tsx:29-38,139-169`; `firestore.rules:4-6`).
2. **Education has two date models.** `Today 9D`/`Tomorrow 9D` are indexed from the operational service date, while the 06:00 backend reminder uses the Riyadh calendar date. At 06:00 July 14, the UI's `Today 9D` is July 13 and `Tomorrow 9D` is July 14; the reminder evaluates July 14 (`OperationsDashboardScreen.tsx:720-742,823-832`; `functions/index.js:2053-2082`).
3. **Reminder matching ignores live event and Booking impacts.** The UI applies `shiftEvents` and confirmed Booking leave before building the trainer pool, while the backend reminder evaluates raw coverage documents. A trainer removed by approved leave can still suppress a reminder; a support event can create the inverse disagreement (`OperationsDashboardScreen.tsx:463-470,501-510,850-875`; `functions/index.js:1994-2004,2057-2082`).
4. **Cold-load failure has no usable retry UI.** With no valid cache, an authoritative read failure leaves `loading=true`; the refresh control is inside the non-loading branch (`OperationsDashboardScreen.tsx:544-563,634-650`).
5. **Selection races remain outside the main loader.** `LoadStatsScreen.loadForSelection()` has no request identity/cancellation, so rapid context changes can allow an older response to overwrite the newer selection (`LoadStatsScreen.tsx:54-70,92-123`).

Commit `2419367` materially improved exact Load Stats attachment and aligned the app/backend orientee matching rules. Its 14 focused smoke checks pass. It did not address calendar-vs-operational Education labels, event-adjusted backend parity, screen-level authorization, or async selection races.

## 2. Current component architecture

### Component tree

```mermaid
flowchart TD
  A["App / MainTabs"] --> B["OperationsDashboardScreen"]
  B --> C["AppHeader + live metrics"]
  B --> D["CoverageShiftBlock"]
  D --> E["CoverageTile"]
  B --> F["WeeklyBar"]
  B --> G["ClinicsDayCard"]
  G --> H["ClinicTile"]
  B --> I["Education ClinicTile pair"]
  B --> J["CoverageStaffModal"]
  J --> K["Staff List tab"]
  J --> L["Load Stats / Education tab"]
  J --> M["Trainer selection modal"]
  J --> N["Staff action modal"]
  J --> O["Quick code-change modal"]
  B --> P["OfficialScheduleExportModal"]
```

### File metrics and responsibilities

| Metric | Current value | Evidence |
|---|---:|---|
| Lines | 4,847 | `OperationsDashboardScreen.tsx` line count |
| State variables | 31 | Main `276-282`; modal `2308-2331` |
| Refs | 4 | `283-285,289` |
| Effects | 10 | Main `291,303,314,331`; modal `2371,2389,2411,2425,2524,2544` |
| Memos | 14 | Main `322,574,594,599,610`; modal `2342-2364,2570,2874-2902` |
| Callbacks | 0 | No `useCallback` |
| Inline modal elements | 4 | Main staff modal `3105`; nested modals `3481,3613,3666` |
| Firestore primitives | 9 `getDoc`, 5 `getDocs`, 2 `setDoc`, 1 `addDoc`, 1 `onSnapshot` call sites | Source scan; helpers multiply these by date/context |
| Named functions | 177 | Declarations include screen methods, domain helpers, UI components, and formatting utilities |
| Responsibility groups | 15 | All categories requested are present in one file |

### Function inventory

The table inventories operational functions; leaf render/format/style helpers are grouped where their inputs and effects are identical.

| Function(s) | File/line | Category | Inputs/outputs | Reads/writes/state/other callers |
|---|---|---|---|---|
| `OperationsDashboardScreen` | `271` | UI/state/permissions | `navigation`, `route`; page | Owns main state and all loaders |
| `loadDashboard`, `runDashboardLoad` | `366,390` | Refresh/cache control | force flags + captured slots; commits summary | AsyncStorage, all dashboard loaders; main/focus/timer/manual/event listener |
| `loadDemoDashboard` | `357` | Demo/state | none; demo bundle | Sets summary/settings/on-call/loading |
| `loadWeeklyRosterCoverage`, `loadCoverageDocsByDates`, `loadOperationalCoveragePair` | `823,835,916` | Firestore/coverage/date | dates/now; coverage days | Reads `rosterDailyCoverage` |
| `loadActiveEventImpactMap`, `normalizeDashboardEventImpact`, `eventAppliesOnDate` | `850,879,902` | Firestore/event calculation | dates/docs; impact map | Queries `shiftEvents`; calls Booking impact helper |
| `buildCoverageDay`, `applyEventImpactsToCoverageDay`, `recalculateCoverageDay` | `934,975,1052` | Coverage calculation | raw docs/events; normalized day | Pure except implicit `new Date()` in `buildCoverageDay` |
| `eventMatchesMember`, `eventImpactPersonKey`, `removeEventEmployee`, `takeEventEmployee` | `1087-1113` | Coverage/event | member/event; mutate local copied arrays | No Firestore; helper-only |
| `inferAreaFromShiftCode`, `isClinicArea`, `normalizeDashboardShift` | `1080,1115,1123` | Normalization | values; keys | Duplicates roster/event rules |
| `deduplicateStaff`, `sortStaffMembers`, `collectOnDutyStaff`, `collectCoverageStaff`, `collectOrienteeStaff` | `1127-1245` | Coverage/orientee | coverage docs; lists | Client filtering/deduplication |
| `makeDetailTileItem`, `makeCoverageTileItem`, `buildCoverageShiftBlock`, `getCoverageSectionsOrdered` | `1247,1350,1325,1340` | Selectors/UI model | day/context/settings; tiles | No Firestore |
| `getCoverage*`, `clinicLoadStatsAreaKey`, `clinicNeedLabel`, `formatSelectedShift` | `1274-1323` | UI/selectors | context; labels/values | `getCoverageLoadStats` uses exact-context helper |
| `loadLoadStatsForCoverageBlocks`, `normalizeLoadStatsSummary` | `1383,1407` | Firestore/Load Stats | current+next slots; context map | Six exact `loadStatsShifts` document reads |
| `loadAdjustmentMapForDate` and `apply*Adjustment*` chain | `1428-1582,1837-1860` | Legacy adjustment | date/map/day/tile | Entry loader has zero callers; effectively dead |
| `toStaffMember`, `toCoverageStaffMember`, count/key helpers | `1584-1655` | Normalization | raw members; normalized records/counts | No Firestore |
| shift-code/quick-change selector helpers | `1658-1793` | Event/UI | tile/member/code; options | No Firestore; duplicates importer area rules |
| orientee context/key/filter helpers | `1888-2025` | Education/matching | entry/tile/assignments | Shared app helpers plus local compatibility fallback |
| `getMatchedOrienteesForMember`, `buildOrienteeDetailsRows` | `2027,2053` | Matching/UI | staff/tile/assignments; rows | Pure; called by staff cards and Education tab |
| `countOrienteesForEducationTile`, `getEducationOrienteesForCoverageDay` | `2126,2130` | Education | coverage day; unique date-wide list/count | Card and modal share this source |
| `loadScheduleStatus`, `loadOnCallForwardWeek` | `2155,2221` | Firestore | none; metadata/week | Reads `rosterUploads`, `onCallDaily` |
| `CoverageShiftBlock`, `CoverageTile`, `ClinicsDayCard`, `ClinicTile`, `WeeklyBar`, small presentational helpers | `2249-2302,3772-3938` | Presentational | props; JSX | No direct Firestore |
| `CoverageStaffModal` | `2305` | Modal/state | selected tile/user/settings; full-screen modal | Owns 24 states and all modal reads/writes |
| `readManualAssignmentsForDate`, `refreshOrienteeMatchesWithFeedback` | `2489,2497` | Firestore/matching | date/tile; assignment state | Query up to 200 assignments; no writes |
| `loadClinicStats` effect | `2544-2568` | Firestore/Load Stats | selected date/clinic area | Reads exact clinic ID but does not validate stored fields |
| legacy adjustment actions (`saveAdjustment`, add/exclude/include/transfer) | `2639-2792` | Firestore writes | staff/tile | Hidden because `canAdjust=false` at `2337`; code still bundled |
| trainer candidates and assignment handlers | `2794-2966` | Matching/Firestore writes | orientee/trainer; candidates/assignment | One `orienteeManualAssignments` merge write |
| event shortcuts and quick code change | `2973-3091` | Navigation/Firestore writes | member/tile; event prefill/doc | Navigates `EventsTab`; adds `shiftEvents` document |
| cache/validity/date/format helpers | `3985-4218` | Cache/date/UI | summary/date/value | AsyncStorage; several implicit `new Date()` calls |
| demo builders | `4220-4407` | Demo | current slots; demo data | Local only |
| `fallbackSummary`, request snapshot loaders | `4421-4505` | Fallback/Firestore | fallback/queries; summary | Queries latest 200 requests/160 swaps |
| clinic/date/natural-sort helpers | `4507-4545` | UI/date | values; labels/order | Local only |

Confirmed dead or unreachable behavior:

- `loadAdjustmentMapForDate()` has no caller. Its downstream `applyAdjustmentMapToCoverageDay()` chain is reachable only from another uncalled helper (`1428-1582,1837-1860`).
- `canAdjust` is hardcoded `false` (`2337`), so add/exclude/include/transfer UI and its `shiftStaffAdjustments` write path cannot be reached through this modal, although the code remains bundled (`2639-2792,3175-3245,3641-3654`).
- `classifyShift()` in `functions/rosterSync.js` contains a duplicate `ED` branch at `256` and `266`; the second branch is unreachable and behavior-neutral.

## 3. Navigation map

| Source | Destination | Params passed | Ignored/recomputed | Risk |
|---|---|---|---|---|
| `MainTabs` | `DashboardTab` / `OperationsDashboardScreen` | `user`, `roleCfg` via `initialParams` | Date/shift/area are always recomputed | Normal production entry; visible to owner/operation/line_manager/supervisor only (`App.tsx:95,126-132,181-188`) |
| Global stack/deep programmatic navigation | `Dashboard` | Caller-defined params | Only `user` and optional scheduling notice are read | Route is registered without screen-level role check (`App.tsx:662`; dashboard `272,288`) |
| Dashboard coverage/clinic/Education card | Inline `CoverageStaffModal` | Entire `SelectedCoverageTile` object | Modal derives matching shift; no route | Selected object can outlive refreshed summary |
| Dashboard staff action | `EventsTab` | user + employee/date/shift/area/code prefill | Events screen owns later processing | `EventsTab` is a tab name; action closes modal first (`2973-2995`) |
| Dashboard | `OfficialScheduleExportModal` | user, area `all`, shift `both` | Modal owns export context | Owner/operation only (`286,781,811-817`) |
| Home management tile | `LoadStats` | user/group/date/shift/upload/display label | Route context is authoritative until user changes period/shift | Screen has no screen-level view/edit role block (`HomeScreen.tsx:296-313`; `LoadStatsScreen.tsx:29-61`) |
| Any registered navigator caller | `LoadStats` | arbitrary | Invalid date/shift fall back to clock context | Global stack route can bypass Home visibility (`App.tsx:652`) |

There is no dashboard navigation to a separate Staff List or Education screen; both are modes of the inline modal. The dashboard also does not navigate to employee details or schedule lookup. `StaffScheduleLookup`, `PersonnelFile`, `StaffDirectory`, and `OrienteeDirectory` are separate registered routes, not dashboard consumers.

Direct-tab behavior differs from direct stack navigation only in access gating and params. The dashboard itself ignores incoming date, shift, and area, recalculating all from `getOperationalShiftSlots(new Date())` (`366-369,566-604`).

## 4. State ownership map

### Main screen

| State/ref | Initial | Set by | Read by | Reset/guard | Stale risk |
|---|---|---|---|---|---|
| `loading` | `true` | demo/load success/failure | loading branch | Valid summary required | Cold failure traps spinner |
| `refreshing` | `false` | manual refresh/demo | refresh button | `finally` | Low |
| `summary` | `null` | loader; modal `onChanged` | all page selectors | request sequence + context key | Selected tile is not automatically rebuilt from a new summary |
| `coverage` | `null` | cache/server/demo | ideal/min selectors | none beyond request guard | Auxiliary cache may be stale but cannot resolve summary |
| `onCallWeek` | `[]` | cache/server/demo | on-call rail | none beyond request guard | Stale cache retained on failed load |
| `selectedCoverageTile` | `null` | card press/modal callback | modal | close sets null | Snapshot can remain stale during background refresh |
| `officialExportVisible` | `false` | export/close | export modal | close | Low |
| `inFlightDashboardLoadRef` | null | loader wrapper | dedupe | cleared by promise identity | Force and normal keys can run concurrently; stale guard prevents old commit |
| `latestDashboardLoadRef` | seq 0 | every accepted load | commit checks | context+sequence | Protects main summary only |
| `lastValidSummaryRef` | null | valid commit | error fallback/loading | context match | Correctly avoids cross-context fallback |
| notice ref | null | notice effect | duplicate alert guard | ID-based | Low |

### `CoverageStaffModal`

| State group | Variables | Set/reset | Stale risk |
|---|---|---|---|
| Search/tab | `search`, `tab` | Reset on date/shift/area change (`2389-2409`) | Same-context replacement does not reset tab/search |
| Add staff | `addOpen`, `manualId/name/code`, lookup state/cache | Mostly reset on context change | Hidden because `canAdjust=false`; lookup timer is canceled |
| Selection copy | `viewSelected`, `actionMember` | Sync effect depends on whole `selected` and upload ID | Main summary refresh does not replace parent selection object |
| Load data | `clinicLoadStats`, `manualAssignments` | Context effects with mounted guards | Read failure becomes null/empty, visually indistinguishable from no data in some paths |
| Trainer UI | `assignOrientee`, pending assignment, search, saving | Reset on context; local write update | Candidate memo can use a stale selected tile |
| Quick change | member/target/reason/saving | Context reset and modal close | Low |
| Match refresh | key/loading/message | Local query; key forces memo | Recomputes only against already-loaded roster data |

Derived state that should eventually be computed rather than duplicated includes `viewSelected`, `currentSelected`, selected tile counts, `clinicLoadStats` versus tile `loadStats`, and `hours`/`lastUpdatedLabel` in `LoadStatsScreen`. Main `today`, `nextCoverage`, and `weeklyCoverage` are recomputed objects every render, making some memo dependencies ineffective (`566-604`).

Confirmed async protection is strong in `loadDashboard` but absent in `LoadStatsScreen.loadForSelection`. The modal's manual and clinic reads use mounted cleanup, preventing an old effect from committing after its dependency cleanup. They do not provide request identity beyond that lifecycle.

## 5. Date/shift model

Canonical operational boundaries are 07:00 and 19:00 local device time (`shiftTiming.ts:14-15,35-56`). Before 07:00, current is prior service-date Night; 07:00-18:59 is current calendar-date Day; from 19:00 current is calendar-date Night. Next is the opposite shift, and next Day advances to tomorrow only after 19:00 (`59-84`). App code assumes the device local timezone represents Riyadh; unlike the backend, it does not explicitly format in `Asia/Riyadh`.

| Riyadh time, Jul 14 | Calendar date | Operational date/current slot | Current shift | Next shift date/shift | Education `Today` / `Tomorrow` | 6AM alert date |
|---|---|---|---|---|---|---|
| 05:59 | Jul 14 | Jul 13 | Night | Jul 14 Day | Jul 13 / Jul 14 | Not running; if evaluated, Jul 14 calendar |
| 06:00 | Jul 14 | Jul 13 | Night | Jul 14 Day | Jul 13 / Jul 14 | Jul 14 |
| 06:59 | Jul 14 | Jul 13 | Night | Jul 14 Day | Jul 13 / Jul 14 | Jul 14 |
| 07:00 | Jul 14 | Jul 14 | Day | Jul 14 Night | Jul 14 / Jul 15 | Jul 14 |
| 18:59 | Jul 14 | Jul 14 | Day | Jul 14 Night | Jul 14 / Jul 15 | Jul 14 |
| 19:00 | Jul 14 | Jul 14 | Night | Jul 15 Day | Jul 14 / Jul 15 | Jul 14 |
| 23:30 | Jul 14 | Jul 14 | Night | Jul 15 Day | Jul 14 / Jul 15 | Jul 14 |

The matrix was executed against `getOperationalShiftSlots()` with `TZ=Asia/Riyadh`. Education indexing follows `loadWeeklyRosterCoverage()`, whose day zero is `slots.current.date` (`OperationsDashboardScreen.tsx:823-832`). The backend reminder explicitly uses `toRiyadhIsoDate()` (`functions/index.js:1586-1600,2053-2058`). Clinics use the next non-Friday/Saturday calendar business date, independently of service date (`OperationsDashboardScreen.tsx:574-592,4520-4534`; `LoadStatsScreen.tsx:318-323,348-353`).

**Likely boundary race:** `loadDashboard` captures `slotsForLoad` at `366-369`, but full loading later calls `loadOperationalCoveragePair()` without passing those slots; that helper calls `new Date()` again at `916-927`. Crossing 07:00 or 19:00 between these points can load a different pair than the request key and Load Stats contexts. The stale guard cannot detect this because it checks the originally captured key.

## 6. Firestore data map

| Path | R/W | Trigger/key/limit/listener | Used by | Risk |
|---|---|---|---|---|
| `rosterDailyCoverage/{date}_{type}` | R | 4 types per date; direct gets | coverage, staff, clinics, Education | Full load duplicates current/next reads between weekly and pair loaders |
| `summaries/dashboard_current` | R | full load direct get | requests/base metadata fallback | Coverage fields are overwritten by authoritative roster-derived days |
| `settings/coverage` | R | full dashboard and every Load Stats selection | minima/ideal hours | Missing doc silently normalizes to defaults |
| `loadStatsShifts/{date}_{shift}_{GROUP}` | R/W | dashboard reads six current/next docs; Load Stats reads/writes one; clinic exact ID | needs and load panel | Dashboard validates stored context; screen/clinic read do not |
| `shiftEvents` | R/W/listen | per-date query, up to 120; one listener per visible date; quick change adds | adjusted coverage | Seven listeners plus seven explicit queries can duplicate reads |
| `bookings` | R | per period-label query, up to 300 | leave impacts | Client-side date filtering; backend reminder does not apply it |
| `rosterUploads/{cc|gc|admin|ambulatory}` | R | four direct reads | sync status/cache light-refresh decision | Re-read even in cooldown path |
| `onCallDaily/{date}` | R | seven direct gets | on-call rail | Missing becomes empty name |
| `requests` | R | newest 200 client query | request totals | Truncated totals if more than limit; not authoritative all-time totals |
| `swaps` | R | newest 160 client query | request totals | Same truncation risk |
| `orienteeManualAssignments` | R/W | date query, limit 200; deterministic merge ID | Education matching | Limit truncation; broad date query on every card open |
| `shiftStaffAdjustments/{date}_{shift}` | R/W | dead dashboard adjustment code; Home reads current | legacy staff adjustments/transfers | Dashboard loader currently sets adjustments to `{}` and does not apply these docs |
| `employees` | R | delayed exact `employeeId` query, limit 1 | hidden add-staff lookup | Uses canonicalized input against raw `employeeId`; hidden path |
| `notifications` | W/R indirectly | assignment trigger and 6AM transaction | alerts/push | One possible notification per eligible 9D recipient |

Firestore rules do not express collection-specific permissions or validation: `allow read, write: if request.auth != null` for all documents (`firestore.rules:4-6`). No dashboard-specific composite index is declared; current queried field combinations may rely on automatic/simple indexes or deployed indexes not reflected in this file.

## 7. Load Stats full trace

1. Home builds a current operational context from shared shift helpers plus inferred/transferred group (`HomeScreen.tsx:92-110`) and passes date/shift/group to `LoadStats` (`298-306`).
2. Dashboard tiles are built from captured current/next slots. `loadLoadStatsForCoverageBlocks()` creates all six CC/GC/ER contexts and reads exact IDs (`OperationsDashboardScreen.tsx:1383-1404`).
3. ID format is `${date}_${SHIFT}_${GROUP}` in both `loadStatsContextId()` and `LoadStatsScreen.loadStatsDocId()` (`loadStatsContext.ts:7-9`; `LoadStatsScreen.tsx:326-328`).
4. Dashboard rejects a document whose stored date, shift, or group does not match the requested context (`loadStatsContext.ts:11-23`; dashboard `1396-1403`).
5. `LoadStatsScreen` uses valid route date+shift as authoritative until the user selects period/shift. It reads exact ID but accepts stored areas/timestamp without validating stored date/shift/group (`54-70,92-117`).
6. Save uses merge and writes date, shift, group, area measurements, totals, server timestamp, and actor (`139-171`). Missing docs display blank inputs and “No shift stats submitted yet,” while dashboard tiles show no load stats and use minimum coverage only.
7. “Last updated” formats `updatedAt`; it is not the service date (`LoadStatsScreen.tsx:381-387`; dashboard `4163-4171`).

| Dashboard card | Expected ID / actual read | Exact validation | Empty behavior |
|---|---|---|---|
| Jul 14 Day CC | `2026-07-14_DAY_CC` | Yes in dashboard | `null`; tile says not submitted |
| Jul 14 Night CC | `2026-07-14_NIGHT_CC` | Yes | independent null |
| Jul 15 Day CC | `2026-07-15_DAY_CC` | Yes | independent null |
| Jul 14 Day GC | `2026-07-14_DAY_GC` | Yes | independent null |
| Jul 14 Day ER | `2026-07-14_DAY_ER` | Yes | independent null |

Answers:

- Jul 14 Day CC cannot normally appear in Night CC, Jul 15 Day CC, or another group in the dashboard because both map lookup and stored-field validation are exact.
- A malformed document written under the correct ID with conflicting fields is rejected by the dashboard, but `LoadStatsScreen` will display its areas because that screen lacks `isExactLoadStatsContext()`.
- There is no latest/previous/current fallback in the current dashboard Load Stats attachment.
- An absent exact document produces `null`, not a fabricated submitted record. The UI then renders zeros only for generic numeric formatting inside the open panel; the tile explicitly says not submitted.
- Tile state can survive a background summary refresh because the selected object is a snapshot. Rapid `LoadStatsScreen` context changes can also race older reads into newer state.

## 8. Coverage cards full trace

| Card | Date source | Shift | Area/staff source | Load Stats | Click |
|---|---|---|---|---|---|
| Current CC/GC/ER | `slots.current` | current slot | filtered `onDutyStaffDay/Night` | exact date/shift/group | staff modal |
| Next CC/GC/ER | `slots.next` | next slot | same coverage-day arrays | exact next date/shift/group | staff modal |
| PFT/PR/Bronch/AMB | first two business days in weekly coverage | `clinic` | filtered `coverageStaff` category | `date_CLINIC_CLINICS` read after modal opens | staff modal |
| Today 9D | `weeklyCoverage[0]` | display `education`, matching forced Day only when unresolved | `coverageStaff` 9D; all date orientees | Education calculations, not `loadStatsShifts` | staff/Education modal |
| Tomorrow 9D | `weeklyCoverage[1]` | same | same on next operational-index day | same | modal |

Regular CC/GC/ER counts exclude orientee codes in `collectOnDutyStaff()` (`1141-1169`), deduplicate by area + employee/name + code, and then count non-excluded members (`1350-1377,1618-1624`). Day and Night arrays remain separate. `makeCoverageTileItem()` uses the exact same filtered list for displayed count and modal staff.

Clinic/education counts derive from `coverageStaff`; import-side deduplication is per category + employee (`rosterSync.js:1108-1115`). App-side collection deduplicates category + identity + code (`OperationsDashboardScreen.tsx:1172-1201`). The card's numeric value and modal list both use `makeDetailTileItem()` (`1247-1271`), so no current static path produces a count/list mismatch absent later stale selection.

The dashboard currently does not apply persisted `shiftStaffAdjustments`: the adjustment loader is uncalled and each server summary explicitly sets `staffAdjustmentsToday: {}` (`471-478,516-523`). Live `shiftEvents` and confirmed Booking leave do affect regular/clinic counts, but do not mutate `orienteeStaff` (`975-1049`).

## 9. Education full trace

### Definitions

| Metric | Helper/expression | Exact definition | Context |
|---|---|---|---|
| Current 9D | `currentSelected.value` | Count of non-excluded `coverageStaff` matching category educator9d, code `^9D\d+$`, or education category+education shift | Selected coverage day |
| Orientees | `orienteeDetailRows.length` | Unique O-code records from all four coverage docs for selected day | Date-wide, all source areas, both explicit shifts |
| Matched | status `matched` or `manual` | Automatic eligible trainer found, or active manual trainer found in current pool and target shift | Selected day/pool |
| Unmatched | status `unmatched` | Trainer number exists, or manual reference exists, but eligible/current trainer is absent | Same |
| Unassigned | status `unassigned` | No trainer number and no manual reference | Same |
| Total | `orienteeDetailRows.length` | Same as Orientees | Same |

`Matched + Unmatched + Unassigned = Total` always holds for the current row builder because every row receives exactly one of four statuses and `manual` is included in Matched (`2053-2123,2365-2367,3314-3342`).

The Education card and modal now share `getEducationOrienteesForCoverageDay()` (`2126-2151`), so the earlier card/modal count divergence path is removed. Deduplication uses date + normalized employee ID + code; without ID it uses date + normalized name + code + source roster. Same employee with two distinct O-codes remains two rows by design. Records are combined from all `cc`, `gc`, `admin`, and `ambulatory` coverage docs. No source-area or day/night filter is applied before counting.

Therefore Education is **operational-index-date-wide orientee review paired with day-only 9D educator coverage**, not a purely Day-shift list and not strictly calendar-date-wide before 07:00. Explicit Night-target orientees remain in the details; plain `targetShift=current` resolves to Day for the Education tile (`getTileMatchingShift`, `1972-1977`; shared resolver `orienteeUtils.ts:231-262`).

The old visible `Target: ... Current shift` path is not present for rows built with a valid tile: the resolver converts unresolved current to the card's Day/Night and the smoke test confirms both Day and Night. `formatOrienteeShiftLabel()` can still render “Current shift” if called directly with raw stored data (`orienteeUtils.ts:343-348`), so the raw value remains a domain leak.

Confirmed contradictory display: if a manual assignment stores a trainer name but that trainer is absent/wrong-shift, `trainerName` still displays the stored name while status is `unmatched`/“NEEDS TRAINER” (`OperationsDashboardScreen.tsx:2074-2099,3370-3373`).

## 10. Orientee import and matching trace

`functions/rosterSync.js.parseOrienteeCode()` accepts every cleaned code beginning with `O`, excluding OFF (`325-359`). Import stores O-codes only in `orienteeStaff`; they return before normal coverage counting (`1196-1225`). Each record includes employee identity/name, source roster, code, trainer number/scope/area/shift, target area/shift, unassigned flag, and schedule date (`1087-1105`). Coverage documents are replaced at `rosterDailyCoverage/{date}_{rosterType}` when their summary hash changes (`1308-1325`).

| Example | Import `targetArea` | `targetShift` | trainer number/scope | Meaning |
|---|---|---|---|---|
| `O` | source roster | `current` | empty / unassigned | No numbered trainer |
| `O21` | source roster | `current` | `21` / same | Numbered trainer in source group; shift unresolved |
| `OC21` | CC | Day | `21` / CC | CC Day trainer 21 |
| `OG21` | GC | Day | `21` / GC | GC Day trainer 21 |
| `ONC21` or `OCN21` | CC | Night | `21` / CC | CC Night trainer 21 |
| `ONG21` or `OGN21` | GC | Night | `21` / GC | GC Night trainer 21 |
| `OC` / `OG` | CC / GC | Day | empty; unassigned | Routed group but no trainer number |
| `OABC21` without C/G | source roster | `current` | `21` / same | Import does not give non-routing letters special area semantics |

At import time, `current` is a permanent stored unresolved value, not an actual shift snapshot (`rosterSync.js:349-357`). It is resolved by app/backend matching when a selected card/reminder shift is supplied (`orienteeUtils.ts:211-262`; `functions/orienteeMatching.js:78-105`). Existing legacy manual assignments with `targetShift=current` are resolved against the selected context (`OperationsDashboardScreen.tsx:2013-2018`; backend `orienteeMatching.js:223-229`).

Parser duplication is not exact. Import routes any C/G-bearing code regardless of source roster (`rosterSync.js:335-346`); app/backend parsers apply C/G routing specially when source is ambulatory (`orienteeUtils.ts:116-130`; backend `orienteeMatching.js:54-66`). Stored `targetArea` usually wins, masking this difference for newly imported rows, but re-parsing legacy/incomplete data can diverge.

Automatic matching requires code/number, target area, and target shift. Trainers exclude O-codes, excluded staff, and admin; duplicate person+code rows are suppressed. Imported trainer names are not stored as assignments; import stores only trainer code semantics.

## 11. Manual assignment trace

The canonical key is `date|targetArea|targetShift|orienteeCode|person`; document ID is `date_` plus a sanitized/truncated copy of that key (`OperationsDashboardScreen.tsx:1941-1950`). The saved fields include date/status, orientee key/name/code/IDs, source and target area, target shift, trainer IDs/name/code/area, actor, and server timestamp (`2904-2942`). Save uses `{merge:true}` and reuses a loaded legacy assignment's existing document ID.

| Lookup | Fields | Cross-date | Cross-shift | Cross-area |
|---|---|---|---|---|
| Exact key | full key | Blocked | Blocked | Blocked |
| Legacy fallback | date + area + resolved shift + orientee ID, else code+name | Blocked | Blocked; `current` resolved | Blocked for assignment lookup |
| Trainer validity | trainer identity + target shift | Same selected date pool | Blocked | **Not blocked** for manual trainer |

Reads query all active records for a date with `limit(200)`, then filter client-side (`2489-2495`). There is no dashboard delete/deactivate UI; Change Trainer overwrites/merges the same loaded document. Unchanged manual trainer exits without a write (`2907-2918`). Duplicate prevention is local by key/ID, but legacy duplicate documents can coexist and first-match order is unspecified.

Manual selection intentionally lists every untaken same-shift trainer and treats code/area as sorting/suggestion, not a hard filter (`2831-2870`). Thus a GC trainer can manually be assigned to a CC orientee if the shift matches. The assignment stores that trainer area but row validity and backend reminder do not reject the cross-area choice. This is confirmed behavior; whether it is valid business override policy is uncertain because no warning/reason/audit rationale is required.

Case behavior across UI/backend:

| Case | Current label/result |
|---|---|
| Trainer number, no trainer | Unmatched / NEEDS TRAINER |
| Stored manual name, trainer absent | Unmatched but stored trainer name is displayed |
| Manual trainer wrong shift | Unmatched; assignment retained |
| Manual trainer another area, same shift | Manual/Matched; accepted |
| Plain `O` | Unassigned |
| `targetShift=current` | Resolved to selected card/reminder shift |
| Duplicate across coverage docs | Deduplicated by date+identity+code |

`Refresh Matches` performs one date query, replaces local manual assignments, increments a memo key, and recomputes against existing tile roster data (`2497-2522`). It does not rerun import, reload coverage, invoke backend matching, write Firestore, or send notifications. It is date-scoped and then tile-filtered by area/shift; repeated presses repeat the same query. Stale roster/event state can remain.

## 12. 6AM reminder trace

Export: `dailyOrienteeEducationMatchingReminder` (`functions/index.js:2053`). Schedule: `0 6 * * *`, timezone `Asia/Riyadh` (`2053-2056`). It computes calendar date via `toRiyadhIsoDate()`, reads four coverage docs, collects unique all-area O-codes and unique 9D recipients, reads up to 200 active date assignments, evaluates with selected Day, and exits if no review is needed (`2057-2087`). It then creates at most one deterministic notification per 9D employee using a transaction that checks current and legacy dedupe IDs (`2016-2050,2089-2100`). `sendPushOnNotificationCreated` handles downstream push (`2103+`).

| Required rule | Status | Evidence/risk |
|---|---|---|
| At 06:00 inspect Jul 14 calendar coverage | Met | Explicit Riyadh calendar date, no operational-date call |
| Use same unmatched/unassigned definitions | Mostly met | Shared-equivalent backend engine and passing smoke; raw event-adjusted pool differs |
| Include automatic and manual matches | Met for raw coverage | `evaluateEducationMatches()` `246-271` |
| Notify only Jul 14 code beginning `9D` | Met for raw coverage | `isEducation9DCode` uses `startsWith("9D")`, broader than importer `^9D\d+$` |
| Send nothing if all matched | Met | `needsReview` early return |
| Do not use prior Night service date | Met | calendar helper; smoke assertion |
| Deduplicate orientees | Met | same identity/date/code strategy |
| Respect approved leave/code events | **Not met** | Backend never reads `shiftEvents` or `bookings` |
| Retry/dedupe | Dedupe met; retry delegated | Transaction deterministic; scheduler retry policy not configured in source |

Another definition mismatch: backend recipients accept any normalized code that starts with `9D` (`functions/orienteeMatching.js:30-32`), while importer and dashboard educator counting require `^9D\d+$` (`rosterSync.js:251`; dashboard `1627-1635`). A malformed/special `9DABC` record could receive a reminder but not count as an educator in the UI.

## 13. Firebase reads/writes table

Counts below are call/document attempts where deterministic; query result reads are data-dependent and no prices are estimated.

| Action | Reads | Writes | Listeners | Repetition risk |
|---|---|---|---|---|
| Open dashboard, valid cache/cooldown | AsyncStorage + 4 roster-upload gets + requests/swaps queries | AsyncStorage cache | 1 `shiftEvents` listener per visible date (usually 7) | Focus and mount are deduped only while same promise is active |
| Open dashboard, full load | 28 weekly coverage gets; another 4-8 current/next coverage gets; 7 on-call; 6 Load Stats; 4 uploads; summary/settings; 7 event queries; Booking-period query(s); request/swap queries | AsyncStorage | Usually 7 | Duplicate coverage and initial listener/query reads |
| Pull refresh | Same loader with force | AsyncStorage | Existing listeners | Owners always server-refresh; other roles cooldown |
| Open any card/Staff List | Date assignment query up to 200 | 0 | 0 | Assignment query runs even where orientees are irrelevant |
| Open Load Stats tab | Usually no new read; data loaded on modal mount | 0 | 0 | Clinic read occurs on clinic modal mount |
| Open trainer selector | 0 | 0 | 0 | Local pool only |
| Refresh Matches | One date assignment query up to 200 | 0 | 0 | Every press repeats it |
| Save/change trainer | 0 direct pre-read; cloud trigger later reads recipient | 1 assignment merge; possible notification/push writes | Firestore trigger | Same trainer avoids write |
| Quick code change | 0 | 1 `shiftEvents` add | Listener triggers reload | Multi-date listeners can initiate repeated force loads |
| Open standalone Load Stats | settings + exact stats get | 0 | 0 | Every context effect; race on rapid switching |
| Save Load Stats | then same two reload reads | 1 merge | 0 | No unchanged-value suppression |
| Open Clinics | Covered by card modal; one clinic stats get | 0 | 0 | Manual-assignment query also runs |
| 6AM reminder | 4 coverage gets + assignment query; 2 dedupe doc transaction reads per recipient; notification delivery reads | Up to 1 notification per unique 9D recipient plus delivery writes | Scheduled + notification trigger | Dedupe prevents repeat notification for same date/recipient |

## 14. Role/permission table

| Feature | Owner | Operation | Supervisor | Line manager | Employee | Orientee |
|---|---|---|---|---|---|---|
| Dashboard tab | Yes | Yes | Yes | Yes | No | No |
| Direct registered Dashboard route | No screen guard | No screen guard | No screen guard | No screen guard | Technically callable | Technically callable |
| Staff lists / Load Stats viewing in modal | Yes | Yes | Yes | Yes | If route reached | If route reached |
| Standalone Load Stats entry from Home | Yes | Yes | Yes | Yes | No tile | No tile |
| Standalone Load Stats edit | Yes | Yes | Yes | Yes | No screen guard if reached | No screen guard if reached |
| Education trainer assignment/change | Yes | Yes | Yes | Yes | No UI | No UI |
| Refresh Matches | Visible to all modal viewers | Same | Same | Same | If reached | If reached |
| Quick code change/Add Event | Yes | Yes | Yes | Yes | No | No |
| Official export | Yes | Yes | No | No | No | No |
| 6AM recipient | Any scheduled 9D employee ID | Role-independent | Role-independent | Role-independent | Yes if 9D | Yes if 9D |

Evidence: role capability gate `app/roles.ts:32-50`; tab construction `App.tsx:90-132`; trainer/event gates `OperationsDashboardScreen.tsx:2334-2341`; export gate `286`; broad rules `firestore.rules:4-6`. `Refresh Matches` itself has no role condition (`3344-3357`), while Select/Change Trainer is gated (`3362-3387`).

## 15. Duplicate/conflicting logic

| Logic | Implementations | Difference/consumers |
|---|---|---|
| Operational slots | `shiftTiming.ts`; extra override logic in `LoadStatsScreen.getShiftInfo` | Shared base, but Load Stats adds independent hour branches |
| Local/Riyadh date | app local `Date` helpers; backend explicit `Intl` Riyadh | Device timezone can diverge; backend deterministic |
| Coverage date | captured slots, `loadOperationalCoveragePair(new Date())`, weekly loader `new Date()` | Same load can cross a boundary internally |
| Load Stats ID | `loadStatsContextId`; `LoadStatsScreen.loadStatsDocId`; clinic string literal | Same format today, three implementations; only dashboard validates payload |
| Orientee parsing | importer, app utility, backend utility | C/G routing semantics differ for non-ambulatory source |
| Target context | app `resolveOrienteeTargetContext`; backend `resolveTargetContext`; local tile wrappers | Near copies; raw `current` persists |
| Trainer eligibility | app automatic helper; modal manual candidate helper; backend helper | Manual path intentionally relaxes code/area; backend uses raw coverage |
| Status definitions | app row builder; backend evaluator | Structurally aligned, but input pools differ after events/bookings |
| Orientee dedupe | importer summary, app day helper, backend collector | Import key includes scope/number; app/backend date+identity+code |
| Education date | operational weekly index vs backend calendar date | Direct 06:00 contradiction |
| 9D detection | importer/dashboard regex vs backend `startsWith` | Backend accepts more codes |
| Event area inference | dashboard quick/event helper, roster importer, Events screen | Dashboard ER inference only 40-45 while importer uses >=40 in current dirty source |
| Employee identity | `staffKey`, assignment person key, security normalizer | Different normalization and inclusion of code |

Highest regression risk: date/slot derivation, event-adjusted matching parity, and the three orientee parser/matcher implementations.

## 16. Current bug register

### Confirmed

| ID | Severity | Symptom/root cause | File/function | Reproduction/data risk | Smallest future fix |
|---|---|---|---|---|---|
| OD-01 | Critical | Authenticated non-management user can write protected dashboard collections if route/API is invoked; rules are global allow | `firestore.rules:4-6`; routes/screens above | Authenticate as employee and directly invoke permitted Firestore SDK write | Add server/rules authorization and screen guard; test emulator rules |
| OD-02 | High | At 06:00, UI “Today 9D” is prior service date while reminder uses current calendar date | weekly loader/card/reminder | Jul 14 06:00 matrix | Define explicit Education calendar context and label from date |
| OD-03 | High | Reminder can disagree with UI after leave/event changes | UI event merge vs raw backend coverage | Trainer on raw roster but approved leave removes them in UI | Reuse one event-adjusted matching input service server-side |
| OD-04 | High | Cold read failure leaves spinner with no refresh button | dashboard catch/render | Clear cache, deny/fail Firestore | Render explicit error/retry while keeping fake zeros hidden |
| OD-05 | High | Rapid Load Stats context switch can show old response in new context | `LoadStatsScreen.loadForSelection` | Delay first request, switch group/shift | Add request sequence/context guard |
| OD-06 | Medium | Manual cross-area trainer is accepted without warning/reason | modal candidate/save; both match evaluators | Select same-shift GC trainer for CC orientee | Decide override policy; enforce area or require audited override |
| OD-07 | Medium | Stored trainer name can display beside NEEDS TRAINER | `buildOrienteeDetailsRows` | Manual assignment references absent/wrong-shift trainer | Label as previous/reference, not active trainer |
| OD-08 | Medium | Backend recipient set accepts `9D*`; UI/import count only `9D` + digits | matching/import/UI regexes | Coverage member code `9DABC` | Canonicalize one 9D predicate |
| OD-09 | Medium | Background refresh does not rebuild open selected tile | parent summary/selection ownership | Open modal, trigger event listener refresh | Store selection context key and derive tile from latest summary |
| OD-10 | Medium | LoadStats screen/clinic modal trust payload under exact ID without field validation | `LoadStatsScreen.loadForSelection`; clinic effect | Put conflicting fields under correct ID | Reuse `isExactLoadStatsContext` everywhere |
| OD-11 | Low | Legacy adjustment code is bundled but unreachable and unapplied | adjustment helper chain + `canAdjust=false` | Static | Remove only after history/data review |

### Likely / timing-dependent

| ID | Severity | Risk | Evidence | Needed confirmation |
|---|---|---|---|---|
| OD-L1 | High | Shift-boundary request can commit pair data inconsistent with captured key | independent `new Date()` at `366` and `916` | Fake clock/delayed Firestore test across 07:00/19:00 |
| OD-L2 | Medium | Assignment query `limit(200)` silently omits later records | no ordering/pagination | Production count above 200 |
| OD-L3 | Medium | Legacy duplicate assignments produce unspecified first match | date query then `.find` | Inspect production duplicates read-only |
| OD-L4 | Medium | Requests/swaps cards undercount beyond 200/160 recent docs | client limits | Compare with summary trigger/prod counts |
| OD-L5 | Medium | Device timezone different from Riyadh changes app slots | local `Date` methods | Run device configured outside Riyadh |

The earlier false-zero bug is not active in current source. The earlier raw “Current shift” Education label is also covered by current resolver and smoke tests. Both remain regression-sensitive because fallback objects and raw `current` values still exist.

## 17. Git regression timeline

| Commit | Date | Intended change | Current outcome / possible regression |
|---|---|---|---|
| `bd23039` | 2026-06-19 | Active event impacts and large dashboard expansion | Introduced most monolithic responsibilities and original Today/Tomorrow Education indexing |
| `cb1cdbf` | 2026-07-07 | Broad checkpoint including dashboard, Load Stats, importer, reminder | Established raw `current`, manual assignment, and 6AM paths; too broad for isolated regression reasoning |
| `e2c1c33` | 2026-07-09 | Operational shift service date | Corrected current/next coverage, but changed weekly day zero to operational date, leaving calendar-word Education labels unchanged |
| `69c2f9f` | 2026-07-11 | Initial loading and shared Education orientees | Correctly isolates valid summary cache and unifies card/modal count; did not unify Education calendar semantics |
| `2419367` | 2026-07-14 | Exact Load Stats and orientee/reminder matching | Adds context key validation, shared app resolver, backend matcher, and 14 checks; backend still consumes raw coverage and screen-level Load Stats lacks payload validation |
| `930a96e` | 2026-07-14 | Notification reliability | Changed notification delivery infrastructure; reminder remains producer of deterministic notification docs |
| `160b884` | 2026-07-14 | Swap inbox narrow layout | No dashboard architecture change |

`git blame` shows Education labels/card indexing remained from `bd23039`, while the weekly start was changed by `e2c1c33`. That is the clearest regression chain: operational-date correction covered coverage navigation but not calendar-language Education semantics. The smoke suite for `2419367` tests exact Load Stats, current resolution, matching, dedupe, and reminder date source; it does not instantiate the dashboard weekly Education card at 06:00, event-adjusted trainer pools, permissions, cold-load error UI, or request races.

## 18. Architecture debt map

| Debt | Evidence | Impact/likelihood | Priority |
|---|---|---|---|
| Oversized screen | 4,847 lines, 177 functions | High regression surface | Immediate characterization/extraction |
| Mixed UI/data access | Reads/writes inside screen and modal | Difficult to mock and authorize | High |
| Mixed calendar/operational dates | Education/clinics/reminder/coverage each differ | Confirmed user-visible mismatch | High |
| Duplicate matching logic | importer/app/backend/manual path | Drift already present | High |
| Modal branches | 24 states, four modals | Stale context and hard-to-review UI | High |
| Hidden fallbacks | fallback day/summary, local date defaults | Can conceal missing/malformed data | High |
| Legacy compatibility | raw `current`, assignment fallback, dead adjustments | Ambiguous contracts | Medium |
| Repeated Firestore access | duplicated coverage gets/listeners/date query | Consumption and race complexity | Medium |
| Insufficient test boundaries | one 14-case focused script, source-string assertions | Critical UI/time/auth paths untested | High |
| Weak domain types | many `any`, duplicated summary/context objects | Invalid combinations compile | High |

## 19. Safe module boundaries

| Proposed module | Responsibility | Current functions to move | Dependencies / migration risk |
|---|---|---|---|
| `app/dashboard/dashboardContext.ts` | Explicit calendar, operational, current/next, Education, clinic contexts | slot wrappers, context key, date helpers | Depends on `shiftTiming`; high behavioral sensitivity |
| `app/dashboard/dashboardTypes.ts` | Coverage day/tile/load/orientee types | types `87-267` | Low if type-only first |
| `app/dashboard/dashboardDataService.ts` | Cache and Firestore orchestration | loader/cache/schedule/on-call/request methods | High; characterize read counts and stale guards first |
| `app/dashboard/coverage/coverageSelectors.ts` | Pure raw-doc/event-to-card transforms | build/collect/recalculate/tile selectors | Medium; preserve dedupe exactly |
| `app/dashboard/loadStats/loadStatsKey.ts` | One ID + payload validator | merge `loadStatsContext.ts` and screen duplicate | Low and best early extraction |
| `app/dashboard/loadStats/loadStatsService.ts` | Exact reads/writes with request context | dashboard and screen Load Stats I/O | Medium; permissions must be explicit |
| `app/dashboard/education/orienteeContext.ts` | Canonical parser/context/key/dedupe | app utilities + local wrappers | High due legacy data |
| `app/dashboard/education/orienteeMatchingEngine.ts` | Pure statuses and trainer eligibility | row builder and utility matcher | High; must share fixtures with backend |
| `app/dashboard/education/manualAssignmentService.ts` | Query/save/legacy compatibility | modal assignment methods | Medium |
| `app/dashboard/components/*` | Presentational cards/sections | current leaf components | Low after selector props stabilize |
| `app/dashboard/modals/CoverageStaffModal.tsx` | Modal shell/tabs | current component | Medium; derive selection by context key |
| `app/dashboard/modals/TrainerSelectionModal.tsx` | Candidate and confirmation UI | nested trainer modal | Low after engine extraction |
| `functions/educationReminder.js` | Scheduled orchestration only | reminder/read/notification helpers | Medium; consume canonical matching contract |
| `functions/orienteeMatching.js` | Server pure adapter | current engine | Keep until shared contract is proven |

React Native cannot directly import arbitrary Cloud Functions CommonJS safely. “Shared rules” should mean a platform-neutral fixture/spec or generated pure package with no Firebase/native dependencies, not importing `functions/index.js` into the app.

## 20. Phased cleanup plan

| Phase | Goal/files | Behavior change | Tests/rollback | Risk/release |
|---|---|---|---|---|
| 0 | Add characterization around current files and Firestore emulator rules | None | Golden context/read/status tests; commit-only rollback | Low; no release needed |
| 1 | Introduce canonical `DashboardContext` backed only by `shiftTiming.ts` | None initially | Fake-clock matrix including 06:00/07:00/19:00 | Medium; OTA if app-only |
| 2 | Canonicalize Load Stats key, validation, and request guard | Fix malformed/race behavior only after characterization | Wrong date/shift/group + delayed response tests | Medium; OTA |
| 3 | Extract coverage selectors and preserve event/Booking merge | None | Raw docs to card/list golden fixtures | Medium; OTA |
| 4 | Extract Education pure calculations and canonical predicates | First explicit fix: Education date and 9D parity | O/OC/ONC/duplicates/current/event tests | High; app OTA + Functions deploy when backend aligned |
| 5 | Isolate manual assignment service and formalize override policy | Possible warning/reason change | legacy/current/cross-context/limit tests | Medium; OTA/rules as applicable |
| 6 | Extract modal UI and derive selected tile from context key | Remove stale snapshot behavior | navigation/card-switch/modal-state tests | Medium; OTA |
| 7 | Align reminder with event-adjusted canonical inputs | Fix backend/UI parity | emulator scheduler fixtures, dedupe/retry | High; Functions deploy |
| 8 | Remove proven dead adjustment/fallback branches and duplicate parsers | No intended behavior | import graph and characterization suite | Medium; OTA/Functions according to touched files |

Every phase should be a separately reviewable commit. Rollback is the prior commit; do not combine rules hardening, calendar semantics, and module movement in one release. The first implementation phase should be Phase 0, because several “cleanup” changes would otherwise erase evidence of current edge behavior.

## 21. Required test matrix

| Area/case | Expected current/correct characterization |
|---|---|
| 06:59 | current prior Night; next current calendar Day |
| 07:00 | current same-date Day; next same-date Night |
| 18:59 | same-date Day/Night pair |
| 19:00 | current same-date Night; next next-date Day |
| Boundary during delayed load | One captured context must govern pair, weekly, Load Stats, and commit |
| Load Stats exact exists | Display only exact fields |
| Exact missing; wrong date/shift/group exists | Blank/not submitted; no fallback |
| Malformed payload under exact ID | Reject with diagnostic, not display |
| Rapid Load Stats switch | Latest context response wins |
| Card background refresh | Open modal re-derives latest tile by context key |
| Plain `O` | One unassigned row; selected Day/Night label, never raw Current |
| `OC21`, `ONC21`, `OG21`, `ONG21` | Correct area/shift/number |
| Automatic valid trainer | Matched |
| Manual valid trainer | Manual, counted Matched |
| Number/no trainer | Unmatched |
| No number/no manual | Unassigned |
| Duplicate same identity+code across docs | One row |
| Same identity, different codes | Explicitly approved expected count |
| Manual wrong shift | Unmatched |
| Manual other area | Test chosen policy: reject or audited override |
| Event/Booking removes trainer | UI and backend both unmatched |
| Support event adds trainer | UI and backend both matched |
| 06:00 calendar date | Education UI and reminder evaluate same explicit date |
| No review issues | No reminder write |
| Unmatched only/unassigned only/mixed | Correct counts/message |
| No 9D recipients | No writes |
| `9DABC` | Same canonical eligibility in importer/UI/backend |
| Retry + current/legacy dedupe docs | No duplicate notification |
| Permissions by each role | UI, route guard, and emulator rules agree for read/edit/assign |
| Cold Firestore failure | No fake zeros; visible retry/error |
| Cache: valid zero day | Accepted and rendered as legitimate zero |
| Cache: auxiliary only/invalid context | Loading remains until server result |

## 22. Remaining unknowns

- Production counts, duplicate manual assignments, malformed Load Stats documents, and records above query limits were not read; this was a repository audit.
- Whether cross-area manual trainer assignment is an approved override or a defect is not specified in code beyond the comment that code matching is only a suggestion.
- Scheduler platform retry settings and deployed Firestore indexes/rules may differ from repository files; only checked-in configuration was audited.
- A device configured outside Asia/Riyadh was not run, so the local-timezone risk is static.
- The shift-boundary loader race was not forced with delayed Firestore; its code path is deterministic but timing-dependent.
- Push delivery after notification creation was not executed; only producer and trigger wiring were traced.
- Existing untracked audit scripts/reports and the dirty `functions/rosterSync.js` were treated as pre-existing user work and not modified.

## 23. Commands and validation results

### Repository baseline

`git status --short` before the audit:

```text
 M functions/rosterSync.js
?? audit-input-period5/
?? audit-output/
?? docs/audits/DutySync-notifications-ota-preflight.md
?? scripts/audit-dashboard-excel-firestore-20260714.js
?? scripts/audit-roster-import-regression.js
?? scripts/dashboard-live-audit.cjs
?? scripts/extract-jul14-roster-audit.js
```

Branch was `master`; HEAD was `160b884641bb72f70f9a07237197ab322b0b13c5`. The only tracked pre-existing diff was `functions/rosterSync.js`; the index was clean. No pre-existing file was changed or staged by this audit.

Recent log:

```text
160b884 Fix swap inbox layout on narrow screens
930a96e Rebuild notification delivery and swap reliability
2419367 Fix load stats context and orientee education matching
98f89b3 Document notifications and permissions audit
2aafc9f Raise iOS deployment target for ML Kit OCR
187dee0 Add equipment OCR and complete source override release
ee480e2 Disable mobile scheduling operations
8165149 Improve schedule review safety and usability
248e80b Harden employee identity and repair Unicode collision
a756fb1 Unify employee identity and source access
70cbc23 Improve schedule review safety and usability
f876bef Add synced previous schedule and bulk profile editing
38bacb0 Fix scheduling calendar and rollback integrity
646d2e0 Fix scheduling integrity and approved export
65f4a1c Finalize scheduling readiness and workforce exclusions
```

### Validation

| Command | Result |
|---|---|
| `npm run typecheck` | PASS, `tsc --noEmit`, exit 0 |
| `node --check functions\index.js` | PASS, exit 0 |
| `node --check functions\orienteeMatching.js` | PASS, exit 0 |
| `npx tsx scripts/load-stats-orientee-reminder-smoke.ts` | PASS, 14/14 checks |
| `git diff --check` | PASS, exit 0; only pre-existing LF/CRLF warning for dirty `functions/rosterSync.js` |
| Executed shift matrix via `npx tsx -e` with `TZ=Asia/Riyadh` | PASS; values recorded in section 5 |

Files inspected include `App.tsx`, `app/OperationsDashboardScreen.tsx`, `app/HomeScreen.tsx`, `app/LoadStatsScreen.tsx`, `app/loadStatsContext.ts`, `app/orienteeUtils.ts`, `app/shiftTiming.ts`, `app/coverageSettings.ts`, `app/bookingScheduleImpact.ts`, `app/useRoster.ts`, `app/useRosterCalendar.ts`, `app/DutySyncUI.tsx`, `app/roles.ts`, `app/theme.ts`, `functions/index.js`, `functions/rosterSync.js`, `functions/orienteeMatching.js`, `scripts/load-stats-orientee-reminder-smoke.ts`, `firestore.rules`, `firestore.indexes.json`, `firebase.json`, and `package.json`, plus repository-wide searches and Git history/blame for relevant files.

No deploy, Firebase write, source edit, staging, commit, formatter, dependency update, rule/index change, or native build was performed.

AUDIT COMPLETE
SOURCE FILES CHANGED: NONE
REPORT FILE CREATED: docs/operations-dashboard-current-state-audit.md
NO EXPO UPDATE REQUIRED
NO FIREBASE DEPLOY REQUIRED
NO NEW BUILD REQUIRED
