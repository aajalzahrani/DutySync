import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildCoverageTargetEntryPanelModel } from "./schedulingEngine/coverageTargetEntryPanelModel";

function Line({ label, value }: { label: string; value: string | number | boolean }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{String(value)}</Text>
    </View>
  );
}

export default function CoverageTargetEntryReviewPanel() {
  const model = useMemo(() => buildCoverageTargetEntryPanelModel(), []);

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Local-only review</Text>
      <Text style={styles.title}>{model.title}</Text>
      <Text style={styles.subtitle}>{model.subtitle}</Text>

      <View style={styles.body}>
        <Line label="Local only" value="Yes" />
        <Line label="Status" value={model.status} />
        <Line label="Ready for local editing" value={model.readyForLocalEditing ? "Yes" : "No"} />
        <Line label="Ready for owner approval" value="No" />
        <Line label="Ready for manual planning" value="No" />
        <Line label="Ready for Firebase write" value="No" />
        <Line label="Ready for assignments" value="No" />
        <Line label="Total cells" value={model.totalCells} />
        <Line label="Edited cells" value={model.editedCells} />
        <Line label="Required staff total" value={model.requiredStaffTotal} />
        <Line label="Optional staff total" value={model.optionalStaffTotal} />
        <Line label="Contract safe" value={model.contractSafe ? "Yes" : "No"} />

        <Text style={styles.listTitle}>Review Lines</Text>
        {model.reviewLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Warnings</Text>
        {model.warningLines.length ? (
          model.warningLines.map((line) => (
            <Text key={line} style={styles.warningText}>- {line}</Text>
          ))
        ) : (
          <Text style={styles.mutedText}>No warnings.</Text>
        )}

        <Text style={styles.listTitle}>Blockers</Text>
        {model.blockerLines.map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Local-only Contract</Text>
        {model.contractLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    padding: 16,
    marginTop: 14,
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
  body: {
    marginTop: 12,
  },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 6,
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
    marginTop: 12,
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
