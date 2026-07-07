import {
  buildLocalScheduleBoardDates,
  createLocalScheduleBoardPreviewPeriod,
  type LocalScheduleBoardPeriod,
} from "./localScheduleBoardPeriod";

export type LocalScheduleBoardShiftName = "Day" | "Night" | "Admin";
export type LocalScheduleBoardCellStatus = "open_gap" | "covered_preview" | "not_required";

export interface LocalScheduleBoardCell {
  id: string;
  dateIso: string;
  shiftName: LocalScheduleBoardShiftName;
  requiredStaff: number;
  previewPlacedEmployeeIds: readonly string[];
  gap: number;
  status: LocalScheduleBoardCellStatus;
  localOnly: true;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  publishEnabled: false;
}

export interface LocalScheduleBoard {
  id: string;
  period: LocalScheduleBoardPeriod;
  localOnly: true;
  dryRunOnly: true;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canMutateWorkspace: false;
  canPublish: false;
  cells: readonly LocalScheduleBoardCell[];
}

export const LOCAL_SCHEDULE_BOARD_SHIFTS: readonly LocalScheduleBoardShiftName[] = [
  "Day",
  "Night",
  "Admin",
] as const;

function requiredStaffForShift(shiftName: LocalScheduleBoardShiftName): number {
  if (shiftName === "Admin") return 1;
  return 2;
}

function createCell(dateIso: string, shiftName: LocalScheduleBoardShiftName): LocalScheduleBoardCell {
  const requiredStaff = requiredStaffForShift(shiftName);
  const previewPlacedEmployeeIds: readonly string[] = [];
  const gap = Math.max(requiredStaff - previewPlacedEmployeeIds.length, 0);

  return {
    id: `${dateIso}-${shiftName.toLowerCase()}`,
    dateIso,
    shiftName,
    requiredStaff,
    previewPlacedEmployeeIds,
    gap,
    status: requiredStaff === 0 ? "not_required" : gap > 0 ? "open_gap" : "covered_preview",
    localOnly: true,
    assignmentCreationEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    publishEnabled: false,
  };
}

export function createLocalScheduleBoardPreview(): LocalScheduleBoard {
  const period = createLocalScheduleBoardPreviewPeriod();
  const dates = buildLocalScheduleBoardDates(period);

  return {
    id: "local-schedule-board-preview",
    period,
    localOnly: true,
    dryRunOnly: true,
    canWriteFirebase: false,
    canCreateAssignments: false,
    canMutateWorkspace: false,
    canPublish: false,
    cells: dates.flatMap((dateIso) =>
      LOCAL_SCHEDULE_BOARD_SHIFTS.map((shiftName) => createCell(dateIso, shiftName)),
    ),
  };
}
