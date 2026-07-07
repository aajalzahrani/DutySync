import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "../theme";
import { buildLocalDraftExportPreview, summarizeLocalDraftReviewPackage } from "../schedulingEngine/localDraftReviewPackage";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function LocalDraftReviewPackageSection() {
  const summary = useMemo(() => summarizeLocalDraftReviewPackage(), []);
  const exportPreview = useMemo(() => buildLocalDraftExportPreview(), []);
  const previewLines = exportPreview.jsonPreview.split("\n").slice(0, 10);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 181-204</Text>
        <Text style={styles.title}>Local Draft Review Package</Text>
        <Text style={styles.subtitle}>
          Builds a local review package and JSON export preview string. No file export, save, Firebase write, assignment, or publish.
        </Text>
      </View>

      <View style={styles.card}>
        <Line label="Local only" value="Yes" />
        <Line label="Dry-run only" value="Yes" />
        <Line label="Review only" value="Yes" />
        <Line label="Ready for local review" value={summary.readyForLocalReview ? "Yes" : "No"} />
        <Line label="Review sections" value={summary.sectionCount} />
        <Line label="Checklist" value={`${summary.checklistPassedCount}/${summary.checklistTotalCount}`} />
        <Line label="JSON preview length" value={summary.jsonPreviewLength} />
        <Line label="Real file export" value="Disabled" />
        <Line label="Real save" value="Disabled" />
        <Line label="Assignments" value="Disabled" />
        <Line label="Publish" value="Disabled" />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Summary</Text>
        {summary.summaryLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Checklist</Text>
        {summary.checklistLines.map((line) => (
          <Text key={line} style={line.startsWith("PASS") ? styles.mutedText : styles.warningText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>JSON Preview Sample</Text>
        {previewLines.map((line, index) => (
          <Text key={`${line}-${index}`} style={styles.codeText}>{line}</Text>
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
  codeText: { color: colors.text, fontSize: 11, fontWeight: "700", lineHeight: 15 },
});
