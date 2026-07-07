import { trialNowIso } from "./trialClock";
import type { RealisticTrialDraft, TrialPlacement, TrialValidationSummary } from "./realisticOwnerTrialModeTypes";

export function buildTrialPlacements(): readonly TrialPlacement[] {
  return [
    {
      id: "trial-slot-001",
      employeeId: "001306",
      employeeName: "Employee One",
      date: "2026-07-08",
      shift: "Day",
      area: "CC",
      status: "trial",
    },
    {
      id: "trial-slot-002",
      employeeId: "009999",
      employeeName: "Admin User",
      date: "2026-07-08",
      shift: "Admin",
      area: "Admin Support",
      status: "trial",
    },
    {
      id: "trial-slot-003",
      employeeId: "001306",
      employeeName: "Employee One",
      date: "2026-07-09",
      shift: "Night",
      area: "GC",
      status: "trial",
    },
  ];
}

export function buildTrialValidationSummary(): TrialValidationSummary {
  return {
    conflictCount: 0,
    warningCount: 1,
    isPublishReady: true,
    messages: [
      "No blocking conflicts found in trial data.",
      "One trial warning remains for owner review.",
      "Final publish is simulation-only and cannot write production.",
    ],
  };
}

export function buildRealisticTrialDraft(ownerUid = "owner-trial", ownerEmail = "owner@example.com"): RealisticTrialDraft {
  const now = trialNowIso();

  return {
    draftId: "trial-draft-001",
    ownerUid,
    ownerEmail,
    status: "trial_draft",
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    source: "realistic_owner_trial_mode",
    localOnly: true,
    productionWrite: false,
    productionRead: false,
    realPublish: false,
    placements: buildTrialPlacements(),
    validation: buildTrialValidationSummary(),
  };
}
