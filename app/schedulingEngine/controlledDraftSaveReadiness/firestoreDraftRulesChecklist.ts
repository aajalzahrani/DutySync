import { buildFirestoreDraftContract } from "./firestoreDraftContract";

export interface FirestoreDraftRulesChecklistItem {
  id: string;
  label: string;
  requiredBeforeRealWrite: true;
  implementedInThisPhase: false;
  notes: readonly string[];
}

export interface FirestoreDraftRulesChecklist {
  localOnly: true;
  designOnly: true;
  readyForRealWrite: false;
  itemCount: number;
  items: readonly FirestoreDraftRulesChecklistItem[];
}

export function buildFirestoreDraftRulesChecklist(): FirestoreDraftRulesChecklist {
  const contract = buildFirestoreDraftContract();

  const items: FirestoreDraftRulesChecklistItem[] = [
    {
      id: "owner-auth-required",
      label: "Only authenticated owner can create draft",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: ["Security rules are not modified by this phase."],
    },
    {
      id: "owner-uid-match",
      label: "request.auth.uid must match ownerUid",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: ["Future rule must enforce ownerUid match."],
    },
    {
      id: "schema-version-check",
      label: "schemaVersion must equal contract schema",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: [`Expected schemaVersion=${contract.schemaVersion}.`],
    },
    {
      id: "collection-allowlist",
      label: "Only draft collection may be written",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: [`Allowed preview collection: ${contract.collectionNamePreview}.`],
    },
    {
      id: "no-scheduling-employees",
      label: "Never write schedulingV1_employees",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: ["That collection remains forbidden."],
    },
    {
      id: "placements-not-assignments",
      label: "Draft placements must not be production assignments",
      requiredBeforeRealWrite: true,
      implementedInThisPhase: false,
      notes: ["Draft placements are not published schedule slots."],
    },
  ];

  return {
    localOnly: true,
    designOnly: true,
    readyForRealWrite: false,
    itemCount: items.length,
    items,
  };
}
