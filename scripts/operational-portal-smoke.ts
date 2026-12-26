import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { hasPortalCapability, resolvePortalAccess } from '../app/portal/portalCapabilities';
import { PORTAL_MODULES, portalModuleByKey } from '../app/portal/portalModuleRegistry';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
let assertions = 0;

function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

for (const role of ['owner', 'operation', 'line_manager']) {
  check(resolvePortalAccess(role).canEnterPortal, `${role} can enter the portal.`);
}
for (const role of ['employee', 'orientee', 'supervisor']) {
  check(!resolvePortalAccess(role).canEnterPortal, `${role} cannot enter the portal.`);
}

check(hasPortalCapability(resolvePortalAccess('owner'), 'manage_app_control'), 'Owner can manage App Control.');
check(!hasPortalCapability(resolvePortalAccess('operation'), 'manage_app_control'), 'Operation cannot manage App Control.');
check(!hasPortalCapability(resolvePortalAccess('line_manager'), 'manage_app_control'), 'Line Manager cannot manage App Control.');
check(hasPortalCapability(resolvePortalAccess('operation'), 'manage_employees'), 'Existing Operation employee-management access is preserved.');
check(!hasPortalCapability(resolvePortalAccess('line_manager'), 'manage_employees'), 'Line Manager does not gain employee-management access.');
check(!hasPortalCapability(resolvePortalAccess('line_manager'), 'approve_requests'), 'Line Manager does not gain request approval.');

check(PORTAL_MODULES.length === 13, 'The approved module registry is complete.');
check(portalModuleByKey('app-control')?.ownerOnly === true, 'App Control route is owner-only.');
check(portalModuleByKey('unknown') === null, 'Unknown module keys are controlled.');

const appSource = read('App.tsx');
const linkingSource = read('app/portal/portalLinking.ts');
const webPortalSource = read('app/OperationsPortalScreen.web.tsx');
const moduleCacheSource = read('app/portal/portalModuleComponentCache.ts');
const operationalModuleSource = read('app/portal/modules/PortalOperationalModule.tsx');
const operationalContractsSource = read('app/portal/modules/portalOperationalContracts.tsx');
check(/import\s+OperationsPortalScreenBase\s+from\s+['"]\.\/app\/OperationsPortalScreen['"]/.test(appSource), 'Native portal screen remains imported through the production base component.');
check(appSource.includes("const OperationsPortalScreen = blockedDuringExecutiveShowcase(OperationsPortalScreenBase, 'Operations Portal');"), 'Native portal remains protected by the Executive Showcase boundary.');
check(appSource.includes("linking={Platform.OS === 'web' ? portalLinking : undefined}"), 'Browser linking is web-only.');
check(linkingSource.includes("path: 'portal/:module?'"), 'Portal module URLs are deep-linkable.');
check(linkingSource.includes("PortalNotFound: '*'"), 'Unknown browser paths have a controlled route.');
check(webPortalSource.includes('session.verificationStatus'), 'Rendered portal uses verified session state.');
check(!webPortalSource.includes('route?.params?.user'), 'Portal authorization does not trust route user data.');
check(moduleCacheSource.includes('React.lazy(module.lazyLoader)'), 'Portal modules remain lazy-loaded through the stable cache.');
check(webPortalSource.includes('portalComponentFor(module)'), 'Rendered portal resolves the cached lazy module component.');
check(operationalContractsSource.includes("dashboard: React.lazy(() => import('../../OperationsDashboardScreen'))"), 'Dashboard portal route renders the production Dashboard screen.');
check(operationalContractsSource.includes("requests: React.lazy(() => import('../../RequestsScreen'))"), 'Requests portal route renders the production Requests screen.');
check(operationalContractsSource.includes("education: React.lazy(() => import('../../EducationalActivityManagementScreen'))"), 'Education portal route renders the production management screen.');
check(operationalModuleSource.includes('route={{ name: module.mobileRoute || module.key, params: { user, portal: true } }}'), 'Rendered modules receive the verified session user rather than route-supplied identity.');
check(!operationalModuleSource.includes('action.replaceAll'), 'Portal UI does not expose implementation action identifiers.');

console.log(`Operational portal smoke passed: ${assertions} assertions.`);
