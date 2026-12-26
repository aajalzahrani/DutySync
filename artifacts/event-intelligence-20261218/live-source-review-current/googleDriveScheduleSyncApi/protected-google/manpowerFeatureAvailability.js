"use strict";
/** Minimal read-only capability query. Does not expose the official calendar or roles. */
const {principalHasCurrentAccess} = require('./employeeDirectoryRead');
const rollout = require('./shared/domain/manpowerFeatureRollout');
const cycle = require('./shared/domain/manpowerOperationalCycle');
const importedWorkweek = require('./shared/domain/manpowerImportedWorkweek');
const {getRiyadhClock} = require('./shared/domain/manpowerNeededPolicy');
function createManpowerFeatureAvailabilityHandler({db,functions}) {
  const HttpsError = functions.https.HttpsError;
  return async (payload, context) => {
    const uid = context?.auth?.uid;
    if (typeof uid !== 'string' || !uid || uid.includes('/') || context?.auth?.token?.firebase?.tenant
      || payload?.viewAsPreview || payload?.showcase || payload?.simulated) {
      throw new HttpsError('permission-denied','This feature is unavailable.');
    }
    const principalDoc = await db.collection('employeeAccessPrincipals').doc(uid).get();
    const principal = principalDoc.exists ? principalDoc.data() || {} : null;
    if (!principalHasCurrentAccess(principal,uid)) {
      throw new HttpsError('permission-denied','This feature is unavailable.');
    }
    const calendar = importedWorkweek.fromImportedRosterSchedule(getRiyadhClock(new Date()).dateKey);
    const role = String(principal.role || '').toLowerCase();
    return {ok:true,operational:rollout.isCertifiedManpowerRelease(calendar),
      configurationAvailable:true,canViewManagement:role==='owner'||role==='operation'};
  };
}
module.exports={createManpowerFeatureAvailabilityHandler};
