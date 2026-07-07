import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildSchedulingSafePersistencePrepReviewModel } from "./schedulingEngine/schedulingSafePersistencePrepReviewModel";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function SchedulingSafePersistencePrepSection() {
  const model = useMemo(() => buildSchedulingSafePersistencePrepReviewModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 33-36</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.card}>
        <Line label="Dry-run only" value="Yes" />
        <Line label="Write path" value="Disabled" />
        <Line label="Read-back path" value="Disabled" />
        <Line label="Delete path" value="Disabled" />
        <Line label="Approval path" value="Disabled" />
        <Line label="Assignment path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
        <Line label="Payload cells" value={model.payloadCellCount} />
        <Line label="Target collection preview" value={model.targetCollectionName} />
        <Line label="Preview version" value={model.previewVersion} />
        <Line label="Disabled commands" value={model.commandCount} />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Safety</Text>
        {model.safetyLines.map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Payload Preview</Text>
        {model.payloadLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Save Simulation</Text>
        {model.simulationLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Disabled Commands</Text>
        {model.commandLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Versioning Readiness</Text>
        {model.versioningLines.map((line) => (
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
