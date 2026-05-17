const functions = require('firebase-functions');
const admin = require('firebase-admin');

admin.initializeApp();

const db = admin.firestore();
const auth = admin.auth();

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeRole(role) {
  const value = String(role || 'employee').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'owner') return 'owner';
  if (value === 'operation' || value === 'operations') return 'operation';
  if (value === 'line_manager' || value === 'linemanager') return 'line_manager';
  return 'employee';
}

async function getEmployeeByEmployeeId(employeeId) {
  const id = String(employeeId || '').trim();
  if (!id) return null;

  const direct = await db.collection('employees').doc(id).get();
  if (direct.exists) return { id: direct.id, ref: direct.ref, data: direct.data() };

  const snap = await db.collection('employees').where('employeeId', '==', id).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ref: doc.ref, data: doc.data() };
}

async function getEmployeeByEmail(email) {
  const value = normalizeEmail(email);
  if (!value) return null;
  const snap = await db.collection('employees').where('email', '==', value).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ref: doc.ref, data: doc.data() };
}

async function getEmployeeByIdOrEmail(value) {
  const identifier = String(value || '').trim();
  if (!identifier) return null;
  if (identifier.includes('@')) return getEmployeeByEmail(identifier);
  return getEmployeeByEmployeeId(identifier);
}

async function assertOwner(context) {
  if (!context.auth || !context.auth.uid) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication is required.');
  }

  const tokenEmail = normalizeEmail(context.auth.token.email);
  let employee = null;

  const byUid = await db.collection('employees').where('authUid', '==', context.auth.uid).limit(1).get();
  if (!byUid.empty) {
    const doc = byUid.docs[0];
    employee = { id: doc.id, ref: doc.ref, data: doc.data() };
  } else if (tokenEmail) {
    employee = await getEmployeeByEmail(tokenEmail);
  }

  if (!employee || normalizeRole(employee.data.role) !== 'owner') {
    throw new functions.https.HttpsError('permission-denied', 'Only Owner can perform this action.');
  }
  return employee;
}

exports.activateEmployeeAccount = functions.https.onCall(async (data, context) => {
  const payload = data && data.data ? data.data : data || {};

const employeeId = String(payload.employeeId || payload.employeeID || payload.id || '').trim();
const email = normalizeEmail(payload.email || payload.workEmail);
const password = String(payload.password || payload.newPassword || '').trim();

  if (!employeeId || !email || password.length < 6) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee ID, email, and password are required.');
  }

  const employee = await getEmployeeByEmployeeId(employeeId);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }

  const employeeEmail = normalizeEmail(employee.data.email);
  if (!employeeEmail || employeeEmail !== email) {
    throw new functions.https.HttpsError('failed-precondition', 'Employee ID and email do not match our records.');
  }

  if (employee.data.authUid || employee.data.accountStatus === 'activated') {
    throw new functions.https.HttpsError('already-exists', 'This account is already activated.');
  }

  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(email);
    // If an Auth user exists but the employee was not linked yet, link it instead of creating duplicate.
    await auth.updateUser(userRecord.uid, {
      password,
      displayName: employee.data.fullName || employee.data.employeeName || employeeId,
      disabled: false,
    });
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    userRecord = await auth.createUser({
      email,
      password,
      displayName: employee.data.fullName || employee.data.employeeName || employeeId,
      disabled: false,
    });
  }

  await employee.ref.set({
    authUid: userRecord.uid,
    accountStatus: 'activated',
    mustChangePassword: false,
    isActive: true,
    activatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  return { ok: true };
});

exports.resetEmployeeTemporaryPassword = functions.https.onCall(async (data, context) => {
  await assertOwner(context);

  const identifier = String(data.employeeIdOrEmail || '').trim();
  const temporaryPassword = String(data.temporaryPassword || '').trim();
  if (!identifier || temporaryPassword.length < 6) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee email and temporary password are required.');
  }

  const employee = await getEmployeeByIdOrEmail(identifier);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }

  const email = normalizeEmail(employee.data.email);
  if (!email) {
    throw new functions.https.HttpsError('failed-precondition', 'Employee has no email in the imported record.');
  }

  let uid = employee.data.authUid || '';
  if (!uid) {
    try {
      const userRecord = await auth.getUserByEmail(email);
      uid = userRecord.uid;
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
      const created = await auth.createUser({
        email,
        password: temporaryPassword,
        displayName: employee.data.fullName || employee.data.employeeName || employee.data.employeeId || email,
        disabled: false,
      });
      uid = created.uid;
    }
  }

  await auth.updateUser(uid, {
    password: temporaryPassword,
    disabled: false,
  });

  await employee.ref.set({
    authUid: uid,
    accountStatus: 'activated',
    mustChangePassword: true,
    passwordResetAt: admin.firestore.FieldValue.serverTimestamp(),
    passwordResetByUid: context.auth.uid,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  return { ok: true };
});

exports.deleteEmployeeAccount = functions.https.onCall(async (data, context) => {
  await assertOwner(context);
  const employeeId = String(data.employeeId || '').trim();
  if (!employeeId) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee ID is required.');
  }

  const employee = await getEmployeeByEmployeeId(employeeId);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }

  if (employee.data.authUid) {
    try {
      await auth.deleteUser(employee.data.authUid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
  }

  await employee.ref.delete();
  return { ok: true };
});







