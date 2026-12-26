const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = process.cwd();
let passed = 0;

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8').replace(/^\uFEFF/, '');
}

function test(name, run) {
  run();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const appJson = JSON.parse(read('app.json')).expo;
const packageJson = JSON.parse(read('package.json'));
const eas = JSON.parse(read('eas.json'));
const gradle = read('android/app/build.gradle');
const strings = read('android/app/src/main/res/values/strings.xml');
const manifest = read('android/app/src/main/AndroidManifest.xml');
const bump = read('scripts/bump-version.js');
const build = read('scripts/Build-DutySyncAndroidRelease.ps1');
const packageLock = JSON.parse(read('package-lock.json'));

test('release identity is unified across app.json', () => {
  assert.match(appJson.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(appJson.android.versionCode) && appJson.android.versionCode > 0);
  assert.equal(appJson.android.versionCode, Number(appJson.ios.buildNumber));
  assert.deepEqual(appJson.runtimeVersion, { policy: 'appVersion' });
});

test('Android Gradle owns no independent version constants', () => {
  assert.match(gradle, /def dutySyncAppConfigFile = new File\(rootProject\.projectDir\.parentFile, "app\.json"\)/);
  assert.match(gradle, /versionCode dutySyncVersionCode/);
  assert.match(gradle, /versionName dutySyncVersionName/);
  assert.match(gradle, /resValue "string", "expo_runtime_version", dutySyncVersionName/);
  assert.doesNotMatch(gradle, /versionCode\s+\d+/);
  assert.doesNotMatch(gradle, /versionName\s+"[^"]+"/);
  assert.doesNotMatch(strings, /expo_runtime_version/);
});

test('Android manifest resolves runtime from generated Gradle resource', () => {
  assert.match(manifest, /EXPO_RUNTIME_VERSION" android:value="@string\/expo_runtime_version"/);
  assert.match(manifest, /expo-channel-name&quot;:&quot;production/);
  assert.match(manifest, /EXPO_UPDATES_CHECK_ON_LAUNCH" android:value="ALWAYS"/);
});

test('version bump is explicit and keeps platform build numbers unified', () => {
  assert.match(bump, /androidBuild !== iosBuild/);
  assert.match(bump, /const nextBuild = androidBuild \+ 1/);
  assert.match(bump, /expo\.android\.versionCode = nextBuild/);
  assert.match(bump, /expo\.ios\.buildNumber = String\(nextBuild\)/);
  assert.doesNotMatch(bump, /android\/app\/build\.gradle/);
});

test('ordinary Android build and development commands never bump release versions', () => {
  assert.equal(packageJson.scripts['android:aab'], 'npm run release:android');
  assert.equal(packageJson.scripts['android:dev'], 'expo run:android');
  assert.doesNotMatch(packageJson.scripts['release:android'], /bump:version/);
});

test('release gate validates source before the local Android build', () => {
  assert.match(packageJson.scripts['release:android'], /release:verify/);
  assert.match(packageJson.scripts['release:android'], /Build-DutySyncAndroidRelease\.ps1/);
  assert.match(build, /release-preflight\.js/);
  assert.match(build, /bundleRelease/);
  assert.match(build, /assembleRelease/);
});

test('Expo SDK 54 native animation pair remains compatible', () => {
  const reanimated = packageLock.packages?.['node_modules/react-native-reanimated']?.version || '';
  const worklets = packageLock.packages?.['node_modules/react-native-worklets']?.version || '';
  assert.match(reanimated, /^4\.1\.\d+$/);
  assert.equal(worklets, '0.5.1');
});

test('Windows release pipeline primes Worklets Prefab before the app consumer build', () => {
  assert.match(build, /react-native-worklets:assembleRelease/);
  assert.match(build, /prefab_package\\release\\prefab/);
  assert.match(build, /libworklets\.so/);
  assert.match(build, /Worklets release Prefab is readable/);
});

test('release build keeps cleanup outside the Gradle release graph', () => {
  assert.match(build, /node_modules\\react-native-worklets\\android\\build/);
  assert.match(build, /node_modules\\react-native-reanimated\\android\\build/);
  assert.match(build, /--no-parallel/);
  assert.match(build, /\$env:NODE_ENV = "production"/);
  assert.doesNotMatch(build, /\$tasks\s*\+=\s*"clean"/);
  assert.doesNotMatch(build, /@\([^\n]*"clean"[^\n]*bundleRelease/);
});


test('Windows native cache reset is tolerant of deep and transient build-tree paths', () => {
  assert.match(build, /fs\.rmSync\(target/);
  assert.match(build, /recursive:\s*true/);
  assert.match(build, /force:\s*true/);
  assert.match(build, /maxRetries:\s*10/);
  assert.match(build, /retryDelay:\s*250/);
  assert.doesNotMatch(build, /Remove-Item -LiteralPath \$Path -Recurse -Force/);
  assert.match(build, /returned success but the directory still exists/);
});

test('post-build audit examines the signed compiled store AAB directly', () => {
  assert.match(build, /\[switch\]\$AuditOnly/);
  assert.match(build, /if \(-not \$AuditOnly\)/);
  assert.match(build, /"dump", "manifest", "--bundle=\$aab"/);
  assert.match(build, /"dump", "resources", "--bundle=\$aab"/);
  assert.match(build, /expo_runtime_version/);
  assert.match(build, /Get-Sha256 -Path \$aab/);
  assert.match(build, /System\.Security\.Cryptography\.SHA256/);
  assert.match(build, /System\.Text\.UTF8Encoding\]::new\(\$false\)/);
  assert.doesNotMatch(build, /Set-Content[^\n]+-Encoding UTF8/);
  assert.match(build, /jarsigner/);
  assert.match(build, /keytool/);
  assert.match(build, /aabSignerCertificateSha256/);
  assert.match(build, /productionSigningVerified/);
  assert.match(build, /Do NOT upload this AAB/);
  assert.doesNotMatch(build, /:app:assembleRelease/);
  assert.doesNotMatch(build, /app-release\.apk/);
});

test('AAB audit uses pinned authoritative bundletool without an apkanalyzer dependency', () => {
  assert.match(build, /\$bundleToolVersion = "1\.18\.3"/);
  assert.match(build, /\$fileName = "bundletool-all-\$bundleToolVersion\.jar"/);
  assert.match(build, /A099CFA1543F55593BC2ED16A70A7C67FE54B1747BB7301F37FDFD6D91028E29/);
  assert.match(build, /bundletool failed the pinned SHA256 verification/);
  assert.match(build, /"validate", "--bundle=\$aab"/);
  assert.match(build, /"dump", "manifest", "--bundle=\$aab"/);
  assert.match(build, /"dump", "resources", "--bundle=\$aab"/);
  assert.match(build, /AAB signer matches configured production keystore/);
  assert.doesNotMatch(build, /apkanalyzer|apksigner|aapt2?\.exe/i);
});

test('compiled AAB gates include SDK, OTA, biometric, and AdMob contracts', () => {
  assert.match(build, /AAB minSdk matches app configuration/);
  assert.match(build, /AAB Expo runtime equals app version/);
  assert.match(build, /AAB manifest contains configured AdMob application ID/);
  assert.match(build, /AAB manifest enables Expo Updates/);
  assert.match(build, /AAB manifest contains biometric permission/);
});

test('production EAS configuration preserves local version source and channel', () => {
  assert.equal(eas.cli.appVersionSource, 'local');
  assert.equal(eas.build.production.channel, 'production');
  assert.equal(eas.build.production.android.buildType, 'app-bundle');
});

console.log(`Release pipeline smoke: ${passed}/${passed} passed`);
