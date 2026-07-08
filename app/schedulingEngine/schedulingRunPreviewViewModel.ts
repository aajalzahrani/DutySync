export type SchedulingRunPreviewSeverity = "success" | "warning" | "blocking" | "info";

export interface SchedulingRunPreviewMetric {
  id: string;
  label: string;
  value: string;
  severity: SchedulingRunPreviewSeverity;
}

export interface SchedulingRunPreviewSectionItem {
  id: string;
  label: string;
  value: string;
  severity: SchedulingRunPreviewSeverity;
}

export interface SchedulingRunPreviewSection {
  id: string;
  title: string;
  statusLabel: string;
  severity: SchedulingRunPreviewSeverity;
  items: SchedulingRunPreviewSectionItem[];
}

export interface SchedulingRunPreviewViewModel {
  title: string;
  subtitle: string;
  isReadOnly: true;
  canSaveDraft: false;
  canPublish: false;
  primaryStatusLabel: string;
  primarySeverity: SchedulingRunPreviewSeverity;
  metrics: SchedulingRunPreviewMetric[];
  sections: SchedulingRunPreviewSection[];
  safetyNotes: string[];
}

type LooseRecord = Record<string, unknown>;

function asRecord(value: unknown): LooseRecord {
  return value && typeof value === "object" ? (value as LooseRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asBoolean(value: unknown): boolean {
  return typeof value === "boolean" ? value : false;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function countNestedArray(root: LooseRecord, firstKey: string, secondKey: string): number {
  return asArray(asRecord(root[firstKey])[secondKey]).length;
}

function buildMetric(
  id: string,
  label: string,
  value: string | number,
  severity: SchedulingRunPreviewSeverity,
): SchedulingRunPreviewMetric {
  return {
    id,
    label,
    value: String(value),
    severity,
  };
}

function buildItem(
  id: string,
  label: string,
  value: string | number,
  severity: SchedulingRunPreviewSeverity,
): SchedulingRunPreviewSectionItem {
  return {
    id,
    label,
    value: String(value),
    severity,
  };
}

export function buildSchedulingRunPreviewViewModel(runPackage: unknown): SchedulingRunPreviewViewModel {
  const root = asRecord(runPackage);
  const summary = asRecord(root.summary);
  const analyzer = asRecord(root.analyzer);
  const draft = asRecord(root.draft);
  const draftReview = asRecord(root.draftReview);
  const conflicts = asRecord(root.conflicts);
  const workload = asRecord(root.workload);
  const publishPreflight = asRecord(root.publishPreflight);
  const persistenceDecision = asRecord(root.persistenceDecision);

  const blockingIssues =
    asNumber(summary.blockingIssueCount) || asArray(analyzer.blockingIssues).length || countNestedArray(root, "analyzer", "blockingIssues");
  const warningIssues =
    asNumber(summary.warningIssueCount) || asArray(analyzer.warningIssues).length || countNestedArray(root, "analyzer", "warningIssues");
  const assignments = asNumber(summary.assignmentCount) || asArray(draft.assignments).length;
  const conflictCount = asNumber(summary.conflictCount) || asArray(conflicts.conflicts).length;
  const workloadEmployeeCount =
    asNumber(summary.workloadEmployeeCount) || asArray(workload.employees).length || asArray(workload.employeeSummaries).length;
  const canGenerateDraft = asBoolean(summary.canGenerateDraft) || asBoolean(analyzer.canGenerateDraft);
  const canPublish = asBoolean(summary.canPublish) || asBoolean(publishPreflight.canPublish);
  const canSaveDraft = asBoolean(summary.canSaveDraft) || asBoolean(persistenceDecision.canSaveDraft);

  const primarySeverity: SchedulingRunPreviewSeverity =
    blockingIssues > 0 || conflictCount > 0
      ? "blocking"
      : warningIssues > 0
        ? "warning"
        : "success";

  const primaryStatusLabel =
    primarySeverity === "blocking"
      ? "Needs review before draft can be trusted"
      : primarySeverity === "warning"
        ? "Draft preview ready with warnings"
        : "Draft preview ready";

  return {
    title: "Scheduling Preview",
    subtitle: asString(summary.runLabel, "Read-only scheduling run summary"),
    isReadOnly: true,
    canSaveDraft: false,
    canPublish: false,
    primaryStatusLabel,
    primarySeverity,
    metrics: [
      buildMetric("assignments", "Assignments", assignments, assignments > 0 ? "success" : "warning"),
      buildMetric("blockingIssues", "Blocking issues", blockingIssues, blockingIssues > 0 ? "blocking" : "success"),
      buildMetric("warnings", "Warnings", warningIssues, warningIssues > 0 ? "warning" : "success"),
      buildMetric("conflicts", "Conflicts", conflictCount, conflictCount > 0 ? "blocking" : "success"),
      buildMetric("workloadEmployees", "Employees touched", workloadEmployeeCount, workloadEmployeeCount > 0 ? "info" : "warning"),
    ],
    sections: [
      {
        id: "draft",
        title: "Draft Preview",
        statusLabel: assignments > 0 ? "Generated locally" : "No local assignments",
        severity: assignments > 0 ? "success" : "warning",
        items: [
          buildItem("canGenerateDraft", "Analyzer allows draft", canGenerateDraft ? "Yes" : "No", canGenerateDraft ? "success" : "blocking"),
          buildItem("assignments", "Local assignments", assignments, assignments > 0 ? "success" : "warning"),
        ],
      },
      {
        id: "review",
        title: "Review Gates",
        statusLabel: primaryStatusLabel,
        severity: primarySeverity,
        items: [
          buildItem("blockingIssues", "Blocking issues", blockingIssues, blockingIssues > 0 ? "blocking" : "success"),
          buildItem("warningIssues", "Warnings", warningIssues, warningIssues > 0 ? "warning" : "success"),
          buildItem("conflicts", "Conflicts", conflictCount, conflictCount > 0 ? "blocking" : "success"),
        ],
      },
      {
        id: "publish",
        title: "Publish Safety",
        statusLabel: "Locked in preview mode",
        severity: "info",
        items: [
          buildItem("requestedSave", "Underlying save decision", canSaveDraft ? "Allowed by contract" : "Locked", canSaveDraft ? "warning" : "info"),
          buildItem("requestedPublish", "Underlying publish decision", canPublish ? "Allowed by contract" : "Locked", canPublish ? "warning" : "info"),
          buildItem("uiCanSave", "Preview UI can save", "No", "info"),
          buildItem("uiCanPublish", "Preview UI can publish", "No", "info"),
        ],
      },
    ],
    safetyNotes: [
      "This view model is read-only by design.",
      "It does not write to Firebase or existing schedule collections.",
      "Save and publish actions remain disabled until a separate controlled persistence sprint.",
    ],
  };
}
