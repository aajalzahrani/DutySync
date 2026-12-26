import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

import {
  canCompleteEventFollowUp,
  isActionableEvent,
  nextDecisionStatus,
} from '../app/events/eventWorkflow';
import { eventWorkflowStatusLabel } from '../app/events/eventStatus';

const sickPending = {
  id: 'sick-pending',
  eventType: 'sick_leave',
  status: 'pending_operation_review',
} as any;

const sickAwaitingManager = {
  id: 'sick-manager',
  eventType: 'sick_leave',
  status: 'pending_line_manager_approval',
} as any;

const codeChangePending = {
  id: 'code-pending',
  eventType: 'code_change',
  status: 'pending_operation_review',
} as any;

const earlyClosureReady = {
  id: 'early-closure-ready',
  eventType: 'early_leave',
  status: 'schedule_updated_pending_line_manager_closure',
} as any;

assert.equal(isActionableEvent(sickPending, 'owner'), true);
assert.equal(isActionableEvent(sickPending, 'operation'), true);
assert.equal(isActionableEvent(sickAwaitingManager, 'owner'), false);
assert.equal(isActionableEvent(sickAwaitingManager, 'operation'), false);
assert.equal(isActionableEvent(sickAwaitingManager, 'line_manager'), true);
assert.equal(isActionableEvent(earlyClosureReady, 'line_manager'), false);
assert.equal(canCompleteEventFollowUp(earlyClosureReady, 'line_manager'), true);
assert.equal(canCompleteEventFollowUp(earlyClosureReady, 'operation'), false);

assert.equal(nextDecisionStatus(sickPending, 'owner', 'approve'), 'approved_schedule_pending_update');
assert.equal(nextDecisionStatus(sickPending, 'operation', 'approve'), 'pending_line_manager_approval');
assert.equal(nextDecisionStatus(sickAwaitingManager, 'line_manager', 'approve'), 'line_manager_approved');
assert.equal(nextDecisionStatus(codeChangePending, 'owner', 'approve'), 'approved_schedule_pending_update');
assert.equal(nextDecisionStatus(codeChangePending, 'operation', 'approve'), 'approved_schedule_pending_update');

assert.equal(eventWorkflowStatusLabel('pending_operation_review', true), 'Needs Your Review');
assert.equal(eventWorkflowStatusLabel('pending_operation_review'), 'Awaiting Operation Review');
assert.equal(eventWorkflowStatusLabel('pending_line_manager_approval'), 'Awaiting Line Manager');
assert.equal(eventWorkflowStatusLabel('approved_schedule_pending_update'), 'Approved · Schedule Pending');
assert.equal(eventWorkflowStatusLabel('line_manager_approved'), 'Approved by Line Manager');

const eventsScreen = readFileSync('app/EventsScreen.tsx', 'utf8');
const eventCard = readFileSync('app/events/components/EventCard.tsx', 'utf8');
const eventModal = readFileSync('app/events/components/EventDetailsModal.tsx', 'utf8');
const iosDetails = readFileSync('app/events/components/IosEventDetailsScreen.tsx', 'utf8');

assert.match(eventsScreen, /My Actions/);
assert.doesNotMatch(eventsScreen, /Pending Review \(/);
assert.doesNotMatch(eventsScreen, /Impact Preview|eventWorkflowStatusLabelForType/);
assert.match(eventCard, /eventWorkflowStatusLabelForEvent\(item, actionRequired\)/);
assert.match(eventModal, /<EventDetailHero item=\{item\} actionRequired=\{canReview \|\| canCompleteFollowUp\} \/>/);
assert.match(iosDetails, /<EventDetailHero item=\{item\} actionRequired=\{snapshot\.canReview \|\| snapshot\.canCompleteFollowUp\} \/>/);

console.log('Events review queue workflow smoke passed: 24/24');
