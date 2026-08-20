import fs from 'node:fs';
import path from 'node:path';

function read(file: string) {
  return fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
}

const theme = read('app/portal/ui/portalTheme.ts');
const primitives = read('app/portal/ui/PortalPrimitives.tsx');
const shell = read('app/OperationsPortalScreen.web.tsx');
const dashboard = read('app/OperationsDashboardScreen.tsx');
const dashboardExperience = read('app/dashboard/OperationsDashboardExperience.tsx');
const iconAdapter = read('app/icons/DutySyncIonicons.web.tsx');

const checks: Array<[string, boolean]> = [
  ['premium surface tokens exist', theme.includes("surfaceRaised: '#FFFFFF'") && theme.includes('shadows: {')],
  ['compact portal dimensions exist', theme.includes('sidebarWidth: 244') && theme.includes('controlHeight: 40')],
  ['portal cards use shared premium shadow', primitives.includes('...portalTheme.shadows.card')],
  ['shell uses compact layout tokens', shell.includes('portalTheme.layout.sidebarWidth') && shell.includes('portalTheme.layout.headerHeight')],
  ['dashboard uses the shared premium operations hero', dashboard.includes('<OperationsDashboardHero') && dashboardExperience.includes('OPERATIONS COMMAND') && dashboardExperience.includes('OperationsPulseGraphic')],
  ['dashboard gives portal a responsive hero composition', dashboard.includes('portal={isPortalPresentation}') && dashboardExperience.includes('portal && styles.heroPortal') && dashboardExperience.includes('portal && styles.heroContentRowPortal')],
  ['dashboard compact styles remain presentation-only', dashboard.includes('isPortalPresentation && s.portalSectionCard')],
  ['dashboard removes the duplicate mobile header while preserving stack back navigation in the hero', !dashboard.includes('<AppHeader') && dashboard.includes("showBack={!isPortalPresentation && route?.name === 'Dashboard'}") && dashboardExperience.includes('accessibilityLabel="Go back"')],
  ['no portal scale or css zoom', !/transform\s*:\s*\[?\s*\{\s*scale|\bzoom\s*:/.test([theme, primitives, shell].join('\n'))],
  ['web icons remain inline svg', iconAdapter.includes("'data-dutysync-icon': 'svg'")],
];

for (const [label, passed] of checks) {
  if (!passed) throw new Error(`FAIL: ${label}`);
  console.log(`PASS: ${label}`);
}

console.log(`Portal premium design smoke passed: ${checks.length}/${checks.length}`);
