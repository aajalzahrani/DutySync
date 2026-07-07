import React, { useMemo, useReducer } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import {
  buildLocalBoardEditorMergedCells,
  createInitialLocalBoardEditorState,
  localBoardEditorReducer,
  summarizeLocalBoardEditorState,
  validateLocalBoardEditorState,
} from "../schedulingEngine/localBoardEditor";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function InteractiveLocalBoardEditorSection() {
  const [state, dispatch] = useReducer(
    localBoardEditorReducer,
    undefined,
    createInitialLocalBoardEditorState,
  );

  const summary = useMemo(() => summarizeLocalBoardEditorState(state), [state]);
  const validation = useMemo(() => validateLocalBoardEditorState(state), [state]);
  const mergedCells = useMemo(() => buildLocalBoardEditorMergedCells(state), [state]);
  const firstDate = mergedCells[0]?.dateIso ?? "2026-01-01";
  const previewPlacementRows = state.placements.slice(0, 6);
  const sampleCells = mergedCells.slice(0, 6);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 133-156</Text>
        <Text style={styles.title}>Interactive Local Board Editor</Text>
        <Text style={styles.subtitle}>
          Local-only editing sandbox. Buttons only change preview state in this component; they cannot save, assign, publish, or mutate workspace.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Local only" value="Yes" />
        <Line label="Dry-run only" value="Yes" />
        <Line label="Preview employees" value={summary.previewEmployeeCount} />
        <Line label="Preview placements" value={summary.previewPlacementCount} />
        <Line label="Board cells" value={summary.boardCellCount} />
        <Line label="Total preview gap" value={summary.totalPreviewGap} />
        <Line label="Covered preview cells" value={summary.coveredPreviewCells} />
        <Line label="Local changes" value={summary.changeCount} />
        <Line label="Assignment path" value="Disabled" />
        <Line label="Firebase write path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Local Preview Controls</Text>
        <Text style={styles.mutedText}>
          These controls are intentionally local-only. They do not create assignment drafts.
        </Text>

        <View style={styles.buttonRow}>
          <Pressable
            style={styles.button}
            onPress={() =>
              dispatch({
                type: "addPreviewPlacement",
                dateIso: firstDate,
                shiftName: "Day",
                employeeId: "000003",
              })
            }
          >
            <Text style={styles.buttonText}>Add preview placement</Text>
          </Pressable>

          <Pressable
            style={styles.button}
            onPress={() => {
              const lastPlacement = state.placements[state.placements.length - 1];

              if (lastPlacement) {
                dispatch({
                  type: "removePreviewPlacement",
                  placementId: lastPlacement.id,
                });
              }
            }}
          >
            <Text style={styles.buttonText}>Remove last preview</Text>
          </Pressable>

          <Pressable
            style={styles.button}
            onPress={() => dispatch({ type: "clearPreviewPlacements" })}
          >
            <Text style={styles.buttonText}>Clear previews</Text>
          </Pressable>
        </View>

        {state.lastBlockedReason ? (
          <Text style={styles.warningText}>Blocked: {state.lastBlockedReason}</Text>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Preview Placements</Text>
        {previewPlacementRows.length === 0 ? (
          <Text style={styles.mutedText}>- No local preview placements.</Text>
        ) : (
          previewPlacementRows.map((placement) => (
            <Text key={placement.id} style={styles.mutedText}>
              - {placement.dateIso} / {placement.shiftName} / {placement.employeeId}
            </Text>
          ))
        )}

        <Text style={styles.listTitle}>Merged Board Sample</Text>
        {sampleCells.map((cell) => (
          <Text key={cell.id} style={styles.mutedText}>
            - {cell.dateIso} / {cell.shiftName}: preview {cell.previewPlacedEmployeeIds.length}, gap {cell.previewGap}, status {cell.previewStatus}
          </Text>
        ))}

        <Text style={styles.listTitle}>Validation</Text>
        {validation.issues.map((issue) => (
          <Text key={issue.id} style={issue.severity === "info" ? styles.mutedText : styles.warningText}>
            - {issue.severity.toUpperCase()}: {issue.message}
          </Text>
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
  buttonRow: {
    gap: 8,
    marginTop: 10,
  },
  button: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  buttonText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "900",
    textAlign: "center",
  },
});
