'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks += 1; };

const shiftMutation = read('functions/shiftEventMutation.js');
const timeBalance = read('functions/timeBalance.js');
const timeBalanceScreen = read('app/TimeBalanceScreen.tsx');
const eventScreen = read('app/EventsScreen.tsx');
const eventTypes = read('app/events/eventTypes.ts');
const eventDetail = read('app/events/components/EventDetailExperience.tsx');
const sessionStore = read('app/timeBalance/coverageEventLinkSession.ts');
const index = read('functions/index.js');
const roster = read('app/useRoster.ts');
const rosterCalendar = read('app/useRosterCalendar.ts');
const officialExport = read('app/officialScheduleExport.ts');
const operationsDashboard = read('app/OperationsDashboardScreen.tsx');
const coverageSelectors = read('app/dashboard/coverage/coverageSelectors.ts');
const operationsPulse = read('functions/operationsPulseReadModel.js');
const educatorHub = read('functions/educatorHub.js');
const educatorSummative = read('functions/educatorSummative.js');
const home = read('app/HomeScreen.tsx');
const profile = read('app/ProfileScreen.tsx');

ok(timeBalance.includes('ACTIVE_EVENT_STATUSES,') && timeBalance.includes('require("./shiftEventMutation")'), 'Time Balance consumes the canonical Shift Event active-status contract');
ok(!/const ACTIVE_EVENT_STATUSES\s*=\s*new Set/.test(timeBalance), 'Time Balance no longer maintains a divergent local active-status set');
const crossSystemStatuses = [
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
];
for (const status of crossSystemStatuses) {
  ok(shiftMutation.includes(`"${status}"`), `canonical active status includes ${status}`);
  for (const [surface, source] of [
    ['Roster', roster],
    ['Calendar', rosterCalendar],
    ['Official Export', officialExport],
    ['Dashboard', operationsDashboard],
    ['Dashboard Coverage', coverageSelectors],
    ['Operations Pulse', operationsPulse],
    ['Educator Hub', educatorHub],
    // Summative consumes the shared protected-lock duty projection; its old
    // unreferenced local status array was not part of the execution path.
    ['Educator Summative shared duty projection', educatorHub],
  ]) {
    ok(source.includes(`'${status}'`) || source.includes(`"${status}"`), `${surface} recognizes ${status}`);
  }
}

ok(educatorSummative.includes('applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId)'), 'Summative uses the canonical protected-lock duty projection, not a private status array');

ok(shiftMutation.includes('TIME_BALANCE_COVERAGE_SOURCE = "time_balance_coverage"'), 'Coverage automation is scoped to the explicit Time Balance handoff source');
ok(shiftMutation.includes('coverageClaimId') && shiftMutation.includes('coverageOpportunityId'), 'Coverage Event linkage retains Claim and Opportunity identities');
ok(shiftMutation.includes('assertCoverageEventMatchesClaim'), 'server revalidates linked employee, period, Event type, and hours');
ok(shiftMutation.includes('transaction.get(claimRef)') && shiftMutation.includes('transaction.get(opportunityRef)'), 'linked Event transaction re-reads Claim and Opportunity before writes');
ok(shiftMutation.includes('status: "schedule_updated_pending_operation_closure"') && shiftMutation.includes('requiresOperationApproval: false'), 'approved Coverage skips duplicate Event approval only after server validation');
ok(shiftMutation.includes('scheduleStatus: COVERAGE_LINK_SCHEDULE_STATUS') && shiftMutation.includes('linkedEventId: eventRef.id'), 'Event Save confirms and links Coverage in the same atomic transaction');
ok(shiftMutation.includes('scheduleStatus: "pending_event"') && shiftMutation.includes('scheduleUnlinkedAt: serverTimestamp'), 'Event cancellation atomically restores Coverage to Event-required state');
ok(shiftMutation.includes('claimStatus === "completed"'), 'completed Coverage cannot be invalidated through Event cancellation/amendment');
ok(shiftMutation.includes('plannedTransactionWrites') && shiftMutation.includes('(coverageLinkContext ? 1 : 0)'), 'transaction write budget accounts for the linked Claim write');

ok(timeBalance.includes('linkedEventId: clean(raw.linkedEventId, 200)'), 'Time Balance response exposes linked Event identity');
ok(timeBalance.includes('scheduleConfirmationSource: clean(raw.scheduleConfirmationSource, 80)'), 'Time Balance response exposes how schedule placement was confirmed');
ok(timeBalance.includes('Cancel the linked Shift Event before cancelling this coverage.'), 'Coverage cancellation refuses to orphan an active linked Event');

ok(eventTypes.includes('coverageLinkMode?: string') && eventTypes.includes('scheduleLinkedAt?: any'), 'client Event model exposes visible automation metadata');
ok(eventDetail.includes("label: 'Coverage Approved'") && eventDetail.includes("label: 'Schedule Linked'"), 'linked Coverage Events have a concise dedicated workflow presentation');
const eventStatus = read('app/events/eventStatus.ts');
ok(eventStatus.includes("if (linkedCoverage && status === 'schedule_updated_pending_operation_closure') return 'Active'"), 'linked Coverage Event uses the current concise active label without exposing closure internals');
ok(eventDetail.includes('Schedule linked') && eventDetail.includes("scheduleLinkedByName || 'DutySync'"), 'automatic linkage is visible in Event Activity with DutySync attribution');
ok(timeBalanceScreen.includes("return 'Scheduled · Event linked'"), 'Time Balance visibly distinguishes Event-backed schedule placement');
ok(!timeBalanceScreen.includes('confirmCoverageSchedulePlacement') && !timeBalanceScreen.includes('markCoverageScheduled'), 'new Coverage UI has one schedule path: create the validated linked Event');
ok(eventScreen.includes('publishCoverageEventLinkResult') && eventScreen.includes("navigation?.goBack?.()"), 'successful Coverage Event returns to the originating Time Balance flow');
ok(sessionStore.includes('consumeCoverageEventLinkResult') && timeBalanceScreen.includes('consumeCoverageEventLinkResult'), 'same-session UI sync uses memory instead of an extra Firestore/Function read');
ok(!/firebase|firestore|httpsCallable|onSnapshot|getDoc\(|getDocs\(/.test(sessionStore), 'same-session linkage store has no Firebase/network dependency');
ok(home.includes("TimeBalanceEntryCard") && profile.includes("TimeBalanceEntryCard"), 'Home and Profile keep the existing Time Balance entry surface');

ok(index.includes('processDueEventLifecycle') && index.includes('.schedule("10 7,10,19 * * *")'), 'Wave 2 explicitly enables the existing visible Event lifecycle scheduler after Wave 1');
ok(!shiftMutation.includes('setInterval(') && !shiftMutation.includes('setTimeout('), 'server Event automation adds no polling/timer behavior');

console.log(`events-automation-wave1-smoke: ${checks} assertions passed`);
