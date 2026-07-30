# Android Expo Updates Remote Request Failure Report

## 1. Current HEAD

- Branch: `master`
- HEAD: `29e0974e8d5bb4b191e227563ccfe6e06b397fc4`
- Subject: `Add on-duty supervisors card and call actions`
- The worktree already contained unrelated untracked audit artifacts. They were preserved and were not staged or modified.

## 2. Installed Application

The authoritative artifact for device behavior is the base APK installed from Google Play. Google Play derives device APKs from the uploaded AAB; `expo-updates` reads its configuration from the installed base APK.

- Package: `com.aajalzahrani.staffreqsnew`
- `versionName`: `1.28.81`
- `versionCode`: `131`
- Base APK SHA-256: `7405B752C954F6B9763871224B2B7D30876323245FA13556B03C38C495847CF2`

The latest ten EAS Android build records contained production build `1.28.80 (130)`, but no `1.28.81 (131)` build. This suggests that the store artifact was produced outside the recorded EAS production build path; it does not alter the APK evidence below.

## 3. Local Expo Configuration

- Expo: `53.0.27`
- `expo-updates`: `0.28.18`
- React Native: `0.79.6`
- EAS CLI: `20.0.0`
- App version: `1.28.81`
- Runtime policy: `appVersion`
- Resolved Android runtime: `1.28.81`
- Update URL: `https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e`
- EAS project ID: `7fec363c-a8f6-43da-981b-4e9499e5cb4e`
- Production profile channel: `production`

`npm ls` reported the versions above without dependency errors. `expo-doctor` passed all 18 checks. The public and introspected Expo configs resolve runtime `1.28.81`; before this correction, the checked-in Android resource still contained `1.28.78`.

## 4. Installed APK Native Configuration

Values were read with Android SDK `aapt` from the installed base APK, not inferred from `app.json`.

| Field | Installed APK | Expected production value |
| --- | --- | --- |
| Updates enabled | `true` | `true` |
| Update URL | `https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e` | same |
| Runtime version | `1.28.78` | `1.28.81` |
| Request headers metadata | absent | present |
| `expo-channel-name` | absent | `production` |
| Check on launch | `ALWAYS` | `ALWAYS` |
| Launch wait | `0` ms | `0` ms |

The installed URL and enablement are correct. The installed runtime and channel are not.

## 5. Exact Native Request

`expo-updates` `0.28.18` constructs a `GET` request in `FileDownloader.createRequestForRemoteUpdate()` with:

```text
Accept: multipart/mixed,application/expo+json,application/json
Expo-Platform: android
Expo-Protocol-Version: 1
Expo-API-Version: 1
Expo-Updates-Environment: BARE
Expo-JSON-Error: true
EAS-Client-ID: <per-install UUID>
Expo-Runtime-Version: 1.28.78
```

The installed APK provides no configured `expo-channel-name` header. The per-install EAS client UUID is private to the non-debuggable app sandbox; the reproduction used a valid UUID with the same header semantics. All routing and compatibility headers exactly matched the installed configuration.

## 6. Exact Server Response

The native-header matrix isolated both defects:

| Runtime | Channel | HTTP | Meaning |
| --- | --- | --- | --- |
| `1.28.78` | missing | `400` | Required `expo-channel-name` is absent |
| `1.28.78` | `production` | `204` | Valid request, but no compatible update for that runtime |
| `1.28.81` | missing | `400` | Required `expo-channel-name` is absent |
| `1.28.81` | `production` | `200` | Production manifest returned |

The installed-equivalent request returned `400 text/plain`:

```text
"channel-name": Required. The headers "expo-runtime-version",
"expo-channel-name", and "expo-platform" are required.
```

This is the non-success branch that `FileDownloader.kt:431-435` reports as `Remote update request not successful`, matching device logcat exactly.

## 7. Manifest Validation

The corrected native request returned:

- HTTP: `200 OK`
- Content type: `multipart/mixed`
- Protocol: `1`
- Update ID: `019f6931-e8c1-7bb7-8102-99c00d19d832`
- Runtime: `1.28.81`
- Manifest filter: `branchname="production"`
- Manifest metadata branch: `production`
- Launch asset content type: `application/javascript`
- Secondary assets: `26`

This is update group `3deee192-5e80-4ec8-b89d-205841af3dc7`, message `Add on-duty supervisors and call actions`. The protocol and manifest shape are supported by installed `expo-updates` `0.28.18`; no package/protocol mismatch was found.

## 8. Asset Validation

The manifest response contains per-asset authorization headers in its `extensions.assetRequestHeaders` part. Using those headers:

- Launch asset: `200` from `assets.eascdn.net`
- Secondary assets: `26/26` returned `200` from `assets.eascdn.net`
- Malformed or inaccessible asset hosts: none
- TLS: passed normal `curl` certificate verification for both `u.expo.dev` and `assets.eascdn.net`; no insecure override was used

A request without the manifest-provided asset authorization returns `403`, which is expected CDN protection and is not the app failure. The installed app fails earlier at the manifest request.

## 9. Device Network Result

- Device: Samsung SM-S926B
- Device clock: valid Asia/Riyadh time
- Active Internet network: cellular, Android reports `VALIDATED`
- HTTP proxy: `null`
- Private DNS mode: `off`
- Private DNS specifier: `null`
- `u.expo.dev`: resolved and pinged successfully
- `assets.eascdn.net`: resolved and pinged successfully

After a fresh force-stop/start, logcat reproduced `UpdateFailedToLoad` immediately after the update check. There is no evidence of DNS, TLS, proxy, VPN, or asset-host blocking.

## 10. Confirmed Root Cause

Applicable classifications:

- **2:** Installed APK has wrong runtime version.
- **3:** Installed APK is missing `expo-channel-name`.
- **6:** Local Expo config and installed APK do not match.
- **8:** The native manifest request returns non-success for the installed headers.
- **12:** Android production build contains stale generated/native configuration.
- **13:** EAS Update was published correctly, but the installed build cannot consume it.

The direct cause of the logged error is the missing channel, which produces HTTP `400`. Even after adding the channel, runtime `1.28.78` yields `204`, so the stale runtime independently prevents delivery of the published `1.28.81` update.

## 11. Files Changed

- `android/app/src/main/AndroidManifest.xml`: embedded the `production` update-channel request header.
- `android/app/src/main/res/values/strings.xml`: synchronized native runtime from `1.28.78` to `1.28.81`.
- `scripts/diagnose-android-expo-updates.ps1`: added concise installed-APK and native-request diagnostics.
- `docs/android-expo-updates-remote-request-failure-report.md`: this report.

No Dashboard, Supervisor Card, Load Stats, Firebase, Firestore, dependency, or JavaScript application file changed.

## 12. Why the Supervisor Card Did Not Appear

Commit `29e0974` was present in the correctly published production update, but the installed app could not obtain its manifest. It therefore continued running its embedded/previous JavaScript bundle, which did not contain the new card.

## 13. Can Another EAS Update Fix It?

No. Re-publishing the same JavaScript cannot add a missing native request header or change the runtime embedded in an installed APK. The existing production update is valid and does not need to be republished.

## 14. Is a New Android Build Required?

Yes. Both corrected values are Android native configuration embedded at build time. A new AAB and Play release are required before affected installations can request the existing production update.

## 15. Exact Build and Release Action

No action was executed during this audit. The required release procedure is:

1. Increment Android `versionCode` above Play's installed `131` and keep `app.json` and `android/app/build.gradle` synchronized.
2. Keep runtime `1.28.81` unless other native compatibility changes require a new runtime/app version.
3. Run `npx eas-cli build --platform android --profile production`.
4. Inspect the resulting AAB or installed Play test-track APK for runtime `1.28.81` and channel `production` before rollout.
5. Upload the AAB to a staged Google Play track, install it, then run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/diagnose-android-expo-updates.ps1`.
6. Require `CONFIG MATCH: PASS`, `MANIFEST REQUEST: PASS`, and `FINAL: PASS` before broad rollout.

No Firebase deploy and no replacement EAS Update are required.

## 16. Rollback Steps

- Use a staged Play rollout so distribution can be halted before broad release.
- If validation fails, stop the rollout and retain the previous Play release while inspecting the built artifact.
- Do not alter Firestore or Firebase; this change has no data migration or backend rollback.
- Do not remove the channel/runtime correction from source unless the OTA integration is intentionally abandoned.

## 17. Remaining Risks

- The corrected source cannot be verified inside a newly installed APK until a new build is produced; building was explicitly prohibited in this audit.
- The release pipeline must keep `app.json`, `android/app/build.gradle`, and `expo_runtime_version` synchronized for future app-version changes.
- The source/provenance of store build `1.28.81 (131)` should be recorded because no matching recent EAS Android build was found.
- The diagnostic pulls only `base.apk`; this is sufficient because Expo Updates metadata lives in the base manifest/resources, not ABI or density split APKs.

Reference: Expo documents the native Android channel header and runtime setup in [Get started with EAS Update](https://docs.expo.dev/eas-update/getting-started/).

## Validation

- `npm run typecheck`: passed.
- `npx expo-doctor`: passed, 18/18 checks.
- `npx expo config --type public --json`: passed; version/runtime resolved to `1.28.81`, URL and project ID matched.
- `npx expo config --type introspect --json`: passed; `expo-updates` plugin `0.28.18` resolved correctly.
- Android manifest/resource XML parsing: passed; corrected source contains runtime `1.28.81` and channel `production`.
- `scripts/diagnose-android-expo-updates.ps1`: passed as a diagnostic and correctly reported `FINAL: FAIL` for the still-installed defective APK.
- `git diff --check`: passed.
- Build: not run.
- EAS Update publish: not run.
- Deploy: not run.
- Commit/staging: not performed.
