'use strict';

const { readSchedulePin } = require('./scheduleOperationGuard.cjs');
const rosterTypes = ['cc', 'gc', 'ambulatory', 'admin'];

function createEducationDutyReads({ db, limit, HttpsError }) {
  return function withEducationDutySnapshot(use) {
    return db.runTransaction(async tx => {
      const pin = await readSchedulePin(db, tx, ['roster']);
      const prefix = pin.mode === 'versioned' ? 'scheduleDatasets/' + pin.versions.roster + '/' : '';
      const collection = name => db.collection(name === 'rosterDailyCoverage' ? prefix + name : name);
      // One read-only transaction attempt has one consistent coverage snapshot.
      // Reuse only coverage documents, never authority queries or lock reads.
      const coverageReads = new Map();
      const key = ref => typeof ref.path === 'string'
        && /(^|\/)rosterDailyCoverage\/[^/]+$/.test(ref.path) ? ref.path : null;
      const get = ref => {
        const path = key(ref);
        if (!path) return tx.get(ref);
        if (!coverageReads.has(path)) coverageReads.set(path, tx.get(ref));
        return coverageReads.get(path);
      };
      const getAll = (...refs) => {
        if (!refs.every(key)) return tx.getAll(...refs);
        const missing = [...new Map(refs.filter(ref => !coverageReads.has(key(ref)))
          .map(ref => [key(ref), ref])).values()];
        if (missing.length) {
          const batch = tx.getAll(...missing);
          missing.forEach((ref, index) => coverageReads.set(key(ref),
            batch.then(snapshots => snapshots[index])));
        }
        return Promise.all(refs.map(get));
      };
      return use(educationView({ collection, get, getAll, limit, HttpsError }));
    }, { readOnly: true });
  };
}

function educationView({ collection, get, getAll, limit, HttpsError }) {
  async function coverage(date) {
    const rows = await getAll(...rosterTypes.map(type =>
      collection('rosterDailyCoverage').doc(date + '_' + type)));
    return rows.filter(row => row.exists).map(row => ({ id: row.id, ...row.data() }));
  }
  async function locks(date) {
    const rows = await get(collection('shiftEventOperationalLocks').where('date', '==', date).limit(limit + 1));
    if (rows.size > limit) {
      throw new HttpsError('resource-exhausted', 'Operational duty projection exceeded the reviewed safety bound.');
    }
    return rows.docs.map(row => ({ id: row.id, ...row.data() }))
      .filter(row => String(row.kind ?? '').trim().toLowerCase() === 'employee');
  }
  const links = uid => get(collection('employees').where('authUid', '==', uid).limit(2));
  return { coverage, locks, links, collection, get };
}

function createPinnedEducationDutyReads({ db, limit, HttpsError }) {
  const get = ref => ref.get();
  return use => use(educationView({ collection: name => db.collection(name), get,
    getAll: (...refs) => Promise.all(refs.map(get)), limit, HttpsError }));
}

module.exports = { createEducationDutyReads, createPinnedEducationDutyReads };
