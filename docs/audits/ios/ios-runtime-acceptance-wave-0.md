# DutySync iOS Runtime Acceptance Wave 0

Wave 0 is the first physical-iPhone execution set. It does not replace the complete 1,376-row plan in `ios-physical-device-acceptance.md`.

## Build And Evidence

- Build ID: `d6dc03ff-d32c-4234-bb20-8981786d511d`
- Build profile: `preview`
- App version/runtime: `1.28.84`
- iOS build number: `134`
- Test data: synthetic/demo only
- Initial status for every item: `BLOCKED_WITH_EVIDENCE`

For each result, record tester, device model, iOS version, build ID, date, notes, and evidence path. One screenshot may cover multiple related runtime IDs when those IDs are explicitly listed. Every Wave 0 result must also update all matching rows in `ios-runtime-results.csv`.

## Execution Set

| Wave ID | Test | Prerequisite and action | Expected result | Required evidence | Status |
| --- | --- | --- | --- | --- | --- |
| W0-001 | Clean install | Remove the existing app and install this internal build on the registered iPhone. | Installation succeeds and first launch has no retained local session. | Installed-app screen and first-launch screenshot | BLOCKED_WITH_EVIDENCE |
| W0-002 | First launch and onboarding | Launch from a clean state and complete or dismiss each available onboarding step. | Content fits the viewport and navigation proceeds without trapping focus. | Screen recording or ordered screenshots | BLOCKED_WITH_EVIDENCE |
| W0-003 | Login | Sign in with a synthetic active account. | Authentication completes once and the correct home experience opens. | Login and destination screenshots | BLOCKED_WITH_EVIDENCE |
| W0-004 | Logout | Log out, then attempt system and swipe back. | Login is shown and the authenticated session cannot be reopened. | Screen recording | BLOCKED_WITH_EVIDENCE |
| W0-005 | Version and build | Open the in-app version surface after installing. | Version `1.28.84` and build `134` are displayed. | Version screenshot | BLOCKED_WITH_EVIDENCE |
| W0-006 | Safe Area and status bar | Inspect primary screens on a notch or Dynamic Island device. | Header, status bar, content, and controls remain unobscured. | Full-screen screenshots | BLOCKED_WITH_EVIDENCE |
| W0-007 | Home indicator and tab bar | Navigate across every tab and inspect the bottom edge. | Tab controls and content clear the home indicator and remain tappable. | Full-screen tab screenshots | BLOCKED_WITH_EVIDENCE |
| W0-008 | Keyboard visibility | Open a multi-field form, focus the lowest fields, and move between inputs. | Focused fields and submit controls remain visible; dismissal works. | Screen recording | BLOCKED_WITH_EVIDENCE |
| W0-009 | Swipe back | Open representative stack screens and use the iOS edge-swipe gesture. | Back navigation follows the registered route contract without duplicate exits. | Screen recording | BLOCKED_WITH_EVIDENCE |
| W0-010 | Dynamic Type | Repeat representative screens using default and accessibility text sizes. | Essential text and actions remain readable, visible, and operable. | Paired screenshots | BLOCKED_WITH_EVIDENCE |
| W0-011 | VoiceOver | Enable VoiceOver and traverse tabs, forms, alerts, and modal controls. | Names, roles, order, activation, and dismissal are meaningful. | Screen recording with spoken output | BLOCKED_WITH_EVIDENCE |
| W0-012 | Camera permission allowed | Trigger Educational Activity attendance QR camera access and allow it. | The prompt states both approved camera purposes and the scanner starts. | Permission prompt and scanner screenshots | BLOCKED_WITH_EVIDENCE |
| W0-013 | Camera permission denied | On a clean permission state, deny access. | The app does not crash and presents a clear recovery state. | Prompt and denied-state screenshots | BLOCKED_WITH_EVIDENCE |
| W0-014 | Camera Settings recovery | Enable camera access in iOS Settings and return to DutySync. | The scanner becomes usable without reinstalling the app. | Settings and scanner screenshots | BLOCKED_WITH_EVIDENCE |
| W0-015 | Notification permission allowed | Trigger notification permission and allow it. | The system prompt is usable and app state remains coherent after consent. | Permission and post-consent screenshots | BLOCKED_WITH_EVIDENCE |
| W0-016 | Notification permission denied | Repeat from a clean notification-permission state and deny it. | The app remains usable and does not repeatedly block navigation. | Prompt and denied-state screenshots | BLOCKED_WITH_EVIDENCE |
| W0-017 | Foreground/background/resume | Exercise app foreground, background, lock, unlock, and resume around an active screen. | Session and navigation state recover without duplicate actions or stale overlays. | Screen recording and timestamps | BLOCKED_WITH_EVIDENCE |
| W0-018 | Offline and retry | Disable network on a data screen, invoke retry, then restore network. | A bounded error/retry state appears and valid data returns once. | Offline, retry, and recovered screenshots | BLOCKED_WITH_EVIDENCE |
| W0-019 | Arabic or mixed name | Use synthetic data containing an Arabic or mixed-script name. | Name order, alignment, wrapping, search, and selection remain correct. | Sanitized screenshots | BLOCKED_WITH_EVIDENCE |
| W0-020 | Leading-zero employee ID | Use synthetic employee ID `001306` through a relevant input/selection flow. | The value remains a string and retains its leading zeros where raw identity is displayed. | Sanitized input and result screenshots | BLOCKED_WITH_EVIDENCE |
| W0-021 | Employee selector | Open EmployeeSearchPicker, search synthetic data, select an employee, reopen, and close it. | Search, selection, close, and selected-value display work. | Screen recording | BLOCKED_WITH_EVIDENCE |
| W0-022 | Employee selector VoiceOver focus | With VoiceOver on, close EmployeeSearchPicker using the close button. | The close button is announced and focus returns to a logical invoking control. | Screen recording with spoken output | BLOCKED_WITH_EVIDENCE |
| W0-023 | Educational Activity QR | Scan a synthetic Educational Activity attendance QR code. | Framing, permission, result, error, and retry states behave correctly. | Scanner and result evidence | BLOCKED_WITH_EVIDENCE |
| W0-024 | Respiratory Equipment scanner | Scan a synthetic respiratory equipment identifier. | Framing, OCR/result, permission, error, and retry states behave correctly. | Scanner and result evidence | BLOCKED_WITH_EVIDENCE |
| W0-025 | Notification deep link | Send one synthetic notification with a registered destination and open it. | One correct destination opens in foreground and background scenarios. | Notification and destination recording | BLOCKED_WITH_EVIDENCE |
| W0-026 | Multi-field form | Complete, validate, submit, reopen, and inspect one representative form. | Validation is concise, submission occurs once, and saved values reload correctly. | Form-state screenshots or recording | BLOCKED_WITH_EVIDENCE |
| W0-027 | Large list | Load a representative list with at least 100 synthetic rows and scroll/search it. | Scrolling remains responsive, rows do not overlap, and list state remains coherent. | Screen recording and list count | BLOCKED_WITH_EVIDENCE |

## Result Recording

For each completed Wave 0 item:

1. Identify every matching `runtime_id` in `ios-runtime-results.csv`.
2. Record the same tester, device, iOS version, build ID, date, notes, and evidence reference.
3. Change only evidence-backed rows to `PASS` or `FAIL`.
4. Keep unexecuted or unsupported rows `BLOCKED_WITH_EVIDENCE`.
5. Create a finding for every observed P0/P1/P2 failure and retest after correction.
