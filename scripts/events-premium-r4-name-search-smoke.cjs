'use strict';
// Does not connect to Firebase. Source-backed bounded, indexed name-to-ID contract.
const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const base=path.resolve(__dirname,'..');
const prev=require.extensions['.ts'];
require.extensions['.ts']=(module,filename)=>{
 const result=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
 if(result.diagnostics?.length) throw Error('TypeScript transpilation failed: '+filename);
 module._compile(result.outputText,filename);
};
const name=require('../app/events/eventEmployeeNameSearch.ts');
const pagination=require('../app/events/eventQueryPagination.ts');
const session=require('../app/events/eventSessionCache.ts');
const source=fs.readFileSync(path.join(base,'app/EventsScreen.tsx'),'utf8');
let count=0;function check(ok,label){assert.ok(ok,label);count++;}function eq(actual,expected,label){assert.deepEqual(actual,expected,label);count++;}
for(const [raw,expected] of [['Abdul','abdul'],['  ABDUL    AZIZ  ','abdul aziz'],['عـبد','عـبد'],['1',''],['1234',''],['A',''],[' ',''],['a'.repeat(65),'']])eq(name.employeeNameSearchPrefix(raw),expected,'bounded normalized name '+raw.slice(0,15));
eq(name.EVENT_NAME_SEARCH_RESULT_LIMIT,12,'read cap');
eq(name.normalizeEmployeeNameResult('a',{employeeIdNormalized:'000123',fullName:'  Test  '}),{employeeId:'123',employeeName:'Test'},'numeric directory identity');
eq(name.normalizeEmployeeNameResult('b',{employeeIdNormalized:'Aa35',fullName:'Orientee'}),{employeeId:'AA35',employeeName:'Orientee'},'orientee identity');
eq(name.normalizeEmployeeNameResult('b',{employeeId:'abc',fullName:'Name'}),null,'invalid person identifier');
eq(name.normalizeEmployeeNameResult('b',{employeeId:'123',fullName:''}),null,'missing name is not selectable');
eq(pagination.normalizeExactEmployeeSearch('123a'),'','R3 free-text ID contract preserved');
eq(pagination.normalizeIndexedEmployeeSearchId('123a'),'123A','selected mixed case normalized');
eq(pagination.normalizeIndexedEmployeeSearchId('000123'),'123','selected numeric normalized');
eq(pagination.normalizeIndexedEmployeeSearchId('name'),'','reject unselected name as exact ID');
const range={preset:'custom',startDate:'2024-01-01',endDate:'2026-10-28'};
for(const role of ['owner','operation','line_manager','supervisor']){
 const plan=pagination.createRangeQueryPlans({role,userEmployeeId:'99',range,exactEmployeeId:'Aa35'});
 eq(plan.length,1,role+' one range plan');
 eq(plan[0].filters[0],{field:'employeeIdNormalized',operator:'==',value:'AA35'},role+' exact, indexed identity');
}
const manager=pagination.createPendingReviewQueryPlans({role:'line_manager',userEmployeeId:'2',managedEmployeeIds:['AA35','77'],exactEmployeeId:'Aa35'});
eq(manager.length,4,'manager action plans only inside managed scope');
check(manager.every(x=>x.filters[0].value[0]==='AA35'),'no global manager action from name search');
eq(pagination.createPendingReviewQueryPlans({role:'line_manager',userEmployeeId:'2',managedEmployeeIds:['77'],exactEmployeeId:'AA35'}).length,0,'unmanaged name selection has zero manager action streams');
check(session.buildEventDatasetCacheKey({role:'operation',userEmployeeId:'77',dataset:'range',range,exactEmployeeId:'AA35'})!==session.buildEventDatasetCacheKey({role:'operation',userEmployeeId:'77',dataset:'range',range,exactEmployeeId:'123'}),'name-selected identity does not reuse unrelated cache');
for(const text of ["collection(db, 'employeeDirectory')","orderBy('fullNameKey', 'asc')","startAt(term)","endAt(`${term}\\uf8ff`)","limit(EVENT_NAME_SEARCH_RESULT_LIMIT)","if (!screenMountedRef.current || sequence !== nameSearchSequenceRef.current",'setExactSearchEmployeeId(employee.employeeId)','onSubmitEditing={submitEventsSearch}','Find name'])check(source.includes(text),'screen bounded name search: '+text.slice(0,40));
for(const prohibited of ["getDocs(collection(db, 'shiftEvents'))","collection(db, 'employees'),\n        orderBy('fullNameKey'"])check(!source.includes(prohibited),'no unsafe wide scan: '+prohibited);
for(const name of ['app/EventsScreen.tsx','app/events/eventEmployeeNameSearch.ts','app/events/eventQueryPagination.ts']){
 const code=fs.readFileSync(path.join(base,name),'utf8');
 eq(ts.transpileModule(code,{fileName:name,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS},reportDiagnostics:true}).diagnostics?.length||0,0,'parse '+name);
}
console.log('EVENTS PREMIUM R4 NAME SEARCH: '+count+' checks PASS (local synthetic/source-backed, not device/emulator)');
require.extensions['.ts']=prev;
