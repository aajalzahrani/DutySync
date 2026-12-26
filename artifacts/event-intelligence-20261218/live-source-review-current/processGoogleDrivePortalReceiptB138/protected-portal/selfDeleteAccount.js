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

function safeErrorCode(error) {
  return cleanText(error?.code || error?.name || 'unknown').slice(0, 80);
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

async function settleBulkWriter(writer, writes, enqueueError) {
  let closePromise;
  try {
    closePromise = writer.close();
  } catch (error) {
    closePromise = Promise.reject(error);
  }
  const results = await Promise.allSettled([...writes, closePromise]);
  if (enqueueError) throw enqueueError;
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

async function restoreDeletedRecords(db, records) {
  if (!records.size) return;
  const writer = db.bulkWriter();
  const writes = [];
  let enqueueError = null;
  try {
    records.forEach(({ ref, data }) => writes.push(writer.set(ref, data)));
  } catch (error) {
    enqueueError = error;
  }
  await settleBulkWriter(writer, writes, enqueueError);
}

async function deletePrivateRecords(db, records) {
  if (!records.size) return;
  const writer = db.bulkWriter();
  const writes = [];
  let enqueueError = null;
  try {
    records.forEach(({ ref }) => writes.push(writer.delete(ref)));
  } catch (error) {
    enqueueError = error;
  }
  await settleBulkWriter(writer, writes, enqueueError);
}

function createSelfDeleteAccountHandler({
  db,
  auth,
  functions,
  admin,
  canonicalEmployeeId,
  claimEmployeeAuthUidBinding,
  logger = console,
}) {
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

    if (employeeDoc) {
      if (!admin || !canonicalEmployeeId || typeof claimEmployeeAuthUidBinding !== 'function') {
        throw safeHttpsError(functions, 'internal', 'Account identity binding is unavailable.');
      }
      await claimEmployeeAuthUidBinding({
        db,
        admin,
        uid: callerUid,
        employeeDocumentId: employeeDoc.id,
        canonicalEmployeeId,
        HttpsError: functions.https.HttpsError,
      });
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

    const rollbackRecords = new Map(records);
    if (employeeDoc) {
      rollbackRecords.set(employeeDoc.ref.path, { ref: employeeDoc.ref, data: employee });
    }

    let destructiveCleanupStarted = false;
    let authDeletionSucceeded = false;
    let failureStage = 'private_cleanup';

    try {
      destructiveCleanupStarted = true;
      await deletePrivateRecords(db, records);
      if (employeeDoc) {
        failureStage = 'employee_delete';
        const batch = db.batch();
        batch.delete(employeeDoc.ref);
        await batch.commit();
      }

      failureStage = 'auth_delete';
      try {
        await auth.deleteUser(callerUid);
        authDeletionSucceeded = true;
      } catch (error) {
        if (isAuthUserNotFound(error)) {
          authDeletionSucceeded = true;
        } else {
          throw error;
        }
      }
    } catch (error) {
      if (destructiveCleanupStarted && !authDeletionSucceeded) {
        try {
          await restoreDeletedRecords(db, rollbackRecords);
          logger.warn('deleteMyAccount rollback completed', {
            stage: failureStage,
            recordCount: rollbackRecords.size,
            authDeletionSucceeded,
            errorCode: safeErrorCode(error),
          });
        } catch (rollbackError) {
          logger.error('deleteMyAccount rollback failed', {
            stage: failureStage,
            recordCount: rollbackRecords.size,
            authDeletionSucceeded,
            errorCode: safeErrorCode(error),
            rollbackErrorCode: safeErrorCode(rollbackError),
          });
        }
      }
      throw safeHttpsError(functions, 'unavailable', 'Unable to delete the account right now. Please try again.');
    }

    return { ok: true, deleted: true };
  };
}

module.exports = {
  createSelfDeleteAccountHandler,
};
