'use strict';

const dayMs=86400000;
const riyadhDate=millis=>new Date(millis+10800000).toISOString().slice(0,10);

function stageDashboardPublicationSignals({tx,db,admin,now=Date.now(),dates}){
  const today=riyadhDate(now);
  const noon=Date.parse(today+'T12:00:00Z');
  const window=Array.from({length:17},(_,index)=>new Date(noon+(index-8)*dayMs).toISOString().slice(0,10));
  const touched=dates==null?null:new Set(dates);
  for(const date of window){
    if(touched&&!touched.has(date))continue;
    tx.set(db.collection('dashboardCoverageRevisions').doc(date),{
      schemaVersion:1,date,revision:admin.firestore.FieldValue.increment(1),
      updatedAt:admin.firestore.FieldValue.serverTimestamp()
    },{merge:true});
  }
}

module.exports={stageDashboardPublicationSignals};
