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
has("orderBy('updatedAt', 'desc'), limit(100)", 'Swap Center reads the existing recent swap stream used by Operation history');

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
has("item.status === 'pending_supervisor'", 'actionability remains derived from the canonical server status');

// Mutation and notification contracts are preserved.
has("import { mutateTrustedWorkflow, workflowVersion } from './notifications/trustedWorkflowService';", 'trusted ID-token Callable service is the sole request-decision writer');
has("await mutateTrustedWorkflow(session.authUid, {action:status === 'Approved' ? 'request.approve' : 'request.reject'", 'request decisions are delegated to protected server transaction');
has('...workflowVersion(item)', 'request decisions enforce a stable optimistic revision');
lacks("import { addDoc, updateDoc } from './viewAs/guardedFirestore';", 'legacy guardedFirestore request mutation is removed');
lacks("await updateDoc(doc(db, 'requests', item.id), updates);", 'no separate client-side request decision write');
lacks("collection(db, 'notifications')", 'request decisions do not directly create notifications');
lacks('buildClientNotificationDocument', 'request writer cannot supply an unverified UID notification');
const trustedSource=fs.readFileSync(path.join(root,'app','notifications','trustedWorkflowService.ts'),'utf8');
ok(trustedSource.includes('httpsCallable') && trustedSource.includes('r3MutateClientWorkflow'), 'client service targets the single trusted callable');
ok(trustedSource.includes('View As') || trustedSource.includes('viewAs') || trustedSource.includes('isViewAs'), 'trusted service protects View As mutation');
has('finalizeSwapDecision(item.id, decision, verificationStatus, reasonCode, reasonNote)', 'swap approval continues through canonical decision service with a friendly rejection reason');
lacks("updateDoc(doc(db, 'swaps'", 'Requests screen never directly updates a swap document');
lacks("updateDoc(doc(db, 'employeeRosters'", 'Requests screen does not directly mutate rosters');

// Permission contracts are preserved.
has("const canDecideRequests = sessionAllowsManagement && ['owner', 'operation', 'operations', 'ops'].includes(requestRoleKey);", 'decision permission remains Owner/Operation only');
has('const management = sessionAllowsManagement && isManagementRole(user?.role);', 'management visibility contract remains');
has('{canDecideRequests && (', 'approvals tab remains permission gated');
has("if (!canDecideRequests) {", 'swap approval mutation remains permission guarded');


// Operation / Owner Swap Center contract.
has('Requests at a glance', 'Swap Center presents one clear Operation decision workspace');
has('label="Needs Action"', 'Swap Center has an actionable quick view');
has('label="Waiting"', 'Swap Center has a waiting quick view');
has('label="Completed"', 'Swap Center has a completed quick view');
has('Show the requests you need', 'Swap Center has a dedicated visual filter panel');
has('All Types', 'Swap Center separates request type filters');
has('All Shapes', 'Swap Center separates Single and Linked shape filters');
has('Any Approval', 'Swap Center separates approval method filters');
has('Any Result', 'Swap Center separates result filters');
has("requestShape: 'single' | 'linked'", 'Swap Center understands Single and Linked requests');
has('LinkedCommandCanvas', 'Linked Swap renders as one graphical card');
has('swapReviewPresentation(item)', 'Operation review reason comes from the shared friendly reason mapping');
has('canonicalSwapTimeline(item.timeline || [])', 'Swap Center canonicalizes duplicate timeline events for display');
lacks('Raw audit data remains unchanged.', 'customer-facing Swap Center does not expose technical audit copy');
has("if (swapBusyId) return;", 'swap decision UI has repeat-tap protection');
has("if (item.status !== 'pending_supervisor')", 'swap actions refuse stale non-actionable state before callable invocation');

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
