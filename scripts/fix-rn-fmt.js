const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RN_ROOT = path.join(ROOT, 'node_modules', 'react-native');
const OLD_VERSION = '11.0.2';
const NEW_VERSION = '12.1.0';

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
  if (!original.includes(OLD_VERSION)) {
    return false;
  }

  const updated = original.split(OLD_VERSION).join(NEW_VERSION);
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
  console.log(`[fix-rn-fmt] Patched ${patched.length} React Native podspecs to fmt ${NEW_VERSION}:`);
  for (const file of patched) {
    console.log(`- ${file}`);
  }
} else {
  console.log('[fix-rn-fmt] No fmt podspec patches were needed.');
}
