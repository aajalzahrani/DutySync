import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import AutoSchedulerDryRunReadinessSection from "./AutoSchedulerDryRunReadinessSection";
import PublishSafetyDryRunSection from "./PublishSafetyDryRunSection";
import SchedulingPhaseGovernanceCloseoutSection from "./SchedulingPhaseGovernanceCloseoutSection";
import { summarizeSchedulingPreviewSectionRegistry } from "./schedulingPreviewSectionRegistry";

export default function LatePhaseSchedulingPreviewSections() {
  const summary = useMemo(() => summarizeSchedulingPreviewSectionRegistry(), []);

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Grouped preview sections</Text>
        <Text style={styles.title}>Late Phase Safety Sections</Text>
        <Text style={styles.subtitle}>
          Publish safety, auto-scheduler dry-run, and governance closeout are grouped here for screen maintainability.
        </Text>
        <Text style={styles.meta}>
          Sections: {summary.total} / Cleanup only: Yes / All safe: {summary.allSectionsSafe ? "Yes" : "No"}
        </Text>
      </View>

      <PublishSafetyDryRunSection />
      <AutoSchedulerDryRunReadinessSection />
      <SchedulingPhaseGovernanceCloseoutSection />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 14,
  },
  header: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: "#fff",
    padding: 16,
  },
  kicker: {
    color: colors.coral,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 6,
  },
  subtitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 19,
    marginTop: 4,
  },
  meta: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: "900",
    marginTop: 8,
  },
});
