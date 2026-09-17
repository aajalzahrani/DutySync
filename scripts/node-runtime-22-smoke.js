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

function functionJavaScriptDigest() {
  const files = walkJavaScript(path.join(root, "functions")).sort();
  const hash = crypto.createHash("sha256");
  files.forEach((absolute) => {
    const relative = path.relative(root, absolute).replace(/\\/g, "/");
    hash.update(relative);
    hash.update("\0");
    hash.update(fs.readFileSync(absolute));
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
const expectedFunctions = contract.expectedFunctions || [];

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

check("all 141 contracted Functions use nodejs22", () => {
  assert.equal(expectedFunctions.length, 141);
  assert.deepEqual(countBy(expectedFunctions, "runtime"), { nodejs22: 141 });
  assert.equal(contract.expectedRuntime?.functionsNode, "22");
  assert.ok(expectedFunctions.every((item) => item.runtime !== "nodejs20"));
});

check("Function names are unchanged", () => {
  const digest = sha256(expectedFunctions.map((item) => item.name).sort().join("\n"));
  assert.equal(digest, "A773476151EBC2B3DCF4483AE5F3B583FAD6BAA89B0A2B8F16D18636905C2F24");
});

check("Function generations remain 40 Gen1 and 101 Gen2", () => {
  assert.deepEqual(countBy(expectedFunctions, "version"), { v1: 40, v2: 101 });
});

check("Function trigger topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "trigger"), {
    callable: 105,
    https: 2,
    "providers/cloud.firestore/eventTypes/document.create": 3,
    "providers/cloud.firestore/eventTypes/document.update": 2,
    "providers/cloud.firestore/eventTypes/document.write": 15,
    scheduled: 10,
    taskQueue: 4,
  });
});

check("Function region and memory topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "location"), { "us-central1": 141 });
  assert.deepEqual(countBy(expectedFunctions, "memory"), { 256: 131, 512: 8, 1024: 2 });
});

check("all non-runtime topology fields are unchanged", () => {
  const invariant = expectedFunctions.map(({ runtime, ...item }) => item);
  assert.equal(sha256(JSON.stringify(invariant)), "2DCD74854FBDF38AFB367AE882611AC6E66EF404C7EA9C8E7B71373C8CFD210C");
});

check("Function implementation and explicit timeout/concurrency source matches the reviewed pre-deploy baseline", () => {
  const source = functionJavaScriptDigest();
  assert.equal(source.files.length, 43);
  assert.equal(source.sha256, "2013099A234C6E4F0E5BF7572F363C94D6EA80AF45C29A3D802AE5D9278705B9");
});

check("Functions dependency declarations remain unchanged", () => {
  assert.deepEqual(functionsPackage.dependencies, {
    "firebase-admin": "^12.7.0",
    "firebase-functions": "^6.1.2",
    xlsx: "^0.18.5",
  });
  assert.deepEqual(functionsLock.packages?.[""]?.dependencies, functionsPackage.dependencies);
});

check("installed Functions dependency versions remain unchanged", () => {
  assert.equal(functionsLock.packages?.["node_modules/firebase-functions"]?.version, "6.6.0");
  assert.equal(functionsLock.packages?.["node_modules/firebase-admin"]?.version, "12.7.0");
  assert.equal(functionsLock.packages?.["node_modules/xlsx"]?.version, "0.18.5");
});

check("Firestore Rules are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("firestore.rules"), "28CEC453920D5C3C7DF3454E72DE840F3267DD2F7FAC2D02ECC85C139D5A57F4");
});

check("Storage Rules are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("storage.rules"), "39C314D169956BC2E4D75B85E6F1F5F6C979DB126914F67050C925322637558E");
});

check("Firestore indexes are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("firestore.indexes.json"), "44E85E56E6F06D08D18CA77C9C6C6BEC6480197227A0E7A4D8C8A4D923BEDB0A");
});

check("root client package manifests are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("package.json"), "99250BBDEDC762C184FE7EED1D587569111731D035275B6285318BB39C111FA2");
  assert.equal(fileSha256("package-lock.json"), "F900E6080AC948CE6EB42479BB622BF8EC1A94266A67739F15EF117901E73CF8");
});

check("Firebase project configuration is byte-for-byte unchanged", () => {
  assert.equal(fileSha256("firebase.json"), "E6F851C486F256481CEDAA73E18FDF412CB90476C89B91DFBB7F8AFB2390A864");
  assert.equal(fileSha256(".firebaserc"), "A9D5A925BBE0043DE883300DE3E32B6214FB1E1F7FCBB3EB934BFCDB52F78D36");
});

check("app and EAS native configuration are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("app.json"), "19C2B947E78E40C62C95C6DDC1EB38A972E1D3C369E100FC8C904A233FDD9188");
  assert.equal(fileSha256("eas.json"), "0C5CDEC60C642CC5805546A10E3C30073418B298EC9988A5AD706A5FF20B6ED8");
  assert.deepEqual(appConfig.expo?.runtimeVersion, { policy: "appVersion" });
  assert.equal(easConfig.build?.production?.node, "20.19.4");
});

check("query surface and index contract remain unchanged", () => {
  assert.equal(contract.querySurface?.fileCount, 65);
  assert.equal(contract.querySurface?.overallSha256, "5E06415D63554B5CA3AE6AC9E3869A134E5F94D23309C04D62A534D86175E520");
  assert.equal((readJson("firestore.indexes.json").indexes || []).length, 44);
});

check("Node-sensitive source avoids removed Buffer construction", () => {
  const source = functionJavaScriptDigest().files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(source, /\bnew\s+Buffer\s*\(/);
});

console.log(`Node 22 runtime compatibility smoke passed: ${passed} assertions.`);
