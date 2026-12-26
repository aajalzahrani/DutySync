import json,subprocess,datetime,hashlib
from pathlib import Path
D=Path(r'C:\projects\DutySync\artifacts\consumption-attendance-20261217');root=Path(r'C:\Users\abdul\Downloads\DutySync-Consumption-Final-Closure-20261217-105842')
def ps(command):return subprocess.check_output(['powershell.exe','-NoProfile','-NonInteractive','-Command',command],text=True)
tasks=json.loads(ps("Get-ScheduledTask -TaskName 'DutySync-Consumption-20261217*' | Sort-Object TaskName | ForEach-Object { [pscustomobject]@{ TaskName=$_.TaskName; State=[int]$_.State; Starts=$_.Triggers[0].StartBoundary; ActionArguments=$_.Actions[0].Arguments } } | ConvertTo-Json -Depth 5"))
previous=json.loads((D/'measurement-tasks-all.json').read_text(encoding='utf-8-sig')); assert tasks==previous,'Scheduled task drift; no repair attempted'
services={}
for name,rev in [('educatorhubapi','educatorhubapi-con-reuse-71e16684'),('traineeattendanceapi','traineeattendanceapi-con-report-18fac15b')]:
 s=json.loads(ps("& gcloud.cmd run services describe '"+name+"' --region=us-central1 --project=staff-request-app '--format=json(status.traffic,status.latestReadyRevisionName)'")); active=[x for x in s['status']['traffic'] if x.get('percent',0)>0];assert len(active)==1 and active[0]['revisionName']==rev and active[0]['percent']==100;services[name]=s['status']
protected=['PROTECTED-COMPONENTS.json','resume/RELEASE-MEASUREMENT-LEDGER.json','resume/measure-consumption.cjs','resume/Install-Verified-Release-Measurements.ps1']
out={'verifiedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sixScheduledTasksExactlyUnchanged':True,'tasks':tasks,'services':services,'preservedFileSHA256':{p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in protected},'operations':'Read-only metadata; no auth smoke, deployment, traffic update, task installation or completed regression suite repeated'}
(D/'continuation-preservation-check.json').write_text(json.dumps(out,indent=2));print(json.dumps({'sixTasksUnchanged':True,'bothActiveRevisionsUnchanged':True,'metadataOnly':True}))
