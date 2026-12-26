'use strict';

const VERSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const collectionFamily = Object.freeze({
  employeeRosters: 'roster', rosterDailyCoverage: 'roster', rosterUploads: 'roster',
  onCallDaily: 'roster', manpowerRosterAttestations: 'roster', swapAvailabilityIndex: 'roster',
  systemSignals: 'roster', employees: 'staff', personnelFiles: 'personnel', personnelFileSyncRuns: 'personnel',
});
const modePath = 'scheduleImportCutover/current';
const headPath = 'scheduleImportManifests/current';
const journalPath = 'scheduleOperationalEdits/current';

function fail(code) { throw Object.assign(new Error(code), { code }); }

async function readSchedulePin(db, tx, families) {
  const ref = (collection, id) => db.collection(collection).doc(id);
  const [controlCollection, controlId] = modePath.split('/');
  const controlDoc = await tx.get(ref(controlCollection, controlId));
  const state = controlDoc.data();
  const mode = controlDoc.exists ? state?.mode : 'legacy';
  const revision = state?.revision ?? 0;
  if (!['legacy', 'draining', 'versioned'].includes(mode) || !Number.isSafeInteger(revision)) {
    fail('SCHEDULE_MODE_UNAVAILABLE');
  }
  if (mode !== 'versioned') return Object.freeze({ mode, revision, sequence: 0, versions: Object.freeze({}) });
  const [headCollection, headId] = headPath.split('/');
  const manifestDoc = await tx.get(ref(headCollection, headId));
  const head = manifestDoc.data();
  const versions = Object.fromEntries(families.map(family => [family, head?.families?.[family]?.version]));
  if (head?.schema !== 1 || !Number.isSafeInteger(head.sequence) || head.sequence < 1 ||
      Object.values(versions).some(version => !VERSION.test(version || ''))) fail('SCHEDULE_GENERATION_UNAVAILABLE');
  const refs = families.map(family => ref('scheduleDatasets', versions[family]));
  const roots = typeof tx.getAll === 'function' ? await tx.getAll(...refs) : await Promise.all(refs.map(target => tx.get(target)));
  if (roots.some((root, index) => root.data()?.status !== 'committed' || root.data()?.family !== families[index])) {
    fail('SCHEDULE_GENERATION_UNAVAILABLE');
  }
  return Object.freeze({ mode, revision, sequence: head.sequence, versions: Object.freeze(versions) });
}

function createScheduleOperationGuard({ db, authorize, operationWriters = {} }) {
  if (typeof authorize !== 'function') fail('SCHEDULE_LIVE_AUTHORITY_REQUIRED');
  const journal = db.doc(journalPath);

  function collectNames(collections) {
    if (!Array.isArray(collections) || !collections.length || collections.some(name => !Object.hasOwn(collectionFamily, name))) {
      fail('SCHEDULE_COLLECTION_UNAUTHORIZED');
    }
    return [...new Set(collections.map(name => collectionFamily[name]))].sort();
  }

  function collectionAccess(pin, allowed) {
    return name => {
      if (!allowed.includes(name)) fail('SCHEDULE_COLLECTION_UNAUTHORIZED');
      const version = pin.versions[collectionFamily[name]];
      return db.collection(version ? 'scheduleDatasets/' + version + '/' + name : name);
    };
  }

  function mutationTransaction(tx, pin, allowed, sequence) {
    let touched = false;
    let advanced = false;
    let journaled = false;
    const view = new Proxy(tx, { get(target, key) {
        const method = Reflect.get(target, key, target);
        if (!['create', 'set', 'update', 'delete'].includes(key)) return typeof method === 'function' ? method.bind(target) : method;
        return (ref, ...args) => {
          const [root, keyOrVersion, nested] = (ref?.path || '').split('/');
          if (['scheduleImportCutover', 'scheduleImportManifests', 'scheduleImportClientViews', 'scheduleImportClientMode'].includes(root)) {
            fail('SCHEDULE_MUTATION_TARGET_MISMATCH');
          }
          const dataset = root === 'scheduleDatasets' ? nested : root;
          if (root === 'scheduleDatasets' || Object.hasOwn(collectionFamily, dataset)) {
            if (!allowed.includes(dataset) || (root === 'scheduleDatasets' ? pin.versions[collectionFamily[dataset]] !== keyOrVersion : pin.mode === 'versioned')) {
              fail('SCHEDULE_MUTATION_TARGET_MISMATCH');
            }
            touched = true;
          }
          if (pin.mode !== 'legacy' && ref?.path === journalPath && ['set', 'update'].includes(key) && args[0]?.sequence === sequence + 1) advanced = true;
          if (pin.mode !== 'legacy' && root === 'scheduleOperationalEditJournal' && args[0]?.editSequence === sequence + 1 && key === 'create') journaled = true;
          method.call(target, ref, ...args);
          return view;
        };
      } });
    return {
      view,
      verify() {
        if (pin.mode !== 'legacy' && touched && !(advanced && journaled)) fail('SCHEDULE_MUTATION_JOURNAL_REQUIRED');
      },
    };
  }

  async function read({ actor, action, collections }, use) {
    const families = collectNames(collections);
    return db.runTransaction(async tx => {
      if (!await authorize({ actor, action, tx })) fail('SCHEDULE_ACCESS_DENIED');
      const pin = await readSchedulePin(db, tx, families);
      return use({ pin, collection: collectionAccess(pin, collections), get: ref => tx.get(ref), getAll: (...refs) => tx.getAll(...refs) });
    }, { readOnly: true });
  }

  async function mutate({ actor, action, collections, expected, operationId, input }) {
    const families = collectNames(collections);
    const writer = Object.hasOwn(operationWriters, action) && operationWriters[action];
    if (typeof writer !== 'function') fail('SCHEDULE_MUTATION_NOT_BOUND');
    if (!VERSION.test(operationId || '')) fail('SCHEDULE_OPERATION_ID_REQUIRED');
    return db.runTransaction(async tx => {
      if (!await authorize({ actor, action, tx })) fail('SCHEDULE_ACCESS_DENIED');
      const pin = await readSchedulePin(db, tx, families);
      if (!expected || expected.mode !== pin.mode || expected.revision !== pin.revision || expected.sequence !== pin.sequence ||
          families.some(family => expected.versions?.[family] !== pin.versions[family])) fail('SCHEDULE_GENERATION_CHANGED');
      const editSequence = (await tx.get(journal)).data()?.sequence;
      if (pin.mode !== 'legacy' && (!Number.isSafeInteger(editSequence) || editSequence < 0)) {
        fail('SCHEDULE_EDIT_WATERMARK_NOT_READY');
      }
      // Each registered writer is an existing domain executor. It owns the
      // atomic journal schema, idempotency evidence and rollback semantics.
      // Request payloads cannot select an implementation outside this table.
      const transaction = mutationTransaction(tx, pin, collections, editSequence);
      const result = await writer({ tx: transaction.view, actor, action, operationId, input, pin, editSequence,
        collection: collectionAccess(pin, collections) });
      transaction.verify();
      return result;
    });
  }

  return { read, mutate };
}

module.exports = { createScheduleOperationGuard, readSchedulePin };
