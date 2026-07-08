export type AvailabilityBlockReason =
  | "leave"
  | "training"
  | "sick_leave"
  | "assignment"
  | "personal_request"
  | "admin_block"
  | "unknown";

export type AvailabilityBlockSource =
  | "booking"
  | "staff_request"
  | "admin_override"
  | "imported_schedule"
  | "manual_review";

export type AvailabilityBlockSeverity = "info" | "warning" | "blocking";

export interface SchedulingAvailabilityDateRange {
  startDate: string;
  endDate: string;
}

export interface EmployeeAvailabilityBlock {
  employeeId: string;
  range: SchedulingAvailabilityDateRange;
  reason: AvailabilityBlockReason;
  source: AvailabilityBlockSource;
  severity: AvailabilityBlockSeverity;
  note?: string;
}

export interface EmployeeAvailabilityProfile {
  employeeId: string;
  blocks: EmployeeAvailabilityBlock[];
}

export interface AvailabilityReadinessSummary {
  totalEmployees: number;
  employeesWithBlocks: number;
  blockingEmployees: number;
  warningEmployees: number;
  totalBlocks: number;
  blockingBlocks: number;
  warningBlocks: number;
  readyEmployees: number;
}

export function isAvailabilityBlockActiveOnDate(
  block: EmployeeAvailabilityBlock,
  date: string,
): boolean {
  return block.range.startDate <= date && date <= block.range.endDate;
}

export function summarizeAvailabilityReadiness(
  profiles: readonly EmployeeAvailabilityProfile[],
): AvailabilityReadinessSummary {
  const employeesWithBlocks = profiles.filter((profile) => profile.blocks.length > 0).length;
  const blockingEmployees = profiles.filter((profile) =>
    profile.blocks.some((block) => block.severity === "blocking"),
  ).length;
  const warningEmployees = profiles.filter((profile) =>
    profile.blocks.some((block) => block.severity === "warning"),
  ).length;

  const blocks = profiles.flatMap((profile) => profile.blocks);
  const blockingBlocks = blocks.filter((block) => block.severity === "blocking").length;
  const warningBlocks = blocks.filter((block) => block.severity === "warning").length;

  return {
    totalEmployees: profiles.length,
    employeesWithBlocks,
    blockingEmployees,
    warningEmployees,
    totalBlocks: blocks.length,
    blockingBlocks,
    warningBlocks,
    readyEmployees: Math.max(0, profiles.length - blockingEmployees),
  };
}
