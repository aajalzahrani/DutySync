# DutySync Operational Portal Production Settings Baseline

Audit date: 2026-08-03 (Asia/Riyadh)
Repository: `C:\projects\DutySync`
Branch: `master`
Audited HEAD: `ab9ca6dff3d4cbacdbaa3599ef66bb30dbc77b77`
Safety tag: `pre-operational-portal-20260803-131125`

This is the required pre-edit audit. No portal implementation, Firebase deployment,
EAS Update, Hosting deployment, native build, or production data mutation was
performed while preparing it.

## 1. Production Settings Baseline

| Setting | Audited value |
| --- | --- |
| Firebase project | `staff-request-app` |
| Firebase alias | `default -> staff-request-app` |
| Firebase Auth domain | `staff-request-app.firebaseapp.com` |
| Firebase Functions default region | `us-central1` |
| Expo owner/project | `aajalzahrani7/staff-requests` |
| Expo project ID | `7fec363c-a8f6-43da-981b-4e9499e5cb4e` |
| App version | `1.28.84` |
| Runtime policy/value | `appVersion` / `1.28.84` |
| iOS bundle/build | `com.aajalzahrani.dutysyncios` / `134` |
| Android package/versionCode | `com.aajalzahrani.staffreqsnew` / `134` |
| Updates URL | `https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e` |
| Production EAS channel/branch | `production` / `production` |
| Latest production update group | `1c8a3515-56b8-4a07-99d9-2377a407ca2f` |
| Expo SDK | `54.0.0` |
| Firebase Rules file | `firestore.rules` |
| Firestore indexes file | `firestore.indexes.json` |
| Firebase Hosting site | `staff-request-app` (`https://staff-request-app.web.app`) |
| Hosting public directory | `public` |
| Existing web export directory | ignored `dist` |

### Protected File Hashes

| File | SHA-256 |
| --- | --- |
| `app.json` | `BA5B4DE9280DA43F41E479035C355AF8C7BA97B3F3CD30EBB9F8AB4A3B3D6E87` |
| `eas.json` | `7285F81433A48999CC3E9C648264E3E151E8D261B044DBE61BDFA341FA6F18CF` |
| `package.json` | `F3E88B8899C956E4899EAC919905316DFBC3BC98146F91E31D482FE62F87A96C` |
| `package-lock.json` | `D73211AA2F9593E93FB4E89F2A7D77A747F4623769C9EBFC926520F735494DA3` |
| `firebase.json` | `0BBD538CB4EFEF45C317BC7BA8E110540BE5DCD49E5F22E3711B2E7C5D6BE4C1` |
| `.firebaserc` | `ED29BCFB20B4BA001D309797DC10135553A692D6C4DFDDCF5AE7249453411D44` |
| `firestore.rules` | `1658F06CE742B504B432F4CF8B27FD22AA9211A413F02484C20877D87BCA3E85` |
| `firestore.indexes.json` | `27B970A1E72E7609CCB8D1797F569CFF367544E456B344EDA7417193F786BEE8` |
| `babel.config.js` | `CE7041EB047C184714F424CE1B84B607EE13FE8AD4BF1AA9A0C08EF5FDA0B5BA` |
| `google-services.json` | `B76B05E8A735AFD72C72063797B126BCFB72DBD35E2C30CF1515A3BA01D6F392` |

The values and hashes above are frozen for the proposed source-only implementation,
except `firestore.rules`, for which a required security change is identified in the
stop-condition section. That file must not be changed without explicit approval.

## 2. Current Provider Tree

```text
UpdateManagerProvider
  GestureHandlerRootView
    SafeAreaProvider
      AppSessionProvider
        DemoModeProvider
          NotificationProvider
            AppAlertProvider
              NavigationContainer
                NotificationResponseCoordinator
                Root Stack Navigator
```

`DutySyncApp` performs cached-user boot revalidation and the legacy mandatory native
build check before mounting the provider/navigation tree. `UpdateManagerProvider`
independently performs one startup Expo Update check outside that tree.

## 3. Current Authentication and Identity Flow

1. `LoginScreen` authenticates with Firebase Auth using email/password.
2. It queries `employees` by normalized email and evaluates dynamic access through
   `evaluateEffectiveEmployeeAccess`.
3. `AppSessionContext` stores the verified employee identity, canonical employee ID,
   canonical role, capabilities, account state, and Firebase Auth UID.
4. Cached boot in `App.tsx` re-reads employee documents by document ID/canonical ID,
   then falls back to email queries.
5. `AppSessionContext.refreshSession` single-flights foreground revalidation and first
   resolves the employee by `authUid`.
6. Disabled, expired, missing, or invalid identities resolve to `blocked` or signed-out.
7. Web Auth already uses Firebase `browserLocalPersistence`; privileged role state is
   not independently persisted in browser local storage.

Authentication is reusable. The portal must consume only verified `AppSessionContext`
state and must never trust `route.params.user` as an authorization source.

## 4. Current Navigation Tree

The root stack registers login/activation/policy/onboarding routes, `MainTabs`, and all
feature detail screens. `MainTabs` contains Home, Requests, Bookings, Events, Dashboard,
and Profile according to role. On web, a verified management-role login is redirected to
the single `OperationsPortal` screen.

There is currently no `NavigationContainer.linking` configuration. Consequently there
are no canonical `/portal/...` paths, no module-level deep links, and no defined Not
Found route. The existing Firebase Hosting configuration also has no SPA rewrite.

## 5. Current Role and Capability Model

Canonical roles are `employee`, `orientee`, `supervisor`, `line_manager`, `operation`,
and `owner`. `app/roles.ts` normalizes aliases using the shared backend alias file.

| Capability | Owner | Operation | Line Manager | Supervisor | Employee/Orientee |
| --- | --- | --- | --- | --- | --- |
| Dashboard | Yes | Yes | Yes | Yes | No |
| General management entry | Yes | Yes | Yes | No | No |
| Employee mutation | Yes | Yes | No | No | No |
| Request approval | Yes | Yes | No | No | No |
| Reports | Yes | Yes | Yes | Yes | No |
| Roster upload | Yes | Yes | No | No | No |
| Personal alerts | Yes | Yes | Yes | Yes | Yes |
| App Control | Not implemented | Not implemented | No | No | No |

The capability type is too coarse for a complete portal. A typed portal registry should
derive finer capabilities from existing business helpers instead of replacing them.

## 6. Current Line-Manager Scope

`managerScopeCore.ts` resolves direct and second-level reports from the existing
`lineManagerId`, `lineManagerEmployeeId`, and `lineManager` fields. It preserves string
IDs, supports bounded query concurrency, caches by authenticated account and employee
ID, and treats an empty manager ID as an empty scope.

`RequestsScreen`, `BookingsScreen`, and `EventsScreen` apply this scope in client queries
or client filtering. The current `OperationsPortalScreen` does not admit line managers
at all (`PORTAL_ACCESS` is Owner/Operation only), and its global queue queries have no
manager scope.

Critically, the current Firestore Rules do not enforce manager scope. Client filtering
therefore is not a security boundary and modified browser code can bypass it.

## 7. Current Operational Portal

`app/OperationsPortalScreen.tsx` is a single 1,400+ line React Native screen. It supports:

- bounded snapshots of requests (150), bookings (150), swaps (80), and Owner access
  requests (80);
- a lazy active-employee query capped at 700;
- request approve/reject;
- booking creation, confirmation, cancellation, and notification resend;
- swap approve/reject through `finalizeSwapDecision`;
- Owner access review through `reviewAccessRequest`;
- schedule upload through the existing `RosterImport` component.

It is not production-safe for the requested browser boundary because it:

- excludes `line_manager` entirely;
- performs request/booking/notification writes directly from the client;
- relies on UI role checks and broad Firestore Rules for those writes;
- loads every queue at portal mount;
- uses native `Alert.alert` on web paths;
- has one page rather than browser routes, lazy modules, breadcrumbs, or URL history;
- exposes global data rather than a backend-enforced line-manager scope;
- uses a full blank loading state before all initial queue reads complete.

## 8. Complete Module and Action Inventory

| Module / route | Primary files | Current roles/scope | Current actions and data | Web classification |
| --- | --- | --- | --- | --- |
| Operations Dashboard / `Dashboard` | `OperationsDashboardScreen.tsx` | Owner, Operation, Line Manager, Supervisor; client role checks | Coverage, on-call, events, assignments; many roster/summary sources | Adapter required; complex mobile composition |
| Requests / `RequestsTab` | `RequestsScreen.tsx` | Personal; management; LM managed IDs | Read requests/swaps, approve where allowed | Adapter required; reuse services/scope |
| Leave/Days Off / `NewRequest` | `NewRequestScreen.tsx` | Authenticated employee; personnel policy | Create request | Adapter required for dates/dialogs |
| Vacation Bookings / `Bookings` | `BookingsScreen.tsx` | Personal; Owner/Operation global; LM managed IDs | Create, confirm, resend, cancel | Adapter required; existing scope reusable |
| Swap creation / `SwapRequest` | `SwapRequestScreen.tsx` | Authenticated employee | Create swap, personnel validation | Adapter required for date pickers |
| Swap Inbox / `SwapInbox` | `SwapInboxScreen.tsx` | Involved employee | Accept/reject/cancel | Adapter required for confirmations |
| Swap Approvals / `SwapApprovals` | `SwapApprovalsScreen.tsx` | Owner/Operation or current on-call | Final decision callable | Adapter required; on-call rule retained |
| Staff Directory / `StaffDirectory` | `StaffDirectoryScreen.tsx` | Management/supervisor helper | Search/read contacts | Web-safe read adapter |
| Orientee Directory / `OrienteeDirectory` | `OrienteeDirectoryScreen.tsx` | Existing directory helper | Search/read training profile | Web-safe read adapter |
| Employee Management / `EmployeeManagement` | `EmployeeManagementScreen.tsx`, `useEmployees.ts` | Owner/Operation mutate; LM personnel visibility only | CRUD, role/account operations, import/export | Adapter required; mutations need backend enforcement |
| Personnel File / `PersonnelFile` | `PersonnelFileScreen.tsx`, `personnelFileService.ts` | Self | Read own file | Mostly web compatible |
| Staff Personnel Lookup | `StaffPersonnelFileLookupScreen.tsx` | Owner/Operation/LM helper | Scoped lookup | Adapter required |
| Staff Schedule Lookup | `StaffScheduleLookupScreen.tsx`, `useRosterCalendar.ts` | Owner/Operation/LM | Read schedule | Adapter required; retain bounded doc reads |
| Roster upload / modal | `components/RosterImport.tsx` | Owner/Operation | Manual import and OneDrive sync callables | Web adapter required for file picker |
| Schedule Builder | `MobileSchedulingUnavailableScreen.tsx`, scheduling services | Hidden/unavailable on mobile production path | Current production route intentionally blocked | Advanced/read-only until production engine approved |
| Coverage / Load Stats | `LoadStatsScreen.tsx`, `loadStats/*` | Dashboard roles with area context | Read coverage/load | Web adapter required |
| Coverage Settings | `IdealSettingsScreen.tsx`, `coverageSettings.ts` | Owner/Operation | Read/write targets | Adapter required; preserve schema |
| On-call | Dashboard and swap approval helpers | Dashboard roles; current on-call action gate | Read on-call and approve swaps | Web adapter required |
| Events / `Events` | `EventsScreen.tsx`, `events/*` | Owner/Operation/LM/Supervisor; LM managed scope | Create, review, update, close, paginate | Adapter required; service extraction needed |
| Educational Activities | `EducationalActivitiesScreen.tsx`, `educationalActivities/*` | Existing governance rules | Browse/book/cancel/attendance | Callable-backed; safe adapter |
| Educational Management | management/editor/detail/QR screens | Owner/Operation/LM/speaker/organizer per governance | Draft, publish, edit, attendance, report | Callable-backed; camera/QR adapter required |
| QR attendance | QR display/scanner screens | Existing education authorization | Display/scan/check-in | Manual/web-camera fallback required |
| Alerts / `Alerts` | `AlertsScreen.tsx`, `notifications/*` | Personal authenticated scope | Read/mark notifications | Web-safe with push permission disabled on web |
| Broadcast Notification | `ProfileGroupDetailScreen.tsx` | Owner only | Preview and send through callables | Fully supportable via portal form |
| Access Requests / `AccessRequests` | `AccessRequestsScreen.tsx` | Owner only | Review through callable | Fully supportable via portal table |
| Resource Tables / `ResourceTable` | `ResourceTableScreen.tsx` | Signed-in read; Owner/Operation edit | Read/write `resources` | Adapter required; direct writes need policy review |
| Respiratory Equipment | equipment screens/service | Management roles; separate manage helper | Search, status update, import/export, camera scan | Adapter required; browser upload/download/camera |
| Helpful Tools / `HelpfulTools` | `HelpfulToolsScreen.tsx` | Authenticated | Local calculators/tools | Fully supportable |
| Reports / `Reports` | `ReportsScreen.tsx` | Existing reports capability | Request summaries/export | Adapter required; bounded query needed |
| Owner password reset | `OwnerPasswordResetScreen.tsx` | Owner | Temporary password callable | Fully supportable with confirmation |
| Account administration/deletion | employee management, account deletion service | Owner target delete; self delete | Callable-backed deletion/reset | Support with destructive confirmation |
| Personnel File Controls | `ProfileGroupDetailScreen.tsx` | Owner | Direct write to `settings/personnelFile` | Must move to Owner callable for portal parity |
| App Control | Not present | Required Owner only | Release/maintenance/ad/history/rollback | New shared service and UIs required |

Normal mobile navigation must remain unchanged. Web modules should be lazy adapters over
existing domain/service behavior, not stretched copies of the mobile screens.

## 9. Firestore and Callable Inventory

Current non-scheduling collections referenced by the client/backend include `employees`,
`requests`, `bookings`, `swaps`, `notifications`, `accessRequests`, `shiftEvents`,
`employeeRosters`, `rosterUploads`, `rosterDailyCoverage`, `onCallDaily`, `resources`,
`personnelFiles`, `orienteeDirectory`, `orienteeManualAssignments`, `appSettings`,
`settings`, `systemSettings`, educational activity collections, respiratory equipment
collections, and dashboard summaries.

The app already calls account, notification, broadcast, swap, schedule-import, access,
and Educational Activities callables. Deployed Functions are ACTIVE in `us-central1`;
most callables are Gen2 and scheduled/Firestore triggers remain Gen1. No Function region
change is needed for the proposed design.

## 10. Firestore Rules Coverage and Confirmed Security Gap

Educational Activity writes are denied directly and routed through Functions. However,
the catch-all rule currently permits any authenticated user to read and write every
other collection except the explicitly excluded Educational Activity collections:

```text
allow read, write: if signedIn()
```

This means the existing Rules do not enforce role permissions, owner-only App Control,
line-manager scope, direct control-document write denial, audit immutability, or draft
privacy. UI hiding and callable checks cannot repair this browser security boundary.

## 11. Existing Update Management

- `settings/appVersionControl` is read during authenticated boot.
- It supports only `forceUpdate`, platform minimum build number, store URLs, one message,
  and latest version label.
- It blocks old native builds but has no draft/publish, revision precondition, history,
  scheduled effective date, expiry, rollback, semantic version validation, web policy,
  Owner recovery path, or audit trail.
- `UpdateManagerProvider` separately checks for any compatible Expo Update on native
  startup, fetches it, shows a full-screen visible overlay, and uses a persisted reload
  loop guard. It skips web.

The new policy consumer should wrap these existing behaviors rather than replacing the
proven OTA single-flight/reload guard.

## 12. Existing Advertising and Announcements

`react-native-google-mobile-ads` and its existing config plugin are already installed in
the distributed native runtime. Native banners use fixed AdMob unit IDs. A remote
`appSettings/ads.enabled` boolean is cached in AsyncStorage. Web currently renders only a
placeholder stating that ads appear on mobile.

There is no internal announcement/campaign model, audience targeting, scheduling,
revision history, rollback, placement policy, or Owner management UI. Internal ads can
be added without a new native dependency or Build. The installed AdMob dependency must
not be upgraded during this task.

## 13. Web Compatibility Inventory

Confirmed boundaries requiring adapters include native alerts, date/time picker,
document picker, camera/QR, filesystem, sharing, print, notification permissions,
AdMob, swipe/gesture actions, safe-area assumptions, fixed mobile layouts, and modal
focus behavior. Firebase web Auth and Firestore/Functions clients are already available.

The current web entry compiles through Expo, but `assets/favicon.png` is missing while
`app.json` references it. Existing `public` contains a separately tracked site and must
not be overwritten. Existing ignored `dist` is generated output.

## 14. Current and Proposed Design Tokens

Reuse the existing DutySync identity:

- Navy: `#061B35`, `#0B274A`
- Coral accent: `#FF6F61`
- Cream background: `#FFF9F2`, `#FFF4E8`
- Text: `#10213D`; muted: `#7D8798`
- Success: `#3C9B73`; warning: `#F5A623`; danger: `#E4524A`
- Spacing: 4, 8, 16, 24, 32
- Portal card radius: 6-8px for dense operational UI; larger existing mobile radii stay
  unchanged outside the portal
- Typography: existing 11-30px scale, no viewport-scaled type or negative tracking

Proposed component tree:

```text
AuthenticatedWebRoot
  PortalAuthorizationBoundary
    OperationalPortalWebShell
      ResponsiveSidebar
      PortalHeader
      Breadcrumbs
      ScopeIndicator
      PortalRouteOutlet
        ModuleHeader
        ModuleToolbar
        BoundedTableOrResponsiveCards
        DetailsDrawerOrDialog
      ActionFeedbackCenter
```

## 15. Proposed App Control Architecture

Use one shared typed domain/service layer for mobile and web. Client reads and every
mutation should go through narrowly scoped callables until Rules are explicitly approved
for a safe published-runtime read path. Owner mutations must use authenticated identity,
server-side role/access verification, schema validation, expected revision, transactions,
and immutable audit history.

Recommended distinct concerns (not migrations of existing documents):

- published runtime policy;
- Owner-only draft policy;
- immutable policy history/audit;
- known release registry;
- internal announcement drafts/publications/history.

Exact collection/document names must be finalized with the Rules change so they are
excluded from the existing catch-all and cannot become authenticated-global by accident.
The existing `settings/appVersionControl` and `appSettings/ads` readers should remain as
compatibility fallbacks until the new consumer is proven.

## 16. Anti-Lockout Design

- Draft never affects clients.
- Publish requires expected revision and typed mandatory-policy confirmation.
- Server validates versions, store URLs, runtime/update compatibility, dates, expiry,
  grace, and minimum-versus-known-release impact.
- Owner recovery route bypasses maintenance content blocking but not Firebase Auth or
  owner verification.
- Every publish creates immutable history and a rollback target.
- Mandatory OTA reuses the existing persisted reload-loop guard.
- Temporary config failure preserves a cached active policy with bounded configured
  offline grace; it does not invent a permissive policy or brick a first-time client.
- Maintenance has an expiry and keeps Owner App Control reachable.

## 17. Expected Files After Approval

Likely modified source files:

- `App.tsx`
- `app/ProfileScreen.tsx`
- `app/ProfileGroupDetailScreen.tsx`
- `app/OperationsPortalScreen.tsx` (reduced to a platform boundary/wrapper)
- `app/roles.ts` (typed capability expansion without role behavior regression)
- `app/updates/UpdateManagerProvider.tsx` and core only where policy integration is needed
- `functions/index.js` (targeted exports only)
- `firestore.rules` in a dedicated, explicitly approved security commit

Likely new files:

- `app/portal/**` for registry, authorization boundary, shell, routes, adapters, tables,
  dialogs, caches, and performance boundaries
- `app/appControl/**` for schemas, validation, service, consumer, mobile/web UIs, ads
- `functions/appControl.js` and focused backend helpers/tests
- focused `scripts/operational-portal-*.ts` and App Control smoke/emulator tests
- `docs/operational-portal-implementation-report.md`
- responsive review screenshots under an intentional docs evidence folder

No package, native, runtime, EAS, Firebase project, Function region, or identifier change
is expected. Hosting should use a separate preview flow first; the tracked `public`
directory and existing production Hosting target must not be overwritten.

## 18. Protected Files That Will Not Change Without Approval

`app.json`, `eas.json`, `package.json`, `package-lock.json`, `firebase.json`,
`.firebaserc`, `firestore.indexes.json`, Google service files, Babel/Metro files,
`android/**`, `ios/**`, runtimeVersion, updates URL, EAS channels/branches, app/build
versions, Firebase Auth configuration, project IDs, Function regions, and existing
native dependencies remain frozen.

`firestore.rules` is also frozen now. It is the one protected file proven necessary for
the requested security guarantees, so implementation is stopped pending approval.

## 19. OTA and Build Expectation

The proposed client implementation can remain source-only and compatible with runtime
`1.28.84`; no native Build is expected. The installed AdMob, Expo Updates, Firebase web,
camera, and document APIs must be reused without upgrades. A later mobile client rollout
could use EAS Update only after validation, but this task explicitly forbids publishing
it automatically.

The browser portal deployment is separate and must use a preview target first. No
Hosting deployment has been performed.

## 20. Risks

1. Current broad Rules are the primary security blocker.
2. Tightening those Rules can regress existing mobile direct reads/writes unless every
   collection and action is characterized with Emulator coverage first.
3. Existing portal actions duplicate mobile business logic inside a UI component.
4. Existing capability helpers are insufficiently granular and scattered helpers differ.
5. Browser deep links need navigation linking plus host SPA fallback; the current Hosting
   target cannot be altered silently.
6. Existing `public` is tracked and must not be replaced by Expo output.
7. The missing favicon causes a web-export warning.
8. Current portal mount performs four queue reads concurrently and is not lazy by module.
9. Employee listeners and broad queries in existing screens can amplify web reads if
   reused directly.
10. App Control policy mistakes require server-validated anti-lockout before publication.

## 21. Mandatory Stop Condition

### Exact blocker

The requested guarantee that line-manager scope and Owner-only App Control cannot be
bypassed by modified browser JavaScript is impossible under the current authenticated
catch-all Firestore rule.

### Affected file

`firestore.rules`

### Proposed change

Replace the broad catch-all for portal-sensitive collections with explicit role,
identity, and manager-scope rules; deny all direct writes to App Control drafts,
publications, known-release data, advertisements, and audit history; preserve existing
mobile access through collection-specific rules verified in the Emulator.

### Production impact

This is a security hardening change with a potentially wide mobile blast radius. It must
be developed and committed separately, tested against existing mobile role behavior,
and deployed only after explicit approval.

### OTA impact

No OTA is intrinsically required for the Rules hardening itself, but the portal/App
Control client consumer must not be released before compatible backend and Rules are
ready.

### Build impact

No native Build is required.

### Safer alternative

Implement only a read-only visual prototype with fixtures and no production actions or
production data. That alternative cannot be called a production-grade operational
portal and does not satisfy the mission's security or action-parity completion criteria.

Per the mission's absolute safety and stop-condition rules, implementation must wait for
explicit approval to modify `firestore.rules`. No protected file has been changed by this
audit.
