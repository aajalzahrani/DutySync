import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';

import { colors } from '../../theme';
import { EVENT_RANGE_PRESET_OPTIONS, type EventRangePreset } from '../eventTypes';
import { eventExperienceColors } from '../eventExperienceTokens';

export function EventsPeriodSelector({
  selected,
  onSelect,
}: {
  selected: EventRangePreset;
  onSelect: (preset: EventRangePreset) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventPeriod);
  const styles = appearance.styles;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {EVENT_RANGE_PRESET_OPTIONS.map((item) => {
        const active = selected === item.key;
        return (
          <TouchableOpacity
            key={item.key}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onSelect(item.key)}
            activeOpacity={0.86}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.text, active && styles.textActive]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  row: { gap: 7, paddingVertical: 4, paddingRight: 14 },
  chip: { flexShrink: 0, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  text: { color: eventExperienceColors.mutedText, fontSize: 12.5, fontWeight: '900' },
  textActive: { color: '#fff' },
});
