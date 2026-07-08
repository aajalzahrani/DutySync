import type { SchedulingDemandRequirement } from "./schedulingDemandTypes";

export type SchedulingDraftStatus = "not_started" | "ready_for_manual_draft" | "blocked";

export type SchedulingDraftCandidateStatus = "eligible" | "warning" | "blocked";

export interface SchedulingDraftEmployeeProfile {
  employeeId: string;
  displayName?: string;
  homeGroup?: string;
  skillIds?: readonly string[];
}

export interface SchedulingDraftCandidate {
  employeeId: string;
  displayName?: string;
  status: SchedulingDraftCandidateStatus;
  reasons: string[];
  matchedHomeGroup: boolean;
  matchedSkills: boolean;
}

export interface SchedulingDraftSlot {
  requirement: SchedulingDemandRequirement;
  candidates: SchedulingDraftCandidate[];
  eligibleCandidates: SchedulingDraftCandidate[];
  warningCandidates: SchedulingDraftCandidate[];
  blockedCandidates: SchedulingDraftCandidate[];
  status: "covered_by_candidates" | "short_on_candidates" | "no_candidates";
}

export interface SchedulingDraftPreflightResult {
  status: SchedulingDraftStatus;
  slots: SchedulingDraftSlot[];
  totalSlots: number;
  readySlots: number;
  shortSlots: number;
  blockedSlots: number;
  warnings: string[];
  blockers: string[];
}

export interface SchedulingManualDraftAssignment {
  requirementId: string;
  employeeId: string;
  assignedBy: string;
  assignedAt: string;
  note?: string;
}

export interface SchedulingDraftSchedule {
  id: string;
  demandPlanId: string;
  status: "draft" | "review" | "blocked";
  assignments: readonly SchedulingManualDraftAssignment[];
  createdAt: string;
  createdBy: string;
}
