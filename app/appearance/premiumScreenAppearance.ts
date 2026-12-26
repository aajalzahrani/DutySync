import { useMemo } from 'react';
import { usePremiumAppearance } from './PremiumAppearanceContext';
import type { PremiumAppearancePalette, ResolvedAppearance } from './premiumAppearancePolicy';

/** Explicit style slots, reviewed by surface, not a global color substitution.
 * Light returns the original object. No dimensions, text, clinical colors or
 * Hero slots are inferred or rewritten. Missing slots are deliberately ignored. */
export type AppearanceSlots = Readonly<Partial<Record<
  'canvas' | 'surface' | 'raised' | 'text' | 'secondary' | 'accent' | 'input' |
  'selected' | 'selectedText' | 'danger' | 'warning' | 'success' | 'divider' |
  'disabled' | 'infoSurface' | 'dangerSurface' | 'successSurface' | 'warningSurface' |
  'bottomDivider' | 'topDivider' | 'dangerBorder' | 'focusBorder' | 'successAction' | 'action' | 'onAction' | 'info' | 'violet' | 'violetSurface' | 'dangerAction' | 'accentSurface' | 'overlay', readonly string[]>>>;
export function resolveScreenAppearance<T extends Record<string, any>>(
  base:T, p:PremiumAppearancePalette, mode:ResolvedAppearance, slots:AppearanceSlots,
):T {
  if(mode==='light')return base;
  const rules:Record<keyof AppearanceSlots, object>={
    canvas:{backgroundColor:p.background},surface:{backgroundColor:p.surface,borderColor:p.border},
    raised:{backgroundColor:p.elevated,borderColor:p.border},text:{color:p.text},secondary:{color:p.secondary},accent:{color:p.accent},
    input:{backgroundColor:p.control,borderColor:p.controlBorder,color:p.text},
    selected:{backgroundColor:p.selection,borderColor:p.focus},selectedText:{color:p.selectedText},
    danger:{color:p.danger},warning:{color:p.warning},success:{color:p.success},
    divider:{backgroundColor:p.divider},disabled:{backgroundColor:p.disabledSurface,color:p.disabledText},
    infoSurface:{backgroundColor:p.infoSoft,borderColor:p.info},dangerSurface:{backgroundColor:p.dangerSoft,borderColor:p.danger},
    successSurface:{backgroundColor:p.successSoft,borderColor:p.success},warningSurface:{backgroundColor:p.warningSoft,borderColor:p.warning},
    bottomDivider:{borderBottomColor:p.divider},topDivider:{borderTopColor:p.divider},
    dangerBorder:{borderColor:p.danger},focusBorder:{borderColor:p.focus},
    successAction:{backgroundColor:p.successAction,borderColor:p.success},
    action:{backgroundColor:p.coralAction,borderColor:p.coralAction},onAction:{color:p.onFilledAction},
    info:{color:p.info},
    violet:{color:p.violet},violetSurface:{backgroundColor:p.violetSoft,borderColor:p.violet},
    dangerAction:{backgroundColor:p.dangerAction,borderColor:p.dangerAction},
    accentSurface:{backgroundColor:p.accentSoft,borderColor:p.accent},overlay:{backgroundColor:p.overlay},
  };
  const next={...base};
  for(const [role,keys]of Object.entries(slots))for(const key of keys||[]){
    if(Object.prototype.hasOwnProperty.call(base,key))next[key as keyof T]={...next[key],...rules[role as keyof AppearanceSlots]};
  }
  return next;
}
export function useScreenAppearance<T extends Record<string, any>>(base:T,slots:AppearanceSlots):T {
  const {palette,resolved}=usePremiumAppearance();
  return useMemo(()=>resolveScreenAppearance(base,palette,resolved,slots),[base,palette,resolved,slots]);
}
