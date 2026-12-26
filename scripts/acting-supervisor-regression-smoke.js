"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  ACTING_SUPERVISOR_BUFFER_MINUTES,
  applyOperationalAssignmentLocksToRosterDocs,
  supervisorCandidate,
  slotAllowed,
  resolveActingSupervisorFromRosterDocs,
} = require("../functions/actingSupervisorAccess");
const { classifyScheduleCode } = require("../functions/shared/domain/scheduleCodes");
const {
  collectResponsibleSupervisorsFromDocuments,
} = require("../functions/loadStatsReminder");

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS: ${name}`);
}

function atRiyadh(dateKey, time) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute, second = "00"] = time.split(":");
  return new Date(Date.UTC(year, month - 1, day, Number(hour) - 3, Number(minute), Number(second)));
}

function candidate(code, rosterType, dateKey, when) {
  return supervisorCandidate({
    employeeId: "000123",
    employeeName: "Acting Employee",
    code,
    dateKey,
    rosterType,
    sourceRosterType: rosterType,
  }, when);
}

check("buffer is centralized at exactly 30 minutes", () => {
  assert.equal(ACTING_SUPERVISOR_BUFFER_MINUTES, 30);
});

check("GDS from CC is GC Day supervisor", () => {
  const value = candidate("GDS", "cc", "2026-08-17", atRiyadh("2026-08-17", "12:00"));
  assert.ok(value);
  assert.equal(value.area, "gc");
  assert.equal(value.assignment.shift, "DAY");
  assert.equal(value.code, "GDS");
});

check("GNS from CC is GC Night supervisor", () => {
  const value = candidate("GNS", "cc", "2026-08-17", atRiyadh("2026-08-17", "22:00"));
  assert.ok(value);
  assert.equal(value.area, "gc");
  assert.equal(value.assignment.shift, "NIGHT");
  assert.equal(value.code, "GNS");
});

check("DS keeps CC source area", () => {
  const value = candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "12:00"));
  assert.equal(value?.area, "cc");
  assert.equal(value?.assignment.shift, "DAY");
});

check("NS keeps GC source area", () => {
  const value = candidate("NS", "gc", "2026-08-17", atRiyadh("2026-08-17", "22:00"));
  assert.equal(value?.area, "gc");
  assert.equal(value?.assignment.shift, "NIGHT");
});

check("Day access is closed at 06:29:59", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "06:29:59")), null);
});

check("Day pre-shift opens exactly at 06:30", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "06:30"))?.phase, "pre_shift");
});

check("Day becomes active exactly at 07:00", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "07:00"))?.phase, "active");
});

check("Day handover starts exactly at 19:00", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "19:00"))?.phase, "handover");
});

check("Day handover remains at 19:29:59", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "19:29:59"))?.phase, "handover");
});

check("Day access hard-expires exactly at 19:30", () => {
  assert.equal(candidate("DS", "cc", "2026-08-17", atRiyadh("2026-08-17", "19:30")), null);
});

check("Night access is closed at 18:29:59", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-17", "18:29:59")), null);
});

check("Night pre-shift opens exactly at 18:30", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-17", "18:30"))?.phase, "pre_shift");
});

check("Night becomes active exactly at 19:00", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-17", "19:00"))?.phase, "active");
});

check("Night remains active through midnight until 06:59:59", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-18", "06:59:59"))?.phase, "active");
});

check("Night handover starts exactly at 07:00 next day", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-18", "07:00"))?.phase, "handover");
});

check("Night handover remains at 07:29:59", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-18", "07:29:59"))?.phase, "handover");
});

check("Night access hard-expires exactly at 07:30", () => {
  assert.equal(candidate("NS", "cc", "2026-08-17", atRiyadh("2026-08-18", "07:30")), null);
});

check("current assigned slot and immediate next slot are allowed", () => {
  const access = candidate("GNS", "cc", "2026-08-17", atRiyadh("2026-08-17", "22:00"));
  assert.ok(access);
  assert.equal(slotAllowed(access, { targetDate: "2026-08-17", targetShift: "NIGHT", targetArea: "gc" }), true);
  assert.equal(slotAllowed(access, { targetDate: "2026-08-18", targetShift: "DAY", targetArea: "gc" }), true);
});

check("next plus two shift is blocked", () => {
  const access = candidate("GNS", "cc", "2026-08-17", atRiyadh("2026-08-17", "22:00"));
  assert.equal(slotAllowed(access, { targetDate: "2026-08-18", targetShift: "NIGHT", targetArea: "gc" }), false);
});

check("other operational area is blocked", () => {
  const access = candidate("GNS", "cc", "2026-08-17", atRiyadh("2026-08-17", "22:00"));
  assert.equal(slotAllowed(access, { targetDate: "2026-08-17", targetShift: "NIGHT", targetArea: "cc" }), false);
});

check("roster resolver uses Employee ID as a string and resolves GNS from CC document", () => {
  const access = resolveActingSupervisorFromRosterDocs({
    employeeId: "000123",
    employeeName: "Acting Employee",
    now: atRiyadh("2026-08-17", "22:00"),
    docs: [{
      rosterType: "cc",
      employeeIdNormalized: "000123",
      shifts: {
        "2026-08-17": { code: "GNS", rosterType: "cc", sourceRosterType: "cc" },
      },
    }],
  });
  assert.ok(access);
  assert.equal(access.employeeId, "000123");
  assert.equal(access.area, "gc");
});

check("Code Change operational lock grants GNS access during Night handover", () => {
  const docs = applyOperationalAssignmentLocksToRosterDocs([{
    rosterType: "gc",
    employeeIdNormalized: "000123",
    shifts: {
      "2026-08-17": { code: "N28", rosterType: "gc", sourceRosterType: "gc" },
    },
  }], [{
    date: "2026-08-17",
    shift: "night",
    reservedCode: "GNS",
    reservedGroup: "gc",
    conflicted: false,
  }]);
  const access = resolveActingSupervisorFromRosterDocs({
    employeeId: "000123",
    employeeName: "Acting Employee",
    docs,
    now: atRiyadh("2026-08-18", "07:10"),
  });
  assert.ok(access);
  assert.equal(access.code, "GNS");
  assert.equal(access.area, "gc");
  assert.equal(access.phase, "handover");
});

check("Code Change away from GNS revokes Acting Supervisor access immediately", () => {
  const docs = applyOperationalAssignmentLocksToRosterDocs([{
    rosterType: "gc",
    employeeIdNormalized: "000123",
    shifts: {
      "2026-08-17": { code: "GNS", rosterType: "gc", sourceRosterType: "gc" },
    },
  }], [{
    date: "2026-08-17",
    shift: "night",
    reservedCode: "N28",
    reservedGroup: "gc",
    conflicted: false,
  }]);
  const access = resolveActingSupervisorFromRosterDocs({
    employeeId: "000123",
    employeeName: "Acting Employee",
    docs,
    now: atRiyadh("2026-08-17", "22:00"),
  });
  assert.equal(access, null);
});

check("Leave/remove operational lock revokes base supervisor access fail-closed", () => {
  const docs = applyOperationalAssignmentLocksToRosterDocs([{
    rosterType: "gc",
    employeeIdNormalized: "000123",
    shifts: {
      "2026-08-17": { code: "GNS", rosterType: "gc", sourceRosterType: "gc" },
    },
  }], [{
    date: "2026-08-17",
    shift: "night",
    reservedCode: "",
    reservedGroup: "",
    conflicted: false,
  }]);
  const access = resolveActingSupervisorFromRosterDocs({
    employeeId: "000123",
    employeeName: "Acting Employee",
    docs,
    now: atRiyadh("2026-08-17", "22:00"),
  });
  assert.equal(access, null);
});

check("GDS and GNS are supervisors, not regular coverage codes", () => {
  for (const code of ["GDS", "GNS"]) {
    const value = classifyScheduleCode(code, { rosterType: "cc", sourceRosterType: "cc" });
    assert.equal(value.classification, "supervisor");
    assert.equal(value.area, "gc");
    assert.notEqual(value.category, "coverage");
  }
});

check("DGC NGC DCC NCC and D50 N50 contracts remain intact", () => {
  const expected = {
    DGC: ["day", "gc", "composite_coverage"],
    NGC: ["night", "gc", "composite_coverage"],
    DCC: ["day", "cc", "composite_coverage"],
    NCC: ["night", "cc", "composite_coverage"],
    D50: ["day", "er", "er_coverage"],
    N50: ["night", "er", "er_coverage"],
  };
  Object.entries(expected).forEach(([code, [shift, area, classification]]) => {
    const value = classifyScheduleCode(code, { rosterType: "cc" });
    assert.equal(value.shift, shift, `${code} shift`);
    assert.equal(value.area, area, `${code} area`);
    assert.equal(value.classification, classification, `${code} classification`);
  });
});

check("GC load-stat reminder finds GNS stored in CC coverage document without duplicate recipient", () => {
  const recipients = collectResponsibleSupervisorsFromDocuments([
    {
      sourceGroup: "CC",
      data: {
        coverageStaff: [
          { employeeId: "000123", shiftCode: "GNS", rosterType: "cc" },
          { employeeId: "000123", shiftCode: "GNS", rosterType: "cc" },
        ],
      },
    },
    { sourceGroup: "GC", data: { coverageStaff: [] } },
  ], ["NS", "AN", "PN", "GNS"], "GC");
  assert.deepEqual(recipients, [{ employeeId: "123", shiftCodes: ["GNS"] }]);
});

check("client hook keeps previous operational day for Night handover after 07:00", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "useRoster.ts"), "utf8");
  assert.match(source, /includePreviousOperationalDay/);
  assert.match(source, /rosterHistoryStartDate/);
  assert.match(source, /history1/);
});

check("Home exposes premium Acting Supervisor entry without changing permanent role", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "HomeScreen.tsx"), "utf8");
  assert.match(source, /ActingSupervisorHomeCard/);
  assert.match(source, /currentRole === 'employee'/);
  assert.match(source, /actingSupervisor:\s*true/);
});

check("Dashboard reads are universal while Acting mutations retain area and slot limits", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "OperationsDashboardScreen.tsx"), "utf8");
  assert.match(source, /scopeDashboardContextForActingSupervisor/);
  assert.match(source, /allowedArea=\{undefined\}/);
  assert.match(source, /setDashboardProjectionInterest\(plan.priority, 'operational'\)/);
  assert.match(source, /actingSelectionAllowed = !!actingSupervisorAccess/);
  assert.match(source, /isActingSupervisorSlotAllowed\(/);
  assert.match(source, /canExportOfficialSchedule = \['owner', 'operation'\]/);
  assert.match(source, /actingAllowedEmployeeIds/);
  assert.match(source, /Current \+ immediate next/);
});

check("Acting Supervisor Load Stats requires server revalidation before save", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "LoadStatsScreen.tsx"), "utf8");
  assert.match(source, /validateActingSupervisorWrite/);
  assert.match(source, /purpose:\s*'load_stats'/);
  assert.match(source, /isActingSupervisorSlotAllowed/);
});

check("Acting Supervisor Event requires server revalidation and stores audit metadata", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "EventsScreen.tsx"), "utf8");
  assert.match(source, /validateActingSupervisorWrite/);
  assert.match(source, /purpose:\s*'event'/);
  assert.match(source, /actingSupervisorCode/);
  assert.match(source, /actingSupervisorAssignedShift/);
  assert.match(source, /acting_supervisor_dashboard/);
});


check("mobile roster import preview counts GDS and GNS as supervisors", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "app", "components", "RosterImport.tsx"), "utf8");
  assert.match(source, /function isSupervisorShiftCode\(value: any\)/);
  assert.match(source, /classifyScheduleCode\(value\)\.classification === 'supervisor'/);
  assert.equal(classifyScheduleCode('GDS').classification, 'supervisor');
  assert.equal(classifyScheduleCode('GNS').classification, 'supervisor');
});

check("swap safety authority and notification recovery recognize GDS and GNS after lightweight discovery", () => {
  const swapSuggestions = fs.readFileSync(path.join(process.cwd(), "app", "useSwapSuggestions.ts"), "utf8");
  const swapRequest = fs.readFileSync(path.join(process.cwd(), "app", "SwapRequestScreen.tsx"), "utf8");
  const swapAutoApproval = fs.readFileSync(path.join(process.cwd(), "functions", "swapAutoApproval.js"), "utf8");
  const notificationRecovery = fs.readFileSync(path.join(process.cwd(), "app", "notifications", "NotificationPermissionRecoveryCard.tsx"), "utf8");

  // Smart browsing is intentionally lightweight. Supervisor safety remains
  // represented in the request UI and authoritative server-side validation.
  assert.match(swapSuggestions, /swapAvailabilityIndex/);
  assert.doesNotMatch(swapSuggestions, /VALIDATION_RADIUS_DAYS/);

  for (const source of [swapRequest, swapAutoApproval, notificationRecovery]) {
    assert.match(source, /GDS/);
    assert.match(source, /GNS/);
  }
});

check("server callable is wired into functions index", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "functions", "index.js"), "utf8");
  assert.match(source, /require\('\.\/actingSupervisorAccess'\)/);
  assert.match(source, /exports\.validateActingSupervisorAccess/);
});

check("both Acting Supervisor server write gates use effective operational assignment", () => {
  const accessSource = fs.readFileSync(path.join(process.cwd(), "functions", "actingSupervisorAccess.js"), "utf8");
  const mutationSource = fs.readFileSync(path.join(process.cwd(), "functions", "shiftEventMutation.js"), "utf8");
  assert.match(accessSource, /await resolveActingSupervisorEffectiveAccess\(/);
  assert.match(accessSource, /shiftEventOperationalLocks/);
  assert.match(mutationSource, /await resolveActingSupervisorEffectiveAccess\(/);
  assert.doesNotMatch(mutationSource, /const \{ resolveActingSupervisorFromRosterDocs, slotAllowed \}/);
});

console.log(`acting-supervisor-regression-smoke: ${checks} checks passed`);
