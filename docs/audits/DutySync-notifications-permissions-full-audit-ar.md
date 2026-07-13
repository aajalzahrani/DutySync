# تقرير DutySync الكامل للتنبيهات والصلاحيات

## 1. ملخص تنفيذي

- **نسخة التطبيق:** `1.28.81`
- **Android versionCode / iOS buildNumber:** `131 / 131`
- **Expo / React Native:** `~53.0.27 / 0.79.6`
- **الفرع والالتزام المدقق:** `master` / `2aafc9f9b431e1b68631fe673a251eae68599ab6`
- **حالة الشجرة قبل التدقيق:** نظيفة.
- **النطاق المرئي:** 48 ملف `*Screen.tsx`، و41 Stack route، و6 Tab routes، و12 حالة/Modal/Workflow مضمنًا. تحتوي مصفوفة الوصول على 69 سطح UI/route alias.
- **الشاشات الفعلية:** 38 مكوّن `*Screen.tsx` مستخدمًا في runtime؛ 10 ملفات شاشة orphan/test-only/replaced.
- **الأدوار والحالات:** 6 أدوار canonical و13 حالة وصول/جلسة، أي 19 صفًا canonical.
- **أنواع التنبيه:** 17 عائلة/مسار تشغيل، منها مساران مجدولان معطلان ونوع sync مخفي؛ ويضيف CSV صف `N00` لآلية الإرسال العامة، فيصبح مجموع صفوف الكتالوج 18.
- **صلاحيات/قدرات النظام:** 13 مدخلًا عبر Android/iOS.
- **Functions:** 20 export في `functions/index.js` فُحصت، مع التركيز على 8 مسارات تنبيه/وصول مباشرة.
- **Firestore:** 49 اسم collection/path تمت مراجعته، منها 34 في المسارات الإنتاجية القابلة للوصول و15 scheduling source معطل/غير محمل.
- **النتائج:** 2 Critical، 6 High، 11 Medium، 5 Low.
- **التقييم:** التطبيق يملك حواجز واجهة متعددة وFunctions جيدة نسبيًا للـ Owner في بعض المسارات، لكن الحماية الفعلية غير جاهزة للإنتاج لأن قاعدة Firestore العامة تلغي معظم فصل الصلاحيات.

## 2. منهجية ونطاق التدقيق

تم فحص `App.tsx`، جميع ملفات `app/*Screen.tsx`، المكونات المضمنة، خدمات Firestore، hooks، `functions/index.js`، `firestore.rules`، `app.json`، `package.json`، وAndroidManifest المتعقب. جرى البحث عن جميع `navigate/replace/reset`، listeners، collection reads/writes، callables، notification APIs، role/access fields، وOS permissions.

هذا تدقيق static. لا يثبت شكل manifest النهائي بعد EAS build، إعدادات APNs/FCM الفعلية، Expo ticket/receipt behavior في الإنتاج، أو سلوك OEM في الخلفية. لم تُرسل تنبيهات ولم تُستدع Functions إنتاجية ولم تُقرأ أو تُكتب بيانات Firestore.

**أدلة محورية:**

- `App.tsx:465-513`: boot cache + revalidation؛ catch يحتفظ بالمستخدم المخبأ عند فشل القراءة.
- `app/employeeAccess.ts:39-177`: Asia/Riyadh dynamic access وmanual block priority.
- `app/DutySyncUI.tsx:45-57`: role aliases/default.
- `app/usePushNotifications.ts:19-126`: foreground handler، token registration، response listener.
- `functions/index.js:665-1066,1336-1857`: notification creation/delivery.
- `firestore.rules:4-6`: global authenticated read/write.
- `app.json:23-40,71` و`android/app/src/main/AndroidManifest.xml:2-10`: OS permissions/config.

## 3. نموذج المستخدمين والأدوار

الأدوار canonical هي `employee`, `orientee`, `supervisor`, `line_manager`, `operation`, `owner`. التطبيق يستخدم قيمة `role` واحدة، وليس roles array. `admin` يُطبع إلى `owner`، و`ops` إلى `operation`، و`manager` إلى `line_manager`، و`trainee/student` إلى `orientee`. trainer/education/on-call ليست أدوارًا canonical؛ هي علاقة assignment أو roster code أو حالة تشغيلية.

| User level/state | Detection rule | Data source | Client enforcement | Server enforcement |
|---|---|---|---|---|
| signed_out | No Auth/currentUser | Firebase Auth + AsyncStorage | Auth routes | Firebase Auth/Functions only |
| unknown/unactivated/pending/rejected | No matching active employees identity or accessRequests state | employees/accessRequests | Auth/access screens | Activation/review callables |
| employee | roleKey(role)=employee | employees.role | Standard tabs | Action-dependent |
| orientee | roleKey(role)=orientee + Riyadh date within Start/Finish | employees.orienteeProfile | Reduced tabs | Activation/login dynamic check |
| supervisor | roleKey(role)=supervisor | employees.role | Management tabs | Mostly absent for direct Firestore actions |
| line_manager | roleKey(role)=line_manager | employees.role | Management + staff lookup | Mostly absent for direct Firestore actions |
| operation | roleKey(role)=operation | employees.role | Operational tools | Roster uploader callable only where used |
| owner | roleKey(role)=owner | employees.role | Owner + operation tools | assertOwner on selected callables |
| demo | demo_user/local demo flag | demoData/route | Client demo branches | None |
| pre-start/expired/manual/accessApproved:false | evaluateEffectiveEmployeeAccess rejects | employees source/manual fields | Login/boot block | Activation helper; notification delivery gap |
| must_change_password/policy_pending | startup metadata conditions | employees + app version | Forced screens | No collection-level rules |

`evaluateEffectiveEmployeeAccess` يعيد حساب تاريخ Riyadh عند activation/login/boot revalidation. manual blockers (`isActive:false`, `accessApproved:false`, `manuallyDisabled:true`) تتقدم على source status. مع ذلك، role changes تحتاج refresh/relogin أو boot ناجح لتحديث route user؛ وإذا فشلت revalidation في boot يحتفظ `App.tsx` بالكاش القديم.

## 4. خريطة التطبيق والتنقل

```mermaid
flowchart TD
  A["App launch"] --> B{"Version / onboarding / cached user"}
  B -->|old version| U["Force Update"]
  B -->|first run| O["Onboarding"]
  B -->|no valid user| L["Login"]
  L --> AC["Activate Account"]
  L --> RA["Request Access"]
  L --> RP["Reset Password"]
  B -->|mustChangePassword| FP["Force Change Password"]
  B -->|policy pending| P["PolicyScreen"]
  B -->|active mobile user| M["MainTabs"]
  B -->|web management| OP["OperationsPortal"]
  M --> H["Home"]
  M --> R["Requests, except orientee"]
  M --> BK["Bookings, except orientee"]
  M --> E["Events, management"]
  M --> D["Dashboard, management"]
  M --> PR["Profile"]
  PR --> PG["ProfileGroupDetail"]
  PG --> DIR["Directories / Personnel / Resources"]
  PG --> ADM["Operation / Owner tools"]
  H --> AL["Alerts"]
  AL --> R
  AL --> BK
  AL --> E
  AL --> SI["Swap Inbox / Approvals"]
  ADM --> MS["Scheduling routes"]
  MS --> MU["MobileSchedulingUnavailable"]
  MU --> D
```

لا توجد `linking` configuration في `NavigationContainer`. Notification taps تمر عبر `useNotificationResponseNavigation` وتفتح `Alerts` أولًا ثم route داخليًا. لا يوجد `getLastNotificationResponseAsync`.

**غير محمل/مشبوه:** عشرة ملفات شاشة scheduling/vacation غير مسجلة أو استبدلت routes الخاصة بها بـ `MobileSchedulingUnavailableScreen`. القائمة التفصيلية تظهر في القسم 5 والمصفوفة CSV.

## 5. التقرير التفصيلي من أول صفحة إلى آخر صفحة

### 1 — Login

- **Route:** `Login`
- **File:** `app/LoginScreen.tsx`
- **Entry/Purpose:** Credentials + employees lookup
- **Data read:** `employees; Firebase Auth`
- **Data written:** `employees.pushToken; AsyncStorage`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Notifications after successful login
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | Conditional for this auth flow | Only authentication/access action |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Credentials + employees lookup; writes are `employees.pushToken; AsyncStorage`.
- Enforcement assessment: registerForPushNotifications; effective access client check. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 2 — Activate Account

- **Route:** `ActivateAccount`
- **File:** `app/ActivateAccountScreen.tsx`
- **Entry/Purpose:** Activate known Directory identity
- **Data read:** `employees`
- **Data written:** `employees/Auth through callable; pushToken`
- **Functions called:** `activateEmployeeAccount`
- **OS permissions:** None directly
- **Notifications:** Notification permission/token
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | Conditional for this auth flow | Only authentication/access action |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Activate known Directory identity; writes are `employees/Auth through callable; pushToken`.
- Enforcement assessment: Server validates identity and dynamic dates. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 3 — Policy

- **Route:** `PolicyScreen`
- **File:** `app/PrivacyPolicyScreen.tsx`
- **Entry/Purpose:** Read/accept policies
- **Data read:** `static policy; employees`
- **Data written:** `policy acceptance fields`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | policy acceptance fields |
| orientee | Visible/conditional | policy acceptance fields |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Read/accept policies; writes are `policy acceptance fields`.
- Enforcement assessment: Startup gate; acceptance write relies on broad rules. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 4 — Onboarding

- **Route:** `Onboarding`
- **File:** `App.tsx embedded`
- **Entry/Purpose:** Intro and demo entry
- **Data read:** `AsyncStorage`
- **Data written:** `AsyncStorage`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | Conditional for this auth flow | None |
| employee | Visible/conditional | AsyncStorage |
| orientee | Visible/conditional | AsyncStorage |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Visible with local data | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Intro and demo entry; writes are `AsyncStorage`.
- Enforcement assessment: Local-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 5 — Reset Password

- **Route:** `ResetPassword`
- **File:** `app/ResetPasswordScreen.tsx`
- **Entry/Purpose:** Request reset email
- **Data read:** `Firebase Auth`
- **Data written:** `Auth reset request`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Email by Firebase Auth
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | Conditional for this auth flow | Only authentication/access action |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Request reset email; writes are `Auth reset request`.
- Enforcement assessment: Public route. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 6 — Request Access

- **Route:** `RequestAccess`
- **File:** `app/RequestAccessScreen.tsx`
- **Entry/Purpose:** Submit access request
- **Data read:** `local form`
- **Data written:** `accessRequests`
- **Functions called:** `submitAccessRequest`
- **OS permissions:** None directly
- **Notifications:** N01 to owners
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | Conditional for this auth flow | Only authentication/access action |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Submit access request; writes are `accessRequests`.
- Enforcement assessment: Callable is intentionally unauthenticated; validates fields. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 7 — Owner Password Reset

- **Route:** `OwnerPasswordReset`
- **File:** `app/OwnerPasswordResetScreen.tsx`
- **Entry/Purpose:** Issue temporary password
- **Data read:** `employees via callable`
- **Data written:** `Auth + employee metadata`
- **Functions called:** `resetEmployeeTemporaryPassword`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Issue temporary password; writes are `Auth + employee metadata`.
- Enforcement assessment: assertOwner server-enforced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 8 — Force Change Password

- **Route:** `ForceChangePassword`
- **File:** `app/ForceChangePasswordScreen.tsx`
- **Entry/Purpose:** Change forced temporary password
- **Data read:** `current user/Auth`
- **Data written:** `Auth + employees.mustChangePassword`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Change forced temporary password; writes are `Auth + employees.mustChangePassword`.
- Enforcement assessment: Startup client gate. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 9 — Main Tabs

- **Route:** `MainTabs`
- **File:** `App.tsx`
- **Entry/Purpose:** Construct role-dependent tabs and install notification response hook
- **Data read:** `route user; notifications`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** All taps except orientee/demo
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Visible with local data | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Construct role-dependent tabs and install notification response hook; writes are `none`.
- Enforcement assessment: No backend route authorization. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 10 — Home

- **Route:** `HomeTab`
- **File:** `app/HomeScreen.tsx`
- **Entry/Purpose:** Personal schedule and summaries
- **Data read:** `rosterDailyCoverage; rosterUploads; requests; notifications`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Unread badge; N16 disabled
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Visible with local data | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Personal schedule and summaries; writes are `none`.
- Enforcement assessment: Shared listeners; Firestore broad. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 11 — Requests

- **Route:** `RequestsTab`
- **File:** `app/RequestsScreen.tsx`
- **Entry/Purpose:** List and act on requests
- **Data read:** `requests; swaps`
- **Data written:** `requests; swaps; notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N04 + swap notifications
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | requests; swaps; notifications |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: List and act on requests; writes are `requests; swaps; notifications`.
- Enforcement assessment: Orientee tab hidden; decisions client-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 12 — Bookings Tab

- **Route:** `BookingsTab`
- **File:** `app/BookingsScreen.tsx`
- **Entry/Purpose:** Vacation booking flow
- **Data read:** `bookings; employees; settings`
- **Data written:** `bookings; notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N05-N08
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | bookings; notifications |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Vacation booking flow; writes are `bookings; notifications`.
- Enforcement assessment: Role/scope checks are client-side. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 13 — Events Tab

- **Route:** `EventsTab`
- **File:** `app/EventsScreen.tsx`
- **Entry/Purpose:** Operational events
- **Data read:** `shiftEvents; employees; rosterDailyCoverage`
- **Data written:** `shiftEvents`
- **Functions called:** `syncEventNotificationsOnWrite trigger`
- **OS permissions:** None directly
- **Notifications:** N12
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Operational events; writes are `shiftEvents`.
- Enforcement assessment: Client role guard; trigger only protects notification generation. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 14 — Dashboard Tab

- **Route:** `DashboardTab`
- **File:** `app/OperationsDashboardScreen.tsx`
- **Entry/Purpose:** Coverage and operational management
- **Data read:** `summaries; roster*; employees; events; swaps; requests; settings; onCallDaily`
- **Data written:** `settings; orienteeManualAssignments; selected dashboard actions`
- **Functions called:** `sync/import callables`
- **OS permissions:** None directly
- **Notifications:** N13 indirectly
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Coverage and operational management; writes are `settings; orienteeManualAssignments; selected dashboard actions`.
- Enforcement assessment: Mixed Functions and direct Firestore paths. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 15 — Profile

- **Route:** `ProfileTab`
- **File:** `app/ProfileScreen.tsx`
- **Entry/Purpose:** Role-aware module hub and logout
- **Data read:** `route user`
- **Data written:** `AsyncStorage/Auth logout`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Token is not detached on logout
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | AsyncStorage/Auth logout |
| orientee | Visible/conditional | AsyncStorage/Auth logout |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Visible with local data | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Role-aware module hub and logout; writes are `AsyncStorage/Auth logout`.
- Enforcement assessment: UI visibility only for many groups. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 16 — Alerts

- **Route:** `Alerts`
- **File:** `app/AlertsScreen.tsx`
- **Entry/Purpose:** Notification center
- **Data read:** `notifications; notificationSummaries`
- **Data written:** `read/summary state`
- **Functions called:** `markNotificationRead`
- **OS permissions:** None directly
- **Notifications:** Receives N01-N14; hides N15
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | read/summary state |
| orientee | Visible/conditional | read/summary state |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Notification center; writes are `read/summary state`.
- Enforcement assessment: Callable validates owner of notification, but direct fallback exists. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 17 — New Request

- **Route:** `NewRequest`
- **File:** `app/NewRequestScreen.tsx`
- **Entry/Purpose:** Create request
- **Data read:** `settings; eligibility data`
- **Data written:** `requests`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Later N04 decision
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | requests |
| orientee | Visible/conditional | requests |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Create request; writes are `requests`.
- Enforcement assessment: Normal entry guarded; route/backend not. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 18 — Request Details

- **Route:** `RequestDetails`
- **File:** `app/RequestDetailsScreen.tsx`
- **Entry/Purpose:** Display passed request
- **Data read:** `route params`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Display passed request; writes are `none`.
- Enforcement assessment: No entity ownership verification. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 19 — Employee Management

- **Route:** `EmployeeManagement`
- **File:** `app/EmployeeManagementScreen.tsx`
- **Entry/Purpose:** Search/manage staff
- **Data read:** `employees`
- **Data written:** `employees; local export`
- **Functions called:** `deleteEmployeeAccount; resetEmployeeTemporaryPassword`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Search/manage staff; writes are `employees; local export`.
- Enforcement assessment: Owner callables enforced; direct employee edits broad. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 20 — Request Settings

- **Route:** `RequestSettings`
- **File:** `app/RequestSettingsScreen.tsx`
- **Entry/Purpose:** Request rules
- **Data read:** `settings`
- **Data written:** `settings`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Request rules; writes are `settings`.
- Enforcement assessment: Edit is client-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 21 — Ideal Settings

- **Route:** `IdealSettings`
- **File:** `app/IdealSettingsScreen.tsx`
- **Entry/Purpose:** Coverage settings
- **Data read:** `settings`
- **Data written:** `settings`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Coverage settings; writes are `settings`.
- Enforcement assessment: Edit is client-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 22 — Load Stats

- **Route:** `LoadStats`
- **File:** `app/LoadStatsScreen.tsx`
- **Entry/Purpose:** Date/shift/group statistics
- **Data read:** `settings; loadStatsShifts; roster context`
- **Data written:** `conditional settings/stats`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Date/shift/group statistics; writes are `conditional settings/stats`.
- Enforcement assessment: Client context/role only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 23 — Access Requests

- **Route:** `AccessRequests`
- **File:** `app/AccessRequestsScreen.tsx`
- **Entry/Purpose:** Approve/reject access
- **Data read:** `accessRequests`
- **Data written:** `accessRequests/employees via callable`
- **Functions called:** `reviewAccessRequest`
- **OS permissions:** None directly
- **Notifications:** N02
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Approve/reject access; writes are `accessRequests/employees via callable`.
- Enforcement assessment: assertOwner server-enforced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 24 — Operations Portal

- **Route:** `OperationsPortal`
- **File:** `app/OperationsPortalScreen.tsx`
- **Entry/Purpose:** Operational queues
- **Data read:** `requests; bookings; swaps; accessRequests; employees`
- **Data written:** `requests; bookings; swaps; notifications`
- **Functions called:** `reviewAccessRequest; importScheduleManually`
- **OS permissions:** None directly
- **Notifications:** N04-N08/N11
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Operational queues; writes are `requests; bookings; swaps; notifications`.
- Enforcement assessment: Screen guard; many actions direct Firestore. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 25 — Reports

- **Route:** `Reports`
- **File:** `app/ReportsScreen.tsx`
- **Entry/Purpose:** Aggregate requests
- **Data read:** `requests up to 120`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Aggregate requests; writes are `none`.
- Enforcement assessment: No screen role guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 26 — Calendar

- **Route:** `Calendar`
- **File:** `app/CalendarScreen.tsx`
- **Entry/Purpose:** Calendar schedule
- **Data read:** `roster hooks`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Calendar schedule; writes are `none`.
- Enforcement assessment: No backend scope enforcement. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 27 — Resource Table

- **Route:** `ResourceTable`
- **File:** `app/ResourceTableScreen.tsx`
- **Entry/Purpose:** Directories/About
- **Data read:** `settings resource docs`
- **Data written:** `settings resource docs`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | settings resource docs |
| orientee | Visible/conditional | settings resource docs |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Directories/About; writes are `settings resource docs`.
- Enforcement assessment: Edit client-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 28 — Helpful Tools

- **Route:** `HelpfulTools`
- **File:** `app/HelpfulToolsScreen.tsx`
- **Entry/Purpose:** Local calculators
- **Data read:** `local state`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Visible with local data | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Local calculators; writes are `none`.
- Enforcement assessment: No sensitive backend action. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 29 — Profile Group Detail

- **Route:** `ProfileGroupDetail`
- **File:** `app/ProfileGroupDetailScreen.tsx`
- **Entry/Purpose:** Notification setting/directories/admin groups
- **Data read:** `employees; settings`
- **Data written:** `notificationsEnabled; settings; imports`
- **Functions called:** `sendBroadcastNotification; importScheduleManually`
- **OS permissions:** None directly
- **Notifications:** N03; permission prompt
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | notificationsEnabled; settings; imports |
| orientee | Visible/conditional | notificationsEnabled; settings; imports |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Notification setting/directories/admin groups; writes are `notificationsEnabled; settings; imports`.
- Enforcement assessment: Group key checked client; callables vary. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 30 — Bookings Stack

- **Route:** `Bookings`
- **File:** `app/BookingsScreen.tsx`
- **Entry/Purpose:** Notification/stack alias
- **Data read:** `bookings; employees; settings`
- **Data written:** `bookings; notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N05-N08 destination
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | bookings; notifications |
| orientee | Visible/conditional | bookings; notifications |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Notification/stack alias; writes are `bookings; notifications`.
- Enforcement assessment: Route globally registered. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 31 — Events Stack

- **Route:** `Events`
- **File:** `app/EventsScreen.tsx`
- **Entry/Purpose:** N12 destination
- **Data read:** `shiftEvents; employees`
- **Data written:** `shiftEvents`
- **Functions called:** `event trigger`
- **OS permissions:** None directly
- **Notifications:** N12
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: N12 destination; writes are `shiftEvents`.
- Enforcement assessment: Client guard only for source write. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 32 — Dashboard Stack

- **Route:** `Dashboard`
- **File:** `app/OperationsDashboardScreen.tsx`
- **Entry/Purpose:** Dashboard stack alias
- **Data read:** `dashboard collections`
- **Data written:** `dashboard actions`
- **Functions called:** `sync/import callables`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Dashboard stack alias; writes are `dashboard actions`.
- Enforcement assessment: Global route; mixed enforcement. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 33 — Personnel File

- **Route:** `PersonnelFile`
- **File:** `app/PersonnelFileScreen.tsx`
- **Entry/Purpose:** Own compliance file
- **Data read:** `personnelFiles; settings`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Own compliance file; writes are `none`.
- Enforcement assessment: Self-only intent not represented in rules. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 34 — Staff Schedule Lookup

- **Route:** `StaffScheduleLookup`
- **File:** `app/StaffScheduleLookupScreen.tsx`
- **Entry/Purpose:** Search any staff schedule
- **Data read:** `employees; roster collections`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Search any staff schedule; writes are `none`.
- Enforcement assessment: ALLOWED_ROLES client gate; no rules scope. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 35 — Staff Personnel Files

- **Route:** `StaffPersonnelFileLookupScreen`
- **File:** `app/StaffPersonnelFileLookupScreen.tsx`
- **Entry/Purpose:** Search staff personnel files
- **Data read:** `personnelFiles; settings`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Search staff personnel files; writes are `none`.
- Enforcement assessment: Client role gate; no rules scope. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 36 — Staff Directory

- **Route:** `StaffDirectory`
- **File:** `app/StaffDirectoryScreen.tsx`
- **Entry/Purpose:** Staff contact/work profiles
- **Data read:** `employees/source profile`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Staff contact/work profiles; writes are `none`.
- Enforcement assessment: Client/service guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 37 — Orientee Directory

- **Route:** `OrienteeDirectory`
- **File:** `app/OrienteeDirectoryScreen.tsx`
- **Entry/Purpose:** Orientee profiles
- **Data read:** `orienteeDirectory; employees`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N13 context
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Orientee profiles; writes are `none`.
- Enforcement assessment: Client guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 38 — Respiratory Equipment

- **Route:** `RespiratoryEquipment`
- **File:** `app/RespiratoryEquipmentScreen.tsx`
- **Entry/Purpose:** Equipment scan/status operations
- **Data read:** `respiratoryDevices + lookup collections`
- **Data written:** `devices; logs`
- **Functions called:** `none`
- **OS permissions:** Camera where scanner is opened; vibration for scan feedback
- **Notifications:** In-app Alert only
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | devices; logs |
| orientee | Visible/conditional | devices; logs |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Equipment scan/status operations; writes are `devices; logs`.
- Enforcement assessment: Camera/vibration; role rules absent. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 39 — Respiratory Admin

- **Route:** `RespiratoryEquipmentAdmin`
- **File:** `app/RespiratoryEquipmentAdminScreen.tsx`
- **Entry/Purpose:** Equipment catalog/import/export/OCR
- **Data read:** `respiratory collections`
- **Data written:** `devices; logs; lookups`
- **Functions called:** `none`
- **OS permissions:** Camera where scanner is opened; vibration for scan feedback
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Equipment catalog/import/export/OCR; writes are `devices; logs; lookups`.
- Enforcement assessment: Camera + SAF export; backend rules broad. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 40 — Schedule Builder disabled

- **Route:** `ScheduleBuilder`
- **File:** `app/MobileSchedulingUnavailableScreen.tsx`
- **Entry/Purpose:** Prevent mobile scheduling operations
- **Data read:** `route user`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Prevent mobile scheduling operations; writes are `none`.
- Enforcement assessment: owner/operation -> Dashboard; others -> Home. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 41 — Scheduling Master Data disabled

- **Route:** `SchedulingMasterData`
- **File:** `app/MobileSchedulingUnavailableScreen.tsx`
- **Entry/Purpose:** Prevent mobile scheduling operations
- **Data read:** `route user`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Prevent mobile scheduling operations; writes are `none`.
- Enforcement assessment: Same redirect. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 42 — Scheduling Readiness disabled

- **Route:** `SchedulingEmployeeProfilesReadiness`
- **File:** `app/MobileSchedulingUnavailableScreen.tsx`
- **Entry/Purpose:** Prevent mobile scheduling operations
- **Data read:** `route user`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Prevent mobile scheduling operations; writes are `none`.
- Enforcement assessment: Same redirect. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 43 — Scheduling Profile Editor disabled

- **Route:** `SchedulingEmployeeProfileEditor`
- **File:** `app/MobileSchedulingUnavailableScreen.tsx`
- **Entry/Purpose:** Prevent mobile scheduling operations
- **Data read:** `route user`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Prevent mobile scheduling operations; writes are `none`.
- Enforcement assessment: Same redirect. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 44 — Scheduling Owner Workflow disabled

- **Route:** `SchedulingOwnerWorkflow`
- **File:** `app/MobileSchedulingUnavailableScreen.tsx`
- **Entry/Purpose:** Prevent mobile scheduling operations
- **Data read:** `route user`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | none |
| orientee | Visible/conditional | none |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Prevent mobile scheduling operations; writes are `none`.
- Enforcement assessment: Same redirect. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 45 — Swap Request

- **Route:** `SwapRequest`
- **File:** `app/SwapRequestScreen.tsx`
- **Entry/Purpose:** Propose swap
- **Data read:** `roster; employees; personnel restrictions`
- **Data written:** `swaps; notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N09
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | swaps; notifications |
| orientee | Visible/conditional | swaps; notifications |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Propose swap; writes are `swaps; notifications`.
- Enforcement assessment: Participant eligibility client-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 46 — Swap Inbox

- **Route:** `SwapInbox`
- **File:** `app/SwapInboxScreen.tsx`
- **Entry/Purpose:** Respond to swap
- **Data read:** `swaps; employee/on-call context`
- **Data written:** `swaps; notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N09/N10
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | swaps; notifications |
| orientee | Visible/conditional | swaps; notifications |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Respond to swap; writes are `swaps; notifications`.
- Enforcement assessment: User-ID filtering client/query only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 47 — Swap Approvals

- **Route:** `SwapApprovals`
- **File:** `app/SwapApprovalsScreen.tsx`
- **Entry/Purpose:** Final decision
- **Data read:** `swaps; onCallDaily; roster`
- **Data written:** `swaps; schedule data`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N11
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Final decision; writes are `swaps; schedule data`.
- Enforcement assessment: approvalMode client-derived; rules broad. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 48 — ScheduleBuilder source

- **Route:** `unregistered/replaced`
- **File:** `app/ScheduleBuilderScreen.tsx`
- **Entry/Purpose:** Historical builder source
- **Data read:** `not runtime`
- **Data written:** `not runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical builder source; writes are `not runtime`.
- Enforcement assessment: Dead/replaced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 49 — Scheduling Profile Editor source

- **Route:** `unregistered/replaced`
- **File:** `app/SchedulingEmployeeProfileEditorScreen.tsx`
- **Entry/Purpose:** Historical editor
- **Data read:** `not runtime`
- **Data written:** `not runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical editor; writes are `not runtime`.
- Enforcement assessment: Dead/replaced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 50 — Scheduling Readiness source

- **Route:** `unregistered/replaced`
- **File:** `app/SchedulingEmployeeProfilesReadinessScreen.tsx`
- **Entry/Purpose:** Historical readiness
- **Data read:** `not runtime`
- **Data written:** `not runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical readiness; writes are `not runtime`.
- Enforcement assessment: Dead/replaced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 51 — Scheduling Workbench

- **Route:** `unregistered`
- **File:** `app/SchedulingEngineWorkbenchScreen.tsx`
- **Entry/Purpose:** Unreferenced workbench
- **Data read:** `none runtime`
- **Data written:** `none runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Unreferenced workbench; writes are `none runtime`.
- Enforcement assessment: Orphan. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 52 — Scheduling Master Data source

- **Route:** `unregistered/replaced`
- **File:** `app/SchedulingMasterDataScreen.tsx`
- **Entry/Purpose:** Historical master data
- **Data read:** `not runtime`
- **Data written:** `not runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical master data; writes are `not runtime`.
- Enforcement assessment: Dead/replaced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 53 — Scheduling Owner Workflow source

- **Route:** `unregistered/replaced`
- **File:** `app/SchedulingOwnerWorkflowScreen.tsx`
- **Entry/Purpose:** Historical owner flow
- **Data read:** `not runtime`
- **Data written:** `not runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical owner flow; writes are `not runtime`.
- Enforcement assessment: Dead/replaced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 54 — Scheduling Profile Review Preview

- **Route:** `unregistered`
- **File:** `app/SchedulingProfileReviewPreviewScreen.tsx`
- **Entry/Purpose:** Docs/tests preview
- **Data read:** `local/test`
- **Data written:** `none runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Docs/tests preview; writes are `none runtime`.
- Enforcement assessment: Test-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 55 — Scheduling Profile Review

- **Route:** `unregistered`
- **File:** `app/SchedulingProfileReviewScreen.tsx`
- **Entry/Purpose:** Historical review
- **Data read:** `not runtime`
- **Data written:** `none runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Historical review; writes are `none runtime`.
- Enforcement assessment: Orphan. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 56 — Scheduling Run Preview

- **Route:** `unregistered`
- **File:** `app/SchedulingRunPreviewScreen.tsx`
- **Entry/Purpose:** Test-only preview
- **Data read:** `local/test`
- **Data written:** `none runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Test-only preview; writes are `none runtime`.
- Enforcement assessment: Test-only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 57 — Vacation Approvals

- **Route:** `unregistered`
- **File:** `app/VacationApprovalsScreen.tsx`
- **Entry/Purpose:** Obsolete approval screen
- **Data read:** `none runtime`
- **Data written:** `none runtime`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | No | Operation scope intended |
| owner | No | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Obsolete approval screen; writes are `none runtime`.
- Enforcement assessment: Orphan. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 58 — Force Update Gate

- **Route:** `embedded`
- **File:** `App.tsx`
- **Entry/Purpose:** Minimum app-version block
- **Data read:** `settings/appVersionControl`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Minimum app-version block; writes are `none`.
- Enforcement assessment: Needs runtime config verification. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 59 — Global App Alert

- **Route:** `embedded modal`
- **File:** `app/AppAlert.tsx`
- **Entry/Purpose:** Operational modal feedback
- **Data read:** `local state`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** Not push
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Operational modal feedback; writes are `none`.
- Enforcement assessment: Replaces Alert.alert. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 60 — Roster Import

- **Route:** `embedded modal`
- **File:** `app/components/RosterImport.tsx`
- **Entry/Purpose:** Manual/OneDrive roster sync
- **Data read:** `settings/sync events`
- **Data written:** `roster writes via functions`
- **Functions called:** `requestOneDriveScheduleSync; importScheduleManually`
- **OS permissions:** None directly
- **Notifications:** N15 hidden
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Manual/OneDrive roster sync; writes are `roster writes via functions`.
- Enforcement assessment: Server roles on callables. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 61 — Equipment Plate Scanner

- **Route:** `embedded modal`
- **File:** `app/components/EquipmentPlateScannerModal.tsx`
- **Entry/Purpose:** Camera/OCR review
- **Data read:** `camera/local OCR`
- **Data written:** `returns fields`
- **Functions called:** `none`
- **OS permissions:** Camera where scanner is opened; vibration for scan feedback
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | returns fields |
| orientee | Visible/conditional | returns fields |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Camera/OCR review; writes are `returns fields`.
- Enforcement assessment: Camera permission; denied fallback. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 62 — Official Schedule Export

- **Route:** `embedded modal`
- **File:** `app/OfficialScheduleExportModal.tsx`
- **Entry/Purpose:** Export loaded schedule
- **Data read:** `loaded coverage`
- **Data written:** `local file/share`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Export loaded schedule; writes are `local file/share`.
- Enforcement assessment: Parent guard only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 63 — Booking Editor

- **Route:** `embedded modal`
- **File:** `app/BookingsScreen.tsx`
- **Entry/Purpose:** Edit booking segments
- **Data read:** `bookings/settings`
- **Data written:** `bookings/notifications`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N05-N08
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | bookings/notifications |
| orientee | Visible/conditional | bookings/notifications |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Edit booking segments; writes are `bookings/notifications`.
- Enforcement assessment: Parent/client guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 64 — Event Create/Edit

- **Route:** `embedded modal`
- **File:** `app/EventsScreen.tsx`
- **Entry/Purpose:** Edit shift event
- **Data read:** `employees/coverage/event`
- **Data written:** `shiftEvents`
- **Functions called:** `event trigger`
- **OS permissions:** None directly
- **Notifications:** N12
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Edit shift event; writes are `shiftEvents`.
- Enforcement assessment: Parent/client guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 65 — Dashboard Coverage Detail

- **Route:** `embedded modal`
- **File:** `app/OperationsDashboardScreen.tsx`
- **Entry/Purpose:** Inspect coverage
- **Data read:** `loaded dashboard state`
- **Data written:** `none`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** None
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Inspect coverage; writes are `none`.
- Enforcement assessment: Parent guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 66 — Dashboard Education

- **Route:** `embedded modal`
- **File:** `app/OperationsDashboardScreen.tsx`
- **Entry/Purpose:** Inspect orientee matching
- **Data read:** `coverage; employees; assignments`
- **Data written:** `conditional assignments`
- **Functions called:** `none`
- **OS permissions:** None directly
- **Notifications:** N13 indirect
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Inspect orientee matching; writes are `conditional assignments`.
- Enforcement assessment: Parent guard. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 67 — Change Trainer/Manual Assignment

- **Route:** `embedded modal`
- **File:** `app/OperationsDashboardScreen.tsx`
- **Entry/Purpose:** Assign trainer
- **Data read:** `employees; assignments`
- **Data written:** `orienteeManualAssignments`
- **Functions called:** `trainer trigger`
- **OS permissions:** None directly
- **Notifications:** N13
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Assign trainer; writes are `orienteeManualAssignments`.
- Enforcement assessment: Source write not role-enforced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 68 — Equipment Status Sheets

- **Route:** `embedded sheets`
- **File:** `app/RespiratoryEquipmentScreen.tsx`
- **Entry/Purpose:** Complete equipment operation
- **Data read:** `device/lookups`
- **Data written:** `device/log`
- **Functions called:** `none`
- **OS permissions:** Camera where scanner is opened; vibration for scan feedback
- **Notifications:** In-app Alert
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Visible/conditional | device/log |
| orientee | Visible/conditional | device/log |
| supervisor | Visible/conditional | Scope is client/query-defined |
| line_manager | Visible/conditional | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Complete equipment operation; writes are `device/log`.
- Enforcement assessment: Client role only. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.

### 69 — Access/Role Confirmation Dialogs

- **Route:** `embedded dialogs`
- **File:** `EmployeeManagement/AccessRequests`
- **Entry/Purpose:** Confirm destructive actions
- **Data read:** `employee/request`
- **Data written:** `callables + direct fields`
- **Functions called:** `review/delete/reset callables`
- **OS permissions:** None directly
- **Notifications:** N02
- **Back/session:** React Navigation back unless a startup/redirect gate; logout resets to `Login`; no deep-link config exists.

#### What each user level sees

| User level/state | Visibility/direct navigation | Data/actions |
|---|---|---|
| signed_out / unknown / unactivated / pending / rejected | No normal entry | None |
| employee | Hidden entry; global route may still exist | No intended action |
| orientee | Hidden or redirected | None intended |
| supervisor | Hidden entry | Scope is client/query-defined |
| line_manager | Hidden entry | Team/role scope intended |
| operation | Visible or direct-route conditional | Operation scope intended |
| owner | Visible or direct-route conditional | Owner scope intended |
| demo | Usually no backend action | No trusted backend identity |
| pre-start / expired / manually disabled / accessApproved:false | No normal app access | Must remain blocked before data/action |
| must_change_password / policy_pending | Forced gate only until completed | No module action before gate |

#### Actions and permissions inside the page

- Intended actions/data: Confirm destructive actions; writes are `callables + direct fields`.
- Enforcement assessment: Callable operations owner-enforced. Because `firestore.rules:4-6` grants every authenticated user global read/write, any client-only role or record-scope check is **not backend protection**.
- Full 19-state, per-action columns are in `DutySync-screen-role-permission-matrix.csv`.


## 6. كتالوج التنبيهات الكامل

| ID | Notification | Source/trigger | Recipient | Destination | Dedupe |
|---|---|---|---|---|---|
| N00 | Generic delivery pipeline | sendPushOnNotificationCreated | userId/employeeId from created notification | client payload routing | source-dependent |
| N01 | New Access Request | submitAccessRequest | role==owner | Alerts/default request branch | 30-minute content dedupe |
| N02 | Access Request Decision | reviewAccessRequest | target employee | Alerts/RequestsTab | 30-minute helper |
| N03 | Broadcast | sendBroadcastNotification | isActive + selected role scope | Alerts | none |
| N04 | Request Decision | Requests/OperationsPortal client | request owner | Alerts/RequestsTab | none |
| N05-N08 | Booking lifecycle | Bookings/OperationsPortal client | booking employee | Bookings | none |
| N09 | New Swap | SwapRequest client | selected colleague | SwapInbox | none |
| N10 | Swap Pending Approval | SwapInbox client | operation/on-call | SwapApprovals | none |
| N11 | Swap Final Decision | SwapApprovals/Portal client | both employees | SwapInbox | none |
| N12 | Shift Event | syncEventNotificationsOnWrite | employee or line manager | Events | deterministic ID |
| N13 | Trainer Updated | notifyOrienteeTrainerAssignmentChanged | orientee | Alerts intended | deterministic hash |
| N14 | Orientee Matching Review | dailyOrienteeEducationMatchingReminder | 9D roster staff | Alerts/default | date-recipient ID |
| N15 | Schedule Sync Failure | sync helpers | sync owner | hidden/no push | 15-minute dedupe |
| N16 | Upcoming Shift Reminder | shiftReminder | current device user | launcher | disabled |
| N17 | Daily Event Follow-up | dailyEventFollowUpReminders | none; disabled | none | disabled |

التفاصيل الدقيقة للعنوان/body/payload والقراءات والكتابات وحالة cleanup موجودة في `DutySync-notification-catalog.csv`.

**Foreground:** `Notifications.setNotificationHandler` يفعّل banner/list/sound ويعطل badge.

**Background:** يعتمد على نظام التشغيل وExpo Push.

**Terminated:** غير مكتمل لأن last response لا يُقرأ.

**In-app:** `Alerts` وunread counts؛ لا يوجد toast push مستقل. `AppAlert` feedback تشغيلي وليس push.

**Email:** Firebase Auth reset فقط؛ لا توجد منظومة بريد تشغيلية أخرى.
**Language:** النصوص ثابتة بالإنجليزية أو مبنية ديناميكيًا من أسماء/تواريخ.

## 7. توزيع التنبيهات حسب مستوى المستخدم

| Notification | employee | orientee | supervisor | line_manager | operation | owner | disabled/expired |
|---|---|---|---|---|---|---|---|
| N01 access submitted | No | No | No | No | No | Receives by role query | Intended no, but owner query lacks filter |
| N02 access decision | Conditional target | Conditional target | Conditional target | Conditional target | Conditional target | Conditional target | Possible if matched/token remains |
| N03 broadcast | Conditional scope | Conditional all | Conditional | Conditional | Conditional | Conditional | Intended no; incomplete filter |
| N04 request decision | Conditional requester | No normal request flow | Conditional requester | Conditional requester | Conditional requester | Conditional requester | Possible |
| N05-N08 booking | Conditional employee | No normal flow | Conditional | Conditional | Conditional | Conditional | Possible |
| N09 swap request | Conditional recipient | No normal flow | Conditional | Conditional | Conditional | Conditional | Possible |
| N10 pending approval | No | No | No unless on-call | No unless on-call | Receives | Receives | Possible |
| N11 final swap | Conditional participant | No normal flow | Conditional participant | Conditional participant | Conditional participant | Conditional participant | Possible |
| N12 event | Conditional | Conditional employee | Conditional | Conditional manager | Conditional employee | Conditional employee | Possible |
| N13 trainer update | No | Receives, destination broken | No | No | No | No | Possible |
| N14 education review | Only if 9D roster | Only if 9D roster | Only if 9D roster | Only if 9D roster | Only if 9D roster | Only if 9D roster | Possible |
| N15 sync failure | No visible alert | No | No | No | Configured owner only | Configured owner | Hidden |
| N16 local shift | Disabled | Disabled | Disabled | Disabled | Disabled | Disabled | Disabled |
| N17 daily event follow-up | Disabled | Disabled | Disabled | Disabled | Disabled | Disabled | Disabled |

**Reverse view:**

- **employee:** personal request/booking/swap/event/broadcast، Alerts وbadge.
- **orientee:** trainer update and possible event/broadcast records، لكن MainTabs يعطل notification hook/Alerts.
- **supervisor:** personal notifications + management/event contexts، ولا يحصل على N10 إلا كـ on-call.
- **line_manager:** personal + absence/team event + staff tools.
- **operation:** operational swap queue، personal workflows، broadcast scope إذا اختير.
- **owner:** N01 access queue، operational flows، broadcasts، hidden sync owner records.
- **blocked/expired:** يجب ألا يستقبل، لكن delivery trigger لا يطبق effective access الكامل.

## 8. دورة حياة صلاحية التنبيهات والتوكن

1. لا يُطلب الإذن عند أول launch signed-out.
2. بعد login أو activation الناجح يستدعي التطبيق `registerForPushNotifications`.
3. `getPermissionsAsync` ثم `requestPermissionsAsync` مباشرة إذا لم تكن granted.
4. `getExpoPushTokenAsync` يستخدم `projectId` إن توفر.
5. التوكن يخزن scalar في `employees/{doc}.pushToken` مع `pushTokenUpdatedAt` ISO؛ لا device/platform record.
6. `notificationsEnabled` يضبط افتراضيًا true فقط إذا كان undefined.
7. التفعيل من Profile يكتب setting ثم يعيد التسجيل.
8. logout يزيل Auth/AsyncStorage فقط ولا يفصل التوكن.
9. لا توجد token refresh listener، multi-device collection، duplicate-token ownership check، أو invalid-token cleanup.
10. `sendPushOnNotificationCreated` يقرأ employee، يفحص `notificationsEnabled !== false` والتوكن فقط.
11. account deletion/reset/import لا يثبت cleanup شامل للتوكن.
12. Firestore rule العامة تجعل التوكن readable/writable لأي authenticated user.

## 9. فتح التنبيه والتنقل للصفحات

| Notification | Payload route/type | Actual destination | Required role | Guard | Fallback |
|---|---|---|---|---|---|
| request/default | type=request | Alerts -> MainTabs/RequestsTab | non-orientee normal flow | Client only | RequestsTab |
| booking | type=booking | Alerts -> Bookings | non-orientee normal flow | Client only | Alerts |
| event | type=event | Alerts -> Events | management intended | Screen client guard | Alerts |
| swap | type=swap + status | SwapApprovals for operation/on-call; else SwapInbox | Conditional | Client role/status/on-call | Inbox |
| access_request | type=access_request | No dedicated branch; generic request fallback | owner intended | Missing mapping | RequestsTab |
| trainer update | orientee_trainer_update | Alerts intended | orientee | Hook disabled for orientee | Tap may be lost |
| broadcast | broadcast | Alerts | active user | No entity role needed | Alerts |
| terminated response | any | Not statically handled | any | Missing last-response read | Unclear |

Signed-out tap has no installed MainTabs listener. Different-account safety is weak because token ownership remains on old employee doc. Old/deleted entities are not systematically checked before navigation. Duplicate response IDs are suppressed only in-memory for the active listener session.

## 10. صلاحيات نظام التشغيل

| Permission/capability | Platform | Why | First request/config | Required | Denied/recovery |
|---|---|---|---|---|---|
| Notifications authorization | iOS | Push alerts after login/activation | app/usePushNotifications.ts:28-48 | Optional | No rationale; no Settings recovery |
| POST_NOTIFICATIONS | Android 13+ | Push alerts | expo-notifications plugin/runtime | Optional | Not visible in tracked AndroidManifest; verify built release |
| CAMERA | Android | Barcode/OCR scanner | Respiratory screens/modal | Optional per scanner | Manual entry fallback |
| NSCameraUsageDescription | iOS | Asset tag scan | app.json:23 | Optional per scanner | Exact string: DutySync uses the camera to scan respiratory equipment asset tags. |
| INTERNET | Android | Firebase/API/network | AndroidManifest:3 | Required | No prompt |
| VIBRATE | Android | Notification/scanner haptics | app.json; AndroidManifest | Optional capability | No prompt |
| RECEIVE_BOOT_COMPLETED | Android | Scheduled notification infrastructure | app.json/manifest | Plugin capability | No prompt |
| remote-notification background mode | iOS | Background remote notification capability | app.json:24 | Capability | No prompt |
| AD_ID | Android | Google Mobile Ads | app.json/manifest | Advertising capability | No runtime prompt |
| READ_EXTERNAL_STORAGE | Android | No matching runtime use found | AndroidManifest:4 | Unclear/unnecessary | Needs release manifest verification |
| WRITE_EXTERNAL_STORAGE | Android | No matching runtime use; SAF used for export | AndroidManifest:9 | Unclear/unnecessary | Needs removal/verification |
| RECORD_AUDIO | Android | No microphone feature found | AndroidManifest:6 | Unnecessary | Privacy finding |
| SYSTEM_ALERT_WINDOW | Android | No product feature found | AndroidManifest:7 | Unclear/dev-related | Verify release manifest |

لم يُعثر على runtime requests لـ location, contacts, calendar, Bluetooth, biometrics, photo library, microphone أو tracking transparency. `StorageAccessFramework.requestDirectoryPermissionsAsync` هو document-tree picker وليس broad storage runtime prompt. يجب فحص manifest الناتج من build للتأكد من `POST_NOTIFICATIONS` وإزالة permissions الموروثة.

## 11. قراءات وكتابات ومستمعو Firestore

- `useNotifications` يبني primary/secondary queries لكل من `userId` و`employeeId`، حتى 4 listeners لكل hook. وجوده في MainTabs وHome قد يصل إلى 8 listeners، ثم Alerts ينفذ 4 one-shot queries عند mount/focus.
- token registration: employee read + merge update عند login/activation/enable.
- generic push trigger: notification trigger event + employee read + Expo HTTP؛ summary transaction/write.
- broadcast: employees collection query + notification write لكل recipient + broadcast record؛ لا batch idempotency.
- access request: owner role query + dedupe query + notification per owner.
- event: shiftEvent trigger + recipient lookups + deterministic notification write.
- daily education: coverage query/fallback docs + employee lookups + notification set لكل recipient.
- client workflows: كل approval/booking/swap ينفذ direct updates + one or more notification writes، ثم generic trigger يرسل push.
- لا تُقدّر فاتورة رقمية؛ الأنماط المؤكدة فقط. المخاطر الأعلى: duplicate listeners، per-recipient writes، وعدم cleanup للتوكنات غير الصالحة.

**Collections:** auth/access/notifications، requests/bookings/swaps/events، roster/dashboard/sync/personnel، respiratory equipment، و15 scheduling collection names. المسارات scheduling المسجلة على الهاتف تعيد التوجيه ولا تحمل شاشاتها التاريخية.

## 12. الحماية الفعلية مقابل إخفاء الواجهة

| Area | UI/client | Function | Firestore Rules | Result |
|---|---|---|---|---|
| Owner callables | Owner buttons/screens | `assertOwner` | Global auth write | Callable server-enforced، لكن role source نفسه قابل للتغيير |
| Roster import | Operation/Owner | `assertRosterUploader` | Global auth write | Callable جيد نسبيًا؛ direct collections still exposed |
| Access review | Owner | `assertOwner` | Global auth write | Callable enforced؛ direct accessRequests/employees bypass possible |
| mark read | Own Alerts | caller/notification ownership | Global auth write | Function enforced؛ fallback direct write ضعيف |
| Requests/bookings/swaps | Role/scope client checks | غالبًا لا Function | Global auth write | UI-only / not enforced |
| Reports/directories/personnel | Hidden by role | no server | Global auth read | Confidential read not enforced |
| Equipment | Orientee read-only; admin UI | no server | Global auth write | Role restriction not enforced |
| Push creation | Owner/client workflows | trigger sends created notification | Any auth may create notification | Notification impersonation possible |

## 13. مشاكل الأمان والخصوصية

| Finding | Severity | Summary |
|---|---|---|
| F-001 | Critical | firestore.rules يسمح لكل مستخدم موثّق بقراءة وكتابة جميع المستندات. |
| F-002 | Critical | يمكن تعديل role/حقول الوصول وإنشاء notifications مباشرة، ثم يثق assertOwner في role داخل employees. |
| F-003 | High | pushToken موجود على employees ومكشوف/قابل للتغيير تحت القاعدة العامة. |
| F-004 | High | logout لا يفصل التوكن عن الحساب، ما يخلق خطر جهاز مشترك. |
| F-005 | High | sendPushOnNotificationCreated لا يفحص الانتهاء الديناميكي أو manual/access blocks. |
| F-006 | High | الاعتمادات التشغيلية وتغييرات الجدول تتم في مسارات client direct-write. |
| F-007 | High | Android manifest يتضمن RECORD_AUDIO وstorage وSYSTEM_ALERT_WINDOW بلا استخدام مطابق. |
| F-008 | High | N13 يصل إلى orientee بينما Alerts/response hook معطلان له. |
| F-009 | Medium | لا يوجد cold-start getLastNotificationResponseAsync. |
| F-010 | Medium | التوكن مفرد ولا يوجد multi-device/rotation lifecycle. |
| F-011 | Medium | Expo ticket errors وDeviceNotRegistered غير معالجين. |
| F-012 | Medium | useNotifications مكرر بين MainTabs وHome. |
| F-013 | Medium | Alerts يكتب مباشرة عند فشل markNotificationRead. |
| F-014 | Medium | استعلام owner عند access request لا يطبق effective access كاملًا. |
| F-015 | Medium | broadcast يكتفي بـ isActive ولا يفحص manual/access/source expiry. |
| F-016 | Medium | طلب الإذن بلا rationale أو Open Settings recovery. |
| F-017 | Medium | access_request لا يفتح AccessRequests. |
| F-018 | Medium | عدة routes تثق في route.params.user. |
| F-024 | Medium | App.tsx يحتفظ بالمستخدم المخبأ إذا فشلت إعادة التحقق. |
| F-019 | Low | وصف setting يقول device بينما الحقل account-wide. |
| F-020 | Low | لا توجد دورة badge نظامية. |
| F-021 | Low | shiftReminder معطل لكنه باقٍ. |
| F-022 | Low | app/sendPush.ts مكرر وغير مستورد. |
| F-023 | Low | normalizers للأدوار غير موحدة. |

النصوص قد تعرض أسماء الموظفين، تواريخ المناوبات، الغياب/الإجازة، trainer/area/shift، وبيانات تشغيلية على lock screen. لا تُطبع push tokens صراحة في المسارات المدققة، لكن التوكن نفسه محفوظ داخل employee document المتاح لكل authenticated user. تفاصيل الأدلة والإصلاح ونوع النشر في `DutySync-audit-findings.csv`.

## 14. مشاكل تجربة المستخدم والاتساق

- prompt التنبيهات يأتي بعد login/activation بلا شرح مسبق.
- لا يوجد `Linking.openSettings` عند denial دائم.
- النص يقول “Enabled on this device” بينما setting account-wide.
- orientee receives N13 but cannot use Alerts/tap flow.
- access request opens generic Requests بدل AccessRequests.
- badge النظامي غير مربوط بـ `notificationSummaries`.
- foreground قد يعرض system banner بينما الصفحة نفسها تتحدث realtime، من دون dedupe presentation policy.
- أدوار `admin/ops/manager` تُطبع في helper، لكن services أخرى تستخدم alias sets مختلفة.
- رسائل pre-start وexpired/manual block مميزة في access helper، لكن boot failure قد يحتفظ بكاش قديم بدل شرح واضح.
- restricted direct entry لا يعيد دائمًا إلى safe screen؛ بعض الشاشات تعرض بيانات قبل/بدون guard.

## 15. خطة الإصلاح المقترحة

### P0 — Critical security or data exposure

1. استبدال `firestore.rules` بـ deny-by-default وقواعد collection/field/self/team. الملفات: `firestore.rules` وخدمات app المتأثرة. **Rules deploy: نعم؛ Functions: محتمل؛ native: لا؛ migration: محتمل؛ Large.**
2. حماية `employees.role/authUid/access fields/pushToken` ومنع client create لـ `notifications`. الملفات: rules، `functions/index.js`، notification/access services. **Rules + Functions + OTA؛ migration للتوكنات محتملة؛ Large.**
3. نقل approvals/schedule mutations الحساسة إلى Functions. الملفات: Requests/Bookings/Swaps/OperationsPortal/Equipment services. **Functions + Rules + OTA؛ Medium/Large.**

### P1 — Authorization and notification correctness

1. eligibility server helper ديناميكي قبل push/broadcast/access recipients. `functions/index.js`, `functions/employeeIdentity.js`. **Functions deploy؛ Small/Medium.**
2. per-device token ownership + logout revoke + invalid cleanup. `usePushNotifications.ts`, `ProfileScreen.tsx`, Functions/rules. **OTA + Functions + Rules + migration؛ Large.**
3. guarded route resolver مع cold-start response وentity/role checks. `usePushNotifications.ts`, `AlertsScreen.tsx`, `App.tsx`. **OTA؛ Medium.**
4. معالجة orientee destination و`access_request` route. **OTA؛ Small.**
5. fail-safe cached revalidation للوظائف privileged. `App.tsx`. **OTA؛ Medium.**

### P2 — Notification UX and reliability

1. rationale + denied/permanently-denied Settings recovery. **OTA؛ Small.**
2. Expo tickets/receipts وDeviceNotRegistered. **Functions؛ Medium.**
3. تعريف account-wide مقابل device-wide setting. **OTA أو migration حسب القرار؛ Small/Medium.**
4. سياسة lock-screen privacy/badge/foreground dedupe. **OTA + Functions؛ Medium.**

### P3 — Cleanup and optimization

1. توحيد notification subscription وإزالة listeners المكررة. **OTA؛ Medium.**
2. حسم/حذف `shiftReminder.ts` و`sendPush.ts` بعد اختبار references. **OTA؛ Small.**
3. توحيد role normalizer. **OTA + Functions alignment؛ Medium.**
4. إزالة Android permissions غير المستخدمة من config/plugin source والتحقق من release manifest. **Native build؛ Small/Medium.**

## 16. الاختبارات اليدوية المطلوبة

| Scenario | User level | Action | Expected screen | Expected data | Expected notification | Expected denial | Backend result |
|---|---|---|---|---|---|---|---|
| Clean launch | signed_out | Open app | Force-update/onboarding/login as applicable | No private data | None | No | No Firestore writes |
| Login allowed | employee | Sign in | MainTabs | Own scope | Token prompt once | No | Auth + employee read |
| Login denied | manual/expired | Sign in | Login denial | None | None | Specific reason | No app data |
| Activation | unactivated | Activate matching identity | MainTabs or forced gate | Own record | Token prompt | Validation error if invalid | Callable |
| Permission allowed | active | Accept notification prompt | Current screen | Token stored | Future push | None | employees token write |
| Permission denied | active | Deny prompt | App remains usable | No token | None | Clear explanation expected | No token write |
| Permission permanently denied | active | Enable from Profile | Profile notification setting | No token | None | Open Settings expected | No backend write claiming enabled |
| Logout | active | Logout | Login | No private data | Old account must stop receiving | None | Token detach expected |
| Account switch | two users | Login B after A | B MainTabs | B data only | Only B notifications | None | Token ownership transferred |
| Disable while logged in | active then disabled | Refocus/relaunch | Safe login/blocked | No privileged data | No push | Disabled reason | Server denies |
| Orientee pre-start | orientee | Login before start | Login denial | None | No push | Pre-start message | Dynamic date |
| Orientee start day | orientee | Login on start | Reduced MainTabs | Own data | Eligible | None | Dynamic date |
| Orientee finish day | orientee | Login on finish | Reduced MainTabs | Own data | Eligible | None | Dynamic date inclusive |
| Orientee after finish | orientee | Login next day | Login denial | None | No push | Expired message | Dynamic date |
| Staff last day | employee | Login on Last Working Date | MainTabs | Own data | Eligible | None | Dynamic date inclusive |
| Staff after last day | employee | Login next day | Login denial | None | No push | Expired message | Dynamic date |
| Foreground push | active | Receive N04/N12 | Current screen + banner | No route change | Banner+sound | None | Notification record exists |
| Background push | active | Tap push | Mapped route | Authorized entity only | System notification | Safe fallback | No unauthorized query |
| Terminated tap | active | Tap from killed app | Mapped route after auth ready | Authorized entity | System notification | Safe fallback | Last response consumed once |
| Unauthorized target | employee | Tap owner payload | Safe Alerts/Home | No owner data | No duplicate | Access restricted | Backend denies |
| Deleted target | active | Tap old notification | Alerts with unavailable state | No stale entity | No new push | Record unavailable | No write except read |
| Duplicate event | active | Replay trigger | Single alert | One entity | One push | None | Idempotency key |
| Invalid token | active | Push trigger | No client screen | N/A | No delivery | N/A | Token marked invalid |
| Multiple devices | active | Register two devices | Both scoped sessions | Own data | Policy-defined delivery | None | Separate device docs |
| Camera denied | equipment editor | Open scanner and deny | Manual entry fallback | No camera frame | None | Clear recovery | No device write |
| Direct restricted route | employee | navigate Reports/SwapApprovals | Safe denial | No restricted data | None | Access restricted | Rules deny |
| Notification bypass | employee/orientee | Craft payload route | Safe destination | No unauthorized data | None | Access restricted | Backend denies |
| Network unavailable | active | Open app/receive token flow offline | Explicit stale/offline state | Cached self data only | No false success | Retry message | No duplicate writes |

يضاف حقل **Pass/Fail** عند التنفيذ الفعلي على Android/iOS، وعلى foreground/background/terminated لكل منصة.

## 17. النقاط غير المؤكدة

- manifest النهائي الناتج من EAS، خصوصًا `POST_NOTIFICATIONS` وpermissions الموروثة.
- APNs/FCM/Expo project credentials والقنوات الفعلية على جهاز.
- Expo ticket receipts وسلوك OEM battery restrictions.
- محتوى Firestore production الفعلي: duplicate tokens، stale roles، expired recipients.
- deep links الخارجية: لا config في الكود، لكن Universal/App Links native قد تحتاج فحص build artifact.
- سلوك multiple devices/account switching في الإنتاج.
- هل `SYSTEM_ALERT_WINDOW` وstorage/microphone تزال من release variant.
- أي Functions منشورة حاليًا مقارنة بـ HEAD؛ لم يُجر deploy/list production.
- runtime behavior على web مقابل native لبعض routes/modals.

## 18. الخلاصة

التدقيق مكتمل على الحالة الثابتة الحالية. Navigation والواجهات توضح intent معقولًا للأدوار، وبعض callables الحساسة تستخدم `assertOwner` أو `assertRosterUploader`. لكن التطبيق غير جاهز أمنيًا كفصل صلاحيات production طالما `firestore.rules` تسمح لأي authenticated user بقراءة وكتابة كل شيء. هذا يجعل معظم UI/client guards غير ملزمة ويضاعف مخاطر role escalation، البيانات الحساسة، وإنشاء التنبيهات. لم يُطبق أي إصلاح في هذا التدقيق.
