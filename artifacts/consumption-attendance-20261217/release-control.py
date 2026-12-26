from pathlib import Path
import json,subprocess,hashlib,datetime,urllib.request,urllib.error,sys,copy
D=Path(r'C:\projects\DutySync\artifacts\consumption-attendance-20261217');S='traineeattendanceapi';REV=S+'-con-report-18fac15b';c=json.loads((D/'candidate.json').read_text());mode=sys.argv[1]
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def gc(*args):
 command='& gcloud.cmd '+' '.join("'"+arg.replace("'","''")+"'" for arg in args)
 r=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',command],capture_output=True,text=True,check=True);return json.loads(r.stdout)
def service():return gc('run','services','describe',S,'--region=us-central1','--project=staff-request-app','--format=json')
def redact(s):
 for item in s['spec']['template']['spec']['containers']:
  for e in item.get('env',[]):
   if 'value'in e:e['valueSHA256']=hashlib.sha256(e.pop('value').encode()).hexdigest()
 return s
def save(name,data):(D/name).write_text(json.dumps(data,indent=2))
def iam():return hashlib.sha256(json.dumps(gc('run','services','get-iam-policy',S,'--region=us-central1','--project=staff-request-app','--format=json'),sort_keys=True).encode()).hexdigest()
def smoke(url):
 req=urllib.request.Request(url,data=b'{"data":{"action":"attendance_report_day"}}',headers={'Content-Type':'application/json'},method='POST')
 try:
  with urllib.request.urlopen(req,timeout=30) as r:return {'status':r.status,'body':r.read(4096).decode()}
 except urllib.error.HTTPError as e:return {'status':e.code,'body':e.read(4096).decode()}
def active(s):return [x for x in s['status']['traffic'] if x.get('percent',0)>0]
def same_config(s,before):
 left=copy.deepcopy(s['spec']['template']['spec']);right=copy.deepcopy(before['spec']['template']['spec'])
 for x in left['containers']+right['containers']:x.pop('image',None)
 assert left==right,'Runtime/environment/secret config drift'
 old=before['spec']['template']['metadata'].get('annotations',{});new=s['spec']['template']['metadata'].get('annotations',{});ignore={'run.googleapis.com/client-name','run.googleapis.com/client-version','run.googleapis.com/operation-id'}
 assert not [k for k in set(old)|set(new) if old.get(k)!=new.get(k) and k not in ignore],'Critical annotation drift'
if mode=='prepare':
 s=redact(service());a=active(s);assert len(a)==1 and a[0]['revisionName']==c['parentRevision'] and a[0]['percent']==100,'Serving source changed';save('service-before.json',s);save('before-iam.json',{'sha256':iam()});r=smoke('https://us-central1-staff-request-app.cloudfunctions.net/traineeAttendanceApi');assert r['status'] in [401,403];save('before-callable-smoke.json',r);print('PREPARE_PASS exact serving revision and config/IAM snapshot; original API denies missing authentication')
elif mode=='verify-candidate':
 s=redact(service());before=json.loads((D/'service-before.json').read_text());same_config(s,before);assert iam()==json.loads((D/'before-iam.json').read_text())['sha256'];a=active(s);assert len(a)==1 and a[0]['revisionName']==c['parentRevision'] and a[0]['percent']==100;tag=next(x for x in s['status']['traffic'] if x.get('tag')=='con-report');assert tag['revisionName']==REV and tag.get('percent',0)==0;assert next(x for x in s['status']['conditions'] if x['type']=='Ready')['status']=='True';r=smoke(tag['url']);assert r==json.loads((D/'before-callable-smoke.json').read_text()),'Auth contract drift';save('candidate-service.json',s);save('candidate-verification.json',{'status':'PASS','revision':REV,'trafficPercent':0,'specAndAnnotationsParity':True,'iamUnchanged':True,'authSmoke':r});print('CANDIDATE_VERIFICATION_PASS 0% traffic, config/IAM parity and identical auth denial')
elif mode=='activate':
 assert json.loads((D/'candidate-verification.json').read_text())['status']=='PASS';assert json.loads((D/'overlay-proof.json').read_text())['status']=='PASS';assert json.loads((D/'source-delta-review.json').read_text())['mutationHandlersUnchanged'];assert hashlib.sha256(Path(r'C:\projects\DutySync\functions\traineeAttendance.js').read_bytes().replace(b'\r\n',b'\n')).hexdigest()==c['sourceSHA256'];s=redact(service());prior=json.loads((D/'candidate-service.json').read_text());assert s['spec']==prior['spec'] and s['metadata']['generation']==prior['metadata']['generation'],'Concurrent update';requested=now();r=gc('run','services','update-traffic',S,'--to-revisions='+REV+'=100','--region=us-central1','--project=staff-request-app','--quiet','--format=json(status.traffic,status.conditions)');save('activation.json',{'requestedUtc':requested,'confirmedUtc':now(),'result':r});print('ACTIVATED; production verification pending')
elif mode=='verify-production':
 s=redact(service());same_config(s,json.loads((D/'service-before.json').read_text()));assert iam()==json.loads((D/'before-iam.json').read_text())['sha256'];a=active(s);assert len(a)==1 and a[0]['revisionName']==REV and a[0]['percent']==100;assert next(x for x in s['status']['conditions'] if x['type']=='Ready')['status']=='True';r=smoke('https://us-central1-staff-request-app.cloudfunctions.net/traineeAttendanceApi');assert r==json.loads((D/'before-callable-smoke.json').read_text());save('service-after.json',s);save('release-manifest.json',{'status':'PRODUCTION_RELEASE_VERIFIED_MEASUREMENT_PENDING','productionVerified':True,'verifiedReleaseUtc':now(),'targetService':S,'activeRevision':REV,'trafficPercent':100,'candidateImage':c['candidateImage'],'sourceSHA256':c['sourceSHA256'],'activation':json.loads((D/'activation.json').read_text()),'configurationAndIAMParity':True,'unauthenticatedCallableSmoke':r,'rollbackRevision':c['parentRevision'],'changedSource':'traineeAttendance.js: attendance_report_day only; mutation bodies/exports unchanged','tests':'emulator-final.log, source-delta-review.json, overlay-proof.json, successful candidate-image Node24 tests','productionSavingsMeasured':False});print('PRODUCTION_VERIFICATION_PASS 100%, Ready, config/IAM parity, public callable auth denial preserved')
else:raise ValueError('Unsupported mode')
