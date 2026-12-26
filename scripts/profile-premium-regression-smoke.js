'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8').replace(/\r\n/g, '\n');

const profile = read('app/ProfileScreen.tsx');
const visuals = read('app/profile/ProfilePremiumVisuals.tsx');
const profileDetail = read('app/ProfileGroupDetailScreen.tsx');
const viewAsSheet = read('app/viewAs/ViewAsSheet.tsx');

let assertions = 0;
function check(condition, message) {
  assertions += 1;
  assert.ok(condition, message);
  console.log(`PASS: ${message}`);
}

function groupBlock(key) {
  const marker = `key: '${key}'`;
  const start = profile.indexOf(marker);
  check(start >= 0, `Profile group exists: ${key}`);
  const next = profile.indexOf("key: '", start + marker.length);
  return profile.slice(start, next >= 0 ? next : profile.length);
}

// Identity/session contract: Profile still renders the viewer identity first and never
// replaces the authenticated-session architecture with its own data source.
check(profile.includes('session.viewerUser || session.currentUser || route?.params?.user || {}'), 'Profile identity still prioritizes viewerUser, then currentUser.');
check(profile.includes("verificationStatus === 'verified'"), 'Management surfaces remain verification-gated.');
check(profile.includes("['owner', 'operation'].includes(normalizedRole)"), 'Owner/Operation access gate is unchanged.');
check(profile.includes("visible: session.canUseViewAs && !session.isViewAsActive"), 'View As entry remains restricted to eligible real-owner sessions.');
check(/key:\s*'security'[\s\S]*?visible:\s*!demo\s*&&\s*!session\.isViewAsActive/.test(profile), 'Security remains hidden in Demo and View As.');
check(profile.includes('canViewStaffPersonnelFiles(user?.role)'), 'Personnel management visibility still uses the existing capability helper.');
check(profile.includes('canSeeEducationalManagementEntry(user?.role)'), 'Education visibility still uses canonical governance.');

// Navigation/business behavior: visual changes must not reroute existing workflows.
check(profile.includes("navigation.navigate('ProfileGroupDetail', { groupKey: group.key, user })"), 'Generic Profile groups still route to ProfileGroupDetail.');
check(profile.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'profile' })"), 'Education preserves Profile entrySource routing.');
check(profile.includes("navigation.navigate('ScheduleBuilder', { user })"), 'Schedule Builder route remains unchanged.');
check(profile.includes("import TimeBalanceEntryCard from './timeBalance/TimeBalanceEntryCard';"), 'Current Time Balance Profile entry remains imported.');
check(profile.includes('<TimeBalanceEntryCard'), 'Current Time Balance Profile card remains rendered.');
check(profile.includes("navigation.navigate('TimeBalance', { user })"), 'Time Balance route remains unchanged by responsive polish.');
check(profile.includes('setViewAsOpen(true)'), 'View As still opens the dedicated sheet.');
check(profile.includes('session.resetExecutiveShowcaseData : demoMode.resetDemoData'), 'Demo/Showcase reset behavior is preserved.');
check(profile.includes('signOutSafely({ force: true })'), 'Assigned Showcase can still force a clean sign-out.');
check(profile.includes("Alert.alert('Executive Showcase is active'"), 'Owner Showcase sign-out protection remains present.');
check(profile.includes("Alert.alert('View As is read-only'"), 'View As sign-out protection remains present.');

// Notification contracts touched by Profile navigation must remain intact even when the
// broad notification suite has a known stale Home Premium source-string assertion.
const notifications = groupBlock('notifications');
check(notifications.includes("visible: true"), 'Personal Notifications remains available to every Profile role.');
check(notifications.includes("icon: 'notifications-outline'"), 'Notifications entry keeps its canonical semantic identity.');
check(profileDetail.includes('useNotificationCenter()'), 'Notification detail continues to use the shared NotificationProvider state.');
check(profileDetail.includes("Linking.openSettings()"), 'Denied notification permission still exposes native Open Settings recovery.');
check(profileDetail.includes("Exit View As before changing your real DutySync account."), 'Notification/account mutation safety remains tied to the real account in View As.');

// Pulse stays embedded and uses the existing content/data layer.
check(profile.includes("profileView === 'pulse'"), 'Profile still exposes Pulse mode.');
check(profile.includes('<OperationsPulseContent'), 'Profile continues to embed OperationsPulseContent.');
check(profile.includes('contentBottomPadding={getTabScreenContentBottomPadding'), 'Embedded Pulse preserves shared tab-safe bottom padding.');

// Premium visual architecture is local to Profile and responsive.
check(!profile.includes('AppHeader'), 'Duplicate generic AppHeader is removed from the Profile surface.');
check(profile.includes('<ProfileIdentityOrbitGraphic'), 'Profile hero uses a dedicated work-identity graphic.');
check(profile.includes('<ProfileInstrumentGraphic'), 'Profile tools use dedicated semantic mini-graphics.');
check(profile.includes('minItemWidth={148} maxColumns={phoneTileRhythm ? 2 : 3}'), 'Personal/workspace instruments protect readable phone widths while retaining three columns on wide canvases.');
check(profile.includes('const phoneTileRhythm = width < 600 || fontScale > 1.12;'), 'Profile switches phone and high-Font-Scale instruments to a two-column maximum.');
check(profile.includes('const singleColumnTileRhythm = profileTileColumns === 1;'), 'Profile derives a true one-column rhythm from the shared responsive contract.');
check(profile.includes('const wide = singleColumnTileRhythm || (phoneTileRhythm'), 'Odd phone rows become wide feature instruments instead of narrow orphan cards.');
check(profile.includes('numberOfLines={wide ? 2 : 3}'), 'Instrument subtitles gain readable wrapping without forcing narrow two-line truncation.');
check(!profile.includes('<Text style={s.instrumentTitle} numberOfLines={2}>'), 'Decision-critical instrument titles are no longer hard-truncated to two lines.');
check(profile.includes('getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true }) + 28'), 'Profile adds explicit clearance above the floating tab bar.');
check(profile.includes('<AdaptiveGrid minItemWidth={144} maxColumns={2}'), 'Administrative tools use a readable adaptive 2/1 layout.');
check(profile.includes('useWindowDimensions()'), 'Profile responds to viewport width and Font Scale.');
check(profile.includes('maxWidth: 980'), 'Profile uses a bounded tablet canvas instead of uncontrolled full-width cards.');
check(profile.includes('accessibilityRole="button"'), 'Profile interactive instruments expose button semantics.');
check(profile.includes('accessibilityRole="tab"'), 'Profile/Pulse controls expose tab semantics.');
check(profile.includes('minHeight: 44'), 'Profile tab controls preserve a 44pt target floor.');
check(profile.includes('minHeight: 56'), 'Logout remains a comfortably sized touch target.');

// No visual work is allowed to introduce a new data path.
for (const source of [profile, visuals]) {
  check(!source.includes('firebase/firestore'), 'Profile premium surface introduces no direct Firestore import.');
  check(!source.includes('firebase/functions'), 'Profile premium surface introduces no direct Functions import.');
  for (const api of ['getDoc(', 'getDocs(', 'onSnapshot(', 'setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(', 'httpsCallable(']) {
    check(!source.includes(api), `Profile premium surface introduces no ${api} data operation.`);
  }
}

// The hero must not manufacture product metrics or account-scoring semantics.
for (const forbidden of ['profile completeness', 'performance score', 'productivity score', 'employee rating', 'compliance score']) {
  check(!profile.toLowerCase().includes(forbidden), `Profile does not invent ${forbidden}.`);
}

// App version belongs to About, not the identity hero.
const about = groupBlock('about');
check(about.includes('Application.nativeApplicationVersion'), 'About retains the real application version.');
const heroStart = profile.indexOf('function renderIdentityHero()');
const heroEnd = profile.indexOf("if (profileView === 'pulse'", heroStart);
const hero = profile.slice(heroStart, heroEnd);
check(!hero.includes('nativeApplicationVersion'), 'Identity hero no longer duplicates app version.');

// Confirm visibility blocks still carry their original permission semantics.
check(groupBlock('management').includes('visible: canViewManagement && !showcase'), 'Management visibility contract is unchanged.');
check(groupBlock('operation').includes('visible: ownerOrOperation'), 'Operations visibility contract is unchanged.');
check(groupBlock('owner').includes('visible: ownerOnly'), 'Owner Space remains Owner-only.');
check(groupBlock('education').includes('visible: canViewEducationManagement'), 'Education visibility contract is unchanged.');



// Profile drill-down surfaces are now part of the same premium design language,
// while keeping their existing routes, security boundaries, reads, and writes.
check(profileDetail.includes("import { LinearGradient } from 'expo-linear-gradient';"), 'Profile detail uses a premium gradient shell.');
check(profileDetail.includes('<ProfileDetailHeroGraphic'), 'Profile detail uses semantic custom graphics.');
check(profileDetail.includes("maxWidth: 940"), 'Profile detail uses a bounded tablet canvas.');
check(profileDetail.includes('accessibilityLabel={`Back from ${groupMeta.title}`}'), 'Profile detail Back control has an explicit accessible label.');
check(profileDetail.includes('Account actions stay with your real account'), 'View As no longer presents destructive account actions as if they belong to the viewed employee.');
check(profileDetail.includes("testID=\"my-profile-delete-account\""), 'Real-account Delete Account action remains present.');
check(profileDetail.includes("'Delete Account?'"), 'Delete Account first confirmation is preserved.');
check(profileDetail.includes("'Permanently Delete Account?'"), 'Delete Account second confirmation is preserved.');
check(profileDetail.includes('requestPermanentAccountDeletion()'), 'Delete Account still uses the existing account deletion service.');
check(profileDetail.includes("getDoc(doc(db, 'settings', 'personnelFile'))"), 'Personnel File controls keep the existing settings read.');
check(profileDetail.includes("httpsCallable(cloudFunctions, 'personnelFileControlApi')"), 'Personnel File controls keep their UI while sensitive settings writes move to server authority.');
check(!profileDetail.includes("setDoc(doc(db, 'settings', 'personnelFile')"), 'Personnel File controls no longer write sensitive settings directly.');
check(profileDetail.includes('personnelFileControlsError'), 'Personnel File read failure is explicit instead of rendering success-looking defaults.');
check(profileDetail.includes("httpsCallable(cloudFunctions, 'previewBroadcastRecipients')"), 'Broadcast keeps the existing verified recipient preview Function.');
check(profileDetail.includes("httpsCallable(cloudFunctions, 'sendBroadcastNotification')"), 'Broadcast keeps the existing send Function.');
check(profileDetail.includes('broadcastPreviewVerified'), 'Broadcast Send remains locked behind verified preview.');
check(profileDetail.includes('broadcastPreviewInFlight.get(previewKey)'), 'Broadcast preview remains account-and-scope keyed single-flight.');
check(profileDetail.includes('currentAuthUser.getIdToken()'), 'Broadcast preview still obtains the current Firebase ID token.');
check(profileDetail.includes('targetScope: broadcastTargetScope, idToken'), 'Broadcast preview preserves the callable payload plus existing auth fallback token.');
check(profileDetail.includes('disabled={broadcasting || !broadcastPreviewVerified}'), 'A stale cached Broadcast preview still cannot authorize sending.');
for (const scope of ["'all'", "'supervisor'", "'line_manager'", "'operation'"]) {
  check(profileDetail.includes(scope), `Current Broadcast scope remains present: ${scope}.`);
}
check(profileDetail.includes("navigation.navigate('StaffDirectory', { user })"), 'Staff Directory route is preserved.');
check(profileDetail.includes("navigation.navigate('OrienteeDirectory', { user })"), 'Orientee Directory route is preserved.');
check(profileDetail.includes("navigation.navigate('EmployeeManagement', { user })"), 'Employee Management route is preserved.');
check(profileDetail.includes("navigation.navigate('StaffScheduleLookup', { user })"), 'Staff Schedule Lookup route is preserved.');
check(profileDetail.includes("navigation.navigate('StaffPersonnelFileLookupScreen', { user })"), 'Staff Personnel Files route is preserved.');
check(profileDetail.includes("navigation.navigate('OperationsPortal', { module: 'dashboard' })"), 'Operations Portal route is preserved.');
check(profileDetail.includes('setRosterModal(true)'), 'Roster Import still opens from the existing Operation action.');
check(profileDetail.includes('<RosterImport visible={rosterModal}'), 'Roster Import component remains the existing implementation.');
check(profileDetail.includes("navigation.navigate('ExecutiveShowcaseControl')"), 'Executive Showcase route is preserved.');
check(profileDetail.includes("navigation.navigate('OwnerPasswordReset', { user })"), 'Owner password reset route is preserved.');

// View As v2 intentionally broadens only the employee-directory read scope so the
// Owner can find every employee document, but preserves preview eligibility and read-only safety.
check(viewAsSheet.includes("onSnapshot(collection(db, 'employees')"), 'View As reads the complete employees collection for search visibility.');
check(!viewAsSheet.includes("where('isActive', '==', true)"), 'View As no longer hides Firestore records behind the isActive query filter.');
check(viewAsSheet.includes('staffProfile?.displayName'), 'View As search includes imported Staff names.');
check(viewAsSheet.includes('orienteeProfileSummary?.displayName'), 'View As search includes imported Orientee names.');
check(viewAsSheet.includes('orienteeProfileSummary?.kfmcEmail'), 'View As search includes imported Orientee email identity.');
check(viewAsSheet.includes('staffProfile?.homeGroup'), 'View As search includes imported Staff group identity.');
check(!viewAsSheet.includes('slice(0, 30)'), 'View As no longer hides matching users after the first 30 results.');
check(viewAsSheet.includes('evaluateEffectiveEmployeeAccess(employee).allowed'), 'View As still requires effective access before employee preview activation.');
check(viewAsSheet.includes('disabled={!access.allowed}'), 'Inactive or ineligible employee records remain visible but cannot be previewed.');
check(viewAsSheet.includes('View As employee listener error:'), 'View As distinguishes directory load failure from an empty result.');
check(viewAsSheet.includes('All matching records shown'), 'View As clearly communicates that local search results are not truncated.');
check(viewAsSheet.includes('employeeDocumentId: employeeDoc.id'), 'View As keeps the real Firestore document ID.');
check(viewAsSheet.includes('session.startViewAsEmployee({'), 'View As activation still flows through AppSessionContext.');
for (const api of ['setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(', 'httpsCallable(']) {
  check(!viewAsSheet.includes(api), `View As search introduces no ${api} mutation or Function operation.`);
}

console.log(`\nPROFILE PREMIUM REGRESSION: PASS (${assertions} assertions)`);
