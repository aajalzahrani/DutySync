import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { summarizeControlledPublishReadiness } from "../schedulingEngine/controlledPublishReadiness";
import { summarizePublishPreparation } from "../schedulingEngine/publishPreparationReadiness";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function PublishReadinessAndControlledExecutionSection() {
  const prep = useMemo(() => summarizePublishPreparation(), []);
  const controlled = useMemo(() => summarizeControlledPublishReadiness(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Goal 4 + Goal 5</Text>
        <Text style={styles.title}>Publish Readiness + Controlled Execution</Text>
        <Text style={styles.subtitle}>
          Prepares publish diff, validation, lock, confirmation, rollback, audit, and command boundaries. Real publish remains disabled.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Publish prep review ready" value={prep.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Controlled publish review ready" value={controlled.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Diff items" value={prep.diffItemCount} />
        <Line label="Real publish" value="Disabled" />
        <Line label="Workspace mutation" value="Disabled" />
        <Line label="Firebase write" value="Disabled" />
        <Line label="Assignments" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Publish Preparation</Text>
        {prep.summaryLines.slice(0, 12).map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Validation</Text>
        {prep.validationLines.map((line) => (
          <Text key={line} style={line.startsWith("BLOCKED") ? styles.warningText : styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Controlled Publish</Text>
        {controlled.summaryLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Blocked Paths</Text>
        {controlled.blockedLines.slice(0, 12).map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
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
