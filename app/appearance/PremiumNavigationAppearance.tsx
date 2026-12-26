import React, { forwardRef, useMemo } from 'react';
import {
  DarkTheme, NavigationContainer,
  type NavigationContainerRef, type ParamListBase,
} from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { usePremiumAppearance } from './PremiumAppearanceContext';

/** Light keeps the original navigator defaults; geometry and route state are untouched. */
export const PremiumNavigationContainer = forwardRef<
  NavigationContainerRef<ParamListBase>, React.ComponentProps<typeof NavigationContainer>
>(function PremiumNavigationContainer(props, ref) {
  const { resolved, palette } = usePremiumAppearance();
  const dark = useMemo(() => ({
    ...DarkTheme,
    colors: { ...DarkTheme.colors, primary: palette.accent, background: palette.background,
      card: palette.surface, text: palette.text, border: palette.border, notification: palette.accent },
  }), [palette]);
  return <NavigationContainer {...props} ref={ref} theme={resolved === 'dark' ? dark : props.theme} />;
});

export function PremiumStatusBar(props: React.ComponentProps<typeof StatusBar>) {
  const { resolved, palette } = usePremiumAppearance();
  return <StatusBar {...props} style={resolved === 'dark' ? 'light' : props.style}
    backgroundColor={resolved === 'dark' ? palette.background : props.backgroundColor} />;
}
