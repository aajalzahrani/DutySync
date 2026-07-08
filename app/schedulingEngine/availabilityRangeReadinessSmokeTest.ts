import { evaluateAvailabilityForRange, listAvailabilityDateRange } from "./availabilityRangeEvaluator";
import { summarizeAvailabilityRangeReadiness } from "./availabilityRangeReadiness";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Availability range readiness smoke test failed: ${message}`);
  }
}

export function runAvailabilityRangeReadinessSmokeTest() {
  const profiles: EmployeeAvailabilityProfile[] = [
    {
      employeeId: "001",
      blocks: [
        {
          employeeId: "001",
          range: { startDate: "2026-07-10", endDate: "2026-07-12" },
          reason: "leave",
          source: "staff_request",
          severity: "blocking",
        },
      ],
    },
    {
      employeeId: "002",
      blocks: [
        {
          employeeId: "002",
          range: { startDate: "2026-07-11", endDate: "2026-07-11" },
          reason: "training",
          source: "booking",
          severity: "warning",
        },
      ],
    },
    {
      employeeId: "003",
      blocks: [],
    },
  ];

  const dates = listAvailabilityDateRange("2026-07-10", "2026-07-12");
  assert(dates.length === 3, "Should create inclusive date range.");

  const range = evaluateAvailabilityForRange({
    profiles,
    startDate: "2026-07-10",
    endDate: "2026-07-12",
  });

  assert(range.dates.length === 3, "Should evaluate each day in range.");
  assert(range.employees.length === 3, "Should summarize each employee.");

  const employee001 = range.employees.find((employee) => employee.employeeId === "001");
  const employee002 = range.employees.find((employee) => employee.employeeId === "002");
  const employee003 = range.employees.find((employee) => employee.employeeId === "003");

  assert(employee001?.status === "blocked", "Employee 001 should be blocked across range.");
  assert(employee001.blockedDates.length === 3, "Employee 001 should have three blocked dates.");
  assert(employee002?.status === "warning", "Employee 002 should have warning status.");
  assert(employee002.warningDates.length === 1, "Employee 002 should have one warning date.");
  assert(employee003?.status === "available", "Employee 003 should be fully available.");

  const summary = summarizeAvailabilityRangeReadiness(range);

  assert(summary.totalEmployees === 3, "Should count employees.");
  assert(summary.fullyAvailableEmployees === 1, "Should count fully available employees.");
  assert(summary.warningEmployees === 1, "Should count warning employees.");
  assert(summary.blockedEmployees === 1, "Should count blocked employees.");
  assert(summary.totalBlockedDates === 3, "Should count blocked dates.");
  assert(summary.totalWarningDates === 1, "Should count warning dates.");
  assert(summary.readinessPercent === 67, "Readiness percent should exclude blocked employees.");
  assert(summary.canProceedToDemand, "Demand can proceed if not all employees are blocked.");
}
