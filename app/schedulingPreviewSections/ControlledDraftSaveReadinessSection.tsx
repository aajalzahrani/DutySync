import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { buildDraftSaveUiGateModel, buildGoalTwoControlledSaveReadiness, summarizeControlledDraftSaveReadiness } from "../schedulingEngine/controlledDraftSaveReadiness";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function ControlledDraftSaveReadinessSection() {
  const summary = useMemo(() => summarizeControlledDraftSaveReadiness(), []);
  const uiGate = useMemo(() => buildDraftSaveUiGateModel(), []);
  const goal = useMemo(() => buildGoalTwoControlledSaveReadiness(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 373-468</Text>
        <Text style={styles.title}>Controlled Draft Save Readiness</Text>
        <Text style={styles.subtitle}>
          Prepares the controlled draft save contract, emulator plan, hard gate, and non-executable adapter skeleton. No Firebase SDK import or write exists.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Ready for Codex review" value={summary.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Goal 2 review ready" value={goal.goalReadyForCodexReview ? "Yes" : "No"} />
        <Line label="Real Save button" value={uiGate.showRealSaveButton ? "Visible" : "Hidden"} />
        <Line label="Preview status only" value={uiGate.showPreviewStatusOnly ? "Yes" : "No"} />
        <Line label="Real save" value="Disabled" />
        <Line label="Firebase write" value="Disabled" />
        <Line label="Assignments" value="Disabled" />
        <Line label="Publish" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Readiness Summary</Text>
        {summary.summaryLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Checklist</Text>
        {summary.checklistLines.slice(0, 12).map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Goal 2</Text>
        {goal.goalLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 14, borderRadius: 28, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, padding: 14 },
  header: { borderRadius: 22, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.lightBorder, padding: 16 },
  kicker: { color: colors.coral, fontSize: 12, fontWeight: "900", letterSpacing: 0.7, textTransform: "uppercase" },
  title: { color: colors.text, fontSize: 22, fontWeight: "900", marginTop: 6 },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: "700", lineHeight: 19, marginTop: 4 },
  card: { borderRadius: 22, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginTop: 12 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 5 },
  lineLabel: { color: colors.mutedText, fontSize: 13, fontWeight: "800", flex: 1 },
  lineValue: { color: colors.text, fontSize: 13, fontWeight: "900", flex: 1, textAlign: "right" },
  listTitle: { color: colors.text, fontSize: 14, fontWeight: "900", marginTop: 10, marginBottom: 4 },
  mutedText: { color: colors.mutedText, fontSize: 12, fontWeight: "700", lineHeight: 18 },
  warningText: { color: colors.amber, fontSize: 12, fontWeight: "800", lineHeight: 18 },
});
