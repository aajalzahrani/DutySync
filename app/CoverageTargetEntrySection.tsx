import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";

import CoverageTargetEntryLocalPanel from "./CoverageTargetEntryLocalPanel";
import CoverageTargetEntryReviewPanel from "./CoverageTargetEntryReviewPanel";
import { colors } from "./theme";
import { buildCoverageTargetEntrySectionModel } from "./schedulingEngine/coverageTargetEntrySectionModel";

function SectionLine({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

export default function CoverageTargetEntrySection() {
  const model = useMemo(() => buildCoverageTargetEntrySectionModel(), []);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Local-only section</Text>
        <Text style={styles.title}>{model.title}</Text>
        <Text style={styles.subtitle}>{model.subtitle}</Text>
      </View>

      <View style={styles.summary}>
        <SectionLine label="Local only" value="Yes" />
        <SectionLine label="Has local inputs" value="Yes" />
        <SectionLine label="Can save" value="No" />
        <SectionLine label="Can approve" value="No" />
        <SectionLine label="Can assign" value="No" />
        <SectionLine label="Can publish" value="No" />
        <SectionLine label="Can write Firebase" value="No" />
        <SectionLine label="Safe for local preview" value={model.safeForLocalPreview ? "Yes" : "No"} />
        <SectionLine label="Preview panels" value={model.panelCount} />
        <SectionLine label="Local input panels" value={model.localInputPanels} />
      </View>

      <View style={styles.noticeBox}>
        <Text style={styles.noticeTitle}>Status</Text>
        {model.statusLines.map((line) => (
          <Text key={line} style={styles.noticeText}>- {line}</Text>
        ))}

        <Text style={styles.noticeTitle}>Safety</Text>
        {model.safetyLines.map((line) => (
          <Text key={line} style={styles.noticeText}>- {line}</Text>
        ))}
      </View>

      <CoverageTargetEntryLocalPanel />
      <CoverageTargetEntryReviewPanel />

      <View style={styles.noticeBox}>
        <Text style={styles.noticeTitle}>Next Safe Steps</Text>
        {model.nextStepLines.map((line) => (
          <Text key={line} style={styles.noticeText}>- {line}</Text>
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
  summary: {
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
  noticeBox: {
    borderRadius: 22,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 14,
    marginTop: 12,
  },
  noticeTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 8,
    marginBottom: 4,
  },
  noticeText: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
});
