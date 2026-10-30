import { useCallback, useMemo } from 'react';
import { usePremiumAppearance } from './PremiumAppearanceContext';
import type { PremiumAppearancePalette, ResolvedAppearance } from './premiumAppearancePolicy';

export type SurfaceToken = keyof PremiumAppearancePalette;
type ColorProperty = 'color' | 'backgroundColor' | 'borderColor' | 'borderTopColor' | 'borderBottomColor' | 'borderRightColor' | 'borderLeftColor' | 'shadowColor';
export type ReviewedSurfaceSpec = Readonly<Record<string, Readonly<Partial<Record<ColorProperty, SurfaceToken>>>>>;

/** For explicitly reviewed inline foregrounds; artwork/clinical paired palettes
 * are kept outside the callers' approved color bindings. */
export function useAppearanceColor() {
  const { palette, resolved } = usePremiumAppearance();
  return useCallback((originalLight: string, token: SurfaceToken) => resolved === 'dark' ? palette[token] : originalLight, [palette, resolved]);
}

/** Per-property, named-slot contract. Never infers a role from a hex literal or
 * style name. Geometry, clinical palettes and Hero artwork are not rewritten. */
export function resolveReviewedSurface<T extends Record<string, any>>(
  base: T, spec: ReviewedSurfaceSpec, palette: PremiumAppearancePalette, mode: ResolvedAppearance,
): T {
  const allowedProperties = new Set(['color', 'backgroundColor', 'borderColor', 'borderTopColor', 'borderBottomColor', 'borderRightColor', 'borderLeftColor', 'shadowColor']);
  for (const [name, properties] of Object.entries(spec)) {
    if (!Object.prototype.hasOwnProperty.call(base, name)) throw new Error(`Unknown reviewed style slot: ${name}`);
    for (const [property, token] of Object.entries(properties)) {
      if (!allowedProperties.has(property)) throw new Error(`Unsupported reviewed color property: ${property}`);
      if (!Object.prototype.hasOwnProperty.call(palette, token) || typeof palette[token as SurfaceToken] !== 'string') throw new Error(`Unknown semantic color token: ${token}`);
    }
  }
  if (mode === 'light') return base;
  const next = { ...base };
  for (const [name, properties] of Object.entries(spec)) {
    const patch: Record<string, string> = {};
    for (const [property, token] of Object.entries(properties)) patch[property] = palette[token as SurfaceToken];
    next[name as keyof T] = { ...base[name], ...patch };
  }
  return next;
}

export function useReviewedSurface<T extends Record<string, any>>(base: T, spec: ReviewedSurfaceSpec) {
  const { palette, resolved } = usePremiumAppearance();
  return useMemo(() => ({
    palette, resolved,
    styles: resolveReviewedSurface(base, spec, palette, resolved),
    color: (originalLight: string, token: SurfaceToken) => resolved === 'dark' ? palette[token] : originalLight,
  }), [base, spec, palette, resolved]);
}
