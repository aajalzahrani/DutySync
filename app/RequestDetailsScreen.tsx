import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, shadow } from './theme';
import { FieldRow, PremiumCard, StatusBadge, formatDateTime, formatHumanDate, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import { RequestTimelineEvent, buildRequestTimeline } from './requestTimeline';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';

export default function RequestDetailsScreen({ navigation, route }: any) {
  const request = route?.params?.request || {};
  const start = normalizeDate(request.startDate || request.from);
  const end = normalizeDate(request.endDate || request.to);
  const period = start ? getPeriodForDate(new Date(`${start}T00:00:00`)).label : 'Not available';
  const timeline = buildRequestTimeline(request);
  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={ui.scroll}>
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
          <View style={{ flex: 1 }}><Text style={s.title}>Request Details</Text><Text style={s.sub}>Complete request information</Text></View>
          <StatusBadge status={request.status || 'Pending'} />
        </View>
        <PremiumCard>
          <FieldRow label="Period" value={period} />
          <FieldRow label="Request Type" value={displayType(request.requestType || request.type)} />
          <FieldRow label="Employee ID" value={request.employeeId || 'Not available'} />
          <FieldRow label="Employee Name" value={request.employeeName || 'Not available'} />
          <FieldRow label="Submitted On" value={formatHumanDate(request.createdAt || request.submittedOn)} />
          <FieldRow label="Start Date" value={formatHumanDate(start)} />
          <FieldRow label="End Date" value={formatHumanDate(end)} />
          <FieldRow label="Total Days" value={request.totalDays || calculateDays(start, end)} />
          <FieldRow label="Status" value={request.status || 'Pending'} />
          <FieldRow label="Notes / Reason" value={request.notes || 'Not provided'} />
          <FieldRow label="Decision By" value={request.decisionBy || 'Not available'} />
          <FieldRow label="Decision Date" value={formatHumanDate(request.decisionDate)} />
          <FieldRow label="Rejection Reason" value={request.rejectionReason || 'Not available'} />
        </PremiumCard>

        <PremiumCard>
          <Text style={s.sectionTitle}>Approval Timeline</Text>
          {timeline.map((item, index) => (
            <TimelineRow
              key={`${item.step}_${index}`}
              item={item}
              last={index === timeline.length - 1}
              active={isTimelineActive(item, request.status)}
            />
          ))}
        </PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}
function TimelineRow({ item, last, active }: { item: RequestTimelineEvent; last: boolean; active: boolean }) {
  return (
    <View style={s.timelineRow}>
      <View style={s.timelineMarkWrap}>
        <View style={[s.timelineDot, active && s.timelineDotActive]} />
        {!last && <View style={s.timelineLine} />}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 14 }}>
        <Text style={s.timelineTitle}>{item.label}</Text>
        <Text style={s.timelineSub}>{formatTimelineMeta(item)}</Text>
        {!!item.note && <Text style={s.timelineNote}>{item.note}</Text>}
      </View>
    </View>
  );
}
function formatTimelineMeta(item: RequestTimelineEvent) {
  const parts = [
    item.at ? formatDateTime(item.at) : 'Pending',
    item.by ? `By ${item.by}` : '',
  ].filter(Boolean);
  return parts.join('  ');
}
function isTimelineActive(item: RequestTimelineEvent, status: any) {
  const lower = String(status || '').toLowerCase();
  if (item.step === 'submitted') return true;
  if (item.step === 'operation_review') return lower.includes('pending');
  if (item.step === 'approved') return lower.includes('approved');
  if (item.step === 'rejected') return lower.includes('rejected');
  return !!item.at;
}
function normalizeDate(value: any) { if (!value) return ''; if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value; if (value?.toDate) return value.toDate().toISOString().slice(0, 10); if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10); return ''; }
function displayType(type: any) { const value = String(type || '').toLowerCase(); if (value.includes('swap')) return 'Shift Swap Request'; if (value.includes('off')) return 'Days OFF Request'; return 'Vacation Request'; }
function calculateDays(from: string, to: string) { const a = new Date(`${from}T00:00:00`); const b = new Date(`${to}T00:00:00`); if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0; return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1); }
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 14 },
  timelineRow: { flexDirection: 'row', gap: 12 },
  timelineMarkWrap: { width: 18, alignItems: 'center' },
  timelineDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.lightBorder, borderWidth: 3, borderColor: '#fff' },
  timelineDotActive: { backgroundColor: colors.coral },
  timelineLine: { flex: 1, width: 2, backgroundColor: 'rgba(16,33,61,0.10)', marginTop: 2 },
  timelineTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  timelineSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  timelineNote: { color: colors.red, fontSize: 12, fontWeight: '800', marginTop: 5 },
});
