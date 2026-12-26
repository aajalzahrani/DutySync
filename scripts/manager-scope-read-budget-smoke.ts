import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import {
  MANAGER_REFERENCE_FIELDS,
  MANAGER_SCOPE_CACHE_MAX_ENTRIES,
  MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT,
  createManagedEmployeeScopeCoordinator,
  normalizeManagerReferenceFieldsForStorage,
  resolveManagedEmployeeIds,
  type EmployeeScopeDocument,
  type ManagerScopeQueryBoundary,
} from '../app/managerScopeCore';

type Fixture = EmployeeScopeDocument;

let assertions = 0;
function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
}

function equal<T>(actual: T, expected: T, message: string) {
  assert.deepEqual(actual, expected, message);
  assertions += 1;
}

function employee(id: string, data: Record<string, any>): Fixture {
  return { id, data: { employeeId: id, isActive: true, ...data } };
}

function legacyFullScan(fixtures: Fixture[], managerId: string, includeSelf: boolean) {
  const rows = fixtures
    .filter((document) => document.data.isActive === true)
    .map((document) => ({
      id: document.id,
      employeeId: String(document.data.employeeId || document.id || '').trim(),
      lineManagerId: String(document.data.lineManagerId || '').trim(),
      lineManagerEmployeeId: String(document.data.lineManagerEmployeeId || document.data.lineManager || '').trim(),
    }));
  const direct = rows.filter((row) => row.lineManagerId === managerId || row.lineManagerEmployeeId === managerId);
  const directIds = new Set(direct.map((row) => row.employeeId || row.id).filter(Boolean));
  const secondLevel = rows.filter((row) => directIds.has(row.lineManagerEmployeeId || row.lineManagerId));
  const result = new Set<string>();
  if (includeSelf) result.add(managerId);
  direct.forEach((row) => result.add(row.employeeId || row.id));
  secondLevel.forEach((row) => result.add(row.employeeId || row.id));
  return Array.from(result).filter(Boolean);
}

function createBoundary(fixtures: Fixture[], options: { failOnce?: boolean; defer?: boolean } = {}) {
  let queryExecutions = 0;
  let returnedDocuments = 0;
  let active = 0;
  let maximumConcurrency = 0;
  let shouldFail = Boolean(options.failOnce);
  const boundary: ManagerScopeQueryBoundary = async (field, operator, value) => {
    queryExecutions += 1;
    active += 1;
    maximumConcurrency = Math.max(maximumConcurrency, active);
    try {
      if (options.defer) await new Promise<void>((resolve) => setImmediate(resolve));
      if (shouldFail) {
        shouldFail = false;
        throw new Error('synthetic manager-scope failure');
      }
      const expected = operator === 'in' ? new Set(value as string[]) : new Set([value as string]);
      const matches = fixtures.filter((document) => expected.has(String(document.data[field] || '').trim()));
      returnedDocuments += matches.length;
      return matches;
    } finally {
      active -= 1;
    }
  };
  return {
    boundary,
    metrics: () => ({ queryExecutions, returnedDocuments, active, maximumConcurrency }),
  };
}

function sorted(values: string[]) {
  return [...values].sort();
}

async function assertParity(name: string, fixtures: Fixture[], managerId = 'M1', includeSelf = true) {
  const fake = createBoundary(fixtures);
  const targeted = await resolveManagedEmployeeIds({ employeeId: managerId }, includeSelf, fake.boundary);
  const legacy = legacyFullScan(fixtures, managerId, includeSelf);
  equal(sorted(targeted), sorted(legacy), `${name}: targeted result must equal legacy full-scan result`);
  return { targeted, ...fake.metrics() };
}

function directFixture(count: number, secondLevelPerDirect = 0) {
  const fixtures: Fixture[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `D${String(index + 1).padStart(3, '0')}`;
    const field = MANAGER_REFERENCE_FIELDS[index % MANAGER_REFERENCE_FIELDS.length];
    fixtures.push(employee(id, { [field]: 'M1' }));
    for (let child = 0; child < secondLevelPerDirect; child += 1) {
      fixtures.push(employee(`S${index + 1}_${child + 1}`, { lineManagerEmployeeId: id }));
    }
  }
  return fixtures;
}

async function main() {
  const normalizedManagerReferences = normalizeManagerReferenceFieldsForStorage({
    lineManagerId: 1306,
    lineManagerEmployeeId: '001306',
    lineManager: 42,
  });
  equal(typeof normalizedManagerReferences.lineManagerId, 'string', 'numeric lineManagerId is stored as a string');
  equal(typeof normalizedManagerReferences.lineManagerEmployeeId, 'string', 'lineManagerEmployeeId remains a string');
  equal(typeof normalizedManagerReferences.lineManager, 'string', 'numeric legacy lineManager is stored as a string');
  equal(normalizedManagerReferences.lineManagerEmployeeId, '001306', 'leading zeros remain preserved');
  equal(
    normalizeManagerReferenceFieldsForStorage({ lineManagerId: null, lineManagerEmployeeId: undefined, lineManager: '' }),
    { lineManagerId: null, lineManagerEmployeeId: undefined, lineManager: '' },
    'null undefined and empty manager-reference behavior is preserved',
  );
  equal(MANAGER_REFERENCE_FIELDS, ['lineManagerId', 'lineManagerEmployeeId', 'lineManager'], 'only proven manager-reference fields are queried');
  equal(MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT, 4, 'manager-scope query concurrency is capped at four');
  equal(MANAGER_SCOPE_CACHE_MAX_ENTRIES, 10, 'shared app-session cache is bounded at ten entries');

  const parityFixtures: Fixture[] = [
    employee('M1', {}),
    employee('001306', { lineManagerId: 'M1' }),
    employee('D2', { lineManagerEmployeeId: 'M1' }),
    employee('D3', { lineManager: 'M1' }),
    employee('DOC-FALLBACK', { employeeId: '', lineManagerId: 'M1' }),
    employee('S1', { lineManagerId: '001306' }),
    employee('S2', { lineManagerEmployeeId: 'D2' }),
    employee('S3', { lineManager: 'D3' }),
    employee('INACTIVE-DIRECT', { lineManagerId: 'M1', isActive: false }),
    employee('INACTIVE-SECOND', { lineManagerId: '001306', isActive: false }),
    employee('PRECEDENCE', { lineManagerEmployeeId: 'OTHER', lineManager: 'M1' }),
    employee('ALIAS-DUPLICATE', { lineManagerId: 'M1', lineManagerEmployeeId: 'M1' }),
  ];
  const legacyBudgetFixtures = [
    employee('ONLY-DIRECT', { lineManagerId: 'M1' }),
    ...Array.from({ length: 699 }, (_, index) => employee(`UNRELATED-${index + 1}`, { lineManagerId: 'OTHER' })),
  ];
  equal(legacyBudgetFixtures.filter((row) => row.data.isActive === true).length, 700, 'legacy query can return 700 active employee documents');
  equal(legacyFullScan(legacyBudgetFixtures, 'M1', true).length, 2, 'legacy 700-document read can produce only manager plus one report');
  const withSelf = await assertParity('mixed direct and second-level fixture', parityFixtures, 'M1', true);
  check(withSelf.targeted.includes('M1'), 'includeSelf true includes the exact manager key');
  check(withSelf.targeted.includes('001306'), 'leading-zero employee ID remains preserved');
  check(withSelf.targeted.includes('DOC-FALLBACK'), 'missing employeeId falls back to document ID');
  check(!withSelf.targeted.includes('INACTIVE-DIRECT'), 'inactive direct report is excluded');
  check(!withSelf.targeted.includes('INACTIVE-SECOND'), 'inactive second-level report is excluded');
  check(!withSelf.targeted.includes('PRECEDENCE'), 'legacy lineManagerEmployeeId precedence over lineManager is preserved');
  equal(withSelf.targeted.filter((id) => id === 'ALIAS-DUPLICATE').length, 1, 'duplicate query paths produce one employee ID');

  const withoutSelf = await assertParity('includeSelf false', parityFixtures, 'M1', false);
  check(!withoutSelf.targeted.includes('M1'), 'includeSelf false excludes manager');
  await assertParity('empty scope', [], 'M1', false);
  await assertParity('more than thirty direct IDs', directFixture(31), 'M1', true);
  await assertParity('multiple second-level chunks', directFixture(61, 1), 'M1', true);

  const sizes = [0, 1, 10, 30, 31, 100];
  const measurements: Array<Record<string, number>> = [];
  for (const directReports of sizes) {
    const fixtures = directFixture(directReports, directReports ? 1 : 0);
    const fake = createBoundary(fixtures, { defer: true });
    const result = await resolveManagedEmployeeIds({ employeeId: 'M1' }, true, fake.boundary);
    equal(sorted(result), sorted(legacyFullScan(fixtures, 'M1', true)), `D=${directReports} preserves legacy result`);
    const chunks = Math.ceil(directReports / 30);
    const expectedQueries = MANAGER_REFERENCE_FIELDS.length * (1 + chunks);
    const metrics = fake.metrics();
    equal(metrics.queryExecutions, expectedQueries, `D=${directReports} cold query formula is K + K*CD`);
    check(metrics.maximumConcurrency <= MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT, `D=${directReports} concurrency remains bounded`);
    equal(metrics.active, 0, `D=${directReports} releases every concurrency slot`);
    measurements.push({ directReports, chunks, resultCount: result.length, ...metrics });
  }

  const duplicateFixture = [
    employee('D1', { lineManagerId: 'M1', lineManagerEmployeeId: 'M1', lineManager: 'M1' }),
    employee('S1', { lineManagerId: 'D1', lineManagerEmployeeId: 'D1' }),
  ];
  const duplicateMeasurement = await assertParity('duplicate alias query overlap', duplicateFixture);
  check(duplicateMeasurement.returnedDocuments > duplicateFixture.length, 'duplicate alias overlap is measured but deduped');

  const sharedFake = createBoundary(directFixture(10, 1), { defer: true });
  const coordinator = createManagedEmployeeScopeCoordinator(sharedFake.boundary);
  const simultaneous = Array.from({ length: 100 }, () => coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true));
  check(simultaneous.every((promise) => promise === simultaneous[0]), '100 simultaneous callers share the exact same Promise');
  const simultaneousResults = await Promise.all(simultaneous);
  check(simultaneousResults.every((result) => sorted(result).join('|') === sorted(simultaneousResults[0]).join('|')), 'coalesced callers receive the same scope');
  const coldQueryCount = sharedFake.metrics().queryExecutions;
  equal(coldQueryCount, 6, 'one cold ten-report plan executes K + K*1 queries');

  await coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true);
  await coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true);
  equal(sharedFake.metrics().queryExecutions, coldQueryCount, 'Events Requests and Bookings warm calls execute zero queries');

  const refreshA = coordinator.refresh({ employeeId: 'M1', authUid: 'UID-1' }, true);
  const refreshB = coordinator.refresh({ employeeId: 'M1', authUid: 'UID-1' }, true);
  check(refreshA === refreshB, 'simultaneous explicit refresh requests coalesce');
  await Promise.all([refreshA, refreshB]);
  equal(sharedFake.metrics().queryExecutions, coldQueryCount * 2, 'explicit refresh executes one new targeted plan');

  const otherManagerBefore = sharedFake.metrics().queryExecutions;
  await coordinator.load({ employeeId: 'M2', authUid: 'UID-2' }, true);
  check(sharedFake.metrics().queryExecutions > otherManagerBefore, 'another account has an isolated cache key');

  const failingFake = createBoundary(directFixture(1), { failOnce: true, defer: true });
  const failingCoordinator = createManagedEmployeeScopeCoordinator(failingFake.boundary);
  await assert.rejects(() => failingCoordinator.load({ employeeId: 'M1' }, true));
  equal(failingFake.metrics().active, 0, 'failed query plan releases all active slots');
  await failingCoordinator.load({ employeeId: 'M1' }, true);
  check(failingFake.metrics().queryExecutions > MANAGER_REFERENCE_FIELDS.length, 'failure clears in-flight state and permits one retry');

  const lruFake = createBoundary([]);
  const lru = createManagedEmployeeScopeCoordinator(lruFake.boundary);
  for (let index = 0; index < 12; index += 1) {
    await lru.load({ employeeId: `M${index}`, authUid: `UID-${index}` }, true);
  }
  equal(lru.getCacheSize(), MANAGER_SCOPE_CACHE_MAX_ENTRIES, 'LRU never exceeds ten manager-scope entries');

  const root = path.resolve(__dirname, '..');
  const source = [
    fs.readFileSync(path.join(root, 'app/managerScope.ts'), 'utf8'),
    fs.readFileSync(path.join(root, 'app/managerScopeCore.ts'), 'utf8'),
  ].join('\n');
  const events = fs.readFileSync(path.join(root, 'app/EventsScreen.tsx'), 'utf8');
  const requests = fs.readFileSync(path.join(root, 'app/RequestsScreen.tsx'), 'utf8');
  const bookings = fs.readFileSync(path.join(root, 'app/BookingsScreen.tsx'), 'utf8');
  const session = fs.readFileSync(path.join(root, 'app/session/AppSessionContext.tsx'), 'utf8');
  check(!/where\(['"]isActive['"],\s*['"]==['"],\s*true\)[\s\S]{0,80}limit\(700\)/.test(source), 'production manager scope has no active-employees limit-700 scan');
  check(!/limit\(700\)/.test(source), 'manager-scope limit 700 is removed');
  check(!/setInterval|setTimeout|AppState|onSnapshot|addDoc|setDoc|updateDoc|deleteDoc|writeBatch/.test(source), 'manager-scope adds no timers listeners AppState refresh or writes');
  check(!events.includes('loadManagedEmployeeIds(user, true)'), 'Global Events reading does not pre-load manager-only scope');
  check(events.includes('refreshManagedEmployeeIds(user, true)'), 'Explicit manager-scope retry remains available for actionable queue without blocking global reading');
  check(events.includes("canAccess: (event) => canReadEvent(event, currentRole)"), 'Events deep links enforce authorized global read');
  check(!events.includes('manager-scope:${sessionIdentity}'), 'Events-specific manager-scope coalescing is removed');
  check(requests.includes('loadManagedEmployeeIds(user, true)'), 'Requests reuses shared manager-scope cache');
  check(bookings.includes('loadManagedEmployeeIds(user, true)'), 'Bookings reuses shared manager-scope cache');
  // Additional preview entry/exit boundaries now clear the same cache. Prove
  // the original two callbacks individually instead of forbidding extra clears.
  const sessionAst = ts.createSourceFile('AppSessionContext.tsx', session, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const clearingCallbacks = new Set<string>();
  const inspect = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && node.initializer.getText(sessionAst).includes('clearManagedEmployeeScopeCache()')) clearingCallbacks.add(node.name.text);
    ts.forEachChild(node, inspect);
  };
  inspect(sessionAst);
  check(clearingCallbacks.has('signOutSafely') && clearingCallbacks.has('completeAccountDeletionLocally'), 'logout and account deletion each clear shared scope memory');
  check(['exitViewAs', 'startViewAsRole', 'startViewAsEmployee'].every(name => clearingCallbacks.has(name)), 'preview boundaries additionally clear shared scope memory');

  console.log(`Manager scope read-budget smoke passed: ${assertions} assertions`);
  console.log(JSON.stringify({
    referenceFields: MANAGER_REFERENCE_FIELDS,
    coldQueryFormula: 'K + K*CD',
    warmQueries: 0,
    concurrencyLimit: MANAGER_SCOPE_QUERY_CONCURRENCY_LIMIT,
    measurements,
    duplicateAliasReturnedDocuments: duplicateMeasurement.returnedDocuments,
  }, null, 2));
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
