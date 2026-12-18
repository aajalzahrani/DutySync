import subprocess,json,urllib.request,hashlib
from pathlib import Path
D=Path(r'C:\projects\DutySync\artifacts\consumption-attendance-20261217')
token=subprocess.check_output(['gcloud.cmd','auth','print-access-token'],text=True,shell=True).strip()
def query(f):
 data=json.dumps({'resourceNames':['projects/staff-request-app'],'filter':f,'orderBy':'timestamp asc','pageSize':1000}).encode()
 req=urllib.request.Request('https://logging.googleapis.com/v2/entries:list',data=data,headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=60) as r:return json.load(r)
f='resource.type="cloud_run_revision" AND resource.labels.service_name="traineeattendanceapi" AND timestamp>="2026-12-17T10:50:49Z" AND timestamp<="2026-12-17T10:51:02Z"'
raw=query(f);out=[]
for e in raw.get('entries',[]):
 j=e.get('jsonPayload',{}); h=e.get('httpRequest',{}); text=e.get('textPayload','')
 out.append({'timestamp':e.get('timestamp'),'logName':e.get('logName','').split('/')[-1],'severity':e.get('severity'),'revision':e.get('resource',{}).get('labels',{}).get('revision_name'),'status':h.get('status'),'trace':e.get('trace'),'payloadKeys':list(j),'message':j.get('message') if j.get('message') in ['Callable request verification passed','Callable request verification failed'] else None,'verification':j.get('verifications'),'textLength':len(text),'textSHA256':hashlib.sha256(text.encode()).hexdigest() if text else None})
(D/'404-log-shape-review.json').write_text(json.dumps({'entries':out,'nextPage':bool(raw.get('nextPageToken'))},indent=2)); print(json.dumps(out,indent=2))
