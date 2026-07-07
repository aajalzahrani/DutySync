# DutySync Firebase Read/Write Audit

Scope: reviewed app and functions usage of `getDoc`, `getDocs`, `onSnapshot`, `setDoc`, `updateDoc`, `addDoc`, `deleteDoc`, batched writes, and callable/function writes. This is a cost-control audit, not a permissions review.

| Screen/function | Trigger | Reads | Writes | Listener? | Risk | Optimization recommendation |
|---|---|---:|---:|---|---|---|
| App startup | App launch/session restore | Small user/session/config reads through existing auth/session flow | Push token/user preference updates only when needed | Limited | Low | Keep startup reads scoped to current user and avoid adding global listeners. |
| Home | Screen focus/resume and live schedule status | Current employee schedule/status, active events, alerts badge | None unless user changes notification/token state | Scoped listeners may exist for current user data | Medium | Keep reads scoped to current employee/date; avoid reading all schedules. Cache current-day derived data in memory where practical. |
| Profile | Opening Profile | Mostly local `user` route data | Sign out local storage only | No | Low | Current Profile hub uses route user data and does not add Firestore reads. |
| ProfileGroupDetail | Opening a specific profile group | Group-specific reads: notifications read one employee doc; Personnel File controls read `settings/personnelFile`; Schedule Upload reads sync status through existing component | Group-specific writes only on confirmed toggles/actions | No broad listener observed in inspected path | Medium | Continue loading only the active group. Avoid preloading all admin tools. |
| Dashboard | Opening/refreshing dashboard | Coverage docs by selected date/shift, summary/request cards, load stats, orientee matching inputs | Orientee assignment/change trainer writes only after confirm | Scoped listeners/one-time reads depending section | Medium | Keep date/shift scoped reads. Do not add polling. Keep Education trainer search local from already loaded candidates. |
| Events | Opening Events and selecting date/area | Selected date/shift/area staff suggestions and active event impact | Event create/update only after save | Scoped only | Medium | Avoid default next-shift reads; keep picker reads scoped by selected date/shift/area. |
| Requests | Requests screen/inbox | Current user relevant requests/swaps and role-specific approval queues | Request actions after user confirmation | Scoped | Medium | Keep current-user and role queue scopes. Avoid loading all historical requests. |
| Bookings | Booking screen | Current user/role booking list and selected schedule impact | Booking create/update/approve/reject after user action | Scoped | Medium | Keep date/user scopes and avoid reading all bookings for non-admin users. |
| Schedule Upload / OneDrive sync UI | Opening upload modal and pressing refresh/sync | `settings/oneDriveScheduleSync`, recent sync events/status | Manual sync request/status writes; upload queues files | No broad listener required | Medium | Personnel File auto-sync now skips unchanged files and 2-hour cooldown windows to avoid repeated bulk writes. |
| Personnel File sync | OneDrive webhook/manual upload/import worker | Settings hash/cooldown check; personnel importer reads workbook payload | Bulk `personnelFiles` writes only when changed and allowed by cooldown/force rules | No | High | Keep hash check before import. Do not write `personnelFiles` when hash unchanged. Reuse consolidated items only. |
| Respiratory Equipment | Search, readiness drill-down, updates/import | Exact device lookup first, then token search with `array-contains`; readiness lists read only when tapped | Device updates/import writes device docs and logs | No | Medium | Search no longer reads all devices. Existing devices need re-import/backfill once to populate `searchTokens`. |
| Notifications | Badge/Alerts screen | Current-user unread alerts only | Mark read/delete/notification preference writes | Current-user scoped listener possible | Medium | Keep badge scoped to current employee only. Avoid global alert queries. |
| Employee Management | Opening management/search/export | Scoped employee list/search reads | Employee updates/create/reset actions after confirmation | No broad listener required | Medium | Use already loaded employee rows for export where possible; avoid re-reading on each keystroke. |
| Ads Firebase toggle/settings | App/screens that show ads | Small settings read | None from normal display | No | Low | Cache ad setting per session where possible; avoid reading settings per rendered banner. |
| Respiratory import/functions | Manual import confirmation | Existing lookup/device conflict reads | Batched device/lookup/log writes | No | Medium | Token generation is included on create/import/update paths; no extra reads added. |

## Changes made from this audit

- Respiratory device search now avoids prefix-only scans and uses exact lookup first, then a single `array-contains` token query with client-side active filtering.
- Personnel File OneDrive sync now has a roster-type-specific hash/cooldown gate before queueing/importing, reducing duplicate bulk writes.
- Profile quick actions now use role-aware smart actions without adding new Firebase reads.

## Remaining cost notes

- Existing respiratory device docs created before `searchTokens` will not be searchable by device name/model until they are re-imported or backfilled.
- Dashboard and Events should continue to be reviewed whenever new cards are added, because they are the highest risk areas for accidental broad reads.
