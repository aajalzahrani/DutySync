# DutySync Operational Portal Implementation Report

Date: 2026-08-03
Branch: `codex/operational-portal`
Baseline: `ab9ca6d`
Safety tag: `pre-operational-portal-20260803-131125`

## 1. Portal Route Structure

The existing React Navigation tree remains canonical. Browser linking is enabled only when `Platform.OS === 'web'`.

| Browser path | Module key | Production destination |
|---|---|---|
| `/portal` and `/portal/dashboard` | `dashboard` | Operations Dashboard |
| `/portal/requests` | `requests` | Requests |
| `/portal/bookings` | `bookings` | Bookings |
| `/portal/swaps` | `swaps` | Swap Approvals |
| `/portal/staff` | `staff` | Staff Directory |
| `/portal/schedules` | `schedules` | Staff Schedule Lookup |
| `/portal/events` | `events` | Events |
| `/portal/education` | `education` | Educational Activities |
| `/portal/alerts` | `alerts` | Alerts |
| `/portal/access` | `access` | Access Requests |
| `/portal/resources` | `resources` | Resource Table |
| `/portal/reports` | `reports` | Reports |
| `/portal/app-control` | `app-control` | Owner App Control |

Unknown browser paths resolve to the controlled `PortalNotFound` route. Browser back, forward, and direct refresh use `portalLinking`; native linking behavior is unchanged.

## 2. Authorized Roles

- `owner`: portal entry allowed.
- `operation`: portal entry allowed.
- `line_manager`: portal entry allowed with managed-employee scope.
- Employee, Supervisor, Orientee, Demo, unauthenticated, unverified, inactive, disabled, deleted, and expired identities: denied.

Portal authorization requires Firebase Auth, a verified active employee identity, canonical role resolution, and existing access evaluation. Protected modules are not selected until that boundary resolves.

## 3. Final Capability Matrix

| Capability | Owner | Operation | Line Manager |
|---|:---:|:---:|:---:|
| Dashboard | Yes | Yes | Yes |
| Requests / Bookings / Swaps | Yes | Yes | Scoped |
| Staff / Personnel / Schedules | Yes | Yes | Scoped |
| Employee management | Yes | Existing capability | No broader access |
| Roster import | Existing capability | Existing capability | No |
| Events / Education / Resources | Yes | Yes | Scoped where employee data is involved |
| Reports | Yes | Existing capability | Scoped |
| Access Requests | Yes | No | No |
| App Control | Yes | No | No |

The registry in `app/portal/portalCapabilities.ts` derives capabilities from the existing role model; it does not create a second role system.

## 4. Modules Per Role

Owner receives every permitted portal module, including Access Requests and App Control. Operation receives operational modules supported by existing capabilities. Line Manager receives only modules supported by existing capabilities, and employee-bearing modules use managed-employee scope. Inaccessible modules are absent from navigation and direct URLs are rejected.

## 5. Actions Per Role

Actions are declared by `app/portal/portalModuleRegistry.ts` and execute through existing production routes and services. Existing screen authorization remains in force. Owner-only App Control mutations use callable Functions; no direct client write path was added. Demo remains local and receives no production mutation access.

## 6. Line-Manager Enforcement

The trusted principal document is `employeeAccessPrincipals/{firebaseAuthUid}`. It is built server-side from the employee document and contains normalized role, access state, canonical employee ID, and managed employee IDs.

Enforcement layers:

1. `AppSessionContext` binds cached identity to the current Firebase UID.
2. Portal capability and scope selectors restrict navigation and UI data.
3. Existing service/callable authorization remains authoritative for actions.
4. Firestore Rules use the trusted principal, never a client-supplied role.
5. Empty Line Manager scope remains empty.
6. Out-of-scope direct reads, queries, writes, and route manipulation are denied in Emulator tests.

The principal backfill must complete before the new Rules can be considered for Production deployment.

## 7. Final Portal Visual System

The web shell reuses DutySync navy, coral, cream, status colors, typography, 6-8px controls, and existing iconography. Wide screens use a persistent operational sidebar and constrained content; medium and narrow screens collapse navigation without normal horizontal overflow. Modules are lazy-loaded. App Control and Portal Not Found now use Safe Area boundaries on mobile.

## 8. Responsive Rendered Review

The production web export was served locally and inspected at approximately 1440px, 1024px, and 390px. Direct portal routes rendered without horizontal overflow, assets loaded, browser history worked, and unauthenticated routes showed the controlled sign-in boundary. No test authentication bypass was added, so authenticated production data/actions were not visually exercised on this machine.

## 9. Owner App Control Screens

App Control is available from the Owner profile and `/portal/app-control`. It provides:

- Release policy draft, validation, impact preview, publish, history, and rollback.
- Known release registration.
- Mandatory Store, mandatory compatible OTA, recommended update, and maintenance controls.
- Internal announcement draft, preview, publish, pause, resume, archive, history, and rollback.

Operation, Line Manager, Demo, and unverified sessions are rejected by both UI and callable authorization.

## 10. Release-Policy Schema

The policy model includes revision, mode, platform minimum application/build values, Store URLs, compatible runtime/update ID, messages, effective/expiry times, grace period, and confirmation metadata. Known releases are separately registered and checked during impact preview. No existing Firestore document shape was migrated.

## 11. Advertisement Schema

Internal announcements support ID, status, type, Arabic/English title and body, image URL, destination URL, platforms, placements, allowed roles, priority, start/end time, dismissibility, maximum impressions, revision, and publication/audit metadata.

Arbitrary HTML, scripts, iframes, executable content, and unsafe URLs are not rendered. Existing AdMob behavior remains intact; internal announcements augment the existing banner boundary rather than replacing it.

## 12. Mandatory Store-Update Behavior

A policy blocks ordinary content only after a valid, effective policy resolves and the installed application/build is below the configured minimum. The configured platform Store URL is validated. Owner web recovery remains available. Temporary configuration failure does not invent a mandatory state.

## 13. Mandatory OTA Behavior

Mandatory OTA requires a compatible runtime and explicit Update ID. The existing Expo Updates adapter is reused. The flow checks, fetches, displays progress, reloads, and records the attempted policy/update identity to prevent loops. Same-key requests are single-flight. The existing `UpdateManagerProvider` and native launch policy were not changed.

## 14. Maintenance Behavior

Effective maintenance displays configured user copy and blocks ordinary content. Expiry is handled by a one-shot boundary timer. The Owner browser recovery path remains available so a mistaken policy can be corrected.

## 15. Anti-Lockout Protection

- Draft does not affect clients.
- Server validation and expected-revision preconditions are mandatory.
- Mandatory modes require typed confirmation.
- Effective and expiry dates are validated.
- Current release impact is previewed.
- Published history is immutable from clients.
- One-click server-authorized rollback creates a new revision.
- Cached active mandatory state is not silently ignored offline.
- Optional bounded offline grace is policy-controlled.
- Missing/invalid first policy fails open rather than creating a false lock.
- Owner web recovery remains reachable.

## 16. Backend Callable Functions

Targeted App Control exports:

`loadAppControl`, `saveAppControlDraft`, `validateAppControlDraft`, `previewAppControlImpact`, `publishAppControlPolicy`, `rollbackAppControlPolicy`, `registerKnownAppRelease`, `saveAdvertisementDraft`, `publishAdvertisement`, `pauseAdvertisement`, `resumeAdvertisement`, `archiveAdvertisement`, and `rollbackAdvertisement`.

Trusted-principal exports:

`backfillEmployeeAccessPrincipals` and `syncEmployeeAccessPrincipalOnWrite`.

All retain the existing Function generation/region conventions. No Function was deployed.

## 17. Firestore Rules Enforcement

The Rules change is isolated in commit `3356dc1`. Direct client writes to App Control runtime, drafts, history, advertisements, release registry, and audit logs are denied. Published runtime and eligible announcement reads require an active trusted principal. The final catch-all is deny-all only after explicit collection rules.

The complete access matrix is in `docs/operational-portal-firestore-access-matrix.md`. The final Emulator suite passed 148 assertions, including unauthenticated, employee, orientee, supervisor, in-scope/out-of-scope Line Manager, operation, owner, disabled/unverified, direct access, query access, create/update/delete, prohibited mutation, and prohibited transitions.

`firestore.rules` was not deployed.

## 18. Audit-Log Behavior

App Control mutations create server-side audit entries with action, prior/new revision, authenticated actor reference, timestamp, changed fields, and result category. Clients cannot write audit logs. Tokens, credentials, and employee personal content are not stored in these audit entries.

## 19. Files Changed

There are 64 files relative to baseline `ab9ca6d`, grouped as:

- Portal/navigation: `App.tsx`, `app/OperationsPortalScreen.web.tsx`, `app/portal/**`, profile entry, and web favicon.
- App Control/runtime/announcements: `app/appControl/**` and the three `DutySyncAdBanner` platform boundaries.
- Identity/session: login, activation, `AppSessionContext`, and trusted-principal backend.
- Backend/security: `functions/appControl.js`, `functions/accessPrincipal.js`, `functions/index.js`, `firestore.rules`, and emulator-only config.
- Tests: portal, App Control, principal/session, Rules, navigation, OTA baseline, and corrected cross-platform regression guards.
- Documentation: production baseline, access matrix, navigation inventory, iOS inventory, and this report.

No backup, build output, credentials, emulator data, or temporary logs are included.

## 20. Protected Settings Before/After

| Setting | Baseline | Final |
|---|---|---|
| Firebase project | `staff-request-app` | Unchanged |
| Expo project ID | `7fec363c-a8f6-43da-981b-4e9499e5cb4e` | Unchanged |
| App version | `1.28.84` | Unchanged |
| Runtime policy | `appVersion` | Unchanged |
| Expected runtime | `1.28.84` | Unchanged |
| Updates URL | `https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e` | Unchanged |
| Production channel | `production` | Unchanged |
| iOS bundle | `com.aajalzahrani.dutysyncios` | Unchanged |
| Android package | `com.aajalzahrani.staffreqsnew` | Unchanged |
| Native projects/dependencies | Baseline | Unchanged |
| `firebase.json` / indexes | Baseline | Unchanged |
| Firestore Rules | Prior broad policy | Locally hardened, approved, not deployed |

The detailed frozen baseline is `docs/operational-portal-production-settings-baseline.md`.

## 21. Protected Values Confirmation

`app.json`, `eas.json`, `package.json`, `package-lock.json`, `firebase.json`, `.firebaserc`, `firestore.indexes.json`, `android/**`, and `ios/**` have zero diff from `ab9ca6d`. No project ID, app identifier, version, build number, runtime, URL, channel, native dependency, Function region, or Auth configuration changed.

## 22. Mobile Behavior Impact

Existing mobile routes and business services remain canonical. The only new mobile-visible surfaces are Owner App Control, eligible internal announcements, and safe policy enforcement. Safe Area was added only to the two new screens. Dashboard, Notifications, Requests, Bookings, Swaps, Events, Educational Activities, rostering, scheduling, account deletion, and existing AdMob behavior passed regression tests.

## 23. Web Performance And Firestore Read Impact

- Portal modules are lazy-loaded; startup does not fetch every module.
- Shared verified session identity is reused.
- App Control uses account-keyed cache and one same-key single-flight load.
- Runtime policy uses local Firestore cache/AsyncStorage first, then at most one direct server document read after verified login.
- No App Control listener or polling loop was added.
- Internal announcements perform zero reads when no IDs are routed; otherwise they use only routed direct document IDs, bounded to 20.
- Advertisement loading never blocks application startup.
- No normal module gained a new listener or write.
- Firestore read-amplification smoke passed 50/50.

## 24. Complete Test Results

Passed:

- TypeScript: `tsc --noEmit`.
- Expo Doctor: 18/18.
- Operational Portal: 27 assertions.
- App Control: 42; runtime: 27; advertisements: 29; callable authorization: 7.
- Trusted principal: 14; session identity: 15.
- Full Firestore Rules Emulator: 148.
- Educational Rules Emulator: 10; concurrency Emulator: 20.
- Navigation: 53 checks; route coverage: 231 across 57 routes.
- Notifications: reliability 32/32; registration 41/41; lifecycle 8/8; budget 8/8; routing 10/10; swap 30/30.
- Firestore amplification: 50/50; manager budget: 68; loading architecture: 42.
- Dashboard/context/coverage/education/supervisors/Load Stats suites: all passed.
- Home/roster/orientee/code/transaction suites: all passed.
- Educational Activities static/backend/integration/governance/concurrency/QR suites: all passed.
- Events workflow/iOS/data-source/read-budget/notifications: all passed.
- Demo, identity, account deletion, equipment: all passed.
- Scheduling registry: 113 tests.
- iOS static audit: 52,452 assertions, 100% inventory coverage, zero failed rows.
- Function syntax checks and `git diff --check`: passed.

No test accessed Production.

## 25. Production Web Export Result

`npx expo export --platform web --output-dir .portal-web-audit` passed with 1,435 modules, 22 assets, two JavaScript bundles, and no fatal native-module error. Generated output was removed after validation and was not committed.

## 26. Local Preview Result

The prior local production export was served at port 4173. `/portal/dashboard` and `/portal/app-control` supported direct refresh and controlled unauthenticated access. Browser back/forward and 1440/1024/390 layouts were checked with no horizontal overflow. Authenticated production actions were not exercised because no production or bypass credentials were used.

Local commands:

```powershell
npx expo export --platform web --output-dir .portal-web-dist
npx serve .portal-web-dist -l 4173
```

## 27. Preview Hosting Command

No Hosting target was changed or deployed. The current `firebase.json` must not be reused to overwrite an existing site. After a separate portal Hosting target is explicitly approved and mapped:

```powershell
firebase hosting:channel:deploy portal-preview --project staff-request-app --only hosting:<approved-portal-target>
```

## 28. Production Hosting Command

Only after preview acceptance and explicit approval:

```powershell
firebase deploy --project staff-request-app --only hosting:<approved-portal-target>
```

Production Hosting is currently blocked on selection of a non-conflicting dedicated target.

## 29. Targeted Firebase Deployment Commands

Required order after separate approval:

1. Deploy only the new/changed Functions:

```powershell
firebase deploy --project staff-request-app --only "functions:loadAppControl,functions:saveAppControlDraft,functions:validateAppControlDraft,functions:previewAppControlImpact,functions:publishAppControlPolicy,functions:rollbackAppControlPolicy,functions:registerKnownAppRelease,functions:saveAdvertisementDraft,functions:publishAdvertisement,functions:pauseAdvertisement,functions:resumeAdvertisement,functions:archiveAdvertisement,functions:rollbackAdvertisement,functions:backfillEmployeeAccessPrincipals,functions:syncEmployeeAccessPrincipalOnWrite"
```

2. Invoke the Owner-authorized principal backfill and verify totals/conflicts.
3. Re-run Emulator and a read-only principal verification.
4. After a separate Rules approval:

```powershell
firebase deploy --project staff-request-app --only firestore:rules
```

Do not deploy indexes. No deployment command was executed.

Rollback: redeploy the prior targeted Function revisions first; if Rules were deployed, redeploy the prior `firestore.rules` from tag `pre-operational-portal-20260803-131125`. Do not delete principal or App Control documents during rollback.

## 30. EAS Update Command

The client changes are compatible with the installed runtime and require no native Build. Only after Functions, principal backfill, Rules approval/deployment, and final acceptance:

```powershell
eas update --channel production --environment production --platform all --message "Add Operational Portal and App Control"
```

No EAS Update was published.

## 31. Build Requirement

No Android or iOS Build is required for this implementation. No native dependency, plugin, native configuration, runtime, or application identifier changed.

## 32. Commit Hashes

- `b837e1c` Document operational portal production baseline
- `0ec0dff` Add Operational Portal web shell and scoped routing
- `cc07896` Add Owner App Control draft and audit workflow
- `b1caa7e` Add trusted employee access principals
- `0dc6631` Bind session identity reads to Firebase UID
- `3356dc1` Harden Firestore role and manager scope rules
- `dec8f13` Connect portal modules to production screens
- `ff15de4` Add safe App Control runtime and announcements
- `4f9833d` Update portal regression baselines
- `598125f` Harden Home smoke source parsing
- `3af4cee` Harden educational regression checks
- `c3e291c` Complete portal mobile safety validation

## 33. Final Git Status

The tracked worktree was clean before this report was added. Generated web output and emulator logs were removed. This report is committed separately as final documentation.

## 34. Remaining Limitations

- No authenticated browser session was used, so Owner/Operation/Line Manager visual action parity still requires a controlled QA account and device/browser acceptance.
- Physical iPhone acceptance remains blocked by missing device evidence; the static inventory is complete but not a runtime pass.
- Production principal backfill has not run.
- App Control Functions and Rules are not deployed.
- No App Control policy or announcement documents exist in Production from this task.
- A dedicated non-conflicting Hosting target is not yet approved or configured.
- Portal operational modules intentionally reuse production screens/adapters; several remain mobile-shaped rather than fully redesigned desktop tables.
- Existing AdMob remains unchanged. Internal announcements require no Build; adding/upgrading an external ad SDK would be a separate native-build task.
- No OTA, Build, Firebase deploy, Hosting deploy, index deploy, or production data access occurred.
