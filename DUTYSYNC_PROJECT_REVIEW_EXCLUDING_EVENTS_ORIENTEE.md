# DutySync Project Review

Scope: the uploaded `DutySync-review(2).zip`, excluding the Events feature and
Orientee scheduling/matching logic. The requested Home change for the Orientee
role is included.

Firebase/Firestore Rules are explicitly outside this review scope. They were
not changed.

## Implemented change

- The Personnel File card is hidden from the Home screen when the canonical
  signed-in role is `orientee`.
- The Home screen now stops before loading Personnel File settings or employee
  records for an Orientee. This prevents an unnecessary Firestore read instead
  of only hiding the rendered card.
- Personnel File remains unchanged for eligible non-Orientee employees and
  management roles.

## Verification completed

- Root TypeScript check: passed.
- Expo Doctor: 18/18 checks passed.
- Orientee Personnel File Home regression: 6/6.
- Safe source/mock smoke files: 43 passed.
- Scheduling engine: 113 registered smoke tests passed; mobile scheduling
  remains intentionally disabled and guarded.
- Navigation inventory: 219 assertions across 54 routes passed.
- Educational Activities domain, authorization, integration, reporting, QR,
  concurrency, backend, and regression smoke suites passed.
- Dashboard selectors, time boundaries, Education calendar, supervisors, Load
  Stats binding/freshness, Demo isolation, employee identity, equipment OCR,
  account-deletion rollback, notification registration, and swap reliability
  smoke suites passed.

Three source checks reached all functional assertions but could not complete
their final `git diff` assertion because the review ZIP intentionally did not
contain Git history. This is an archive-context limitation, not an application
runtime failure:

- OTA Update Manager
- Notification Reliability
- Firestore Read Amplification

No production Firebase writes or production employee reads were performed.

## Critical findings

### 1. Credential files were included in the uploaded archive

The source archive contained `serviceAccountKey.json`, `credentials.json`, and
Google services configuration files. The delivery archive excludes these
files. The service-account private key should be rotated if the archive has
been shared or stored outside the trusted development machine.

### 2. Account activation can be claimed with known employee data

`activateEmployeeAccount` accepts an Employee ID, matching work email, and a
new password without verifying an email link, one-time code, or owner-issued
temporary credential. Anyone who knows both employee values could activate an
unclaimed account. Add verified-email OTP or an owner-issued activation token.

## High-priority findings

### 3. Dependency security requires a controlled upgrade plan

The current dependency audit reported:

- Root app tree: 2 critical, 26 high, 11 moderate, 1 low.
- Functions tree: 1 critical, 4 high, 9 moderate, 1 low.
- `xlsx@0.18.5` is a direct dependency with published prototype-pollution and
  denial-of-service findings and no automatic npm fix.

Many root findings are transitive Expo/React Native build-tool findings and
must not be "fixed" with a forced major upgrade in production. Upgrade Expo and
React Native in a dedicated branch, update safe transitive packages, and
evaluate replacing or isolating XLSX parsing with strict upload size and
workbook complexity limits.

### 4. Unauthenticated Access Request endpoint has no visible abuse control

`submitAccessRequest` is intentionally callable before login, but the handler
does not show App Check, rate limiting, duplicate suppression, or a cooldown.
It can be abused to create documents and owner notifications repeatedly.

## Functional and scalability findings

### 5. Reports and management Bookings use arbitrary limited result sets

- Reports loads `limit(120)` without `orderBy`.
- Management Bookings loads `limit(120)` without `orderBy`.

Firestore does not guarantee that these are the newest records. Both screens
can omit recent data once the collection grows. Add `orderBy(createdAt, desc)`
with pagination, and make report totals come from an aggregate/snapshot rather
than the currently loaded page.

### 6. Real end-to-end coverage remains incomplete

The existing BrowserStack suite is Demo-only. There are no current real-data
iPhone acceptance suites for Requests, Bookings, Profile, Personnel File,
Equipment, Dashboard, Notifications, or Educational Activities. Mock and
source tests are useful regression protection but do not prove production
permissions, data, pushes, or iPhone touch behavior.

### 7. Tests are extensive but not unified

There is no root `test` command or CI workflow in the archive. Smoke scripts
are numerous and valuable, but some depend on Git history and many must be
started manually. Create one safe local/CI suite and a separate explicitly
named emulator/live suite.

### 8. Several production modules are very large

Examples include Educational Activities Functions (~221 KB), Operations
Dashboard (~214 KB), Functions index (~161 KB), Roster Import (~109 KB), and
Bookings (~52 KB). Splitting these by data access, domain logic, and UI
components will reduce regression risk and improve reviewability.

## Recommended order after this patch

1. Credential rotation and account-activation verification.
2. Requests and Shift Swap real workflow review.
3. Bookings and Vacation confirmation review, including latest-first pagination
   and concurrent actions.
4. Personnel File and Profile permissions/data review.
5. Notifications real-device delivery and routing.
6. Dashboard and Reports production-data correctness and read cost.
7. Equipment workflow and Educational Activities real-device acceptance.

Events and Orientee scheduling/matching are intentionally outside this report.
