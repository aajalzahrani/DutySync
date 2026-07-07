import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { buildManualPlacementMergedBoard, createManualPlacementSandboxPreview, summarizeManualPlacementSandbox } from "../schedulingEngine/manualPlacementSandbox";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function ManualPlacementSandboxSection() {
  const sandbox = useMemo(() => createManualPlacementSandboxPreview(), []);
  const summary = useMemo(() => summarizeManualPlacementSandbox(), []);
  const merged = useMemo(() => buildManualPlacementMergedBoard(), []);
  const previewCells = merged.cells.filter((cell) => cell.previewPlacementCount > 0).slice(0, 5);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 97-108</Text>
        <Text style={styles.title}>Local Manual Placement Sandbox</Text>
        <Text style={styles.subtitle}>
          Shows preview-only local employee placements on the board. These are not assignments and cannot be saved or published.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Local only" value="Yes" />
        <Line label="Dry-run only" value="Yes" />
        <Line label="Placement preview only" value="Yes" />
        <Line label="Preview employees" value={summary.employeePreviewCount} />
        <Line label="Preview placements" value={summary.placementPreviewCount} />
        <Line label="Merged board cells" value={summary.mergedCellCount} />
        <Line label="Gap after preview placements" value={summary.totalGapAfterPreviewPlacements} />
        <Line label="Real employee selection path" value="Disabled" />
        <Line label="Assignment draft path" value="Disabled" />
        <Line label="Workspace mutation path" value="Disabled" />
        <Line label="Firebase write path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Preview Employees</Text>
        {sandbox.employees.map((employee) => (
          <Text key={employee.employeeId} style={styles.mutedText}>
            - {employee.employeeId}: {employee.displayName} / eligible {employee.eligibleShiftNames.join(", ")}
          </Text>
        ))}

        <Text style={styles.listTitle}>Preview Placement Cells</Text>
        {previewCells.map((cell) => (
          <Text key={cell.id} style={styles.mutedText}>
            - {cell.dateIso} / {cell.shiftName}: preview IDs {cell.previewPlacedEmployeeIds.join(", ")} / gap {cell.previewGapAfterPlacement}
          </Text>
        ))}

        <Text style={styles.listTitle}>Validation</Text>
        {summary.validationLines.map((line) => (
          <Text key={line} style={line.startsWith("INFO") ? styles.mutedText : styles.warningText}>- {line}</Text>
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
