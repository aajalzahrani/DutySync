# DutySync B138 master review — current local candidate

Source: `codex/event-intelligence-b138-candidate`, starting commit `851489648c94046457d73b219d10175193aab311`. Active historical B138 source: `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`. Production, OTA channels, Firebase, IAM, Rules, indexes and measurement schedules were not modified.

## Current corrections

- Removed the Expo config `extraFlag` override that could activate Event diagnostics on a production channel. Development builds and explicitly matched QA channels retain access. `View As` now suppresses an already open panel and changes the session identity so cached Event state resets.
- Reworded App Control service status and error copy to keep administrative facts while hiding raw Firebase messages. No App Control action or query changed.
- Recorded the reviewed `EventsScreen.tsx` hash transition in the B138 candidate contract addendum. The historical B137 protection manifest and protected source files remain untouched. The B138 release gate and five negative tamper checks passed.

## Regression evidence

- Seven old scripts fail on both `bbf1ba3` and `8514896` for B137 scope, stream count, fixture or SHA assumptions. See `SEVEN-REGRESSION-CLASSIFICATION.json` and `seven-regressions/*.log`. The scripts were preserved. The B138 replacement set is `scripts/b138-master-regression-runner.cjs` and is reported separately; old failures are not called PASS.
- Final TypeScript: PASS (`master-audit-typecheck-final.log`).
- Final Firebase offline source gate: PASS, 88/88 required smokes, 170 Function exports, 53 composite indexes, 76 query-bearing files, zero blockers (`master-audit-offline-final.log`). The 52 additional checks are the last 52 rows of the 88-row contract.
- Final Android and iOS Hermes exports: PASS (`master-final-export-android.log`, `master-final-export-ios.log`). Android bundle SHA256 `5A1AA0862CB467D923838FAEAA8E26659E0AFBA24C68CF32A3B112FC034F62FC`; iOS `BC69A94DDE7641E6DDA5AF8448E262D81BF5F479F75E6152467DBC1661772CC3`.
- Final 23-suite B138 run: PASS, 23/23 (`master-23-regression-final.log`).
- Android local debug build: Gradle `BUILD SUCCESSFUL` from the current source. Installation was interrupted and the emulator closed after the owner clarified that delivery is OTA only after approval. No current-source visual qualification or physical-device verification is claimed (`master-audit-android-local-build.log`). Prior screenshots are historical and do not qualify this source.

## Remaining release holds

The strict live Firebase topology cannot be approved from the B138 source gate alone: production has 174 Functions versus 170 pinned, with 141 runtime and 25 generation differences. Read-only build/source receipts and four extra Function archives are in `REVIEWED-LIVE-INFRASTRUCTURE.json` and `FIREBASE-LIVE-EVIDENCE-RECOVERY.json`. The recovered Node24 V17/V18 bundles are local candidate receipts; they do not by themselves approve the currently deployed portal v17 and receipt worker v18 source differences. No manifest was blindly refreshed.

Authenticated multi-role behavior, real push and physical Android/native iOS still require suitable test devices and isolated accounts. These cannot be inferred from synthetic tests or the emulator. Independent review and explicit owner approval remain required before any publication. There are no production savings claims because this candidate was not released or measured.

The intended eventual delivery remains a B138 OTA update **after** approval. This review created no new production build or OTA publication.
