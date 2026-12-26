'use strict';

const {createHash}=require('node:crypto');
const {scopeKey}=require('./versionedFreshnessFence.cjs');
const HEX = /^[a-f0-9]{64}$/;

function createChannelReceipts({ db, serverTimestamp, controlRef, trackUnadmitted=false, assertLiveRelease }) {
  const receipt = id => {
    if (!HEX.test(id)) throw Error('INVALID_RECEIPT_ID');
    return db.collection('scheduleWorkbookChannelReceipts').doc(id);
  };
  async function commitReceipt(candidate) {
    const ref = receipt(candidate.id);
    return db.runTransaction(async tx => {
      if(assertLiveRelease)await assertLiveRelease(tx);
      const controls=controlRef?(await tx.get(controlRef)).data():null;
      if (controlRef && controls?.[candidate.channel] !== true) throw Error('INTAKE_UNAVAILABLE');
      const asyncWeb = candidate.channel==='web' && trackUnadmitted;
      if(asyncWeb && (controls?.driveStagingEnabled!==true || !/\.xlsx$/i.test(candidate.fileName))) throw Error('INTAKE_UNAVAILABLE');
      if (candidate.channel==='email' && candidate.mailboxMessageId) {
        const key=createHash('sha256').update(JSON.stringify(['dutysyncapp@gmail.com',candidate.mailboxMessageId])).digest('hex');
        const retention=(await tx.get(db.collection('scheduleMailboxReceipts').doc(key))).data();
        if(retention?.deletionAuthorized===true)throw Error('INTAKE_UNAVAILABLE');
      }
      const current = (await tx.get(ref)).data();
      if (current) {
        for (const key of ['channel', 'source', 'actor', 'fileName', 'sha256', 'type', 'period', 'year', 'receivedAt']) {
          if (current[key] !== candidate[key]) throw Error('INGESTION_REPLAY_CONFLICT');
        }
        if(asyncWeb && current.status==='ACCEPTED_PRIVATE'){
          const job=await tx.get(db.collection('scheduleWorkbookChannelRecovery').doc(candidate.id));
          if(!current.pendingFence || !job.exists) throw Error('INTAKE_UNAVAILABLE');
        }
        return current;
      }
      const { receivedAt, ...source } = candidate;
      const data = { ...source, status: 'ACCEPTED_PRIVATE', acceptedAt: serverTimestamp() };
      if (receivedAt !== undefined) data.receivedAt = receivedAt;
      if(trackUnadmitted && controls?.driveStagingEnabled===true && /\.xlsx$/i.test(candidate.fileName)){
        const stateRef=db.doc('scheduleImportFreshness/'+scopeKey(candidate));
        const state=(await tx.get(stateRef)).data();
        const sequence=state?.channelAcceptanceSequence??0;
        const pending=state?.channelPendingCount??0;
        if(!Number.isSafeInteger(sequence)||!Number.isSafeInteger(pending)||pending<0||sequence<0||
            sequence>=Number.MAX_SAFE_INTEGER||pending>=Number.MAX_SAFE_INTEGER)throw Error('CHANNEL_SEQUENCE_INVALID');
        data.pendingFence=true;
        data.acceptanceOrder=sequence+1;
        tx.create(db.collection('scheduleWorkbookChannelRecovery').doc(candidate.id),{attempts:0,nextAttemptAt:0});
        tx.set(stateRef,{channelAcceptanceSequence:sequence+1,channelPendingCount:pending+1,...(asyncWeb?{channelLatestAcceptedId:candidate.id,channelLatestAcceptedOrder:sequence+1}:{})},{merge:true});
      }
      tx.create(ref, data);
      return data;
    });
  }
  return { commitReceipt };
}

function matchDriveReceipt(receipt, observation) {
  const binding = receipt?.drive;
  if (receipt?.status !== 'DRIVE_VERIFIED' || !binding ||
      binding.fileId !== observation.fileId || binding.revision !== observation.revision ||
      receipt.sha256 !== observation.sha256 || binding.folderId !== observation.folderId ||
      receipt.type !== observation.type || receipt.year !== observation.year || receipt.period !== observation.period) {
    return null;
  }
  if (receipt.channel === 'email' && Number.isSafeInteger(receipt.receivedAt) && receipt.receivedAt > 0) {
    return new Date(receipt.receivedAt).toISOString();
  }
  const timestamp = receipt.acceptedAt;
  if (receipt.channel !== 'web' || !Number.isSafeInteger(timestamp?.seconds) || timestamp.seconds <= 0 ||
      !Number.isInteger(timestamp.nanoseconds) || timestamp.nanoseconds < 0 || timestamp.nanoseconds >= 1e9) {
    throw Error('CHANNEL_TIME_UNVERIFIED');
  }
  return new Date(timestamp.seconds * 1000).toISOString().slice(0, 19) +
    '.' + String(timestamp.nanoseconds).padStart(9, '0') + 'Z';
}

module.exports = { createChannelReceipts, matchDriveReceipt };






