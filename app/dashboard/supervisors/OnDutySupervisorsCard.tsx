import React, { useMemo, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';

import { PremiumCard } from '../../DutySyncUI';
import { colors } from '../../theme';
import { SUPERVISOR_CONTACTS, createSupervisorCallUrl, type SupervisorContact } from './supervisorContacts';
import { selectOnDutySupervisors } from './supervisorSelectors';
import type { SupervisorCodeRow, SupervisorCoverageSlot, SupervisorGroupProjection } from './supervisorTypes';

type SlotChoice = 'current' | 'next';

export default function OnDutySupervisorsCard({
  current,
  next,
  allowedArea,
}: {
  current: SupervisorCoverageSlot;
  next: SupervisorCoverageSlot;
  allowedArea?: 'cc' | 'gc';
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

      <View style={styles.groups}>
        {allowedArea !== 'gc' && (
          <SupervisorGroup
            title="CC"
            projection={supervisors.cc}
            contacts={[SUPERVISOR_CONTACTS.adultCc, SUPERVISOR_CONTACTS.pediatricCc]}
          />
        )}
        {!allowedArea && <View style={styles.columnDivider} />}
        {allowedArea !== 'cc' && (
          <SupervisorGroup
            title="GC"
            projection={supervisors.gc}
            contacts={[SUPERVISOR_CONTACTS.generalCare]}
          />
        )}
      </View>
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
            <View style={styles.callIcon}>
              <Ionicons name="call" size={16} color={colors.navy} />
            </View>
            <View style={styles.callCopy}>
              <Text style={styles.callText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                {contact.actionLabel}
              </Text>
              <Text style={styles.callNumber} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
                {contact.phoneNumber}
              </Text>
            </View>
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
  groups: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  group: { flex: 1, minWidth: 0, gap: 10 },
  groupTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  rows: { gap: 7 },
  personRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 },
  codeBadge: { width: 40, minHeight: 32, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  codeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  personName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 12, fontWeight: '900' },
  missingName: { color: colors.mutedText, fontWeight: '800' },
  actions: { gap: 8, marginTop: 'auto' },
  callButton: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, backgroundColor: colors.coral, paddingHorizontal: 10, paddingVertical: 9 },
  callIcon: { width: 28, height: 28, borderRadius: 9, backgroundColor: 'rgba(6,27,53,0.1)', alignItems: 'center', justifyContent: 'center' },
  callCopy: { flex: 1, minWidth: 0 },
  callText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  callNumber: { color: colors.navy, fontSize: 10, fontWeight: '800', marginTop: 3, opacity: 0.82 },
  columnDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.lightBorder },
});
