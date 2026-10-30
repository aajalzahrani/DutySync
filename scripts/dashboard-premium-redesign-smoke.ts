import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function read(file: string) {
  return fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
}

function check(label: string, condition: boolean) {
  assert.ok(condition, label);
  console.log(`PASS: ${label}`);
}

function fontSizeFor(source: string, styleName: string) {
  const pattern = new RegExp(`${styleName}:\\s*\\{[^\\n]*fontSize:\\s*(\\d+(?:\\.\\d+)?)`);
  const match = source.match(pattern);
  assert.ok(match, `Missing font-size contract for ${styleName}`);
  return Number(match![1]);
}

const screen = read('app/OperationsDashboardScreen.tsx');
const trainerRepository = fs.readFileSync(path.resolve(process.cwd(), 'app/educationOperations/educationTrainerRepository.ts'), 'utf8');
const traineeAttendanceBackend = fs.readFileSync(path.resolve(process.cwd(), 'functions/traineeAttendance.js'), 'utf8');
const educationWorkspace = fs.readFileSync(path.resolve(process.cwd(), 'app/educatorHub/EducatorHubEducationWorkspace.tsx'), 'utf8');
const experience = read('app/dashboard/OperationsDashboardExperience.tsx');
const supervisors = read('app/dashboard/supervisors/OnDutySupervisorsCard.tsx');

const protectedContractMarkers = [
  'selectCoverageShiftBlock(',
  'scopeDashboardContextForActingSupervisor(',
  'navigateAfterCoverageModalDismiss(',
  'createOperationalShiftEvent({',
  "saveOrienteeManualAssignmentVerified(docId, assignment)",
  'loadStatsFreshness={loadStatsFreshnessRef.current!}',
  '<OfficialScheduleExportModal',
  'actingAllowedEmployeeIds:',
];

for (const marker of protectedContractMarkers) {
  check(`protected dashboard contract remains: ${marker}`, screen.includes(marker));
}

check('premium dashboard experience is split into a presentation-only module', screen.includes("from './dashboard/OperationsDashboardExperience'"));
check('premium experience has no Firebase dependency', !/firebase|firestore|getDoc|getDocs|setDoc|updateDoc|deleteDoc|httpsCallable/i.test(experience));
check('chapter tone styles remain type-separated for View and Text consumers', experience.includes('const iconToneStyle =') && experience.includes('const eyebrowToneStyle =') && !experience.includes('toneStyles['));
check('hero uses the DutySync operations-command identity', experience.includes('OPERATIONS COMMAND') && experience.includes('OperationsPulseGraphic'));
check('hero no longer reports Request or Shift Swap counters', !experience.includes('pendingRequests') && !experience.includes('label="Requests"'));
check('duplicate standalone dashboard header is removed from the operational screen', !screen.includes('<AppHeader') && !screen.includes('AppHeader,'));
check('stack back navigation is preserved inside the premium hero instead of restoring the old header', screen.includes("showBack={!isPortalPresentation && route?.name === 'Dashboard'}") && experience.includes('accessibilityLabel="Go back"') && screen.includes('goBackOrFallback(navigation, APP_HOME_FALLBACK)'));
check('hero only receives truthful current data props', screen.includes('totalActive={totalActive}') && screen.includes('ccCount={currentCcCount}') && screen.includes('gcCount={currentGcCount}') && screen.includes('erCount={currentErCount}') && !screen.includes('pendingRequests='));
check('hero graphic is operational-group specific instead of duplicating Day/Night totals', experience.includes('>CC</Text>') && experience.includes('>GC</Text>') && experience.includes('>ER</Text>') && !experience.includes('dayCount: number') && !experience.includes('nightCount: number'));
check('old unexplained RCA hero label is not present in the new experience', !experience.includes('>RCA<') && !experience.includes("'RCA'"));
check('dashboard information hierarchy is explicit', screen.indexOf('title="Live Operations"') >= 0 && screen.indexOf('title="Planning Ahead"') > screen.indexOf('title="Live Operations"') && screen.indexOf('title="Operational Signals"') > screen.indexOf('title="Planning Ahead"'));
check('coverage remains before on-duty supervisors and weekly planning', screen.indexOf('title="Coverage"') < screen.indexOf('title="On-Duty Supervisors"') && screen.indexOf('title="On-Duty Supervisors"') < screen.indexOf('title="Weekly View"'));
check('core responsive grids remain AdaptiveGrid based', screen.includes('testID="dashboard-live-operations-grid"') && screen.includes('testID="dashboard-clinics-days-grid"') && screen.includes('testID="dashboard-workflow-signals-grid"'));
check('coverage uses a premium adaptive three-column phone canvas', screen.includes('minItemWidth={compact ? 150 : 88}') && screen.includes('maxColumns={compact ? 4 : 3}') && screen.includes('testID="dashboard-coverage-grid"'));
check('coverage identity graphics distinguish CC GC and ER without changing operational status semantics', screen.includes('function coverageTileIdentity') && screen.includes("String(title).startsWith('CC')") && screen.includes("String(title).startsWith('GC')") && screen.includes("String(title).startsWith('ER')") && screen.includes('coverageTileOrb') && screen.includes('coverageTileAccent'));
check('nested coverage tiles stay flat and clean on mobile without Android elevation walls or outlined boxes', screen.includes("style={[s.coverageTile, { backgroundColor: identity.surface }") && screen.includes("borderWidth: 0") && screen.includes("shadowColor: 'transparent'") && screen.includes("shadowOpacity: 0") && screen.includes("elevation: 0") && screen.includes("left: 12, right: 12, top: 0, height: 3"));
check('coverage cards preserve real need and operational content while removing dead space', screen.includes('Hours suggest {required} staff') && screen.includes('Scheduled / Needed') && screen.includes("staffCount ? `${staffCount} names` : 'View names'") && screen.includes('coverageStatusPill'));
check('dashboard scroll keeps keyboard taps usable', screen.includes('keyboardShouldPersistTaps="handled"'));

check('coverage workspace remains full-screen for dense operations', screen.includes('presentationStyle="fullScreen"'));
check('coverage workspace preserves explicit iOS safe-area protection below Dynamic Island and status bar', screen.includes('const modalInsets = useSafeAreaInsets();') && screen.includes('paddingTop: Math.max(modalInsets.top, 20)') && screen.includes('paddingBottom: Math.max(modalInsets.bottom, 0)') && screen.includes("edges={Platform.OS === 'ios' ? [] : ['top', 'bottom']}"));
check('coverage workspace keeps Android native safe-area edges while avoiding duplicate iOS edges', screen.includes("edges={Platform.OS === 'ios' ? [] : ['top', 'bottom']}"));
check('coverage workspace is keyboard-aware on iOS and Android', screen.includes("<KeyboardAvoidingView style={s.staffGridKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>"));
check('stack dashboard bottom padding respects the device safe-area inset', screen.includes("isPortalPresentation ? 30 : Math.max(36, insets.bottom + 16)"));
check('Android modal participates correctly in edge-to-edge system bars', screen.includes("statusBarTranslucent={Platform.OS === 'android'}") && screen.includes("navigationBarTranslucent={Platform.OS === 'android'}"));
check('Android back still uses the protected modal close path', screen.includes('onRequestClose={handleCoverageRequestClose}'));
check('iOS dismiss lifecycle remains available for deferred navigation', screen.includes('onDismiss={handleCoverageModalDismiss}'));
check('coverage tabs expose selected accessibility state', screen.includes('accessibilityRole="tab"') && screen.includes("accessibilityState={{ selected: tab === 'staff' }}") && screen.includes("accessibilityState={{ selected: tab === 'load' }}"));
check('coverage close control has explicit accessibility semantics', screen.includes('accessibilityLabel="Close coverage workspace"'));
check('modal tab touch targets meet the 44pt floor', /modalTab:\s*\{[^\n]*minHeight:\s*44/.test(screen));
check('dashboard retry touch target exceeds the 44pt floor', /dashboardRetryButton:\s*\{[^\n]*minHeight:\s*48/.test(screen));

check('important coverage tile label text meets the readability floor', fontSizeFor(screen, 'tileLabel') >= 12);
check('important coverage status text meets the readability floor', fontSizeFor(screen, 'tileNote') >= 12);
check('weekly operational labels meet the readability floor', fontSizeFor(screen, 'weekMetricLabel') >= 12);
check('acting-supervisor operational status meets the readability floor', fontSizeFor(screen, 'actingHeroStatusText') >= 12);
check('trainer assignment names meet the readability floor', fontSizeFor(screen, 'orienteeBadgeNames') >= 12);
check('on-duty supervisor contact number meets the readability floor', fontSizeFor(supervisors, 'callNumber') >= 12);

check('education coverage uses contextual Preceptor Matches semantics instead of mislabelled Load Stats', screen.includes("const secondaryTabLabel = isEducationTile ? 'Preceptor Matches' : 'Load Stats'") && screen.includes("isEducationTile ? 'Preceptor Matches' : `Load Stats |"));
check('clinics use an adaptive three-column operational grid on phones without stretching the final tile', screen.includes('minItemWidth={compact ? 112 : 86}') && screen.includes('maxColumns={compact ? 4 : 3}') && screen.includes('testID="dashboard-clinic-grid"') && screen.includes('style={s.clinicGridSpacer}'));
check('education three-day operational contract is fully owned by standalone Educator Hub with no dead Dashboard three-day residue', educationWorkspace.includes("const upcomingDateKey = addIsoDateDays(calendar.todayDateKey, 2)") && educationWorkspace.includes("'Upcoming 9D'") && educationWorkspace.includes('testID="educator-hub-education-grid"') && educationWorkspace.includes('export function EducatorHubEducationWorkspace') && !screen.includes('testID="dashboard-education-grid"') && !screen.includes('testID="educator-hub-education-grid"') && !screen.includes('const todayEducationTile') && !screen.includes('const tomorrowEducationTile') && !screen.includes('const upcomingEducationTile') && !screen.includes('function EducationDayTile') && !screen.includes('function buildEducationTile'));
check('standalone Education tile title type includes Upcoming 9D for the third-day card', educationWorkspace.includes("title: 'Today 9D' | 'Tomorrow 9D' | 'Upcoming 9D'"));
check('standalone Education third day reuses one shared three-date operational coverage load', educationWorkspace.includes('loadOperationalCoverageDocsByDates(dates)') && educationWorkspace.includes('selectEducationCoverageForDate') && educationWorkspace.includes('upcomingDateKey') && !educationWorkspace.includes("collection(db, 'educationCalendar')") && !screen.includes('upcomingEducationSelection'));
check('standalone Education three-column cards keep the purpose-built compact visual', educationWorkspace.includes('function EducationDayTile') && educationWorkspace.includes('educationDayTile') && educationWorkspace.includes('educationOrienteePill') && educationWorkspace.includes('educationCodePill') && !screen.includes('function EducationDayTile'));
check('clinic and education staff workspaces use dense three-column cards on normal phones without final-row stretch', screen.includes("const denseStaffGrid = isClinicStaffTile || isEducationStaffTile") && screen.includes("const staffCardColumns = denseStaffGrid ? ((screenWidth < 340 || fontScale > 1.15) ? 2 : 3)") && screen.includes('const denseStaffCardWidth = denseStaffGrid') && screen.includes('s.staffGridCardDense'));
check('education trainer matches use two columns on phones and three on wider surfaces', screen.includes('const trainerMatchColumns = screenWidth >= 560 ? 3 : 2') && screen.includes('s.educationMatchRowTwo') && screen.includes('s.educationMatchRowThree') && screen.includes("educationMatchRowThree: { width: '31.5%'"));
check('clinic modal load metrics use a compact three-column grid and a dedicated status rail', screen.includes('clinicRowKey && s.clinicLoadStatsRow') && screen.includes("clinicLoadStatsRow: { width: '31.5%'") && screen.includes('clinicStatusSummaryRail'));
// The end-user vocabulary was deliberately migrated from Trainer to Preceptor.
// Verify the parsed JSX binding rather than an obsolete byte-exact label.
const ts = require('typescript');
const jsxTree = ts.createSourceFile('OperationsDashboardScreen.tsx', screen, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const preceptorLabels: any[] = [];
function visitMatchLabel(node: any) {
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(jsxTree) === 'Text'
    && node.children.some((child: any) => ts.isJsxText(child) && child.text.includes('Preceptor:'))) preceptorLabels.push(node);
  ts.forEachChild(node, visitMatchLabel);
}
visitMatchLabel(jsxTree);
check('Preceptor match cards preserve the actual row identity binding, target and action after compaction', preceptorLabels.length === 1 && preceptorLabels[0].children.some((child: any) => ts.isJsxExpression(child) && child.expression?.getText(jsxTree) === 'row.trainerName') && screen.includes('Target: {row.targetAreaLabel} {row.targetShiftLabel}') && screen.includes('s.educationTrainerActionButton'));
check('trainer picker uses full-width premium rows instead of centered tiles', screen.includes('style={[s.trainerCandidateRow, trainerDisabled && s.actionButtonDisabled]}') && screen.includes("trainerCandidateRow: { width: '100%'"));
check('quick code selector explicitly teaches horizontal discovery without changing code options', screen.includes('Swipe for more') && screen.includes('quickCodeChangeTargets.length > 3'));
check('clinic explicit zero remains a real target while missing need shows no false percent', screen.includes('const hasStaffingTarget = target !== null') && screen.includes("const coverageNote = !hasStaffingTarget ? 'Need not available'") && screen.includes("pct === null ? '—' : `${pct}%`"));
check('dashboard request and swap reporting surfaces are completely removed', !screen.includes('requestSignalRail') && !screen.includes('dashboard-request-grid') && !screen.includes('requestsSnapshot') && !screen.includes('loadLiveRequestsSnapshot') && !screen.includes("collection(db, 'requests')") && !screen.includes("collection(db, 'swaps')"));
check('coverage staff names and metadata remain readable after modal compaction', fontSizeFor(screen, 'staffGridName') >= 14.5 && fontSizeFor(screen, 'staffGridMeta') >= 12.5 && fontSizeFor(screen, 'staffGridArea') >= 12);
check('hero refresh rail uses compact ready copy to prevent mobile truncation', screen.includes("nextRefreshLabel={canRefresh ? 'Ready' : undefined}"));

check('primary dashboard card surfaces remove Android black-edge elevation', screen.includes("sectionCard: { marginBottom: 14") && screen.includes("sectionCard: { marginBottom: 14, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 0") && screen.includes("weekItem: { width: 126, minHeight: 126") && screen.includes("clinicTile: { width: '100%', minWidth: 0, minHeight: 132") && screen.includes("clinicTileDense: { minHeight: 122") && screen.includes("scheduleStatusCard: { marginBottom: 14") && supervisors.includes('elevation: 0'));
check('planning cards use soft identity surfaces instead of nested outlined boxes', screen.includes('function clinicTileIdentity') && screen.includes('clinicStatusPill') && screen.includes('onCallChipTop') && screen.includes('onCallIcon'));
check('coverage workspace staff cards are compact identity-first cards with all operational content preserved', screen.includes('staffIdentityRow') && screen.includes('staffIdentityCopy') && screen.includes('staffMetaRail') && screen.includes('staffActionRail') && screen.includes("minHeight: 108") && screen.includes('memberOrientees.map'));
check('modal operational surfaces are borderless and compact without shrinking interaction semantics', screen.includes("modalTabs: { flexDirection: 'row', gap: 4") && screen.includes("staffGridCard: {") && screen.includes("staffGridCardDense: { minHeight: 116") && screen.includes("trainerCandidateRow: { width: '100%', minHeight: 70") && screen.includes("educationMatchRow: { width: '48%', minWidth: 0") && screen.includes("actionSheet: { width: '100%', maxWidth: 520") && screen.includes('elevation: 0'));
check('quick code and exceptional dashboard cards do not fall back to default PremiumCard elevation', screen.includes('<PremiumCard style={s.quickCodeInfoCard}>') && screen.includes("quickCodeInfoCard: { marginBottom: 10") && screen.includes("actingGateCard: {") && screen.includes("dashboardErrorCard: { alignItems: 'center'") && screen.includes("portalHero: {") && !screen.includes("portalSectionCard: { borderRadius: 14, padding: 14, marginBottom: 12, shadowOpacity: 0.05"));
check('trainer actions remain discoverable with hitSlop after visual compaction', screen.includes('style={[s.trainerActionButton') && screen.includes('hitSlop={HIT_SLOP_8}'));

check('on-call empty state is role-neutral and human-readable', screen.includes('No on-call schedule available') && screen.includes('has not been published to the dashboard'));
check('new dashboard files contain no mojibake middle-dot artifact', !screen.includes('Â') && !experience.includes('Â') && !supervisors.includes('Â'));
check('official export remains role-gated by the existing contract', screen.includes('canExportOfficialSchedule &&'));
check('dashboard ad placement remains unchanged', screen.includes('<DutySyncAdBanner placement="dashboard" />'));
check('supervisor phone action remains visually coral-coded without a heavy outlined card', supervisors.includes("backgroundColor: '#FFF0EC'") && supervisors.includes('accessibilityRole="button"'));

console.log('Dashboard premium redesign smoke passed.');

check('manual trainer save requires the authoritative callable assignment response before showing success',
  screen.includes('saveOrienteeManualAssignmentVerified(docId, assignment)')
    && trainerRepository.includes("httpsCallable(cloudFunctions, 'traineeAttendanceApi')")
    && trainerRepository.includes("action: 'save_manual_assignment'")
    && trainerRepository.includes('const persisted = result?.data?.assignment')
    && trainerRepository.includes("trainer-assignment/readback-missing")
    && traineeAttendanceBackend.includes('if (action === "save_manual_assignment") return handleAssignmentSave(payload, currentActor)')
    && traineeAttendanceBackend.includes('transaction.set(ref, record, { merge: false })')
    && traineeAttendanceBackend.includes('return { idempotent: false, assignment: { id: ref.id, ...record } }')
);
check('saturated date-wide manual assignment reads recover canonical current-tile documents without changing the normal path',
  trainerRepository.includes("where('date', '==', date), limit(200)")
    && trainerRepository.includes('if (!tile || snap.size < 200) return assignments;')
    && trainerRepository.includes('getRelevantEducationOrienteesForTile(tile)')
    && trainerRepository.includes("getDoc(doc(db, 'orienteeManualAssignments', item.docId))")
);
