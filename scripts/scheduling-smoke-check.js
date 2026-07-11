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

const runtimeBarrelPath = path.join(engineRoot, "index.ts");
const approvedRuntimeBarrelModules = [
  "features",
  "types",
  "defaults",
  "staffDirectoryMapper",
  "profileValidation",
  "settingsSchema",
  "schedulingRules",
  "schedulingRuleDefaults",
  "schedulingRuleValidation",
  "planningPeriod",
  "schedulingCoreTypes",
  "schedulingPeriodUtils",
  "schedulingCapacityEngine",
  "schedulingFeasibilityReport",
  "schedulingDraftGenerator",
  "schedulingDraftValidator",
  "schedulingOwnerSummary",
  "scheduleBuilderModel",
  "production/schedulingSettings",
  "production/schedulingCodeCatalog",
  "production/schedulingWorkforce",
  "production/schedulingEmployeeIdentity",
  "production/schedulingCapacity",
  "production/schedulingCoverage",
  "production/schedulingLeave",
  "production/schedulingPlans",
  "production/schedulingExceptions",
  "production/schedulingPreviousContext",
  "production/schedulingGenerationEngine",
  "production/schedulingValidation",
  "production/schedulingReport",
  "production/schedulingDraftSnapshot",
  "production/schedulingManualEdits",
  "production/schedulingReviewLifecycle",
  "production/schedulingApprovedExportModel",
  "production/schedulingCalendarProjection",
  "production/schedulingChunking",
  "production/schedulingApprovedWorkbook",
];
const runtimeBarrel = fs.readFileSync(runtimeBarrelPath, "utf8");
const runtimeBarrelModules = [...runtimeBarrel.matchAll(/export\s+\*\s+from\s+["']\.\/([^"']+)["']/g)].map(
  (match) => match[1],
);

if (runtimeBarrelModules.length !== approvedRuntimeBarrelModules.length) {
  throw new Error(
    `Production scheduling barrel export count changed. Expected ${approvedRuntimeBarrelModules.length}, received ${runtimeBarrelModules.length}.`,
  );
}

for (const moduleName of runtimeBarrelModules) {
  if (!approvedRuntimeBarrelModules.includes(moduleName)) {
    throw new Error(`Unapproved production scheduling barrel export: ${moduleName}`);
  }
}

const forbiddenRuntimeModulePattern = /smokeTest|smokeTestRegistry|preview|design|dryRun|localScheduleBoard|emulator|fixture|sample|dummy/i;
const forbiddenNodeImportPattern = /(?:from\s+["'](?:node:)?(?:fs|path)["']|require\(\s*["'](?:node:)?(?:fs|path)["']\s*\)|import\(\s*["'](?:node:)?(?:fs|path)["']\s*\))/;

if (forbiddenRuntimeModulePattern.test(runtimeBarrel) || forbiddenNodeImportPattern.test(runtimeBarrel)) {
  throw new Error("Production scheduling barrel contains a forbidden runtime boundary reference.");
}

const productionSchedulingRoots = [
  "app/ScheduleBuilderScreen.tsx",
  "app/scheduleBuilderService.ts",
  "app/SchedulingEmployeeProfilesReadinessScreen.tsx",
  "app/SchedulingEmployeeProfileEditorScreen.tsx",
  "app/SchedulingMasterDataScreen.tsx",
  "app/SchedulingOwnerWorkflowScreen.tsx",
  "app/schedulingOwnerWorkflowRuntime.ts",
  "app/schedulingOwnerWorkflowService.ts",
  "app/schedulingProfileService.ts",
  "app/schedulingFirestoreSerialization.ts",
  "app/schedulingEngine/index.ts",
].map((file) => path.join(root, file));

function resolveLocalModule(importer, specifier) {
  if (!specifier.startsWith(".")) return null;

  const base = path.resolve(path.dirname(importer), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];

  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) || null;
}

function localModuleSpecifiers(source) {
  const specifiers = [];
  const patterns = [
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /(?:require|import)\(\s*["']([^"']+)["']\s*\)/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  }

  return specifiers;
}

const reachableProductionModules = new Set();
const pendingProductionModules = [...productionSchedulingRoots];

while (pendingProductionModules.length > 0) {
  const file = pendingProductionModules.pop();
  if (!file || reachableProductionModules.has(file)) continue;
  if (!fs.existsSync(file)) throw new Error(`Production scheduling root is missing: ${file}`);

  reachableProductionModules.add(file);
  const source = fs.readFileSync(file, "utf8");
  const relativePath = path.relative(root, file).replaceAll("\\", "/");

  if (forbiddenNodeImportPattern.test(source)) {
    throw new Error(`Node-only import is reachable from production scheduling: ${relativePath}`);
  }

  for (const specifier of localModuleSpecifiers(source)) {
    const resolved = resolveLocalModule(file, specifier);
    if (!resolved) continue;

    const resolvedRelativePath = path.relative(root, resolved).replaceAll("\\", "/");
    if (forbiddenRuntimeModulePattern.test(resolvedRelativePath)) {
      throw new Error(`Forbidden module is reachable from production scheduling: ${resolvedRelativePath}`);
    }

    pendingProductionModules.push(resolved);
  }
}

const smokeRegistryResolvedPath = path.normalize(registryPath);
if ([...reachableProductionModules].some((file) => path.normalize(file) === smokeRegistryResolvedPath)) {
  throw new Error("Smoke test registry is reachable from the production scheduling graph.");
}

const appSource = fs.readFileSync(path.join(root, "App.tsx"), "utf8");
const profileSource = fs.readFileSync(path.join(root, "app", "ProfileScreen.tsx"), "utf8");
const builderSource = fs.readFileSync(path.join(root, "app", "ScheduleBuilderScreen.tsx"), "utf8");
const builderServiceSource = fs.readFileSync(path.join(root, "app", "scheduleBuilderService.ts"), "utf8");
const mapperSmokeSource = fs.readFileSync(path.join(engineRoot, "staffDirectoryMapperSmokeTest.ts"), "utf8");

if (!appSource.includes('name="ScheduleBuilder"') || !appSource.includes("component={ScheduleBuilderScreen}")) {
  throw new Error("ScheduleBuilder is not registered as the production scheduling route.");
}

for (const legacyRoute of ["SchedulingEngineWorkbench", "SchedulingRunPreview", "SchedulingProfileReview"]) {
  if (appSource.includes(`name="${legacyRoute}"`)) {
    throw new Error(`Legacy scheduling route remains registered in the production navigator: ${legacyRoute}`);
  }
}

if (!profileSource.includes("navigation.navigate('ScheduleBuilder', { user })")) {
  throw new Error("Profile does not open ScheduleBuilder as the production scheduling entry.");
}

if (/navigation\.navigate\(['"]Scheduling(?!EmployeeProfilesReadiness|EmployeeProfileEditor|MasterData|OwnerWorkflow)/.test(profileSource)) {
  throw new Error("Profile exposes a non-production scheduling route.");
}

if (!profileSource.includes("canOwnerPreviewSchedulingEngine(ownerOrOperation)") || !builderSource.includes("actor.role === 'owner' || actor.role === 'operation'")) {
  throw new Error("Scheduling preparation is not gated to Owner and Operation roles.");
}

if (!builderSource.includes("publishText !== 'ISSUE SCHEDULE'") || !builderServiceSource.includes("actor.role !== 'owner'")) {
  throw new Error("Owner-only publish confirmation changed.");
}

if (!mapperSmokeSource.includes('result.employee.employeeId === "001306"')) {
  throw new Error("Leading-zero employee ID preservation coverage is missing.");
}

const forbiddenLegacyCollections = [
  "employeeRosters",
  "rosterDailyCoverage",
  "rosterUploads",
  "swapAvailabilityIndex",
  "onCallDaily",
];

for (const file of reachableProductionModules) {
  const source = fs.readFileSync(file, "utf8");
  const forbiddenCollection = forbiddenLegacyCollections.find((collectionName) => source.includes(collectionName));
  if (forbiddenCollection) {
    throw new Error(
      `Forbidden legacy collection is referenced by production scheduling: ${forbiddenCollection} in ${path.relative(root, file)}`,
    );
  }
}

console.log(`Production scheduling boundary passed. Reachable modules: ${reachableProductionModules.size}.`);
console.log(`Production scheduling barrel exports: ${runtimeBarrelModules.length}.`);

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
