'use strict';

const {createHash}=require('node:crypto');
const MAILBOX='dutysyncapp@gmail.com';
const GMAIL_ID=/^[A-Za-z0-9_-]{1,128}$/;
const DAY=86400000;
const hash=value=>createHash('sha256').update(value).digest('hex');

function createMailboxReceiver({googleOidc,audience,mailboxSubject,db,stamp,controls,lookupVerifiedSmtpReceipt,
  lookupReceivedMessageProof,readGmailMessage,readGmailPart,accept,maxWorkbookBytes,now=Date.now}) {
  if(!audience||!mailboxSubject)throw Error('MAILBOX_RECEIVER_IDENTITY_UNCONFIGURED');
  return async function receive({token,body}) {
    if(typeof token!=='string'||!token||token.length>8192)throw Error('MAILBOX_RECEIVER_AUTH_REQUIRED');
    let ticket;
    try {ticket=await googleOidc.verifyIdToken({idToken:token,audience});}
    catch (_) {throw Error('MAILBOX_RECEIVER_AUTH_REQUIRED');}
    const claims=ticket.getPayload();
    if(!claims || !['accounts.google.com','https://accounts.google.com'].includes(claims.iss) ||
        claims.aud!==audience || claims.sub!==mailboxSubject || claims.email!==MAILBOX || claims.email_verified!==true) {
      throw Error('MAILBOX_RECEIVER_AUTH_REQUIRED');
    }
    if(body?.mailbox!==MAILBOX||!GMAIL_ID.test(body.messageId||'')||
        !['process','recordRetentionOutcome'].includes(body.action))throw Error('MAILBOX_REQUEST_INVALID');
    const {messageId}=body;
    const ref=db.collection('scheduleMailboxReceipts').doc(hash(JSON.stringify([MAILBOX,messageId])));
    const flags=await controls();
    if(flags.email!==true&&flags.retention!==true)throw Error('MAILBOX_PROCESSING_DISABLED');
    const row=await readGmailMessage(MAILBOX,messageId);
    const internalDate=Number(row?.internalDate);
    const noDelete=flags.retention!==true||flags.deleteEnabled!==true;
    if(row?.id!==messageId || !Number.isSafeInteger(internalDate) || internalDate<=0 ||
        internalDate>now() || body.internalDate!==internalDate ||
        !Array.isArray(row.labelIds) || row.labelIds.some(label=>['SENT','DRAFT'].includes(label))) {
      return {received:false,messageId,internalDate:Number.isSafeInteger(internalDate)?internalDate:null};
    }
    const binds=proof=>proof?.mailbox===MAILBOX&&proof.messageId===messageId&&proof.internalDate===internalDate;
    // The origin ledger establishes received-message identity independently of
    // a sender's eligibility to submit workbooks.
    const origin=lookupReceivedMessageProof
      ? await lookupReceivedMessageProof(MAILBOX,messageId)
      : null;
    const receipt=body.action==='process'||!lookupReceivedMessageProof
      ? await lookupVerifiedSmtpReceipt(MAILBOX,messageId)
      : null;
    const smtpVerified=receipt?.status==='SMTP_VERIFIED'&&binds(receipt);
    const received=origin?.status==='RECEIVED_VERIFIED'&&binds(origin)||smtpVerified;
    if(!received)return {received:false,messageId,internalDate};
    const observed={received:true,messageId,internalDate};
    if(body.action==='recordRetentionOutcome') {
      if(flags.retention!==true||now()-internalDate<7*DAY)return {...observed,durable:false,deleteAllowed:false};
      const dryRun=body.dryRun!==false||noDelete;
      await db.runTransaction(async tx=>{
        const prior=(await tx.get(ref)).data();
        if(prior&&(prior.messageId!==messageId||prior.internalDate!==internalDate))throw Error('MAILBOX_RETENTION_IDENTITY_CONFLICT');
        tx.set(ref,{messageId,internalDate,retentionCheckedAt:stamp(),dryRun,
          retentionOutcome:prior?.completed===true?'PROCESSING_OUTCOME_RECORDED':'UNRESOLVED_AT_RETENTION_CUTOFF',
          ...(!dryRun?{deletionAuthorized:true}:{})},{merge:true});
      });
      return {...observed,durable:true,deleteAllowed:!dryRun};
    }
    const previous=(await ref.get()).data();
    const intake=body.intake===true&&flags.email===true&&smtpVerified;
    if(previous?.deletionAuthorized===true ||
        (previous?.completed&&previous.messageId===messageId&&previous.internalDate===internalDate&&
        (!intake||previous.intake===true)))return observed;
    if(now()-internalDate>=7*DAY&&flags.retention===true)return observed;
    if(body.intake===true&&!smtpVerified)return observed;
    const supportedParts=intake&&receipt.senderVerified===true&&Array.isArray(receipt.parts)
      ? receipt.parts.filter(part=>part && /^\d+(?:\.\d+)*$/.test(part.partId||'')&&
        /\.(?:xlsx|xlsm|xls)$/i.test(part.fileName||'')) : [];
    if(supportedParts.length>250||new Set(supportedParts.map(item=>item.partId)).size!==supportedParts.length){
      throw Error('MAILBOX_ATTACHMENT_MANIFEST_INVALID');
    }
    const outcomes=[];
    for(const part of supportedParts) {
      if((await ref.get()).data()?.deletionAuthorized===true)return observed;
      const bytes=await readGmailPart(MAILBOX,messageId,part.partId,maxWorkbookBytes);
      if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxWorkbookBytes||hash(bytes)!==part.sha256) {
        outcomes.push({partId:part.partId,status:'REJECTED_INTEGRITY'});
        continue;
      }
      try {
        const result=await accept({mailboxMessageId:messageId,channel:'email',messageId,partId:part.partId,
          proof:{verified:true,mailbox:MAILBOX,messageId,partId:part.partId,internalDate,
            sender:receipt.sender,fileName:part.fileName,bytes}});
        outcomes.push({partId:part.partId,status:result.status,id:result.id});
      } catch(error) {
        if(!['WORKBOOK_INVALID','WORKBOOK_INPUT_INVALID','WORKBOOK_SIZE_INVALID','SMTP_IDENTITY_UNVERIFIED',
          'UPLOADER_NOT_AUTHORIZED'].includes(error?.message))throw error;
        outcomes.push({partId:part.partId,status:error.message});
      }
    }
    await db.runTransaction(async tx=>{
      const prior=(await tx.get(ref)).data();
      if(prior?.deletionAuthorized===true || prior?.completed&&(!intake||prior.intake===true))return;
      tx.set(ref,{messageId,internalDate,outcomes,intake,completed:true,processedAt:stamp()},{merge:true});
    });
    return observed;
  };
}
module.exports={createMailboxReceiver};



