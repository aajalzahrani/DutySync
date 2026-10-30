'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const verify=require('./helpers/calendar-premium-contract.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../app/CalendarScreen.tsx'),'utf8');
verify(source);
for(const [from,to]of [["console.log('Orientee calendar preceptor load error:', error);","console.log('unexpected:', error);"],['trainerSelectionDate !== selectedDate','trainerSelectionDate === selectedDate'],['orienteeScheduleTrainerCoordinator.load(input)','orienteeScheduleTrainerCoordinator.peek(input)']]){
  assert(source.includes(from),'Mutation anchor must be present: '+from);
  assert.throws(()=>verify(source.replace(from,to)),'The frozen lifecycle must reject this unreviewed mutation');
}
console.log('PASS Calendar recovered historical lifecycle; reviewed diagnostic copy only; three real logic/copy mutations rejected');
