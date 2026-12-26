import React, { createContext, memo, useContext, useMemo, type PropsWithChildren } from 'react';

import type { PortalModuleKey } from './portalModuleRegistry';
import type { PortalViewport } from './ui/portalTheme';

type PortalPresentationValue = Readonly<{
  isPortalWeb: true;
  viewport: PortalViewport;
  currentModule: PortalModuleKey;
  roleLabel: string;
  scopeLabel: string;
  density: 'comfortable' | 'compact';
}>;

const PortalPresentationContext = createContext<PortalPresentationValue | null>(null);

export const PortalPresentationProvider = memo(function PortalPresentationProvider({ children, viewport, currentModule, roleLabel, scopeLabel }: PropsWithChildren<Omit<PortalPresentationValue, 'isPortalWeb' | 'density'>>) {
  const value = useMemo<PortalPresentationValue>(() => ({
    isPortalWeb: true,
    viewport,
    currentModule,
    roleLabel,
    scopeLabel,
    density: viewport === 'wide' || viewport === 'desktop' ? 'compact' : 'comfortable',
  }), [currentModule, roleLabel, scopeLabel, viewport]);
  return <PortalPresentationContext.Provider value={value}>{children}</PortalPresentationContext.Provider>;
});

export function usePortalPresentation() {
  return useContext(PortalPresentationContext);
}
