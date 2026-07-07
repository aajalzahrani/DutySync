import { createDisabledSchedulingDraftStorageAdapter } from "./schedulingDraftStorageDisabledAdapter";
import { buildSchedulingFirestoreSecurityPlan } from "./schedulingFirestoreSecurityPlan";
import { buildSchedulingPersistenceSchemaDesign } from "./schedulingPersistenceSchema";

export interface SchedulingPersistenceDesignReviewModel {
  title: string;
  subtitle: string;
  designOnly: true;
  firebaseImportsAllowed: false;
  readsEnabled: false;
  writesEnabled: false;
  deletesEnabled: false;
  ownerApprovalEnabled: false;
  assignmentsEnabled: false;
  publishEnabled: false;
  collectionCount: number;
  disabledAdapterLines: readonly string[];
  schemaLines: readonly string[];
  securityLines: readonly string[];
  stopLines: readonly string[];
}

export function buildSchedulingPersistenceDesignReviewModel(): SchedulingPersistenceDesignReviewModel {
  const schema = buildSchedulingPersistenceSchemaDesign();
  const adapter = createDisabledSchedulingDraftStorageAdapter();
  const security = buildSchedulingFirestoreSecurityPlan();

  return {
    title: "Firebase Design Only",
    subtitle: "Future persistence schema, disabled adapter contract, and security plan. No Firebase access.",
    designOnly: true,
    firebaseImportsAllowed: false,
    readsEnabled: false,
    writesEnabled: false,
    deletesEnabled: false,
    ownerApprovalEnabled: false,
    assignmentsEnabled: false,
    publishEnabled: false,
    collectionCount: schema.collections.length,
    disabledAdapterLines: adapter.describe(),
    schemaLines: [
      `Phase: ${schema.phase}`,
      `Design only: ${schema.designOnly ? "Yes" : "No"}`,
      `Collections planned: ${schema.collections.length}`,
      `Coverage draft status: ${schema.coverageDraftShape.status}`,
      `Employee ID policy: ${schema.coverageDraftShape.employeeIdPolicy}`,
    ],
    securityLines: [
      `Rules deployed: ${security.deployed ? "Yes" : "No"}`,
      `Rules written to Firebase: ${security.rulesWrittenToFirebase ? "Yes" : "No"}`,
      ...security.safetyLines,
    ],
    stopLines: [
      "Do not add Firebase SDK imports in this phase.",
      "Do not enable reads.",
      "Do not enable writes.",
      "Do not add save buttons.",
      "Do not add approval actions.",
      "Do not create assignment drafts.",
      "Do not publish schedules.",
    ],
  };
}
