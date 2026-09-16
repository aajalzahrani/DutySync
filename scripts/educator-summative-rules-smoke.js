'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = process.env.DUTYSYNC_PROJECT_ROOT || process.env.DUTYSYNC_SUMMATIVE_BUILD_ROOT || path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const rules=read('firestore.rules'), index=read('functions/index.js'), app=read('App.tsx'), home=read('app/HomeScreen.tsx'), hub=read('app/EducatorHubScreen.tsx'), matrix=read('docs/navigation-route-back-matrix.csv'), guard=read('app/viewAs/guardedFunctions.ts'), backend=read('functions/educatorSummative.js'), myList=read('app/MyEvaluationsScreen.tsx'), myDetails=read('app/MyEvaluationDetailsScreen.tsx');
let passed=0; function check(name,fn){fn();passed++;console.log(`PASS ${name}`);}
check('Educator Hub training namespace is direct-client denied',()=>assert.match(rules,/match \/educatorHub\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/));
check('generic authenticated catch-all explicitly excludes educatorHub',()=>assert.match(rules,/collectionId != ['"]educatorHub['"]/));
check('Educational Activities rules remain independently present',()=>assert.match(rules,/match \/educationalActivities\/\{activityId\}/));
check('new callable remains separately registered from legacy educatorHubApi',()=>{assert.match(index,/createEducatorSummativeCallable/);assert.match(index,/exports\.educatorSummativeApi = functions\.https\.onCall\(educatorSummativeCallable\)/);assert.match(index,/exports\.educatorHubApi = functions\.https\.onCall\(educatorHubCallable\)/);});
for(const route of ['EducatorEvaluationCenter','EducatorSummative','EducatorEvaluationDetails','EducatorTrainingDashboard','MyEvaluations','MyEvaluationDetails']){check(`App registers ${route}`,()=>assert(new RegExp(`name=["']${route}["']`).test(app)));check(`navigation matrix covers ${route}`,()=>assert(matrix.includes(`${route},`)));}
check('Home shows My Evaluations to real or employee-View-As orientee but never Demo/Showcase',()=>{const pos=home.indexOf('<MyEvaluationsHomeCard');assert(pos>0);const start=home.lastIndexOf('{!showcase',pos);assert(start>=0);const block=home.slice(start,pos+150);assert.match(block,/^\{!showcase\s*&&\s*!isDemoUser\(user\)\s*&&\s*isOrientee\s*&&\s*\(/);assert.doesNotMatch(block,/!session\.isViewAsActive/);});
check('guard allows only action-scoped Summative View As reads',()=>{assert.match(guard,/SUMMATIVE_VIEW_AS_READ_ACTIONS/);for(const action of ['my_summary','my_list','my_details'])assert(guard.includes(`'${action}'`),action);assert.match(guard,/name === 'educatorSummativeApi'/);assert.match(guard,/isSummativeViewAsRead\(callableName, data\)/);assert.doesNotMatch(guard,/VIEW_AS_READ_ONLY_CALLABLES[\s\S]{0,600}educatorSummativeApi/);});
check('View As payload is attached only to accepted Summative read actions',()=>{assert.match(guard,/const summativeRead = isSummativeViewAsRead\(name, data\)/);assert.match(guard,/!educatorRead && !summativeRead/);});
check('View As My Evaluations UI is read-only',()=>{assert.match(myList,/const\s+preview\s*=\s*session\.isViewAsActive/);assert.match(myDetails,/const\s+preview\s*=\s*session\.isViewAsActive/);assert.match(myDetails,/submitting\s*\|\|\s*preview/);});
check('8994 Owner-level authority is server-side',()=>assert.match(backend,/actor\.role === 'owner' \|\| actor\.employeeId === '8994'/));
check('Educator Hub landing remains wired to independent Summative tool',()=>{assert.match(hub,/EducatorHubToolCards/);assert.match(hub,/EducatorEvaluationCenter/);});
console.log(`EDUCATOR SUMMATIVE v1.1 RULES + VIEW-AS WIRING SMOKE: ${passed} checks passed`);
