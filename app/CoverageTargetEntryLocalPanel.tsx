import { TextInput } from './components/AppearanceTextInput';
﻿import React, { useMemo, useReducer } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { colors } from "./theme";
import {
  applyCoverageTargetEntrySessionAction,
  createCoverageTargetEntrySession,
  resetCoverageTargetEntrySession,
  summarizeCoverageTargetEntrySession,
  undoCoverageTargetEntrySession,
  type CoverageTargetEntrySession,
} from "./schedulingEngine/coverageTargetEntrySession";
import type { CoverageTargetDraftCell } from "./schedulingEngine/coverageTargetDraftModel";
import { buildCoverageTargetEntryUiSafetyReport } from "./schedulingEngine/coverageTargetEntryUiSafety";

type LocalCoverageAction =
  | {
      type: "set_required";
      dateIso: string;
      shiftName: CoverageTargetDraftCell["shiftName"];
      value: string;
    }
  | {
      type: "set_optional";
      dateIso: string;
      shiftName: CoverageTargetDraftCell["shiftName"];
      value: string;
    }
  | { type: "mark_review" }
  | { type: "undo" }
  | { type: "reset" };

function parseInputValue(value: string): number {
  const normalized = value.replace(/[^0-9]/g, "");
  if (!normalized) return 0;
  return Number.parseInt(normalized, 10);
}

function reducer(
  session: CoverageTargetEntrySession,
  action: LocalCoverageAction,
): CoverageTargetEntrySession {
  if (action.type === "set_required") {
    return applyCoverageTargetEntrySessionAction(session, {
      type: "set_required_staff",
      dateIso: action.dateIso,
      shiftName: action.shiftName,
      value: parseInputValue(action.value),
    });
  }

  if (action.type === "set_optional") {
    return applyCoverageTargetEntrySessionAction(session, {
      type: "set_optional_staff",
      dateIso: action.dateIso,
      shiftName: action.shiftName,
      value: parseInputValue(action.value),
    });
  }

  if (action.type === "mark_review") {
    return applyCoverageTargetEntrySessionAction(session, {
      type: "mark_all_needs_owner_review",
    });
  }

  if (action.type === "undo") {
    return undoCoverageTargetEntrySession(session);
  }

  if (action.type === "reset") {
    return resetCoverageTargetEntrySession();
  }

  return session;
}

function MiniButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.buttonDisabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function DraftCellRow({
  cell,
  onRequiredChange,
  onOptionalChange,
}: {
  cell: CoverageTargetDraftCell;
  onRequiredChange: (value: string) => void;
  onOptionalChange: (value: string) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowMeta}>
        <Text style={styles.rowDate}>{cell.dateIso}</Text>
        <Text style={styles.rowShift}>{cell.shiftName}</Text>
        <Text style={styles.rowStatus}>{cell.status}</Text>
      </View>

      <View style={styles.inputs}>
        <View style={styles.inputBox}>
          <Text style={styles.inputLabel}>Required</Text>
          <TextInput
            keyboardType="number-pad"
            value={String(cell.requiredStaffDraft)}
            onChangeText={onRequiredChange}
            style={styles.input}
            placeholder="0"
          />
        </View>

        <View style={styles.inputBox}>
          <Text style={styles.inputLabel}>Optional</Text>
          <TextInput
            keyboardType="number-pad"
            value={String(cell.optionalStaffDraft)}
            onChangeText={onOptionalChange}
            style={styles.input}
            placeholder="0"
          />
        </View>
      </View>
    </View>
  );
}

export default function CoverageTargetEntryLocalPanel() {
  const [session, dispatch] = useReducer(reducer, undefined, createCoverageTargetEntrySession);
  const summary = useMemo(() => summarizeCoverageTargetEntrySession(session), [session]);
  const safety = useMemo(() => buildCoverageTargetEntryUiSafetyReport(), []);
  const visibleCells = session.draft.cells.slice(0, 9);

  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>Local-only input shell</Text>
      <Text style={styles.title}>Coverage Target Entry</Text>
      <Text style={styles.subtitle}>
        Enter draft Day/Night/Admin targets locally. Nothing is saved, approved, assigned, or published.
      </Text>

      <View style={styles.summaryGrid}>
        <Text style={styles.summaryItem}>Cells: {summary.totalCells}</Text>
        <Text style={styles.summaryItem}>Required: {summary.requiredStaffTotal}</Text>
        <Text style={styles.summaryItem}>Optional: {summary.optionalStaffTotal}</Text>
        <Text style={styles.summaryItem}>Changes: {summary.changeCount}</Text>
      </View>

      <View style={styles.actions}>
        <MiniButton
          label="Mark local review needed"
          onPress={() => dispatch({ type: "mark_review" })}
        />
        <MiniButton
          label="Undo"
          disabled={!summary.canUndo}
          onPress={() => dispatch({ type: "undo" })}
        />
        <MiniButton
          label="Reset"
          onPress={() => dispatch({ type: "reset" })}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.table}>
          {visibleCells.map((cell) => (
            <DraftCellRow
              key={`${cell.dateIso}:${cell.shiftName}`}
              cell={cell}
              onRequiredChange={(value) =>
                dispatch({
                  type: "set_required",
                  dateIso: cell.dateIso,
                  shiftName: cell.shiftName,
                  value,
                })
              }
              onOptionalChange={(value) =>
                dispatch({
                  type: "set_optional",
                  dateIso: cell.dateIso,
                  shiftName: cell.shiftName,
                  value,
                })
              }
            />
          ))}
        </View>
      </ScrollView>

      <Text style={styles.safetyTitle}>Safety</Text>
      {safety.safetyLines.map((line) => (
        <Text key={line} style={styles.safetyLine}>- {line}</Text>
      ))}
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
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 12,
  },
  summaryItem: {
    color: colors.text,
    backgroundColor: colors.cream2,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    fontWeight: "900",
  },
  actions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    marginBottom: 8,
  },
  button: {
    borderRadius: 999,
    backgroundColor: colors.coral,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "900",
  },
  table: {
    gap: 8,
    minWidth: 520,
  },
  row: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream,
    padding: 10,
  },
  rowMeta: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 8,
  },
  rowDate: {
    color: colors.text,
    fontSize: 12,
    fontWeight: "900",
  },
  rowShift: {
    color: colors.coral,
    fontSize: 12,
    fontWeight: "900",
  },
  rowStatus: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: "800",
  },
  inputs: {
    flexDirection: "row",
    gap: 10,
  },
  inputBox: {
    flex: 1,
  },
  inputLabel: {
    color: colors.mutedText,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 4,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: "#fff",
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
  },
  safetyTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 14,
    marginBottom: 4,
  },
  safetyLine: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
});

