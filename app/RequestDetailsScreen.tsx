import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadow } from './theme';
import { FieldRow, PremiumCard, StatusBadge, formatHumanDate, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';

export default function RequestDetailsScreen({ navigation, route }: any) {
  const request = route?.params?.request || {};
  const start = normalizeDate(request.startDate || request.from);
  const end = normalizeDate(request.endDate || request.to);
  const period = start ? getPeriodForDate(new Date(`${start}T00:00:00`)).label : 'Not available';
  return (
    <SafeAreaView style={ui.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={ui.scroll}>
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}><Ionicons name="arrow-back" size={22} color={colors.text} /></TouchableOpacity>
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
      </ScrollView>
    </SafeAreaView>
  );
}
function normalizeDate(value: any) { if (!value) return ''; if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value; if (value?.toDate) return value.toDate().toISOString().slice(0, 10); if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10); return ''; }
function displayType(type: any) { const value = String(type || '').toLowerCase(); if (value.includes('swap')) return 'Shift Swap Request'; if (value.includes('off')) return 'Days OFF Request'; return 'Vacation Request'; }
function calculateDays(from: string, to: string) { const a = new Date(`${from}T00:00:00`); const b = new Date(`${to}T00:00:00`); if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0; return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1); }
const s = StyleSheet.create({ header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 }, backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, title: { color: colors.text, fontSize: 26, fontWeight: '900' }, sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 } });
