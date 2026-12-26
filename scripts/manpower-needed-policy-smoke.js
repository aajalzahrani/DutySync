'use strict';
const assert = require('node:assert/strict');
const p = require('../functions/shared/domain/manpowerNeededPolicy');
let passed = 0;
function test(label, work) { work(); passed++; console.log('PASS',label); }
const when = (iso) => new Date(iso);
const target = p.createTarget({service:'general_care',dateKey:'2026-10-14',shift:'NIGHT'});
function mockAreas(group) {
  return Object.fromEntries(p.AREA_ORDER[group].map((key) => [key,{hours:0,requiredStaff:0,operationalStatus:'closed'}]));
}
const validGC = {date:target.dateKey,group:'gc',shift:'NIGHT',submissionStatus:'complete',areas:mockAreas('gc')};
const gcTarget = target;
test('slot identifies GC Night and does not mix Staff Request',()=>assert.equal(target.id,'2026-10-14_NIGHT_general_care'));
test('invalid dates and shift contracts denied',()=>{
  assert.throws(()=>p.createTarget({service:'ambulatory_clinics',dateKey:'2026-02-30',shift:'CLINIC'}));
  assert.throws(()=>p.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-14',shift:'NIGHT'}));
});
test('next-year rollover',()=>assert.equal(p.datePlus('2026-12-31',1),'2027-01-01'));
test('Riyadh clock independent of host TZ',()=>{
  assert.deepEqual(p.getRiyadhClock(when('2026-10-14T10:01:00.000Z')),{dateKey:'2026-10-14',hour:13,minute:1});
});
test('numeric response: 0 explicit, missing invalid',()=>{
  for(const value of [0,'0',' 03 ',3]) assert.notEqual(p.parseStaffCount(value),null);
  for(const value of ['','1,2','-1','2.4','Infinity',null,undefined, 0.5, 9007199254740992]) assert.equal(p.parseStaffCount(value),null);
});
test('missing Load Stats not zero',()=>assert.deepEqual(p.validateLoadStats(gcTarget,null),{valid:false,reason:'missing_record'}));
test('in_progress Load Stats always invalid',()=>assert.equal(p.validateLoadStats(gcTarget,{...validGC,submissionStatus:'in_progress'}).reason,'not_complete'));
test('wrong shift forbidden',()=>assert.equal(p.validateLoadStats(gcTarget,{...validGC,shift:'DAY'}).reason,'target_mismatch'));
test('missing area forbidden',()=>{
  const incomplete={...validGC,areas:{...validGC.areas}}; delete incomplete.areas['Adult CCRT'];
  assert.equal(p.validateLoadStats(gcTarget,incomplete).reason,'missing_area:Adult CCRT');
});
test('GC Adult/Peds combined minimum=2, not 2 each',()=>{
  assert.equal(p.validateLoadStats(gcTarget,validGC).staff,2);
  const areas=mockAreas('gc');
  areas['Adult CCRT']={hours:17,requiredStaff:1,operationalStatus:'active'};
  assert.equal(p.validateLoadStats(gcTarget,{...validGC,areas}).staff,2);
  areas['Peds CCRT']={hours:19,requiredStaff:1.2,operationalStatus:'active'};
  assert.equal(p.validateLoadStats(gcTarget,{...validGC,areas}).staff,3);
});
test('GC other areas added after floor, round once',()=>{
  const areas=mockAreas('gc'); areas['MH']={hours:30,requiredStaff:1.7,operationalStatus:'active'};
  assert.equal(p.validateLoadStats(gcTarget,{...validGC,areas}).staff,4);
});
test('clinics require PFT PR BRONCH explicit values including intentional zero',()=>{
  const t=p.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-15',shift:'CLINIC'});
  const form={date:'2026-10-15',group:'clinics',shift:'CLINIC',submissionStatus:'complete',areas:{PFT:{patientCount:3},PR:{patientCount:0},BRONCH:{patientCount:2}}};
  assert.equal(p.validateLoadStats(t,form).reason,'ambiguous_clinic_input:PFT');
  assert.equal(p.validateLoadStats(t,{...form,explicitInputSchemaVersion:1,explicitAreas:['PFT','PR','BRONCH']}).staff,5);
  assert.equal(p.validateLoadStats(t,{...form,explicitInputSchemaVersion:1,explicitAreas:['PFT','PR']}).reason,'ambiguous_clinic_input:BRONCH');
});
test('ER DAY/NIGHT independent slots',()=>{
  const day=p.createTarget({service:'ambulatory_er',dateKey:'2026-10-15',shift:'DAY'});
  const night=p.createTarget({service:'ambulatory_er',dateKey:'2026-10-15',shift:'NIGHT'});
  assert.notEqual(day.id,night.id);
});
test('same-day before 13 is upcoming',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T09:59:00Z'),officialWorkday:true}).state,'upcoming'));
test('13 to 15:59 missing answer awaits reply',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T12:59:00Z'),officialWorkday:true}).state,'awaiting_reply'));
test('16:00 missing answer falls back',()=>assert.deepEqual(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T13:00:00Z'),officialWorkday:true,loadStats:validGC}),{state:'ready',source:'load_stats',value:2}));
test('an explicit zero is a response where no group floor applies',()=>{
  const cc=p.createTarget({service:'critical_care',dateKey:'2026-10-14',shift:'NIGHT'});
  assert.deepEqual(p.resolveNeed({target:cc,requestDate:'2026-10-14',now:when('2026-10-14T13:10:00Z'),officialWorkday:true,response:{targetId:cc.id,value:'0',state:'accepted',acceptedAtMillis:when('2026-10-14T10:10:00Z').getTime()}}),{state:'ready',source:'department_head',value:0});
});
test('GC manual total below combined CCRT minimum rejected',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T12:15:00Z'),officialWorkday:true,response:{targetId:target.id,value:1,state:'accepted',acceptedAtMillis:when('2026-10-14T10:10:00Z').getTime()}}).state,'awaiting_reply'));
test('late response falls back even when value present',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T13:20:00Z'),officialWorkday:true,response:{targetId:target.id,value:10,state:'accepted',acceptedAtMillis:when('2026-10-14T13:01:00Z').getTime()},loadStats:validGC}).source,'load_stats'));
test('non-working day directly uses Load Stats',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T08:00:00Z'),officialWorkday:false,loadStats:validGC}).source,'load_stats'));
test('unknown official calendar never guesses',()=>assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T13:00:00Z'),loadStats:validGC}).state,'unresolved'));
test('entered booking activates Acting without awaiting confirmation',()=>{
  const rows=[{headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking',bookingStatus:'Confirmation Sent'}];
  assert.deepEqual(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:rows}),{state:'acting',employeeId:'200'});
  rows[0].bookingStatus='Confirmed';
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:rows}).employeeId,'200');
  rows.push({headEmployeeId:'100',actingEmployeeId:'300',startDate:'2026-10-16',endDate:'2026-10-17',origin:'event',eventEffective:true});
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:rows}).state,'conflict');
});
test('cancelled booking never retains Acting authority',()=>{
  const row={headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking',bookingStatus:'Cancelled'};
  assert.deepEqual(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:[row]}),{state:'head',employeeId:'100'});
});
test('unknown booking statuses never imply an Acting delegation',()=>{
  const row={headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking'};
  for (const status of [undefined, null, 'Draft', 'Rejected', 'Pending']) {
    assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:[{...row,bookingStatus:status}]}).state,'head');
  }
});
test('entered booking is effective only within its saved date range',()=>{
  const row={headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking',bookingStatus:'Confirmation Sent'};
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-13',headEmployeeId:'100',assignments:[row]}).state,'head');
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-18',headEmployeeId:'100',assignments:[row]}).state,'acting');
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-19',headEmployeeId:'100',assignments:[row]}).state,'head');
});
test('changing saved period or Acting changes routing for that period only',()=>{
  const row={headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking',bookingStatus:'Confirmation Sent'};
  const updated={...row,startDate:'2026-10-16',endDate:'2026-10-19',actingEmployeeId:'300'};
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-15',headEmployeeId:'100',assignments:[updated]}).state,'head');
  assert.deepEqual(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:[updated]}),{state:'acting',employeeId:'300'});
});
test('invalid or reversed saved vacation dates never activate Acting',()=>{
  const row={headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-18',endDate:'2026-10-14',origin:'vacation_booking',bookingStatus:'Confirmation Sent'};
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:[row]}).state,'head');
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments:[{...row,startDate:'2026-10-xx',endDate:'2026-10-18'}]}).state,'head');
});
test('before-13 response cannot bypass submission window',()=>{
  const cc=p.createTarget({service:'critical_care',dateKey:'2026-10-14',shift:'NIGHT'});
  assert.equal(p.resolveNeed({target:cc,requestDate:'2026-10-14',now:when('2026-10-14T12:55:00Z'),officialWorkday:true,response:{targetId:cc.id,value:3,state:'accepted',acceptedAtMillis:when('2026-10-14T09:30:00Z').getTime()}}).state,'awaiting_reply');
});
test('future acceptedAt is never trusted',()=>{
  const cc=p.createTarget({service:'critical_care',dateKey:'2026-10-14',shift:'NIGHT'});
  assert.equal(p.resolveNeed({target:cc,requestDate:'2026-10-14',now:when('2026-10-14T11:00:00Z'),officialWorkday:true,response:{targetId:cc.id,value:3,state:'accepted',acceptedAtMillis:when('2026-10-14T12:00:00Z').getTime()}}).state,'awaiting_reply');
});
test('same date but different response target is not accepted',()=>{
  assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T12:20:00Z'),officialWorkday:true,response:{targetId:'wrong',value:9,state:'accepted',acceptedAtMillis:when('2026-10-14T10:20:00Z').getTime()}}).state,'awaiting_reply');
});
test('weekend uses fallback even if response object supplied',()=>{
  assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T12:30:00Z'),officialWorkday:false,response:{targetId:target.id,value:9,state:'accepted',acceptedAtMillis:when('2026-10-14T10:20:00Z').getTime()},loadStats:validGC}).source,'load_stats');
});
test('incomplete fallback returns incomplete instead of zero',()=>{
  assert.equal(p.resolveNeed({target,requestDate:'2026-10-14',now:when('2026-10-14T13:01:00Z'),officialWorkday:true}).state,'incomplete');
});
test('missing, negative, and non-numeric clinic values are invalid',()=>{
  const clinic=p.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-15',shift:'CLINIC'});
  const data={date:'2026-10-15',group:'clinics',shift:'CLINIC',submissionStatus:'complete',explicitInputSchemaVersion:1,explicitAreas:['PFT','PR','BRONCH'],areas:{PFT:{patientCount:1},PR:{patientCount:0},BRONCH:{patientCount:2}}};
  assert.equal(p.validateLoadStats(clinic,{...data,areas:{...data.areas,PR:{patientCount:'0'}}}).valid,false);
  assert.equal(p.validateLoadStats(clinic,{...data,areas:{...data.areas,PR:{patientCount:-1}}}).valid,false);
});
test('invalid status or missing hours cannot count as zero',()=>{
  const data={...validGC,areas:{...validGC.areas,'MH':{requiredStaff:0,operationalStatus:'closed'}}};
  assert.equal(p.validateLoadStats(target,data).valid,false);
});
test('two identical active Acting assignments are not a conflict',()=>{
  const assignments=[
    {headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-14',endDate:'2026-10-18',origin:'vacation_booking',bookingStatus:'Confirmed'},
    {headEmployeeId:'100',actingEmployeeId:'200',startDate:'2026-10-16',endDate:'2026-10-17',origin:'event',eventEffective:true},
  ];
  assert.equal(p.selectActingForTarget({targetDate:'2026-10-16',headEmployeeId:'100',assignments}).employeeId,'200');
});
console.log(`MANPOWER POLICY: ${passed}/${passed} PASS`);
