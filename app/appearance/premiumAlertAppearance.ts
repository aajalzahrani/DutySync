import type { PremiumAppearancePalette } from './premiumAppearancePolicy';

/** Only color properties change. Action order, dismissal and layout are preserved. */
export function adaptPremiumAlertStyles<T extends Record<string, object>>(
  base: T, palette: PremiumAppearancePalette, mode: 'light' | 'dark',
): T {
  if (mode === 'light') return base;
  const changes: Record<string, object> = {
    card: { backgroundColor: palette.elevated, borderColor: palette.border },
    accentRail: { backgroundColor: palette.border },
    iconWrap: { backgroundColor: palette.surface },
    signalChip: { backgroundColor: palette.surface },
    signalLine: { backgroundColor: palette.secondary },
    title: { color: palette.text }, message: { color: palette.secondary },
    button: { backgroundColor: palette.surface, borderColor: palette.border },
    buttonText: { color: palette.text },
    cancelButton: { backgroundColor: palette.surface }, cancelText: { color: palette.secondary },
  };
  return Object.fromEntries(Object.entries(base).map(([key,value]) =>
    [key, changes[key] ? { ...value, ...changes[key] } : value])) as T;
}

export function adaptPremiumAlertTone<T extends { name: string; background: string; foreground: string; border: string }>(
  tone: T, palette: PremiumAppearancePalette, mode: 'light' | 'dark',
): T {
  if (mode === 'light') return tone;
  const foreground: Record<string, string> = {
    success: palette.success, danger: '#FF9A92', warning: palette.warning,
    info: '#90D9FF', decision: '#C7B6FF',
  };
  return { ...tone, background: palette.surface, border: palette.border,
    foreground: foreground[tone.name] || palette.text };
}
