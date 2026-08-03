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
check(appSource.includes("import OperationsPortalScreen   from './app/OperationsPortalScreen';"), 'Native portal import remains unchanged.');
check(appSource.includes("linking={Platform.OS === 'web' ? portalLinking : undefined}"), 'Browser linking is web-only.');
check(linkingSource.includes("path: 'portal/:module?'"), 'Portal module URLs are deep-linkable.');
check(linkingSource.includes("PortalNotFound: '*'"), 'Unknown browser paths have a controlled route.');
check(webPortalSource.includes('session.verificationStatus'), 'Rendered portal uses verified session state.');
check(!webPortalSource.includes('route?.params?.user'), 'Portal authorization does not trust route user data.');
check(webPortalSource.includes('React.lazy(activeModule.lazyLoader)'), 'Portal modules are lazy-loaded.');

console.log(`Operational portal smoke passed: ${assertions} assertions.`);
