import {
  isAvailabilityBlockActiveOnDate,
  type EmployeeAvailabilityBlock,
  type EmployeeAvailabilityProfile,
} from "./availabilityBookingTypes";

export interface AvailabilityEvaluationInput {
  profiles: readonly EmployeeAvailabilityProfile[];
  date: string;
}

export interface EmployeeAvailabilityEvaluation {
  employeeId: string;
  date: string;
  activeBlocks: EmployeeAvailabilityBlock[];
  blockingBlocks: EmployeeAvailabilityBlock[];
  warningBlocks: EmployeeAvailabilityBlock[];
  isAvailable: boolean;
  status: "available" | "warning" | "blocked";
}

export interface AvailabilityEvaluationResult {
  date: string;
  employees: EmployeeAvailabilityEvaluation[];
  availableEmployees: string[];
  warningEmployees: string[];
  blockedEmployees: string[];
}

export function evaluateEmployeeAvailabilityOnDate(
  profile: EmployeeAvailabilityProfile,
  date: string,
): EmployeeAvailabilityEvaluation {
  const activeBlocks = profile.blocks.filter((block) =>
    isAvailabilityBlockActiveOnDate(block, date),
  );

  const blockingBlocks = activeBlocks.filter((block) => block.severity === "blocking");
  const warningBlocks = activeBlocks.filter((block) => block.severity === "warning");

  const status =
    blockingBlocks.length > 0 ? "blocked" : warningBlocks.length > 0 ? "warning" : "available";

  return {
    employeeId: profile.employeeId,
    date,
    activeBlocks,
    blockingBlocks,
    warningBlocks,
    isAvailable: blockingBlocks.length === 0,
    status,
  };
}

export function evaluateAvailabilityForDate(
  input: AvailabilityEvaluationInput,
): AvailabilityEvaluationResult {
  const employees = input.profiles.map((profile) =>
    evaluateEmployeeAvailabilityOnDate(profile, input.date),
  );

  return {
    date: input.date,
    employees,
    availableEmployees: employees
      .filter((employee) => employee.isAvailable)
      .map((employee) => employee.employeeId),
    warningEmployees: employees
      .filter((employee) => employee.status === "warning")
      .map((employee) => employee.employeeId),
    blockedEmployees: employees
      .filter((employee) => employee.status === "blocked")
      .map((employee) => employee.employeeId),
  };
}
