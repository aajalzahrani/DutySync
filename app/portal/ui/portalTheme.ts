import { useMemo } from 'react';
import { usePremiumAppearance } from '../../appearance/PremiumAppearanceContext';
import { resolvePortalPalette } from '../../appearance/premiumPortalPalette';

/** Frozen Light baseline. Runtime consumers must use usePortalTheme/Styles. */
export const portalTheme = {
  colors: {
    navyDeep: '#031326',
    navy: '#061B35',
    navyRaised: '#0B274A',
    navySoft: '#EAF0F7',
    coral: '#FF6F61',
    coralStrong: '#E95E52',
    coralText: '#B4382D',
    coralSoft: '#FFF0EC',
    canvas: '#F2F5F9',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
    surfaceMuted: '#F7F9FC',
    surfaceTint: '#FBFCFE',
    cream: '#FFF9F2',
    text: '#10213D',
    textStrong: '#07172D',
    muted: '#667085',
    mutedStrong: '#475467',
    border: '#E2E8F0',
    borderStrong: '#CBD5E1',
    success: '#287A58',
    successSoft: '#E8F6EE',
    warning: '#B96800',
    warningSoft: '#FFF3DF',
    danger: '#C93F39',
    dangerSoft: '#FDEAE8',
    focus: '#2B6CB0',
    headerSurface:'rgba(255,255,255,0.98)',iconPrimary:'#061B35',
    dangerAction:'#C93F39',successAction:'#287A58',
    dialogSurface:'#FFFDFC',dialogBorder:'rgba(16,33,61,0.10)',dialogText:'#5F6B7C',
    dialogIconSurface:'rgba(255,255,255,0.90)',dialogSignalSurface:'rgba(255,255,255,0.94)',dialogSignalLine:'rgba(16,33,61,0.18)',
  },
  spacing: { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 36 },
  radius: { xs: 4, sm: 8, md: 10, lg: 14, xl: 18 },
  typography: {
    pageTitle: { fontSize: 24, lineHeight: 30, fontWeight: '900' as const },
    sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '900' as const },
    cardTitle: { fontSize: 15, lineHeight: 20, fontWeight: '900' as const },
    body: { fontSize: 14, lineHeight: 20, fontWeight: '500' as const },
    label: { fontSize: 12, lineHeight: 17, fontWeight: '800' as const },
    caption: { fontSize: 12, lineHeight: 17, fontWeight: '600' as const },
    micro: { fontSize: 10, lineHeight: 14, fontWeight: '800' as const },
  },
  breakpoints: { narrow: 760, tablet: 1024, wide: 1280 },
  layout: {
    sidebarWidth: 244,
    sidebarCollapsedWidth: 72,
    headerHeight: 62,
    pageMaxWidth: 1680,
    pagePadding: 18,
  },
  density: {
    controlHeight: 40,
    compactControlHeight: 36,
    rowHeight: 44,
    compactCardPadding: 14,
    comfortableCardPadding: 16,
    sectionGap: 14,
    cardGap: 12,
  },
  shadows: {
    soft: {
      shadowColor: '#061B35',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.05,
      shadowRadius: 14,
      elevation: 1,
    },
    card: {
      shadowColor: '#061B35',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.07,
      shadowRadius: 22,
      elevation: 2,
    },
    elevated: {
      shadowColor: '#061B35',
      shadowOffset: { width: 0, height: 14 },
      shadowOpacity: 0.12,
      shadowRadius: 30,
      elevation: 4,
    },
  },
  zIndex: { sidebar: 20, backdrop: 10, header: 5, feedback: 50 },
  motion: { fast: 120, standard: 180 },
} as const;

export type PortalTheme = Omit<typeof portalTheme, 'colors'> & {
  readonly colors: {readonly [K in keyof typeof portalTheme.colors]:string};
};
export function usePortalTheme():PortalTheme {
  const {palette,resolved}=usePremiumAppearance();
  return useMemo(()=>resolved==='light'?portalTheme:{...portalTheme,colors:resolvePortalPalette(portalTheme.colors,palette,resolved)},[palette,resolved]);
}
export function usePortalStyles<T>(factory:(theme:PortalTheme)=>T) {
  const portalTheme=usePortalTheme();
  const styles=useMemo(()=>factory(portalTheme),[factory,portalTheme]);
  return {portalTheme,styles};
}

export type PortalViewport = 'narrow' | 'tablet' | 'desktop' | 'wide';

export function portalViewportForWidth(width: number): PortalViewport {
  if (width < portalTheme.breakpoints.narrow) return 'narrow';
  if (width < portalTheme.breakpoints.tablet) return 'tablet';
  if (width < portalTheme.breakpoints.wide) return 'desktop';
  return 'wide';
}
