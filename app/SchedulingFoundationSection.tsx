import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildSchedulingFoundationSectionModel } from "./schedulingEngine/schedulingFoundationSectionModel";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function SchedulingFoundationSection() {
  const model = useMemo(() => buildSchedulingFoundationSectionModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Read-only foundation</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.card}>
        <Line label="Feature enabled" value={model.featureEnabled ? "Yes" : "No"} />
        <Line label="Local only" value="Yes" />
        <Line label="Release blocked" value="Yes" />
        <Line label="Firebase blocked" value="Yes" />
        <Line label="Assignments blocked" value="Yes" />
        <Line label="Publish blocked" value="Yes" />
        <Line label="Auto scheduling blocked" value="Yes" />
        <Line label="Preview panels" value={model.totalPreviewPanels} />
        <Line label="Local input panels" value={model.localInputPanels} />
        <Line label="Closeout status" value={model.closeoutStatus} />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Safety Summary</Text>
        {model.safetyLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Blockers</Text>
        {model.blockerLines.map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Roadmap Guardrails</Text>
        {model.roadmapLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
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
