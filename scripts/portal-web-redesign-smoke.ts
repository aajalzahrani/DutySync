import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { PORTAL_MODULES, portalModuleByKey } from '../app/portal/portalModuleRegistry';
import { portalComponentCacheSize, portalComponentFor } from '../app/portal/portalModuleComponentCache';
import { portalViewportForWidth } from '../app/portal/ui/portalTheme';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const portalSource = read('app/OperationsPortalScreen.web.tsx');
const adSource = read('app/DutySyncAdBanner.web.tsx');
const resourcesSource = read('app/portal/modules/PortalResourcesLanding.tsx');
const registrySource = read('app/portal/portalModuleRegistry.ts');
const presentationSource = read('app/portal/PortalPresentationContext.tsx');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const dashboard = portalModuleByKey('dashboard');
check(!!dashboard, 'dashboard module must remain registered');
check(portalComponentCacheSize() === PORTAL_MODULES.length, 'every production portal module must have one cached lazy component');
check(portalComponentFor(dashboard!) === portalComponentFor(dashboard!), 'the rendered module path must reuse stable component identity');
check(!portalSource.includes('React.lazy(activeModule.lazyLoader)'), 'portal render must not construct a lazy component');
check(portalSource.includes('<PortalModuleHost module={activeModule}'), 'the shell must render through the stable production host');
check(portalSource.includes('setDrawerOpen'), 'drawer interaction remains shell-local');
check(portalSource.includes('setSearch'), 'navigation search remains shell-local');
check(portalSource.includes('setAccountMenuOpen'), 'account menu remains shell-local');
check(!presentationSource.includes('drawerOpen'), 'presentation context must not publish drawer state');
check(!presentationSource.includes('accountMenuOpen'), 'presentation context must not publish account menu state');
check(!presentationSource.includes('search:'), 'presentation context must not publish navigation search state');
check(portalViewportForWidth(390) === 'narrow', '390px must use narrow navigation');
check(portalViewportForWidth(768) === 'tablet', '768px must use tablet navigation');
check(portalViewportForWidth(1024) === 'desktop', '1024px must use desktop navigation');
check(portalViewportForWidth(1440) === 'wide', '1440px must use wide navigation');
check(registrySource.includes("import('./modules/PortalResourcesLanding')"), 'Resources must use its production landing module');
check(resourcesSource.includes("route: 'ResourceTable'"), 'Resources must expose Resource Tables');
check(resourcesSource.includes("route: 'RespiratoryEquipment'"), 'Resources must expose Respiratory Equipment');
check(resourcesSource.includes("route: 'HelpfulTools'"), 'Resources must expose Helpful Tools');
check(!adSource.includes('fetchAdsEnabledFromFirebase'), 'web Ad boundary must not add the native ad toggle read');
check(!adSource.includes('Ads appear on supported mobile builds only'), 'web must not show unsupported native-ad technical copy');
check(adSource.includes('InternalAnnouncementBanner'), 'eligible internal announcements remain available on web');
check(portalSource.includes('globalThis.localStorage'), 'sidebar preference may persist as non-sensitive UI state');
check(!portalSource.includes('localStorage?.setItem(\'role'), 'role authority must never persist in localStorage');

console.log(`Portal web redesign smoke passed: ${assertions} assertions.`);
