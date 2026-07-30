# DutySync Event and Orientee Fix

## Confirmed findings

1. The existing BrowserStack Wave 0 suite used the synthetic Demo account. It opened
   the Events tab but did not open a real Event or exercise New Event, Filters,
   Approve, Reject, or Cancel.
2. Event modal footers were placed after unconstrained `ScrollView` elements inside
   `maxHeight` sheets. On iOS, the scroll view can overlap the visible footer and
   capture touches.
3. Both the roster import backend and Home roster selector explicitly classified
   every Orientee schedule code as `OFF`.

## Implemented changes

- Event details, New Event, and Filters now use a bounded 92% sheet with a flexible
  scroll region and a non-shrinking action footer.
- Event decisions confirm inside the visible sheet, avoiding a second native alert
  over an iOS modal.
- Stable accessibility labels and test IDs were added for Event actions.
- A separate BrowserStack Wave 1 suite signs in to the real app and exercises real
  Event pages without submitting or confirming a production write.
- Orientee codes now resolve to Day/Night working shifts and the correct times.
- Import saves the Orientee source sheet, source/target shift, target area, trainer
  code, and related matching metadata into `employeeRosters`.
- The roster hash includes the new Orientee metadata so a re-import rewrites old
  documents that previously stored `OFF`.
- Home displays an unresolved Orientee code as a training duty, never a rest day.

## Verification completed

- Root TypeScript check passed.
- BrowserStack E2E project TypeScript check passed.
- Events iOS interaction smoke: 6/6.
- Events workflow smoke: 23/23.
- Events pagination smoke: 37 assertions.
- Events Firestore operation budget smoke: 143 assertions.
- Event notification contract smoke: 21/21.
- Home duty smoke: 27/27.
- Orientee context resolution: 45/45.
- Period 5 roster verification: 209 Orientee cells checked; none stored as `OFF`.

## Required rollout order

1. Deploy the updated Firebase Functions code.
2. Re-import the active CC, GC, Ambulatory, and Admin schedules. This rewrites the
   old Orientee `employeeRosters` entries with Day/Night and trainer metadata.
3. Release the updated app bundle/OTA through the project's normal release flow.
4. Run the real Events BrowserStack suite using a dedicated test account with
   Events access and at least one actionable Event.

## Real Events iOS test

From `e2e/ios-browserstack`:

```powershell
$env:BROWSERSTACK_USERNAME = "<username>"
$env:BROWSERSTACK_ACCESS_KEY = "<access key>"
$env:BROWSERSTACK_APP_URL = "<uploaded bs:// app URL>"
$env:DUTYSYNC_TEST_EMAIL = "<dedicated test account email>"
$env:DUTYSYNC_TEST_PASSWORD = "<dedicated test account password>"
npm run test:events-live
```

The suite opens and presses controls in the real Events workspace but backs out
before Submit or Confirm, so it does not modify production Event data.

## Credential safety

The original review archive contained credential files. They are excluded from the
fixed archive. Rotate any service-account private key that was included in a shared
archive or committed to source control.
