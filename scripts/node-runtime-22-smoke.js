"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative));
const readText = (relative) => read(relative).toString("utf8");
const readJson = (relative) => JSON.parse(readText(relative));
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex").toUpperCase();
const fileSha256 = (relative) => sha256(read(relative));

let passed = 0;
function check(label, callback) {
  callback();
  passed += 1;
  console.log(`PASS ${label}`);
}

function countBy(items, key) {
  return items.reduce((result, item) => {
    const value = String(item?.[key] ?? "<unset>");
    result[value] = Number(result[value] || 0) + 1;
    return result;
  }, {});
}

function walkJavaScript(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules") return [];
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return walkJavaScript(absolute);
    return entry.isFile() && entry.name.endsWith(".js") ? [absolute] : [];
  });
}

function reviewedFunctionSource(relative, bytes) {
  // Current source stays byte-pinned; recover the exact historical Dashboard
  // bytes before BOTH the per-file assertion and the complete corpus digest.
  const canonical = relative === 'functions/shiftEventMutation.js'
    ? require('./helpers/reviewed-events-shift-mutation-r1-r2.cjs').originalShiftEventMutation(require('./helpers/reviewed-hanin-faisal-coverage-delta.cjs').undo(relative, bytes))
    : relative === 'functions/dashboardCoverageRead.js'
    ? require('./helpers/reviewed-dashboard-universal-visibility-r1.cjs').originalCoverageRead(bytes)
    : bytes;
  const reviewed=relative === 'functions/shiftEventMutation.js' ? canonical : m13Review.original(relative, canonical);
  return require('./helpers/b137-approved18-source-provenance.cjs').originalNode22Backend(relative,reviewed);
}

const approvedB137Modules=require('./helpers/b137-approved18-new-modules.cjs');
approvedB137Modules.verify();
function functionJavaScriptDigest(replacement = null, reviewedViewAs = null) {
  const files = walkJavaScript(path.join(root, "functions")).sort().filter(absolute=>{const rel=path.relative(root,absolute).replace(/\\/g,'/');return !m13Review.isAdded(rel) && !approvedB137Modules.files.includes(rel) && !['functions/historicalAdministrativeClosure.js','functions/historicalCutoffClassifier.js',
    // Reviewed prospective Education helper: proved separately below; never part of historical baseline.
    'functions/educationTimingPolicy.js'].includes(rel)
    && (!reviewedViewAs||!require('./helpers/reviewed-dashboard-coverage-r3.cjs').newSourceFiles.includes(rel));});
  const hash = crypto.createHash("sha256");
  files.forEach((absolute) => {
    const relative = path.relative(root, absolute).replace(/\\/g, "/");
    hash.update(relative);
    hash.update("\0");
    hash.update(replacement && relative === "functions/loadStatsMutation.js" ? replacement
      : reviewedViewAs && Object.hasOwn(reviewedViewAs, relative) ? reviewedViewAs[relative] : reviewedFunctionSource(relative,fs.readFileSync(absolute)));
    hash.update("\0");
  });
  return { files, sha256: hash.digest("hex").toUpperCase() };
}

const functionsPackage = readJson("functions/package.json");
const functionsLock = readJson("functions/package-lock.json");
const firebaseConfig = readJson("firebase.json");
const appConfig = readJson("app.json");
const easConfig = readJson("eas.json");
const contract = readJson("scripts/firebase-production-release-gate.contract.json");
const releaseV7=require('./helpers/v7-release-compat.cjs');
const historicalContract=releaseV7.historicalContract(contract);
const reviewedInventory = require('./helpers/r3-function-inventory.cjs')(historicalContract);
const dashboardReview=require('./helpers/reviewed-dashboard-coverage-r3.cjs');
dashboardReview.verify();
const m13Review=require("./helpers/reviewed-m13-production-delta.cjs");
m13Review.verifySource();
m13Review.verifyContract(historicalContract);
const expectedFunctions = historicalContract.expectedFunctions || [];
const stagedA = contract.stagedRelease?.wave === 'R3_TRUSTED_CALLABLE';
const stagedR3 = stagedA;
const legacyFunctions = reviewedInventory.original;
const newTrusted = reviewedInventory.added;
const candidate = readJson('scripts/internal-build-candidate.contract.json');
assert.equal(candidate.purpose, 'INTERNAL_COMPATIBILITY_ONLY_NOT_PRODUCTION_APPROVAL');
assert.equal(candidate.productionReady, false);

check("Functions package is CommonJS and uses Node 22", () => {
  assert.equal(functionsPackage.main, "index.js");
  assert.notEqual(functionsPackage.type, "module");
  assert.equal(functionsPackage.engines?.node, "22");
});

check("Functions lock root metadata uses Node 22", () => {
  assert.equal(functionsLock.packages?.[""]?.engines?.node, "22");
});

check("Firebase runtime source is not overridden in firebase.json", () => {
  const definitions = Array.isArray(firebaseConfig.functions) ? firebaseConfig.functions : [firebaseConfig.functions || {}];
  assert.ok(definitions.length > 0);
  definitions.forEach((definition) => assert.equal(definition?.runtime, undefined));
});

check("release contract requires Node 22 and firebase-functions 6.6.0", () => {
  assert.equal(contract.expectedRuntime?.functionsNode, "22");
  assert.equal(contract.expectedRuntime?.firebaseFunctions, "6.6.0");
});

check("149 original + one History + one R3 Callable Function are Node 22 and exact", () => {
  assert.equal(legacyFunctions.length,149);
  assert.equal(reviewedInventory.history.length,1);
  assert.equal(newTrusted.length,1);
  assert.equal(reviewedInventory.deferred.length,5);
  assert.equal(reviewedInventory.management.length,3);
  assert.equal(reviewedInventory.preserved155.length,155);
  assert.equal(reviewedInventory.educationReads.length,1);
  assert.equal(expectedFunctions.length,167);
  assert.deepEqual(countBy(legacyFunctions,"runtime"),{nodejs22:149});
  assert.deepEqual(countBy(expectedFunctions,"runtime"),{nodejs22:167});
  assert.ok(expectedFunctions.every(item=>item.runtime!=="nodejs20"));
});

check("Function names match the current reviewed topology", () => {
  const digest = sha256(legacyFunctions.map((item) => item.name).sort().join("\n"));
  assert.equal(digest, "D5B8BAE9BCE2AAF5EE4E47EB57E1C5C08F0F18E7A4951A7C875DAF575CBA2FEA");
});

check("Function generations are 45 Gen1 and 104 Gen2", () => {
  assert.deepEqual(countBy(legacyFunctions, "version"), { v1: 45, v2: 104 });
});

check("Function trigger topology is unchanged", () => {
  assert.deepEqual(countBy(legacyFunctions, "trigger"), {
    callable: 108,
    https: 2,
    "providers/cloud.firestore/eventTypes/document.create": 3,
    "providers/cloud.firestore/eventTypes/document.update": 2,
    "providers/cloud.firestore/eventTypes/document.write": 16,
    scheduled: 12,
    taskQueue: 6,
  });
});

check("Function region and memory topology is unchanged", () => {
  assert.deepEqual(countBy(legacyFunctions, "location"), { "us-central1": 149 });
  assert.deepEqual(countBy(legacyFunctions, "memory"), { 256: 138, 512: 8, 1024: 3 });
});

check("all non-runtime topology fields are unchanged", () => {
  const invariant = legacyFunctions.map((source) => { const item = { ...source }; delete item.runtime; return item; });
  assert.equal(sha256(JSON.stringify(invariant)), "B77F870C00666B25E9F7B2AC2C3130BDAC10EC6C76053DF85A3CFE786B5DC8F8");
});


check("Trusted Callable is the only new R3 export; no new Eventarc trigger", () => {
  assert.deepEqual(newTrusted.map(x=>x.name).sort(),['r3MutateClientWorkflow']);
  assert.equal(contract.stagedRelease.productionRulesApproved,false);
  assert.equal(contract.stagedRelease.productionOtaApproved,false);
  assert.equal(contract.stagedRelease.manpowerTriggersApproved,false);
  assert.deepEqual(contract.stagedRelease.approvedEndpoints,['getMyNotificationHistory']);
  assert.equal(reviewedInventory.deferred.length,5);
  assert.equal(reviewedInventory.management.length,3);
  assert.equal(expectedFunctions.length,167);
});

// The historical internal-build inventory remains immutable. Every R3
// difference from that snapshot is enumerated by path and SHA256 below;
// unrelated source bytes must still match the original individual pins.
const r3FunctionPins = Object.freeze({
  "functions/educationCoverageCallable.js": "86DAF7C6DC8EF1FB5C21B80175CCA981B3CDF1920702529C6272E56445EA6F05",
  // 9D read-only action: additive helper + existing authorized dispatcher only.
  "functions/educationCoverageRead.js": "A248D4ED84F9A2E568117348C250F83A8118C65718AA1FAA7A775DDCD3C877F5",
  "functions/educatorHub.js": "59F28A73D3820EF2CFD45249C4561B46A4F2B84128EC9F56013F980C2F8DC860",
  "functions/educatorSummative.js": "E46FF82907BB0A87AF24BD0D4DD0905A336156C8EC3F4E3BDB05574535172BA1",
  "functions/operationsPulseReadModel.js": "9BD0F36C9F9332B89B3D8EAF3B2E5F3F963CDC98C35ECF4C953192EAF9E33511",
  "functions/employeeDirectoryRead.js": "A18D0C2757B8778B5543B0710710CACABC9116EABDE65E0FE7C93B110295AAD5",
  "functions/manpowerOperationalReadModel.js": "B2CD8B5D5339888AE501D5C41EDD50AA2F81107A8EC7A0CC7F9784B2A9210276",
  "functions/loadStatsMutation.js": "1A2F8B4EFB586E7431C22F80A14A90807302C9B99C9EC6E3825D39BD23D82B0D",
  "functions/shiftEventMutation.js": "BB14108BA8FF0EB727E407AC98F870D25A59D59600E2ACD7CE91D5E69ACC78F5",
  "functions/employeeAuthorityMutation.js": "27E7895EEE36980E8FC980C5D915440E90E874AAE846FE5201E7323EF38F259A",
  "functions/manpowerVacationBookingMutation.js": "9F4021F40A61748B37CE671F8D9FE4ADCB8A64A123961F2D48730AF18C4AD0CF",
  "functions/index.js": "A50AF51EF204483742E301E640E4959B8E233A7DF3814BE85A23AA0B794526CB",
  "functions/notificationHistory.js": "E5319055FDD0A68A2F78EA2E3695A1BD9C37FE84E3378B917AA12DEF2A6671DD",
  "functions/notificationInboxAccess.js": "41F7F78CC4B0173BF2DAB67E2D618E8B380DCFB9FFDAC2F1114D7DF0C06F7008",
  "functions/notificationRecipientAuthority.js": "5B4793800670D19DB2592A187C2FAFC61BA75A4A607967413D17F25FFC0F4D50",
  "functions/notificationReliability.js": "F7BDBD5D4E686311CE9EC99BE0F151FA2842789AFF4BF7F8017ED005AB69FB9A",
  "functions/personnelSubmission.js": "D7325A7CAC9BD06CA911101EE774182EE0795424F69A6E7CC38F490443FA1621",
  "functions/r3NotificationIntegrity.js": "7112E5ED42C5439CE11FE057F948BFD14F71A7C012B9E58C1E9097AC48EAF644",
  "functions/r3LegacyPushTransition.js": "E3B4A9CAE011997B06B6955840FDF36B24BE32F53E9397170D98E20CCEE391BD",
  "functions/r3DeviceAttestation.js": "C927875B3255E24A636A87D623BF7B83766CBA045E984A2009A9BF71B6ACD684",
  "functions/r3PushAttempt.js": "461E6822FF0F0BCC6BDF24E2B43A5DE42F4AB150498B3B63059BBCAE5CF38FB2",
  "functions/r3TrustedWorkflow.js": "4B92B0CAB807974028075D3035F82D7D508681FDE5B8A41B7040B4A8B31BEB2A",
  "functions/swapDecision.js": "0547F1EB3D9186B2C9B8E2E3C8146C7CC95CC3F0E75652F3B26C124225C32D70"
});
check("Function implementation matches the immutable baseline plus reviewed R3 source", () => {
  const source=functionJavaScriptDigest();
  const expected={...candidate.functionSources};
  expected['functions/notificationIdentityConsistency.js']='83F4AD64B3558F765B3AD636474E190A909349CA88197094F2BDBC200A3CF4D8';
  Object.assign(expected,r3FunctionPins);
  Object.assign(expected,Object.fromEntries(Object.entries(dashboardReview.sourcePins).filter(([file])=>file.startsWith('functions/'))));
  // The reviewed Manager Scope fix changes exactly one protected backend file.
  // Keep the historical Node 22 corpus proof immutable with a SHA-pinned preimage.
  const managerScopeBefore = read('scripts/reviewed-manager-scope-before.txt');
  assert.equal(sha256(managerScopeBefore), '2A631011DB4B265CE82E6982B3B9A5B29CE31B64E9921753E064BFDFADBE8597',
    'Immutable pre-permission-repair accessPrincipal.js source');
  expected['functions/accessPrincipal.js'] = 'BE98EE1A0A1646BA4EDAFC6001EF0BDBDF4E190C3A4FEB032E51225C8C970FCD';
  const names=source.files.map(file=>path.relative(root,file).replace(/\\/g,'/')).sort();
  assert.deepEqual(names,Object.keys(expected).sort(),'Functions files unexpected or missing');
  for(const file of names)assert.equal(sha256(reviewedFunctionSource(file,read(file))),expected[file],file);
  assert.equal(source.files.length,93);
  const reviewedBefore = read('scripts/reviewed-loadstats-mutation-before.txt');
  assert.equal(sha256(reviewedBefore),'BF2341A64B7485D3A5459FA334061B529F803133D5B0E24DCC2CF25AA6FF5439',
    'Immutable preimage for Load Stats source must match audited baseline');
    const pulseBefore = read('scripts/reviewed-view-as-pulse-before.txt');
  assert.equal(sha256(pulseBefore),'3B03213995775C796AF8650AF5EDE9A6FF13FD29F3CDF93AE9BF099F765B96AB','Immutable View As operationsPulseReadModel.js preimage');
  const directoryBefore = read('scripts/reviewed-view-as-directory-before.txt');
  assert.equal(sha256(directoryBefore),'79B56A0FD34D7186EDF9BF8E1BE86E48854AD9B2C73F5192430B5BE5A88AE559','Immutable View As employeeDirectoryRead.js preimage');
  // Exact October 30 pre-change Summative implementation for the immutable historical digest.
  const summativeBefore = read('scripts/reviewed-education-timing-summative-before.txt');
  assert.equal(sha256(summativeBefore), 'EB21133E43054CE80A53F22F1283918A1AE12784A52C9C63B24D16AEE4A20E83', 'Education timing historic Summative source must be pinned');
  const educatorBefore = read('scripts/reviewed-9d-weekend-before.txt');
  assert.equal(sha256(educatorBefore),'7BC55081A61016C452F0C5A8D882FCA21F90B9EB70F636744F8B03B0C44ADA0E',
    'Exact pre-9D-weekend source; new weekend authority is independently Emulator-tested');
  assert.equal(functionJavaScriptDigest(reviewedBefore, {
    'functions/educatorHub.js': educatorBefore,
    'functions/educatorSummative.js': summativeBefore,
    'functions/index.js': require('./helpers/reviewed-notification-release-delta.cjs')('functions/index.js', dashboardReview.canonicalIndex(read('functions/index.js'))),
    'functions/operationsPulseReadModel.js': pulseBefore,
    'functions/employeeDirectoryRead.js': directoryBefore,
    'functions/accessPrincipal.js': managerScopeBefore,
  }).sha256,
    '7193A88827F66C68ED07EFAB87763C741D78A3FB479D99B7580407689691A694',
    'The remaining 86 backend JS files plus four SHA-pinned preimages must match the original immutable runtime fingerprint');
  assert.notEqual(source.sha256, '7193A88827F66C68ED07EFAB87763C741D78A3FB479D99B7580407689691A694',
    'Reviewed Load Stats backend delta must be present');
});

check('Education timing helper matches independently reviewed SHA256', () => {
  assert.equal(fileSha256('functions/educationTimingPolicy.js'), 'A0C699133A7732DC552AAC2B05D6CFD97131EF08B827E93297FFAD74A4985715');
});

check("Functions dependency declarations match the reviewed server document runtime", () => {
  assert.deepEqual(functionsPackage.dependencies, {
    "@napi-rs/canvas": "0.1.100",
    "firebase-admin": "^12.7.0",
    "firebase-functions": "^6.1.2",
    "google-auth-library": "11.1.0",
    jsqr: "1.4.0",
    "pdfjs-dist": "5.4.624",
    xlsx: "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz",
  });
  assert.deepEqual(functionsLock.packages?.[""]?.dependencies, functionsPackage.dependencies);
});

check("installed Functions dependency versions match the reviewed server document runtime", () => {
  assert.equal(functionsLock.packages?.["node_modules/@napi-rs/canvas"]?.version, "0.1.100");
  assert.equal(functionsLock.packages?.["node_modules/firebase-functions"]?.version, "6.6.0");
  assert.equal(functionsLock.packages?.["node_modules/firebase-admin"]?.version, "12.7.0");
  assert.equal(functionsLock.packages?.["node_modules/google-auth-library"]?.version, "11.1.0");
  assert.equal(functionsLock.packages?.["node_modules/jsqr"]?.version, "1.4.0");
  assert.equal(functionsLock.packages?.["node_modules/pdfjs-dist"]?.version, "5.4.624");
  assert.equal(functionsLock.packages?.["node_modules/xlsx"]?.version, "0.20.3");
  assert.equal(functionsLock.packages?.["node_modules/xlsx"]?.integrity, "sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==");
});

check("reviewed R3 Rules retain the composition and the live-vs-candidate HOLD", () => {
  require('./helpers/r3-rules-consistency-review.cjs')(read('firestore.rules'),read('security/firestore.final-closure-candidate.rules'));
  assert.equal(fileSha256('firestore.rules'),contract.protectedFiles['firestore.rules']);
  assert.notEqual(fileSha256('firestore.rules'),candidate.files['firestore.rules']);
  assert.equal(contract.stagedRelease.productionRulesApproved,false);
  assert.equal(candidate.knownSecurityStatus,'HOLD_NOTIFICATION_OWNERSHIP_AND_LEGACY_TRANSITION');
  assert.equal(candidate.review.currentRulesKnownUnsafe,true);
});

check("Storage Rules are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("storage.rules"), "39C314D169956BC2E4D75B85E6F1F5F6C979DB126914F67050C925322637558E");
});

check("local index declarations retain exact SDK54 receipt plus three approved v5 Events indexes", () => {
  const current = read("firestore.indexes.json");
  // Reviewed B137 has exactly 52 indexes: the immutable v5 set of 50 plus
  // two explicitly approved Events employee-search indexes.  Recover and
  // verify BOTH historical receipts; never silently bless an extra index.
  assert.equal(sha256(current), '8F3F62FF645E89F0F0FB89C1A2C292A4042DAEFF7A9FF4F8183E941615272CD0',
    'Only the pinned B137 52-index file is approved');
  require('./helpers/index-evolution-contract.cjs')(JSON.parse(current));
  const reviewedV5 = releaseV7.historicalIndexes(current);
  assert.equal(sha256(reviewedV5), releaseV7.REVIEWED_V5_INDEX_SHA,
    'The exact reviewed 50-index v5 source must survive');
  const historical = releaseV7.historicalIndexes(reviewedV5);
  assert.equal(sha256(historical), candidate.files['firestore.indexes.json'],
    'Original SDK54 47-index receipt must remain unchanged');
});

check("root client package manifests match the exact SDK54 internal candidate", () => {
  for (const file of ['package.json','package-lock.json']) {
    const original = require('./helpers/reviewed-expo-asset-manifest-delta.cjs')(file, read(file));
    assert.equal(sha256(original), candidate.files[file], 'Original SDK54 manifest bytes remain authoritative');
  }
  const client = readJson('package.json');
  assert.deepEqual(readJson('package-lock.json').packages[''].dependencies, client.dependencies);
  for (const name of ['expo-task-manager','expo-system-ui','expo-secure-store','expo-haptics']) assert.ok(client.dependencies[name]);
});

check("Firebase project configuration is byte-for-byte unchanged", () => {
  assert.equal(fileSha256("firebase.json"), "E6F851C486F256481CEDAA73E18FDF412CB90476C89B91DFBB7F8AFB2390A864");
  assert.equal(fileSha256(".firebaserc"), "A9D5A925BBE0043DE883300DE3E32B6214FB1E1F7FCBB3EB934BFCDB52F78D36");
});

check("app runtime and isolated internal build configuration match the candidate", () => {
  const originalAppMetadata = require('./helpers/reviewed-notification-release-delta.cjs')('app.json', read('app.json'));
  assert.equal(sha256(originalAppMetadata), candidate.files['app.json']);
  assert.equal(fileSha256('eas.json'), candidate.files['eas.json']);
  assert.equal(appConfig.expo.version, '1.28.87');
  assert.equal(appConfig.expo.ios.buildNumber, '137');
  assert.equal(appConfig.expo.android.versionCode, 137);
  assert.deepEqual(appConfig.expo?.runtimeVersion, { policy: "appVersion" });
  assert.equal(easConfig.build?.production?.node, "22.23.3");
  assert.equal(sha256(JSON.stringify(easConfig.build.production)), candidate.productionBuildProfileSha256);
  assert.equal(easConfig.build['premium-internal'].node, '22.23.3');
  assert.equal(easConfig.build['premium-internal'].channel, 'premium-internal');
  assert.equal(easConfig.build['premium-internal'].distribution, 'internal');
});

check("query surface is exactly pinned after Trusted Callable migration", () => {
  const surface=require('./firebase-production-release-gate').computeQuerySurface();
  assert.deepEqual(surface,contract.querySurface);
  assert.equal(historicalContract.expectedFunctions.length,167);
  assert.equal(reviewedInventory.deferred.length,5);
  assert.equal(reviewedInventory.management.length,3);
  assert.deepEqual([...candidate.pendingFunctions].sort(),[
    'getManpowerFeatureAvailability','getManpowerOperationalCoverage','getMyNotificationHistory',
    'issueManpowerNeededAt1300','manpowerOfficialCalendarApi','mutateLoadStatsShift',
    'mutateManpowerVacationBooking','reconcileManpowerBookingOnWrite','submitManpowerNeededResponse',
    'readPublishedSchedulingCalendar',
  ].sort());
});

check("Node-sensitive source avoids removed Buffer construction", () => {
  const source = functionJavaScriptDigest().files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(source, /\bnew\s+Buffer\s*\(/);
});

console.log(`Node 22 runtime compatibility smoke passed: ${passed} assertions.`);
