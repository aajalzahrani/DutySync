'use strict';

const {officialBounds}=require('./newEventOfficialPeriod');
const DATE=86400000;
const HEX=/^[a-f0-9]{64}$/;
const GEN=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function immediateOfficialSuccessor(previous,target){
  if(!previous||previous.type!==target.type||!['cc','gc','ambulatory','admin'].includes(target.type)||
      !Number.isInteger(previous.year)||!Number.isInteger(previous.period)||!HEX.test(previous.sha256||''))return false;
  for(let index=0;index<10;index++){
    const date=new Date(Date.UTC(previous.year,0,1)+DATE*42*index).toISOString().slice(0,10);
    const period=officialBounds(date);
    if(period.year===previous.year&&period.period===previous.period){
      const next=officialBounds(new Date(Date.parse(period.end+'T00:00:00Z')+DATE).toISOString().slice(0,10));
      return next.year===target.year&&next.period===target.period;
    }
  }
  return false;
}

async function verifyEmptySuccessor({db,read,scope,manifest,priorFreshness}) {
  const generation=manifest?.families?.roster?.version;
  if(!GEN.test(generation||'')||!immediateOfficialSuccessor(priorFreshness,scope))return false;
  const target=scope.type+'_'+scope.year+'_p'+scope.period;
  const [generationDoc,targetDoc]=await Promise.all([
    read(db.doc('scheduleDatasets/'+generation)),
    read(db.doc('scheduleDatasets/'+generation+'/rosterUploads/'+target))
  ]);
  const metadata=generationDoc.data();
  return metadata?.family==='roster'&&metadata.status==='committed'&&!targetDoc.exists;
}
module.exports={immediateOfficialSuccessor,verifyEmptySuccessor};

