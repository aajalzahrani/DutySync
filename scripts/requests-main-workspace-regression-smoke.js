const fs = require('fs');
const path = require('path');

const root = process.cwd();
const file = path.join(root, 'app', 'RequestsScreen.tsx');
if (!fs.existsSync(file)) throw new Error(`Missing ${file}`);
const source = fs.readFileSync(file, 'utf8');

let assertions = 0;
function ok(condition, message) {
  assertions += 1;
  if (!condition) throw new Error(`FAIL ${assertions}: ${message}`);
}
function has(text, message) { ok(source.includes(text), message); }
function lacks(text, message) { ok(!source.includes(text), message); }
function matches(regex, message) { ok(regex.test(source), message); }

// Premium Requests workspace presentation.
has("import { LinearGradient } from 'expo-linear-gradient';", 'uses the existing Expo gradient dependency');
has('function RequestsWorkspaceHero', 'premium Requests hero exists');
has('REQUEST WORKSPACE', 'Requests hero kicker exists');
has('<Text style={s.heroTitle}>Requests</Text>', 'Requests hero title exists');
has('function RequestsHeroVisual', 'layered hero graphic exists');
has('heroCalendarGrid', 'hero calendar artwork exists');
has('heroSyncNode', 'hero exchange artwork exists');
has('heroCategoryRail', 'hero category rail exists');
has('QUICK REQUEST', 'quick request section exists');
has('Choose a Request', 'quick request heading exists');
has('kind="vacation"', 'Vacation visual launcher exists');
has('kind="swap"', 'Shift Swap visual launcher exists');
has('kind="daysOff"', 'Days Off visual launcher exists');
has('typeGrid', 'request launchers use compact grid');
lacks('typeScroll', 'large horizontal request-card rail is removed');
has('Swap Inbox', 'Swap Inbox entry remains available');
has('Sent & received shift swaps', 'Swap Inbox copy is concise');
has('REQUEST STREAM', 'request stream section exists');
has('listCountPill', 'compact request count is present');
has('requestCard: { padding: 13', 'request cards remain compact');
has('compactFact', 'request metadata uses compact facts');
has('View Details', 'details action remains available');

// Customer-facing English.
has("const FILTERS = ['All', 'Vacation Requests', 'Swap Requests', 'Days Off Requests'];", 'Days Off filter uses polished casing');
lacks('Days OFF', 'legacy Days OFF casing is not exposed');
has("if (value.includes('off')) return 'Days Off Request';", 'Days Off display label is polished');
matches(/where\('status', '==', 'pending_supervisor'\)/, 'internal swap approval status remains query-only');

// Navigation contracts are preserved.
has("navigation.navigate('NewRequest', { user, requestType: 'vacation' })", 'Vacation navigation contract is unchanged');
has("navigation.navigate('SwapRequest', { user })", 'Shift Swap navigation contract is unchanged');
has("navigation.navigate('NewRequest', { user, requestType: 'days_off' })", 'Days Off navigation contract is unchanged');
has("navigation.navigate('SwapInbox', { user })", 'Swap Inbox navigation contract is unchanged');
has("navigation.navigate('RequestDetails', { user, request: item })", 'Request Details navigation contract is unchanged');

// Request data and role scope contracts are preserved.
has("const ACTIVE_REQUEST_STATUSES = ['Pending', 'Pending Employee Response', 'Pending Operation Approval'];", 'active request statuses are unchanged');
has("if (normalizedRole === 'line_manager')", 'line manager scope branch remains');
has('loadManagedEmployeeIds(user, true)', 'line manager two-level managed scope remains');
has("collection(db, 'requests')", 'requests collection remains');
has("where('employeeId', '==', user?.employeeId || '')", 'employee request query remains scoped to employee');
has("where('status', '==', status)", 'management active status query remains');
has("collection(db, 'swaps')", 'swap approvals collection remains');
has("where('status', '==', 'pending_supervisor')", 'swap approval query status remains unchanged');

// Mutation and notification contracts are preserved.
has("import { addDoc, updateDoc } from './viewAs/guardedFirestore';", 'View As guarded Firestore writes remain');
has("await updateDoc(doc(db, 'requests', item.id), updates);", 'ordinary request decision write remains');
has("collection(db, 'notifications')", 'request decision notification write remains');
has('buildClientNotificationDocument', 'notification document builder remains');
has('finalizeSwapDecision(item.id, decision, verificationStatus)', 'swap approval continues through canonical decision service');
lacks("updateDoc(doc(db, 'employeeRosters'", 'Requests screen does not directly mutate rosters');

// Permission contracts are preserved.
has("const canDecideRequests = sessionAllowsManagement && ['owner', 'operation', 'operations', 'ops'].includes(requestRoleKey);", 'decision permission remains Owner/Operation only');
has('const management = sessionAllowsManagement && isManagementRole(user?.role);', 'management visibility contract remains');
has('{canDecideRequests && (', 'approvals tab remains permission gated');
has("if (!canDecideRequests) {", 'swap approval mutation remains permission guarded');

// Existing connected surfaces remain.
has('<DutySyncAdBanner placement="requestsMain" />', 'Requests ad placement remains');
has("useAppSession()", 'session architecture remains');
has("verificationStatus", 'verified management session architecture remains');
has("isPortalPresentation", 'web portal presentation path remains');

// Avoid accidental schema cleanup / renaming.
has("requestType: String(raw?.requestType || raw?.type", 'requestType/type compatibility remains');
has("raw?.startDate || raw?.from", 'startDate/from compatibility remains');
has("raw?.endDate || raw?.to", 'endDate/to compatibility remains');
has("raw?.notes || raw?.note || raw?.reason || raw?.message", 'notes aliases remain');

console.log(`PASS: Requests main workspace regression smoke (${assertions} assertions).`);
