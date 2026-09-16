'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rules = fs.readFileSync(path.resolve(__dirname, '..', 'firestore.rules'), 'utf8').replace(/\r\n/g, '\n');
let assertions = 0;
function check(value, message) { assert.ok(value, message); assertions += 1; }
check(/match \/employeeDirectory\/\{employeeDocumentId\} \{[\s\S]*?allow read: if signedIn\(\);[\s\S]*?allow write: if false;[\s\S]*?\}/.test(rules), 'employeeDirectory is explicitly authenticated-read/client-write-denied.');
check(rules.includes("&& collectionId != 'employeeDirectory'"), 'employeeDirectory is excluded from the broad fallback.');
check(/match \/employees\/\{employeeId\} \{[\s\S]*?allow read: if signedIn\(\);/.test(rules), 'Wave A preserves P0-A employee read compatibility until client migration is complete.');
check(/allow update: if ownsEmployeeRecord\(\) && changesOnlyEmployeeSelfServiceFields\(\);/.test(rules), 'P0-A self-service employee update boundary remains intact.');
check(/match \/employeeAuthUidBindings\/\{document=\*\*\} \{[\s\S]*?allow read, write: if false;/.test(rules), 'UID binding registry remains fully client-denied.');
console.log(`P0-B Wave A rules contract smoke passed: ${assertions} assertions.`);
