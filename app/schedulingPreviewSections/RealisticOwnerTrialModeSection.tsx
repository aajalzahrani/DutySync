import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import {
  buildInitialRealisticOwnerTrialState,
  summarizeRealisticOwnerTrialMode,
  trialCreateVersion,
  trialLoadDraft,
  trialPrepareOwnerReview,
  trialSaveDraft,
  trialSimulatePublish,
  type RealisticOwnerTrialState,
} from "../schedulingEngine/realisticOwnerTrialMode";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

function TrialButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function RealisticOwnerTrialModeSection() {
  const summary = useMemo(() => summarizeRealisticOwnerTrialMode(), []);
  const [state, setState] = useState<RealisticOwnerTrialState>(() => buildInitialRealisticOwnerTrialState());

  const draft = state.loadedDraft ?? state.savedDraft;
  const simulation = state.publishSimulation;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Owner APK Trial</Text>
        <Text style={styles.title}>Realistic Owner Trial Mode</Text>
        <Text style={styles.subtitle}>
          Try the Scheduling Engine flow like a real owner session. The final publish step is simulation-only and cannot modify production.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Ready for APK trial" value={summary.readyForApkTrial ? "Yes" : "No"} />
        <Line label="Current step" value={state.step} />
        <Line label="Saved draft" value={state.savedDraft?.draftId ?? "-"} />
        <Line label="Loaded draft" value={state.loadedDraft?.draftId ?? "-"} />
        <Line label="Versions" value={state.versions.length} />
        <Line label="Production write" value="Disabled" />
        <Line label="Production read" value="Disabled" />
        <Line label="Real publish" value="Disabled" />
      </View>

      <View style={styles.buttonGrid}>
        <TrialButton label="Trial Save Draft" onPress={() => setState((current) => trialSaveDraft(current))} />
        <TrialButton label="Trial Load Draft" onPress={() => setState((current) => trialLoadDraft(current))} />
        <TrialButton label="Trial Create Version" onPress={() => setState((current) => trialCreateVersion(current))} />
        <TrialButton label="Trial Owner Review" onPress={() => setState((current) => trialPrepareOwnerReview(current))} />
        <TrialButton label="Trial Publish Simulation" onPress={() => setState((current) => trialSimulatePublish(current))} />
      </View>

      {draft ? (
        <View style={styles.card}>
          <Text style={styles.listTitle}>Trial Draft</Text>
          <Line label="Draft ID" value={draft.draftId} />
          <Line label="Placements" value={draft.placements.length} />
          <Line label="Conflicts" value={draft.validation.conflictCount} />
          <Line label="Warnings" value={draft.validation.warningCount} />
          {draft.validation.messages.map((line) => (
            <Text key={line} style={styles.mutedText}>- {line}</Text>
          ))}
        </View>
      ) : null}

      {state.ownerReview ? (
        <View style={styles.card}>
          <Text style={styles.listTitle}>Owner Review</Text>
          {state.ownerReview.summaryLines.map((line) => (
            <Text key={line} style={line.includes("disabled") ? styles.warningText : styles.mutedText}>- {line}</Text>
          ))}
        </View>
      ) : null}

      {simulation ? (
        <View style={styles.card}>
          <Text style={styles.listTitle}>Publish Simulation Result</Text>
          <Line label="Changed trial slots" value={simulation.changedSlotCount} />
          <Line label="Real publish" value={simulation.realPublish ? "Enabled" : "Disabled"} />
          <Line label="Current schedule mutation" value={simulation.currentScheduleMutation ? "Enabled" : "Disabled"} />
          {simulation.resultLines.map((line) => (
            <Text key={line} style={line.includes("No ") ? styles.warningText : styles.mutedText}>- {line}</Text>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.listTitle}>Action Log</Text>
        {state.actionLog.slice(0, 8).map((line, index) => (
          <Text key={`${line}-${index}`} style={line.includes("No production") || line.includes("disabled") ? styles.warningText : styles.mutedText}>- {line}</Text>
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
  buttonGrid: { gap: 10, marginTop: 12 },
  button: { borderRadius: 18, backgroundColor: colors.text, paddingVertical: 13, paddingHorizontal: 14, alignItems: "center" },
  buttonPressed: { opacity: 0.75 },
  buttonText: { color: "#fff", fontSize: 13, fontWeight: "900" },
  listTitle: { color: colors.text, fontSize: 14, fontWeight: "900", marginBottom: 6 },
  mutedText: { color: colors.mutedText, fontSize: 12, fontWeight: "700", lineHeight: 18 },
  warningText: { color: colors.amber, fontSize: 12, fontWeight: "800", lineHeight: 18 },
});

