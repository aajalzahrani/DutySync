'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const suggestions = read('app/useSwapSuggestions.ts');
const request = read('app/SwapRequestScreen.tsx');
const service = read('app/swapDecisionService.ts');
const index = read('functions/index.js');
const decision = read('functions/swapDecision.js');
const inbox = read('app/SwapInboxScreen.tsx');
const requests = read('app/RequestsScreen.tsx');
const viewAsGuard = read('app/viewAs/guardedFunctions.ts');

let checks = 0;
function check(value, label) { assert.ok(value, label); checks += 1; console.log(`PASS ${String(checks).padStart(2, '0')} ${label}`); }
function has(source, text, label) { check(source.includes(text), label); }
function lacks(source, text, label) { check(!source.includes(text), label); }

// Discovery budget: reuse existing candidate + exact-date context index documents only.
has(suggestions, "const ROSTER_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];", 'Smart discovery is bounded to the four existing roster index families');
has(suggestions, "ROSTER_TYPES.flatMap((type) => shiftOptions.map((option) => `${date}_${type}_${option}`))", 'Smart discovery reads the existing target-date candidate documents');
has(suggestions, "ROSTER_TYPES.map((type) => `${day}_${type}_context`)", 'Smart discovery reuses the existing exact-date context documents');
has(suggestions, "Array.from(new Set([requesterDate, date]", 'Context prefilter is limited to the two exchange dates');
lacks(suggestions, 'VALIDATION_RADIUS_DAYS', 'Smart discovery does not restore the old plus/minus-six-day Firestore fan-out');
lacks(suggestions, 'employeeRosters', 'Smart discovery does not query roster collections from the client');
lacks(suggestions, 'setInterval(', 'Smart discovery does not poll Firestore');
has(suggestions, 'validateSmartSwapCandidates', 'Every rendered production candidate passes an authoritative server check');
has(suggestions, 'const verified = await validateAuthoritatively(prefiltered);', 'Fresh index rows are server-verified before rendering');
has(suggestions, 'const verifiedCached = await validateAuthoritatively(cachedRows);', 'Cached rows are revalidated before reuse');
lacks(suggestions, 'setCandidates(cachedRows)', 'Cached Smart matches are never rendered without revalidation');
has(suggestions, 'setCandidates([]);\n        setFromCache(false);\n        setStale(true);', 'Schedule mutation invalidates verified names fail-closed');
require('./consumption-schedule-invalidation-behavior.cjs');
const scheduleSignalBlock = suggestions.slice(suggestions.indexOf('return subscribeScheduleSignals('));
check(!scheduleSignalBlock.includes('void loadSuggestions()'), 'Schedule signal listener does not create an automatic Firestore fan-out');

// Single + Linked use exact exchange dates and grouped authoritative validation.
has(request, "const primarySuggestions = useSwapSuggestions(", 'Primary Smart discovery uses the canonical hook');
has(request, 'yourDateTxt,\n  );', 'Primary Smart discovery passes the requester date');
has(request, 'linkedPrimaryLeg,', 'Linked second-leg discovery receives the already-selected first leg');
has(suggestions, "const requestShape = linkedPrimaryLeg ? 'linked' : 'single';", 'Hook selects Single versus grouped Linked validation explicitly');
has(suggestions, 'linkedLegs: [\n            linkedPrimaryLeg,', 'Linked candidate validation includes the first selected leg');
has(request, 'validateSmartSwapCandidates(smartShape === \'linked\'', 'Submit performs one final authoritative Smart eligibility recheck');
check(request.indexOf('validateSmartSwapCandidates(smartShape') < request.indexOf('const result = await createSwapRequest('), 'Submit revalidation happens before request creation');

// Reuse the existing createSwapRequest callable in read-only discovery mode; no new Function topology.
has(service, "httpsCallable(cloudFunctions, 'createSwapRequest')", 'Client reuses the existing createSwapRequest callable');
has(service, 'discoveryOnly: true', 'Client marks Smart discovery as read-only');
has(index, 'const discoveryOnly = payload.discoveryOnly === true;', 'Existing callable recognizes read-only discovery mode');
has(index, 'if (discoveryOnly) {', 'Existing callable branches to read-only discovery before normal creation');
has(index, 'validateSmartSwapDiscovery', 'Callable delegates discovery to the swap decision domain');
has(decision, 'validationForSwap({ tx, db, swap: draft, now })', 'Discovery uses the same authoritative validation engine as the workflow');
has(decision, 'if (validation.eligible === true) results[index] = key;', 'Only full eligible=true candidates are returned');
lacks(decision.slice(decision.indexOf('async function validateSmartSwapDiscovery'), decision.indexOf('async function createSwapRequestTransaction')), 'tx.create(', 'Smart discovery writes no swap document');

has(viewAsGuard, "name === 'createSwapRequest'", 'View As recognizes Smart discovery on the existing callable');
has(viewAsGuard, 'data.discoveryOnly === true', 'View As allows only discoveryOnly Smart validation');
has(viewAsGuard, "String(data.requestMode || '').trim().toLowerCase() === 'smart'", 'View As allowance is restricted to Smart mode');
has(viewAsGuard, 'viewAsPreview: preview', 'View As discovery carries the selected employee context to the server');
has(index, 'resolveSmartSwapDiscoveryEmployee', 'Server resolves a dedicated read-only Smart discovery preview actor');
has(index, "realRole !== 'owner' || tokenEmail !== configuredOwnerEmail", 'Server restricts Smart View As discovery to the configured Owner');
has(index, "String(preview.mode || '').trim().toLowerCase() !== 'employee'", 'Server refuses role-only Smart Swap preview identity');

// Submit/client write budget remains unchanged.
lacks(request, 'personnelFileService', 'Swap submit does not duplicate Personnel rules on the client');
lacks(request, 'checkPersonnelFileRequestAllowed', 'Swap submit does not duplicate Personnel eligibility checks on the client');
has(request, ".readQuery('employeeRosters', where('employeeIdNormalized', '==', normalized), limit(20))", 'Requester roster remains one bounded version-aware bundle query surface');
has(request, 'loadEmployeeRosterBundle', 'Requester schedule dates reuse one in-memory roster bundle');
lacks(request, 'setDoc(', 'Smart Check performs no Firestore progress writes');
lacks(request, 'updateDoc(', 'Smart Check performs no direct Firestore updates');
lacks(request, 'addDoc(', 'Smart Check performs no Firestore progress documents');

// Linked acceptance still keeps the existing lightweight-first / authoritative-final behavior.
const firstAcceptStart = decision.indexOf('if (summary.accepted < summary.required) {');
const firstAcceptEnd = decision.indexOf('return processLinkedFinalAcceptanceInTransaction({', firstAcceptStart);
check(firstAcceptStart >= 0 && firstAcceptEnd > firstAcceptStart, 'Linked first-acceptance branch is explicit');
const firstAcceptBlock = decision.slice(firstAcceptStart, firstAcceptEnd);
lacks(firstAcceptBlock, 'loadLinkedSwapValidationContext', 'First linked acceptance does not rerun grouped validation early');
has(firstAcceptBlock, 'responseSummary: summary', 'First linked acceptance stores only response progress');
const finalStart = decision.indexOf('async function processLinkedFinalAcceptanceInTransaction');
const finalEnd = decision.indexOf('\nasync function ', finalStart + 10);
const finalBlock = decision.slice(finalStart, finalEnd > finalStart ? finalEnd : decision.length);
has(finalBlock, 'loadLinkedSwapValidationContext', 'Final linked acceptance keeps authoritative grouped validation');
has(finalBlock, 'approvedRosterWritePlanForSwap', 'Final linked acceptance keeps all-or-nothing roster mutation');
has(decision, 'swapAcceptanceGuardStates', 'Linked and Single acceptance keep server-owned idempotency state');

// Existing operator/inbox read surfaces remain unchanged.
has(requests, "query(collection(db, 'swaps'), orderBy('updatedAt', 'desc'), limit(100))", 'Requests Command Center keeps one bounded swap stream');
lacks(inbox, 'setInterval(', 'Swap Inbox adds no polling');
has(inbox, "where('participantIds', 'array-contains', normalizedId), limit(50)", 'Linked second participant visibility keeps the bounded participant query');

console.log(`SWAP SMART AUTHORITATIVE DISCOVERY CONTRACT: ${checks} PASS, 0 FAIL`);
