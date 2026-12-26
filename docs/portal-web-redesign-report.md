# DutySync Operational Portal Web Redesign Report

## 1. Starting Branch and Commit

- Repository: `C:\projects\DutySync`
- Starting branch: the existing portal implementation branch, isolated to `codex/portal-web-redesign`
- Starting commit: `84f2069e108c752f01d4cc81f0e5b61f478fc0ff`
- Final source commit before deployment: `66d9dd7`

## 2. Safety Tag

- `pre-portal-web-redesign-20260803-165105`

## 3. Files Changed

Shared files were changed only where the web presentation needed an explicit route boundary: `App.tsx`, the canonical operational screens registered by the portal, and the existing native `LoginScreen.tsx`. Portal-only implementation is isolated under `app/portal/**`, `app/LoginScreen.web.tsx`, `app/AppAlert.web.tsx`, `app/DutySyncAdBanner.web.tsx`, and `app/appControl/AppControlScreen.web.tsx`. Focused smoke tests were updated under `scripts/**`.

## 4. New Files

- `app/AppAlert.web.tsx`
- `app/LoginScreen.web.tsx`
- `app/appControl/AppControlScreen.web.tsx`
- `app/auth/loginRouting.ts`
- `app/auth/useLoginController.ts`
- `app/portal/PortalPresentationContext.tsx`
- `app/portal/modules/PortalOperationalModule.web.tsx`
- `app/portal/modules/PortalResourcesLanding.tsx`
- `app/portal/modules/portalOperationalContracts.tsx`
- `app/portal/portalModuleComponentCache.ts`
- `app/portal/ui/PortalPrimitives.tsx`
- `app/portal/ui/portalTheme.ts`
- `scripts/portal-web-redesign-smoke.ts`
- `docs/portal-web-redesign-report.md`

## 5. Protected Files Confirmed Unchanged

SHA-256 values match the pre-edit baseline for `firestore.rules`, `firestore.indexes.json`, `app.json`, `eas.json`, `package.json`, `package-lock.json`, `firebase.json`, `.firebaserc`, and `firebase.portal.json`. There is zero branch diff in those files, `functions/**`, `ios/**`, or `android/**`.

## 6. Portal Component Architecture

`OperationsPortalScreen.web.tsx` owns the authorization boundary, stable sidebar/header shell, responsive navigation, and route outlet. `portalModuleComponentCache.ts` creates one lazy component per registry entry outside render. Operational modules flow through `PortalOperationalModule.web.tsx`, then through `portalOperationalContracts.tsx` to the existing production screen and service logic.

## 7. Design Tokens

`portalTheme.ts` defines the approved navy, coral, cream, text, muted, success, warning, and danger palette plus spacing, radius, typography, border, focus, motion, density, z-index, shadow, and viewport tokens. `PortalPrimitives.tsx` provides consistent buttons, cards, fields, badges, tabs, toolbars, empty states, error states, and loading surfaces without a new dependency.

## 8. Login Redesign

The web login uses a desktop split presentation and a single-column narrow presentation. Authentication remains in `useLoginController.ts`; employee lookup remains one bounded exact query with `limit(1)`. Owner, Operation, and Line Manager route to the portal on web; native destinations remain unchanged. The 390px correction keeps the compact shell in a full-width column with safe margins.

## 9. Alert and Dialog Redesign

`AppAlert.web.tsx` provides a responsive `alertdialog`, safe Escape behavior, focus entry/trapping, focus return, and explicit primary/secondary/destructive actions. Mobile alert behavior is unchanged. Interactive review confirmed close behavior leaves no blocking overlay.

## 10. Sidebar and Header Redesign

The sidebar is registry- and capability-driven, grouped into Operations, People, Services, and Owner. Wide layouts use persistent/collapsible navigation; narrow layouts use one drawer with a single overlay and close control. Search, drawer, collapse, and account menu state remain shell-local and do not remount the active module. The header displays breadcrumb, page title, role/scope, and account menu without adding a notification read.

## 11. Dashboard Redesign

The production Dashboard remains the data source and workflow. The portal adapter supplies `presentation: 'web'`, suppressing only the duplicate mobile header and Safe Area edges. Coverage, Load Stats, Education, supervisors, clinic context, refresh, and modal behavior are unchanged. The existing legacy native update gate now returns before its Firestore read on web, preventing a false web update block and removing one legacy web startup read.

## 12. Module Adapters Completed

Canonical production adapters are registered for Dashboard, Requests, Bookings, Swaps, Staff, Schedules, Events, Educational Activities, Alerts, Access Requests, and Reports. Resources now opens a web landing page for Resource Tables, Respiratory Equipment, and Helpful Tools. Each operational screen recognizes only the portal `presentation: 'web'` route value to suppress its inner mobile header.

## 13. App Control Redesign

The web App Control provides Overview, Release Policy, Announcements, Known Releases, and History. It reuses the production `appControlService` functions, confirmation phrase, enums, draft/publish/rollback contracts, and stale-response protection. The release form has a differentiated sticky action bar; announcements use list/editor/live-preview columns on wide screens.

## 14. Field Parity Matrix

| Area | Source of truth | Web handling | Result |
| --- | --- | --- | --- |
| Login identity | Shared login controller | Same normalization and bounded employee query | Equivalent |
| Requests/Bookings/Swaps | Canonical screens and services | Presentation adapter only | Equivalent |
| Events/Education | Canonical validators and services | Presentation adapter only | Equivalent |
| Employee IDs | Existing canonical string helpers | No parsing or numeric conversion added | Leading zeros preserved |
| App versions/runtime/update IDs | App Control service contracts | String fields retained | Equivalent |
| Android build/versionCode | App Control service contracts | Numeric input normalization retained | Equivalent |
| Announcements | Existing advertisement schema | All existing arrays, booleans, dates, URLs, and revisions mapped | Equivalent |

## 15. Date and Time Handling

No date key, Riyadh calendar helper, operational service date, serializer, or timezone conversion was changed. App Control date-time fields continue using the existing canonical service mapping.

## 16. Employee ID Handling

Employee identity remains string-based. Login assigns the existing canonical ID to both `employeeId` and `employeeIdNormalized`; no `Number`, `parseInt`, or document-ID migration was introduced.

## 17. Enum and Status Handling

Portal presentations consume existing role, status, event, educational, release-policy, and announcement values. No new backend enum or status transition was introduced.

## 18. Payload Round-Trip Results

App Control smoke coverage verifies draft, validation, preview, publish, rollback, known release, and announcement mappings. Operational modules retain their existing production screens and service calls, so the web adapter does not create a second payload implementation.

## 19. Mobile Behavior Impact

Mobile route destinations, Safe Area edges, headers, modals, and data behavior remain active whenever `presentation !== 'web'`. Navigation, session, Dashboard, Events, Educational Activities, Notifications, roster, identity, and scheduling regressions passed.

## 20. Native Dependency Impact

- New native dependencies: 0
- Native configuration changes: 0
- Runtime/app version/build changes: 0
- EAS Update required: No
- Native build required: No

## 21. Firestore Read and Listener Comparison

- New mobile reads/listeners/writes: 0 / 0 / 0
- New portal-wide listeners: 0
- Shell interaction module reads: 0; active lazy component identity remains stable
- Web legacy force-update read: reduced by one because the native-only gate now exits before `settings/appVersionControl`
- App Control and operational adapters add no direct Firestore imports
- Firestore amplification smoke: 50/50 passed

## 22. Module Mount-Count Comparison

Before correction, constructing `React.lazy(activeModule.lazyLoader)` in render could produce a new component identity after shell changes. After correction, `portalModuleComponentCache.ts` creates one component per registered module. Sidebar, search, account menu, and dialog changes reuse the same component instance; the lifecycle regression is covered by the 119-assertion portal smoke.

## 23. Web Bundle Before and After

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Main JavaScript | 5,097,954 bytes | 5,116,867 bytes | +18,913 bytes |
| Full export | 9,963,491 bytes | 9,985,141 bytes | +21,650 bytes |
| Dependencies added | 0 | 0 | 0 |

The small growth is the portal shell, web login/dialog, App Control presentation, and adapter code. No large visual asset was added.

## 24. Responsive Review Results

Reviewed at 1440x900, 1280x800, 1024x768, 768x1024, and narrow mobile-browser presentation. Login, Dashboard, Requests, Staff, Events, App Control Overview, Release Policy, Announcements, a dialog, and the navigation drawer were inspected. Duplicate inner headers were removed, ordinary body horizontal overflow was zero in measured views, action bars remained visible, and the narrow drawer covered only the intended navigation area.

## 25. Accessibility Review

Navigation and actions expose roles and accessible names; collapsed navigation has labels; dialogs expose `alertdialog`; focus enters/traps/returns; Escape is conditional; status is conveyed by text as well as color; controls retain visible focus and minimum practical target sizes. No hover-only critical action was added.

## 26. Complete Test Results

Passed: TypeScript; Expo Doctor 18/18; portal redesign 119; operational portal 28; navigation route coverage 231 across 57 routes; navigation gestures; session identity 16; loading architecture 42; Firestore amplification 50/50; App Control 42, runtime 27, authorization 7, advertisements 29; Dashboard context 26/26, coverage parity 134 with zero mismatch, Education 15/15, supervisors 17/17; Load Stats binding 18/18 and freshness 16/16; Events pagination 37, operation budget, workflow 23; Educational Activities production regression 93, integration 148, backend 143; Notifications contract 9/9, registration 41/41, lifecycle 8/8, budget 8/8, routing 10/10, reliability 32/32, swaps 30/30; Home duty 27/27, roster link 28; roster transaction 12; employee identity; scheduling; and `git diff --check`.

Two historical audit harnesses were not changed or counted as product failures: the Operational Portal Rules Emulator expects the superseded hardened Rules model, while this task explicitly freezes the intentionally restored production Rules; the old iOS source-occurrence inventory treats `.web.tsx` files as iOS source and does not understand the shared login controller. Active mobile behavioral suites passed, and neither historical assertion was weakened.

## 27. Web Export Result

`npx expo export --platform web --output-dir .portal-web-dist --clear` succeeded with 1,442 modules, 22 assets, three JavaScript bundles, and no fatal native module error. `index.html` and route-rewrite assets are present.

## 28. Local Preview Result

An existing local static server at `http://localhost:4173/` was reviewed with an already authenticated Owner session. Dashboard data loaded, module navigation worked, App Control opened, shell interactions preserved the active module, and no fatal console error appeared. The only repeated console notice was the pre-existing unsupported web notice from `expo-notifications`.

## 29. Firebase Hosting Deployment Result

Targeted deployment completed successfully on 2026-08-03 using only:

`firebase deploy --project staff-request-app --config firebase.portal.json --only hosting:dutysync`

Firebase reported release complete for `hosting[dutysync-4f49e]`. No Functions, Rules, indexes, Storage, Auth, default Hosting site, EAS Update, or native build was deployed.

## 30. Live URLs

- `https://dutysync-4f49e.web.app/login`
- `https://dutysync-4f49e.web.app/portal`
- `https://dutysync-4f49e.web.app/portal/dashboard`
- `https://dutysync-4f49e.web.app/portal/app-control`

All four direct URLs returned HTTP 200 after deployment. The live login rendered without horizontal overflow. An unauthenticated direct portal refresh correctly rendered the sign-in boundary. Owner portal behavior was verified locally using the existing authenticated session; no production credentials were requested or entered during deployment verification.

## 31. Commit Hashes

- `8d4802b` Stabilize portal shell and web foundations
- `23993e1` Redesign portal web login and alerts
- `632e12e` Redesign Owner App Control for web
- `c4873c9` Add operational portal web module adapters
- `66d9dd7` Complete portal responsive presentation
- Final documentation commit: recorded in repository history after this report is committed

## 32. Final Git Status

Source changes were committed before deployment. `.portal-web-dist` is generated and ignored. The final documentation commit is expected to leave the tracked worktree clean.

## 33. Remaining Visual or Module Limitations

- Operational modules intentionally reuse canonical production screens for exact data and field parity; their interior card/list design therefore remains closer to DutySync mobile than App Control's fully web-native workspace.
- Existing module-specific modals are retained instead of being rewritten as portal drawers, avoiding duplicate write and validation implementations.
- The local preview server is not configured for SPA direct-route refresh, but Firebase Hosting rewrites were verified by HTTP 200 on all direct live routes.
- A fresh production Owner credential login was not performed during release verification; authentication code and the existing authenticated local Owner flow were validated without handling credentials.
