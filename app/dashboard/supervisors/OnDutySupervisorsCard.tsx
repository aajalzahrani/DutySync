import React, { useMemo, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { PremiumCard } from '../../DutySyncUI';
import { colors } from '../../theme';
import { SUPERVISOR_CONTACTS, createSupervisorCallUrl, type SupervisorContact } from './supervisorContacts';
import { selectOnDutySupervisors } from './supervisorSelectors';
import type { SupervisorCodeRow, SupervisorCoverageSlot, SupervisorGroupProjection } from './supervisorTypes';

type SlotChoice = 'current' | 'next';

export default function OnDutySupervisorsCard({
  current,
  next,
}: {
  current: SupervisorCoverageSlot;
  next: SupervisorCoverageSlot;
}) {
  const [selectedSlot, setSelectedSlot] = useState<SlotChoice>('current');
  const slot = selectedSlot === 'current' ? current : next;
  const supervisors = useMemo(
    () => selectOnDutySupervisors({ coverageDay: slot.coverageDay, shift: slot.shift }),
    [slot.coverageDay, slot.shift],
  );
  const isNight = supervisors.shift === 'NIGHT';

  return (
    <PremiumCard style={styles.card}>
      <View style={styles.segment} accessibilityRole="tablist">
        <SlotButton label="Current" selected={selectedSlot === 'current'} onPress={() => setSelectedSlot('current')} />
        <SlotButton label="Next" selected={selectedSlot === 'next'} onPress={() => setSelectedSlot('next')} />
      </View>

      <View style={styles.slotHeader}>
        <View style={styles.slotIcon}>
          <Ionicons name={isNight ? 'moon-outline' : 'sunny-outline'} size={20} color={colors.coral} />
        </View>
        <View style={styles.slotText}>
          <Text style={styles.slotTitle}>{isNight ? 'Night Shift' : 'Day Shift'}</Text>
          <Text style={styles.slotMeta}>{slot.dateLabel} | {isNight ? '19:00 - 07:00' : '07:00 - 19:00'}</Text>
        </View>
      </View>

      <SupervisorGroup
        title="CC"
        projection={supervisors.cc}
        contacts={[SUPERVISOR_CONTACTS.adultCc, SUPERVISOR_CONTACTS.pediatricCc]}
      />
      <View style={styles.divider} />
      <SupervisorGroup
        title="GC"
        projection={supervisors.gc}
        contacts={[SUPERVISOR_CONTACTS.generalCare]}
      />
    </PremiumCard>
  );
}

function SlotButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.segmentButton, selected && styles.segmentButtonSelected]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={`${label} supervisor shift`}
      activeOpacity={0.85}
    >
      <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
}

function SupervisorGroup({
  title,
  projection,
  contacts,
}: {
  title: string;
  projection: SupervisorGroupProjection;
  contacts: readonly SupervisorContact[];
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.rows}>
        {projection.rows.map((row) => <SupervisorRows key={row.code} row={row} />)}
      </View>
      <View style={styles.actions}>
        {contacts.map((contact) => (
          <TouchableOpacity
            key={contact.phoneNumber}
            style={styles.callButton}
            onPress={() => confirmCall(contact)}
            accessibilityRole="button"
            accessibilityLabel={contact.accessibilityLabel}
            activeOpacity={0.85}
          >
            <Ionicons name="call-outline" size={17} color={colors.navy} />
            <Text style={styles.callText}>{contact.actionLabel}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function SupervisorRows({ row }: { row: SupervisorCodeRow }) {
  const names = row.employees.length ? row.employees : [null];
  return (
    <>
      {names.map((employee, index) => (
        <View key={employee ? `${employee.employeeId || employee.employeeName}-${index}` : `${row.code}-missing`} style={styles.personRow}>
          <View style={styles.codeBadge}><Text style={styles.codeText}>{row.code}</Text></View>
          <Text style={[styles.personName, !employee && styles.missingName]}>
            {employee?.employeeName || 'Not assigned'}
          </Text>
        </View>
      ))}
    </>
  );
}

function confirmCall(contact: SupervisorContact) {
  Alert.alert(contact.confirmationTitle, contact.phoneNumber, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Call', onPress: () => { void openDialer(contact.phoneNumber); } },
  ]);
}

async function openDialer(phoneNumber: string) {
  const url = createSupervisorCallUrl(phoneNumber);
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      Alert.alert('Call unavailable', 'The phone dialer is not available on this device.');
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Call unavailable', 'The phone dialer could not be opened.');
  }
}

const styles = StyleSheet.create({
  card: { marginBottom: 16 },
  segment: { flexDirection: 'row', gap: 8, padding: 4, borderRadius: 16, backgroundColor: colors.cream2 },
  segmentButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  segmentButtonSelected: { backgroundColor: colors.navy },
  segmentText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  segmentTextSelected: { color: '#FFFFFF' },
  slotHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 16 },
  slotIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  slotText: { flex: 1, minWidth: 0 },
  slotTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  slotMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  group: { gap: 10 },
  groupTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rows: { gap: 8 },
  personRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10 },
  codeBadge: { width: 46, minHeight: 34, borderRadius: 11, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  codeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  personName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13, fontWeight: '900' },
  missingName: { color: colors.mutedText, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  callButton: { minHeight: 46, flexGrow: 1, flexBasis: 150, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 12, backgroundColor: '#FFFFFF', paddingHorizontal: 12 },
  callText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  divider: { height: 1, backgroundColor: colors.lightBorder, marginVertical: 16 },
});
