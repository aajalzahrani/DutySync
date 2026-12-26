import assert from 'node:assert/strict';

import {
  MANAGER_SCOPE_CACHE_MAX_ENTRIES,
  createProjectedManagedEmployeeScopeCoordinator,
  resolveManagedEmployeeIdsFromProjection,
  type EmployeeScopeDocument,
  type ProjectedManagerScopeQueryBoundary,
} from '../app/managerScopeCore';

let assertions = 0;
function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
}
function equal<T>(actual: T, expected: T, message: string) {
  assert.deepEqual(actual, expected, message);
  assertions += 1;
}

function row(id: string, data: Record<string, any>): EmployeeScopeDocument {
  return { id, data };
}
function sorted(values: string[]) {
  return [...values].sort();
}

function createBoundary(fixtures: EmployeeScopeDocument[], options: { defer?: boolean; failOnce?: boolean } = {}) {
  let calls = 0;
  let active = 0;
  let maxActive = 0;
  let failOnce = Boolean(options.failOnce);
  const managerIds: string[] = [];
  const boundary: ProjectedManagerScopeQueryBoundary = async (managerId) => {
    calls += 1;
    managerIds.push(managerId);
    active += 1;
    maxActive = Math.max(maxActive, active);
    try {
      if (options.defer) await new Promise<void>((resolve) => setImmediate(resolve));
      if (failOnce) {
        failOnce = false;
        throw new Error('synthetic projected scope failure');
      }
      return fixtures.filter((fixture) => Array.isArray(fixture.data.managerIds) && fixture.data.managerIds.includes(managerId));
    } finally {
      active -= 1;
    }
  };
  return {
    boundary,
    metrics: () => ({ calls, active, maxActive, managerIds: [...managerIds] }),
  };
}

async function main() {
  const fixtures = [
    row('D1DOC', { employeeId: 'D1', managerIds: ['M1'], isActive: true }),
    row('D2DOC', { employeeId: 'D2', managerIds: ['M1', 'M0'], isActive: true }),
    row('SECOND', { employeeId: 'S1', managerIds: ['D1', 'M1'], isActive: true }),
    row('INACTIVE', { employeeId: 'IX', managerIds: ['M1'], isActive: false }),
    row('MISSING-ACTIVE', { employeeId: 'MX', managerIds: ['M1'] }),
    row('DOC-FALLBACK', { employeeId: '', managerIds: ['M1'], isActive: true }),
  ];

  const fake = createBoundary(fixtures);
  const withSelf = await resolveManagedEmployeeIdsFromProjection({ employeeId: 'M1' }, true, fake.boundary);
  equal(sorted(withSelf), sorted(['M1', 'D1', 'D2', 'S1', 'DOC-FALLBACK']), 'projected scope returns self plus active direct/second-level projected reports');
  equal(fake.metrics().calls, 1, 'projected resolver executes exactly one boundary query');
  equal(fake.metrics().managerIds, ['M1'], 'projected resolver queries only the current manager ID');
  check(!withSelf.includes('IX'), 'inactive projected scope row is excluded');
  check(!withSelf.includes('MX'), 'scope row missing Wave A isActive is fail-closed');

  const withoutSelfFake = createBoundary(fixtures);
  const withoutSelf = await resolveManagedEmployeeIdsFromProjection({ employeeId: 'M1' }, false, withoutSelfFake.boundary);
  check(!withoutSelf.includes('M1'), 'includeSelf false excludes current manager');
  equal(withoutSelfFake.metrics().calls, 1, 'includeSelf false still uses one query');

  let emptyCalls = 0;
  const empty = await resolveManagedEmployeeIdsFromProjection({}, true, async () => {
    emptyCalls += 1;
    return [];
  });
  equal(empty, [], 'missing manager identity returns empty scope');
  equal(emptyCalls, 0, 'missing manager identity performs zero reads');

  const sharedFake = createBoundary(fixtures, { defer: true });
  const coordinator = createProjectedManagedEmployeeScopeCoordinator(sharedFake.boundary);
  const simultaneous = Array.from({ length: 100 }, () => coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true));
  check(simultaneous.every((promise) => promise === simultaneous[0]), '100 simultaneous callers share one in-flight Promise');
  const simultaneousResults = await Promise.all(simultaneous);
  check(simultaneousResults.every((result) => sorted(result).join('|') === sorted(simultaneousResults[0]).join('|')), 'coalesced callers receive identical scope');
  equal(sharedFake.metrics().calls, 1, '100 simultaneous cold callers execute one Firestore boundary query');
  equal(sharedFake.metrics().maxActive, 1, 'projected scope never needs parallel query fan-out');

  await coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true);
  await coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true);
  equal(sharedFake.metrics().calls, 1, 'warm shared scope cache executes zero additional reads');

  const refreshA = coordinator.refresh({ employeeId: 'M1', authUid: 'UID-1' }, true);
  const refreshB = coordinator.refresh({ employeeId: 'M1', authUid: 'UID-1' }, true);
  check(refreshA === refreshB, 'simultaneous explicit projected refresh coalesces');
  await Promise.all([refreshA, refreshB]);
  equal(sharedFake.metrics().calls, 2, 'explicit refresh adds exactly one query');

  coordinator.clear({ employeeId: 'M1', authUid: 'UID-1' }, true);
  await coordinator.load({ employeeId: 'M1', authUid: 'UID-1' }, true);
  equal(sharedFake.metrics().calls, 3, 'explicit cache clear causes one new query');

  const failureFake = createBoundary(fixtures, { defer: true, failOnce: true });
  const failureCoordinator = createProjectedManagedEmployeeScopeCoordinator(failureFake.boundary);
  await assert.rejects(() => failureCoordinator.load({ employeeId: 'M1' }, true));
  assertions += 1;
  equal(failureFake.metrics().active, 0, 'failed projected scope releases in-flight boundary');
  await failureCoordinator.load({ employeeId: 'M1' }, true);
  equal(failureFake.metrics().calls, 2, 'failed projected scope clears cache and permits deterministic retry');

  const lruFake = createBoundary([]);
  const lru = createProjectedManagedEmployeeScopeCoordinator(lruFake.boundary);
  for (let index = 0; index < MANAGER_SCOPE_CACHE_MAX_ENTRIES + 2; index += 1) {
    await lru.load({ employeeId: `M${index}`, authUid: `UID-${index}` }, true);
  }
  equal(lru.getCacheSize(), MANAGER_SCOPE_CACHE_MAX_ENTRIES, 'projected scope LRU remains bounded');

  console.log(`P0-B Wave B1 projected manager-scope smoke passed: ${assertions} assertions.`);
  console.log(JSON.stringify({ coldQueries: 1, warmQueries: 0, refreshQueries: 1, fanout: 1 }, null, 2));
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
