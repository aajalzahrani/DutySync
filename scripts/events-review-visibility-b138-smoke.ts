import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { selectUnderReviewEvents } from '../app/events/eventFilters';
import { presentationStatusFor } from '../app/events/eventStatus';

const root = path.resolve(__dirname, '..');
const screen = fs.readFileSync(path.join(root, 'app/EventsScreen.tsx'), 'utf8');
const range = { startDate: '2026-12-19', endDate: '2026-12-26' };
const event = (id: string, status: string, date: string) => ({
  id, status, startDate: date, endDate: date, date, eventType: 'absence',
  employeeId: 'synthetic-employee', createdAt: '2026-12-19T07:00:00.000Z',
}) as any;
const loaded = [
  event('operation', 'pending_operation_review', '2026-12-19'),
  event('manager', 'pending_line_manager_approval', '2026-12-20'),
  event('future', 'pending_operation_review', '2026-12-26'),
  event('outside', 'pending_operation_review', '2026-12-27'),
  event('approved', 'approved_schedule_pending_update', '2026-12-20'),
  event('closed', 'operation_closed', '2026-12-20'),
  event('manager', 'pending_line_manager_approval', '2026-12-20'),
];
const rows = selectUnderReviewEvents(loaded, range, { serviceDate: '2026-12-19', shift: 'day' });
assert.deepEqual(new Set(rows.map(row => row.id)), new Set(['operation', 'manager', 'future']));
assert.equal(rows.length, 3, 'duplicate rows must not inflate tracking');
assert.equal(presentationStatusFor(rows.find(row => row.id === 'manager')?.status), 'under_review');
assert.match(screen, /section === 'review'[\s\S]{0,180}selectUnderReviewEvents\(rangeEvents, range, operationalContext\)/);
assert.match(screen, /\{ key: 'review', label: 'Under Review' \}/);
assert.match(screen, /item\.key === 'review' \? !isOwnerOrOperation\(currentRole\) : item\.key !== 'pending' \|\| isOwnerOrOperation\(currentRole\)/);
assert.match(screen, /if \(section === 'pending' && !isPortalPresentation\) return;\s*void loadRangeDataset\(false, 'reset'\)/);
assert.match(screen, /if \(!isOwnerOrOperation\(currentRole\)\) \{\s*clearPendingDataset\(\);/);
assert.match(screen, /actionRequired=\{!session\.isViewAsActive && canTakeEventAction\(/);
console.log('B138 REVIEW VISIBILITY: in-range pending follow-up, future, dedupe, range isolation, action separation and View As presentation PASS');
