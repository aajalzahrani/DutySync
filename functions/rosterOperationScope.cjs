'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const { readSchedulePin } = require('./scheduleOperationGuard.cjs');
const collections = new Set(['employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'onCallDaily',
  'manpowerRosterAttestations', 'swapAvailabilityIndex']);

// Adapter for the existing backend readers. Domain handlers retain their
// current authorization and operational writers retain their journal executors.
function createRosterOperationScope({ db, unavailable = () => Error('SCHEDULE_GENERATION_UNAVAILABLE') }) {
  const operations = new AsyncLocalStorage();

  async function snapshot(tx) {
    try {
      const pin = await readSchedulePin(db, tx, ['roster']);
      return { mode: pin.mode, revision: pin.revision, version: pin.versions.roster || null,
        sequence: pin.versions.roster ? pin.sequence : null };
    } catch (error) {
      if (error.code === 'SCHEDULE_MODE_UNAVAILABLE' || error.code === 'SCHEDULE_GENERATION_UNAVAILABLE') throw unavailable();
      throw error;
    }
  }

  function run(use) {
    return operations.getStore() ? use() : operations.run({ pending: null }, use);
  }

  function initialPin() {
    const operation = operations.getStore();
    if (!operation) throw unavailable();
    operation.pending ||= db.runTransaction(snapshot, { readOnly: true });
    return operation.pending;
  }

  function collection(pin, name) {
    if (!collections.has(name)) throw unavailable();
    return db.collection(pin.version ? 'scheduleDatasets/' + pin.version + '/' + name : name);
  }

  async function checked(tx) {
    const pin = await initialPin();
    const current = await snapshot(tx);
    if (current.mode !== pin.mode || current.revision !== pin.revision || current.version !== pin.version ||
        current.sequence !== pin.sequence) throw unavailable();
    return pin;
  }

  async function transactionCollections(tx) {
    const pin = operations.getStore()?.pending ? await checked(tx) : await snapshot(tx);
    return name => collection(pin, name);
  }

  async function runTransaction(use, options) {
    if (!operations.getStore()) throw unavailable();
    await initialPin();
    return db.runTransaction(async tx => {
      await checked(tx);
      return use(tx);
    }, options);
  }

  async function bindCollections(names, use) {
    return run(async () => {
      const pin = await initialPin();
      const bound = new Map(names.map(name => [name, collection(pin, name)]));
      // Do not let an omitted roster collection silently fall back to the
      // legacy collection after cutover. Explicit generation paths must also
      // match the operation's pinned, committed version and declared scope.
      // Live identity/authorization and other application collections are not
      // redirected to a roster snapshot.
      function checkedPath(path, kind) {
        if (typeof path !== 'string') throw unavailable();
        const parts = path.split('/');
        const root = parts[0];
        if (root === 'scheduleDatasets') {
          if (!pin.version || parts[1] !== pin.version || !bound.has(parts[2]) ||
              parts.length !== (kind === 'doc' ? 4 : 3)) throw unavailable();
          return path;
        }
        if (!collections.has(root)) return path;
        if (!pin.version) return path;
        if (!bound.has(root) || parts.length !== (kind === 'doc' ? 2 : 1)) throw unavailable();
        return 'scheduleDatasets/' + pin.version + '/' + path;
      }
      const scopedDb = new Proxy(db, { get(target, key) {
        if (key === 'collection') return name => target.collection(checkedPath(name, 'collection'));
        if (key === 'doc') return name => target.doc(checkedPath(name, 'doc'));
        if (key === 'collectionGroup') return name => {
          if (collections.has(name)) throw unavailable();
          return target.collectionGroup(name);
        };
        if (key === 'runTransaction') return runTransaction;
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      } });
      return use(scopedDb);
    });
  }

  return { run, initialPin, read: async name => collection(await initialPin(), name),
    readInTransaction: async (tx, name) => collection(await checked(tx), name), runTransaction, transactionCollections, bindCollections };
}

module.exports = { createRosterOperationScope };
