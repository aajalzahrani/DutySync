import React from "react";
import { RealisticOwnerTrialModeSection } from "./schedulingPreviewSections";
import { EmulatorDraftIoAndProductionDesignSection } from "./schedulingPreviewSections";
import { IsolatedEmulatorDraftAdapterSection } from "./schedulingPreviewSections";
import { PublishReadinessAndControlledExecutionSection } from "./schedulingPreviewSections";
import { HardGatedDraftWriteAndOwnerReviewSection } from "./schedulingPreviewSections";
import { ControlledDraftSaveReadinessSection } from "./schedulingPreviewSections";
import { ControlledDraftPersistenceDesignSection, LocalScheduleFinalReviewSection } from "./schedulingPreviewSections";
import { LocalDraftLifecycleSection, SaveRequestPreviewSection, PersistenceReadinessPreflightSection } from "./schedulingPreviewSections";
import { LocalConflictResolutionSection, DraftPersistenceBoundarySection } from "./schedulingPreviewSections";
import { LocalCandidatePoolSuggestionsSection, LocalDraftReviewPackageSection } from "./schedulingPreviewSections";
import { InteractiveLocalBoardEditorSection } from "./schedulingPreviewSections";
import { LocalScheduleValidationSection, DraftSaveDryRunGateSection } from "./schedulingPreviewSections";
import { LocalScheduleBoardBuilderSection, ManualPlacementSandboxSection } from "./schedulingPreviewSections";
import { LatePhaseSchedulingPreviewSections, SchedulingFinalCleanupGovernanceSection } from "./schedulingPreviewSections";
import ManualPlanningLocalReadinessSection from "./ManualPlanningLocalReadinessSection";
import SchedulingSafePersistencePrepSection from "./SchedulingSafePersistencePrepSection";
import SchedulingPersistenceDesignSection from "./SchedulingPersistenceDesignSection";
import CoverageTargetUxCompletionSection from "./CoverageTargetUxCompletionSection";
import SchedulingPreviewBatchReviewSection from "./SchedulingPreviewBatchReviewSection";
import SchedulingFoundationSection from "./SchedulingFoundationSection";
import CoverageTargetEntrySection from "./CoverageTargetEntrySection";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors } from "./theme";
import { SCHEDULING_FEATURES } from "./schedulingEngine/features";
import { buildLocalSchedulingPreferencePreviewData } from "./schedulingEngine/schedulingPreferenceLocalPreviewData";
import {
  buildSchedulingPreferenceReviewModel,
  formatSchedulingPreferenceReviewSummary,
} from "./schedulingEngine/schedulingPreferenceReviewModel";
import { createDefaultSchedulingRuleSet } from "./schedulingEngine/schedulingRuleDefaults";
import { evaluateSchedulingRuleReadiness } from "./schedulingEngine/schedulingRuleReadiness";
import { buildManualPlanningSandboxPreviewModel } from "./schedulingEngine/manualPlanningSandboxPreviewModel";
import { buildCoverageTargetPreviewModel } from "./schedulingEngine/coverageTargetPreviewModel";
import { buildCandidatePoolPreviewModel } from "./schedulingEngine/candidatePoolPreviewModel";
import { buildManualPlanningWorkspacePreviewModel } from "./schedulingEngine/manualPlanningWorkspacePreviewModel";
import { buildPlanningDecisionPreviewModel } from "./schedulingEngine/planningDecisionPreviewModel";
import { buildPlanningGovernancePreviewModel } from "./schedulingEngine/planningGovernancePreviewModel";
import { buildSchedulingFoundationCloseoutPreviewModel } from "./schedulingEngine/schedulingFoundationCloseoutPreviewModel";
import {
  buildSchedulingRuleSummary,
  formatSchedulingRuleSummary,
} from "./schedulingEngine/schedulingRuleSummary";

function Line({ label, value }: { label: string; value: string | number | boolean }) {
  return (
    <View style={s.line}>
      <Text style={s.lineLabel}>{label}</Text>
      <Text style={s.lineValue}>{String(value)}</Text>
    </View>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>{title}</Text>
      {!!subtitle && <Text style={s.cardSub}>{subtitle}</Text>}
      <View style={s.cardBody}>{children}</View>
    </View>
  );
}

export default function SchedulingProfileReviewPreviewScreen({ route }: any) {
  const user = route?.params?.user || {};
  const normalizedRole = String(user?.role || user?.userRole || user?.accessLevel || "").trim().toLowerCase();
  const isOwnerForSchedulingPreview = Boolean(
    user?.isOwner === true ||
      user?.owner === true ||
      normalizedRole === "owner" ||
      normalizedRole === "admin_owner" ||
      normalizedRole === "super_owner",
  );
  const featureEnabled = Boolean(
    isOwnerForSchedulingPreview &&
      (SCHEDULING_FEATURES.schedulingEngineV1 || SCHEDULING_FEATURES.schedulingEngineOwnerPreview),
  );

  if (!isOwnerForSchedulingPreview) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: "900", marginBottom: 10 }}>
            Owner access required
          </Text>
          <Text style={{ color: colors.mutedText, fontSize: 14, fontWeight: "700", lineHeight: 20 }}>
            Scheduling Engine preview is available only for owner trial testing.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!featureEnabled) {
    return (
      <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
        <View style={s.lockedWrap}>
          <View style={s.lockedCard}>
            <Text style={s.kicker}>Scheduling Engine</Text>
            <Text style={s.lockedTitle}>Preview Locked</Text>
            <Text style={s.lockedSub}>
              Scheduling Engine is registered for owner testing, but the feature flag is off.
            </Text>
            <Text style={s.lockedNote}>
              No Firebase reads, no writes, and no schedule generation are active.
            </Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const preferenceData = buildLocalSchedulingPreferencePreviewData();
  const preferenceModel = buildSchedulingPreferenceReviewModel(preferenceData);
  const preferenceSummary = formatSchedulingPreferenceReviewSummary(preferenceModel);
  const ruleSet = createDefaultSchedulingRuleSet();
  const ruleSummary = buildSchedulingRuleSummary(ruleSet);
  const ruleReadiness = evaluateSchedulingRuleReadiness(ruleSet);
  const ruleSummaryText = formatSchedulingRuleSummary(ruleSummary);
  const manualSandbox = buildManualPlanningSandboxPreviewModel();
  const coverageTargets = buildCoverageTargetPreviewModel();
  const candidatePool = buildCandidatePoolPreviewModel();
  const manualWorkspace = buildManualPlanningWorkspacePreviewModel();
  const decisionPreview = buildPlanningDecisionPreviewModel();
  const governancePreview = buildPlanningGovernancePreviewModel();
  const foundationCloseout = buildSchedulingFoundationCloseoutPreviewModel();

  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <View style={s.header}>
          <Text style={s.kicker}>Owner Local Preview</Text>
          <Text style={s.title}>Scheduling Engine</Text>
          <Text style={s.subtitle}>
            Local-only preview for scheduling profiles, preferences, and rules.
          </Text>
          <Text style={s.userText}>
            User: {user?.fullName || user?.employeeName || user?.email || "Owner"}
          </Text>
        </View>

        <SectionCard
          title="Safety Status"
          subtitle="This preview is intentionally disconnected from production scheduling."
        >
          <Line label="Firebase reads" value="No" />
          <Line label="Firebase writes" value="No" />
          <Line label="Schedule generation" value="No" />
          <Line label="Roster/sync/publish changes" value="No" />
          <Line label="Local preview data" value="Yes" />
        </SectionCard>

        <SectionCard title="Preference Summary" subtitle="Local sample preferences only.">
          <Text style={s.preText}>{preferenceSummary}</Text>
        </SectionCard>

        <SectionCard title="Preference Review Rows">
          {preferenceModel.rows.map((row) => (
            <View key={row.employeeId} style={s.rowCard}>
              <View style={s.rowHead}>
                <Text style={s.rowTitle}>{row.employeeId}</Text>
                <Text style={[s.badge, row.needsOwnerReview ? s.badgeWarn : s.badgeOk]}>
                  {row.needsOwnerReview ? "Needs review" : "Ready"}
                </Text>
              </View>
              <Line label="Religion" value={row.religionGroup} />
              <Line label="Preferred shifts" value={row.preferredShifts.join(", ") || "None"} />
              <Line label="Avoided shifts" value={row.avoidedShifts.join(", ") || "None"} />
              <Line label="Max consecutive" value={row.maxConsecutiveShifts || "Not set"} />
              <Line label="Rest days after block" value={row.minRestDaysAfterBlock ?? "Not set"} />
              <Line label="Max weekends" value={row.maxWeekendsPerPeriod ?? "Not set"} />
            </View>
          ))}
        </SectionCard>

        <SectionCard title="Rule Summary" subtitle="Rules are model-only. Coverage targets remain disabled.">
          <Text style={s.preText}>{ruleSummaryText}</Text>
        </SectionCard>

        <SectionCard title="Rule Readiness">
          <Line label="Ready for local preview" value={ruleReadiness.readyForLocalPreview ? "Yes" : "No"} />
          <Line label="Ready for Firebase read-only" value="No" />
          <Line label="Ready for schedule generation" value="No" />
          <Text style={s.listTitle}>Warnings</Text>
          {ruleReadiness.warnings.length ? (
            ruleReadiness.warnings.map((warning) => (
              <Text key={warning} style={s.warningText}>- {warning}</Text>
            ))
          ) : (
            <Text style={s.mutedText}>No warnings.</Text>
          )}
        </SectionCard>
        <SectionCard
          title={manualSandbox.title}
          subtitle={manualSandbox.subtitle}
        >
          <Line label="Ready for manual sandbox" value={manualSandbox.readyForManualSandbox ? "Yes" : "No"} />
          <Line label="Ready for auto scheduling" value="No" />
          <Line label="Ready for Firebase" value="No" />
          <Line label="Planning days" value={manualSandbox.planningDays} />
          <Line label="Demand cells" value={manualSandbox.demandCells} />
          <Line label="Coverage targets entered" value={manualSandbox.coverageTargetsEntered ? "Yes" : "No"} />
          <Line label="Eligibility checks" value={manualSandbox.eligibilityTotal} />
          <Line label="Needs owner review" value={manualSandbox.eligibilityNeedsOwnerReview} />

          <Text style={s.listTitle}>Sandbox Safety</Text>
          {manualSandbox.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Sandbox Warnings</Text>
          {manualSandbox.warnings.length ? (
            manualSandbox.warnings.map((warning) => (
              <Text key={warning} style={s.warningText}>- {warning}</Text>
            ))
          ) : (
            <Text style={s.mutedText}>No warnings.</Text>
          )}
        </SectionCard>
        <SectionCard
          title={coverageTargets.title}
          subtitle={coverageTargets.subtitle}
        >
          <Line label="Local only" value="Yes" />
          <Line label="Valid target plan" value={coverageTargets.valid ? "Yes" : "No"} />
          <Line label="Coverage cells" value={coverageTargets.totalCells} />
          <Line label="Targets entered" value={coverageTargets.targetCellsEntered} />
          <Line label="Total required staff" value={coverageTargets.totalRequiredStaff} />
          <Line label="Current gap" value={coverageTargets.totalGap} />
          <Line label="Ready for manual planning" value="No" />
          <Line label="Ready for auto scheduling" value="No" />

          <Text style={s.listTitle}>Gap Summary</Text>
          <Text style={s.preText}>{coverageTargets.summaryText}</Text>

          <Text style={s.listTitle}>Coverage Warnings</Text>
          {coverageTargets.warnings.length ? (
            coverageTargets.warnings.map((warning) => (
              <Text key={warning} style={s.warningText}>- {warning}</Text>
            ))
          ) : (
            <Text style={s.mutedText}>No warnings.</Text>
          )}
        </SectionCard>

        <SectionCard
          title={candidatePool.title}
          subtitle={candidatePool.subtitle}
        >
          <Line label="Local only" value="Yes" />
          <Line label="Ready for preview" value={candidatePool.readyForPreview ? "Yes" : "No"} />
          <Line label="Ready for assignments" value="No" />
          <Line label="Ready for auto scheduling" value="No" />
          <Line label="Ready for Firebase" value="No" />
          <Line label="Candidates" value={candidatePool.candidateTotal} />
          <Line label="Candidate profiles needing review" value={candidatePool.candidateNeedsOwnerReview} />
          <Line label="Demand cells evaluated" value={candidatePool.demandCellsEvaluated} />
          <Line label="Total evaluations" value={candidatePool.totalEvaluations} />
          <Line label="Hard blocked combinations" value={candidatePool.hardBlocked} />
          <Line label="Combinations needing review" value={candidatePool.needsOwnerReview} />
          <Line label="Average score" value={candidatePool.averageScore} />
          <Line label="Highest score" value={candidatePool.highestScore} />
          <Line label="Lowest score" value={candidatePool.lowestScore} />

          <Text style={s.listTitle}>Candidate Pool Safety</Text>
          {candidatePool.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Candidate Pool Warnings</Text>
          {candidatePool.warnings.length ? (
            candidatePool.warnings.map((warning) => (
              <Text key={warning} style={s.warningText}>- {warning}</Text>
            ))
          ) : (
            <Text style={s.mutedText}>No warnings.</Text>
          )}
        </SectionCard>

        <SectionCard
          title={manualWorkspace.title}
          subtitle={manualWorkspace.subtitle}
        >
          <Line label="Local only" value="Yes" />
          <Line label="Ready for display" value={manualWorkspace.readyForDisplay ? "Yes" : "No"} />
          <Line label="Ready for manual assignments" value="No" />
          <Line label="Ready for auto scheduling" value="No" />
          <Line label="Ready for Firebase" value="No" />
          <Line label="Total slots" value={manualWorkspace.totalSlots} />
          <Line label="Not-ready slots" value={manualWorkspace.notReadySlots} />
          <Line label="Empty slots" value={manualWorkspace.emptySlots} />
          <Line label="Blocked slots" value={manualWorkspace.blockedSlots} />
          <Line label="Total required staff" value={manualWorkspace.totalRequiredStaff} />
          <Line label="Total filled staff" value={manualWorkspace.totalFilledStaff} />
          <Line label="Remaining gap" value={manualWorkspace.totalRemainingGap} />

          <Text style={s.listTitle}>Sample Empty Slots</Text>
          {manualWorkspace.sampleSlots.map((slot) => (
            <Text key={slot.slotId} style={s.mutedText}>
              - {slot.dateIso} / {slot.shiftName} / {slot.status} / gap {slot.remainingGap}
            </Text>
          ))}

          <Text style={s.listTitle}>Workspace Safety</Text>
          {manualWorkspace.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Workspace Warnings</Text>
          {manualWorkspace.warnings.length ? (
            manualWorkspace.warnings.map((warning) => (
              <Text key={warning} style={s.warningText}>- {warning}</Text>
            ))
          ) : (
            <Text style={s.mutedText}>No warnings.</Text>
          )}
        </SectionCard>

        <SectionCard
          title={decisionPreview.title}
          subtitle={decisionPreview.subtitle}
        >
          <Line label="Local only" value="Yes" />
          <Line label="Selected employee" value={decisionPreview.selectedEmployeeId} />
          <Line label="Selected shift" value={decisionPreview.selectedShiftName} />
          <Line label="Selected date" value={decisionPreview.selectedDateIso} />
          <Line label="Candidate score" value={decisionPreview.selectedScore} />
          <Line label="Explanation result" value={decisionPreview.explanationResult} />
          <Line label="Can create assignment" value="No" />
          <Line label="Can persist to Firebase" value="No" />
          <Line label="Can publish schedule" value="No" />
          <Line label="Can run auto scheduler" value="No" />
          <Line label="Guardrail blockers" value={decisionPreview.blockerCount} />
          <Line label="Guardrail warnings" value={decisionPreview.warningCount} />

          <Text style={s.listTitle}>Candidate Explanation</Text>
          {decisionPreview.explanationLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Guardrail Summary</Text>
          <Text style={s.preText}>{decisionPreview.guardrailSummary}</Text>

          <Text style={s.listTitle}>Decision Safety</Text>
          {decisionPreview.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}
        </SectionCard>

        <SectionCard
          title={governancePreview.title}
          subtitle={governancePreview.subtitle}
        >
          <Line label="Local only" value="Yes" />
          <Line label="Go/no-go decision" value={governancePreview.goNoGoDecision} />
          <Line label="Quality score" value={governancePreview.qualityScore} />
          <Line label="Quality grade" value={governancePreview.qualityGrade} />
          <Line label="Approval gates" value={governancePreview.approvalTotal} />
          <Line label="Blocked approval gates" value={governancePreview.approvalBlocked} />
          <Line label="Ready-for-review gates" value={governancePreview.approvalReadyForReview} />
          <Line label="Risk items" value={governancePreview.riskTotal} />
          <Line label="High risks" value={governancePreview.highRisks} />
          <Line label="Unmitigated risks" value={governancePreview.unmitigatedRisks} />
          <Line label="Can proceed to assignments" value="No" />
          <Line label="Can proceed to Firebase" value="No" />
          <Line label="Can proceed to auto scheduling" value="No" />
          <Line label="Can proceed to publish" value="No" />

          <Text style={s.listTitle}>Owner Approval Gates</Text>
          {governancePreview.approvalLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Risk Register</Text>
          {governancePreview.riskLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>NO-GO Reasons</Text>
          {governancePreview.goNoGoReasons.map((line) => (
            <Text key={line} style={s.warningText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Governance Safety</Text>
          {governancePreview.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}
        </SectionCard>

        <SectionCard
          title={foundationCloseout.title}
          subtitle={foundationCloseout.subtitle}
        >
          <Line label="Foundation / architecture" value={`${foundationCloseout.foundationPercent}%`} />
          <Line label="Production scheduling" value={`${foundationCloseout.productionSchedulingPercent}%`} />
          <Line label="Firebase scheduling" value={`${foundationCloseout.firebaseSchedulingPercent}%`} />
          <Line label="Auto scheduling" value={`${foundationCloseout.autoSchedulingPercent}%`} />
          <Line label="Inventory areas" value={foundationCloseout.inventoryTotal} />
          <Line label="Preview-ready areas" value={foundationCloseout.inventoryPreviewReady} />
          <Line label="Blocked-by-design areas" value={foundationCloseout.inventoryBlockedByDesign} />
          <Line label="Safety invariants" value={foundationCloseout.safetyInvariantCount} />
          <Line label="Release allowed" value="No" />
          <Line label="Release blockers" value={foundationCloseout.releaseBlockerCount} />
          <Line label="Roadmap steps remaining" value={foundationCloseout.roadmapCount} />

          <Text style={s.listTitle}>Recommended Next Step</Text>
          <Text style={s.warningText}>- {foundationCloseout.recommendedNextStep}</Text>

          <Text style={s.listTitle}>Closeout Safety</Text>
          {foundationCloseout.safetyLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Release Blockers</Text>
          {foundationCloseout.blockerLines.map((line) => (
            <Text key={line} style={s.warningText}>- {line}</Text>
          ))}

          <Text style={s.listTitle}>Remaining Roadmap</Text>
          {foundationCloseout.roadmapLines.map((line) => (
            <Text key={line} style={s.mutedText}>- {line}</Text>
          ))}
        </SectionCard>

        {/* Split preview sections are canonical. Do not re-add legacy inline coverage/foundation panels. */}
        <CoverageTargetEntrySection />


        <SchedulingFoundationSection />


        <CoverageTargetUxCompletionSection />

        <SchedulingPersistenceDesignSection />

        <SchedulingSafePersistencePrepSection />

        <ManualPlanningLocalReadinessSection />

        <LocalScheduleBoardBuilderSection />

        <ManualPlacementSandboxSection />

        <LocalScheduleValidationSection />

        <DraftSaveDryRunGateSection />

        <InteractiveLocalBoardEditorSection />

        <LocalCandidatePoolSuggestionsSection />

        <LocalDraftReviewPackageSection />

        <LocalConflictResolutionSection />

        <DraftPersistenceBoundarySection />

        <LocalDraftLifecycleSection />

        <SaveRequestPreviewSection />

        <PersistenceReadinessPreflightSection />

        <ControlledDraftPersistenceDesignSection />

        <LocalScheduleFinalReviewSection />

        <ControlledDraftSaveReadinessSection />

        <HardGatedDraftWriteAndOwnerReviewSection />

        <PublishReadinessAndControlledExecutionSection />

        <IsolatedEmulatorDraftAdapterSection />

        <EmulatorDraftIoAndProductionDesignSection />

        <RealisticOwnerTrialModeSection />

        <LatePhaseSchedulingPreviewSections />

        <SchedulingFinalCleanupGovernanceSection />

        <SchedulingPreviewBatchReviewSection />

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.cream,
  },
  lockedWrap: {
    flex: 1,
    padding: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  lockedCard: {
    width: "100%",
    maxWidth: 520,
    borderRadius: 28,
    padding: 22,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  kicker: {
    color: colors.coral,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  lockedTitle: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "900",
    marginTop: 8,
  },
  lockedSub: {
    color: colors.mutedText,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 22,
    marginTop: 10,
  },
  lockedNote: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "800",
    lineHeight: 20,
    marginTop: 16,
  },
  scroll: {
    padding: 18,
    paddingBottom: 80,
  },
  header: {
    marginBottom: 14,
  },
  title: {
    color: colors.text,
    fontSize: 31,
    fontWeight: "900",
    marginTop: 6,
  },
  subtitle: {
    color: colors.mutedText,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 22,
    marginTop: 8,
  },
  userText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "800",
    marginTop: 10,
  },
  card: {
    borderRadius: 24,
    padding: 16,
    marginTop: 14,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "900",
  },
  cardSub: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 19,
    marginTop: 4,
  },
  cardBody: {
    marginTop: 12,
  },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 7,
  },
  lineLabel: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: "800",
    flex: 1,
  },
  lineValue: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "900",
    flex: 1,
    textAlign: "right",
  },
  preText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 21,
  },
  rowCard: {
    borderRadius: 18,
    padding: 13,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    marginBottom: 10,
  },
  rowHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "900",
  },
  badge: {
    borderRadius: 999,
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: "900",
  },
  badgeWarn: {
    color: colors.amber,
    backgroundColor: colors.amberSoft,
  },
  badgeOk: {
    color: colors.sage,
    backgroundColor: colors.sageSoft,
  },
  listTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 10,
    marginBottom: 4,
  },
  warningText: {
    color: colors.amber,
    fontSize: 13,
    fontWeight: "800",
    lineHeight: 20,
  },
  mutedText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: "700",
  },
});


