'use strict';
// One server-owned official 42-day period definition shared by the importer
// and the Event search source certificate. The anchor comes from DutySync's
// existing rosterSync.getPeriodForDate contract (2026-01-11).
const PERIOD_DAYS=42;
const DAY_MS=86400000;
const ANCHOR_DAY=Date.UTC(2026,0,11);
const PERIOD_MS=PERIOD_DAYS*DAY_MS;
function isoDate(value){
 if(typeof value==='string')return value;
 if(value instanceof Date && Number.isFinite(value.getTime())){
   const y=value.getFullYear(),m=value.getMonth()+1,d=value.getDate();
   return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
 }
 return '';
}
function dateMs(value){
 const iso=isoDate(value);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))throw Error('invalid_official_roster_date');
 const ms=Date.parse(iso+'T00:00:00Z');
 if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==iso)throw Error('invalid_official_roster_date');
 return ms;
}
function isoFromMs(ms){return new Date(ms).toISOString().slice(0,10);}
function officialBounds(date){
 const idx=Math.floor((dateMs(date)-ANCHOR_DAY)/PERIOD_MS);
 const startMs=ANCHOR_DAY+idx*PERIOD_MS;
 const year=new Date(startMs).getUTCFullYear();
 const jan1Index=Math.floor((Date.UTC(year,0,1)-ANCHOR_DAY)/PERIOD_MS);
 const jan1Start=ANCHOR_DAY+jan1Index*PERIOD_MS;
 const firstIndexOfYear=new Date(jan1Start).getUTCFullYear()===year?jan1Index:jan1Index+1;
 const period=idx-firstIndexOfYear+1;
 return {index:idx,period,year,start:isoFromMs(startMs),end:isoFromMs(startMs+(PERIOD_DAYS-1)*DAY_MS)};
}
function getPeriodForDate(value){
 const {period,year}=officialBounds(value);
 return {period,year,label:`Period ${period} ${year}`};
}
function assertOfficialPeriodDates(dates,metadata={}){
 if(!Array.isArray(dates)||dates.length!==PERIOD_DAYS)throw Error('official_roster_period_length');
 const first=dateMs(dates[0]);
 const bounds=officialBounds(dates[0]);
 if(isoFromMs(first)!==bounds.start)throw Error('official_roster_period_boundary');
 for(let i=0;i<PERIOD_DAYS;i++){
   if(dateMs(dates[i])!==first+i*DAY_MS)throw Error('official_roster_period_dates');
 }
 if(dates[PERIOD_DAYS-1]!==bounds.end)throw Error('official_roster_period_boundary');
 if(metadata.requireMetadata===true){
   if(!Number.isSafeInteger(metadata.period)||!Number.isSafeInteger(metadata.year)
     ||metadata.period!==bounds.period||metadata.year!==bounds.year)
     throw Error('official_roster_period_metadata');
 }
 return bounds;
}
module.exports={PERIOD_DAYS,officialBounds,getPeriodForDate,assertOfficialPeriodDates};
