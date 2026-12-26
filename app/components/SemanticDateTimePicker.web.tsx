import React, { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';
import { premiumWebPickerColors, premiumWebPickerOverrides } from '../appearance/premiumCalendarAppearance';

type PickerMode = 'date' | 'time' | 'datetime';

type Props = {
  value: Date;
  mode?: PickerMode;
  minimumDate?: Date;
  maximumDate?: Date;
  minuteInterval?: number;
  disabled?: boolean;
  style?: any;
  accessibilityLabel?: string;
  testID?: string;
  onChange?: (event: any, date?: Date) => void;
  [key: string]: any;
};

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function formatLocal(value: Date, mode: PickerMode) {
  const date = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  if (mode === 'date') return date;
  const time = `${pad(value.getHours())}:${pad(value.getMinutes())}`;
  if (mode === 'time') return time;
  return `${date}T${time}`;
}

function parseLocal(raw: string, mode: PickerMode, basis: Date) {
  if (!raw) return undefined;
  if (mode === 'date') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!match) return undefined;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), basis.getHours(), basis.getMinutes(), 0, 0);
  }
  if (mode === 'time') {
    const match = /^(\d{2}):(\d{2})$/.exec(raw);
    if (!match) return undefined;
    return new Date(basis.getFullYear(), basis.getMonth(), basis.getDate(), Number(match[1]), Number(match[2]), 0, 0);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), 0, 0);
}

export default function SemanticDateTimePicker({
  value,
  mode = 'date',
  minimumDate,
  maximumDate,
  minuteInterval,
  disabled,
  style,
  accessibilityLabel,
  testID,
  onChange,
}: Props) {
  const { palette, resolved } = usePremiumAppearance();
  const pickerColors = premiumWebPickerColors(palette, resolved);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const normalizedMode: PickerMode = mode === 'datetime' ? 'datetime' : mode === 'time' ? 'time' : 'date';
  const inputType = normalizedMode === 'datetime' ? 'datetime-local' : normalizedMode;
  const inputValue = useMemo(() => formatLocal(value instanceof Date && !Number.isNaN(value.getTime()) ? value : new Date(), normalizedMode), [normalizedMode, value]);
  const flattened = StyleSheet.flatten(style) || {};

  return (
    <View style={styles.wrap}>
      {React.createElement('style', {}, `.dutysync-semantic-date-picker[data-duty-appearance="dark"]:focus-visible{outline:2px solid ${palette.focus};outline-offset:2px;}`)}
      {React.createElement('input', {
        className: 'dutysync-semantic-date-picker',
        'data-duty-appearance': resolved,
        ref: inputRef,
        type: inputType,
        value: inputValue,
        min: minimumDate ? formatLocal(minimumDate, normalizedMode) : undefined,
        max: maximumDate ? formatLocal(maximumDate, normalizedMode) : undefined,
        step: normalizedMode === 'time' || normalizedMode === 'datetime'
          ? Math.max(1, Number(minuteInterval || 1)) * 60
          : undefined,
        disabled: !!disabled,
        'aria-label': accessibilityLabel,
        'data-testid': testID,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
          const next = parseLocal(event.currentTarget.value, normalizedMode, value || new Date());
          const timestamp = next?.getTime() || value?.getTime?.() || Date.now();
          onChange?.({ type: next ? 'set' : 'dismissed', nativeEvent: { timestamp } }, next);
        },
        style: {
          width: '100%',
          minHeight: 42,
          boxSizing: 'border-box',
          border: pickerColors.border,
          borderRadius: 10,
          backgroundColor: pickerColors.backgroundColor,
          color: pickerColors.color,
          fontSize: 14,
          fontWeight: 600,
          padding: '9px 12px',
          outline: 'none',
          colorScheme: pickerColors.colorScheme,
          ...flattened,
          ...premiumWebPickerOverrides(palette, resolved, !!disabled),
        },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', minWidth: 0 },
});
