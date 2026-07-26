import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';

import { colors } from '../../theme';
import { EVENT_RANGE_PRESET_OPTIONS, type EventRangePreset } from '../eventTypes';

export function EventsPeriodSelector({
  selected,
  onSelect,
}: {
  selected: EventRangePreset;
  onSelect: (preset: EventRangePreset) => void;
}) {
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

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 5, paddingRight: 18 },
  chip: { flexShrink: 0, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  text: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  textActive: { color: '#fff' },
});
