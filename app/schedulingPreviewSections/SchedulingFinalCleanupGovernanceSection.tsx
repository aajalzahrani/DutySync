import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { buildSchedulingNextWorkDecisionModel } from "../schedulingEngine/governance/schedulingNextWorkDecision";
import { buildSchedulingNoGoMatrix } from "../schedulingEngine/governance/schedulingNoGoMatrix";
import { buildSchedulingPhaseCompletionManifest } from "../schedulingEngine/governance/schedulingPhaseCompletionManifest";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function SchedulingFinalCleanupGovernanceSection() {
  const manifest = useMemo(() => buildSchedulingPhaseCompletionManifest(), []);
  const noGo = useMemo(() => buildSchedulingNoGoMatrix(), []);
  const decision = useMemo(() => buildSchedulingNextWorkDecisionModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 73-84</Text>
        <Text style={styles.title}>Final Cleanup Governance</Text>
        <Text style={styles.subtitle}>
          Domain barrels, completion manifest, no-go matrix, and next-work decision. Cleanup only.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Cleanup only" value="Yes" />
        <Line label="Behavior work" value="Blocked" />
        <Line label="Firebase writes" value="Blocked" />
        <Line label="Assignments" value="Blocked" />
        <Line label="Publish execution" value="Blocked" />
        <Line label="Scheduler execution" value="Blocked" />
        <Line label="Manifest items" value={manifest.items.length} />
        <Line label="No-go items" value={noGo.items.length} />
        <Line label="Next decision" value={decision.decision} />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Completion Manifest</Text>
        {manifest.items.map((item) => (
          <Text key={item.phaseRange} style={styles.mutedText}>
            - {item.phaseRange}: {item.title} / {item.status}
          </Text>
        ))}

        <Text style={styles.listTitle}>No-go Matrix</Text>
        {noGo.items.map((item) => (
          <Text key={item.id} style={styles.warningText}>
            - {item.label}: blocked
          </Text>
        ))}

        <Text style={styles.listTitle}>Recommended Next Work</Text>
        {decision.recommendedNextLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Blocked Work</Text>
        {decision.blockedLines.map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: 14,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream,
    padding: 14,
  },
  header: {
    borderRadius: 22,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: colors.lightBorder,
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
    fontSize: 22,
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
  card: {
    borderRadius: 22,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 14,
    marginTop: 12,
  },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 5,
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
  listTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 10,
    marginBottom: 4,
  },
  mutedText: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
  warningText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 18,
  },
});
