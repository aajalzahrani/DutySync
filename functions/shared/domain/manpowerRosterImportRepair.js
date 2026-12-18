"use strict";
/** Pure import reconciliation decision, including certified roster integrity. */
const authority = require("./manpowerRosterAuthority");
function rosterRepairRequired({oldRoster,newRoster,attestation,rosterId,certified,expectedImportId}) {
  if (!newRoster || typeof newRoster !== "object") throw new Error("missing_imported_roster");
  if (!oldRoster || oldRoster.summaryHash !== newRoster.summaryHash) return true;
  // summaryHash is client mutable and NOT proof of identical staffing.
  const priorDigest = authority.digestRoster(oldRoster);
  const incomingDigest = authority.digestRoster(newRoster);
  if (!priorDigest || !incomingDigest || priorDigest !== incomingDigest) return true;
  // Trigger a bounded server-side repair on the next import for legacy proofs
  // missing the full day/night Event digest. Do not touch the v1 verifier.
  return !!certified && (
    !authority.verifiedRoster(oldRoster,attestation,rosterId)
    || !authority.verifiedNewEventFullRoster(oldRoster,attestation,rosterId)
    || authority.digestNewEventFullRoster(oldRoster) !== authority.digestNewEventFullRoster(newRoster)
    || (expectedImportId && (oldRoster.importId !== expectedImportId || attestation?.importId !== expectedImportId))
  );
}
module.exports = { rosterRepairRequired };
