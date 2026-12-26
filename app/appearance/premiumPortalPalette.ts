import type { PremiumAppearancePalette, ResolvedAppearance } from './premiumAppearancePolicy';

export function resolvePortalPalette<T extends Record<string,string>>(light:T,p:PremiumAppearancePalette,mode:ResolvedAppearance):T {
  if(mode==='light')return light;
  return {...light,
    canvas:p.background,surface:p.surface,surfaceRaised:p.elevated,surfaceMuted:p.elevated,surfaceTint:p.surface,
    cream:p.background,text:p.text,textStrong:p.text,muted:p.secondary,mutedStrong:p.secondary,
    border:p.border,borderStrong:p.controlBorder,coralSoft:p.accentSoft,coralText:p.accent,
    success:p.success,successSoft:p.successSoft,warning:p.warning,warningSoft:p.warningSoft,danger:p.danger,dangerSoft:p.dangerSoft,focus:p.focus,
    navySoft:p.selection,
    headerSurface:p.surface,iconPrimary:p.text,dangerAction:p.dangerAction,successAction:p.successAction,
    dialogSurface:p.elevated,dialogBorder:p.border,dialogText:p.secondary,
    dialogIconSurface:p.surface,dialogSignalSurface:p.surface,dialogSignalLine:p.secondary,
  };
}
