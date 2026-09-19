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

check("all 144 current contracted Functions use nodejs22", () => {
  assert.equal(expectedFunctions.length, 144);
  assert.deepEqual(countBy(expectedFunctions, "runtime"), { nodejs22: 144 });
  assert.equal(contract.expectedRuntime?.functionsNode, "22");
  assert.ok(expectedFunctions.every((item) => item.runtime !== "nodejs20"));
});

check("Function names match the current reviewed topology", () => {
  const digest = sha256(expectedFunctions.map((item) => item.name).sort().join("\n"));
  assert.equal(digest, "0168D0612EE8008DE1D6046EFA85C7E5F4221D452A2B3EC0CD32499223257939");
});

check("Function generations are 41 Gen1 and 103 Gen2", () => {
  assert.deepEqual(countBy(expectedFunctions, "version"), { v1: 41, v2: 103 });
});

check("Function trigger topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "trigger"), {
    callable: 107,
    https: 2,
    "providers/cloud.firestore/eventTypes/document.create": 3,
    "providers/cloud.firestore/eventTypes/document.update": 2,
    "providers/cloud.firestore/eventTypes/document.write": 15,
    scheduled: 10,
    taskQueue: 5,
  });
});

check("Function region and memory topology is unchanged", () => {
  assert.deepEqual(countBy(expectedFunctions, "location"), { "us-central1": 144 });
  assert.deepEqual(countBy(expectedFunctions, "memory"), { 256: 134, 512: 8, 1024: 2 });
});

check("all non-runtime topology fields are unchanged", () => {
  const invariant = expectedFunctions.map(({ runtime, ...item }) => item);
  assert.equal(sha256(JSON.stringify(invariant)), "C989D1E7E67D84920460D0CA5FF1AF74110EB0DD8F477E0C746D2EE655E4D221");
});

check("Function implementation and explicit timeout/concurrency source matches the reviewed Technical Support baseline", () => {
  const source = functionJavaScriptDigest();
  assert.equal(source.files.length, 46);
  assert.equal(source.sha256, "CE146FAF6060312926099B340F98F45435904FF34BB6CB47785A601DECCBBD62");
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

check("Firestore Rules match the reviewed Technical Support callable-only authority contract", () => {
  assert.equal(fileSha256("firestore.rules"), "A47A40031B899ADDEB704CF6DB69DD669DD17B13072168253FDAE92135443B4A");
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

check("query surface preserves the reviewed Technical Support index contract", () => {
  assert.equal(contract.querySurface?.fileCount, 67);
  assert.equal(contract.querySurface?.overallSha256, "7DA717801F0D0A24239B7DF8AF13A51647FD1B939777C1EEAF3624074CBCB551");
  assert.equal((readJson("firestore.indexes.json").indexes || []).length, 45);
});

check("Node-sensitive source avoids removed Buffer construction", () => {
  const source = functionJavaScriptDigest().files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(source, /\bnew\s+Buffer\s*\(/);
});

console.log(`Node 22 runtime compatibility smoke passed: ${passed} assertions.`);
