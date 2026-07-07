import type { LocalScheduleBoardShiftName } from "../localScheduleBoard";
import type { LocalBoardEditorState } from "./localBoardEditorTypes";

export interface LocalBoardEditorRuleResult {
  allowed: boolean;
  reason: string | null;
}

export function canAddLocalPreviewPlacement(
  state: LocalBoardEditorState,
  input: {
    dateIso: string;
    shiftName: LocalScheduleBoardShiftName;
    employeeId: string;
  },
): LocalBoardEditorRuleResult {
  const employee = state.previewEmployees.find((item) => item.employeeId === input.employeeId);

  if (!employee) {
    return {
      allowed: false,
      reason: `Preview employee ${input.employeeId} is not available in local sandbox.`,
    };
  }

  const duplicateSameDay = state.placements.some(
    (placement) => placement.dateIso === input.dateIso && placement.employeeId === input.employeeId,
  );

  if (duplicateSameDay) {
    return {
      allowed: false,
      reason: `Preview employee ${input.employeeId} is already placed on ${input.dateIso}.`,
    };
  }

  if (!employee.eligibleShiftNames.includes(input.shiftName)) {
    return {
      allowed: false,
      reason: `Preview employee ${input.employeeId} is not eligible for ${input.shiftName}.`,
    };
  }

  return {
    allowed: true,
    reason: null,
  };
}
