const fs = require('fs');

const APP_JSON_PATH = 'app.json';

function fail(message) {
  console.error(`RELEASE VERSION BLOCKED: ${message}`);
  process.exit(1);
}

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
}

function assertPositiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) fail(`${label} must be a positive integer.`);
  return parsed;
}

function nextPatchVersion(value) {
  const match = String(value || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) fail(`expo.version must be semantic x.y.z; found "${value}".`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

const config = readJson(APP_JSON_PATH);
const expo = config.expo || config;

if (JSON.stringify(expo.runtimeVersion) !== JSON.stringify({ policy: 'appVersion' })) {
  fail('runtimeVersion must remain {"policy":"appVersion"} before bumping a production release.');
}

expo.android = expo.android || {};
expo.ios = expo.ios || {};

const androidBuild = assertPositiveInteger(expo.android.versionCode, 'expo.android.versionCode');
const iosBuild = assertPositiveInteger(expo.ios.buildNumber, 'expo.ios.buildNumber');

if (androidBuild !== iosBuild) {
  fail(`Android versionCode (${androidBuild}) and iOS buildNumber (${iosBuild}) are not unified.`);
}

const nextVersion = nextPatchVersion(expo.version);
const nextBuild = androidBuild + 1;

expo.version = nextVersion;
expo.android.versionCode = nextBuild;
expo.ios.buildNumber = String(nextBuild);

fs.writeFileSync(APP_JSON_PATH, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

console.log('DutySync release version advanced from the single source of truth:');
console.log(`version: ${nextVersion}`);
console.log(`android versionCode: ${nextBuild}`);
console.log(`ios buildNumber: ${nextBuild}`);
console.log('Native Android version/runtime values are derived from app.json at Gradle build time.');
console.log('Run "npm run release:preflight" before any production build.');
