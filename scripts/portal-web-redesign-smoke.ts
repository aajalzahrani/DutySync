import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { PORTAL_MODULES, portalModuleByKey } from '../app/portal/portalModuleRegistry';
import { portalComponentCacheSize, portalComponentFor } from '../app/portal/portalModuleComponentCache';
import { portalViewportForWidth } from '../app/portal/ui/portalTheme';
import { getPostLoginDestination, normalizeLoginEmail } from '../app/auth/loginRouting';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const appSource = read('App.tsx');
const portalSource = read('app/OperationsPortalScreen.web.tsx');
const adSource = read('app/DutySyncAdBanner.web.tsx');
const resourcesSource = read('app/portal/modules/PortalResourcesLanding.tsx');
const registrySource = read('app/portal/portalModuleRegistry.ts');
const presentationSource = read('app/portal/PortalPresentationContext.tsx');
const nativeLoginSource = read('app/LoginScreen.tsx');
const webLoginSource = read('app/LoginScreen.web.tsx');
const loginControllerSource = read('app/auth/useLoginController.ts');
const webAlertSource = read('app/AppAlert.web.tsx');
const webAppControlSource = read('app/appControl/AppControlScreen.web.tsx');
const webOperationalSource = read('app/portal/modules/PortalOperationalModule.web.tsx');
const operationalContractsSource = read('app/portal/modules/portalOperationalContracts.tsx');
const portalScreenSources = [
  'app/OperationsDashboardScreen.tsx',
  'app/RequestsScreen.tsx',
  'app/BookingsScreen.tsx',
  'app/SwapApprovalsScreen.tsx',
  'app/StaffDirectoryScreen.tsx',
  'app/StaffScheduleLookupScreen.tsx',
  'app/EventsScreen.tsx',
  'app/EducationalActivityManagementScreen.tsx',
  'app/AlertsScreen.tsx',
  'app/AccessRequestsScreen.tsx',
  'app/ReportsScreen.tsx',
].map((file) => ({ file, source: read(file) }));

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
const legacyForceUpdateSource = appSource.slice(appSource.indexOf('async function loadForceUpdateState()'), appSource.indexOf('async function findLatestCachedEmployee'));
check(legacyForceUpdateSource.indexOf("if (Platform.OS === 'web') return null;") >= 0, 'legacy native force-update gate must skip web');
check(legacyForceUpdateSource.indexOf("if (Platform.OS === 'web') return null;") < legacyForceUpdateSource.indexOf("getDoc(doc(db, 'settings', 'appVersionControl'))"), 'web must skip the legacy force-update Firestore read');
check(portalSource.includes('globalThis.localStorage'), 'sidebar preference may persist as non-sensitive UI state');
check(!portalSource.includes('localStorage?.setItem(\'role'), 'role authority must never persist in localStorage');
check(normalizeLoginEmail('employee') === 'employee@kfmc.med.sa', 'username normalization must preserve the approved work-email contract');
check(getPostLoginDestination({ role: 'owner' }, 'web').name === 'OperationsPortal', 'Owner must enter the web portal');
check(getPostLoginDestination({ role: 'operation' }, 'web').name === 'OperationsPortal', 'Operation must enter the web portal');
check(getPostLoginDestination({ role: 'line_manager' }, 'web').name === 'OperationsPortal', 'Line Manager must enter the web portal');
check(getPostLoginDestination({ role: 'employee' }, 'web').name === 'MainTabs', 'other roles must preserve their existing destination');
check(getPostLoginDestination({ role: 'owner' }, 'ios').name === 'MainTabs', 'native role routing must remain unchanged');
check(nativeLoginSource.includes('useLoginController(navigation)'), 'native presentation must use the shared login controller');
check(webLoginSource.includes('useLoginController(navigation)'), 'web presentation must use the shared login controller');
check(webLoginSource.includes("shellCompact: { maxWidth: 560, minHeight: 0, flexDirection: 'column' }"), 'compact login must use a full-width column instead of a shrinkable row');
check(webLoginSource.includes('formPane: { flex: 1, minWidth: 0 }'), 'compact login form pane must retain the available narrow width');
check(webLoginSource.includes('screenNarrow: { padding: 12 }'), '390px login must retain safe margins without excessive compression');
check(!webLoginSource.includes("collection(db, 'employees')"), 'web presentation must not duplicate the employee query');
check((loginControllerSource.match(/collection\(db, 'employees'\)/g) || []).length === 1, 'the shared login controller must retain one bounded employee query');
check(loginControllerSource.includes("limit(1)"), 'login employee resolution remains bounded');
check(webAlertSource.includes("role: 'alertdialog'"), 'web alerts must expose alertdialog semantics');
check(webAlertSource.includes("event.key === 'Escape'"), 'web alerts must handle Escape safely');
check(webAlertSource.includes("event.key !== 'Tab'"), 'web alerts must trap keyboard focus');
check(webAlertSource.includes('triggerRef.current?.focus?.()'), 'web alerts must return focus to the triggering control');
check(webAppControlSource.includes("type Tab = 'overview' | 'release' | 'announcements' | 'mobile-ads' | 'known-releases' | 'history'"), 'App Control must expose the approved web sections, including Mobile Ads');
check(webAppControlSource.includes("from './appControlService'"), 'App Control web must use the production service contract');
for (const action of ['loadAppControl', 'saveAppControlDraft', 'validateAppControlDraft', 'previewAppControlImpact', 'publishAppControlPolicy', 'rollbackAppControlPolicy', 'registerKnownAppRelease', 'saveAdvertisementDraft', 'publishAdvertisement', 'setAdvertisementStatus', 'rollbackAdvertisement', 'updateAdsSettings']) {
  check(webAppControlSource.includes(action), `App Control web must preserve ${action}.`);
}
for (const field of ['titleAr', 'titleEn', 'bodyAr', 'bodyEn', 'imageUrl', 'destinationUrl', 'platforms', 'placements', 'allowedRoles', 'priority', 'startsAt', 'endsAt', 'dismissible', 'maximumImpressions', 'revision']) {
  check(webAppControlSource.includes(field), `Announcement field ${field} must remain mapped.`);
}
check(webAppControlSource.includes('APP_CONTROL_POLICY_CONFIRMATION'), 'publish confirmation contract must remain shared');
check(webAppControlSource.includes('requestSequence !== requestSequenceRef.current'), 'stale App Control responses must be ignored');
check(webAppControlSource.includes('if (!snapshot) setInitialLoading(true); else setRefreshing(true);'), 'valid App Control content must remain visible while refreshing');
check(!webAppControlSource.includes("from 'firebase/firestore'"), 'App Control presentation must add no direct Firestore operation');
check(!webAppControlSource.includes("from 'firebase/functions'"), 'App Control presentation must not bypass the service callable boundary');
check(webOperationalSource.includes("presentation: 'web'"), 'production module screens must receive web presentation context');
check(webOperationalSource.includes('PortalModuleBoundary'), 'one failed module must not break the portal shell');
check(webOperationalSource.includes('portalModuleScreens[module.key]'), 'web modules must use the canonical production screen registry');
check(operationalContractsSource.includes("dashboard: React.lazy(() => import('../../OperationsDashboardScreen'))"), 'Dashboard must keep the production screen');
check(operationalContractsSource.includes("requests: React.lazy(() => import('../../RequestsScreen'))"), 'Requests must keep the production screen');
check(operationalContractsSource.includes("bookings: React.lazy(() => import('../../BookingsScreen'))"), 'Bookings must keep the production screen');
check(operationalContractsSource.includes("swaps: React.lazy(() => import('../../SwapApprovalsScreen'))"), 'Swaps must keep the production screen');
check(operationalContractsSource.includes("events: React.lazy(() => import('../../EventsScreen'))"), 'Events must keep the production screen');
check(operationalContractsSource.includes("education: React.lazy(() => import('../../EducationalActivityManagementScreen'))"), 'Education must keep the production screen');
for (const { file, source } of portalScreenSources) {
  check(source.includes("route?.params?.presentation === 'web'") || source.includes("(route?.params as any)?.presentation === 'web'"), `${file} must recognize portal-only presentation.`);
  check(source.includes('isPortalPresentation ? [] :'), `${file} must remove mobile Safe Area edges only inside the portal.`);
  check(source.includes('!isPortalPresentation &&'), `${file} must suppress its duplicate mobile header only inside the portal.`);
}

console.log(`Portal web redesign smoke passed: ${assertions} assertions.`);
