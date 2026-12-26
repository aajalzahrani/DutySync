'use strict';

const { scopeKey } = require('./versionedFreshnessFence.cjs');
const validId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);

function recoveryRef(db, id) {
  return db.collection('scheduleWorkbookChannelRecovery').doc(id);
}

async function supersedeQueued({ db, tx, ref, current, stamp }) {
  if (current?.status !== 'ACCEPTED_PRIVATE' || current.pendingFence !== true ||
      current.channel !== 'web' || current.driveFileId || !validId(current.id)) return null;
  const stateRef = db.doc('scheduleImportFreshness/' + scopeKey(current));
  const outbox = recoveryRef(db, current.id);
  const [stateDoc, task, intent] = await tx.getAll(stateRef, outbox, db.doc('scheduleImportFreshnessControl/canonicalWriteIntent'));
  const state = stateDoc.data();
  const replacementId = state?.channelLatestAcceptedId;
  if (!task.exists || intent.data()?.receiptId === current.id || !validId(replacementId) ||
      replacementId === current.id || state.channelLatestAcceptedOrder <= current.acceptanceOrder) return null;
  const newer = (await tx.get(db.collection('scheduleWorkbookChannelReceipts').doc(replacementId))).data();
  if (newer?.id !== replacementId || newer.channel !== 'web' || newer.source !== 'google_drive' ||
      !['ACCEPTED_PRIVATE','DRIVE_VERIFIED'].includes(newer.status) || newer.pendingFence !== true ||
      !newer.blob?.generation || newer.acceptanceOrder !== state.channelLatestAcceptedOrder ||
      scopeKey(newer) !== scopeKey(current) || !Number.isSafeInteger(state.channelPendingCount) ||
      state.channelPendingCount < 1) return null;
  tx.update(ref,{status:'SUPERSEDED',supersededBy:replacementId,supersededAt:stamp()});
  tx.delete(outbox);
  tx.update(stateRef,{channelPendingCount:state.channelPendingCount-1});
  return {...current,status:'SUPERSEDED',supersededBy:replacementId};
}

module.exports = { validId, recoveryRef, supersedeQueued };
