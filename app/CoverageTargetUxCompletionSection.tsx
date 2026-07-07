import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildCoverageTargetLocalReadinessDashboard } from "./schedulingEngine/coverageTargetLocalReadinessDashboard";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function CoverageTargetUxCompletionSection() {
  const model = useMemo(() => buildCoverageTargetLocalReadinessDashboard(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 26-29</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.card}>
        <Line label="Local only" value="Yes" />
        <Line label="Preset count" value={model.presetCount} />
        <Line label="Sample preset" value={model.samplePresetApplied} />
        <Line label="Required total" value={model.requiredStaffTotal} />
        <Line label="Optional total" value={model.optionalStaffTotal} />
        <Line label="Validation tone" value={model.validationTone} />
        <Line label="Workflow stage" value={model.workflowStage} />
        <Line label="Save path" value="Disabled" />
        <Line label="Approval path" value="Disabled" />
        <Line label="Assignment path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
        <Line label="Firebase write path" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Preset Options</Text>
        {model.presetLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Validation UX</Text>
        {model.validationLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Local Review Workflow</Text>
        {model.workflowLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Safety</Text>
        {model.safetyLines.map((line) => (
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

