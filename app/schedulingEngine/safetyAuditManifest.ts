export interface SchedulingSafetyAuditRule {
  id: string;
  title: string;
  mustRemainTrue: string;
  blockedPatterns: string[];
  reviewCommandHint: string;
}

export const SCHEDULING_SAFETY_AUDIT_RULES: readonly SchedulingSafetyAuditRule[] = [
  {
    id: "feature-flags-off",
    title: "Scheduling feature flags remain disabled",
    mustRemainTrue: "Every scheduling feature flag is false by default.",
    blockedPatterns: [
      "schedulingEngineV1: true",
      "employeeSchedulingProfile: true",
      "autoScheduler: true",
    ],
    reviewCommandHint: "Get-Content app\\schedulingEngine\\features.ts",
  },
  {
    id: "no-firebase-imports",
    title: "No Firebase imports inside scheduling engine",
    mustRemainTrue: "app/schedulingEngine must not import firebase/firestore yet.",
    blockedPatterns: [
      "firebase/",
      "firebase/firestore",
      "getFirestore",
      "collection(",
      "doc(",
    ],
    reviewCommandHint: "Select-String -Path app\\schedulingEngine\\*.ts -Pattern 'firebase|firestore|getFirestore|setDoc|updateDoc|addDoc|deleteDoc' -CaseSensitive:$false",
  },
  {
    id: "no-writes",
    title: "No active writes",
    mustRemainTrue: "Scheduling engine must not write to Firestore or existing app collections.",
    blockedPatterns: [
      "setDoc(",
      "updateDoc(",
      "addDoc(",
      "deleteDoc(",
      "writeBatch(",
      "runTransaction(",
    ],
    reviewCommandHint: "Select-String -Path app\\schedulingEngine\\*.ts -Pattern 'setDoc|updateDoc|addDoc|deleteDoc|writeBatch|runTransaction' -CaseSensitive:$false",
  },
  {
    id: "no-scheduling-employees-collection",
    title: "No schedulingV1_employees collection",
    mustRemainTrue: "Staff Directory/existing employees remains source of truth.",
    blockedPatterns: [
      "schedulingV1_employees",
    ],
    reviewCommandHint: "Select-String -Path app\\schedulingEngine\\*.ts app\\*.tsx -Pattern 'schedulingV1_employees' -CaseSensitive:$false",
  },
  {
    id: "no-current-behavior-touch",
    title: "Do not touch existing roster/sync/publish files",
    mustRemainTrue: "Scheduling hidden work remains isolated.",
    blockedPatterns: [
      "app/components/RosterImport.tsx",
      "app/useRoster.ts",
      "app/useEmployees.ts",
      "app/OperationsDashboardScreen.tsx",
      "functions/",
    ],
    reviewCommandHint: "git diff --name-only",
  },
  {
    id: "employee-id-preserve",
    title: "Employee ID remains raw string document ID",
    mustRemainTrue: "employeeId preserves leading zeros; normalized ID is search-only.",
    blockedPatterns: [
      "documentId: employeeIdNormalized",
      "[employeeIdNormalized]",
    ],
    reviewCommandHint: "Select-String -Path app\\schedulingEngine\\*.ts -Pattern 'employeeIdNormalized|documentId' -CaseSensitive:$false",
  },
];

export function getSchedulingSafetyAuditRuleById(id: string): SchedulingSafetyAuditRule | undefined {
  return SCHEDULING_SAFETY_AUDIT_RULES.find((rule) => rule.id === id);
}

export function formatSchedulingSafetyAuditManifest(): string {
  return [
    "Scheduling Safety Audit Manifest",
    ...SCHEDULING_SAFETY_AUDIT_RULES.flatMap((rule) => [
      "",
      `${rule.id}: ${rule.title}`,
      `Must remain true: ${rule.mustRemainTrue}`,
      `Blocked patterns: ${rule.blockedPatterns.join(", ")}`,
      `Review command: ${rule.reviewCommandHint}`,
    ]),
  ].join("\n");
}
