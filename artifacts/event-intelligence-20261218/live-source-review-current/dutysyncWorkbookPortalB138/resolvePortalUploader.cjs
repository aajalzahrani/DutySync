'use strict';

// principalHasCurrentAccess and normalizeRole come from the serving DutySync
// implementation. This adapter never falls back to an email-only employee row.
function createPortalUploaderResolver({ db, principalHasCurrentAccess, normalizeRole }) {
  return async function resolveUploader(uid, email, expectedEmployeeId, transaction) {
    if (!uid || uid.includes('/') || !email) return null;
    const expectedEmail = String(email).trim().toLowerCase();
    const read = async tx => {
      const principal = (await tx.get(db.collection('employeeAccessPrincipals').doc(uid))).data();
      const employeeId = principal?.employeeDocumentId;
      if (typeof employeeId !== 'string' || !employeeId || employeeId.includes('/') ||
          (expectedEmployeeId !== undefined && employeeId !== expectedEmployeeId) ||
          !principalHasCurrentAccess(principal, uid)) return null;
      const employee = (await tx.get(db.collection('employees').doc(employeeId))).data();
      const role = normalizeRole(employee?.role);
      if (employee?.authUid !== uid || role !== normalizeRole(principal.role)) return null;
      // Firebase supplies the email. The separately verified exact UID/email
      // allowlist in channelIntake enforces its binding to the active principal.
      return { uid, email: expectedEmail, role, active: true };
    };
    return transaction ? read(transaction) : db.runTransaction(read, { readOnly: true });
  };
}

module.exports = { createPortalUploaderResolver };


