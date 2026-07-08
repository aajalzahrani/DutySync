import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { buildSchedulingRealDataBridgeSamplePreviewViewModel } from './schedulingEngine/schedulingRealDataBridge';
import type { SchedulingRunPreviewSeverity } from './schedulingEngine/schedulingRunPreviewViewModel';

function getToneLabel(severity: SchedulingRunPreviewSeverity): string {
  if (severity === 'blocking') return 'Blocking';
  if (severity === 'warning') return 'Warning';
  if (severity === 'success') return 'Ready';
  return 'Info';
}

export default function SchedulingRunPreviewScreen() {
  const viewModel = buildSchedulingRealDataBridgeSamplePreviewViewModel();

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.headerCard}>
        <Text style={styles.kicker}>Owner-only read-only preview</Text>
        <Text style={styles.title}>{viewModel.title}</Text>
        <Text style={styles.subtitle}>{viewModel.subtitle}</Text>
        <View style={styles.statusPill}>
          <Text style={styles.statusText}>
            {getToneLabel(viewModel.primarySeverity)} - {viewModel.primaryStatusLabel}
          </Text>
        </View>
      </View>

      <View style={styles.grid}>
        {viewModel.metrics.map((metric) => (
          <View key={metric.id} style={styles.metricCard}>
            <Text style={styles.metricLabel}>{metric.label}</Text>
            <Text style={styles.metricValue}>{metric.value}</Text>
            <Text style={styles.metricTone}>{getToneLabel(metric.severity)}</Text>
          </View>
        ))}
      </View>

      <View style={styles.lockCard}>
        <Text style={styles.sectionTitle}>Safety Locks</Text>
        <Text style={styles.lockText}>Read-only: {viewModel.isReadOnly ? 'Yes' : 'No'}</Text>
        <Text style={styles.lockText}>Save draft: {viewModel.canSaveDraft ? 'Enabled' : 'Locked'}</Text>
        <Text style={styles.lockText}>Publish: {viewModel.canPublish ? 'Enabled' : 'Locked'}</Text>
      </View>

      {viewModel.sections.map((section) => (
        <View key={section.id} style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionStatus}>
              {getToneLabel(section.severity)} - {section.statusLabel}
            </Text>
          </View>

          {section.items.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={styles.rowLeft}>
                <Text style={styles.rowLabel}>{item.label}</Text>
                <Text style={styles.rowTone}>{getToneLabel(item.severity)}</Text>
              </View>
              <Text style={styles.rowValue}>{item.value}</Text>
            </View>
          ))}
        </View>
      ))}

      {viewModel.safetyNotes.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Safety Notes</Text>
          {viewModel.safetyNotes.map((note) => (
            <Text key={note} style={styles.noteText}>- {note}</Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F7F8FA' },
  content: { padding: 16, gap: 12 },
  headerCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, gap: 8 },
  kicker: { fontSize: 12, fontWeight: '700', color: '#667085', textTransform: 'uppercase' },
  title: { fontSize: 24, fontWeight: '800', color: '#101828' },
  subtitle: { fontSize: 14, color: '#475467', lineHeight: 20 },
  statusPill: { alignSelf: 'flex-start', borderRadius: 999, backgroundColor: '#FFF7E6', paddingHorizontal: 12, paddingVertical: 6 },
  statusText: { color: '#B54708', fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: { flexGrow: 1, minWidth: 150, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14 },
  metricLabel: { color: '#667085', fontSize: 12, fontWeight: '700' },
  metricValue: { color: '#101828', fontSize: 20, fontWeight: '800', marginTop: 6 },
  metricTone: { color: '#667085', fontSize: 12, fontWeight: '700', marginTop: 4 },
  lockCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, gap: 6 },
  lockText: { color: '#344054', fontWeight: '700' },
  sectionCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 14, gap: 10 },
  sectionHeader: { gap: 4 },
  sectionTitle: { color: '#101828', fontSize: 16, fontWeight: '800' },
  sectionStatus: { color: '#667085', fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#EAECF0', paddingTop: 10 },
  rowLeft: { flex: 1, gap: 2 },
  rowLabel: { color: '#667085' },
  rowTone: { color: '#98A2B3', fontSize: 12, fontWeight: '700' },
  rowValue: { color: '#101828', fontWeight: '700', textAlign: 'right', flex: 1 },
  noteText: { color: '#475467', lineHeight: 20 },
});

