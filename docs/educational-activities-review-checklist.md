# Educational Activities Review Checklist

Use non-production test accounts and test data. Record the role, activity ID, device, platform, and result for each check.

## Profile And Roles

- [ ] Owner sees Educational Activities management from Profile.
- [ ] Line Manager sees Educational Activities management from Profile.
- [ ] Operation sees published-activity management without draft creation.
- [ ] Approved support roles can open the activity area without management actions.
- [ ] Employee access does not expose management controls.
- [ ] Demo mode follows the same role visibility.

## Draft And Publish

- [ ] Owner can create, save, edit, and publish a draft.
- [ ] Line Manager can create, save, edit, and publish a draft.
- [ ] Operation cannot create, save, or publish a draft.
- [ ] Required organizer validation is concise and correct.
- [ ] Published audience snapshot is created once with exact string employee IDs.
- [ ] Reopening a published activity does not silently replace its audience snapshot.

## Published Management

- [ ] Operation can manage an eligible published activity.
- [ ] Published editable fields follow the approved field contract.
- [ ] A prohibited published change is rejected without partial data changes.
- [ ] Cancellation shows the approved confirmation and notification behavior.

## Speaker And Organizer

- [ ] Internal speaker selection stores exact employee IDs.
- [ ] External speaker entry stores no internal employee ID.
- [ ] Switching speaker type requires confirmation when it would discard data.
- [ ] Multiple internal speakers display in selection order.
- [ ] Organizer is required and displayed correctly.

## Session Lifecycle

- [ ] A published session does not start automatically.
- [ ] Start Session changes the lifecycle once.
- [ ] A late start records the real start time.
- [ ] Only the active session exposes a valid attendance QR.
- [ ] End Session requires attendance resolution.
- [ ] End Session closes QR attendance immediately.
- [ ] Completed activity management is read-only except for an allowed correction.

## QR Attendance

- [ ] Camera permission grant opens the scanner.
- [ ] Camera permission denial shows a concise recovery message.
- [ ] Correct Session QR records attendance once.
- [ ] Wrong Activity or Session QR is rejected before attendance changes.
- [ ] Replaced or expired QR is rejected.
- [ ] Duplicate scan does not create a second attendance count.
- [ ] Closed Session QR is rejected.
- [ ] Shared QR image contains the approved activity and session details.

## Attendance Resolution

- [ ] Individual final attendance status can be set.
- [ ] Bulk attendance action updates only eligible unresolved rows.
- [ ] Final status clears incompatible evidence.
- [ ] Completion remains blocked while required rows are unresolved.
- [ ] A permitted correction inside 24 hours revalidates the report.
- [ ] A correction after 24 hours is rejected.
- [ ] Override warnings and reasons appear only where required.

## Booking And Extra Attendance

- [ ] Regular booking respects capacity and deadline.
- [ ] Full activity remains visible with the correct full state.
- [ ] Approved Extra booking increments only the Extra count.
- [ ] Approved Extra attendee can cancel before the applicable deadline.
- [ ] Extra cancellation decrements only the Extra count.
- [ ] Withdrawal request follows the approved state transition.
- [ ] Home count shows unique available activities, not session count.

## Notifications

- [ ] Publish notification reaches the intended audience once.
- [ ] Internal speakers and organizer receive applicable notifications.
- [ ] External speakers do not receive employee notifications.
- [ ] Cancellation notification follows the approved recipient scope.
- [ ] Notification opens the correct activity route.
- [ ] Exact activity IDs remain intact while notification recipient IDs follow the existing notification identity contract.

## Reports And XLSX

- [ ] Live report updates before completion.
- [ ] Completion freezes the final report.
- [ ] Mandatory audience members without bookings appear as `not_registered`.
- [ ] Duplicate identities do not create duplicate report rows.
- [ ] Final outcome precedence is correct.
- [ ] XLSX opens with Activity Summary, Attendance Detail, and Audience Summary sheets.
- [ ] Employee IDs remain text and preserve leading zeros.
- [ ] No email, token, secret, or unrelated personal data is exported.

## Demo Mode

- [ ] Demo uses no Firebase callable, listener, read, or write.
- [ ] Internal and external speaker flows work.
- [ ] Organizer, booking, Extra cancellation, lifecycle, attendance, completion, and reports match production behavior.
- [ ] Demo report includes mandatory `not_registered` outcomes.

## Layout And Navigation

- [ ] Small Android screen has no clipped text or overlapping controls.
- [ ] Small iPhone screen respects safe areas.
- [ ] Dynamic text does not overflow buttons or rows.
- [ ] Android hardware Back returns to the expected parent.
- [ ] iOS edge swipe returns to the expected parent.
- [ ] Modal Back closes only the active modal.
- [ ] No screen exposes technical implementation text.

## Final Safety

- [ ] Firestore Rules emulator tests pass under Java 21.
- [ ] No new Firestore listener or polling loop is present.
- [ ] No forbidden legacy collection write is present.
- [ ] No native, dependency, runtime, app-version, or build-number change is present.
- [ ] Review build contains no secrets, credentials, production workbook data, or personal test fixtures.
- [ ] No deployment, OTA publication, native build, staging, or commit occurs before approval.

## Final Identity And Transaction Safety

- [ ] Employee `00123` signs in and sees only their own Available, booking, attendance,
  notification, and report identity.
- [ ] Employee `123` signs in and remains distinct from employee `00123`.
- [ ] Specific Employee targeting selects `00123` without targeting `123`.
- [ ] Internal Speaker assignment to `00123` does not authorize `123`.
- [ ] Organizer assignment to `00123` does not authorize `123`.
- [ ] A legacy stripped-ID booking resolves for its unique owner without creating a new
  booking.
- [ ] A legacy-ID collision fails closed with a concise identity-conflict message.
- [ ] Two simultaneous End Session actions create or resume one ending operation.
- [ ] A partially processed End Session remains ending, keeps QR closed, and resumes from
  its saved cursor.
- [ ] Review Individually leaves the Session in progress until attendance is resolved and
  End Session is pressed again.
- [ ] Two simultaneous Complete Activity actions create or resume one completion
  operation.
- [ ] A partially processed completion remains completing and resumes from its saved
  cursor.
- [ ] The final report is unavailable until every deterministic chunk and the complete
  manifest exist.
- [ ] Repeated final report export returns the same frozen report content.
- [ ] Notification intended for `00123` never appears for or pushes to `123`.
- [ ] XLSX Attendance Detail preserves `00123` as a text value.
- [ ] XLSX contains Activity Summary, Attendance Detail, Audience Summary, and Session
  Details.
- [ ] Audience Summary shows mandatory Not Registered members correctly.
- [ ] Supervisor Profile access opens the employee-facing Educational Activities hub.
- [ ] Employee and Orientee Profile entries remain hidden.
- [ ] Firestore directly denies audience snapshots, reports, report chunks, attendance
  history, completion/ending operations, and Session secrets.
- [ ] Demo `00123` and `123` remain distinct and all Demo actions stay local.
