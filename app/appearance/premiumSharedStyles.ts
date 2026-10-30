import type { PremiumAppearancePalette } from './premiumAppearancePolicy';

/** Semantic shared surfaces only. Never recolor the logo/Hero or change any
 * geometry, navigation, typography, spacing or caller-provided overrides. */
export function adaptPremiumSharedStyles<T extends Record<string, object>>(
  base: T, palette: PremiumAppearancePalette, mode: 'light' | 'dark',
): T {
  if (mode === 'light') return base;
  const changes: Record<string, object> = {
    screen:{backgroundColor:palette.background},
    headerBack:{backgroundColor:palette.surface},bell:{backgroundColor:palette.surface},
    card:{backgroundColor:palette.surface,borderColor:palette.border},
    actionTile:{backgroundColor:palette.surface,borderColor:palette.border},
    adBanner:{backgroundColor:palette.surface,borderColor:palette.border},
    badge:{borderColor:palette.background},fieldRow:{borderBottomColor:palette.divider},
    adBadge:{backgroundColor:palette.accentSoft},
  };
  for (const key of ['headerTitle','sectionTitle','fieldValue','actionTitle','emptyTitle','adTitle']) changes[key]={color:palette.text};
  for (const key of ['headerSub','fieldLabel','actionSub','emptySub','adSub']) changes[key]={color:palette.secondary};
  for (const key of ['kicker','sectionAction','adBadgeText']) changes[key]={color:palette.accent};
  return Object.fromEntries(Object.entries(base).map(([key,value])=>[key,changes[key]?{...value,...changes[key]}:value])) as T;
}
