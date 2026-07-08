import {
  isAvailabilityBlockActiveOnDate,
  summarizeAvailabilityReadiness,
  type EmployeeAvailabilityProfile,
} from "./availabilityBookingTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Availability booking types smoke test failed: ${message}`);
  }
}

export function runAvailabilityBookingTypesSmokeTest() {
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

  const summary = summarizeAvailabilityReadiness(profiles);

  assert(summary.totalEmployees === 3, "Should count all employees.");
  assert(summary.employeesWithBlocks === 2, "Should count employees with blocks.");
  assert(summary.blockingEmployees === 1, "Should count blocking employees.");
  assert(summary.warningEmployees === 1, "Should count warning employees.");
  assert(summary.totalBlocks === 2, "Should count all blocks.");
  assert(summary.readyEmployees === 2, "Only blocking employees should reduce readiness.");

  assert(
    isAvailabilityBlockActiveOnDate(profiles[0].blocks[0], "2026-07-11"),
    "Block should be active inside its range.",
  );

  assert(
    !isAvailabilityBlockActiveOnDate(profiles[0].blocks[0], "2026-07-13"),
    "Block should not be active outside its range.",
  );
}
