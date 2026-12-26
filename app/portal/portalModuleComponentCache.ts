import React from 'react';

import { PORTAL_MODULES, type PortalModuleDefinition, type PortalModuleKey } from './portalModuleRegistry';

const stableComponents = new Map<PortalModuleKey, React.LazyExoticComponent<React.ComponentType<any>>>();

for (const module of PORTAL_MODULES) {
  stableComponents.set(module.key, React.lazy(module.lazyLoader));
}

export function portalComponentFor(module: PortalModuleDefinition) {
  const component = stableComponents.get(module.key);
  if (!component) throw new Error(`Portal module component is not registered: ${module.key}`);
  return component;
}

export function portalComponentCacheSize() {
  return stableComponents.size;
}
