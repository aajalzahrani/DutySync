"use strict";
const {loadInboxReader,ownsInboxNotification}=require("./notificationInboxAccess");
const {FieldPath,Timestamp}=require("firebase-admin/firestore");
const cursorTokens=require('./notificationHistoryCursor');
const PAGE_SIZE=50,STREAM_LIMIT=51,MAX_STREAMS=1;
const LEGACY_WINDOW_MS=7*24*60*60*1000;
const text=value=>typeof value==='string'?value.trim():'';
const exact=value=>text(value).normalize('NFKC').replace(/\s+/g,'').toUpperCase();
// Scope is NOT an authorship/security boundary: existing client Rules can
// still create serverTimestamp fields. Never infer an owner from a timestamp.
// Both dates must be in scope. Immutable document createTime, NOT a writable
// createdAt field alone, proves document recency. They need not be equal:
// Firestore server transforms and commit metadata can differ in the Emulator.
function legacyCreationInWindow(createdAt,createTime,now) {
  const compareStamp=(a,b)=>a.seconds-b.seconds || a.nanoseconds-b.nanoseconds;
  return Number.isSafeInteger(now) && createdAt instanceof Timestamp
    && createTime instanceof Timestamp
    && [createdAt,createTime].every(stamp=>compareStamp(stamp,Timestamp.fromMillis(now-LEGACY_WINDOW_MS))>=0
      && compareStamp(stamp,Timestamp.fromMillis(now))<=0);
}
function legacyRecoveryEligible(row,reader,createTime,now) {
  // Quarantined until signed, row-level ownership provenance is independently proved.
  // Never repair or infer historical ownership from a currently unique alias.
  return false;
}
function readable(row,reader,createTime,now) {
  return !!text(row.recipientAuthUid) && ownsInboxNotification(row,reader);
}
function invalid(){const e=new Error("invalid-argument");e.code="invalid-argument";throw e;}
function validateCursor(cursor) {
  if (cursor === undefined || cursor === null) return null;
  if (!Number.isSafeInteger(cursor.seconds) || !Number.isSafeInteger(cursor.nanoseconds)
    || cursor.nanoseconds < 0 || cursor.nanoseconds >= 1e9
    || typeof cursor.id !== "string" || !cursor.id || Buffer.byteLength(cursor.id,'utf8') > 1500
    || cursor.id.includes('/') || cursor.id === '.' || cursor.id === '..') invalid();
  return cursor;
}
function cursorFor(row){return {seconds:row.data.createdAt.seconds,nanoseconds:row.data.createdAt.nanoseconds,id:row.id};}
function compare(a,b){return b.data.createdAt.seconds-a.data.createdAt.seconds
  || b.data.createdAt.nanoseconds-a.data.createdAt.nanoseconds
  || (a.id===b.id?0:a.id>b.id?-1:1);}

/** Read-only bridge. No client-selected employee/UID, N+1 lookup or backfill.
 * Cursor advances over scanned rows (including rejected conflicting aliases).
 * Return an empty page with a cursor when filtering is needed, never imply EOF.
 */
async function readHistory({db,context,payload={},now=Date.now(),cursorKey=process.env.DUTYSYNC_NOTIFICATION_HISTORY_CURSOR_KEY}) {
  // Current principals are default-tenant records. Never equate a tenant UID
  // with the same UID string in the default-tenant authority namespace.
  if (context?.auth?.token?.firebase?.tenant) {const e=new Error('permission-denied');e.code='permission-denied';throw e;}
  const pointLookup = payload.version === 2;
  if (pointLookup) {
    if (Object.keys(payload).some(k=>!['version','notificationId'].includes(k))
      || typeof payload.notificationId !== 'string' || !payload.notificationId
      || Buffer.byteLength(payload.notificationId,'utf8') > 1500
      || payload.notificationId.includes('/') || ['.','..'].includes(payload.notificationId)) invalid();
  } else if (Object.keys(payload).some(k=>!['version','cursor'].includes(k)) || payload.version !== 1) invalid();
  cursorTokens.keyBytes(cursorKey);
  return db.runTransaction(async transaction=>{
  const reader=await loadInboxReader(db,context?.auth?.uid,now,false,transaction);
  if (pointLookup) {
    // No LIST or client-selected recipient. Missing and unauthorized records
    // have the same result; ownership uses exactly the protected inbox policy.
    const snap=await transaction.get(db.collection('notifications').doc(payload.notificationId));
    const data=snap.exists?snap.data():null;
    reader.assertCurrent();
    return {version:2,item:data&&readable(data,reader,snap.createTime,now)?{...data,id:snap.id}:null};
  }
  const cursor=payload.cursor==null?null:validateCursor(cursorTokens.open(payload.cursor,reader,cursorKey,now));
  // One UID equality filter: server never scans or returns aliases of another employee.
  let q=db.collection('notifications').where('recipientAuthUid','==',reader.uid)
    .orderBy('createdAt','desc').orderBy(FieldPath.documentId(),'desc');
  if(cursor) q=q.startAfter(new Timestamp(cursor.seconds,cursor.nanoseconds),cursor.id);
  const snap=await transaction.get(q.limit(STREAM_LIMIT));
  const ordered=snap.docs.map(d=>({id:d.id,data:d.data(),createTime:d.createTime})).sort(compare);
  const scanned=ordered.slice(0,PAGE_SIZE);
  const hasMore=ordered.length>PAGE_SIZE;
  const items=scanned.filter(row=>readable(row.data,reader,row.createTime,now)).map(row=>({...row.data,
    createdAt:{seconds:row.data.createdAt.seconds,nanoseconds:row.data.createdAt.nanoseconds},id:row.id}));
  reader.assertCurrent();
  return {version:1,items,nextCursor:hasMore&&scanned.length?cursorTokens.seal(cursorFor(scanned.at(-1)),reader,cursorKey,now):null,
    legacyStatus:'unresolved',historyScope:'uid-only',
    unreadCountScope:'returned_page',unreadCount:items.filter(x=>x.isRead!==true&&x.read!==true).length};
  });
}
function createNotificationHistoryHandler({db,functions,auth}) {
  return async(payload,context)=>{
    try{await require('./notificationServerSession').assertNotificationAuthCurrent(auth,context);const result=await readHistory({db,payload,context});await require('./notificationServerSession').assertNotificationAuthCurrent(auth,context);return result;}
    catch(error){throw new functions.https.HttpsError(['unauthenticated','permission-denied','invalid-argument'].includes(error.code)?error.code:'unavailable','Notifications are unavailable. Please try again.');}
  };
}
module.exports={PAGE_SIZE,STREAM_LIMIT,MAX_STREAMS,LEGACY_WINDOW_MS,legacyCreationInWindow,legacyRecoveryEligible,validateCursor,readHistory,createNotificationHistoryHandler};
