import type { ResolvedAppearance } from './premiumAppearancePolicy';
import {
  premiumDarkCardTones,
  resolvePremiumStatusTone,
  type PremiumCardTone,
  type PremiumStatusTone,
} from './premiumCardTones';

/** Semantic sub-card states. Never infer a status from a label or a hexadecimal
 * value. The original Light palette is supplied by the caller and returned
 * unchanged; Dark uses the same curated status and card tokens everywhere. */
export type PremiumWorkflowLightTone = Readonly<{
  bg: string;
  fg: string;
  iconBg?: string;
  border?: string;
}>;

export type PremiumWorkflowTone = Readonly<{
  bg: string;
  fg: string;
  iconBg: string;
  border?: string;
}>;

const semanticCard: Readonly<Record<PremiumStatusTone, PremiumCardTone>> = {
  neutral: 'blue',
  success: 'sage',
  danger: 'coral',
  warning: 'amber',
  info: 'blue',
  violet: 'lavender',
};

export function resolvePremiumWorkflowTone(
  mode: ResolvedAppearance,
  status: PremiumStatusTone,
  originalLight: PremiumWorkflowLightTone,
): PremiumWorkflowTone {
  if (mode === 'light') {
    return {
      bg: originalLight.bg,
      fg: originalLight.fg,
      iconBg: originalLight.iconBg ?? originalLight.bg,
      ...(originalLight.border !== undefined ? { border: originalLight.border } : {}),
    };
  }
  const resolved = resolvePremiumStatusTone(mode, status, {
    backgroundColor: originalLight.bg,
    color: originalLight.fg,
    ...(originalLight.border !== undefined ? { borderColor: originalLight.border } : {}),
  });
  return {
    bg: resolved.backgroundColor,
    fg: resolved.color,
    iconBg: premiumDarkCardTones[semanticCard[status]].iconBg,
    border: resolved.borderColor,
  };
}
