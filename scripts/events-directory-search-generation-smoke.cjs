'use strict';
const assert = require('node:assert/strict');
const { productionFunction } = require('./helpers/production-source-harness.cjs');

function harness() {
  const uid = 'employee-a';
  const key = JSON.stringify([uid, true, 'all']);
  const generation = { current: 0 };
  const inFlightGeneration = { current: -1 };
  const inFlightSearchKey = { current: '' };
  const currentKey = { current: key };
  const auth = { currentUser: { uid } };
  const pendingSearchTimer = { current: null };
  const requests = [];
  const state = { items: [], loading: false, notice: '', cancelledTimers: 0 };
  const globals = {
    generation, inFlightGeneration, inFlightSearchKey, currentKey, auth, uid, key,
    pendingSearchTimer, eligible: true, allowedIds: null, MAX_RESULTS: 12,
    setItems: value => { state.items = value; },
    setLoading: value => { state.loading = value; },
    setNotice: value => { state.notice = value; },
    clearTimeout: () => { state.cancelledTimers++; },
    employeeNameSearchPrefix: () => '', normalizedId: value => String(value),
    collection: () => ({}), db: {}, where: () => ({}), limit: () => ({}), makeQuery: () => ({}),
    getDocs: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    candidate: value => value,
  };
  const search = (query, options = {}) => productionFunction(
    'app/events/components/ExistingEventEmployeeDirectorySearch.tsx', 'search',
    { ...globals, query, ...options },
  )();
  const change = () => { generation.current++; state.items = []; state.loading = false; };
  const result = id => ({ docs: [{ data: () => ({ employeeId: id, employeeName: id }) }] });
  return { search, change, result, requests, state, generation, inFlightGeneration,
    inFlightSearchKey, currentKey, auth, pendingSearchTimer };
}

async function main() {
  {
    const h = harness();
    const a = h.search('A'); const same = h.search('A');
    assert.equal(h.requests.length, 1, 'A→A must share the live request');
    h.requests[0].resolve(h.result('A')); await Promise.all([a, same]);
    assert.equal(h.state.items[0].employeeId, 'A');
    assert.equal(h.state.loading, false);
    assert.equal(h.inFlightSearchKey.current, '');
    const later = h.search('A'); assert.equal(h.requests.length, 2);
    h.requests[1].resolve({ docs: [] }); await later;
    assert.equal(h.state.items.length, 0, 'sequential retry is allowed');
  }
  {
    const h = harness();
    const a = h.search('A'); h.change(); const b = h.search('B');
    assert.equal(h.requests.length, 2, 'A→B starts a new request');
    h.requests[1].resolve(h.result('B')); await b;
    h.requests[0].resolve(h.result('A')); await a;
    assert.equal(h.state.items[0].employeeId, 'B', 'reverse response cannot replace latest results');
    assert.equal(h.state.loading, false);
  }
  {
    const h = harness();
    const a1 = h.search('A'); h.change(); const b = h.search('B'); h.change();
    const a2 = h.search('A'); const same = h.search('A');
    assert.equal(h.requests.length, 3, 'A→B→A must not merge with invalidated first A');
    h.requests[0].resolve(h.result('old-A')); await a1;
    assert.equal(h.state.loading, true, 'old A must not clear current loading');
    h.requests[1].resolve(h.result('B')); await b;
    assert.equal(h.state.items.length, 0);
    h.requests[2].resolve(h.result('new-A')); await Promise.all([a2, same]);
    assert.equal(h.state.items[0].employeeId, 'new-A');
    assert.equal(h.state.loading, false);
  }
  {
    const h = harness();
    const a = h.search('A'); h.change(); const b = h.search('B'); h.change(); const c = h.search('C');
    assert.equal(h.requests.length, 3, 'A→B→C starts three distinct requests');
    h.requests[2].resolve(h.result('C')); await c;
    h.requests[1].reject(Error('stale B')); await b;
    h.requests[0].resolve(h.result('stale A')); await a;
    assert.equal(h.state.items[0].employeeId, 'C', 'stale failure and success cannot replace C');
  }
  {
    const h = harness();
    const old = h.search('A'); h.change(); const latest = h.search('B');
    h.requests[1].reject(Error('current failure')); await latest;
    h.requests[0].resolve(h.result('stale success')); await old;
    assert.equal(h.state.items.length, 0);
    assert.match(h.state.notice, /Could not search/);
    assert.equal(h.state.loading, false);
  }
  {
    const h = harness();
    h.pendingSearchTimer.current = 7;
    const manual = h.search('A');
    assert.equal(h.state.cancelledTimers, 1, 'manual search cancels pending debounce');
    h.requests[0].resolve({ docs: [] }); await manual;
    const inflight = h.search('B'); h.change();
    const clear = h.search('', { query: '' });
    await clear;
    h.requests[1].resolve(h.result('B')); await inflight;
    assert.equal(h.state.items.length, 0, 'clearing query invalidates pending result');
    assert.equal(h.state.loading, false);
  }
  for (const transition of ['account', 'view-as', 'unmount']) {
    const h = harness();
    const old = h.search('A'); h.change();
    h.currentKey.current = transition;
    if (transition === 'account') h.auth.currentUser.uid = 'employee-b';
    h.requests[0].resolve(h.result('A')); await old;
    assert.equal(h.state.items.length, 0, `${transition} invalidates old results`);
    assert.equal(h.state.loading, false);
    if (transition === 'view-as') {
      const denied = h.search('A', { eligible: false, key: transition });
      await denied;
      assert.equal(h.requests.length, 1, 'View As cannot issue a directory read');
    }
  }
  console.log('EVENT DIRECTORY SEARCH GENERATION: A→A, A→B, A→B→A, A→B→C, reverse responses, stale errors, clear, manual debounce, account, View As and unmount PASS');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
