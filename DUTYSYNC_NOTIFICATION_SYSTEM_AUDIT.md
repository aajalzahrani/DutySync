# DutySync Notification System Audit

## Audit Scope And Safety

This audit was performed from source code and local fixtures only. No production
Firestore data was read or written, no push notification was sent, and no
Firebase, Expo, or EAS deployment was performed.

The following concerns are separate:

- **Push notification:** Expo payload delivery to registered devices.
- **In-app notification:** a Firestore document in `notifications`.
- **Alerts screen:** the paged in-app inbox rendered by `AlertsScreen`.
- **Badge:** the unread count derived from the notification provider.
- **Notification tap:** recipient validation, entity validation, and navigation.
- **Device registration:** Expo token acquisition and the registration callable.
- **`Alert.alert`:** local confirmation/error dialogs; these are not notifications.

## Pre-Change Findings

### Confirmed Root Causes

1. `app/notifications/notificationRouting.ts` and
   `app/AlertsScreen.tsx` implement different routing rules. Push taps and
   in-app taps can therefore open different screens for the same document.
2. `minimalPendingResponse()` drops `entityType`, `entityId`, `targetType`,
   `targetRoute`, and `relatedId`. Fields present in the Functions push payload
   may be lost before route resolution.
3. Notification producers use several incompatible field sets. Direct client
   producers vary between `read`/`isRead`, `message`/`body`, recipient identity
   fields, entity identifiers, route metadata, and idempotency.
4. Push taps validate a recipient and optional entity but do not mark the real
   Firestore notification document as read.
5. The backend `markNotificationRead` ownership check does not recognize all
   schema-v2 recipient fields and refreshes notification summaries with
   additional bounded queries after the notification update.
6. The foreground same-entity comparison does not cover every supported entity
   identifier and can suppress or display the wrong banner.

## Producers And Routes

| Type | Producer | Recipient | In-App | Push | Entity ID | Target route | Tap behavior before correction | Permission |
| --- | --- | --- | ---: | ---: | --- | --- | --- | --- |
| `access_request` | `functions/index.js` access workflow | Owner/Operation | Yes | Yes | `requestId` | `AccessRequests` | Push resolver opens access requests; Alerts has separate rules | Owner/Operation |
| `request`, `approval`, `rejection`, `day_off_request`, `leave_request`, `annual_leave` | `app/RequestsScreen.tsx`, `app/OperationsPortalScreen.tsx`, backend request workflows | Request employee or approver | Yes | When eligible | `requestId`/`relatedId` | `MainTabs > RequestsTab` | Route contract varies by producer | Employee or authorized approver |
| `booking` | `app/BookingsScreen.tsx`, `app/OperationsPortalScreen.tsx` | Booking employee/manager | Yes | When eligible | `bookingId` | `Bookings` | Direct route, producer fields vary | Recipient/authorized manager |
| `swap` | `app/SwapInboxScreen.tsx`, `app/SwapRequestScreen.tsx`, `functions/swapDecision.js` | Swap participant/approver | Yes | Yes for backend decisions | `swapId` | `SwapInbox` or `SwapApprovals` | Client and backend payloads differ | Participant/authorized approver |
| `event` | `functions/index.js` event notification producer | Event audience | Yes | Yes | `eventId` | `Events` | Deterministic document, incomplete shared route metadata | Eligible event recipient |
| `educational_activity` | `functions/educationalActivities.js` | Targeted employee | Yes | Yes | `activityId` | `EducationalActivityDetails` | Alerts supports more aliases than push resolver | Eligible recipient |
| `educational_session_reminder` | `functions/educationalActivities.js` | Booked employee | Yes | Yes | `activityId`, `sessionId` | `EducationalActivityDetails` | Session metadata may be lost by minimal response | Booked recipient |
| `attendance` and educational attendance aliases | `functions/educationalActivities.js` | Employee/organizer | Yes | Yes when enabled | `activityId`, `sessionId`, `bookingId` | `EducationalActivityDetails` | Alerts recognizes aliases that push resolver does not | Recipient/authorized organizer |
| `trainer_updated` | `functions/index.js` orientee workflow | Orientee | Yes | Yes | Assignment/match ID | `Alerts` | Informational fallback | Recipient |
| `orientee_matching` | `functions/index.js` orientee workflow | Orientee/manager | Yes | Yes | Match ID | `Alerts` | Informational fallback | Recipient/authorized manager |
| `orientee_matching_review` | `functions/index.js` orientee workflow | Owner/Operation | Yes | Yes | Match ID | `Alerts` | Informational fallback | Owner/Operation |
| `management` | management producers | Management recipient | Yes | When eligible | Related employee/entity ID | `EmployeeManagement` | Alerts can open management; push resolver cannot | Owner/Operation only |
| `broadcast` | `functions/index.js` broadcast callable | Selected audience | Yes | Yes | Optional | `Alerts` | Informational fallback | Recipient |
| schedule sync aliases | roster/schedule import workflows | Operational logs | Stored historically | No | Import/schedule ID | None | Hidden by visibility policy | Never user-visible |

## Producer Inventory

- `app/RequestsScreen.tsx`: direct client `addDoc`; request recipient selected
  from the request workflow. No deterministic event key.
- `app/BookingsScreen.tsx`: client batch write; booking recipient selected from
  the booking workflow. No deterministic event key.
- `app/OperationsPortalScreen.tsx`: direct client and batch writes for request
  and booking workflows. No common builder.
- `app/SwapInboxScreen.tsx` and `app/SwapRequestScreen.tsx`: direct client
  writes with local helper functions.
- `functions/swapDecision.js`: backend deterministic notification references and
  `buildNotificationDocument`.
- `functions/index.js`: access, event, broadcast, orientee, device, delivery,
  receipt, unread-summary, and mark-read workflows.
- `functions/educationalActivities.js`: backend educational activity/session/
  attendance notifications with schema-v2 recipient identity but an independent
  document builder.
- `functions/notificationReliability.js`: deterministic IDs, canonical backend
  builder, device registration, and registration coalescing.

## Firestore Collections

| Collection | Reads | Writes | Purpose |
| --- | --- | --- | --- |
| `notifications` | One canonical listener, explicit bounded legacy refresh, tap validation/mark read | Client legacy producers and backend producers; read-state update | In-app inbox and push source |
| `notificationDevices` | Backend bounded registration/delivery queries | Registration, detach, invalid-token disable | Expo device token registry |
| `notificationSummaries` | Backend summary refresh paths | Summary refresh and account cleanup | Legacy/backend unread summary |
| `pushDeliveryReceipts` | Backend receipt processor | Ticket/receipt lifecycle | Expo receipt tracking |

## Current Read/Write Budget

| Operation | Reads | Writes | Listeners/Calls |
| --- | ---: | ---: | ---: |
| App open after authenticated session | Canonical first page plus bounded identity/legacy reads when needed | Device registration only when coordinator permits | 1 notification listener |
| Open Alerts | Uses provider state; explicit refresh excludes canonical query | 0 | Reuses existing listener |
| Receive in-app notification | Listener document delivery | 0 | Existing listener only |
| Push tap, schema v2 | 0 or 1 entity validation read | 0 | No listener |
| Push tap, legacy identity | Bounded employee lookup plus optional 1 entity read | 0 | No listener |
| Mark read | Notification ownership reads plus summary count queries | Notification update plus summary writes | 1 callable |
| App foreground | 0 notification reads | Registration only when coordinator permits | No new notification listener |
| Token unchanged | 0 Firestore client reads | Backend fast path/cooldown dependent | At most 1 keyed callable |
| Token changed | Backend device lookup | Device registration update | 1 keyed callable |

## Required Correction Boundary

- Use one allowlisted route resolver for push taps, in-app taps, foreground
  suppression, and route tests.
- Preserve all recipient, entity, target, status, and notification identifiers
  through the pending-response lifecycle.
- Introduce a tested canonical contract/builder and migrate notification
  integration fields without changing Requests, Bookings, Swaps, Events, or
  Educational Activities business behavior.
- Mark the actual notification document read exactly once after recipient
  verification.
- Keep one notification listener and existing device-registration
  single-flight/cooldown behavior.
- Never trust an arbitrary Firestore `targetRoute`; type, role, and entity are
  authoritative.
- Keep schedule synchronization notifications hidden and non-push.

## Real-Device Acceptance Plan

After local validation and explicit approval, use dedicated test identities on
one physical iPhone and one physical Android device. Validate foreground,
background, terminated launch, in-app tap, and push tap for request, booking,
swap, event, education, and trainer notifications. Verify badge/read state and
safe missing-entity fallback. No real-device notification should be sent until
the test identities, payloads, and production/non-production environment are
explicitly approved.

## Post-Correction Architecture

### Canonical Contract

- `app/notifications/notificationRouting.ts` is the only client route resolver.
  It owns canonical types, legacy aliases, route allowlisting, role checks,
  entity parameters, response minimization, and foreground entity matching.
- `app/notifications/notificationDocument.ts` is the client document builder.
  Direct Requests, Bookings, Swaps, and Operations Portal producers use it.
- `functions/notificationContract.js` is the backend producer contract.
  `notificationReliability`, Educational Activities, Events, orientee matching,
  and schedule-sync writers use it directly or through the deterministic
  backend builder.
- Schema v2 is emitted only when a trusted auth UID, employee document ID, or
  exact employee ID is available. A normalized legacy ID is not mislabeled as
  an exact identity. Numeric-looking and alphanumeric IDs remain strings.
- New legacy aliases are normalized to canonical types. Unknown types use the
  safe informational `broadcast` contract and cannot inject arbitrary routes.

### One Tap Path

- Push, background, and cold-start responses are normalized by
  `minimalPendingResponse()` without dropping recipient, entity, target,
  related, status, or specialized ID fields.
- Push taps and in-app taps both call `resolveNotificationRoute()`.
- `targetRoute` from Firestore is metadata only. The resolver derives the route
  from canonical type, role, status, and entity IDs.
- `notificationTargetValidation.ts` performs at most one direct entity read
  when a legacy route requires it. Educational Activities keep their existing
  authenticated callable boundary and do not add a direct client read.
- Missing/deleted/unauthorized targets return to Alerts with a safe message.
- The real notification document is marked read after recipient validation.
  Concurrent taps share one account-and-notification keyed operation.

### Recipient And Account Safety

- Schema-v2 taps match auth UID, employee document ID, or exact employee ID
  without an employee query.
- Legacy taps perform the existing bounded `employeeIdNormalized` query with
  `limit(3)` only when needed.
- Pending responses have a 24-hour TTL anchored to the original Expo
  notification timestamp, so reopening the app cannot reset an expired
  response. Handled response IDs have a seven-day bounded TTL and are limited
  to the latest 100 records.
- Listener and cold-start delivery of the same response are deduplicated.
- A different response arriving during active handling is retained as the one
  pending follow-up.
- Logout or account switch prevents an old UID from persisting mark-read
  success. A notification for another account is neither marked read nor
  globally marked handled; it remains pending for the intended account until
  its bounded TTL expires.

### Mark Read And Badge

- In-app mark-read remains optimistic and rolls back on callable failure.
- Push mark-read uses the same single-flight service and the real
  `notificationId`.
- Backend `markNotificationRead` now performs one notification transaction
  read and at most one notification update. It no longer recounts summaries or
  writes multiple summary documents for one tap.
- The app badge continues to derive from the provider's live unread list and is
  reset by the session logout lifecycle.

### Foreground Policy

- Banner and sound are suppressed only when both the resolved leaf route and
  entity ID match the current screen.
- Nested Requests navigation and all request, booking, swap, event, activity,
  session, notification, target, and entity ID keys are recognized.
- Alerts and unread state continue to update through the existing listener.

### Device Registration

The existing keyed single-flight, six-hour success cooldown, retry backoff,
forced ID-token recovery, token coalescing, logout invalidation, native-token
signal handling, and provider subscriptions were not changed.

### Backend Delivery

- Expo payloads now preserve `entityType`, `entityId`, `relatedId`, `eventType`,
  `status`, all specialized IDs, recipient identity, and `notificationId`.
- Explicit `shouldPush: false` or `delivery.push: false` suppresses non-event
  push delivery. Event delivery retains its stricter existing requirement that
  both fields be true.
- Schedule-sync documents remain hidden and push-suppressed.
- Existing ticket, receipt, bounded retry, invalid-token disable, multiple
  device, eligibility, and masked-token logging behavior remains in place.

## Final Read/Write Budget

| Operation | Reads | Writes | Listeners/Calls |
| --- | ---: | ---: | ---: |
| App open after authenticated session | Canonical first page; bounded identity/legacy reads only when required | Registration only when existing coordinator permits | 1 notification listener |
| Open Alerts | 0 duplicate canonical reads | 0 | Reuses the same listener |
| Receive in-app notification | Listener document delivery | 0 | Existing listener only |
| In-app tap, informational/callable-backed education | 0 entity reads | 0 or 1 mark-read write | 1 mark-read callable |
| In-app tap, entity-backed route | At most 1 direct entity read | 0 or 1 mark-read write | 1 mark-read callable |
| Push tap, schema v2 | 0 identity reads; 0 or 1 entity read | 0 or 1 mark-read write | 1 mark-read callable |
| Push tap, legacy identity | 1 bounded identity query; 0 or 1 entity read | 0 or 1 mark-read write | 1 mark-read callable |
| Mark read backend | 1 employee lookup and 1 notification transaction read | At most 1 notification update | 1 callable |
| App foreground | 0 notification reads | 0 notification writes | No new listener |
| Token unchanged | 0 Firestore reads/writes inside cooldown | 0 | 0 callable |
| Token changed | Existing backend device lookup | At most 1 device update | 1 keyed callable |

## Alert.alert Review

Notification permission explanation, Open Settings, and notification-related
retry/error dialogs remain concise user-facing confirmations. Request, Booking,
Swap, and Operations Portal success/error dialogs are part of those workflows,
not notification transport, and were not redesigned.

## Files Changed By This Correction

- `DUTYSYNC_NOTIFICATION_SYSTEM_AUDIT.md`
- `app/AlertsScreen.tsx`
- `app/BookingsScreen.tsx`
- `app/OperationsPortalScreen.tsx`
- `app/RequestsScreen.tsx`
- `app/SwapInboxScreen.tsx`
- `app/SwapRequestScreen.tsx`
- `app/notifications/NotificationProvider.tsx`
- `app/notifications/NotificationResponseCoordinator.tsx`
- `app/notifications/foregroundNotificationPolicy.ts`
- `app/notifications/notificationDocument.ts`
- `app/notifications/notificationLifecycle.ts`
- `app/notifications/notificationReadCoordinator.ts`
- `app/notifications/notificationReadService.ts`
- `app/notifications/notificationRouting.ts`
- `app/notifications/notificationTargetValidation.ts`
- `functions/educationalActivities.js`
- `functions/index.js`
- `functions/notificationContract.js`
- `functions/notificationReliability.js`
- `scripts/educational-activities-integration-smoke.ts`
- `scripts/notification-contract-smoke.ts`
- `scripts/notification-lifecycle-smoke.ts`
- `scripts/notification-read-write-budget-smoke.ts`
- `scripts/notification-reliability-smoke.js`
- `scripts/notification-routing-smoke.ts`

## Release Boundary

This correction is **client plus Firebase Functions**. It does not change native
configuration or dependencies and therefore does not require a native build.
After review and explicit approval, deploy only the affected notification and
educational notification Functions, then publish an Expo production update.
Neither action was performed during this task.

Suggested reviewed deployment commands (do not run until approved):

```powershell
firebase deploy --only "functions:markNotificationRead,functions:sendPushOnNotificationCreated,functions:sendBroadcastNotification,functions:notifyOrienteeTrainerAssignmentChanged,functions:syncEventNotificationsOnWrite,functions:dailyEventFollowUpReminders,functions:dailyOrienteeEducationMatchingReminder,functions:updatePublishedEducationalActivity,functions:submitEducationalAttendanceRequest,functions:decideEducationalAttendanceRequest,functions:sendEducationalMandatoryAnnouncement,functions:updateEducationalActivityStatus,functions:cancelEducationalSession,functions:educationalSessionReminderTask"

eas update --channel production --environment production --platform all --message "Unify notifications and alert routing"
```

## Validation Results

| Validation | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `node scripts/notification-reliability-smoke.js` | Passed, 32/32 |
| `npx tsx scripts/notification-device-registration-smoke.ts` | Passed, 41/41 |
| `npx tsx scripts/notification-contract-smoke.ts` | Passed, 9/9 |
| `npx tsx scripts/notification-routing-smoke.ts` | Passed, 10/10 |
| `npx tsx scripts/notification-lifecycle-smoke.ts` | Passed, 8/8 |
| `npx tsx scripts/notification-read-write-budget-smoke.ts` | Passed, 8/8 |
| `npx tsx scripts/educational-activities-notification-smoke.ts` | Passed, 25 assertions |
| `npx tsx scripts/educational-activities-integration-smoke.ts` | Passed, 148 assertions |
| Functions syntax checks | Passed for `index.js`, `notificationReliability.js`, `notificationContract.js`, and `educationalActivities.js` |
| `git diff --check` | Passed; existing line-ending warnings only |

Total reported checks/assertions: 281, plus TypeScript, four Functions syntax
checks, and diff validation.

## Protected File Hashes

The before and after SHA-256 values are identical:

| File | Before | After |
| --- | --- | --- |
| `firestore.rules` | `17B4D2AAAFD05C48D6834883ADABEB0BCEB67CEEF8AA25A5F92929CF8B89D2F7` | `17B4D2AAAFD05C48D6834883ADABEB0BCEB67CEEF8AA25A5F92929CF8B89D2F7` |
| `firestore.indexes.json` | `2D31F148DFFE74D4D376F0072886B41D33E1F81AA10E3096DA231F24A4B2DF92` | `2D31F148DFFE74D4D376F0072886B41D33E1F81AA10E3096DA231F24A4B2DF92` |
| `firebase.json` | `0BBD538CB4EFEF45C317BC7BA8E110540BE5DCD49E5F22E3711B2E7C5D6BE4C1` | `0BBD538CB4EFEF45C317BC7BA8E110540BE5DCD49E5F22E3711B2E7C5D6BE4C1` |

## Production Access Confirmation

- Production Firestore reads: **0**
- Production Firestore writes/deletes/migrations: **0**
- Real push notifications sent: **0**
- Test employee/device accounts inspected: **0**
- Firebase deploy performed: **No**
- Expo update published: **No**
- EAS/native build performed: **No**
- Git stage/commit performed: **No**
