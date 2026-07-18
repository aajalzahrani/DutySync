function cleanText(value) {
  return String(value || '').trim();
}

function unique(values) {
  return Array.from(new Set(values.map(cleanText).filter(Boolean)));
}

function safeHttpsError(functions, code, message) {
  return new functions.https.HttpsError(code, message);
}

function isAuthUserNotFound(error) {
  return String(error?.code || '') === 'auth/user-not-found';
}

async function addQueryResults(records, queryPromise, predicate = () => true) {
  const snapshot = await queryPromise;
  snapshot.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    if (!predicate(data, docSnap)) return;
    records.set(docSnap.ref.path, {
      ref: docSnap.ref,
      data,
    });
  });
}

async function collectByFields(records, db, collectionName, fields, values, predicate) {
  for (const field of fields) {
    for (const value of values) {
      await addQueryResults(
        records,
        db.collection(collectionName).where(field, '==', value).get(),
        predicate,
      );
    }
  }
}

async function restoreDeletedRecords(db, records) {
  if (!records.size) return;
  const writer = db.bulkWriter();
  records.forEach(({ ref, data }) => writer.set(ref, data));
  await writer.close();
}

async function deletePrivateRecords(db, records) {
  if (!records.size) return;
  const writer = db.bulkWriter();
  records.forEach(({ ref }) => writer.delete(ref));
  await writer.close();
}

function createSelfDeleteAccountHandler({ db, auth, functions }) {
  return async function deleteMyAccount(_data, context) {
    const callerUid = cleanText(context?.auth?.uid);
    if (!callerUid) {
      throw safeHttpsError(functions, 'unauthenticated', 'Authentication is required.');
    }

    const employeeSnapshot = await db.collection('employees')
      .where('authUid', '==', callerUid)
      .limit(2)
      .get();

    if (employeeSnapshot.size > 1) {
      throw safeHttpsError(functions, 'failed-precondition', 'This account has conflicting employee records.');
    }

    const employeeDoc = employeeSnapshot.empty ? null : employeeSnapshot.docs[0];
    const employee = employeeDoc?.data() || {};
    const employeeIdKeys = unique([
      employeeDoc?.id,
      employee.employeeId,
      employee.employeeIdNormalized,
      employee.employeeIdRaw,
    ]);
    const emailKeys = unique([
      context?.auth?.token?.email,
      employee.email,
    ]);
    const employeeKeys = unique([...employeeIdKeys, ...emailKeys]);

    for (const [field, keys] of [
      ['employeeId', employeeIdKeys],
      ['employeeIdNormalized', employeeIdKeys],
      ['email', emailKeys],
    ]) {
      for (const key of keys) {
        const possibleConflict = await db.collection('employees').where(field, '==', key).limit(2).get();
        const conflictingLink = possibleConflict.docs.some((docSnap) => {
          const linkedUid = cleanText(docSnap.data()?.authUid);
          return linkedUid && linkedUid !== callerUid;
        });
        if (conflictingLink) {
          throw safeHttpsError(functions, 'failed-precondition', 'This account has conflicting employee records.');
        }
      }
    }

    const records = new Map();

    await collectByFields(records, db, 'notificationDevices', ['authUid'], [callerUid]);
    if (employeeKeys.length) {
      await collectByFields(
        records,
        db,
        'notificationDevices',
        ['employeeId', 'employeeDocId'],
        employeeKeys,
        (row) => !cleanText(row.authUid) || cleanText(row.authUid) === callerUid,
      );
      await collectByFields(
        records,
        db,
        'notifications',
        ['recipientEmployeeId', 'userId', 'employeeId', 'receiverEmployeeId'],
        employeeKeys,
      );
      await collectByFields(records, db, 'pushDeliveryReceipts', ['recipientEmployeeId'], employeeKeys);

      const summaryRefs = employeeKeys.map((key) => db.collection('notificationSummaries').doc(key));
      const summarySnapshots = summaryRefs.length ? await db.getAll(...summaryRefs) : [];
      summarySnapshots.forEach((docSnap) => {
        if (!docSnap.exists) return;
        records.set(docSnap.ref.path, { ref: docSnap.ref, data: docSnap.data() || {} });
      });
    }

    try {
      await deletePrivateRecords(db, records);
      if (employeeDoc) {
        const batch = db.batch();
        batch.delete(employeeDoc.ref);
        await batch.commit();
      }
    } catch {
      throw safeHttpsError(functions, 'unavailable', 'Unable to delete the account right now. Please try again.');
    }

    try {
      await auth.deleteUser(callerUid);
    } catch (error) {
      if (!isAuthUserNotFound(error)) {
        try {
          if (employeeDoc) records.set(employeeDoc.ref.path, { ref: employeeDoc.ref, data: employee });
          await restoreDeletedRecords(db, records);
        } catch {
          // Keep the public error non-sensitive. Server monitoring captures function failures.
        }
        throw safeHttpsError(functions, 'unavailable', 'Unable to delete the account right now. Please try again.');
      }
    }

    return { ok: true, deleted: true };
  };
}

module.exports = {
  createSelfDeleteAccountHandler,
};
