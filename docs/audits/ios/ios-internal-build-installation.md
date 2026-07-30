# DutySync iOS Internal Build Installation

## Build Under Test

- EAS build ID: `d6dc03ff-d32c-4234-bb20-8981786d511d`
- Build page: `https://expo.dev/accounts/aajalzahrani7/projects/staff-requests/builds/d6dc03ff-d32c-4234-bb20-8981786d511d`
- Profile: `preview`
- Distribution: internal Ad Hoc
- App version/runtime: `1.28.84`
- iOS build number: `134`
- Bundle identifier: `com.aajalzahrani.dutysyncios`
- Device registration: confirmed before build
- Build result: `FINISHED`
- Artifact: signed iOS Ad Hoc `.ipa`
- Created: `2026-07-28T09:57:18.327Z`
- Completed: `2026-07-28T10:02:26.817Z`

## Clean Installation

1. Use only the test iPhone that was registered before this build.
2. Use synthetic or demo accounts and data. Do not use production employee data.
3. Record the currently installed DutySync version and build number.
4. Remove the currently installed DutySync app.
5. Open the EAS build page on the registered iPhone and use its installation link.
6. Confirm DutySync shows version `1.28.84` and build `134`.
7. Launch the app from a clean state.
8. Open Educational Activities and start the attendance QR scanner to trigger camera access first.
9. Capture the actual iOS camera permission prompt.
10. Confirm the prompt mentions both respiratory equipment identification and Educational Activity attendance QR scanning.
11. Deny camera permission and verify that the app presents a usable recovery state.
12. Open iOS Settings, enable camera permission for DutySync, return to the app, and retry.
13. Repeat the permission and scanner checks through Respiratory Equipment.
14. Record the exact iPhone model, iOS version, DutySync version, build number, tester, date, and result.
15. Store only sanitized evidence under `docs/audits/ios/evidence/<surface>/<device>/<state>.png`. List every covered inventory/runtime ID with the evidence.

## Data Warning

Uninstalling DutySync clears its local application data. Confirm that the test device contains no needed local-only data before removing the app.

## Acceptance Rule

The build being installable is not runtime acceptance. Update the matching rows in `ios-runtime-results.csv` only after the result and sanitized physical-device evidence are available. Until then, retain `BLOCKED_WITH_EVIDENCE`.
