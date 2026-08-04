import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../theme';
import {
  DEFAULT_EVENT_FILTERS,
  EVENT_AREA_OPTIONS,
  EVENT_TYPE_OPTIONS,
  type EventFilters,
} from '../eventTypes';

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[styles.choice, active && styles.choiceActive]} onPress={onPress} activeOpacity={0.86}>
      <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function EventsFilterModal({
  visible,
  filters,
  onClose,
  onApply,
}: {
  visible: boolean;
  filters: EventFilters;
  onClose: () => void;
  onApply: (filters: EventFilters) => void;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<EventFilters>(filters);
  useEffect(() => {
    if (visible) setDraft(filters);
  }, [visible, filters]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: Math.max(18, insets.bottom + 12) }]}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Event filters</Text>
              <Text style={styles.subtitle}>Applied locally to loaded Events</Text>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close Event filters">
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            <Text style={styles.label}>Event type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
              <Choice label="All" active={draft.eventType === 'all'} onPress={() => setDraft((value) => ({ ...value, eventType: 'all' }))} />
              <Choice label="All Leave" active={draft.eventType === 'leave'} onPress={() => setDraft((value) => ({ ...value, eventType: 'leave' }))} />
              {EVENT_TYPE_OPTIONS.map((item) => (
                <Choice key={item.key} label={item.label} active={draft.eventType === item.key} onPress={() => setDraft((value) => ({ ...value, eventType: item.key }))} />
              ))}
            </ScrollView>

            <Text style={styles.label}>Presentation status</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
              {([
                ['all', 'All'],
                ['under_review', 'Under Review'],
                ['approved', 'Approved'],
                ['rejected', 'Rejected'],
                ['cancelled', 'Cancelled'],
                ['closed', 'Closed'],
              ] as const).map(([key, label]) => (
                <Choice key={key} label={label} active={draft.presentationStatus === key} onPress={() => setDraft((value) => ({ ...value, presentationStatus: key }))} />
              ))}
            </ScrollView>

            <Text style={styles.label}>Duration</Text>
            <View style={styles.wrap}>
              {([
                ['all', 'All'],
                ['1', '1 day'],
                ['2_3', '2-3 days'],
                ['4_7', '4-7 days'],
                ['8_plus', '8+ days'],
              ] as const).map(([key, label]) => (
                <Choice key={key} label={label} active={draft.duration === key} onPress={() => setDraft((value) => ({ ...value, duration: key }))} />
              ))}
            </View>

            <Text style={styles.label}>Employee ID</Text>
            <TextInput style={styles.input} value={draft.employeeId} onChangeText={(employeeId) => setDraft((value) => ({ ...value, employeeId }))} placeholder="Original or normalized ID" placeholderTextColor={colors.mutedText} />
            <Text style={styles.label}>Creator</Text>
            <TextInput style={styles.input} value={draft.creator} onChangeText={(creator) => setDraft((value) => ({ ...value, creator }))} placeholder="Name or Employee ID" placeholderTextColor={colors.mutedText} />

            <Text style={styles.label}>Shift</Text>
            <View style={styles.wrap}>
              {['all', 'day', 'night'].map((key) => <Choice key={key} label={key.charAt(0).toUpperCase() + key.slice(1)} active={draft.shift === key} onPress={() => setDraft((value) => ({ ...value, shift: key }))} />)}
            </View>
            <Text style={styles.label}>Area</Text>
            <View style={styles.wrap}>
              {EVENT_AREA_OPTIONS.map((item) => <Choice key={item.key} label={item.label} active={draft.area === item.key} onPress={() => setDraft((value) => ({ ...value, area: item.key }))} />)}
            </View>

            <TouchableOpacity style={styles.checkboxRow} onPress={() => setDraft((value) => ({ ...value, includeCancelled: !value.includeCancelled }))}>
              <Ionicons name={draft.includeCancelled ? 'checkbox' : 'square-outline'} size={24} color={draft.includeCancelled ? colors.coral : colors.mutedText} />
              <Text style={styles.checkboxText}>Include cancelled Events</Text>
            </TouchableOpacity>
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => setDraft({ ...DEFAULT_EVENT_FILTERS })}>
              <Text style={styles.secondaryText}>Clear All</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryButton} onPress={() => onApply(draft)}>
              <Text style={styles.primaryText}>Apply Filters</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  sheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: 12 },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  closeButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  label: { color: colors.mutedText, fontSize: 13, fontWeight: '900', marginBottom: 7, marginTop: 8 },
  row: { gap: 8, paddingVertical: 5, paddingRight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: { flexShrink: 0, minHeight: 46, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13 },
  choiceActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  choiceText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  choiceTextActive: { color: '#fff' },
  input: { minHeight: 52, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 14, color: colors.text, fontSize: 15, fontWeight: '800' },
  checkboxRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  checkboxText: { color: colors.text, fontSize: 14, fontWeight: '900' },
  actions: { flexShrink: 0, flexDirection: 'row', gap: 10, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 54, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '900' },
});
