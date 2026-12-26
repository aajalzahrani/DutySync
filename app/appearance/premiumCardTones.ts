import type { ResolvedAppearance } from './premiumAppearancePolicy';

/** DutySync Premium card surfaces: six calm categories, independent from clinical
 * status, shift-code, risk, and Hero artwork identities. Keep original Light
 * palette passed by each caller; only Dark receives the semantic tone. */
export type PremiumCardTone = 'blue' | 'lavender' | 'sage' | 'amber' | 'teal' | 'coral';
export type PremiumCardColors = Readonly<{
  bg: string;
  border: string;
  iconBg: string;
  fg: string;
}>;

export const premiumDarkCardTones: Readonly<Record<PremiumCardTone, PremiumCardColors>> = Object.freeze({
  blue: Object.freeze({ bg: '#10293E', border: '#315372', iconBg: '#1C405C', fg: '#B1DAFF' }),
  lavender: Object.freeze({ bg: '#24213C', border: '#564B7D', iconBg: '#383258', fg: '#DDD2FF' }),
  sage: Object.freeze({ bg: '#12312A', border: '#366A58', iconBg: '#1F473C', fg: '#A2E8C3' }),
  amber: Object.freeze({ bg: '#352B1E', border: '#80623A', iconBg: '#4C3C25', fg: '#FFE1A8' }),
  teal: Object.freeze({ bg: '#103138', border: '#326D70', iconBg: '#1A484F', fg: '#A1E6E5' }),
  coral: Object.freeze({ bg: '#372626', border: '#7D524C', iconBg: '#513530', fg: '#FFB9AB' }),
});

/** Pure function, safe to use in callbacks/maps (no React hook in render loops). */
export function resolvePremiumCardTone(
  mode: ResolvedAppearance,
  tone: PremiumCardTone,
  originalLight: PremiumCardColors,
): PremiumCardColors {
  return mode === 'dark' ? premiumDarkCardTones[tone] : originalLight;
}

export type PremiumStatusTone = 'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'violet';
export type PremiumStatusColors = Readonly<{
  backgroundColor: string;
  color: string;
  borderColor?: string;
}>;

export const premiumDarkStatusTones: Readonly<Record<PremiumStatusTone, PremiumStatusColors>> = Object.freeze({
  neutral: Object.freeze({ backgroundColor: '#24364A', color: '#D1DEEB', borderColor: '#445C74' }),
  success: Object.freeze({ backgroundColor: '#1B4135', color: '#ACECCB', borderColor: '#3C765D' }),
  danger: Object.freeze({ backgroundColor: '#4B2C2D', color: '#FFC2BA', borderColor: '#805250' }),
  warning: Object.freeze({ backgroundColor: '#443520', color: '#FFE3A8', borderColor: '#79603A' }),
  info: Object.freeze({ backgroundColor: '#203D58', color: '#BFDEFF', borderColor: '#3F6484' }),
  violet: Object.freeze({ backgroundColor: '#332D53', color: '#E1D7FF', borderColor: '#66588A' }),
});

export function resolvePremiumStatusTone(
  mode: ResolvedAppearance,
  tone: PremiumStatusTone,
  originalLight: PremiumStatusColors,
): PremiumStatusColors {
  return mode === 'dark' ? premiumDarkStatusTones[tone] : originalLight;
}
