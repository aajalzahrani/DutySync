# Demo Line Manager Parity

## Production Rollback

The rejected production update group `ff00368c-e8e8-4f3a-90e7-9f1020f63ed4`
was replaced on the `production` branch by republishing accepted group
`6639d5c0-4954-4cb7-b93d-1ef89db5f871`.

- Rollback group: `fc42ff41-abd4-4058-b02f-f806fba5ab53`
- Runtime: `1.28.84`
- Platforms: Android and iOS
- Message: `Rollback rejected Demo redesign`

## Rejected Architecture

The rejected implementation selected separate components from
`app/demo/DemoScreens.tsx`, described routes through
`app/demo/demoRouteRegistry.ts`, exposed a Demo Control Center, and allowed
persona switching. It therefore presented a different application instead
of the real Line Manager experience.

The replacement screen bundle, route registry, persona switch action, and
`DemoControlCenter` route were removed. Privacy-safe fixtures and local state
logic were retained behind production screens.

## Shared Runtime

`Explore Demo` installs `DEMO_USER` as a verified local session and replaces
the current route with:

`MainTabs -> HomeTab`

`App.tsx` contains one `MainTabs` component and one root stack. Demo and
production Line Manager sessions use the same screen component references,
labels, icons, role gates, headers, transitions, and gesture policy.

The actual Line Manager tabs are:

| Order | Route | Label | Component | Icons |
| --- | --- | --- | --- | --- |
| 1 | `HomeTab` | Home | `HomeScreen` | `home-outline` / `home` |
| 2 | `RequestsTab` | Requests | `RequestsScreen` | `document-text-outline` / `document-text` |
| 3 | `BookingsTab` | Bookings | `BookingsScreen` | `ticket-outline` / `ticket` |
| 4 | `EventsTab` | Events | `EventsScreen` | `calendar-number-outline` / `calendar-number` |
| 5 | `DashboardTab` | Dashboard | `OperationsDashboardScreen` | `grid-outline` / `grid` |
| 6 | `Profile` | Profile | `ProfileScreen` | `person-outline` / `person` |

## Local Data Architecture

The fixed identity is:

- Name: Demo Line Manager
- Employee ID: `DEMO-LM-0001`
- Role: `line_manager`
- Department: Demo Department
- Email: `demo.manager@example.invalid`
- Phone: `0000000001`

`app/demo/demoRepository.ts` owns the relational fixtures and pure mutations.
`app/demo/demoStore.ts` provides the in-memory shared state.
`app/demo/DemoModeContext.tsx` persists only to
`dutysync:demo:state:v2`. Production caches are not read by this context.
`app/demo/demoSessionBoundary.ts` prevents the Demo identity from being
written to or clearing the production `currentUser` key. App boot removes a
legacy Demo identity left in that key by the rejected update.

No persona or role switch is exposed. Other fictional identities are fixture
records only.

## Screen Coverage

| Production screen area | Demo source |
| --- | --- |
| Home, duty, request summary | `demoData.ts` and shared Demo state |
| Schedule and Calendar | existing `useRoster` / `useRosterCalendar` Demo branches |
| Requests and request creation | shared local requests and `dispatchDemoAction` |
| Shift Swap | local employees, suggestions, inbox, creation, and decisions |
| Bookings | same screen with local booking rows and local actions |
| Events | same operational Events screen with fictional local rows and local decisions |
| Educational Activities | production service API selects `educationalActivityDemoRepository` |
| Notifications | `NotificationProvider` selects Demo state before cache, listener, callable, or device registration |
| Staff Directory | `resolveStaffDirectoryRows` selects Demo search before production search |
| Orientee Directory | same screen with fictional local records and simulated contact actions |
| Personnel Files | same screen using generated Demo personnel records |
| Staff Schedule Lookup | same screen using Demo employees and Demo roster |
| RCA resources | same screen with local Demo contacts and no production cache |
| Respiratory Equipment | same screen using local devices, lookup tables, readiness, logs, and updates |
| Helpful Tools | same calculators; Demo currency conversion uses a local rate and performs no network request |
| Dashboard | existing production dashboard component and its local Demo bundle |
| Profile and Management Tools | production Profile components with existing role gates |

Every visible tab has meaningful fixture data. Home request totals derive from
the same request rows used by Requests. Notification badges derive from the
same notification state. Educational seats, bookings, attendance, and QR
actions update the same local state.

## Educational Activities And QR

The production Educational Activity screens remain registered directly.
Every service operation now accepts the active user and checks the Demo
identity before invoking a callable.

Demo supports local list loading, details, booking, cancellation, speaker
activities, draft save, publish, published edits, attendance open/close,
manual attendance, QR display, QR regeneration, and check-in.

Demo QR payloads use the production parser shape but contain only a local
token. A wrong Session is rejected, a replaced QR is rejected, attendance
must be open, and duplicate attendance remains idempotent. Sharing and meeting
links are simulated.

## Directory And External Isolation

Demo Staff Directory does not call `searchStaffDirectory` and does not use
AsyncStorage. Schedule lookup, employee selection, personnel lookup, orientee
lookup, and resource tables also select local records before production data
access.

All fixture IDs begin with `DEMO-`. Fixture emails use `example.invalid`.
Fixture phones are unmistakable zero-prefixed values. Demo contact, email,
meeting, and QR sharing actions are simulated without `Linking`.

Push registration, Firestore listeners, Firestore reads/writes, Functions,
Storage, OneDrive, Power Automate, and production notification caches are not
used by the Demo data path.

Demo sign-out returns before Firebase Auth sign-out, device notification
cleanup, or production manager-scope cache cleanup. The notification provider
preserves Educational `activityId` and `sessionId` values so the real Alerts
screen opens the real Educational Activity details route.

## Navigation And Gestures

There are 54 registered route names: 48 root-stack registrations and 6 tab
roots. Demo adds zero routes and inherits the same contracts.

Legitimate roots are `Login`, `MainTabs`, and the six tabs. Required policy
and forced-password flows remain documented non-dismissible exceptions.
Physical iOS edge swipes and Android system Back still require device checks;
source tests verify navigator configuration, route coverage, form guards,
modal dismissal, and absence of a global BackHandler or custom full-screen
pan.

## Automated Verification

Focused corrected checks:

- `demo-feature-coverage-smoke.ts`: 68 assertions
- `demo-data-privacy-smoke.ts`: 89 assertions
- `demo-directory-isolation-smoke.ts`: 23 assertions
- `demo-line-manager-parity-smoke.ts`: 38 assertions
- `navigation-route-coverage-smoke.ts`: 219 assertions across 54 routes
- `navigation-back-gesture-smoke.ts`: 53 checks

Additional passing release checks:

- TypeScript: passed
- Expo Doctor: 18/18
- Home next duty: 23/23
- Educational auth: 29
- Educational QR: 14
- Educational backend: 137
- Educational domain: 67
- Educational integration: 146
- Educational QR attendance: 53
- Educational Firestore/Auth emulator rules: 10
- Events workflow: 23
- Events pagination: 37
- Events Firestore operation budget: 143
- Event notification contract: 21
- Notification and Swap reliability: 30/30
- Notification device registration: 41/41
- Firestore read amplification: 50/50
- Dashboard context: 26/26
- Dashboard coverage selectors: 41/41 with 134 deep comparisons and zero mismatches
- Dashboard Education calendar: 15/15
- Dashboard Phase 0 characterization: 41
- Dashboard supervisors: 17/17
- Load Stats binding: 18/18 with four deep comparisons and zero mismatches
- Load Stats freshness: 16/16
- Load Stats orientee/reminder: 14
- Load Stats service: 27/27
- Orientee context: 45
- Schedule code contract: 58
- Employee identity: accepted across 67 enumerated cases
- Equipment identifier/OCR: 45
- Manager scope budget: 68
- Account deletion rollback: 23/23
- Scheduling boundary: 71 reachable modules and 38 production exports
- Scheduling registry: 113/113 smoke tests
- Scheduling production, export, readiness, final-integrity, and real-workbook Directory acceptance: accepted
- `git diff --check`: passed; line-ending conversion warnings only

The notification reliability worktree guard and OTA manager baseline-hash
guard are expected to remain red in this uncommitted multi-task worktree.
Their functional assertions pass; the guards correctly detect intentional
tracked changes and were not weakened.

## Final EAS Update

- Branch: `production`
- Runtime: `1.28.84`
- Platforms: Android and iOS
- Message: `Use isolated Demo RCA directory`
- Group ID: `981c6313-0f11-40de-8c95-80df3e405e48`
- Android update ID: `019fa1ea-74cc-701a-bbfb-60efb675f07d`
- iOS update ID: `019fa1ea-74cc-7e10-8a4f-e5e739a5fbab`

The group is newer than the full parity update
`b1d9f00e-2d8d-4c94-8caa-6bb70c9669ce` and rollback group
`fc42ff41-abd4-4058-b02f-f806fba5ab53`. Rejected group
`ff00368c-e8e8-4f3a-90e7-9f1020f63ed4` is not the latest production update.

## Deployment Boundaries

- Firebase Functions deployed: none
- Firestore Rules modified by this task: no
- Firestore Rules deployed: no
- Firestore indexes modified by this task: no
- Firestore indexes deployed: no
- Native build: none
- Git stage, commit, and push: none
