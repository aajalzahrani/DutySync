# DutySync iPhone Release Readiness

## Decision

`NOT_READY_FOR_IPHONE_RELEASE`

The normalized static inventory is complete, the three confirmed source defects are corrected statically, TypeScript passes, and Expo Doctor reports 18/18 checks. A signed internal Ad Hoc build was created for the registered test iPhone and its packaged configuration was inspected. Production approval is still blocked because no physical-iPhone acceptance execution or evidence has been supplied. No required runtime screenshots, VoiceOver evidence, Dynamic Type evidence, permission-dialog evidence, notification lifecycle evidence, or physical-device acceptance results exist.

## Coverage

| Taxonomy | Unique | Source occurrences |
| --- | ---: | ---: |
| Registered navigation routes | 57 | 57 |
| Reachable screen components | 52 | 59 |
| Source-only/unreachable screen components | 10 | 10 |
| Unique screen source files | 59 | 69 inventory rows |
| Native `Alert.alert` surfaces/call sites | 282 | 344 |
| Custom modal/dialog/sheet/overlay surfaces | 36 | 39 |
| Fields | 183 | 210 |
| User actions | 596 | 676 |
| iOS capabilities | 9 | 98 |

The 400 modal-related inventory rows comprise 344 native `Alert.alert` call sites, 17 DateTimePicker occurrences, and 39 custom modal/dialog/sheet/overlay occurrences. It is not a count of 400 custom modals.

Inventory coverage is 100%. The canonical runtime plan still contains 1,453 rows and all 1,453 remain blocked. Runtime audit completion is not 100%; every item still requires the matching physical-device acceptance result.

## Confirmed Findings

- `IOS-P1-001` - Fixed statically: the iOS camera usage description now covers respiratory equipment identifiers and Educational Activity attendance QR scanning.
- `IOS-P2-001` - Fixed statically: the Employee selector close icon has a VoiceOver name/role, and dismiss-only backdrops are excluded from the accessibility tree.
- P0 open: 0.
- P1 open: 0.
- P2 open: 0.
- P3 recorded: 0.

## Native Build Requirement

Release path **B: a new iOS native build was created and now requires physical acceptance**.

Build `d6dc03ff-d32c-4234-bb20-8981786d511d` was created with the internal `preview` profile for the registered iPhone. Artifact inspection confirmed the corrected `NSCameraUsageDescription` in the packaged `Info.plist`. An EAS Update cannot replace an installed binary's Info.plist permission string. Install this build cleanly, verify the actual camera prompt, then execute the complete physical-device acceptance plan before release approval.

## Required Exit Criteria

1. Install the signed internal build on the registered test iPhone using [ios-internal-build-installation.md](./ios-internal-build-installation.md).
2. Execute [ios-runtime-acceptance-wave-0.md](./ios-runtime-acceptance-wave-0.md), then run [ios-physical-device-acceptance.md](./ios-physical-device-acceptance.md) using synthetic/demo data.
3. Record exact device models, iOS versions, and reported logical viewport dimensions.
4. Store sanitized screenshots under `docs/audits/ios/evidence/<screen-id>/<device>/<state>.png`.
5. Replace each applicable `BLOCKED_WITH_EVIDENCE` result with `PASS` or a documented `FAIL`.
6. Fix and retest every resulting P0/P1/P2 finding.
7. Re-run TypeScript, Expo Doctor, navigation, notification, demo, screen-specific, and iOS coverage tests.

## Deployment State

- Firestore Rules modified by this audit: No. Pre-existing worktree changes were preserved.
- Firestore Rules deployed: No.
- Firestore indexes modified by this audit: No. Pre-existing worktree changes were preserved.
- Firestore indexes deployed: No.
- Firebase Functions deployed: No.
- EAS Update published: No.
- Native build created: Yes, internal Ad Hoc only; no submission.
- Git stage/commit/push: No.
