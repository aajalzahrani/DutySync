# Educational Activities Booking and Attendance

## Initial Repository Status

- Audit captured: 2026-07-26 14:22 Asia/Riyadh.
- Branch: `feature/events-workflow-display-1.28.84`.
- Initial commit: `c65fa2509fa0f9c10b0677b86e0d716fe3fca011`.
- The initial working tree contained one pre-existing modified file, `docs/firestore-read-amplification-report.md`, and the pre-existing untracked audit files recorded in `C:\Users\abdul\AppData\Local\Temp\dutysync-educational-activities-initial-status.txt`.
- Those pre-existing files were not edited, staged, removed, or packaged by this task.

## Architecture Audit

- Navigation is a root React Navigation stack in `App.tsx` with role-gated bottom tabs.
- Home shortcuts use `ActionTile` from `app/DutySyncUI.tsx`.
- Shift Swap had a Home shortcut and a separate complete Requests workflow. Only the Home shortcut was replaced.
- Management Tools is reached through `ProfileScreen` and rendered by `ProfileGroupDetailScreen`.
- Canonical roles come from `app/roles.ts`: `employee`, `orientee`, `supervisor`, `line_manager`, `operation`, and `owner`.
- Activity creation uses the existing management capability boundary: Line Manager, Operation, and Owner.
- Employee identity retains `employeeId` as the original string and uses a separate normalized comparison value.
- Existing notification documents and `sendPushOnNotificationCreated` remain the delivery pipeline.
- Notification response routing is centralized in `app/notifications/notificationRouting.ts`.
- Existing Firebase initialization in `app/firebaseConfig.ts` is reused.
- Existing `expo-camera@17.0.10` and existing native camera permissions are reused.
- No QR rendering dependency existed. A local fixed-capacity QR encoder was added without a native package or external QR service.
- Firestore's previous fallback rule allowed every authenticated user to read and write. New feature collections are explicitly excluded from that fallback and receive narrower rules.
- Existing smoke tests are script-based and commonly combine pure behavior checks with production-source boundary checks.

## Architecture Summary

The client owns presentation, bounded cached reads, form state, and callable invocation. Cloud Functions resolve the authenticated active employee and own all authoritative mutations. Firestore transactions protect seat counts, booking uniqueness, request decisions, QR check-in, attendance counts, and the mandatory notification campaign. Cloud Tasks deliver booked-session reminders. Session QR secrets stay in a server-only collection.

## UI Flows

Employee:

`Home -> Educational Activities -> Available / My Bookings / Speaker Activities / Completed`

Management:

`Profile -> Management Tools -> Educational Activities -> Create / Review / Publish / Manage`

Speaker:

`Educational Activities -> Speaker Activities -> Assigned Activity -> Session Operations`

The application UI contains concise production labels, validation messages, confirmations, and empty states. Technical explanations remain in this report.

## Home Integration

- The Shift Swap `ActionTile` was removed from Home only.
- Educational Activities uses the same Home grid and `ActionTile`.
- Home displays exact values from 0 through 9 and `10+` at ten or more.
- Home never issues a Firestore count query.
- One callable resolves the active employee, performs a bounded audience query, and excludes the employee's active bookings.
- A module cache with a 60-second TTL and keyed single-flight deduplicates Home/focus/page loads.
- Load failure displays `Sessions unavailable`, not a false zero.

## Employee Tab Structure

- `Available`: one card per eligible activity, grouped from future sessions with an open regular seat.
- `My Bookings`: loaded only when selected.
- `Speaker Activities`: present only when a bounded assignment query returns at least one activity.
- `Completed`: cancelled bookings and bookings whose authoritative activity or session status is Completed/Cancelled. Start time alone does not complete a booking.

## Speaker Activities Design

Speaker assignments are stored as original and normalized Employee IDs. The Speaker tab calls `loadSpeakerEducationalActivities`, which resolves the active employee on the server and queries `speakerEmployeeIdsNormalized array-contains actor.employeeIdNormalized`. The query accepts only Published, Booking Closed, In Progress, and Completed activities, is limited to 40 records, and reuses the result for tab visibility and content. Draft and Cancelled activities are not returned to the employee-facing Speaker tab.

Assigned Speakers can view sessions, attendees, extra attendees, pending requests, attendance state, and counts. They can approve or reject requests, display or replace QR, open or close attendance, and record or correct attendance while editable.

## Speaker Scoped Authorization

Every Speaker callable validates:

1. Firebase authentication.
2. Dynamic active employee access for the current Riyadh date.
3. Exact normalized Employee ID membership in the activity's speaker list.
4. Session-to-activity relationship.
5. Operation permission.
6. Current activity and session state.

Speaker assignment does not change the primary role or grant Management Tools, creation, publication, audience editing, capacity editing, activity cancellation, or unrelated activity access.

## Management Authorization

- Line Managers create and manage activities they created.
- Operation and Owner can manage the bounded management list.
- Employee and Supervisor roles cannot create activities.
- A Speaker without a separate management role receives only assigned-activity operations.
- The server repeats all authorization checks; UI visibility is not a security boundary.

## Activity Form

The form includes:

- Required trimmed title and optional description with length limits.
- Mandatory or Optional type.
- Online, Physical Attendance, or Blended delivery.
- Multiple Speakers selected from a bounded employee search.
- Start and end dates.
- Available Weekdays or Specific Dates generation.
- Four time presets and multiple custom times.
- Duplicate and overlap validation.
- Positive whole-number capacity.
- All Staff, canonical roles, Orientees, or Specific Employees.
- Required location/link rules by delivery mode.
- Stable instruction keys and optional notes.
- Optional booking deadline.
- Review before save/publication.
- Individual generated-session exclusion before publication.
- Unsaved-change navigation protection.

## Session Generation

Sessions are generated from selected dates multiplied by selected time slots. All date/time construction is anchored to `Asia/Riyadh` using the `+03:00` offset, avoiding unsafe device-local date parsing. Session IDs are deterministic hashes of activity ID and date/time key. Duplicate dates and slots collapse to one session.

## Booking Architecture

- One deterministic booking document exists per activity and employee.
- A Firestore transaction rereads activity, session, booking, and attendance request.
- The last seat is decided inside the transaction.
- One active booking per activity is enforced.
- Booking increments `bookedCount` once.
- Cancellation decrements the appropriate regular/extra counter once and never below zero.
- Rebooking updates the deterministic cancelled booking.
- A regular booking cancels a pending attendance request.
- `hasRegularSeat` is updated atomically, so Home queries authoritative availability rather than filtering an arbitrary full page.

## Attendance Request Architecture

The request callable verifies that every eligible future scheduled session is full. One deterministic request exists per activity and employee. Approval and rejection use transactional status checks, so concurrent Speaker decisions produce one result. Approval creates an `extra_approved` booking and increments only `extraAttendeeCount`.

## Notification Architecture

- Existing `notifications` documents and existing push delivery are reused.
- Published Optional activities cannot send a publication notification.
- A published Mandatory activity can run one deterministic campaign.
- The activity document atomically records `processing` and later `completed`.
- Recipient eligibility and audience matching are resolved on the server.
- Notification IDs are deterministic per campaign and recipient, making retries idempotent.
- Mandatory notifications deep-link to the exact activity.
- Reminder notifications deep-link to the exact activity and session.

## Cloud Tasks Reminder Design

- Every successful regular booking and approved Extra booking schedules its own task at `startsAt - 30 minutes`.
- The payload contains `bookingId`, `activityId`, `sessionId`, expected session start, and `reminderVersion`.
- The handler reads that one booking, activity, and session. It does not query or fan out to session attendees.
- Bookings beyond the Cloud Tasks near-term scheduling window are marked `staged`.
- A bounded daily Riyadh scheduler stages at most 200 newly eligible booking tasks.
- Task and notification IDs include the booking, reminder version, and expected start, so retries remain idempotent.
- A stale version/time, cancelled booking, cancelled/completed session, or inactive activity safely no-ops.
- Correctness does not depend on deleting an obsolete task; version and expected-start checks invalidate it.

## QR Security Model

- QR payload format is short and opaque: `DSA1.<sessionId>.<token>.<version>`.
- Tokens are generated with cryptographic randomness.
- The server-only secret document stores the token and SHA-256 hash; Firestore Rules deny all client access.
- Raw tokens are never logged and are returned only by authorized callables.
- Replacing a QR increments its version and invalidates the old payload.
- Check-in uses a timing-safe hash comparison.
- Check-in requires attendance to be open, the configured window of 15 minutes before start through 30 minutes after start, and an active regular or approved-extra booking for that exact session.
- Duplicate scans are idempotent.
- QR scanning never creates a booking.
- The QR bitmap is rendered locally from a deterministic 37x37 matrix; no token is sent to an external QR service.
- A fake-token matrix was decoded successfully with an independent temporary `jsQR` installation outside the repository. The temporary package is not an application dependency, and its decoded matrix hash is retained as a conformance vector in the domain smoke test.

## Manual Attendance

Assigned Speakers and separately authorized managers can set Present, Absent, Excused, No Show, or Not Recorded. Transactions compare old and new status and adjust `attendanceCount` exactly once. Counts cannot become negative. Completed and cancelled activities are read-only.

## Data Model

### `educationalActivities`

Activity definition, original/normalized Speakers, audience keys, date/time generation inputs, delivery details, status, ownership, publication audit, and mandatory campaign state.

### `educationalActivitySessions`

Deterministic generated sessions, Riyadh timestamps, capacity/counters, `hasRegularSeat`, audience keys, activity status, Speaker scope, attendance state, and QR version.

### `educationalActivityBookings`

Deterministic activity/employee booking, original and normalized Employee ID, auth UID, session details, regular/extra type, booking state, attendance state/audit, and per-booking reminder version/state.

### `educationalActivityAttendanceRequests`

Deterministic activity/employee request, original and normalized Employee ID, auth UID, preferred sessions, decision state, and decision audit.

### `educationalActivitySessionSecrets`

Server-only QR token, token hash, version, activity/session relationship, and creation/regeneration audit.

No legacy roster, dashboard, swap, Event, or scheduling collection is written by this feature.

## Functions Added Or Changed

New exports:

- `loadAvailableEducationalSessions`
- `loadMyEducationalBookings`
- `saveEducationalActivityDraft`
- `loadEducationalActivityBundle`
- `loadManagedEducationalActivities`
- `loadSpeakerEducationalActivities`
- `loadEducationalSessionOperations`
- `publishEducationalActivity`
- `bookEducationalSession`
- `cancelEducationalBooking`
- `submitEducationalAttendanceRequest`
- `decideEducationalAttendanceRequest`
- `setEducationalAttendanceOpen`
- `getEducationalSessionQr`
- `regenerateEducationalSessionQr`
- `checkInEducationalSession`
- `updateEducationalManualAttendance`
- `sendEducationalMandatoryAnnouncement`
- `updateEducationalActivityStatus`
- `cancelEducationalSession`
- `educationalSessionReminderTask`
- `stageEducationalSessionReminders`

`functions/index.js` registers these exports. The existing push delivery payload now also carries `activityId` and `sessionId`; its delivery, device, retry, and receipt behavior is unchanged.

## Firestore Rules Changes

- Direct client writes to all five Educational Activities collections are denied.
- Activity and session records are loaded through authorized callables; direct client reads and writes are denied.
- Employees can directly read only booking/request documents carrying their auth UID.
- Session secrets cannot be read or written by clients.
- The previous authenticated fallback explicitly excludes all five feature collections, preventing it from overriding the narrower rules.

## Required Indexes

Eleven composite indexes are required:

1. Sessions by audience, activity status, seat availability, session status, start time, and document ID: Home/Available callable.
2. Bookings by auth UID, status, and ascending start time: active-booking exclusion.
3. Bookings by auth UID and descending start time: My Bookings/Completed.
4. Activities by normalized Speaker Employee ID, visible status, and end date: Speaker Activities.
5. Activities by creator normalized ID and update time: Line Manager management list.
6. Sessions by activity and start time: activity details/publication.
7. Sessions by activity, status, and start time: full-session attendance request.
8. Bookings by session, booking time, and document ID: paged attendee list.
9. Requests by requested session, descending request time, and descending document ID: paged request history.
10. Bookings by session, active status, and recorded-attendance time: cancellation protection.
11. Bookings by reminder state and reminder time: future reminder staging.

## Read/Write Budget

Actual billed reads depend on returned document count; limits are hard upper bounds per query.

- Home cold load: actor lookup up to 2, active bookings paged up to 500 for whole-activity exclusion, and up to 100 eligible-session reads to return 0-9/10+. No count query. Same-mode cache/focus reuse can reduce this to zero.
- Available first or subsequent page: actor lookup up to 2, active bookings paged up to 500 for authoritative whole-activity exclusion, and a bounded scan of up to 300 eligible sessions to find as many as 30 new Activity cards. Home and Available use separate cache keys because their response shapes and limits differ.
- My Bookings/Completed: actor lookup up to 2 plus one callable query up to 100 sanitized booking DTOs.
- Speaker Activities: actor lookup up to 2 plus one bounded normalized Employee ID query up to 40, reused for visibility and list.
- Management first page: actor lookup plus 20 activities; subsequent pages are 20.
- Activity details: actor lookup, one activity, one deterministic employee booking, one deterministic employee request, and up to 101 session reads to enforce the 100-session ceiling.
- Booking: actor/activity/session reads plus four transaction reads; two or three writes.
- Booking cancellation: actor lookup plus booking, session, and activity transaction reads; two writes.
- Session cancellation: actor/session/activity reads, then a transaction rereads session/activity and two bounded recorded-attendance queries. Related active bookings are paged in batches of 200; each active booking receives one cancellation write and an approved Extra request receives one status write.
- Attendance request: actor, activity, and the selected session, followed by four transaction reads; one deterministic request write.
- Request approval: actor/request/activity/session plus four transaction reads; three writes.
- Session operations: actor, session, and activity plus up to 100 bookings and/or 100 requests per requested page. Booking and request pages can be loaded independently.
- QR retrieve: actor/session/activity/secret; zero writes for an existing secret or two writes when created/replaced.
- QR check-in: actor/session plus three transaction reads; zero writes when already Present or two writes otherwise.
- Manual attendance: actor/booking/session/activity plus three transaction reads; one or two writes.
- Mandatory announcement: actor/activity/claim reads, paginated employee reads, one deterministic notification write per eligible recipient, and one final activity write. Existing notification delivery then handles push devices.
- Reminder execution: exactly one booking, one activity, and one session read; at most one deterministic notification write and one booking reminder-state write.
- Reminder staging: one bounded query of up to 200 staged booking reminders per daily run.

No listener, polling loop, per-card query, per-employee client query, or repeated count query was added.

## Navigation And Deep Links

Seven root routes were added and documented in `docs/navigation-route-back-matrix.csv`. Mandatory activity notifications open `EducationalActivityDetails` with the exact activity. Session reminders include exact activity and session IDs. Existing Event, Shift Swap, request, booking, and alert routing remains present.

## Review Corrections

1. Reminder tasks are now created per active booking, after a regular booking succeeds or an Attendance Request is approved as Extra. The handler reads only the payload booking, activity, and session. The former session publication/fan-out design and its 500-booking limit are removed.
2. Reminder tasks and notifications use deterministic booking/version/start identities. Booking cancellation and activity/session cancellation increment the booking reminder version. A stale task no-ops even when physical task deletion is unavailable.
3. Booking cancellation rereads the authoritative booking, session, and activity inside the transaction. It rejects cancellation after session start, after attendance, after completion/cancellation, after the configured deadline, and after a prior cancellation. Counters use a non-negative absolute value and regular-seat availability is restored.
4. `no_show` is supported by backend validation, shared types, management controls, attendance summaries, employee display labels, and smoke tests.
5. The attendance window is consistently start minus 15 minutes through start plus 30 minutes in Open Attendance, QR check-in, and employee QR visibility. Server time remains authoritative for mutations.
6. `loadEducationalActivityBundle` returns only the current employee's deterministic `myAttendanceRequest`. The employee screen refreshes after submission, displays Pending/Approved/Rejected/Cancelled, and prevents duplicate Pending or Approved submission.
7. Attendance Request approval rereads the request, activity, requested session, and deterministic booking in one transaction. It requires Pending, the exact requested session belonging to the activity, a future Scheduled session, full regular capacity, an active activity, no active booking, and no recorded attendance. The first valid decision wins.
8. Activities are limited to 100 generated sessions in client validation, server validation, save, publish, bundle, request submission, and status operations. The server reads 101 only to detect and reject an invalid 101st session.
9. Available results exclude booked activity IDs, use a stable start-time/document-ID cursor, skip activity IDs already loaded by the client, and render one card per activity. Cards show the next available session without claiming aggregate totals from a partial page. Activity Details continues to show the complete session list.
10. Activity and session cancellation paginate related active bookings, mark them Cancelled with reason/time/actor, update authoritative activity/session status, and invalidate reminder versions.
11. Callable responses use explicit activity, session, booking, and Attendance Request DTOs. Employee responses omit auth UIDs, specific employee lists, audience internals, QR secrets, notification campaign fields, and unrelated authorization metadata. Management operations receive employee identity only where the screen requires it.
12. My Bookings now uses `loadMyEducationalBookings`, so the employee UI no longer maps raw booking Firestore documents.
13. Completed classification uses authoritative booking/activity/session status. A started session does not move to Completed automatically, and a cancelled future booking cannot remain active.
14. Activity Details now shows date range, booking deadline, selected instruction labels, additional notes, booking state, attendance state, and Attendance Request state.
15. The editor now uses date and time pickers for Booking Deadline and stores the selected Riyadh value. The raw ISO input was removed.
16. Firestore index 11 targets staged booking reminders by `reminderState` and `reminderAt`.
17. The Firestore and Auth emulator permission gate passed on the existing Android Studio JBR 21 with a demo-only project.

Files changed in this correction pass:

- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/educationalActivities/EducationalActivitiesUI.tsx`
- `app/educationalActivities/educationalActivityDomain.ts`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `functions/educationalActivities.js`
- `firestore.indexes.json`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-domain-smoke.ts`
- `scripts/educational-activities-integration-smoke.ts`
- `scripts/educational-activities-rules-smoke.ts`
- `docs/educational-activities-implementation-report.md`

## Final Review Corrections

1. Expo notification payloads include exact `activityId` and `sessionId`. Educational notification routes omit direct entity-read metadata, so ordinary employees navigate to the details screen and the authenticated `loadEducationalActivityBundle` callable performs eligibility checks. Bundle calls retain same-account single-flight deduplication but do not reuse a stale authorization result cache. Legacy Event, Swap, Booking, Request, and Alert entity validation remains unchanged.
2. Session reminders place the exact routed Session first in Activity Details and identify it as the Reminder Session.
3. Attendance Request submission accepts one full future `requestedSessionId` plus an optional bounded `reason`. Pending and Approved states reject duplicates. Rejected and Cancelled deterministic requests can be resubmitted, with the prior decision appended to bounded history.
4. Employee details show current request status, requested Session, approved Session, and Reason. Management shows requested Session, Reason, current status, and prior decisions. Approval is bound to `requestedSessionId`.
5. Session operations use independent 100-record booking and request pages with timestamp/document-ID cursors. The client appends by document ID, searches only loaded rows, provides separate Load More controls, and labels summaries as loaded data.
6. QR retrieval and regeneration require an active Activity and a Scheduled, Booking Closed, or Attendance Open Session. Draft, Completed, and Cancelled contexts are rejected.
7. QR display includes Activity Title, Session Date, Start, End, Delivery, Location when present, and Attendance Open/Closed. Existing `expo-sharing` and `expo-file-system` dependencies share a temporary SVG generated from the local QR matrix. The raw token is absent from filenames, logs, and visible text, and the temporary file is deleted in `finally`.
8. Session cancellation transactionally rereads the Activity, Session, and active recorded-attendance queries. It rejects started, Attendance Open, attended, and Completed contexts. Future active bookings are cancelled and reminders invalidated; attendance fields and attendance count are never cleared.
9. Available Activities return one Session representative per Activity, use a stable cursor and a bounded 300-session scan per page, skip already loaded Activity IDs, and expose Load More. Home retains its lightweight 0-9/10+ Session result without polling or count queries.
10. No production deployment, EAS Update, native build, stage, commit, or push was performed.

Files touched by Final Review Corrections only:

- `functions/educationalActivities.js`
- `functions/index.js`
- `app/notifications/notificationRouting.ts`
- `app/HomeScreen.tsx`
- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityQrDisplayScreen.tsx`
- `app/educationalActivities/EducationalActivitiesUI.tsx`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `firestore.indexes.json`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-integration-smoke.ts`
- `docs/educational-activities-implementation-report.md`

Correction-only archive:

- `C:\Users\abdul\Downloads\DutySync-educational-activities-final-review-corrections-20260726.zip`
- 16 entries: the 15 files above plus `changed-files.txt`.

## Tests Executed

Passing:

- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- `npx tsx scripts/educational-activities-domain-smoke.ts`: 45 assertions passed.
- `node scripts/educational-activities-backend-smoke.js`: 118 assertions passed.
- `npx tsx scripts/educational-activities-integration-smoke.ts`: 107 assertions passed.
- Firestore/Auth emulators with `scripts/educational-activities-rules-smoke.ts`: 10 permission assertions passed on JBR 21 with project `demo-dutysync-educational`.
- `npx tsx scripts/navigation-back-gesture-smoke.ts`: 52 checks passed.
- `npx tsx scripts/notification-device-registration-smoke.ts`: 41/41 passed.
- `node scripts/notification-swap-reliability-smoke.js`: 30/30 passed.
- `npx tsx scripts/firestore-read-amplification-smoke.ts`: 50/50 passed.
- `npx tsx scripts/home-next-duty-smoke.ts`: 23/23 passed.
- `npx tsx scripts/apple-account-deletion-smoke.ts`: 23/23 passed.
- `npx tsx scripts/dashboard-context-smoke.ts`: 26/26 passed.
- `npx tsx scripts/dashboard-supervisors-card-smoke.ts`: 17/17 passed.
- `npx tsx scripts/dashboard-coverage-selectors-smoke.ts`: 41/41 passed.
- `npx tsx scripts/dashboard-education-calendar-smoke.ts`: 15/15 passed.
- `npx tsx scripts/dashboard-phase0-characterization.ts`: 41 checks passed.
- `npx tsx scripts/load-stats-dashboard-binding-smoke.ts`: 18/18 passed.
- `npx tsx scripts/load-stats-dashboard-freshness-smoke.ts`: 16/16 passed.
- `npx tsx scripts/load-stats-orientee-reminder-smoke.ts`: 14 checks passed.
- `npx tsx scripts/events-workflow-smoke.ts`: 23 passed.
- `npx tsx scripts/events-data-source-pagination-smoke.ts`: 37 assertions passed.
- `npx tsx scripts/events-firestore-operation-budget-smoke.ts`: 143 assertions passed.
- `node scripts/event-notification-contract-smoke.js`: 21 passed.
- `npm run scheduling:smoke`: 113 registered and 113 executed scheduling smoke tests passed.
- `node scripts/notification-reliability-smoke.js`: 18 checks passed before its worktree guard rejected intentional uncommitted feature files.
- `node --check functions/index.js`: passed.
- `node --check functions/educationalActivities.js`: passed.
- `git diff --check`: passed.

Not completed:

- No physical-device, live Firebase, push delivery, camera scan, Cloud Tasks dispatch, or Function concurrency emulator test was performed.

## Manual Acceptance Checklist

- [ ] 1. Line Manager creates a draft activity.
- [ ] 2. Activity Title accepts free text.
- [ ] 3. Multiple Speakers selected by name or Employee ID.
- [ ] 4. Employee IDs with leading zeros remain intact.
- [ ] 5. Sessions generated from weekdays.
- [ ] 6. Sessions generated from specific dates.
- [ ] 7. Custom session time works.
- [ ] 8. Creator previews sessions before publication.
- [ ] 9. Activity published.
- [ ] 10. Targeted employee sees activity.
- [ ] 11. Non-targeted employee does not see activity.
- [ ] 12. Home card shows Available Sessions count.
- [ ] 13. Shift Swap no longer appears on Home.
- [ ] 14. Shift Swap remains inside Requests.
- [ ] 15. Employee books a session.
- [ ] 16. Seat count updates.
- [ ] 17. Last-seat conflict handled correctly.
- [ ] 18. Employee cancels and seat returns.
- [ ] 19. A future eligible session becomes full.
- [ ] 20. Employee selects one full session, reviews it, and optionally enters a reason.
- [ ] 21. Speaker sees the requested session, reason, status, and history.
- [ ] 22. Speaker approves Extra attendee.
- [ ] 23. Extra attendee does not consume regular seat.
- [ ] 24. Speaker rejects another request.
- [ ] 25. Mandatory notification button appears only for Published Mandatory activity.
- [ ] 26. Mandatory notification can be sent only once.
- [ ] 27. Optional activity has no publication notification button.
- [ ] 28. Employee receives reminder 30 minutes before booked session.
- [ ] 29. Employee assigned as Speaker sees Speaker Activities.
- [ ] 30. Supervisor assigned as Speaker sees Speaker Activities.
- [ ] 31. User without assignments does not see Speaker Activities.
- [ ] 32. Speaker can access only assigned activities.
- [ ] 33. Speaker cannot enter full Management Tools solely because of assignment.
- [ ] 34. Speaker retrieves and displays session QR.
- [ ] 35. QR fails while attendance is closed.
- [ ] 36. Speaker opens Attendance.
- [ ] 37. Booked employee scans QR.
- [ ] 38. Employee becomes Present.
- [ ] 39. Duplicate QR scan does not duplicate attendance.
- [ ] 40. Approved Extra attendee can scan QR.
- [ ] 41. Speaker records manual attendance.
- [ ] 42. Completed Speaker activity becomes read-only.
- [ ] 43. Existing Events continue affecting dashboard and schedule exactly as before.
- [ ] 44. Existing roster/calendar behavior remains unchanged.
- [ ] 45. Existing notification routes remain functional.
- [ ] 46. Mandatory and reminder notifications open the exact Activity and Session for an ordinary employee.
- [ ] 47. More than 150 attendees load through multiple pages without duplicates.
- [ ] 48. More than 100 Attendance Requests load through multiple pages without duplicates.
- [ ] 49. QR metadata and temporary-image sharing work on a physical device.
- [ ] 50. Started, Attendance Open, and attended sessions reject cancellation while a future unattended session cancels safely.

## Authentication and Form Control Production Fix

The deployed Educational Activities HTTPS callables are Firebase Functions Gen 2. Their Firebase request verification was succeeding with `auth: VALID`, but the production handlers still used the Gen 1 `(data, context)` signature. As a result, activity data was read from the request object instead of `request.data`, caller identity was read from the unused second argument instead of `request.auth`, and authenticated requests returned HTTP 401 before entering the intended business logic. Sending an ID token inside the payload did not solve this because that token was also nested under `request.data`.

`functions/educationalActivities.js` now routes every Educational Activities callable through `createEducationalV2Callable`. The adapter passes `request.data` as operation data and the Gen 2 request, including `request.auth`, as the authorization context. The existing role checks, transactions, idempotency, booking behavior, publication behavior, attendance behavior, reminder behavior, and document contracts remain unchanged. The legacy payload-token fallback remains temporarily compatible with already distributed client bundles, but the corrected client uses Firebase's standard authenticated callable transport.

`app/educationalActivities/educationalActivityAuth.ts` provides one Auth-ready and error-handling boundary. It waits for `auth.authStateReady()`, avoids sending a callable while persisted Firebase Auth is still restoring, refreshes a stale ID token once after an `unauthenticated` response, and retries the same operation once. The retry is bounded and occurs only after an authentication rejection, before any authorized mutation can run. The client no longer adds an ID token to Educational Activities payload data.

Educational Activities errors are normalized before reaching screens. Auth expiry, employee-profile resolution, authorization, connectivity, load, save, and publish failures have concise user messages. Raw `INTERNAL`, Firebase error codes, token terminology, and the incorrect `Sign in to continue.` message are not rendered by Educational Activities.

Custom session Start Time and End Time now use the existing native date/time picker in 24-hour mode. The Add Custom Time action remains disabled until both values form a valid, non-overlapping slot that does not duplicate a preset. Selected custom times remain removable. Attendees per Session now uses a minus button, directly editable numeric input, and plus button. Empty editing is allowed until blur, non-whole input is rejected, and values are clamped to the existing backend range of `1` through `10000`.

Focused verification results:

- `npx tsx scripts/educational-activities-auth-smoke.ts`: 29 assertions passed.
- `node scripts/educational-activities-backend-smoke.js`: 122 assertions passed.
- `npx tsx scripts/educational-activities-domain-smoke.ts`: 55 assertions passed.
- `npx tsx scripts/educational-activities-integration-smoke.ts`: 127 assertions passed.
- `npx tsx scripts/navigation-back-gesture-smoke.ts`: 52 checks passed.
- `npx tsx scripts/home-next-duty-smoke.ts`: 23 checks passed.
- `node scripts/notification-swap-reliability-smoke.js`: 30 checks passed.
- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- `node --check functions/educationalActivities.js`: passed.
- `node --check functions/index.js`: passed.
- `git diff --check`: passed.

Production deployment on July 26, 2026:

- All 20 affected Educational Activities callables were deployed to `us-central1`.
- `sendPushOnNotificationCreated` was deployed because the Educational Activities notification payload in `functions/index.js` adds `activityId` and `sessionId`.
- All 21 selected targets were verified `ACTIVE`.
- Firestore Rules were neither modified by this correction nor deployed.
- The deployed Educational Activities function hash is `24527d46d81d2dd93d2bcd41c59746654e1b6137`.
- The deployed push function hash is `7d5f6652ea9c857b159eedb04e1f98a989ef4a1b`.
- No application-generated post-deployment error was present for either deployed hash. One malformed JSON diagnostic request produced an expected request-parser error; the corrected probe immediately returned the expected `UNAUTHENTICATED` session-expiry response rather than `INTERNAL`.

EAS Update:

- Branch: `production`.
- Runtime: `1.28.84`.
- Platforms: Android and iOS.
- Message: `Fix Educational Activities authentication and form controls`.
- Update group: `a19630d0-03c9-4130-ad25-0ea9c84c57f8`.

No physical device was connected to this environment, and no test Owner credentials were available. Management list, Save Draft, Publish Activity, and employee list therefore still require confirmation from a signed-in device after applying the OTA.

## Production Deployment Status

The affected Functions and production EAS Update described above are deployed. Firestore Rules and indexes were intentionally not deployed by this correction.

## Required Google Cloud/Firebase Setup

- Cloud Functions API.
- Cloud Firestore API.
- Cloud Tasks API.
- Cloud Scheduler API for future reminder staging.
- Pub/Sub API used by scheduled Functions.
- The Functions runtime service account must be able to enqueue and invoke `educationalSessionReminderTask`.
- Composite indexes must finish building before production use.

## OTA Versus Native Build

No native dependency, native permission, native project file, Expo runtime policy, app version, Android versionCode, or iOS buildNumber changed. Current values remain app version `1.28.84`, app-version runtime policy, Android `134`, and iOS `134`.

The client correction was delivered by EAS Update to the matching `1.28.84` runtime. A new native build is not required by this diff.

## 2026-07-27 Booking Index And Published Edit Production Completion

### Confirmed Root Causes

1. Production `loadMyEducationalBookings` failed with `FAILED_PRECONDITION`
   because its exact and legacy Employee ID queries ordered by `startsAt`
   without the two required composite indexes. A successful booking therefore
   disappeared from Available while My Bookings and Completed could not load
   their authoritative booking list.
2. Clearing the client cache after a booking did not invalidate an already
   running booking-list promise. A stale pre-booking response could repopulate
   the cleared cache after the mutation completed.
3. The four employee tabs did not maintain fully independent load/error
   states. A Speaker load failure or empty result could hide the tab, and a
   shared loading failure could obscure valid data from another tab.
4. The published editor and backend governance contract exposed only a subset
   of the intended fields. Existing selected employees, audience, capacity,
   booking deadline, and permitted future Session inputs were not consistently
   loaded, edited, validated, and persisted.

### Firestore Composite Indexes

The production project is `staff-request-app`, database `(default)`. The
existing index inventory was listed before creation. It contained 31 composite
indexes and neither approved booking index. Exactly these two indexes were
created directly with `gcloud`:

- `CICAgOi3pZQK`: `educationalActivityBookings`, `COLLECTION`,
  `employeeIdExact ASCENDING`, `startsAt DESCENDING`, and Firestore's
  `__name__ DESCENDING`; state `READY`.
- `CICAgJjmnMgK`: `educationalActivityBookings`, `COLLECTION`,
  `employeeIdNormalized ASCENDING`, `startsAt DESCENDING`, and Firestore's
  `__name__ DESCENDING`; state `READY`.

The final inventory contains 33 composite indexes. Added: 2. Deleted: 0.
Existing indexes modified: 0. `firestore.indexes.json` was not used for this
operation, modified by this correction, or deployed. Firestore Rules were not
modified by this correction and were not deployed.

### Production Booking Read

After both indexes reached `READY` and again after the Function deployment, the
real production `loadMyEducationalBookings` callable was invoked with an
existing active, auth-linked, legacy-unique identity. The result was HTTP 200
with the expected `bookings[]` contract. Both `employeeIdExact` and the legacy
`employeeIdNormalized` query paths were eligible and completed successfully.
The selected identity had zero booking records, so My Bookings and Completed
both resolved to legitimate empty states rather than a generic load error.
This verification performed zero Firestore writes and printed no employee
name, ID, email, or UID.

The production booking lifecycle was then tested with temporary isolated
documents rather than a real employee or Activity. The temporary Session was
40 days in the future, so no reminder Cloud Task was created. The deployed
`bookEducationalSession` callable created the booking, the first
`loadMyEducationalBookings` call returned it in My Bookings, and a second call
using a newly acquired ID token returned it again as the app-reload equivalent.
A temporary schema-version-1 booking was also returned through the legacy
`employeeIdNormalized` query and classified under Completed. The deployed
cancel callable moved the new booking to Completed and restored the Session
booking count to zero. The stored exact Employee ID remained a string and
preserved its leading zeros.

The temporary booking, legacy booking, Session, Activity, employee document,
and Firebase Auth user were deleted in cleanup and were read back as absent.
No real employee or Activity was modified, no notification was created, and no
reminder task was enqueued. A signed-in physical-device UI session was not
available, so the visual rendering was not screen-recorded; the actual deployed
callable and the same app classification predicates were exercised.

### Implemented Corrections

- Booking caches now use stable auth/document/exact identity keys and a cache
  epoch. A stale in-flight read cannot repopulate a cache invalidated by a
  booking or cancellation.
- Callable responses are structurally validated. Auth, authorization,
  unavailable backend, business precondition, internal backend, malformed
  response, network, and legitimate empty results remain distinct.
- Development diagnostics include only callable name, Firebase code/message,
  and bounded non-sensitive request context.
- Available, My Bookings, Speaker Activities, and Completed maintain
  independent loading, error, success, and empty states.
- The published editor preloads and edits permitted date generation, times,
  capacity, audience, selected employees, and booking deadline fields.
- Published Session date/time changes are rejected after booking history or
  Session start. Capacity cannot fall below current bookings. Audience
  narrowing is rejected when booking history exists. Existing bookings are
  never silently removed.
- A schedule change with no booking history regenerates deterministic future
  Session documents transactionally. Exact Employee IDs remain strings and
  leading zeros remain preserved.

### Validation

- `npm run typecheck`: passed.
- Node syntax checks for `functions/educationalActivities.js`,
  `functions/educationalActivitiesGovernance.js`, and `functions/index.js`:
  passed.
- `npx expo-doctor`: 18/18 passed.
- Educational Activities backend: 143 assertions passed.
- Educational Activities auth: 36 assertions passed.
- Educational Activities domain: 70 assertions passed.
- Educational Activities integration: 149 assertions passed.
- New production regression: 81 assertions passed.
- Final correction, Session ending, completion concurrency, report,
  governance, attendance history, QR, notifications, legacy identity,
  identity migration, Demo, Profile routing, and subcollection tests passed.
- Firestore/Auth Rules emulator: 10 assertions passed.
- Firestore production-concurrency emulator: 20 assertions passed.
- Scheduling: 113/113 registered tests passed.
- Shared dashboard, Load Stats, Events, notification registration, read
  amplification, Home, account deletion, and swap behavior tests passed.
- Three unrelated worktree-baseline guards rejected the intentional dirty
  feature tree after completing their functional checks: navigation,
  notification reliability, and OTA manager. No production behavior failure
  was reported by those checks.
- `git diff --check`: passed.

### Functions Deployment

The current factory and dynamic registration were inspected before deployment.
The following 27 Educational Activities targets plus the directly required
notification trigger were deployed, and all 28 were verified `ACTIVE`:

- `saveEducationalActivityDraft`
- `updatePublishedEducationalActivity`
- `loadAvailableEducationalSessions`
- `loadMyEducationalBookings`
- `loadEducationalActivityBundle`
- `loadManagedEducationalActivities`
- `loadSpeakerEducationalActivities`
- `loadEducationalSessionOperations`
- `publishEducationalActivity`
- `bookEducationalSession`
- `cancelEducationalBooking`
- `submitEducationalAttendanceRequest`
- `withdrawEducationalAttendanceRequest`
- `decideEducationalAttendanceRequest`
- `startEducationalSession`
- `endEducationalSession`
- `setEducationalAttendanceOpen`
- `getEducationalSessionQr`
- `regenerateEducationalSessionQr`
- `checkInEducationalSession`
- `updateEducationalManualAttendance`
- `sendEducationalMandatoryAnnouncement`
- `updateEducationalActivityStatus`
- `loadEducationalActivityReport`
- `cancelEducationalSession`
- `educationalSessionReminderTask`
- `stageEducationalSessionReminders`
- `sendPushOnNotificationCreated`

The 25 Gen 2 targets share deployed hash
`b659f4bc724ac8963cbed45e0f558418a3d823f9`. The three Gen 1 targets share
deployed hash `112899aeac1b3e101cb622589cd068b3568cc0ab`.

### EAS Update

- Channel and branch: `production`.
- Runtime version: `1.28.84`.
- Platforms: Android and iOS.
- Message: `Fix Educational Activities booking, loading, and published editing`.
- Update group: `e7ac80de-b9cb-4b10-ada0-f7352a359125`.
- Android update: `019fa3a7-0463-7330-80cc-5886077ac53b`.
- iOS update: `019fa3a7-0463-7108-81d9-074608d28a25`.
- Native build: none.
- Git stage, commit, and push: none.

## Files Touched

- `App.tsx`
- `app/HomeScreen.tsx`
- `app/ProfileGroupDetailScreen.tsx`
- `app/notifications/notificationRouting.ts`
- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityManagementScreen.tsx`
- `app/EducationalActivityQrDisplayScreen.tsx`
- `app/EducationalActivityQrScannerScreen.tsx`
- `app/educationalActivities/EducationalActivitiesUI.tsx`
- `app/educationalActivities/EducationalPeoplePicker.tsx`
- `app/educationalActivities/EducationalQrCode.tsx`
- `app/educationalActivities/educationalActivityAuth.ts`
- `app/educationalActivities/educationalActivityDomain.ts`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `app/educationalActivities/educationalQrEncoder.ts`
- `functions/index.js`
- `functions/educationalActivities.js`
- `firestore.rules`
- `firestore.indexes.json`
- `docs/navigation-route-back-matrix.csv`
- `scripts/navigation-back-gesture-smoke.ts`
- `scripts/educational-activities-domain-smoke.ts`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-integration-smoke.ts`
- `scripts/educational-activities-auth-smoke.ts`
- `scripts/educational-activities-rules-smoke.ts`
- `docs/educational-activities-implementation-report.md`

## Known Limitations

- Published activity type, delivery mode, session dates/times/exclusions, capacity, audience, and booking deadline changes are intentionally rejected instead of allowing activity/session records to diverge. Title, description, instructions, Speakers, location, and meeting link can be edited. A later reviewed change can add safe capacity increases and reminder rescheduling without weakening existing bookings.
- Activity completion and cancellation are explicit manager actions; no automatic status-transition scheduler was added.
- My Bookings returns the newest 100 records. Management activities are paginated at 20 records per page.
- Employee/Speaker selection searches a bounded active-employee set of 500 records locally.
- Future reminder staging processes at most 200 booking reminders daily.
- Firestore Rules were not edited or deployed by the authentication and form-control production fix.
- The QR matrix has structural, deterministic, and independently decoded conformance coverage, but still requires a real camera-to-screen scan test.
- No production data migration is required; existing documents are not modified until an authorized activity operation occurs.

## Remaining Device Tests

All 50 manual acceptance checks remain pending. Highest-priority device tests are camera permission, QR display-to-camera decoding and sharing, duplicate scanning, paged attendee/request loading, cancellation races, last-seat behavior on two devices, Speaker isolation, notification deep links, mandatory fan-out, and the 30-minute Cloud Task.

## Existing Feature Protection

- Events source, workflow, approval, dashboard impact, schedule impact, roster/calendar behavior, and exports were not intentionally changed.
- Dashboard and scheduling source files were not modified.
- Shift Swap remains fully present in Requests and its existing routes.
- The scoped Functions deploy and production EAS Update above were performed. No native build or commit was performed.

## Targeting, Published Editing, and UX Production Fix

### Production Findings

A read-only production inspection verified the tested Specific Employee activity end to end without recording names, Employee IDs, email addresses, or authentication UIDs in this report. The selected employee was stored with an original string Employee ID, a separate normalized Employee ID, and the exact `employee:<normalizedEmployeeId>` audience key. Both published Sessions contained the same audience key as the Activity. The selected employee's active Directory identity resolved to that exact key.

The authenticated Owner used during the reported check was the Activity creator and a selected Speaker, but was not the selected Specific Employee. The Activity therefore correctly did not appear in that Owner's Available tab. Creator, Speaker, and Owner status do not bypass employee booking audience rules. Management access remains available to the Owner, and assigned Speaker access remains available through Speaker Activities.

The generic Available failure was unrelated to Specific Employee matching. `loadSpeakerEducationalActivities` passed an undefined `data` variable into actor resolution and returned an HTTP 500. `EducationalActivitiesScreen` coupled Available, Speaker Activities, and optional Bookings in one `Promise.all`, so the Speaker failure replaced a successful Available response with the generic load error. Production logs showed successful authenticated Available queries and repeated `ReferenceError: data is not defined` failures from the Speaker callable. No missing Available index was found.

The `Not available` date/time display came from returning raw Admin SDK Firestore Timestamp values across callable DTO boundaries while the client parser expected ISO strings, milliseconds, or a different Timestamp property shape. Valid Session data was present in Firestore.

Published editing reused the full Draft editor and sent locked session-generation fields back to `saveEducationalActivityDraft`. The backend correctly rejected changed published settings, but the UI exposed those fields and displayed Draft-only actions, producing a misleading workflow.

### Corrections

- `loadSpeakerEducationalActivities` now uses its actual callable payload.
- Available and Speaker requests settle independently. A Speaker failure can no longer hide a successful Available result.
- Available, My Bookings, Management, Activity Details, and QR surfaces use explicit loading, refresh, success, empty, and error rendering so Spinner, error, and false empty states do not overlap.
- Available query failures emit a structured server log containing only error code, query mode, audience-key count, and cursor presence.
- DTO date fields are serialized as ISO 8601 strings. The client accepts ISO, milliseconds, Firestore `toMillis`, and both `seconds` and `_seconds` legacy shapes.
- Riyadh date, time, date-time, and time-range formatting share one helper.
- Published activities resolve to `edit_published`. The read-only view shows published settings and an Edit action.
- Published editing exposes only title, description, Speakers, instructions, location, and meeting link as applicable to the existing Delivery mode.
- Save Changes sends only those approved fields through `updatePublishedEducationalActivity`.
- The backend rejects every unapproved published-edit payload key, preserves published session settings, and propagates approved title, Speaker, location, and meeting-link changes to existing Sessions.
- Save Draft and Publish Activity remain confined to create and Draft review flows.
- Root-level Educational Activities modal content uses a full-screen backdrop, blocks underlying interaction, remains inside the safe area, wraps messages, and handles Android hardware back.
- Attendance timing failures display `Attendance is not available yet.` Booking failures and session cancellation failures use action-specific titles.
- Management Session cards show date, start/end time, capacity, booked, available, extra, attendance, and status. Operational controls expand only on the selected Session.
- Employee Activity cards remain grouped once per Activity and show delivery, date range, next Session, Speakers, location/online status, total available seats or `All Sessions Full`, booking deadline, and the appropriate View Sessions or Request Attendance action.

### Targeting Contract

- Original Employee IDs remain strings and retain leading zeros.
- Normalized comparison IDs are stored separately.
- Specific Employee visibility uses the exact normalized audience key.
- Unrelated employees, creators, Speakers, and Owners do not gain Available visibility.
- All Staff continues to use the `all` key.
- Session audience keys remain identical to the Activity audience keys after publication.
- Updating Speakers clears the Educational Activities client cache and updates Speaker assignment fields without changing Target Audience.

### Files Changed By This Correction

- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityManagementScreen.tsx`
- `app/EducationalActivityQrDisplayScreen.tsx`
- `app/educationalActivities/EducationalActivitiesUI.tsx`
- `app/educationalActivities/educationalActivityDateTime.ts`
- `app/educationalActivities/educationalActivityDomain.ts`
- `app/educationalActivities/educationalActivityPublishedEdit.ts`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `functions/educationalActivities.js`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-domain-smoke.ts`
- `scripts/educational-activities-integration-smoke.ts`
- `docs/educational-activities-implementation-report.md`

### Verification

- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- Educational Activities Auth: 29 assertions passed.
- Educational Activities Backend: 137 assertions passed.
- Educational Activities Domain: 67 assertions passed.
- Educational Activities Integration: 146 assertions passed.
- Navigation back/gesture: 52 checks passed.
- Home Next Duty: 23/23 passed.
- Notification and Swap reliability: 30/30 passed.
- Firestore read amplification: 50/50 passed.
- Events workflow: 23 passed.
- Events pagination: 37 assertions passed.
- Events Firestore operation budget: 143 assertions passed.
- Event notification contract: 21 passed.
- Dashboard context: 26/26 passed.
- Dashboard coverage selectors: 41/41 passed with 134 parity comparisons and zero mismatches.
- Dashboard Supervisors: 17/17 passed.
- Load Stats dashboard freshness: 16/16 passed.
- Scheduling: 113 registered smoke tests passed.
- Notification device registration: 41/41 passed.
- `node --check functions/educationalActivities.js`: passed.
- `node --check functions/index.js`: passed.

`notification-reliability-smoke.js` completed its notification assertions but its repository guard rejected unrelated, pre-existing tracked changes in the intentionally dirty worktree. No notification production file was changed by this correction.

### Deployment

The following nine Gen 2 callables were deployed to `us-central1`:

- `updatePublishedEducationalActivity`
- `loadAvailableEducationalSessions`
- `loadMyEducationalBookings`
- `loadEducationalActivityBundle`
- `loadManagedEducationalActivities`
- `loadSpeakerEducationalActivities`
- `loadEducationalSessionOperations`
- `getEducationalSessionQr`
- `regenerateEducationalSessionQr`

All nine are `ACTIVE` with deployed hash `f3f6ac3f8ee923dff9af26614516b6fee4c1147c`. Post-deployment logs show successful rollout startup probes and no new `INTERNAL` failure. Historical `data is not defined` entries remain visible only before the new revision deployment. Safe unauthenticated probes against Available, Speaker Activities, and Published Update all returned the expected `UNAUTHENTICATED` session-expiry response rather than `INTERNAL`.

Production EAS Update:

- Branch: `production`.
- Runtime: `1.28.84`.
- Platforms: Android and iOS.
- Message: `Polish Educational Activities targeting and published editing`.
- Group ID: `d8c59c11-ab26-441d-8fa6-29426232beb5`.
- Android update ID: `019f9f95-4613-7ac1-b296-e3424af035fd`.
- iOS update ID: `019f9f95-4613-7d58-aef8-20d126174654`.

Firestore Rules were not modified or deployed. No new query was introduced, and no Firestore index deployment was required. No native build was performed.

### Remaining Device Checks

No physical-device test was performed in this environment. After applying the production update, verify with two test accounts: the exact selected employee should see and open the Activity in Available, while an unrelated employee and a non-targeted Owner/Speaker should not. Also verify Published Edit/Save Changes, two same-date Session selectors, QR date/start/end labels, modal coverage on a small Android screen, retry after an offline failure, and Speaker Activities access.

## In-App Session QR Attendance Production Completion

### Previous QR Behavior

The employee scanner was a generic QR action. It did not receive the exact booked Activity, Session, or Booking context, did not reject a different Session before calling the backend, and returned only a generic alert. The employee booking UI did not consistently derive scanner visibility from the exact booking, attendance state, Session state, and attendance window. The Speaker QR share contained the QR image without the Activity and Session context required for a safe handoff.

### Final Employee Flow

The production flow is now:

`Educational Activities -> My Bookings -> Activity Details -> booked Session -> Scan Attendance QR`

The scanner receives `activityId`, `sessionId`, `bookingId` when available, Activity title, and Session start/end values. The booked Session card shows its date, time, delivery mode, location or Online state, booking type, and attendance state. `Scan Attendance QR` appears only for the exact active `booked/regular` or `extra_approved/extra` booking while the Activity and Session are active, attendance is open, the booking is not already Present, and local time is inside the configured window. The server remains authoritative.

On success the camera stops, `Attendance Confirmed` and the checked-in time are shown, and `Done` returns to the booking. Activity Details reloads its existing bundle on focus, so the booking displays Present without a manual refresh or polling.

### Exact Session Matching And Server Validation

`parseEducationalAttendanceQr` and `parseEducationalQrPayload` accept only the strict `DSA1.<sessionId>.<token>.<version>` contract. The scanner compares the parsed Session ID with the opened Session before backend submission. A mismatch displays `This QR belongs to another session.` and no callable is made.

`checkInEducationalSession` validates:

- authenticated and active employee identity;
- strict QR schema, token hash, and token version;
- requested Session against the QR Session;
- requested Activity against the Session Activity;
- requested Booking ID against the deterministic employee booking;
- active Activity and Session;
- attendance-open state;
- server time from 15 minutes before Session start through 30 minutes after Session start;
- an existing exact Activity/Session booking;
- exact `booked/regular` or `extra_approved/extra` status pairing;
- employee identity and auth linkage;
- existing Present attendance.

The QR scan does not create a booking, move a booking to another Session, or treat a Speaker assignment as a booking.

### Idempotent Attendance

The Firestore transaction reads the current Activity, Session, QR secret, and exact Booking. The first valid scan writes `attendanceStatus: present`, `attendanceMethod: qr`, `checkedInAt`, `attendanceRecordedAt`, the recording employee, and increments `attendanceCount` once. A repeated valid scan returns `alreadyPresent: true` before the increment and performs no second attendance write.

The completion log records Activity, Session, Booking, and idempotency state only. It does not record the raw QR payload or token.

### Scanner And Speaker Experience

The full-screen Expo Camera scanner now includes safe-area handling, Session context, a visible scan frame, processing lock, permission loading and denial states, camera-unavailable handling, normalized production errors, `Scan Again` for recoverable failures, and `Back to Booking` for permanent failures. The raw payload and token are never rendered or logged.

The selected Speaker Session presents the operational order through state-aware actions:

1. Open Attendance.
2. Display QR.
3. Employees scan.
4. Close Attendance.

`Display QR` is prominent while attendance is open. Manual Attendance remains available. Closing attendance immediately causes server-side QR eligibility to fail.

### QR Display And Sharing

The QR screen shows Activity title, Session date, start/end time, delivery mode, location where applicable, attendance state, and the QR image. The shared SVG includes the QR, Activity title, Session date/time, and `Open DutySync and scan from your booked session.` The filename contains only a timestamp and never includes the token.

### Cache And Read Impact

Existing Educational Activities cache invalidation and focus refresh paths are reused after attendance changes. No polling, AppState refresh loop, Firestore listener, new query, or new index was added by this completion.

### Files Changed By This Completion

- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityQrDisplayScreen.tsx`
- `app/EducationalActivityQrScannerScreen.tsx`
- `app/educationalActivities/EducationalActivitiesUI.tsx`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `app/educationalActivities/educationalAttendanceQr.ts`
- `functions/educationalActivities.js`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-integration-smoke.ts`
- `scripts/educational-activities-qr-attendance-smoke.ts`
- `docs/educational-activities-implementation-report.md`

### Verification

- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- QR Attendance: 53 assertions passed.
- Educational Activities Auth: 29 assertions passed.
- Educational Activities Backend: 137 assertions passed.
- Educational Activities Domain: 67 assertions passed.
- Educational Activities Integration: 146 assertions passed.
- Navigation back/gesture: 52 checks passed.
- Home Next Duty: 23/23 passed.
- Notification and Swap reliability: 30/30 passed.
- Notification device registration: 41/41 passed.
- Firestore read amplification: 50/50 passed.
- Events workflow: 23 passed.
- Events pagination: 37 assertions passed.
- Events Firestore operation budget: 143 assertions passed.
- Event notification contract: 21 passed.
- Dashboard context: 26/26 passed.
- Dashboard coverage selectors: 41/41 passed with 134 parity comparisons and zero mismatches.
- Dashboard Supervisors: 17/17 passed.
- Load Stats dashboard freshness: 16/16 passed.
- Scheduling: 113 registered smoke tests passed.
- `node --check functions/educationalActivities.js`: passed.
- `node --check functions/index.js`: passed.
- `git diff --check`: passed.

`notification-reliability-smoke.js` passed its functional notification assertions and then exited at its repository guard because the intentionally dirty worktree contains unrelated, pre-existing tracked changes. No notification production file was changed by this QR completion.

### Functions Deployment

The following four Gen 2 callables were deployed to `us-central1`:

- `checkInEducationalSession`
- `loadEducationalActivityBundle`
- `loadMyEducationalBookings`
- `loadEducationalSessionOperations`

All four reported `ACTIVE` after deployment. Correctly formed unauthenticated probes returned the expected HTTP 401 response and produced zero post-probe error log entries. An earlier local probe used malformed PowerShell JSON quoting and produced four framework JSON parse errors; those entries came from the audit probe, not an app or callable execution.

No Firestore Rules or indexes were deployed. `firestore.rules` had a protected pre-existing worktree difference and was not edited by this completion.

### EAS Update

- Branch: `production`.
- Runtime: `1.28.84`.
- Platforms: Android and iOS.
- Message: `Complete Educational Activities QR attendance`.
- Group ID: `6639d5c0-4954-4cb7-b93d-1ef89db5f871`.
- Android update ID: `019f9fd4-87bc-7f67-ad6b-54b7fd7615ae`.
- iOS update ID: `019f9fd4-87bc-7625-ab3a-afb873b2d513`.

No native build, dependency change, app-version change, runtime-policy change, staging, commit, or push was performed.

### Remaining Physical-Device Checks

No physical-device QR scan was performed in this environment. On two real devices, verify camera permission grant and denial, Speaker screen-to-employee camera decoding, successful regular and approved Extra attendance, immediate Present refresh, wrong-Session rejection before the callable, replaced QR handling, duplicate scanning without a second count, closed-attendance rejection, QR image sharing, Android hardware Back, and small-screen safe-area spacing.

## Educational Activities Governance and Reporting Review Build

This section records the current local governance and reporting review build. Deployment and EAS Update details in earlier sections are historical records for earlier work. This review build did not deploy Firebase, publish an OTA update, create a native build, stage files, or create a commit.

### Approved Decisions Implemented

- Line Manager and Owner can create, save, and publish activities.
- Operation can manage published activities but cannot create, save, or publish drafts.
- Profile access remains visible to approved management and support roles. Roles without management actions see the activity area without draft controls.
- Speakers are explicitly Internal or External. Internal speakers use selected employee identities. External speakers use entered display information and never receive an employee identity.
- Every activity requires an organizer.
- Published sessions use explicit manual Start Session and End Session actions.
- Attendance uses final statuses with evidence fields cleared when the final status does not support that evidence.
- Completion is blocked while required attendance, lifecycle, or reporting conditions remain unresolved.
- Approved Extra attendees can cancel before the applicable deadline.
- Home availability counts unique activities rather than individual sessions and retains full activities in the activity list.

### Identity And Migration Safety

Exact employee IDs are the primary identity contract. String values and leading zeros are preserved in activity data, audience snapshots, bookings, attendance, and reports. A bounded legacy adapter remains where existing notification and employee lookup contracts use canonical IDs.

The read-only preflight script is `scripts/educational-activities-identity-migration-preflight.js`. It detects exact/canonical collisions and unresolved references without writes, deletes, merges, imports, or production execution. Its apply mode is deliberately rejected.

### Audience Snapshot And Reports

Publication stores an audience snapshot below the activity document. The final report is frozen below the same activity in report and report-chunk subcollections. The report includes registration and attendance outcomes, internal speaker and organizer context, and preserves employee IDs as text in the generated XLSX workbook.

The workbook contains three sheets:

- Activity Summary
- Attendance Detail
- Audience Summary

Mandatory-activity reporting adds snapshot employees who did not register as `not_registered`. Report rows are deduplicated by exact employee identity and use deterministic outcome precedence.

### Notifications

Selected Educational Activity notifications use the existing notification collection and routing contract. Recipient discovery is paginated and bounded, includes the published audience, active bookings, internal speakers, and organizer, and deduplicates recipients. No listener, polling loop, Firestore index, or per-employee query was added.

Activity and report data preserve exact employee IDs. Notification recipient IDs use the existing canonical notification identity contract so the current `NotificationProvider` can resolve them.

### Demo Parity

Demo mode implements internal and external speakers, organizers, manual session lifecycle, booking and Extra cancellation counts, final attendance statuses, completion blockers, report generation, and mandatory-audience `not_registered` outcomes. Demo service branches return before Firebase callables.

### Files Changed By This Review Build

- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityManagementScreen.tsx`
- `app/HomeScreen.tsx`
- `app/ProfileGroupDetailScreen.tsx`
- `app/ProfileScreen.tsx`
- `app/demo/demoRepository.ts`
- `app/educationalActivities/EducationalPeoplePicker.tsx`
- `app/educationalActivities/educationalActivityDemoRepository.ts`
- `app/educationalActivities/educationalActivityDomain.ts`
- `app/educationalActivities/educationalActivityGovernance.ts`
- `app/educationalActivities/educationalActivityPublishedEdit.ts`
- `app/educationalActivities/educationalActivityReport.ts`
- `app/educationalActivities/educationalActivityReportWorkbook.ts`
- `app/educationalActivities/educationalActivityService.ts`
- `app/educationalActivities/educationalActivityTypes.ts`
- `app/educationalActivities/educationalAttendanceQr.ts`
- `functions/educationalActivities.js`
- `functions/educationalActivitiesGovernance.js`
- `scripts/educational-activities-auth-smoke.ts`
- `scripts/educational-activities-backend-smoke.js`
- `scripts/educational-activities-demo-management-smoke.ts`
- `scripts/educational-activities-domain-smoke.ts`
- `scripts/educational-activities-governance-smoke.ts`
- `scripts/educational-activities-identity-migration-preflight.js`
- `scripts/educational-activities-identity-migration-smoke.ts`
- `scripts/educational-activities-integration-smoke.ts`
- `scripts/educational-activities-notification-smoke.ts`
- `scripts/educational-activities-qr-attendance-smoke.ts`
- `scripts/educational-activities-qr-smoke.ts`
- `scripts/demo-feature-coverage-smoke.ts`
- `docs/educational-activities-implementation-report.md`
- `docs/educational-activities-review-checklist.md`

### Automated Verification

- TypeScript passed.
- Expo Doctor passed 18/18 checks.
- Node syntax checks passed for `functions/educationalActivities.js` and `functions/index.js`.
- Educational Activities suites passed 560 assertions across authorization, QR, backend, domain, integration, attendance, governance, migration, demo management, and notification coverage.
- Navigation back/gesture passed 53 checks.
- Route coverage passed 219 assertions across 54 routes.
- Demo suites passed 245 assertions.
- Home, Firestore read-amplification, notification, account deletion, equipment, events, dashboard, manager budget, scheduling, Load Stats, orientee context, and identity repair regression suites passed their functional assertions.
- Notification Reliability passed 18 functional assertions, then its repository-state guard rejected the intentionally dirty pre-existing worktree.
- OTA Update Manager passed 24 assertions, then its baseline hash guard detected the pre-existing `NotificationProvider` difference.
- Firestore Rules emulator execution was not available because the installed Firebase CLI requires Java 21 while this environment provides Java 17. No production rules or production data were accessed.

### Review Limitations

- Existing mandatory activities published before audience snapshots cannot reconstruct a historically exact publish-time audience and require manual review.
- Recipient and report loaders are intentionally bounded. Oversized activities beyond the documented bounds fail explicitly rather than silently truncating final output.
- Completion validation and report freezing should receive emulator-backed concurrency review before deployment because this environment could not run the Firestore emulator.
- Physical-device review remains required for QR scanning, sharing, small-screen layout, role-specific navigation, notification delivery, and back gestures.

### Current Release Impact

- Firebase deployment performed by this review build: No.
- EAS Update published by this review build: No.
- Native build performed by this review build: No.
- Firestore Rules changed by this review build: No.
- Firestore indexes changed by this review build: No.
- Dependency or native configuration changed by this review build: No.
- Production data accessed or written by this review build: No.

## Educational Activities Final Identity and Transaction Safety Review

This section is the current final local-review record and supersedes earlier review-build
statements where the implementation evolved afterward. Nothing described in this section
was deployed, published, staged, committed, pushed, or executed against production.

### DutySync Identity Contract

Educational Activities now separates the following concepts:

- Firebase authentication identity: `authUid`.
- Employee document identity: `employeeDocumentId`.
- Exact business identity: `employeeIdExact`, stored as a string with leading zeros.
- Legacy compatibility identity: `employeeIdLegacyNormalized`, which may remove leading
  zeros and is never authoritative for a new schema-version-2 record.
- Display identity: `employeeId`, preserved as a string for UI and reports.
- Notification identity: stable recipient fields plus `recipientIdentitySchemaVersion`.
- Legacy deterministic IDs: bounded lookup candidates used only to find old booking and
  Attendance Request documents.

New or modified Educational Activities identity records use schema version 2. Matching
priority is exact `authUid`, then exact `employeeDocumentId`, then exact
`employeeIdExact`. `00123` and `123` are distinct exact identities. A schema-version-2
record is never authorized by a stripped legacy match.

Legacy fallback is permitted only for a legacy record after a bounded employee lookup
returns exactly one active exact identity for the legacy value. The lookup reads at most
three matching employee documents and uses a five-minute server cache. Zero or multiple
active exact identities fail closed with an identity-conflict result. No name, raw ID,
email, UID, token, or other personal value is emitted by the migration collision report;
it uses short SHA-256 correlation values.

New Specific Employee audiences contain only applicable stable keys:
`employeeAuth:<uid>`, `employeeDoc:<documentId>`, and
`employeeExact:<exactEmployeeId>`. They do not add `employee:<strippedId>`. Existing
legacy activities remain visible only when their legacy identity resolves uniquely.

Internal Speakers and Organizers store stable identity references and use the same
priority and collision behavior. External Speakers remain display-only and receive no
application notification.

### Booking And QR Resolution

The shared backend resolver constructs a bounded candidate list in this order:

1. Auth-UID deterministic ID.
2. Employee-document deterministic ID.
3. Schema-version-2 exact-ID deterministic ID.
4. Exact legacy-compatible deterministic ID.
5. Stripped legacy deterministic ID.

Missing identity components do not create empty-identity reads. Candidates are read
sequentially and every existing candidate is ownership-verified. A legacy candidate is
accepted only after uniqueness is proven. QR check-in uses this same resolver, validates
Activity and Session identity, active booking type and status, Session `in_progress`,
open attendance, QR version, and token hash, then updates attendance and history in one
transaction. It does not create a replacement booking.

### Notification Identity

New Educational Activities notifications store:

- `recipientAuthUid`
- `recipientEmployeeDocumentId`
- `recipientEmployeeIdExact`
- `recipientEmployeeIdLegacyNormalized` for compatibility
- `recipientIdentitySchemaVersion: 2`

Recipients are deduplicated by auth UID, employee document ID, or exact employee ID,
never solely by the stripped legacy ID. Push resolution follows the same stable priority.
The client keeps exactly one canonical notification listener. It performs one bounded
employee-identity uniqueness query, limited to three documents, per changed authenticated
identity context. Legacy notification reads are enabled only when uniqueness is proven.
No polling or additional listener was added.

### Session-Ending State Machine

End Session uses `in_progress -> ending -> completed`.

The begin transaction validates authorization and lifecycle, closes attendance and QR,
stores a deterministic `endOperationId`, the selected target status, a processed count,
and a booking cursor. Bulk resolution uses pages of 200 bookings. Each page transaction
reads the authoritative Session cursor, updates eligible bookings, writes deterministic
attendance-history documents, and advances progress atomically. A stale concurrent page
restarts from stored progress. Deterministic history IDs prevent duplicate history.

Finalization recounts attendance, rejects unresolved records, and transactionally
revalidates Session state, operation ID, closed attendance, and Activity authorization
before writing `completed`. A failure leaves `ending`, QR closed, and a safe error code.
The UI exposes Resume End Session. Review Individually keeps the Session in
`in_progress`; users resolve rows and invoke End Session again.

### Activity-Completion State Machine

Complete Activity uses `active -> completing -> completed`.

The begin transaction re-reads the Activity, Sessions, bookings, and Attendance Requests;
checks lifecycle, open attendance, unresolved attendance including `excused_legacy`, and
pending requests; then stores a deterministic completion operation and freezes unrelated
mutations. The report writer uses deterministic report and chunk IDs. Report metadata is
written only after all bounded chunks are written.

Booking finalization proceeds in 200-document transactional pages with a persisted
cursor. The final transaction rechecks blockers, the completion operation, the complete
report manifest, chunk count, every referenced chunk, and then writes Activity
`completed`, frozen report metadata, and completed Activity status on Sessions. Partial
failure remains `completing` with Resume Completion available. Retry reuses the same
operation, chunks, and cursor.

### Attendance History And Legacy Excused

Manual attendance, QR attendance, and Session-end bulk attendance write the booking and
its attendance-history record in the same Firestore transaction. History IDs include the
operation, booking, previous status, and next status. History schema version 2 stores
stable employee references, method, operation type, safe actor key, reason, revision, and
timestamp. It stores no QR token, auth token, email, or raw authentication data.

Legacy `excused` normalizes to `excused_legacy`. It remains visibly Requires Review,
blocks completion, appears in the report as a legacy-review outcome, and is never
silently changed to No Show. New attendance writes accept only Attended, Attended Half
Session, No Show, or Not Recorded as applicable.

### Report And XLSX Contract

Live reports are marked In Progress. A completed Activity reads the frozen final report.
Mandatory audience members without an active booking appear as Not Registered. Report
data includes Activity details, delivery, internal/external Speaker context, Organizer,
scheduled and actual Session timing, booking and cancellation state, Extra approval,
attendance method and evidence, attendance percentage, audience outcomes, and separate
Attended Half Session and legacy-review totals.

The XLSX workbook contains exactly:

1. Activity Summary
2. Attendance Detail
3. Audience Summary
4. Session Details

Employee ID cells in Attendance Detail and Audience Summary are forced to text, so
`00123` remains `00123`. The workbook excludes auth UIDs, QR secrets, meeting links,
tokens, and unrelated personal fields.

### Firestore Protection And Indexes

Local Rules explicitly deny direct client reads and writes to:

- Activity audience snapshots.
- Activity reports and report chunks.
- Activity attendance history.
- Activity completion operations.
- Session ending operations.
- Session secrets.

Bookings and Attendance Requests remain readable only by their authenticated owner and
remain client-write denied. The local index file adds the stable manager query, exact
booking and Attendance Request identity queries, completion/session cursor queries, and
stable notification recipient queries. Rules and indexes were not deployed.

### Profile Routing

- Employee: Profile entry hidden.
- Orientee: Profile entry hidden.
- Line Manager: management flow.
- Operation: management flow.
- Owner: management flow.
- Supervisor and other eligible non-management roles: employee-facing Educational
  Activities hub.
- Speaker or Organizer assignment grants only the scoped assigned view and operations;
  it does not grant Draft, Publish, organization-wide management, or report access.

### Demo Parity

Demo remains local and uses the production screens and shared domain helpers. It includes
Internal and External Speakers, Organizer, Start Session, ending and completion states,
attendance history behavior, final reports, Audience Summary, and exact Employee ID text
handling. Synthetic employees `00123` and `123` are distinct. Demo identity now prefers
exact Employee ID before the legacy normalized field. Demo performs no Firebase call,
read, write, listener, notification delivery, or production data access.

### Read And Write Estimates

Estimates exclude the already-required authenticated actor lookup and count returned
documents, not index-entry billing:

- QR check-in, stable booking: Session, Activity, booking candidate, then four
  transaction reads; one booking write, one Session write, one history write, with one
  secret read in the transaction. Legacy fallback adds up to four candidate misses and a
  uniqueness query returning at most three employee documents.
- Actor booking lookup: one read when the stable candidate exists; at most five
  sequential candidate reads plus at most three returned employee documents for a legacy
  uniqueness decision.
- Start Session: one Session and Activity read plus their transaction re-read; two
  authoritative writes. Legacy scoped authorization may add the bounded uniqueness
  lookup.
- End Session with 100 attendees: approximately 205 attendee/session reads after begin
  and finalization checks; up to 100 booking writes, 100 deterministic history writes,
  and three Session progress/lifecycle writes.
- End Session with 500 attendees: approximately 1,007 attendee/session reads across
  three pages and final recount; up to 500 booking writes, 500 history writes, and five
  Session progress/lifecycle writes.
- Live report: one Activity read, up to 101 Session results, up to 10,001 booking
  results, and only the declared audience-snapshot chunks.
- Final report: one report manifest plus only its declared deterministic chunks.
- Completion retry: resumes from the stored booking cursor and existing deterministic
  report chunks; completed pages and history are not duplicated.
- Operational notification recipient resolution: paged booking reads of 300, bounded at
  10,000, with no per-recipient Directory query. Push resolution uses one stable document
  read or a bounded exact/auth query.

### Files Changed By Final Safety Work

The final safety work is localized to Educational Activities backend, app identity and
report helpers, notification identity routing, Session/Profile UI integration, Demo
fixtures/repository, Firestore Rules/indexes, focused tests, and these review documents.
The review ZIP manifest contains the exact file-by-file changed/new/unchanged
classification and hashes.

### Local Verification

- TypeScript: passed.
- Expo Doctor: 18/18 passed.
- Node syntax: `functions/educationalActivities.js`,
  `functions/educationalActivitiesGovernance.js`, and `functions/index.js` passed.
- New focused safety tests: 155 assertions passed.
- Existing Educational Activities tests: 572 assertions passed after updating obsolete
  expectations to the schema-version-2 and four-sheet contracts.
- Firestore/Auth emulator Rules test: 10 assertions passed under Android Studio JBR
  OpenJDK 21.0.10 with project ID `demo-dutysync-educational`.
- Firestore read amplification: 50/50 passed.
- Notification device registration: 41/41 passed.
- Events: 203 assertions passed.
- Navigation route coverage: 219 assertions across 54 routes passed.
- Dashboard context: 26/26 passed.
- Scheduling: 113 registered smoke tests passed.
- Additional Home, manager budget, account deletion, equipment, employee identity,
  Demo, and notification/swap regression tests passed.
- Navigation back/gesture passed 52 functional checks before its pre-existing
  task-boundary guard rejected the intentional notification coordinator change.
- Notification Reliability passed 18 functional checks before its tracked-worktree
  guard rejected unrelated and intentional dirty files.
- OTA Update Manager passed 24 functional checks before its baseline hash guard detected
  the intentional NotificationProvider change.

### Local-Only Confirmation (Earlier Safety Review)

This subsection records the earlier local-only safety review. It is superseded
by the 2026-07-27 production completion section above.

- Firebase Functions deploy: None.
- Firestore Rules deploy: None.
- Firestore index deploy: None.
- EAS Update: None.
- Native build: None.
- Git stage: None.
- Git commit: None.
- Git push: None.
- Production migration: None.
- Production read/write test: None.
