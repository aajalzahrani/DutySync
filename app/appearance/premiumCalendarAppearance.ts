import type { PremiumAppearancePalette } from './premiumAppearancePolicy';

/** Explicit calendar roles only: never recolor the Hero or change geometry. */
export function adaptPremiumCalendarStyles<T extends Record<string, object>>(
  base: T, palette: PremiumAppearancePalette, mode: 'light' | 'dark',
): T {
  if (mode === 'light') return base;
  const changes: Record<string, object> = {
    shell: { backgroundColor: palette.elevated, borderColor: palette.border },
    monthButton: { backgroundColor: palette.surface, borderColor: palette.border },
    monthTitle: { color: palette.text }, monthYear: { color: palette.secondary },
    weekday: { color: palette.secondary }, dayText: { color: palette.text },
    dayTextOutside: { color: '#8C9CB0' }, dayTextDisabled: { color: '#73849B' },
    daySlotInRange: { backgroundColor: '#1D3B56' },
    dayButtonSelected: { backgroundColor: palette.accent },
    dayTextSelected: { color: palette.background },
    dayButtonToday: { borderColor: palette.accent },
    selectionHint: { backgroundColor: palette.surface, borderColor: palette.border },
    hintIcon: { backgroundColor: palette.elevated }, hintText: { color: palette.text },
    hintMeta: { color: palette.secondary },
    todayButton: { backgroundColor: palette.accentSoft }, todayButtonText: { color: palette.accent },
    cancelButton: { backgroundColor: palette.surface, borderColor: palette.border },
    cancelText: { color: palette.text },
    applyButton: { backgroundColor: palette.accent }, applyText: { color: palette.background },
  };
  return Object.fromEntries(Object.entries(base).map(([key, value]) =>
    [key, changes[key] ? { ...value, ...changes[key] } : value])) as T;
}

export function premiumWebPickerColors(palette: PremiumAppearancePalette, mode: 'light' | 'dark') {
  return mode === 'light'
    ? { border: '1px solid #CCD3DE', backgroundColor: '#FFFFFF', color: '#10213D', colorScheme: 'light' }
    : { border: `1px solid ${palette.controlBorder}`, backgroundColor: palette.surface, color: palette.text, colorScheme: 'dark' };
}

/** Keep caller geometry, but never let a legacy Light-only caller override the
 * active Dark control foreground/background. Light keeps its original cascade. */
export function premiumWebPickerOverrides(palette: PremiumAppearancePalette, mode: 'light' | 'dark', disabled: boolean) {
  return mode === 'dark' ? {
    backgroundColor: palette.control, color: disabled ? palette.disabledText : palette.text,
    border: `1px solid ${palette.controlBorder}`, colorScheme: 'dark', caretColor: palette.text,
  } : {};
}
