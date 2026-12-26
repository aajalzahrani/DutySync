/** Manually selected Light/Dark only. Native System appearance is not supported by the installed Light-forced binary. */
export const PREMIUM_APPEARANCE_ENABLED = true as boolean;
export const PREMIUM_APPEARANCE_STORAGE_KEY = 'dutysync:appearance:premium:v1';
export type PremiumAppearanceMode = 'light' | 'dark' | 'system';
export type ResolvedAppearance = 'light' | 'dark';
export function normalizePremiumAppearance(value: unknown): PremiumAppearanceMode {
  return value === 'dark' || value === 'system' ? value : 'light';
}
export function resolvePremiumAppearance(mode: PremiumAppearanceMode, system: unknown): ResolvedAppearance {
  return mode === 'system' ? system === 'dark' ? 'dark' : 'light' : mode;
}
/** OTA-safe manual capability. Preserve a previously stored System preference
 * in storage, but do not auto-opt a user into Dark on Light-forced binaries. */
export function resolveManualPremiumAppearance(mode: PremiumAppearanceMode): ResolvedAppearance {
  return mode === 'dark' ? 'dark' : 'light';
}
export const premiumAppearancePalette = Object.freeze({
  light: Object.freeze({
    background:'#FFF9F2', surface:'#FFFFFF', elevated:'#FFFCF8',
    text:'#10213D', secondary:'#5F6B7C', border:'rgba(16,33,61,0.08)',
    hero:'#061B35', accent:'#FF6F61', accentSoft:'#FFE8E3',
    success:'#3C9B73', warning:'#F5A623', divider:'rgba(16,33,61,0.08)',
    control:'#FFFFFF', controlBorder:'#CBD5E1', placeholder:'#5F6B7C',
    focus:'#2B6CB0', danger:'#C93F39', dangerSoft:'#FDEAE8',
    successSoft:'#E8F6EE', warningSoft:'#FFF3DF', info:'#1A56DB', infoSoft:'#E7F6FD',
    violet:'#6651C7',violetSoft:'#EEEAFE',
    selection:'#FFE8E3', selectedText:'#10213D', disabledSurface:'#F2F5F9', disabledText:'#5F6B7C',
    action:'#061B35', onAction:'#FFFFFF', overlay:'rgba(3,19,38,0.48)',
    dangerAction:'#C93F39',successAction:'#287A58',onFilledAction:'#FFFFFF',
    coralAction:'#FF6F61',onCoralAction:'#061B35',errorText:'#E4524A',fieldBorder:'rgba(16,33,61,0.08)',
  }),
  dark: Object.freeze({
    background:'#07131F', surface:'#0F2337', elevated:'#152C44',
    text:'#F4F7FB', secondary:'#B5C1D0', border:'rgba(220,232,245,0.13)',
    hero:'#061B35', accent:'#FF8C7F', accentSoft:'rgba(255,140,127,0.16)',
    success:'#6ACFA7', warning:'#FFD084', divider:'rgba(220,232,245,0.10)',
    control:'#16314A', controlBorder:'#8399B1', placeholder:'#B5C1D0',
    focus:'#9FD0FF', danger:'#FF9E96', dangerSoft:'#4A252A',
    successSoft:'#143B31', warningSoft:'#3E311C', info:'#9FD0FF', infoSoft:'#183B59',
    violet:'#C6BBFF',violetSoft:'#302953',
    selection:'#1F3F5C', selectedText:'#F4F7FB', disabledSurface:'#182E45', disabledText:'#A9B7C8',
    action:'#FF8C7F', onAction:'#07131F', overlay:'rgba(0,0,0,0.68)',
    dangerAction:'#9E332D',successAction:'#255F49',onFilledAction:'#FFFFFF',
    coralAction:'#B63D32',onCoralAction:'#FFFFFF',errorText:'#FF9E96',fieldBorder:'#8399B1',
  }),
});
export type PremiumAppearancePalette = { readonly [K in keyof typeof premiumAppearancePalette.light]: string };
