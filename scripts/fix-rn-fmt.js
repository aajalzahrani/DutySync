const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RN_ROOT = path.join(ROOT, 'node_modules', 'react-native');
const RN_GRADLE_PLUGIN_ROOT = path.join(ROOT, 'node_modules', '@react-native', 'gradle-plugin');
const OLD_FMT_VERSION = '11.0.2';
const NEW_FMT_VERSION = '12.1.0';
const RN_VERSION_CATALOG = path.join(RN_ROOT, 'gradle', 'libs.versions.toml');
const RN_GRADLE_PLUGIN_VERSION_CATALOG = path.join(
  RN_GRADLE_PLUGIN_ROOT,
  'gradle',
  'libs.versions.toml'
);
const RN_GRADLE_PLUGIN_SETTINGS = path.join(RN_GRADLE_PLUGIN_ROOT, 'settings.gradle.kts');
const RN_GRADLE_PLUGIN_KOTLIN_FILES = [
  path.join(RN_GRADLE_PLUGIN_ROOT, 'react-native-gradle-plugin', 'build.gradle.kts'),
  path.join(RN_GRADLE_PLUGIN_ROOT, 'settings-plugin', 'build.gradle.kts'),
  path.join(RN_GRADLE_PLUGIN_ROOT, 'shared', 'build.gradle.kts'),
  path.join(RN_GRADLE_PLUGIN_ROOT, 'shared-testutil', 'build.gradle.kts'),
];
const OLD_KOTLIN_VERSION = '2.0.21';
const NEW_KOTLIN_VERSION = '2.2.10';
const OLD_API_VERSION = 'KotlinVersion.KOTLIN_1_7';
const NEW_API_VERSION = 'KotlinVersion.KOTLIN_1_9';

function collectPodspecs(dirPath, output = []) {
  if (!fs.existsSync(dirPath)) {
    return output;
  }

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectPodspecs(fullPath, output);
      continue;
    }

    if (entry.isFile() && entry.name.endsWith('.podspec')) {
      output.push(fullPath);
    }
  }

  return output;
}

function patchFile(filePath) {
  const original = fs.readFileSync(filePath, 'utf8');
  if (!original.includes(OLD_FMT_VERSION)) {
    return false;
  }

  const updated = original.split(OLD_FMT_VERSION).join(NEW_FMT_VERSION);
  if (updated === original) {
    return false;
  }

  fs.writeFileSync(filePath, updated, 'utf8');
  return true;
}

function patchVersionCatalog(filePath) {
  if (!fs.existsSync(filePath)) {
    return false;
  }

  const original = fs.readFileSync(filePath, 'utf8');
  const kotlinLine = `kotlin = "${OLD_KOTLIN_VERSION}"`;
  if (!original.includes(kotlinLine)) {
    return false;
  }

  const updated = original.replace(kotlinLine, `kotlin = "${NEW_KOTLIN_VERSION}"`);
  if (updated === original) {
    return false;
  }

  fs.writeFileSync(filePath, updated, 'utf8');
  return true;
}

function patchGradlePluginSettings() {
  if (!fs.existsSync(RN_GRADLE_PLUGIN_SETTINGS)) {
    return false;
  }

  const original = fs.readFileSync(RN_GRADLE_PLUGIN_SETTINGS, 'utf8');
  if (original.includes('useModule("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.10")')) {
    return false;
  }

  const before = `pluginManagement {\n  repositories {\n    mavenCentral()\n    google()\n    gradlePluginPortal()\n  }\n}`;
  const after = `pluginManagement {\n  repositories {\n    mavenCentral()\n    google()\n    gradlePluginPortal()\n  }\n  resolutionStrategy {\n    eachPlugin {\n      if (requested.id.id.startsWith("org.jetbrains.kotlin")) {\n        useModule("org.jetbrains.kotlin:kotlin-gradle-plugin:${NEW_KOTLIN_VERSION}")\n      }\n    }\n  }\n}`;

  if (!original.includes(before)) {
    return false;
  }

  fs.writeFileSync(RN_GRADLE_PLUGIN_SETTINGS, original.replace(before, after), 'utf8');
  return true;
}

function patchKotlinApiVersion(filePath) {
  if (!fs.existsSync(filePath)) {
    return false;
  }

  const original = fs.readFileSync(filePath, 'utf8');
  if (!original.includes(OLD_API_VERSION)) {
    return false;
  }

  const updated = original.replaceAll(OLD_API_VERSION, NEW_API_VERSION);
  if (updated === original) {
    return false;
  }

  fs.writeFileSync(filePath, updated, 'utf8');
  return true;
}

const podspecs = collectPodspecs(RN_ROOT);
const patched = [];

for (const filePath of podspecs) {
  if (patchFile(filePath)) {
    patched.push(path.relative(ROOT, filePath));
  }
}

if (patched.length > 0) {
  console.log(`[fix-rn-fmt] Patched ${patched.length} React Native podspecs to fmt ${NEW_FMT_VERSION}:`);
  for (const file of patched) {
    console.log(`- ${file}`);
  }
} else {
  console.log('[fix-rn-fmt] No fmt podspec patches were needed.');
}

const patchedCatalogs = [];

if (patchVersionCatalog(RN_VERSION_CATALOG)) {
  patchedCatalogs.push(path.relative(ROOT, RN_VERSION_CATALOG));
}

if (patchVersionCatalog(RN_GRADLE_PLUGIN_VERSION_CATALOG)) {
  patchedCatalogs.push(path.relative(ROOT, RN_GRADLE_PLUGIN_VERSION_CATALOG));
}

if (patchGradlePluginSettings()) {
  patchedCatalogs.push(path.relative(ROOT, RN_GRADLE_PLUGIN_SETTINGS));
}

for (const filePath of RN_GRADLE_PLUGIN_KOTLIN_FILES) {
  if (patchKotlinApiVersion(filePath)) {
    patchedCatalogs.push(path.relative(ROOT, filePath));
  }
}

if (patchedCatalogs.length > 0) {
  console.log(
    `[fix-rn-fmt] Patched Android Kotlin version catalogs to ${NEW_KOTLIN_VERSION}:`
  );
  for (const file of patchedCatalogs) {
    console.log(`- ${file}`);
  }
} else {
  console.log('[fix-rn-fmt] No Android Kotlin version catalog patches were needed.');
}
