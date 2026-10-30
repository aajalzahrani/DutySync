'use strict';
// Execute the real Booking normalizer, while forbidding all client I/O.
require('tsx/cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
const {selectCoverageDayFromDocuments,selectCoverageDayWithEventImpacts}=require('../app/dashboard/coverage/coverageSelectors.ts');
const file=path.join(root,'app/bookingScheduleImpact.ts'),output=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exportsObject={};
new Function('exports','require',output)(exportsObject,name=>{
 if(name==='firebase/firestore')return new Proxy({},{get(){return()=>{throw Error('TEST_FORBIDS_NETWORK')}}});
 if(name==='./firebaseConfig')return {db:null};
 if(name==='./leaveTypes')return require('../app/leaveTypes.ts');
 if(name==='./usePeriodCalculation')return require('../app/usePeriodCalculation.ts');
 throw Error('Unexpected import '+name);
});
let passed=0;const eq=(a,b,label)=>{assert.equal(a,b,label);passed++;};
for(const shift of ['day','night']){
const date='2026-10-23',member={employeeId:'701',employeeIdNormalized:'701',employeeName:'Synthetic fixture',rosterType:'cc',area:'cc',shift,shiftCode:shift==='day'?'D5':'N5'};
const raw={rosterType:'cc',[shift==='day'?'ccDay':'ccNight']:1,[shift==='day'?'onDutyStaffDay':'onDutyStaffNight']:[member]};
const base=selectCoverageDayFromDocuments({date,docs:[raw],forcedShift:shift.toUpperCase(),currentSlot:{date,shift:shift.toUpperCase()}}),field=shift==='day'?'ccDay':'ccNight';
const booking={employeeId:'701',status:'Approved',segments:[{vacationType:'Annual Leave',from:date,to:date,shift}]};
const impacts=exportsObject.normalizeBookingLeaveImpacts('synthetic-booking',booking);
eq(impacts.length,1,'Real adapter emits an eligible leave');eq(impacts[0].eventType,'booking_leave','Real event type is not mocked as Sick Leave');
eq(selectCoverageDayWithEventImpacts(base,impacts)[field],0,'Confirmed Booking removes coverage');
eq(selectCoverageDayWithEventImpacts(base,[])[field],1,'Cancellation restores the raw roster');
eq(exportsObject.normalizeBookingLeaveImpacts('synthetic-draft',{...booking,status:'Pending'}).length,0,'Pending Booking has no impact');
eq(selectCoverageDayWithEventImpacts(base,[...impacts,...impacts])[field],0,'Repeated impact never subtracts twice');
eq(selectCoverageDayWithEventImpacts(base,[{...impacts[0],eventType:'sick_leave'},...impacts])[field],0,'Event and Booking leave agree, without double subtraction');
eq(selectCoverageDayWithEventImpacts(base,[{...impacts[0],eventType:'early_leave'}])[field],1,'Early Leave policy unchanged');
eq(selectCoverageDayWithEventImpacts(base,[{...impacts[0],eventType:'late_coming'}])[field],1,'Late Coming policy unchanged');
eq(raw[shift==='day'?'onDutyStaffDay':'onDutyStaffNight'].length,1,'Projection never mutates raw roster');
}
console.log(`PASS ${passed}/${passed} real Booking coverage integration; no network, no Production`);
