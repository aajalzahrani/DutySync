'use strict';

// Independent cutover boundary: keep the deployed educatorHubApi (including
// historical approvals) untouched. Reuse its reviewed authorization/read model,
// but do not give this callable a writable Firestore capability or action router.
const { createEducatorHubHandler } = require('./educatorHub');

function readOnlyEducationDatabase(db, HttpsError) {
  const allowed = new Set(['employees', 'rosterDailyCoverage', 'shiftEventOperationalLocks', 'settings', 'bookings', 'shiftEvents']);
  let reservedReads = 0;
  const reserve = count => {
    if (!Number.isInteger(count) || count < 1 || reservedReads + count > 3300) {
      throw new HttpsError('resource-exhausted', 'Education coverage exceeds the verified read bounds.');
    }
    reservedReads += count;
  };
  const document = snap => Object.freeze({ id: snap.id, exists: snap.exists, data: () => snap.data() });
  function query(ref, bound = 0) {
    return Object.freeze({
      where: (...args) => query(ref.where(...args), bound),
      limit: count => {
        if (!Number.isInteger(count) || count < 1 || count > 321) throw new HttpsError('resource-exhausted', 'Education query exceeds the verified bounds.');
        return query(ref.limit(count), count);
      },
      get: async () => {
        reserve(bound); // Unbounded collection/query reads are forbidden.
        const snap = await ref.get();
        return Object.freeze({ size: snap.size, empty: snap.empty, docs: Object.freeze(snap.docs.map(document)) });
      },
    });
  }
  return Object.freeze({
    collection: name => {
      if (!allowed.has(name)) throw new HttpsError('permission-denied', 'This service only reads Education coverage.');
      const ref = db.collection(name);
      return Object.freeze({
        ...query(ref),
        doc: id => {
          if (typeof id !== 'string' || !id || /[\/\\]/.test(id)) throw new HttpsError('invalid-argument', 'Invalid Education reference.');
          if (name === 'settings' && id !== 'coverage') throw new HttpsError('permission-denied', 'This setting is unavailable.');
          return Object.freeze({ get: async () => { reserve(1); return document(await ref.doc(id).get()); } });
        },
      });
    },
  });
}

function createEducationCoverageCallable(dependencies) {
  const { normalizeCallableInvocation, HttpsError, db } = dependencies;
  if (typeof normalizeCallableInvocation !== 'function' || typeof HttpsError !== 'function') throw Error('Verified callable dependencies required.');
  return async function readEducation9DCoverage(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    if (!context?.auth?.uid) throw new HttpsError('unauthenticated', 'Authentication is required.');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(key => key !== 'viewAsPreview')) {
      throw new HttpsError('invalid-argument', 'This service only reads Education coverage.');
    }
    const handler = createEducatorHubHandler({ ...dependencies, db: readOnlyEducationDatabase(db, HttpsError) });
    // Fixed action AFTER all client data, with no client-controlled dispatcher.
    return handler({ ...(payload.viewAsPreview ? { viewAsPreview: payload.viewAsPreview } : {}), action: 'education_coverage' }, context);
  };
}

module.exports = { createEducationCoverageCallable, readOnlyEducationDatabase };
