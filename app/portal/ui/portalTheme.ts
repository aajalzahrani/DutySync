export const portalTheme = {
  colors: {
    navy: '#061B35',
    navyRaised: '#0B274A',
    coral: '#FF6F61',
    coralSoft: '#FFF0EC',
    canvas: '#F5F7FA',
    surface: '#FFFFFF',
    surfaceMuted: '#F8FAFC',
    cream: '#FFF9F2',
    text: '#10213D',
    muted: '#667085',
    border: '#E4E8EF',
    borderStrong: '#CCD3DE',
    success: '#287A58',
    successSoft: '#E8F6EE',
    warning: '#B96800',
    warningSoft: '#FFF3DF',
    danger: '#C93F39',
    dangerSoft: '#FDEAE8',
    focus: '#2B6CB0',
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 6, md: 8, lg: 12 },
  typography: {
    pageTitle: { fontSize: 24, lineHeight: 30, fontWeight: '900' as const },
    sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '900' as const },
    body: { fontSize: 14, lineHeight: 20, fontWeight: '500' as const },
    label: { fontSize: 12, lineHeight: 17, fontWeight: '800' as const },
    caption: { fontSize: 12, lineHeight: 17, fontWeight: '600' as const },
  },
  breakpoints: { narrow: 760, tablet: 1024, wide: 1280 },
  density: { controlHeight: 42, compactControlHeight: 36, rowHeight: 48 },
  zIndex: { sidebar: 20, backdrop: 10, header: 5, feedback: 50 },
  motion: { fast: 120, standard: 180 },
} as const;

export type PortalViewport = 'narrow' | 'tablet' | 'desktop' | 'wide';

export function portalViewportForWidth(width: number): PortalViewport {
  if (width < portalTheme.breakpoints.narrow) return 'narrow';
  if (width < portalTheme.breakpoints.tablet) return 'tablet';
  if (width < portalTheme.breakpoints.wide) return 'desktop';
  return 'wide';
}
