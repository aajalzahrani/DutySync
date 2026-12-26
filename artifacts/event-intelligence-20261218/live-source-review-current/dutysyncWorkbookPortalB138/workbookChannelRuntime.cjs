'use strict';

const {createHash}=require('node:crypto');
const {createChannelIntake,createPortalPrincipal}=require('./channelIntake.cjs');
const {createChannelReceipts}=require('./channelReceipts.cjs');
const {createPortalHttp}=require('./portalHttp.cjs');
const {createPortalUploaderResolver}=require('./resolvePortalUploader.cjs');
const {createMailboxReceiver}=require('./mailboxReceiver.cjs');

const {createPrivateWorkbookBlobs,PRIVATE_BUCKET}=require('./privateWorkbookBlobs.cjs');
const {createDriveCandidateAdmission}=require('./driveCandidateAdmission.cjs');
const {createDriveReceiptRecovery}=require('./driveReceiptRecovery.cjs');
const {createGmailMailboxRead}=require('./gmailMailboxRead.cjs');
const {parseInstant}=require('./workbookFreshness.cjs');
const PROJECT='staff-request-app';
const OWNER_APPROVED_NAMES=['aajalzahrani','sulalshehri','salwateid','aligaya','rboter','malobaisy','mmalgahtani'];
const allowedAddresses=new Set(OWNER_APPROVED_NAMES.map(name=>name+'@kfmc.med.sa'));
const EMAIL_LIMIT_PER_MINUTE=16;
const WEB_LIMIT_PER_MINUTE=12;

function createWorkbookChannelRuntime({db,admin,firebaseAuth,bucket,maxWorkbookBytes,origin,
  resolveScope,validateWorkbook,principalHasCurrentAccess,normalizeRole,mailbox,driveStaging,assertLiveRelease,googleOnlyRelease,makeCanonicalPlan,now=Date.now}){
  if(firebaseAuth.app?.options?.projectId !== PROJECT || bucket.name!==PRIVATE_BUCKET ||
      !Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1)throw Error('CHANNEL_RUNTIME_IDENTITY_UNVERIFIED');
  const config=db.doc('scheduleImportFreshnessControl/workbookChannels');
  const stamp=()=>admin.firestore.FieldValue.serverTimestamp();
  const controls=async(tx)=> {if(assertLiveRelease)await assertLiveRelease(tx);return (await (tx?tx.get(config):config.get())).data() || {};};
  const resolveUploader=createPortalUploaderResolver({db,principalHasCurrentAccess,normalizeRole});
  const identities={async get(email) {
    if(!allowedAddresses.has(email))return undefined;
    try {
      const user=await firebaseAuth.getUserByEmail(email);
      return user.disabled||user.tenantId||user.email?.toLowerCase()!==email?undefined:user.uid;
    }catch(error){
      if(error?.code==='auth/user-not-found')return undefined;
      throw error;
    }
  }};
  const receipts=createChannelReceipts({db,serverTimestamp:stamp,controlRef:config,trackUnadmitted:Boolean(driveStaging),assertLiveRelease});
  const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

  const blobs=createPrivateWorkbookBlobs({bucket,maxWorkbookBytes});
  const admission=driveStaging?createDriveCandidateAdmission({db,blobs,drive:driveStaging.writer,
    channelControl:config,canonicalFolderId:driveStaging.canonicalFolderId,googleOnlyRelease,makeCanonicalPlan,assertLiveRelease}):null;
  const recovery=admission?createDriveReceiptRecovery({db,config,advance:admission.advance,now}):null;
  async function commitReceipt(candidate) {
    const accepted=await receipts.commitReceipt(candidate);
    if(candidate.channel==='web'&&admission)return accepted;
    if(!admission||['DRIVE_VERIFIED','SUPERSEDED'].includes(accepted.status)||(await controls()).driveStagingEnabled!==true)return accepted;
    try {
      return await admission.advance(db.collection('scheduleWorkbookChannelReceipts').doc(accepted.id))||accepted;
    } catch (_) {
      return accepted; // The receipt remains durable and the same ID can resume it.
    }
  }
  async function stageCreateOnly({id,sha256:digest,bytes}) {
    const path='unifiedWorkbookInput/channel/'+id+'/'+digest;
    return {path,...await blobs.storeCreateOnly(path,bytes,digest)};
  }
  const canonicalValidate=async ({fileName,bytes})=>{
    if(googleOnlyRelease&&!/\.xlsx$/i.test(fileName))return null;
    const scope=await resolveScope(fileName,bytes);
    if(!scope)return null;
    return validateWorkbook(scope,{fileName,source:'google_drive',rosterType:scope.type,
      fileContentBase64:bytes.toString('base64')});
  };
  const authorizeAttempt=async (channel,actor)=>{
    const limit=channel==='web'?WEB_LIMIT_PER_MINUTE:EMAIL_LIMIT_PER_MINUTE;
    const window=Math.floor(now()/60000);
    const ref=db.collection('scheduleWorkbookChannelLimits').doc(sha256(JSON.stringify([channel,actor])));
    return db.runTransaction(async tx=>{
      const row=(await tx.get(ref)).data();
      const count=row?.window===window?row.count:0;
      if(!Number.isSafeInteger(count)||count<0||count>=limit)return false;
      tx.set(ref,{window,count:count+1});
      return true;
    });
  };
  const accept=createChannelIntake({firebaseAuth,resolveUploader,identities,controls,authorizeAttempt,maxWorkbookBytes,
    canonicalValidate,stageCreateOnly,commitReceipt,resolveVerifiedSmtpAttachment:async input=>input.proof});
  const portalPrincipal=createPortalPrincipal({firebaseAuth,resolveUploader,identities});
  const portalStatus=googleOnlyRelease?require('./portalStatusProjection.cjs').createPortalStatus(db,
    googleOnlyRelease.legacyProtected?{}:{describe:require('./versionedPortalStatus.cjs').describeVersioned}):null;
  const readStatus=async ({token,id,summary,ids})=>{
    if((await controls()).web!==true)throw Error('INTAKE_UNAVAILABLE');
    const actor=await portalPrincipal(token);
    if(!await authorizeAttempt('web',actor))throw Error('RETRY_LATER');
    if(portalStatus) return summary?portalStatus.summary(actor,ids):portalStatus.read(actor,id);
    if(summary)throw Error('WORKBOOK_INPUT_INVALID');
    const [row,head]=await db.getAll(db.collection('scheduleWorkbookChannelReceipts').doc(id),
      db.doc('scheduleImportManifests/current'));
    const receipt=row.data();
    if(receipt?.id!==id||receipt.actor!==actor||receipt.channel!=='web')throw Error('UPLOADER_NOT_AUTHORIZED');
    const result={id,type:receipt.type,status:'ACCEPTED_PRIVATE'};
    if(receipt.status==='SUPERSEDED')return {...result,status:'STALE'};
    if(receipt.status!=='DRIVE_VERIFIED')return result;
    result.status='DRIVE_VERIFIED';
    const workbook=head.data()?.workbooks?.[receipt.type];
    const latest=workbook?.latestEvidence||workbook?.freshness;
    if(latest?.year!==receipt.year||latest?.period!==receipt.period)return result;
    const revision=googleOnlyRelease?receipt.canonical?.fileId+'/'+receipt.canonical?.revision:'channel/'+id+'/'+receipt.drive?.revision;
    const canonicalDigest=googleOnlyRelease?receipt.canonical?.sha256:receipt.sha256;
    if(googleOnlyRelease&&!receipt.canonical)return result;
    if(latest.revision===revision&&latest.sha256===canonicalDigest){
      result.status=workbook.freshness?.revision===revision&&workbook.workbookHash===canonicalDigest?'IMPORTED':'UNCHANGED';
    }else if(!googleOnlyRelease&&parseInstant(latest.freshnessAt).nanos>parseInstant(receipt.freshnessAt).nanos){
      result.status='STALE';
    }
    return result;
  };
  const ownerAction=require('./ownerSync.cjs').createOwnerSync({db,firebaseAuth,identities,resolveUploader,stamp,controls,now,describe:googleOnlyRelease?.legacyProtected?require('./portalStatusProjection.cjs').describeLegacy:require('./versionedPortalStatus.cjs').describeVersioned});
  const web=createPortalHttp({accept,origin,maxWorkbookBytes,reserveRequest:async()=>true,readStatus,ownerAction});
  const evidenceFor=collection=>async (account,id)=>{
    const key=sha256(JSON.stringify([account,id]));
    return (await db.collection(collection).doc(key).get()).data()||null;
  };
  const receive=mailbox?createMailboxReceiver({
    googleOidc:mailbox.googleOidc,audience:mailbox.audience,mailboxSubject:mailbox.mailboxSubject,
    ...createGmailMailboxRead({readToken:mailbox.readToken,maxWorkbookBytes}),
    lookupReceivedMessageProof:evidenceFor('scheduleMailboxReceivedOrigins'),
    lookupVerifiedSmtpReceipt:evidenceFor('scheduleMailboxAuthenticatedSenders'),
    db,stamp,controls,maxWorkbookBytes,accept,now
  }):null;
  async function mailboxHttp(req,res) {
    res.set('Cache-Control','no-store');
    if(!receive)return res.status(503).json({status:'MAILBOX_RECEIVER_UNAVAILABLE'});
    if(req.method!=='POST')return res.status(405).json({status:'METHOD_NOT_ALLOWED'});
    if(!Buffer.isBuffer(req.rawBody)||req.rawBody.length<1||req.rawBody.length>16384||
       !/^application\/json(?:;|$)/i.test(req.get('Content-Type')||'')){
      return res.status(400).json({status:'MAILBOX_REQUEST_INVALID'});
    }
    const token=/^Bearer ([^\s]+)$/.exec(req.get('Authorization')||'')?.[1];
    if(!token||token.length>8192)return res.status(401).json({status:'MAILBOX_RECEIVER_AUTH_REQUIRED'});
    let body;
    try {body=JSON.parse(req.rawBody.toString('utf8'));}
    catch (_) {return res.status(400).json({status:'MAILBOX_REQUEST_INVALID'});}
    try {
      return res.status(200).json(await receive({token,body}));
    } catch(error) {
      if(error?.message==='MAILBOX_RECEIVER_AUTH_REQUIRED')return res.status(401).json({status:error.message});
      return res.status(503).json({status:'MAILBOX_RECEIVER_UNAVAILABLE'});
    }
  }
  async function resumePrivateReceipt(id,lease){
   if(!/^[a-f0-9]{64}$/.test(id||'')||!admission||!googleOnlyRelease)throw Error('GOOGLE_PRIVATE_RECOVERY_INVALID');
   await assertLiveRelease();
   const ref=db.collection('scheduleWorkbookChannelReceipts').doc(id),r=(await ref.get()).data();
   if(!r||r.id!==id||r.channel!=='web'||r.source!=='google_drive')throw Error('GOOGLE_PRIVATE_RECOVERY_INVALID');
   if(['DRIVE_VERIFIED','SUPERSEDED'].includes(r.status))return {status:r.status};
   if(r.status!=='ACCEPTED_PRIVATE'||r.pendingFence!==true||!Number.isSafeInteger(r.acceptanceOrder)||r.acceptanceOrder<1)throw Error('GOOGLE_PRIVATE_RECOVERY_INVALID');
   const outcome=await admission.advance(ref,lease);
   return {status:outcome?.status||'ACCEPTED_PRIVATE'};
  }
  return {web,receive,mailboxHttp,reconcilePendingDrive: recovery?.reconcilePendingDrive,resumePrivateReceipt};
}
module.exports={createWorkbookChannelRuntime};








