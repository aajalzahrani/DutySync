"use strict";
// Inverse proof for only the exact reviewed Event coverage change to Home.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const sha=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
const BEFORE="9812C9D465AF9DAE33B759AB970114A9FA01D4B2228E96D429CF6081D0F57F86";
const AFTER="FC3F0D62D024F2F18FE578DAB21485838881C1C4F6FB57968381C5FD2470DB4D";
// SHA-reviewed shift normalization was published after the Event coverage inverse.
// It changes two exact lines only; historical review must invert it first.
const SHIFT_AFTER="7A1626BE5BCE8FF71368AEB6101E9EA8EB481BFC5ABDEE5E708375C5B0ECFCD9";
const SHIFT_INVERSE=Object.freeze([
  ["own.shift === shiftInfo.shift.toLowerCase()","own.shift === shiftInfo.shift"],
  ["item.shift === shiftInfo.shift.toLowerCase()","item.shift === shiftInfo.shift"],
]);
const INVERSE=Object.freeze([["      session.viewAsKey || '',\n      homeRosterOrienteeMode ? 'orientee' : 'staff',\n","      isOrientee ? 'orientee' : 'staff',\n"],["      let resolved = manualAssignments.length\n","      const resolved = manualAssignments.length\n"],["        : preliminary;\n      // The attendance authority already applies Event coverage. Roster and\n      // manual assignments alone cannot represent an Event replacement.\n      if (!session.isViewAsActive || isViewAsEmployeePreview()) {\n        const preview = getViewAsRuntimeState();\n        const callable = httpsCallable(cloudFunctions, 'traineeAttendanceApi');\n        const response = await callable({\n          action: 'home_coverage',\n          dateKey: shiftInfo.date,\n          ...(session.isViewAsActive && preview.mode === 'employee'\n            ? { viewAsPreview: { mode: 'employee', employeeDocumentId: preview.employeeDocumentId } }\n            : {}),\n        });\n        if (requestId !== homeRosterLinkRequestRef.current) return;\n        const authority: any = response.data || {};\n        if (authority.contractVersion !== 1 || authority.dateKey !== shiftInfo.date) {\n          throw new Error('home_coverage_contract_mismatch');\n        }\n        if (homeRosterOrienteeMode) {\n          const own = authority.trainee;\n          const correctEmployee = own\n            && normalizeHomeRosterEmployeeId(own.traineeEmployeeId) === normalizeHomeRosterEmployeeId(employeeId);\n          if (correctEmployee && own.shift === shiftInfo.shift && own.trainer?.employeeId) {\n            resolved = {\n              ...resolved,\n              trainer: {\n                status: own.eventCoverageApplied ? 'manual' : 'matched',\n                name: String(own.trainer.name || ''),\n                code: String(own.trainer.code || ''),\n                expectedCode: String(own.trainer.code || ''),\n              },\n            };\n          } else if (resolved.displayShift?.isOrientee) {\n            // Fail closed when the authoritative preceptor relationship is unresolved.\n            resolved = { ...resolved, trainer: { status: 'not_found', name: '', code: '', expectedCode: '' } };\n          }\n        } else {\n          resolved = {\n            ...resolved,\n            trainees: (Array.isArray(authority.trainees) ? authority.trainees : [])\n              .filter((item: any) => item.shift === shiftInfo.shift)\n              .map((item: any) => ({\n                employeeId: String(item.employeeId || ''),\n                name: String(item.name || ''),\n                code: String(item.code || 'O'),\n              })).filter((item: any) => item.employeeId && item.name),\n          };\n        }\n      }\n","        : preliminary;\n"],["          setHomeRosterLink(homeRosterOrienteeMode && homeTodayShift ? {\n            displayShift: homeTodayShift, trainees: [], orienteeEntry: null,\n            orienteeArea: '', orienteeShift: '',\n            trainer: { status: 'not_found', name: '', code: '', expectedCode: '' },\n          } : null);\n","          setHomeRosterLink(null);\n"]]);
function undo(text){
 const digest=sha(text);
 if(digest===BEFORE)return text;
 let restored=text;
 if(digest===SHIFT_AFTER){
   for(const [now,previous] of SHIFT_INVERSE){
     assert.ok(now && restored.split(now).length===2,'Unreviewed shift-case lifecycle inverse');
     restored=restored.replace(now,previous);
   }
   assert.equal(sha(restored),AFTER,'Shift-case inverse must recover exact reviewed Event coverage lifecycle');
 }else{
   assert.equal(digest,AFTER,'Unreviewed Home lifecycle is not a supported coverage release');
 }
 for(const [now,previous] of INVERSE){
  assert.ok(now && restored.split(now).length===2,'Home inverse anchor missing or ambiguous');
  restored=restored.replace(now,previous);
 }
 assert.equal(sha(restored),BEFORE,'Home inverse must recover the original exact lifecycle');
 return restored;
}
module.exports={undo,BEFORE,AFTER,SHIFT_AFTER};
