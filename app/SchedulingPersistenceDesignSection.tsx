import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "./theme";
import { buildSchedulingPersistenceDesignReviewModel } from "./schedulingEngine/schedulingPersistenceDesignReviewModel";

function Line({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function SchedulingPersistenceDesignSection() {
  const model = useMemo(() => buildSchedulingPersistenceDesignReviewModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Phase Patch 30-32</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.card}>
        <Line label="Design only" value="Yes" />
        <Line label="Firebase imports allowed" value="No" />
        <Line label="Read path" value="Disabled" />
        <Line label="Write path" value="Disabled" />
        <Line label="Delete path" value="Disabled" />
        <Line label="Approval path" value="Disabled" />
        <Line label="Assignment path" value="Disabled" />
        <Line label="Publish path" value="Disabled" />
        <Line label="Planned collections" value={model.collectionCount} />
      </View>

      <View style={styles.card}>
        <Text style={styles.listTitle}>Disabled Adapter</Text>
        {model.disabledAdapterLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Schema Design</Text>
        {model.schemaLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Security Plan</Text>
        {model.securityLines.map((line) => (
          <Text key={line} style={styles.mutedText}>- {line}</Text>
        ))}

        <Text style={styles.listTitle}>Stop Rules</Text>
        {model.stopLines.map((line) => (
          <Text key={line} style={styles.warningText}>- {line}</Text>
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

