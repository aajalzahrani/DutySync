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

check("all 143 current contracted Functions use nodejs22", () => {
  assert.equal(expectedFunctions.length, 143);
  assert.deepEqual(countBy(expectedFunctions, "runtime"), { nodejs22: 143 });
  assert.equal(contract.expectedRuntime?.functionsNode, "22");
  assert.ok(expectedFunctions.every((item) => item.runtime !== "nodejs20"));
});

check("Function names match the current reviewed topology", () => {
  const digest = sha256(expectedFunctions.map((item) => item.name).sort().join("\n"));
  assert.equal(digest, "44C93992BB8C6099E3192A614D23DF9203C0DDC7C50003832CBB14AFCF7B6ACC");
});

check("Function generations are 41 Gen1 and 102 Gen2", () => {
  assert.deepEqual(countBy(expectedFunctions, "version"), { v1: 41, v2: 102 });
});

check("Function trigger topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "trigger"), {
    callable: 106,
    https: 2,
    "providers/cloud.firestore/eventTypes/document.create": 3,
    "providers/cloud.firestore/eventTypes/document.update": 2,
    "providers/cloud.firestore/eventTypes/document.write": 15,
    scheduled: 10,
    taskQueue: 5,
  });
});

check("Function region and memory topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "location"), { "us-central1": 143 });
  assert.deepEqual(countBy(expectedFunctions, "memory"), { 256: 133, 512: 8, 1024: 2 });
});

check("all non-runtime topology fields are unchanged", () => {
  const invariant = expectedFunctions.map(({ runtime, ...item }) => item);
  assert.equal(sha256(JSON.stringify(invariant)), "DFDF50E327347705E9D06B3FFFEAF7D1E2D537F77F30A011F8577A27C208579A");
});

check("Function implementation and explicit timeout/concurrency source matches the reviewed Attendance Attempt Monitor baseline", () => {
  const source = functionJavaScriptDigest();
  assert.equal(source.files.length, 45);
  assert.equal(source.sha256, "3DB662E66D986269F74D85842B8B0D519A1219180F42F2BC6673661023739544");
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

check("Firestore Rules match the reviewed Device Binding + Event trainee coverage authority contract", () => {
  assert.equal(fileSha256("firestore.rules"), "337423AE4B616218618D5B260E060AF7C1C31DDB197D960498EC28C0A1B28CDB");
});

check("Storage Rules are byte-for-byte unchanged", () => {
  assert.equal(fileSha256("storage.rules"), "39C314D169956BC2E4D75B85E6F1F5F6C979DB126914F67050C925322637558E");
});

check("Firestore indexes match the reviewed Attendance Lateness baseline", () => {
  assert.equal(fileSha256("firestore.indexes.json"), "EE26B4A2CBAA61998F9861112599C15EC5F4C9E87B4DEF54AC2D07EF22BCD939");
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

check("query surface preserves the reviewed Attendance Attempt Monitor index contract", () => {
  assert.equal(contract.querySurface?.fileCount, 66);
  assert.equal(contract.querySurface?.overallSha256, "B36F34EA4830AD33BD808E440A8E5EF5C0BBE370D00207C99DB701C5686405E3");
  assert.equal((readJson("firestore.indexes.json").indexes || []).length, 45);
});

check("Node-sensitive source avoids removed Buffer construction", () => {
  const source = functionJavaScriptDigest().files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(source, /\bnew\s+Buffer\s*\(/);
});

console.log(`Node 22 runtime compatibility smoke passed: ${passed} assertions.`);
