import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { createLocalScheduleBoardPreview, summarizeLocalScheduleBoard, buildLocalScheduleBoardReadiness } from "../schedulingEngine/localScheduleBoard";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function LocalScheduleBoardBuilderSection() {
  const board = useMemo(() => createLocalScheduleBoardPreview(), []);
  const summary = useMemo(() => summarizeLocalScheduleBoard(board), [board]);
  const readiness = useMemo(() => buildLocalScheduleBoardReadiness(), []);
  const sampleCells = board.cells.slice(0, 9);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 85-96</Text>
        <Text style={styles.title}>Local Schedule Board Builder</Text>
        <Text style={styles.subtitle}>
          Builds a local Date x Shift board with required coverage and gaps. No persistence, assignment, workspace mutation, or publish.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Local only" value="Yes" />
        <Line label="Dry-run only" value="Yes" />
        <Line label="Period" value={summary.periodLabel} />
        <Line label="Days" value={summary.dayCount} />
        <Line label="Board cells" value={summary.cellCount} />
        <Line label="Required staff total" value={summary.requiredStaffTotal} />
        <Line label="Preview placements" value={summary.previewPlacedTotal} />
        <Line label="Open gap total" value={summary.gapTotal} />
        <Line label="Firebase write path" value="Disabled" />
        <Line label="Assignment path" value="Disabled" />
        <Line label="Workspace mutation path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Sample Board Cells</Text>
        {sampleCells.map((cell) => (
          <Text key={cell.id} style={styles.mutedText}>
            - {cell.dateIso} / {cell.shiftName}: required {cell.requiredStaff}, gap {cell.gap}, status {cell.status}
          </Text>
        ))}

        <Text style={styles.listTitle}>Readiness</Text>
        {readiness.readinessLines.map((line) => (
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
