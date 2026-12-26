from pathlib import Path
import json,hashlib,datetime,shutil,zipfile
R=Path(r'C:\Users\abdul\Downloads\DutySync-Consumption-Final-Closure-20261217-105842');D=Path(r'C:\projects\DutySync\artifacts\consumption-attendance-20261217'); dest=R/'resume/404-continuation';dest.mkdir(exist_ok=True)
load=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
guard=load(D/'continuation-preservation-check.json'); history=load(D/'404-history-metadata.json'); source=load(D/'404-source-diagnostic.json'); shape=load(D/'404-log-shape-review.json')
for name,expected in guard['preservedFileSHA256'].items():assert hashlib.sha256((R/name).read_bytes()).hexdigest()==expected
assert source['status']=='PASS' and guard['sixScheduledTasksExactlyUnchanged']
for p in D.iterdir():
 if p.is_file() and (p.name.startswith(('404-','diagnose-404','check-continuation-')) or p.name=='continuation-preservation-check.json'):shutil.copy2(p,dest/p.name)
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
diagnosis={'reviewedUtc':now,'status':'ROUTING_FAILURE_EXCLUDED_EXACT_APPLICATION_CAUSE_UNRECOVERABLE_FROM_RETAINED_LOGS','targetRequestsUtc':['2026-12-17T10:50:50.766822Z','2026-12-17T10:50:59.111089Z'],'established':['Both traces reach callable verification with auth VALID; app MISSING is also present on adjacent successful200 requests and is not a demonstrated cause.','Firebase callable serializer maps explicit HttpsError not-found to404; handled errors need not emit ERROR logs.','All8 explicit not-found containing functions are byte-equivalent to the captured serving parent.','A new isolated no-duty fixture reproduces identical404 for parent and candidate. This does not identify the two requests.'],'actualError':'HTTP404; original response error.code/error.message and request action were not retained in Cloud Logging. Exact original error message is unavailable.','safeAttempts':['Exact timestamp window and both trace payload schemas reviewed without saving user payloads.','Existing source delta/provenance reused; targeted8 not-found sites checked.','One new missing-duty diagnostic performed for parent and candidate; no completed tests repeated.','Bounded historical metadata reviewed:11 prior-revision404 and3 current-revision404, no pagination. Historical presence is not proof of identical cause.'],'alternativesNotAvailable':{'reconstructResponse':'Logging entries contain only request metadata and callable verification, not body/action; cannot reconstruct missing bytes.','replayAuthenticatedRequest':'Original action, payload and user context unknown; do not impersonate users or replay possible mutations.','change404To200':'Would mask missing-authority/resource errors and change compatibility/security behavior.','addProductionLogging':'Requires a new deployed revision; current instruction preserves active revisions. No instrumentation deployed.','repairRosterOrRecords':'Missing target identity/date is not established; no evidence justifies data mutation.'},'safeCorrectionApplied':'Corrected evidence path classification to /traineeAttendanceApi. No application/data fix is qualified.','requiredArtifactIfAvailable':'Sanitized original client action, error.code and error.message near13:50:50/13:50:59 Riyadh; no employee names, credentials or full request needed.','independentWork':'Correct stale matrix entries using existing evidence; preserve releases/tasks; maintain original unresolved OTA/source and compatibility gates.','productionModified':False}
(dest/'DIAGNOSIS.json').write_text(json.dumps(diagnosis,indent=2))
status=load(R/'resume/attendance-release/not-found-status-review.json')
for x in status['requests']:x['pathClass']='firebase_callable_path';x['path']='/traineeAttendanceApi'
status['classificationEvidence']='Existing pathSHA256 matches literal /traineeAttendanceApi; exact application action remains unknown.'
(R/'resume/attendance-release/not-found-status-review.json').write_text(json.dumps(status,indent=2))
matrix=load(R/'OPTIMIZATION-MATRIX.json');notes={
'Employees and Directory':('Existing installed SDK canonical-query listener sharing already verified; per-account lifecycle qualification cannot be inferred for exact active OTA source. Preserve bounded/version-aware loads and fresh authorization.','No new independent backend reduction is qualified; no client source recovery repeated.'),
'Firestore Index Fanout':('Existing53 READY composites and13 explained query shapes reused. Attendance release retains original date equality and limit; only a duplicate invocation is removed.','No index deletion or exemption qualifies without active legacy-client query coverage and write-cost evidence.'),
'Cloud Functions and Cloud Run':('Two independent immutable overlays released: educatorhubapi and traineeattendanceapi. Their active revisions and six scheduled tasks were read back unchanged in this continuation.','No additional runtime tuning qualifies without workload evidence. Production billed savings remain pending.'),
'Events Certification':('Existing source checks preserve fresh workbook/receipt and single-use publication epoch. Existing semantic evidence reused; no live workbook mutation performed.','No additional source-check bypass or cache change qualified; full live pipeline parity remains unproven.')}
for row in matrix:
 if row['component'] in notes:
  row['currentBehaviorAndEvidence'],row['remainingAssessment']=notes[row['component']]
  row['latestDecisionEvidence']='resume/404-continuation/DIAGNOSIS.json; existing component evidence retained'
 if row['component']=='Education Hub':row['rollbackMethod']='See existing ROLLBACK-PLAN.md; no rollback or redeploy performed in this continuation.'
(R/'OPTIMIZATION-MATRIX.json').write_text(json.dumps(matrix,indent=2))
b=load(R/'BATCH2-IMPLEMENTATION.json');b['components']=matrix;(R/'BATCH2-IMPLEMENTATION.json').write_text(json.dumps(b,indent=2))
cp=load(R/'resume/RESUME-CHECKPOINT.json');shutil.copy2(R/'resume/RESUME-CHECKPOINT.json',dest/'checkpoint-before.json');cp['lastContinuationUtc']=now;cp['404Diagnosis']=diagnosis;cp['completedThisContinuation'].extend(['Exact404 traces classified as requests reaching authenticated callable verification; body/action absence documented','New isolated missing-duty404 reproduction matches captured parent and deployed candidate; no existing tests repeated','Read-only verification confirms both active revisions and all six task actions/times unchanged','Stale directory/index/runtime matrix entries reconciled with existing evidence; no source extraction or audits repeated']);cp['nextActions']=[x for x in cp['nextActions'] if 'Two callable404s' not in x];cp['nextActions'].append('Resolve exact404 only if sanitized client error/action or other new evidence becomes available; do not mask404, mutate roster, replay unknown requests or redeploy instrumentation under current preservation instruction.');(R/'resume/RESUME-CHECKPOINT.json').write_text(json.dumps(cp,indent=2))
result=load(R/'RESULT.json');result['latestContinuation']=cp;result['lastContinuationUtc']=now;result['404DiagnosisEvidence']='resume/404-continuation/DIAGNOSIS.json';(R/'RESULT.json').write_text(json.dumps(result,indent=2))
t=load(R/'TEST-RESULTS.json');t['new404DiagnosticOnly']={'status':'PASS','missingDutyParentCandidateStatus':404,'exactProductionCause':'UNDETERMINED','existingSuccessfulSuitesRepeated':False,'localDiagnosticImportCorrection':'Absolute package subpath v1 did not resolve; corrected to installed framework common/providers/https.js before successful diagnostic.'};(R/'TEST-RESULTS.json').write_text(json.dumps(t,indent=2))
p=load(R/'PRODUCTION-VERIFICATION.json');p['latestReadOnlyPreservation']='resume/404-continuation/continuation-preservation-check.json';p['404Diagnosis']='resume/404-continuation/DIAGNOSIS.json';(R/'PRODUCTION-VERIFICATION.json').write_text(json.dumps(p,indent=2))
text='''## 404 continuation — releases and measurements preserved

Both target requests reached authenticated callable verification, excluding a failure to route to that handler. Eight explicit not-found sites remain unchanged from the captured serving parent. An isolated missing-duty fixture returns the same404 in parent and candidate. Historical metadata contains11 prior-revision404s and3 current-revision404s; this does not identify the cause of the two target requests.

Exact action and original response body are absent from retained logs. No error masking, roster mutation, authenticated replay, instrumentation deployment or regression-suite repetition was performed. A sanitized original client action/error.code/error.message is the specific missing artifact. Both active revisions and all six measurement actions/times were read back unchanged. See resume/404-continuation/DIAGNOSIS.json.

Remaining source/OTA, index-retention and live compatibility gates remain in force. Stale matrix text was corrected using existing evidence; no additional independently qualified source change was established. Future measurements remain pending; no production savings claimed.

'''
for name in ['MASTER-CHECKLIST.md','FINAL-REPORT.md']:
 p=R/name;p.write_text(text+p.read_text(encoding='utf8'),encoding='utf8')
with (R/'OUT-OF-SCOPE-FINDINGS.md').open('a',encoding='utf8') as f:f.write('\n'+text)
for name,expected in guard['preservedFileSHA256'].items():assert hashlib.sha256((R/name).read_bytes()).hexdigest()==expected
shutil.make_archive(str(R),'zip',R);z=Path(str(R)+'.zip');digest=hashlib.sha256(z.read_bytes()).hexdigest();Path(str(z)+'.sha256').write_text(digest+'  '+z.name+'\n')
with zipfile.ZipFile(z) as a:
 assert a.testzip() is None
 assert json.loads(a.read('resume/404-continuation/DIAGNOSIS.json'))['productionModified'] is False
print(json.dumps({'archiveIntegrity':'PASS','sixTaskDefinitionsPreserved':True,'bothActiveRevisionsPreserved':True,'protectedAndMeasurementFileHashesPreserved':True,'zipSHA256':digest,'404ExactCause':'MISSING_ORIGINAL_CLIENT_RESPONSE_AND_ACTION'}))
