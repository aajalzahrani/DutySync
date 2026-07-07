import type { PlanningPeriod } from "./planningPeriod";
import type { SchedulingRuleShiftName } from "./schedulingRules";

export interface ShiftDemandCell {
  dateIso: string;
  shiftName: SchedulingRuleShiftName;
  requiredStaff: number;
  optionalStaff: number;
  locked: false;
  notes?: string;
}

export interface ShiftDemandModel {
  planningPeriodId: string;
  localOnly: true;
  cells: ShiftDemandCell[];
}

export function buildEmptyShiftDemandModel(period: PlanningPeriod): ShiftDemandModel {
  return {
    planningPeriodId: period.id,
    localOnly: true,
    cells: period.days.flatMap((day) => [
      {
        dateIso: day.dateIso,
        shiftName: "Day",
        requiredStaff: 0,
        optionalStaff: 0,
        locked: false,
        notes: "Owner target required before coverage rule can be enabled.",
      },
      {
        dateIso: day.dateIso,
        shiftName: "Night",
        requiredStaff: 0,
        optionalStaff: 0,
        locked: false,
        notes: "Owner target required before coverage rule can be enabled.",
      },
      {
        dateIso: day.dateIso,
        shiftName: "Admin",
        requiredStaff: 0,
        optionalStaff: 0,
        locked: false,
        notes: "Admin coverage target placeholder.",
      },
    ]),
  };
}

export function summarizeShiftDemand(model: ShiftDemandModel): {
  totalCells: number;
  totalRequiredStaff: number;
  dayCells: number;
  nightCells: number;
  adminCells: number;
  coverageTargetsEntered: boolean;
} {
  const totalRequiredStaff = model.cells.reduce((sum, cell) => sum + cell.requiredStaff, 0);

  return {
    totalCells: model.cells.length,
    totalRequiredStaff,
    dayCells: model.cells.filter((cell) => cell.shiftName === "Day").length,
    nightCells: model.cells.filter((cell) => cell.shiftName === "Night").length,
    adminCells: model.cells.filter((cell) => cell.shiftName === "Admin").length,
    coverageTargetsEntered: totalRequiredStaff > 0,
  };
}
