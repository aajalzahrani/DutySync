const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

const root = process.cwd();
const registryPath = path.join(root, "app", "schedulingEngine", "smokeTestRegistry.ts");

if (!fs.existsSync(registryPath)) {
  throw new Error(`Smoke registry not found: ${registryPath}`);
}

const registry = fs.readFileSync(registryPath, "utf8");
const names = [...registry.matchAll(/name:\s*"([^"]+)"/g)].map((match) => match[1]);
const duplicateNames = names.filter((name, index) => names.indexOf(name) !== index);

if (names.length === 0) {
  throw new Error("No scheduling smoke tests were found in smokeTestRegistry.ts");
}

if (duplicateNames.length > 0) {
  throw new Error(`Duplicate scheduling smoke test names found: ${[...new Set(duplicateNames)].join(", ")}`);
}

const engineRoot = path.join(root, "app", "schedulingEngine");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

const tsFiles = walk(engineRoot).filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"));
const firebaseImportFiles = tsFiles.filter((file) => {
  const content = fs.readFileSync(file, "utf8");
  return /from\s+["']firebase\/firestore["']/.test(content);
});

const allowedFirebaseImport = path.join(engineRoot, "isolatedEmulatorDraftAdapter", "isolatedFirebaseDraftImports.ts");
const unexpectedFirebaseImports = firebaseImportFiles.filter((file) => path.normalize(file) !== path.normalize(allowedFirebaseImport));

if (unexpectedFirebaseImports.length > 0) {
  throw new Error(`Unexpected Firebase imports found:\n${unexpectedFirebaseImports.join("\n")}`);
}

const output = childProcess.spawnSync("npx", ["tsc", "--noEmit"], {
  cwd: root,
  shell: process.platform === "win32",
  stdio: "inherit",
});

if (output.status !== 0) {
  process.exit(output.status || 1);
}

console.log(`Scheduling smoke check passed. Registered smoke tests: ${names.length}.`);
console.log(`Firebase import boundary files: ${firebaseImportFiles.length}.`);
