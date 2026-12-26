import {
  buildLoadStatsSavePayload,
  projectLoadStatsFormValues,
  normalizeLoadStatsSummary,
  LOAD_STATS_SUBMISSION_STATUS_COMPLETE,
  LOAD_STATS_SUBMISSION_STATUS_IN_PROGRESS,
} from '../app/loadStats/loadStatsSelectors';
import { createLoadStatsSelection } from '../app/loadStats/loadStatsIdentity';

let passed = 0;
function assert(condition: unknown, message: string) { if (!condition) throw new Error(message); }
function run(name: string, callback: () => void) { callback(); passed += 1; console.log('PASS', name); }
const clinic = createLoadStatsSelection({ dateKey: '2026-10-15', shift: 'CLINIC', group: 'clinics' });
const areas = ['PFT', 'BRONCH', 'PR'];
const options = {
  selection: clinic,
  areas,
  ideals: { PFT: 0, BRONCH: 0, PR: 0 },
  actor: { employeeId: 'test' },
  updatedAt: 'test-timestamp',
};
run('All three explicitly entered Clinic numbers complete the shift', () => {
  const value = buildLoadStatsSavePayload({ ...options, values: { PFT: '4', BRONCH: '0', PR: '1' } });
  assert(value.submissionStatus === LOAD_STATS_SUBMISSION_STATUS_COMPLETE, 'Expected complete status');
  assert(JSON.stringify(value.explicitAreas) === JSON.stringify(areas), 'Expected complete explicit marker');
  assert(value.totalPatients === 5, 'Expected exactly five');
  assert(value.areas.BRONCH.patientCount === 0, 'Expected explicit zero');
});
run('Blank clinic input does not become a synthetic zero', () => {
  const value = buildLoadStatsSavePayload({ ...options, values: { PFT: '4', BRONCH: '', PR: '1' } });
  assert(value.submissionStatus === LOAD_STATS_SUBMISSION_STATUS_IN_PROGRESS, 'Expected in progress');
  assert(!('BRONCH' in value.areas), 'Unresolved value should be omitted');
  assert(!value.explicitAreas?.includes('BRONCH'), 'No explicit input marker');
});
run('Legacy clinic zero is rendered unresolved until confirmed', () => {
  const value = projectLoadStatsFormValues({ areas: { PFT: { patientCount: 0 }, BRONCH: { patientCount: 1 }, PR: { patientCount: 0 } } }, clinic, areas);
  assert(value.PFT === '' && value.PR === '', 'Legacy zero must not be assumed intentional');
  assert(value.BRONCH === '1', 'Positive legacy values are retained');
});
run('Versioned explicit zero persists in form', () => {
  const value = projectLoadStatsFormValues({
    explicitInputSchemaVersion: 1,
    explicitAreas: ['PFT', 'BRONCH', 'PR'],
    areas: { PFT: { patientCount: 0 }, BRONCH: { patientCount: 1 }, PR: { patientCount: 0 } },
  }, clinic, areas);
  assert(value.PFT === '0' && value.PR === '0', 'Explicit zero must be retained');
});
run('Clinic values must be non-negative integers', () => {
  for (const invalid of ['-1', '1.5', 'Infinity']) {
    let threw = false;
    try { buildLoadStatsSavePayload({ ...options, values: { PFT: invalid, BRONCH: '0', PR: '1' } }); }
    catch { threw = true; }
    assert(threw, `${invalid} must be rejected`);
  }
});
run('Explicit clinic confirmation survives Dashboard normalization', () => {
  const saved = buildLoadStatsSavePayload({ ...options, values: { PFT: '4', BRONCH: '0', PR: '1' } });
  const summary = normalizeLoadStatsSummary(saved as any, clinic);
  assert(summary.explicitInputSchemaVersion === 1, 'Expected version marker');
  assert(summary.explicitAreas?.includes('BRONCH'), 'Expected explicit zero evidence');
});
run('CC partial progress behavior unchanged', () => {
  const selection = createLoadStatsSelection({ dateKey: '2026-10-14', shift: 'DAY', group: 'cc' });
  const value = buildLoadStatsSavePayload({
    selection, areas: ['GICU', 'NCCU'], values: { GICU: '17', NCCU: '' },
    operationalStates: { GICU: 'active', NCCU: '' }, ideals: { GICU: 17, NCCU: 17 },
    actor: { employeeId: 'test' }, updatedAt: 'test',
  });
  assert(value.submissionStatus === LOAD_STATS_SUBMISSION_STATUS_IN_PROGRESS, 'CC partial remains in progress');
  assert(!('NCCU' in value.areas), 'Unresolved CC area is not overwritten');
});
console.log(`LOAD STATS EXPLICITNESS: ${passed}/${passed} PASS`);
