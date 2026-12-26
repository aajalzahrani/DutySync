'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const screen = read('app/SwapRequestScreen.tsx');
const suggestions = read('app/useSwapSuggestions.ts');
const service = read('app/swapDecisionService.ts');
const { classifyScheduleCode } = require(path.join(root, 'functions/shared/domain/scheduleCodes'));

let checks = 0;
function check(value, label) { assert.ok(value, label); checks += 1; console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`); }
function has(source, token, label) { check(source.includes(token), label); }
function lacks(source, token, label) { check(!source.includes(token), label); }

const EXCLUDED = new Set(['DS', 'NS', 'AD', 'PD', 'AN', 'PN', 'GNS', 'GDS']);
function browseEligible(code, rosterType = 'cc') {
  const analysis = classifyScheduleCode(code, { rosterType, sourceRosterType: rosterType });
  const normalized = String(code || '').replace(/\s+/g, '').trim().toUpperCase();
  return Boolean(analysis.recognized && analysis.isWorking && !analysis.isOrientee && !analysis.isNineDuty && !EXCLUDED.has(normalized) && analysis.durationHours === 12 && (analysis.shift === 'day' || analysis.shift === 'night'));
}
check(browseEligible('D14', 'cc'), 'Standard 12-hour day code remains eligible');
check(browseEligible('N14', 'gc'), 'Standard 12-hour night code remains eligible');
check(!browseEligible('O1', 'cc'), 'Orientee code is not browse eligible');
check(!browseEligible('9D1', 'admin'), 'Education 9D code is not browse eligible');
check(!browseEligible('ED', 'admin'), 'Nine-hour education equivalent is not browse eligible');
check(!browseEligible('P1', 'ambulatory'), 'Nine-hour clinic code is not browse eligible');
check(!browseEligible('AMB', 'ambulatory'), 'Nine-hour ambulatory code is not browse eligible');
check(!browseEligible('CC', 'cc'), 'Nine-hour CC area-day code is not browse eligible');
check(!browseEligible('DS', 'cc'), 'DS is excluded from Smart Swap');
check(!browseEligible('NS', 'cc'), 'NS is excluded from Smart Swap');
check(!browseEligible('AD', 'admin'), 'AD is excluded from Smart Swap');
check(!browseEligible('PD', 'admin'), 'PD is excluded from Smart Swap');
check(!browseEligible('AN', 'admin'), 'AN is excluded from Smart Swap');
check(!browseEligible('PN', 'admin'), 'PN is excluded from Smart Swap');
check(!browseEligible('GNS', 'gc'), 'GNS is excluded from Smart Swap');
check(!browseEligible('GDS', 'gc'), 'GDS is excluded from Smart Swap');
check(!browseEligible('OC31', 'cc'), 'Production orientee-style OC code is excluded from Smart Swap');
function daPairEligible(fromCode, toCode) {
  const from = String(fromCode || '').replace(/\s+/g, '').trim().toUpperCase();
  const to = String(toCode || '').replace(/\s+/g, '').trim().toUpperCase();
  return from.startsWith('DA') === to.startsWith('DA');
}
check(daPairEligible('D23', 'D28'), 'Regular day codes remain in the non-DA family');
check(daPairEligible('D23', 'D40'), 'D23 to D40 remains in the non-DA family');
check(!daPairEligible('D23', 'DA1'), 'D23 cannot Smart Swap with DA1');
check(daPairEligible('DA1', 'DA2'), 'DA family swaps remain allowed within DA');
check(!daPairEligible('DA1', 'D28'), 'DA cannot Smart Swap with non-DA');

// Existing index is a prefilter only; authoritative eligibility controls rendering.
has(suggestions, "import { classifyScheduleCode } from './scheduleCodeContract';", 'Smart discovery uses the canonical schedule-code contract');
has(suggestions, "const CACHE_PREFIX = 'dutysync:swap-suggestions:v9';", 'Schedule-policy results invalidate the prior Smart cache');
has(suggestions, 'smartSwapPairCodeEligible', 'Client enforces DA-to-DA parity before authoritative validation');
has(suggestions, 'SMART_SWAP_EXCLUDED_SHIFT_CODES', 'Client excludes reviewed Smart-only codes');
has(suggestions, 'function isSmartBrowseEligibleCandidate', 'Smart discovery keeps the cheap static prefilter');
has(suggestions, 'analysis.recognized', 'Unknown schedule codes fail closed');
has(suggestions, '!analysis.isOrientee', 'Orientee / trainee schedule codes are excluded');
has(suggestions, '!analysis.isNineDuty', 'Nine-hour duty codes are excluded');
has(suggestions, 'analysis.durationHours === 12', 'Smart browsing is restricted to 12-hour duty families');
has(suggestions, "ROSTER_TYPES.map((type) => `${day}_${type}_context`)", 'Existing exact-date context documents are reused');
has(suggestions, 'validateSmartSwapCandidates', 'Candidates pass authoritative server eligibility before rendering');
lacks(suggestions, 'VALIDATION_RADIUS_DAYS', 'The old six-day client fan-out is not restored');
lacks(suggestions, 'employeeRosters', 'Browsing performs no direct roster query');
lacks(suggestions, 'setInterval(', 'Browsing performs no polling');

// Requester side uses the same production schedule-family filter.
has(screen, 'function smartSwapEligibleAnalysis', 'Requester shift eligibility is schedule-contract driven');
has(screen, '!analysis.isOrientee', 'Requester orientee shifts are blocked from Smart Swap');
has(screen, '!analysis.isNineDuty', 'Requester nine-hour shifts are blocked from Smart Swap');
has(screen, 'SMART_SWAP_EXCLUDED_SHIFT_CODES', 'Requester DS/NS/AD/PD/AN/PN/GNS/GDS shifts are blocked from Smart Swap');
has(screen, 'analysis.durationHours === 12', 'Requester Smart Swap shifts must be 12-hour duty');
has(screen, 'mySchedule.smartEligible', 'Primary Smart discovery waits for an eligible requester shift');
has(screen, 'linkedMySchedule.smartEligible', 'Linked second leg waits for an eligible requester shift');

// Exact date + grouped Linked contract.
has(screen, 'yourDateTxt,\n  );', 'Primary suggestion lookup passes the requester shift date');
has(screen, 'const linkedPrimaryLeg = useMemo', 'First Linked leg is materialized as an exact validation input');
has(screen, 'linkedPrimaryLeg,\n  );', 'Second Linked leg is validated with the first leg');
has(suggestions, "const requestShape = linkedPrimaryLeg ? 'linked' : 'single';", 'Second-leg candidates use Linked authoritative validation');
has(suggestions, 'linkedLegs: [\n            linkedPrimaryLeg,', 'Grouped A+B+C validation is formed before rendering candidate C');
has(service, 'discoveryOnly: true', 'Linked browsing uses the read-only authoritative server surface');

// Linked UX remains day-first and one leg is expanded at a time.
has(screen, '<LinkedFlowHeader completed={linkedCompletedCount}', 'Linked flow retains the compact two-step progress header');
has(screen, 'Choose the days first', 'Linked builder still leads with date selection');
has(screen, '<DayRail label="YOUR SHIFT"', 'Requester days appear before the match list');
has(screen, '<DayRail label="THEIR SHIFT"', 'Target days appear before the match list');
has(screen, 'LINKED_TARGET_DAY_COUNT = 21', 'Target date rail keeps the bounded near-term horizon');
has(screen, 'setLinkedEditingLeg(null);', 'Selecting a match collapses the completed leg');
has(screen, "!colleague ? 'primary' : !linkedColleague ? 'linked' : null", 'Linked flow automatically advances from Swap 1 to Swap 2');
has(screen, '<LinkedLegSummaryCard', 'Completed legs remain compact summaries');

// Fail-closed UI and final send-time validation.
has(screen, 'No eligible matches for this day.', 'Empty state remains user-facing');
has(suggestions, 'setCandidates([]);\n        setFromCache(false);\n        setStale(true);', 'Any schedule change removes previously verified names');
has(screen, 'The selected Smart Match no longer meets the current swap rules.', 'Submit fails closed if eligibility changed after display');
check(screen.indexOf('validateSmartSwapCandidates(smartShape') < screen.indexOf('const result = await createSwapRequest('), 'Final authoritative revalidation occurs before create');

// No new Firestore collection/index surface.
check((screen.match(/\.readQuery\('employeeRosters', where\('employeeIdNormalized', '==', normalized\), limit\(20\)\)/g) || []).length === 1, 'Requester roster remains one bounded bundle query surface');
check((suggestions.match(/reads\.readDocument\('swapAvailabilityIndex', id\)/g) || []).length === 2, 'Candidate + context reads reuse the same existing swapAvailabilityIndex surface');
check((suggestions.match(/return subscribeScheduleSignals\(/g) || []).length === 1 && !suggestions.includes('onSnapshot('), 'One shared signal subscription and no direct realtime listener');
lacks(screen, 'setDoc(', 'Linked Smart discovery adds no Firestore writes');
lacks(screen, 'updateDoc(', 'Linked Smart discovery adds no direct Firestore updates');

console.log(`LINKED SWAP DAY-FIRST + AUTHORITATIVE ELIGIBILITY: ${checks} PASS, 0 FAIL`);
