import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { TextInput } from '../../components/AppearanceTextInput';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../../icons/DutySyncIonicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../theme';
import {
  DEFAULT_EVENT_FILTERS,
  EVENT_FILTER_AREA_OPTIONS,
  EVENT_TYPE_OPTIONS,
  type EventFilters,
} from '../eventTypes';
import { eventExperienceColors, eventShiftIdentityColors } from '../eventExperienceTokens';

function Choice({
  label,
  active,
  onPress,
  icon,
  tone,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: any;
  tone?: 'day' | 'night';
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventFilters);
  const styles = appearance.styles;
  const day = tone === 'day';
  const night = tone === 'night';
  const iconColor = night ? eventShiftIdentityColors.night.icon : day ? eventShiftIdentityColors.day.icon : active ? appearance.color(colors.white, 'selectedText') : appearance.color(colors.text, 'text');
  return (
    <TouchableOpacity
      style={[
        styles.choice,
        day && styles.choiceDay,
        night && styles.choiceNight,
        active && styles.choiceActive,
        active && day && styles.choiceDayActive,
        active && night && styles.choiceNightActive,
      ]}
      onPress={onPress}
      activeOpacity={0.86}
    >
      {!!icon && <Ionicons name={icon} size={15} color={iconColor} />}
      <Text style={[
        styles.choiceText,
        day && styles.choiceTextDay,
        night && styles.choiceTextNight,
        active && styles.choiceTextActive,
        active && day && styles.choiceTextDayActive,
        active && night && styles.choiceTextNightActive,
      ]}>{label}</Text>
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventFilters);
  const styles = appearance.styles;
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
              <Ionicons name="close" size={24} color={appearance.color(colors.text, 'text')} />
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
            <TextInput style={styles.input} value={draft.employeeId} onChangeText={(employeeId) => setDraft((value) => ({ ...value, employeeId }))} placeholder="Original or normalized ID" placeholderTextColor={appearance.color(eventExperienceColors.mutedText, 'placeholder')} keyboardAppearance={appearance.resolved === 'dark' ? 'dark' : undefined} selectionColor={appearance.resolved === 'dark' ? appearance.palette.focus : undefined} />
            <Text style={styles.label}>Creator</Text>
            <TextInput style={styles.input} value={draft.creator} onChangeText={(creator) => setDraft((value) => ({ ...value, creator }))} placeholder="Name or Employee ID" placeholderTextColor={appearance.color(eventExperienceColors.mutedText, 'placeholder')} keyboardAppearance={appearance.resolved === 'dark' ? 'dark' : undefined} selectionColor={appearance.resolved === 'dark' ? appearance.palette.focus : undefined} />

            <Text style={styles.label}>Shift</Text>
            <View style={styles.wrap}>
              <Choice label="All" active={draft.shift === 'all'} onPress={() => setDraft((value) => ({ ...value, shift: 'all' }))} />
              <Choice label="Day" icon="sunny-outline" tone="day" active={draft.shift === 'day'} onPress={() => setDraft((value) => ({ ...value, shift: 'day' }))} />
              <Choice label="Night" icon="moon-outline" tone="night" active={draft.shift === 'night'} onPress={() => setDraft((value) => ({ ...value, shift: 'night' }))} />
            </View>
            <Text style={styles.label}>Area</Text>
            <View style={styles.wrap}>
              {EVENT_FILTER_AREA_OPTIONS.map((item) => <Choice key={item.key} label={item.label} active={draft.area === item.key} onPress={() => setDraft((value) => ({ ...value, area: item.key }))} />)}
            </View>

            <TouchableOpacity style={styles.checkboxRow} onPress={() => setDraft((value) => ({ ...value, includeCancelled: !value.includeCancelled }))}>
              <Ionicons name={draft.includeCancelled ? 'checkbox' : 'square-outline'} size={24} color={draft.includeCancelled ? appearance.color(colors.coral, 'accent') : appearance.color(eventExperienceColors.mutedText, 'secondary')} />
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

const baseReviewedStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(7,20,38,0.42)', justifyContent: 'flex-end' },
  sheet: { height: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, borderWidth: 1, borderColor: colors.lightBorder },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { paddingBottom: 12 },
  title: { color: colors.text, fontSize: 27, lineHeight: 31, fontWeight: '900', letterSpacing: -0.55 },
  subtitle: { color: eventExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 3 },
  closeButton: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  label: { color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.45, textTransform: 'uppercase', marginBottom: 7, marginTop: 10 },
  row: { gap: 8, paddingVertical: 5, paddingRight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: { flexShrink: 0, minHeight: 40, borderRadius: 999, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13, paddingVertical: 8 },
  choiceDay: { backgroundColor: eventShiftIdentityColors.day.background, borderColor: eventShiftIdentityColors.day.border },
  choiceNight: { backgroundColor: eventShiftIdentityColors.night.background, borderColor: eventShiftIdentityColors.night.border },
  choiceActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  choiceDayActive: { backgroundColor: eventShiftIdentityColors.day.activeBackground, borderColor: eventShiftIdentityColors.day.activeBorder },
  choiceNightActive: { backgroundColor: eventShiftIdentityColors.night.activeBackground, borderColor: eventShiftIdentityColors.night.activeBorder },
  choiceText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  choiceTextDay: { color: eventShiftIdentityColors.day.text },
  choiceTextNight: { color: eventShiftIdentityColors.night.text },
  choiceTextActive: { color: '#fff' },
  choiceTextDayActive: { color: eventShiftIdentityColors.day.activeText },
  choiceTextNightActive: { color: eventShiftIdentityColors.night.activeText },
  input: { minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 12, color: colors.text, fontSize: 14, fontWeight: '800' },
  checkboxRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  checkboxText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  actions: { flexShrink: 0, flexDirection: 'row', gap: 8, paddingTop: 12 },
  primaryButton: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  secondaryButton: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
});
