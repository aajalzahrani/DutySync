"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
let assertions = 0;

function includes(source, token, label) {
  assertions += 1;
  assert(source.includes(token), `${label}: missing ${token}`);
}

function excludes(source, token, label) {
  assertions += 1;
  assert(!source.includes(token), `${label}: unexpected ${token}`);
}

const screen = read("app/SwapRequestScreen.tsx");
const suggestions = read("app/useSwapSuggestions.ts");
const server = read("functions/swapAutoApproval.js");
const decision = read("functions/swapDecision.js");

includes(screen, "loadEmployeeRosterBundle", "Swap screen reads one requester roster bundle");
includes(screen, "const smartShiftType = demo ? yourShiftType : mySchedule.shiftType", "Smart mode is roster-derived");
includes(screen, "mode === 'smart' && smartShiftType", "Smart query waits for a real shift group");
includes(screen, "mode === 'smart' ? (user?.employeeId || '') : ''", "Manual mode does not run Smart Shifter reads");
includes(screen, "selectedPrimaryCandidate", "Selected Smart candidate must still exist in the current shift-index result");
includes(screen, "setColleague(null);", "Changing swap context clears prior selection");
excludes(screen, "onChange={setColleagueShiftType}", "Production target shift is not a free Smart toggle");

includes(suggestions, "`${date}_${type}_${option}`", "Client reads shift-specific Smart candidate indexes");
includes(suggestions, "`${day}_${type}_context`", "Browsing reuses bounded exact-date context documents");
excludes(suggestions, "VALIDATION_RADIUS_DAYS", "Browsing does not restore the old six-day context fan-out");
includes(suggestions, "validateSmartSwapCandidates", "Rendered Smart candidates pass authoritative server validation");
includes(suggestions, "const loadRequestRef = useRef(0)", "Client has stale-query sequence guard");
includes(suggestions, "const requestId = ++loadRequestRef.current", "Each Smart query has a generation id");
includes(suggestions, "setCandidates([]);", "Old candidates clear before a new query");
includes(suggestions, "loadRequestRef.current === requestId", "Late Smart query results cannot overwrite current state");

includes(server, "smartShiftGroupMatch", "Server validation enforces Smart same shift group");
includes(server, "smartScheduleCodeEligible", "Server validation enforces Smart schedule-code eligibility");
includes(server, "smart_schedule_code_ineligible", "Server records explicit Smart schedule-code failure");
includes(server, "SMART_SWAP_EXCLUDED_SHIFT_CODES", "Server has the reviewed excluded Smart code set");
includes(server, "isDaSmartSwapCode(fromCode) === isDaSmartSwapCode(toCode)", "Server enforces DA-to-DA parity");
includes(suggestions, "smartSwapPairCodeEligible", "Client prefilter mirrors DA and excluded-code policy");
includes(suggestions, "SMART_SWAP_EXCLUDED_SHIFT_CODES", "Client prefilter excludes reviewed Smart codes");
includes(decision, "DA is not paired with DA", "Server exposes a clear Smart code eligibility message");
includes(server, "fromShiftAnalysisForValidation.shift === toShiftAnalysisForValidation.shift", "Server compares real roster shift groups");
includes(server, "smart_shift_group_mismatch", "Server records explicit mismatch reason");
includes(server, 'requestMode !== "smart"', "Manual swap remains outside Smart same-shift restriction");
includes(decision, "Smart Shifter only matches employees in the same shift group.", "Server returns a clear Smart mismatch failure");

console.log(`PASS: Smart Shifter same-shift regression smoke (${assertions} assertions).`);
