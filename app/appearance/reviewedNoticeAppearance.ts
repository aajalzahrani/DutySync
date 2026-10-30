import type { PremiumAppearancePalette, ResolvedAppearance } from './premiumAppearancePolicy';

/** Educational notice presentation only. The existing notice classifier keeps
 * all wording, action/dismiss handlers and severity decisions unchanged. */
export function resolveReviewedNoticeTone<T extends { label: string; background: string; foreground: string; border: string }>(
  tone: T, palette: PremiumAppearancePalette, mode: ResolvedAppearance,
): T {
  if (mode === 'light') return tone;
  const role = tone.label === 'ACTION REQUIRED' ? 'danger'
    : tone.label === 'CHECK DETAILS' ? 'warning'
      : tone.label === 'LEARNING UPDATED' ? 'success' : 'info';
  return { ...tone, background: palette[`${role}Soft`], foreground: palette[role], border: palette[role] };
}
