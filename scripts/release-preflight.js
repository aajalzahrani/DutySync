const fs = require('fs');
const path = require('path');

const root = process.cwd();
let failures = 0;
let passes = 0;

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8').replace(/^\uFEFF/, '');
}

function json(relativePath) {
  return JSON.parse(read(relativePath));
}

function check(condition, message) {
  if (condition) {
    passes += 1;
    console.log(`PASS: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

function pluginOptions(expo, name) {
  const entry = (expo.plugins || []).find((item) => (
    item === name || (Array.isArray(item) && item[0] === name)
  ));
  return Array.isArray(entry) ? entry[1] || {} : entry ? {} : null;
}

const appJson = json('app.json');
const expo = appJson.expo || appJson;
const eas = json('eas.json');
const packageJson = json('package.json');
const gradle = read('android/app/build.gradle');
const gradleProperties = read('android/gradle.properties');
const strings = read('android/app/src/main/res/values/strings.xml');
const manifest = read('android/app/src/main/AndroidManifest.xml');
const nativeBiometricRuntime = read('app/security/biometricRuntime.native.ts');
const easIgnore = fs.existsSync(path.join(root, '.easignore')) ? read('.easignore') : '';

const version = String(expo.version || '').trim();
const androidBuild = Number(expo.android?.versionCode);
const iosBuildRaw = String(expo.ios?.buildNumber || '').trim();
const iosBuild = Number(iosBuildRaw);
const projectId = String(expo.extra?.eas?.projectId || '').trim();
const expectedUpdatesUrl = `https://u.expo.dev/${projectId}`;

check(/^\d+\.\d+\.\d+$/.test(version), `app.json version is semantic (${version || 'missing'})`);
check(Number.isInteger(androidBuild) && androidBuild > 0, `Android versionCode is a positive integer (${expo.android?.versionCode})`);
check(/^\d+$/.test(iosBuildRaw) && Number.isInteger(iosBuild) && iosBuild > 0, `iOS buildNumber is a positive integer (${iosBuildRaw || 'missing'})`);
check(androidBuild === iosBuild, `Android and iOS build numbers are unified (${androidBuild} / ${iosBuild})`);
check(JSON.stringify(expo.runtimeVersion) === JSON.stringify({ policy: 'appVersion' }), 'runtimeVersion policy is appVersion');
check(eas.cli?.appVersionSource === 'local', 'EAS appVersionSource remains local');
check(eas.build?.production?.channel === 'production', 'EAS production build targets the production channel');
check(eas.build?.production?.android?.buildType === 'app-bundle', 'EAS production Android artifact type remains app-bundle');
check(Boolean(projectId), 'EAS projectId is present');
check(expo.updates?.url === expectedUpdatesUrl, 'Expo updates URL matches the EAS projectId');

const dynamicConfigCandidates = ['app.config.js', 'app.config.ts', 'app.config.mjs', 'app.config.cjs'];
const dynamicConfigs = dynamicConfigCandidates.filter((name) => fs.existsSync(path.join(root, name)));
check(dynamicConfigs.length === 0, `No dynamic app.config.* overrides the single source of truth${dynamicConfigs.length ? ` (${dynamicConfigs.join(', ')})` : ''}`);

check(!fs.existsSync(path.join(root, 'ios')), 'No checked-in native iOS project can override app.json version/build values');
check(/(^|\r?\n)ios\/(\r?\n|$)/m.test(easIgnore), '.easignore keeps iOS native output out of EAS source uploads');
check(/(^|\r?\n)android\/(\r?\n|$)/m.test(easIgnore), '.easignore keeps local Android native output out of EAS iOS source uploads');

check(/def dutySyncAppConfigFile = new File\(rootProject\.projectDir\.parentFile, "app\.json"\)/.test(gradle), 'Gradle reads app.json directly');
check(/versionCode dutySyncVersionCode/.test(gradle), 'Android versionCode is derived from app.json');
check(/versionName dutySyncVersionName/.test(gradle), 'Android versionName is derived from app.json');
check(/resValue "string", "expo_runtime_version", dutySyncVersionName/.test(gradle), 'Android native runtime resource is derived from app.json version');
check(!/versionCode\s+\d+/.test(gradle), 'Android build.gradle contains no hard-coded numeric versionCode');
check(!/versionName\s+"[^"]+"/.test(gradle), 'Android build.gradle contains no hard-coded versionName');
check(!/expo_runtime_version/.test(strings), 'strings.xml contains no independent hard-coded Expo runtime');
check(/EXPO_RUNTIME_VERSION" android:value="@string\/expo_runtime_version"/.test(manifest), 'Android manifest reads runtime from the generated resource');
check(/expo\.modules\.updates\.ENABLED" android:value="true"/.test(manifest), 'Expo Updates is enabled in Android native config');
check(/EXPO_UPDATES_CHECK_ON_LAUNCH" android:value="ALWAYS"/.test(manifest), 'Android checks for OTA updates on launch');
check(/expo-channel-name&quot;:&quot;production/.test(manifest), 'Android production channel header is embedded');

const buildProperties = pluginOptions(expo, 'expo-build-properties');
check(Boolean(buildProperties), 'expo-build-properties plugin is configured');
check(buildProperties?.android?.compileSdkVersion === 36, 'Expo Android compileSdkVersion is 36');
check(buildProperties?.android?.targetSdkVersion === 36, 'Expo Android targetSdkVersion is 36');
check(buildProperties?.android?.minSdkVersion === 24, 'Expo Android minSdkVersion is 24');
check(/android\.compileSdkVersion=36/.test(gradleProperties), 'Native Android compileSdkVersion is 36');
check(/android\.targetSdkVersion=36/.test(gradleProperties), 'Native Android targetSdkVersion is 36');
check(/android\.minSdkVersion=24/.test(gradleProperties), 'Native Android minSdkVersion is 24');

const localAuthPlugin = pluginOptions(expo, 'expo-local-authentication');
check(Boolean(localAuthPlugin), 'expo-local-authentication plugin is configured');
check(/DutySync.*Face ID/i.test(String(localAuthPlugin?.faceIDPermission || '')), 'iOS Face ID usage text is configured for DutySync');
const sdkLocalAuthRange = json('node_modules/expo/bundledNativeModules.json')['expo-local-authentication'];
const installedLocalAuthVersion = json('node_modules/expo-local-authentication/package.json').version;
check(/^~\d+\.\d+\.\d+$/.test(sdkLocalAuthRange || '')
  && packageJson.dependencies?.['expo-local-authentication'] === sdkLocalAuthRange
  && require('semver').satisfies(installedLocalAuthVersion, sdkLocalAuthRange),
  `Local authentication matches the installed Expo SDK pin (${sdkLocalAuthRange}; installed ${installedLocalAuthVersion})`);
check(/disableDeviceFallback:\s*false/.test(nativeBiometricRuntime), 'System device credential fallback is enabled');
check(/biometricsSecurityLevel:\s*'strong'/.test(nativeBiometricRuntime), 'Android biometric security remains strong');
check(/fallbackLabel:\s*'Use Passcode'/.test(nativeBiometricRuntime), 'iOS system passcode fallback remains visible');

check(packageJson.scripts?.['android:aab'] === 'npm run release:android', 'android:aab cannot bump versions as a build side effect');
check(packageJson.scripts?.['android:dev'] === 'expo run:android', 'android:dev cannot bump production versions');
check(!/bump:version/.test(String(packageJson.scripts?.['release:android'] || '')), 'release:android never bumps versions implicitly');

console.log('');
console.log('============================================================');
console.log(' DUTYSYNC RELEASE PREFLIGHT');
console.log('============================================================');
console.log(`Version : ${version}`);
console.log(`Build   : ${androidBuild}`);
console.log(`Passed  : ${passes}`);
console.log(`Failed  : ${failures}`);
console.log('============================================================');

if (failures) {
  console.error('RELEASE BLOCKED: resolve every failed preflight check before building or submitting.');
  process.exit(1);
}

console.log('RELEASE PREFLIGHT PASSED.');
