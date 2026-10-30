'use strict';
const assert = require('node:assert/strict');
const { productionFunction } = require('./helpers/production-source-harness.cjs');
async function run(currentRole, allowed = ['100', '200']) {
  const queries = [];
  const state = { employees: [], bookings: [], loading: true, refreshing: false, error: false };
  const user = { employeeId: '100', fullName: 'Fixture self' };
  const load = productionFunction('app/BookingsScreen.tsx', 'loadData', {
    currentRole, canManageBookings: ['owner','operation','line_manager'].includes(currentRole), user, db: {},
    isDemoUser: () => false, loadManagedEmployeeIds: async () => allowed,
    loadRequestPolicyForBookingPeriods: async () => ({}), setRequestPolicy: () => {},
    setLoading: value => { state.loading = value; }, setRefreshing: value => { state.refreshing = value; },
    setLoadError: value => { state.error = value; }, setEmployees: value => { state.employees = value; }, setBookings: value => { state.bookings = value; },
    normalizeEmployee: (id, data) => ({ ...data, id }), normalizeBooking: (id, data) => ({ ...data, id }),
    sortableTime: () => 0, chunkIds: ids => [ids],
    collection: (_db, name) => name, where: (field, op, value) => ({ field, op, value }), limit: value => ({ limit: value }), query: (...parts) => parts,
    getDocs: async query => {
      queries.push(query);
      const rows = query[0] === 'employeeOperationalDirectory'
        ? [{ employeeId: '200', fullName: 'Fixture scoped' }, { employeeId: 'OUT', fullName: 'Fixture outside' }] : [];
      return { docs: rows.map(row => ({ id: row.employeeId, data: () => row })) };
    },
  });
  await load();
  assert.equal(state.loading, false); assert.equal(state.refreshing, false); assert.equal(state.error, false);
  return { queries, state };
}
async function main() {
  for (const role of ['owner', 'operation']) {
    const r = await run(role);
    assert.equal(r.queries.filter(q => q[0] === 'employeeOperationalDirectory').length, 1);
    assert.ok(r.queries.some(q => q[0] === 'employeeOperationalDirectory' && q[1].field === 'isActive' && q[2].limit === 700));
    assert.ok(!r.queries.some(q => q[0] === 'employees'));
  }
  const manager = await run('line_manager');
  assert.deepEqual(Array.from(manager.state.employees, x => x.employeeId).sort(), ['100','200']);
  assert.deepEqual(manager.queries.filter(q => q[0] === 'employeeOperationalDirectory').map(q => q[1].field), ['lineManagerId','secondLevelManagerId']);
  assert.ok(!manager.queries.some(q => q[0] === 'employees'));
  const personal = await run('employee');
  assert.deepEqual(Array.from(personal.state.employees, x => x.employeeId), ['100']);
  assert.ok(!personal.queries.some(q => q[0] === 'employees' || q[0] === 'employeeOperationalDirectory'));
  assert.ok(personal.queries.every(q => q[0] === 'bookings' && q[1].value === '100' && q[2].limit === 40));
  console.log('Bookings directory behavior: owner/operation projection, manager scope intersection and zero personal-directory reads PASS');
}
if(require.main === module) main().catch(error => { console.error(error); process.exitCode=1; });
module.exports = {main};
