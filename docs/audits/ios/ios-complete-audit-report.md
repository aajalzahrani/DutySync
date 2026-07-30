# DutySync Complete iPhone Audit Report

## 1. Executive Summary

Final release decision: `NOT_READY_FOR_IPHONE_RELEASE`.

The current source was traced from `App.tsx`, route registration, dynamic tabs, screen files, shared components, notification routing, demo branches, Expo configuration, and platform imports. The audit prepared 1,376 explicit runtime rows. Static inventory coverage is 100%, but all 1,376 runtime results remain `BLOCKED_WITH_EVIDENCE`; therefore this is not a completed iPhone runtime audit.

Two source-confirmed defects were corrected statically: the incomplete iOS camera permission explanation and an accessibility contract gap in the Employee selector/readiness backdrops. A signed internal Ad Hoc build containing the native permission correction was created for the registered test iPhone. No physical-device row has been passed, and no business rule, Firebase data path, role permission, or Android-specific behavior was intentionally changed.

## 2. Actual Project iOS Configuration

- Expo SDK: 54.
- React Native: 0.81.5.
- App version/runtime: 1.28.84 under `appVersion` runtime policy.
- iOS build number: 134.
- Bundle identifier: `com.aajalzahrani.dutysyncios`.
- Minimum iOS deployment target: 15.5.
- Orientation: portrait only.
- Appearance: application configured as light.
- Status bar: dark content on the DutySync cream background.
- Tablet support: enabled.
- Background mode: `remote-notification`.
- Camera permission: equipment identifiers and Educational Activity attendance QR codes.
- Expo Updates URL: project-scoped URL from `app.json`.
- Associated domains: none declared.
- Explicit URL schemes: none declared in Expo configuration.
- Packaged privacy manifests: 22 were inspected in the signed `.ipa`, including the aggregated app-level `PrivacyInfo.xcprivacy`.

Resolved public Expo configuration was successfully produced with `npx expo config --type public --json`. `npx expo-doctor` passed 18/18 checks.

## 3. Minimum Supported iOS Version

The configured deployment target is iOS 15.5. No generated native iOS project exists in this workspace for further deployment-target comparison.

## 4. Device Matrix

No simulator name or logical dimension was guessed. This Windows host has no Xcode, `xcrun`, `simctl`, or iOS Simulator. One physical iPhone was registered for internal distribution and included in the new Ad Hoc provisioning profile, but no physical-device test was executed in this task.

Required but blocked classes:

1. Smallest supported physical iPhone available.
2. Compact notched iPhone.
3. Standard modern Dynamic Island iPhone.
4. Largest supported Pro Max.

Each requires exact model, iOS version, and device-reported logical viewport dimensions in [ios-device-test-matrix.csv](./ios-device-test-matrix.csv).

## 5. Normalized Inventory Taxonomy

| Taxonomy | Unique | Source occurrences |
| --- | ---: | ---: |
| Registered navigation routes | 54 | 54 |
| Reachable screen components | 49 | 56 |
| Source-only/unreachable screen components | 10 | 10 |
| Unique screen source files | 56 | 66 inventory rows |
| Native `Alert.alert` surfaces/call sites | 286 | 349 |
| Custom modal/dialog/sheet/overlay surfaces | 36 | 39 |
| Fields | 178 | 205 |
| User actions | 551 | 625 |
| iOS capabilities | 9 | 75 |

The 405 modal-related inventory rows are not 405 custom modals. They comprise 349 native `Alert.alert` call sites, 17 DateTimePicker occurrences, and 39 custom modal/dialog/sheet/overlay occurrences. Duplicate source occurrences remain in the inventories and are grouped by canonical surface IDs.

The normalized runtime plan contains 1,376 rows: 0 passed and 1,376 blocked. Static discovery coverage is 100%; this is not a runtime pass percentage.

## 6. Route, Role, and State Coverage

The inventories trace RootStack routes, MainTabs, source-only screens, role strings, authentication entry, demo branches, notification routing, and navigation back contracts. Contexts represented in the deterministic acceptance plan include logged-out, unactivated, Employee, Manager/Line Manager, Administrator/Operation, Owner, Trainer, Orientee, Speaker, Educational Activities manager, Schedule manager, Swap approver, and Demo.

Every screen row records loading, empty, error, offline, Dynamic Type, dark-system, VoiceOver, compact, standard, and large-iPhone status. These are blocked rather than passed because static source cannot prove rendering, interaction, focus, or lifecycle behavior.

## 7. Design, Responsiveness, and Forms

Static inspection found established `SafeAreaView`/`useSafeAreaInsets`, `KeyboardAvoidingView`, scroll containers, virtualized lists, and controlled fields across production screens. Registered sources without a direct Safe Area wrapper are limited to navigator-owned inline screens and the immediate mobile-scheduling redirect component; they are explicit guard exemptions.

No production screen disables font scaling with `allowFontScaling={false}`. Date/time picker instances discovered by the AST guard are controlled and provide change handlers. Employee activation input remains string-backed, so the UI does not numerically coerce a leading-zero ID.

Compact-screen clipping, exact 44-point targets, keyboard visibility, Arabic line-height, Dynamic Type, Display Zoom, color contrast, dark-system chrome, focus order, saved-value reload, and long-content layout remain blocked pending the physical-device checklist.

## 8. Navigation and Gestures

All 54 registered routes appear in `docs/navigation-route-back-matrix.csv`; the route-coverage smoke passed 219 assertions. Notification targets statically resolve to registered routes.

The navigation back/gesture smoke passed its behavioral checks until its final task-isolation assertion detected a pre-existing tracked change in `app/notifications/NotificationResponseCoordinator.tsx`. Overall command status is FAIL because the guard correctly rejected the dirty worktree; no navigation behavior failure was observed before that guard.

Foreground/background/terminated notification navigation and interactive iOS edge-swipe behavior still require physical iPhone execution.

## 9. iOS Platform Features

The source inventory includes push notifications, camera/QR, document picking, file-system operations, PDF/print, sharing, mail composer, external URL/phone/mail actions, AppState lifecycle, Expo Updates, ML Kit text recognition, and Google Mobile Ads.

Camera permission loading, denied, re-request, and scanner states are represented in source. Push token single-flight, token refresh, listener ownership, query limits, routing, and OTA manager boundaries have automated contract coverage. System prompts, Settings recovery, foreground/background/terminated delivery, share sheets, external application availability, cleanup, scanner framing, status-bar transitions, and real permission revocation remain blocked without iOS runtime access.

The signed internal artifact was inspected. Its packaged `Info.plist` contains the corrected camera description and `UIBackgroundModes = remote-notification`. The artifact contains 22 privacy manifests, including an aggregated app-level manifest that declares four Required Reason API categories, no collected-data entries, and `NSPrivacyTracking = false`. This archive inspection does not replace App Store privacy disclosure review or physical permission-prompt validation.

## 10. Accessibility

The static audit checks explicit names, visible-text candidates, intentional accessibility-tree exclusion, Dynamic Type suppression, modal contracts, and action inventory. The shared Employee selector now exposes `Close employee selector` as a button to VoiceOver, while purely visual dismissal backdrops are excluded.

VoiceOver reading order, modal focus trapping/restoration, rotor behavior, announcements, adjustable controls, Reduce Motion, Reduce Transparency, Bold Text, Button Shapes, contrast, and accessibility-escape behavior require physical-device evidence and remain blocked.

## 11. Performance and Stability

Static and existing smoke coverage verifies bounded/virtualized list paths, notification single-flight registration, no duplicate canonical listener, dashboard request identity, Firestore read-amplification controls, event query budgets, and scheduling boundaries. Relevant successful suites include:

- Firestore read amplification: 50/50.
- Notification device registration: 41/41.
- Dashboard context/coverage/education/supervisors/Load Stats binding: 158 checks.
- Events workflow/pagination/read budget: 203 assertions.
- Demo isolation/privacy/parity: 222 assertions.

Visible frame drops, memory pressure, repeated modal open/close behavior, 100+ row scrolling, and console/runtime warnings remain blocked pending device execution.

## 12. Findings by Severity

### P0 Critical

None found statically.

### P1 High

`IOS-P1-001` - Fixed statically. The prior `NSCameraUsageDescription` mentioned respiratory equipment only even though Educational Activity attendance also uses the camera. `app.json:23` now describes both purposes. The next clean iOS install must verify the actual system prompt.

### P2 Medium

`IOS-P2-001` - Fixed statically. The Employee selector close icon now has a button role and meaningful VoiceOver label. Dismiss-only Employee selector and equipment-readiness backdrops are excluded from the accessibility tree. Physical VoiceOver focus/restore testing remains required.

### P3 Low

No source-confirmed P3 defect was changed. The app intentionally forces light appearance; dark-system behavior remains a physical verification row rather than an unsupported claim.

Open source-confirmed P0/P1/P2 findings: 0. Runtime-blocked audit items: 1,376.

The complete machine-readable finding records, including reproduction, root cause, source lines, fix, test, evidence, and status, are in [ios-audit-findings.csv](./ios-audit-findings.csv).

## 13. Files Changed by This Audit

Production/config:

- `app.json`
- `app/components/EmployeeSearchPicker.tsx`
- `app/RespiratoryEquipmentScreen.tsx`

Audit tooling:

- `scripts/ios-audit-discovery.ts`
- `scripts/ios-complete-ui-audit-generate.ts`
- `scripts/ios-complete-ui-audit-smoke.ts`

Audit artifacts:

- `docs/audits/ios/ios-audit-taxonomy.csv`
- `docs/audits/ios/ios-screen-inventory.csv`
- `docs/audits/ios/ios-modal-inventory.csv`
- `docs/audits/ios/ios-field-inventory.csv`
- `docs/audits/ios/ios-action-inventory.csv`
- `docs/audits/ios/ios-platform-feature-inventory.csv`
- `docs/audits/ios/ios-device-test-matrix.csv`
- `docs/audits/ios/ios-audit-findings.csv`
- `docs/audits/ios/ios-release-readiness.md`
- `docs/audits/ios/ios-physical-device-acceptance.md`
- `docs/audits/ios/ios-runtime-results.csv`
- `docs/audits/ios/ios-internal-build-installation.md`
- `docs/audits/ios/ios-runtime-acceptance-wave-0.md`
- `docs/audits/ios/ios-complete-audit-report.md`
- `docs/audits/ios/evidence/README.md`

Phase 2 external backup and artifact inspection workspace:

- `C:\projects\DutySync-backup-before-ios-audit-phase2-20260728-123647`

The Phase 2 backup was created before audit normalization edits. The downloaded `.ipa`, decoded EAS/Xcode logs, and extracted artifact inspection material remain outside the project under its `build-artifact` directory.

## 14. Shared Component Impact

Changed shared component: `EmployeeSearchPicker`.

Affected source consumers:

- `ScheduleBuilderScreen`
- `SwapRequestScreen`

The change is accessibility metadata only. Selection, search, persistence, cancellation, Firebase behavior, and business logic are unchanged.

`RespiratoryEquipmentScreen` received only an accessibility-tree exclusion on its dismiss-only backdrop. Other pre-existing changes visible in that file were not authored or reverted by this audit.

## 15. Tests Added

- `scripts/ios-audit-discovery.ts` - AST-based route/screen/modal/field/action/platform discovery.
- `scripts/ios-complete-ui-audit-generate.ts` - deterministic inventories, findings, evidence notice, and 1,376-step physical acceptance generation.
- `scripts/ios-complete-ui-audit-smoke.ts` - coverage and static iPhone contract guard.

The iOS audit smoke passed 49,672 assertions and reports 100% structural coverage, zero failed rows, 1,376 blocked rows, and zero unresolved/raw JSX final names.

## 16. Validation Results

Passed:

- `npm run typecheck`.
- `npx expo-doctor`: 18/18.
- `npx expo config --type public --json`.
- iOS audit smoke: 49,672 assertions.
- Navigation route coverage: 219 assertions across 54 routes.
- Notification device registration: 41/41.
- Notification/swap reliability: 30/30.
- Demo feature/directory/privacy/manager: 222 assertions.
- Home Next Duty: 23/23.
- Apple account deletion: 23/23.
- Manager scope read budget: 68.
- Dashboard/Load Stats selected suites: 215 checks.
- Events selected suites: 203 assertions.
- Equipment identifier/OCR: 45 cases.
- Educational Activities non-production suites: 839 assertions.
- Scheduling smoke: 113 registered tests.
- Firestore read amplification: 50/50.
- Orientee context: 45.
- Schedule code: 58.
- Employee identity: 67 cases.
- Event notification contract: 21.
- `git diff --check`: passed; only line-ending warnings were emitted.

The exact suite-specific counts above remain the authoritative validation record; the normalized audit guard contributes 49,672 assertions.

Blocked or guard-failed:

- Educational Activities Firestore/Auth rules runtime test: blocked because emulators were not running. It refused to access another environment. Static subcollection rules test passed 19 assertions.
- Navigation back smoke: behavior checks passed, then the dirty-worktree isolation guard failed on a pre-existing notification coordinator change.
- Notification reliability smoke: 18 behavior checks passed, then its approved-file worktree guard rejected pre-existing unrelated tracked changes.
- OTA manager smoke: 23 behavior checks passed, then its no-native-config-diff guard rejected the intentional `app.json` camera-description correction.

No failure was hidden or reclassified as a runtime pass.

## 17. Simulator and Physical Evidence

- Simulator devices tested: 0.
- Physical iPhones registered for this build: 1.
- Physical iPhones tested: 0.
- Runtime screenshots captured: 0.
- Fabricated screenshots: 0.

Environmental limitation: Windows 11 with no Xcode, `xcrun`, `simctl`, or iOS Simulator. Registration and internal distribution are available, but physical execution and evidence were not supplied.

Static result: all discovered surfaces have inventory, source evidence, and a final status.

Installation and Wave 0 entry instructions: [ios-internal-build-installation.md](./ios-internal-build-installation.md) and [ios-runtime-acceptance-wave-0.md](./ios-runtime-acceptance-wave-0.md).

Complete manual steps and expected results: [ios-physical-device-acceptance.md](./ios-physical-device-acceptance.md).

Evidence still required: sanitized screenshots and Pass/Fail notes for every applicable row under `docs/audits/ios/evidence/`.

Why blocked items cannot pass: static source cannot establish actual iOS layout, focus, permission dialogs, VoiceOver output, gesture behavior, system share sheets, notification lifecycle, or device performance.

## 18. Native Build and OTA Eligibility

An EAS Update is **not sufficient** for the native correction because the changed camera permission description is Info.plist content.

Release path: **B. The required new iOS native build was created successfully.**

Internal build `d6dc03ff-d32c-4234-bb20-8981786d511d` completed successfully using profile `preview`, internal Ad Hoc distribution, version/runtime `1.28.84`, iOS build `134`, and bundle identifier `com.aajalzahrani.dutysyncios`. Artifact inspection verified the packaged camera permission string, background mode, version/build, privacy manifests, active Ad Hoc provisioning, one provisioned device, and production push entitlement. Install it cleanly, complete physical acceptance, and only then reassess release readiness.

- Build page: `https://expo.dev/accounts/aajalzahrani7/projects/staff-requests/builds/d6dc03ff-d32c-4234-bb20-8981786d511d`.
- Created: `2026-07-28T09:57:18.327Z`.
- Completed: `2026-07-28T10:02:26.817Z`.
- Artifact: signed `.ipa`.
- Source HEAD: `c65fa2509fa0f9c10b0677b86e0d716fe3fca011`.
- Dirty-worktree fingerprint: `4d30d347f33c313842f46dc61f373e59895e6770dbbd5aeff76cb9646d77cdd2`.
- EAS project fingerprint: `bd700ecc084a36bb4ca2f5a478f04af15d0786df`.

The decoded Xcode log contains no `error:` lines and the build finished successfully. It contains non-blocking dependency, script-phase, deployment-target, and JavaScript bundling warnings. One Google Mobile Ads script warning says `ios_app_id` was not found in the legacy config key; direct artifact inspection resolves the resulting crash concern for this build because `GADApplicationIdentifier` is present in the packaged `Info.plist`. No warning was reclassified as a runtime pass.

## 19. Final Release Recommendation

`NOT_READY_FOR_IPHONE_RELEASE`

Reasons:

1. Runtime testing is blocked.
2. No required device class was tested.
3. No supported role was exercised on iPhone.
4. No physical-device evidence exists.
5. The internal binary exists, but its physical camera prompt, VoiceOver behavior, layout, lifecycle, and user flows remain unverified.

## 20. Deployment and Repository Safety

- Firestore Rules modified by this audit: No. Pre-existing worktree changes remain untouched.
- Firestore Rules deployed: No.
- Firestore indexes modified by this audit: No. Pre-existing worktree changes remain untouched.
- Firestore indexes deployed: No.
- Firebase Functions deployed: No.
- EAS Update published: No.
- Native build created: Yes, internal Ad Hoc only; no submission.
- Git stage/commit/push: No.
- Production data accessed or modified: No.
