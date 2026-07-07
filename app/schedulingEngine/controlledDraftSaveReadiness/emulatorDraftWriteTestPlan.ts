import { buildFirestoreDraftRulesChecklist } from "./firestoreDraftRulesChecklist";

export interface EmulatorDraftWriteTestCase {
  id: string;
  title: string;
  expectedResult: "allow_in_future_emulator" | "deny_in_future_emulator";
  implementedInThisPhase: false;
  notes: readonly string[];
}

export interface EmulatorDraftWriteTestPlan {
  localOnly: true;
  designOnly: true;
  emulatorExecutionEnabled: false;
  testCaseCount: number;
  cases: readonly EmulatorDraftWriteTestCase[];
}

export function buildEmulatorDraftWriteTestPlan(): EmulatorDraftWriteTestPlan {
  const checklist = buildFirestoreDraftRulesChecklist();

  const cases: EmulatorDraftWriteTestCase[] = [
    {
      id: "owner-create-valid-draft",
      title: "Owner can create valid draft in future emulator test",
      expectedResult: "allow_in_future_emulator",
      implementedInThisPhase: false,
      notes: ["Future only. No emulator code runs in this phase."],
    },
    {
      id: "anonymous-denied",
      title: "Anonymous user denied",
      expectedResult: "deny_in_future_emulator",
      implementedInThisPhase: false,
      notes: ["Must be added before real production writes."],
    },
    {
      id: "owner-uid-mismatch-denied",
      title: "Mismatched ownerUid denied",
      expectedResult: "deny_in_future_emulator",
      implementedInThisPhase: false,
      notes: ["Protects drafts from cross-owner writes."],
    },
    {
      id: "invalid-schema-denied",
      title: "Invalid schema denied",
      expectedResult: "deny_in_future_emulator",
      implementedInThisPhase: false,
      notes: [`Checklist items: ${checklist.itemCount}.`],
    },
    {
      id: "forbidden-employees-collection-denied",
      title: "schedulingV1_employees write denied",
      expectedResult: "deny_in_future_emulator",
      implementedInThisPhase: false,
      notes: ["Forbidden collection must stay blocked."],
    },
  ];

  return {
    localOnly: true,
    designOnly: true,
    emulatorExecutionEnabled: false,
    testCaseCount: cases.length,
    cases,
  };
}
