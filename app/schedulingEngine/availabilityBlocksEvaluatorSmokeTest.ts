import { evaluateAvailabilityForDate } from "./availabilityBlocksEvaluator";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Availability blocks evaluator smoke test failed: ${message}`);
  }
}

export function runAvailabilityBlocksEvaluatorSmokeTest() {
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

  const result = evaluateAvailabilityForDate({
    profiles,
    date: "2026-07-11",
  });

  assert(result.employees.length === 3, "Should evaluate all employees.");
  assert(result.blockedEmployees.includes("001"), "Employee 001 should be blocked.");
  assert(result.warningEmployees.includes("002"), "Employee 002 should have warning.");
  assert(result.availableEmployees.includes("002"), "Warnings should remain available.");
  assert(result.availableEmployees.includes("003"), "Employee 003 should be available.");
  assert(!result.availableEmployees.includes("001"), "Blocked employee should not be available.");

  const clearDay = evaluateAvailabilityForDate({
    profiles,
    date: "2026-07-13",
  });

  assert(clearDay.blockedEmployees.length === 0, "No employees should be blocked after range.");
  assert(clearDay.availableEmployees.length === 3, "All employees should be available on clear day.");
}
