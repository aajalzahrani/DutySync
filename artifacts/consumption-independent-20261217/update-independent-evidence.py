from pathlib import Path
import json,hashlib,shutil,datetime,zipfile
R=Path(r'C:\Users\abdul\Downloads\DutySync-Consumption-Final-Closure-20261217-105842');D=Path(r'C:\projects\DutySync\artifacts\consumption-independent-20261217');W=Path(r'C:\projects\DutySync');dest=R/'resume/independent-continuation';dest.mkdir(exist_ok=True)
load=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
t=load(D/'differential-coverage-results.json');assert t['status']=='PASS' and len(t['outcomes'])==7
for name,value in t['sourceSHA256'].items():assert hashlib.sha256((W/name).read_bytes()).hexdigest()==value
previousGuard=load(R/'resume/404-continuation/continuation-preservation-check.json')
for name,value in previousGuard['preservedFileSHA256'].items():assert hashlib.sha256((R/name).read_bytes()).hexdigest()==value
for p in D.iterdir():
 if p.is_file():shutil.copy2(p,dest/p.name)
shutil.copy2(W/'scripts/consumption-differential-coverage-emulator.cjs',dest/'consumption-differential-coverage-emulator.cjs')
now=datetime.datetime.now(datetime.timezone.utc).isoformat();decision={'completedUtc':now,'status':'LOCAL_EXISTING_DIFFERENTIAL_OPTIMIZATION_QUALIFIED','test':'differential-coverage-results.json','realFirestoreEmulator':True,'newCases':7,'existingSuccessfulTestsRepeated':False,'productionSourceModified':False,'productionCalls':0,'stagedServicesTouched':0,'publishedRevisionsChanged':False,'scheduledMeasurementsChanged':False,'remainingBoundaries':['Tested existing local coverage reconciliation core; workbook download/parse/publication/authentication are outside this new fixture.','Local source files include pre-existing edits; their exact hashes are pinned, not asserted equal to the active synchronization function. No full-source build or deploy is qualified.','Current31-day same-epoch path already skips62 possible writes; proof lookups and fresh import-epoch writes are retained for integrity.','Live-source provenance and controlled live Drive regression remain existing holds. No source recovery search repeated.'],'environmentNotes':['firebase executable unavailable; used already-installed Firestore emulator JAR bound to127.0.0.1 with demo project and strict single-project mode. Only that child process was stopped.','Initial SDK metadata probe was denied EACCES169.254.169.254:80; test still passed against localhost. No production data operation occurred. Reusable launcher now sets installed-supported METADATA_SERVER_DETECTION=none; no suite rerun for this launcher-only change.'],'404Dependency':False}
(dest/'DECISION.json').write_text(json.dumps(decision,indent=2))
matrix=load(R/'OPTIMIZATION-MATRIX.json')
for row in matrix:
 if row['component']=='Google Drive Differential Synchronization':
  row['localCoreQualification']='VERIFIED_ALREADY_OPTIMIZED_LOCAL';row['latestTargetedEvidence']='resume/independent-continuation/differential-coverage-results.json';row['currentBehaviorAndEvidence']='Existing local coverage import core: identical31days skips31 roster/proof pairs (0writes), single changed day writes1pair, damaged night data or missing proof repairs1pair, new import epoch refreshes all31pairs. Actual local SDK emulator7cases PASS; not full live Drive/source equivalence.';row['remainingAssessment']='Preserve proven same-epoch skip and source/attestation checks. Full active sync-source provenance and controlled live pipeline regression remain unproven; no new product modification or deployment qualified.'
(R/'OPTIMIZATION-MATRIX.json').write_text(json.dumps(matrix,indent=2))
b=load(R/'BATCH2-IMPLEMENTATION.json');b['components']=matrix;b['latestIndependentQualification']='resume/independent-continuation/DECISION.json';(R/'BATCH2-IMPLEMENTATION.json').write_text(json.dumps(b,indent=2))
results=load(R/'TEST-RESULTS.json');results['independentDifferentialCoverage']={'status':'PASS','cases':7,'evidence':'resume/independent-continuation/differential-coverage-results.json','alreadySuccessfulTestsRepeated':False,'scope':'Local existing coverage reconciliation with actual Firestore emulator; not production or full Drive pipeline'};(R/'TEST-RESULTS.json').write_text(json.dumps(results,indent=2))
cp=load(R/'resume/RESUME-CHECKPOINT.json');shutil.copy2(R/'resume/RESUME-CHECKPOINT.json',dest/'checkpoint-before.json');cp['lastContinuationUtc']=now;cp['completedThisContinuation'].append('Independent Google Drive local coverage differential core:7new actual-emulator cost/integrity cases PASS; source unchanged, no404 dependency, no completed tests rerun');cp['independentDifferentialQualification']=decision;cp['remainingSafetyHolds']['Google Drive Differential Synchronization']='Local core qualified in7new SDK-emulator scenarios, including31-day chunk boundary, same-epoch0writes, single-day2writes, tamper/missing-proof repair and fresh-epoch full refresh. Full active sync-source equivalence and live Drive ingestion remain unproven; preserve existing source checks and do not redeploy.';(R/'resume/RESUME-CHECKPOINT.json').write_text(json.dumps(cp,indent=2))
r=load(R/'RESULT.json');r['latestContinuation']=cp;r['lastContinuationUtc']=now;r['latestIndependentQualification']='resume/independent-continuation/DECISION.json';(R/'RESULT.json').write_text(json.dumps(r,indent=2))
text='''## Independent continuation — differential coverage qualified locally

A new actual-local-Firestore fixture closes7 previously unmeasured coverage reconciliation cases without404 details or product changes. Reimporting31 identical days in the same epoch writes0 documents; changing1day writes only the roster/proof pair (2documents). Damaged night staffing and missing attestation each repair1pair. A new import epoch intentionally refreshes31pairs; repeating that epoch again writes0. Query/returned-document counts are in resume/independent-continuation/differential-coverage-results.json and are not billed-production reads.

Existing optimization is sufficient for this local core. Active synchronization-source equivalence and full live Drive ingestion remain unproven; this fixture does not close those production gates. No completed test, source extraction, OTA search, deployed revision, scheduled measurement or staged service was repeated/changed. Other existing component holds remain independent of404. No production savings claimed.

'''
for name in ['MASTER-CHECKLIST.md','FINAL-REPORT.md']:
 p=R/name;p.write_text(text+p.read_text(encoding='utf8'),encoding='utf8')
for name,value in previousGuard['preservedFileSHA256'].items():assert hashlib.sha256((R/name).read_bytes()).hexdigest()==value
shutil.make_archive(str(R),'zip',R);z=Path(str(R)+'.zip');digest=hashlib.sha256(z.read_bytes()).hexdigest();Path(str(z)+'.sha256').write_text(digest+'  '+z.name+'\n')
with zipfile.ZipFile(z) as a:
 assert a.testzip() is None
 assert json.loads(a.read('resume/independent-continuation/differential-coverage-results.json'))['status']=='PASS'
print(json.dumps({'archiveIntegrity':'PASS','newTargetedCases':7,'productSourcesUnchanged':True,'productionSavingsMeasured':False,'protectedAndMeasurementFilesPreserved':True,'zipSHA256':digest}))
