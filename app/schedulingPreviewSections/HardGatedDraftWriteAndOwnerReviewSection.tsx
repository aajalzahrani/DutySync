import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { summarizeDraftOwnerReviewReadiness } from "../schedulingEngine/draftOwnerReviewReadiness";
import { summarizeHardGatedDraftWrite } from "../schedulingEngine/hardGatedDraftWrite";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function HardGatedDraftWriteAndOwnerReviewSection() {
  const write = useMemo(() => summarizeHardGatedDraftWrite(), []);
  const ownerReview = useMemo(() => summarizeDraftOwnerReviewReadiness(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Goal 2B + Goal 3</Text>
        <Text style={styles.title}>Hard-Gated Draft Write + Owner Review</Text>
        <Text style={styles.subtitle}>
          Adds isolated hard-gated write/read boundaries and owner review readiness. All real IO, approval, assignments, and publish remain disabled.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Write boundary review ready" value={write.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Owner review ready" value={ownerReview.readyForCodexReview ? "Yes" : "No"} />
        <Line label="Real Firebase write" value="Disabled" />
        <Line label="Real Firebase read/list" value="Disabled" />
        <Line label="Approval" value="Disabled" />
        <Line label="Assignments" value="Disabled" />
        <Line label="Publish" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Hard-Gated Draft Write</Text>
        {write.summaryLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Owner Review</Text>
        {ownerReview.summaryLines.map((line) => (
          <Text key={line} style={line.includes("enabled: false") ? styles.warningText : styles.mutedText}>
            - {line}
          </Text>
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
