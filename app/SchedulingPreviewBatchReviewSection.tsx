import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildSchedulingPreviewBatchReviewModel } from "./schedulingEngine/schedulingPreviewBatchReviewModel";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function SchedulingPreviewBatchReviewSection() {
  const model = useMemo(() => buildSchedulingPreviewBatchReviewModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Batch closeout</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.card}>
        <Line label="Sprint range" value={model.sprintRange} />
        <Line label="Local only" value="Yes" />
        <Line label="Ready for Codex review" value={model.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Review required now" value="Yes" />
        <Line label="Can proceed without review" value="No" />
        <Line label="Checklist items" value={model.totalChecklistItems} />
        <Line label="Passed items" value={model.passedChecklistItems} />
        <Line label="Failed items" value={model.failedChecklistItems} />
        <Line label="Preview panels" value={model.totalPreviewPanels} />
        <Line label="Local input panels" value={model.localInputPanels} />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Safety Lines</Text>
        {model.safetyLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Checklist</Text>
        {model.checklistLines.map((line) => (
          <Text key={line} style={line.startsWith("PASS") ? styles.passText : styles.warningText}>
            - {line}
          </Text>
        ))}

        <Text style={styles.listTitle}>Stop Rules</Text>
        {model.stopLines.map((line) => (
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
  passText: {
    color: colors.green,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 18,
  },
  warningText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 18,
  },
});
