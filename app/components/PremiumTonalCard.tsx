import React from 'react';
import { TouchableOpacity, View, type TouchableOpacityProps, type ViewProps } from 'react-native';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';
import { resolvePremiumCardTone, type PremiumCardColors, type PremiumCardTone } from '../appearance/premiumCardTones';

/** Use for NEW tonal cards. Light colors are explicit to protect the existing
 * DutySync Light design. Dark resolves from a single shared palette. Never
 * append an unthemed backgroundColor after this component's internal style. */
type TonalProperties = { tone: PremiumCardTone; lightColors: PremiumCardColors };

export function PremiumTonalCard({ tone, lightColors, style, children, ...props }: TonalProperties & ViewProps) {
  const { resolved } = usePremiumAppearance();
  const colors = resolvePremiumCardTone(resolved, tone, lightColors);
  return (
    <View {...props} style={[style, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      {children}
    </View>
  );
}

export function PremiumTonalPressable({ tone, lightColors, style, children, ...props }: TonalProperties & TouchableOpacityProps) {
  const { resolved } = usePremiumAppearance();
  const colors = resolvePremiumCardTone(resolved, tone, lightColors);
  return (
    <TouchableOpacity {...props} style={[style, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      {children}
    </TouchableOpacity>
  );
}
