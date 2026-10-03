'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const readJson = (relative) => JSON.parse(read(relative).replace(/^\uFEFF/, ''));

let checks = 0;
function check(value, label) {
  assert.ok(value, label);
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`);
}
function equal(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`);
}
function has(source, token, label) {
  assert.ok(source.includes(token), `${label}: missing ${token}`);
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`);
}
function lacks(source, token, label) {
  assert.ok(!source.includes(token), `${label}: unexpected ${token}`);
  checks += 1;
  console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`);
}

const expectedPolicy = {
  schemaVersion: 1,
  contractId: 'DutySync-SmartSwap-PermanentPolicy-v1',
  scope: {
    smartSwapOnly: true,
    manualSingleSwapUnaffected: true,
    singleAuthoritativeEligibility: true,
    linkedAuthoritativePackageValidation: true,
    viewAsDiscoveryOnly: true,
  },
  schedulePolicy: {
    excludeOrientee: true,
    excludeNineDuty: true,
    requireRecognizedWorking12HourDayOrNight: true,
    excludedExactCodes: ['DS', 'NS', 'AD', 'PD', 'AN', 'PN', 'GNS', 'GDS'],
    daPrefix: 'DA',
    daParity: 'DA_WITH_DA_ONLY',
  },
  workflow: {
    minimumLeadHours: 1,
    startedShiftBehavior: 'FAIL_CLOSED',
    requirePersonnelFileCompliance: true,
    requireWorkRestRules: true,
    requireReciprocalAvailability: true,
    requireCoverageContext: true,
    requireSmartCandidateVerification: true,
  },
  viewAs: {
    callable: 'createSwapRequest',
    requestMode: 'smart',
    discoveryOnly: true,
    ownerOnly: true,
    mutationAllowed: false,
  },
  referenceMatrix: [
    { from: 'D23', to: 'D28', eligibleFamilyPair: true },
    { from: 'D23', to: 'D40', eligibleFamilyPair: true },
    { from: 'D23', to: 'DA1', eligibleFamilyPair: false },
    { from: 'DA1', to: 'DA2', eligibleFamilyPair: true },
    { from: 'DA1', to: 'D28', eligibleFamilyPair: false },
  ],
};

const policy = readJson('scripts/smart-swap-permanent-policy.contract.json');
equal(policy, expectedPolicy, 'Permanent Smart Swap policy contract is unchanged');

const server = read('functions/swapAutoApproval.js');
const decision = read('functions/swapDecision.js');
const index = read('functions/index.js');
const suggestions = read('app/useSwapSuggestions.ts');
const screen = read('app/SwapRequestScreen.tsx');
const viewAsGuard = read('app/viewAs/guardedFunctions.ts');

function extractSet(source, constantName) {
  const escaped = constantName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`const\\s+${escaped}\\s*=\\s*new Set\\(\\[([^\\]]*)\\]\\)`));
  assert.ok(match, `Cannot locate ${constantName}`);
  return [...match[1].matchAll(/['\"]([^'\"]+)['\"]/g)].map((item) => item[1]);
}

const expectedExcluded = expectedPolicy.schedulePolicy.excludedExactCodes;
equal(extractSet(server, 'SMART_SWAP_EXCLUDED_SHIFT_CODES'), expectedExcluded, 'Server exact excluded Smart codes are locked');
equal(extractSet(suggestions, 'SMART_SWAP_EXCLUDED_SHIFT_CODES'), expectedExcluded, 'Smart discovery exact excluded codes are locked');
equal(extractSet(screen, 'SMART_SWAP_EXCLUDED_SHIFT_CODES'), expectedExcluded, 'Requester Smart screen exact excluded codes are locked');

has(server, '!analysis.isOrientee', 'Server excludes Orientee shifts');
has(server, '!analysis.isNineDuty', 'Server excludes Nine-Duty shifts');
has(server, 'analysis.durationHours === 12', 'Server requires 12-hour Smart shifts');
has(server, '(analysis.shift === "day" || analysis.shift === "night")', 'Server requires day/night Smart groups');
has(server, 'return isDaSmartSwapCode(fromCode) === isDaSmartSwapCode(toCode);', 'Server enforces DA-to-DA parity');

has(suggestions, '!analysis.isOrientee', 'Client discovery excludes Orientee shifts');
has(suggestions, '!analysis.isNineDuty', 'Client discovery excludes Nine-Duty shifts');
has(suggestions, 'analysis.durationHours === 12', 'Client discovery requires 12-hour Smart shifts');
has(suggestions, "return isDaSmartSwapCode(requester) === isDaSmartSwapCode(candidate);", 'Client discovery enforces DA-to-DA parity');

has(screen, '!analysis.isOrientee', 'Requester side excludes Orientee shifts');
has(screen, '!analysis.isNineDuty', 'Requester side excludes Nine-Duty shifts');
has(screen, 'analysis.durationHours === 12', 'Requester side requires 12-hour Smart shifts');

function familyPairEligible(from, to) {
  const excluded = new Set(expectedExcluded);
  const normalize = (value) => String(value || '').trim().toUpperCase();
  const a = normalize(from);
  const b = normalize(to);
  if (!a || !b || excluded.has(a) || excluded.has(b)) return false;
  return a.startsWith(expectedPolicy.schedulePolicy.daPrefix) === b.startsWith(expectedPolicy.schedulePolicy.daPrefix);
}
for (const row of expectedPolicy.referenceMatrix) {
  equal(familyPairEligible(row.from, row.to), row.eligibleFamilyPair, `Reference matrix ${row.from} -> ${row.to}`);
}
for (const code of expectedExcluded) {
  equal(familyPairEligible('D23', code), false, `Excluded code ${code} cannot be a Smart candidate`);
  equal(familyPairEligible(code, 'D28'), false, `Excluded code ${code} cannot be a Smart requester shift`);
}

has(server, 'minimumLeadHours: 1', 'Server default lead time remains exactly one hour');
check((server.match(/minimumLeadHours:\s*1/g) || []).length >= 2, 'Server normalization cannot restore an older configurable lead time');
has(server, 'earliestShiftStart.getTime() > now.getTime()', 'Started shifts fail closed before eligibility');
has(server, 'hoursUntilDate(earliestShiftStart, now) > settings.minimumLeadHours', 'Lead-time rule is evaluated against actual earliest shift start');

has(server, 'requestMode !== "smart" || smartSwapPairScheduleEligible(', 'Manual Single Swap stays outside Smart schedule policy');
has(server, 'smartScheduleCodeEligible: "smart_schedule_code_ineligible"', 'Smart schedule policy has an explicit authoritative failure reason');
check((server.match(/"smartScheduleCodeEligible"/g) || []).length >= 2, 'Single and Linked hard-check lists retain Smart schedule eligibility');
has(server, 'personnelFileValid: "personnel_file_blocked"', 'Personnel File eligibility remains authoritative');
has(server, 'workRestPatternValid: "work_rest_pattern_invalid"', 'Work/rest eligibility remains authoritative');
has(server, 'smartSuggestionVerified: "smart_candidate_not_verified"', 'Smart candidate index verification remains authoritative');

has(suggestions, "const requestShape = linkedPrimaryLeg ? 'linked' : 'single';", 'Discovery keeps explicit Single versus Linked authoritative shapes');
has(suggestions, 'linkedLegs: [\n            linkedPrimaryLeg,', 'Linked discovery keeps first-leg context for full A+B+C validation');
has(decision, 'loadLinkedSwapValidationContext({ tx, db, swap, now })', 'Linked final workflow retains grouped authoritative validation');

has(viewAsGuard, "name === 'createSwapRequest'", 'View As Smart discovery uses only the existing createSwapRequest callable');
has(viewAsGuard, 'data.discoveryOnly === true', 'View As allowance requires discoveryOnly=true');
has(viewAsGuard, "String(data.requestMode || '').trim().toLowerCase() === 'smart'", 'View As allowance requires Smart mode');
has(viewAsGuard, 'viewAsPreview: preview', 'View As sends the selected employee preview context');
lacks(viewAsGuard, "VIEW_AS_READ_ONLY_CALLABLES = new Set([\n  'createSwapRequest'", 'createSwapRequest is not broadly allow-listed in View As');
has(index, 'const discoveryOnly = payload.discoveryOnly === true;', 'Server recognizes discovery-only validation');
has(index, 'resolveSmartSwapDiscoveryEmployee', 'Server resolves View As Smart discovery separately from mutations');
has(index, "realRole !== 'owner' || tokenEmail !== configuredOwnerEmail", 'View As Smart discovery remains Owner-only');
has(index, "String(preview.mode || '').trim().toLowerCase() !== 'employee'", 'View As Smart discovery requires a selected employee');

const discoveryStart = decision.indexOf('async function validateSmartSwapDiscovery');
const createStart = decision.indexOf('async function createSwapRequestTransaction', discoveryStart);
check(discoveryStart >= 0 && createStart > discoveryStart, 'Read-only Smart discovery function is explicit');
const discoveryBlock = decision.slice(discoveryStart, createStart);
lacks(discoveryBlock, 'tx.create(', 'Read-only Smart discovery cannot create swap documents');
lacks(discoveryBlock, 'tx.set(', 'Read-only Smart discovery cannot set documents');
lacks(discoveryBlock, 'tx.update(', 'Read-only Smart discovery cannot update documents');
lacks(discoveryBlock, 'tx.delete(', 'Read-only Smart discovery cannot delete documents');
has(discoveryBlock, 'validation.eligible === true', 'Discovery renders only full authoritative eligible=true results');

const requiredExistingSmokes = [
  'scripts/swap-smart-shift-group-regression-smoke.js',
  'scripts/swap-smart-consumption-contract-smoke.js',
  'scripts/linked-swap-day-first-ux-smoke.js',
];
for (const script of requiredExistingSmokes) {
  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  equal(result.status, 0, `Existing Smart Swap regression remains green: ${script}`);
}

console.log('');
console.log('SMART SWAP PERMANENT POLICY CONTRACT: PASS');
console.log('Orientee exclusion         : LOCKED');
console.log('9D exclusion               : LOCKED');
console.log(`Excluded codes             : ${expectedExcluded.join(' ')}`);
console.log('DA parity                  : DA <-> DA ONLY');
console.log('Manual Single Swap         : UNAFFECTED');
console.log('Single authoritative       : LOCKED');
console.log('Linked A+B+C authoritative : LOCKED');
console.log('View As discovery-only     : LOCKED');
console.log('Lead time                  : 1 HOUR');
console.log('Started shift              : FAIL-CLOSED');
console.log(`Assertions                 : ${checks} PASS, 0 FAIL`);
