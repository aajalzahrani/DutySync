import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.supervisors);
  const styles = appearance.styles;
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
          <Ionicons name={isNight ? 'moon-outline' : 'sunny-outline'} size={20} color={appearance.color(colors.coral, 'accent')} />
        </View>
        <View style={styles.slotText}>
          <Text style={styles.slotTitle}>{isNight ? 'Night Shift' : 'Day Shift'}</Text>
          <Text style={styles.slotMeta}>{slot.dateLabel} · {isNight ? '19:00–07:00' : '07:00–19:00'}</Text>
        </View>
      </View>

      <View style={styles.groups}>
        {allowedArea !== 'gc' && (
          <SupervisorGroup
            title="CC"
            projection={supervisors.cc}
            namesLimited={slot.coverageDay.detailsScope === 'managed'}
            contacts={[SUPERVISOR_CONTACTS.adultCc, SUPERVISOR_CONTACTS.pediatricCc]}
          />
        )}
        {!allowedArea && <View style={styles.columnDivider} />}
        {allowedArea !== 'cc' && (
          <SupervisorGroup
            title="GC"
            projection={supervisors.gc}
            namesLimited={slot.coverageDay.detailsScope === 'managed'}
            contacts={[SUPERVISOR_CONTACTS.generalCare]}
          />
        )}
      </View>
    </PremiumCard>
  );
}

function SlotButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.supervisors);
  const styles = appearance.styles;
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
  namesLimited,
}: {
  title: string;
  projection: SupervisorGroupProjection;
  contacts: readonly SupervisorContact[];
  namesLimited?: boolean;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.supervisors);
  const styles = appearance.styles;
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.rows}>
        {projection.rows.map((row) => <SupervisorRows key={row.code} row={row} namesLimited={namesLimited} />)}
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
              <Ionicons name="call" size={16} color={appearance.color(colors.navy, 'text')} />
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

function SupervisorRows({ row, namesLimited }: { row: SupervisorCodeRow; namesLimited?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.supervisors);
  const styles = appearance.styles;
  const names = row.employees.length ? row.employees : [null];
  return (
    <>
      {names.map((employee, index) => (
        <View key={employee ? `${employee.employeeId || employee.employeeName}-${index}` : `${row.code}-missing`} style={styles.personRow}>
          <View style={styles.codeBadge}><Text style={styles.codeText}>{row.code}</Text></View>
          <Text style={[styles.personName, !employee && styles.missingName]}>
            {employee?.employeeName || (namesLimited ? 'Names unavailable' : 'Not assigned')}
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

const baseReviewedStyles = StyleSheet.create({
  card: {
    marginBottom: 14,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 0,
    padding: 14,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  segment: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 17, backgroundColor: colors.cream2 },
  segmentButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  segmentButtonSelected: { backgroundColor: colors.navy },
  segmentText: { color: '#5F6B7C', fontSize: 13.5, lineHeight: 18, fontWeight: '900' },
  segmentTextSelected: { color: '#FFFFFF' },
  slotHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 14, marginBottom: 13 },
  slotIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', borderWidth: 0 },
  slotText: { flex: 1, minWidth: 0 },
  slotTitle: { color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900' },
  slotMeta: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  groups: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  group: { flex: 1, minWidth: 0, gap: 8, borderRadius: 16, backgroundColor: '#FFF7EE', borderWidth: 0, padding: 9 },
  groupTitle: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  rows: { gap: 6 },
  personRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 7 },
  codeBadge: { width: 40, minHeight: 32, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  codeText: { color: '#FFFFFF', fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  personName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900' },
  missingName: { color: '#5F6B7C', fontWeight: '700' },
  actions: { gap: 7, marginTop: 'auto' },
  callButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 13, backgroundColor: '#FFF0EC', paddingHorizontal: 9, paddingVertical: 7 },
  callIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  callCopy: { flex: 1, minWidth: 0 },
  callText: { color: colors.navy, fontSize: 12, lineHeight: 16, fontWeight: '900' },
  callNumber: { color: colors.navy, fontSize: 12.5, lineHeight: 16, fontWeight: '800', marginTop: 2, opacity: 0.82 },
  columnDivider: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(16,33,61,0.07)' },
});
