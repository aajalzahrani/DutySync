'use strict';
const crypto=require('node:crypto');
const TYPES=['cc','gc','admin','ambulatory'];
const CONTRACT='event_source_receipts_v4_verified_calendar_and_source';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
function datesValid(d){return Array.isArray(d)&&d.length===42&&new Set(d).size===42&&d.every((x,i)=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x&&(i===0||Date.parse(x)-Date.parse(d[i-1])===86400000));}
function base(type,raw,dates,period,year){return TYPES.includes(type)&&hex(raw)&&datesValid(dates)&&Number.isSafeInteger(period)&&period>0&&Number.isSafeInteger(year)&&year>=2000&&year<=2200;}
function adminObservation(value, dates) {
 if (!value || !Array.isArray(value.dutyDates) || !Array.isArray(value.onCallDates)) return null;
 const {dutyDates, onCallDates} = value;
 if (onCallDates.length !== dates.length || !dates.every((d,i) => onCallDates[i] === d)) return null;
 if (!dutyDates.length || dutyDates.length >= dates.length ||
     !dutyDates.every((d,i) => dates.includes(d) && (!i || dutyDates[i-1] < d))) return null;
 return {dutyDates:[...dutyDates], onCallDates:[...onCallDates]};
}
// Bind the exact parsed On Call values, not just a count of date columns.
// No name, date, or inferred duty is published by this proof helper.
function adminOnCallDigest(rows,dates,period,year){
 if(!datesValid(dates)||!Array.isArray(rows)||rows.length!==dates.length)return null;
 const sorted=[...rows].sort((a,b)=>String(a?.date||'').localeCompare(String(b?.date||''),'en'));
 if(!sorted.every((r,i)=>r&&r.date===dates[i]&&r.period===period&&r.year===year
   &&typeof r.onCallName==='string'&&r.onCallName.trim().length>0
   &&typeof r.sourceFile==='string'&&r.sourceFile.trim().length>0))return null;
 return digest(['admin_on_call_source_v1',sorted.map(r=>[r.date,r.onCallName,r.period,r.year,r.sourceFile])]);
}
function build(type,result,raw,official){if(!result||!base(type,raw,result.sourceRosterDates,result.period,result.year)||String(result.sourceWorkbookSha256||'').toLowerCase()!==raw||typeof official!=='function')return null;
 try{official(result.sourceRosterDates,{period:result.period,year:result.year,requireMetadata:true});}catch{return null;}
 const common={version:1,type,raw,dates:result.sourceRosterDates.slice(),period:result.period,year:result.year};
 if(result.sourcePhysicalCalendarVerified===true)return {...common,method:'full_date_cells'};
 const s=result.parseStats;if(result.sourceAnchoredHeaderColumnsVerified!==true||!s||!Number.isSafeInteger(s.sheetsScanned)||s.sheetsScanned<1||s.sheetsScanned>100||s.anchoredDayColumnSheets!==s.sheetsScanned||s.anchoredDayColumnLabels!==s.sheetsScanned*42||!Number.isSafeInteger(s.anchoredExplicitDayLabels)||s.anchoredExplicitDayLabels<0||!Number.isSafeInteger(s.anchoredMonthOnlyLabels)||s.anchoredMonthOnlyLabels<0||s.anchoredExplicitDayLabels+s.anchoredMonthOnlyLabels!==s.anchoredDayColumnLabels)return null;
 if(type==='admin' && result.sourcePhysicalCalendarVerified===false && result.sourceAnchoredCalendarVerified===false){
   const observation=adminObservation(result.sourceAdminCalendarObservation,common.dates);
   if(!observation || observation.dutyDates.length!==result.sourceObservedNonemptyCodeDays)return null;
   const onCallDigest=result.sourceAdminCalendarObservation?.onCallDigest;
   // v2 remains readable as historical evidence, but cannot certify a source.
   const verified=hex(onCallDigest);
   return {...common,version:verified?3:2,method:verified?'admin_anchored_headers_v3':'admin_anchored_headers_v2',sheets:s.sheetsScanned,columns:s.anchoredDayColumnLabels,
     explicitDays:s.anchoredExplicitDayLabels,monthBoundaries:s.anchoredMonthOnlyLabels,...observation,...(verified?{onCallDigest}:{})};
 }
 if(result.sourceAnchoredCalendarVerified!==true||result.sourceObservedNonemptyCodeDays!==42)return null;
 return {...common,method:'anchored_month_boundary_columns_v1',sheets:s.sheetsScanned,columns:s.anchoredDayColumnLabels,explicitDays:s.anchoredExplicitDayLabels,monthBoundaries:s.anchoredMonthOnlyLabels,observedNonemptyDays:42};
}
function receiptProof(r,t){if(!r||r.type!==t||!['onedrive','google_drive','manual_upload'].includes(r.source)||!base(t,r.sourceWorkbookSha256,r.sourceRosterDates,r.period,r.year))return null;
 const c=r.sourceCalendarProof,common={version:1,type:t,raw:r.sourceWorkbookSha256,dates:r.sourceRosterDates.slice(),period:r.period,year:r.year};
 if(!c){return r.source==='onedrive'&&r.sourcePhysicalCalendarVerified===true?{...common,method:'legacy_full_date_cells'}:null;}
 if(c.type!==t||c.raw!==common.raw||c.period!==common.period||c.year!==common.year||!datesValid(c.dates)||!c.dates.every((x,i)=>x===common.dates[i]))return null;
 if(t==='admin' && ((c.version===2&&c.method==='admin_anchored_headers_v2')||(c.version===3&&c.method==='admin_anchored_headers_v3'))){
   const proof=build(t,{period:r.period,year:r.year,sourceWorkbookSha256:c.raw,sourceRosterDates:c.dates,
     sourcePhysicalCalendarVerified:r.sourcePhysicalCalendarVerified,sourceAnchoredCalendarVerified:false,
     sourceAnchoredHeaderColumnsVerified:true,sourceAdminCalendarObservation:c,sourceObservedNonemptyCodeDays:c.dutyDates?.length,
     parseStats:{sheetsScanned:c.sheets,anchoredDayColumnSheets:c.sheets,anchoredDayColumnLabels:c.columns,
       anchoredExplicitDayLabels:c.explicitDays,anchoredMonthOnlyLabels:c.monthBoundaries}},c.raw,
     require('./newEventOfficialPeriod').assertOfficialPeriodDates);
   return proof && Object.keys(c).length===Object.keys(proof).length && Object.keys(proof).every(k=>JSON.stringify(proof[k])===JSON.stringify(c[k])) ? proof : null;
 }
 if(c.version!==1)return null;
 let proof;if(c.method==='full_date_cells'&&r.sourcePhysicalCalendarVerified===true)proof={...common,method:c.method};
 else if(c.method==='anchored_month_boundary_columns_v1'&&r.sourcePhysicalCalendarVerified===false&&Number.isSafeInteger(c.sheets)&&c.sheets>0&&c.sheets<=100&&c.columns===c.sheets*42&&Number.isSafeInteger(c.explicitDays)&&c.explicitDays>=0&&Number.isSafeInteger(c.monthBoundaries)&&c.monthBoundaries>=0&&c.explicitDays+c.monthBoundaries===c.columns&&c.observedNonemptyDays===42)proof={...common,method:c.method,sheets:c.sheets,columns:c.columns,explicitDays:c.explicitDays,monthBoundaries:c.monthBoundaries,observedNonemptyDays:42};
 else return null;
 if(Object.keys(c).length!==Object.keys(proof).length||Object.keys(proof).some(k=>JSON.stringify(c[k])!==JSON.stringify(proof[k])))return null;return proof;
}
function certifiableReceiptProof(r,t){
 const p=receiptProof(r,t);
 return p?.method==='admin_anchored_headers_v2'?null:p;
}
// The real importer persists 42 daily summaries including all-blank columns.
// Require ALL summaries and their caller-verified attestations; only the
// observed nonblank dates may be exposed as candidate duty slots. A blank
// column is never converted into a personal OFF or inferred On Call duty.
function verifyAdminReadback(proof,rosters,onCalls,importId){
 if(proof?.method!=='admin_anchored_headers_v3'||!hex(proof.onCallDigest)||!datesValid(proof.dates)
   ||typeof importId!=='string'||!importId||!Array.isArray(rosters)||rosters.length!==42
   ||!Array.isArray(onCalls)||onCalls.length!==42)return false;
 const byDate=new Map(rosters.map(r=>[r?.date,r]));
 if(byDate.size!==42||!proof.dates.every(date=>byDate.has(date)))return false;
 const duty=new Set(proof.dutyDates);
 for(const date of proof.dates){
   const row=byDate.get(date);
   if(row.rosterType!=='admin'||row.importId!==importId||!Number.isSafeInteger(row.totalRows)||row.totalRows<1)return false;
   if(!duty.has(date)&&!(row.off===row.totalRows&&row.other===0&&row.vacation===0&&row.outOfService===0
     &&(!Object.hasOwn(row,"sourceUnslottedRows")||(Array.isArray(row.sourceUnslottedRows)&&row.sourceUnslottedRows.length===0))
     &&['onDutyStaffDay','onDutyStaffNight','coverageStaff','orienteeStaff'].every(k=>Array.isArray(row[k])&&row[k].length===0)))return false;
 }
 if(!onCalls.every(r=>r?.importId===importId))return false;
 return adminOnCallDigest(onCalls,proof.dates,proof.period,proof.year)===proof.onCallDigest;
}
function receiptContinuityDigest(receipt,type) {
 const calendar=certifiableReceiptProof(receipt,type);
 if(!calendar)return null;
 if(receipt.warningsCount===0)return receipt.newEventWarningProof ? null : digest(calendar);
 const warnings=require('./newEventRosterWarnings').warningProofFrom(receipt);
 return warnings && receipt.activationId ? digest({calendar,warnings}) : null;
}
function continuity(revision,receipts){if(revision?.sourceContract!==CONTRACT||!revision.rosterWorkbookHashes||!revision.rosterSemanticHashes||!revision.rosterImportIds||!revision.rosterSourceKinds||!revision.rosterCalendarDigests||!receipts)return false;
 return TYPES.every(type=>{const r=receipts[type],p=certifiableReceiptProof(r,type);return !!p&&r.resultOk===true&&r.errorsCount===0&&Number.isSafeInteger(r.rowsCount)&&r.rowsCount>0&&typeof r.importId==='string'&&r.importId.length>8&&hex(r.contentHash)&&r.source===revision.rosterSourceKinds[type]&&p.raw===revision.rosterWorkbookHashes[type]&&r.contentHash===revision.rosterSemanticHashes[type]&&r.importId===revision.rosterImportIds[type]&&!!receiptContinuityDigest(r,type)&&receiptContinuityDigest(r,type)===revision.rosterCalendarDigests[type];});
}
module.exports={TYPES,CONTRACT,digest,datesValid,build,receiptProof,certifiableReceiptProof,adminOnCallDigest,verifyAdminReadback,receiptContinuityDigest,continuity};
