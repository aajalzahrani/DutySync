"""Read-only exact metadata and invocation policy for the 25 Gen2 migration rows."""
import concurrent.futures as cf
import datetime as dt
import json
import shutil
import subprocess
from pathlib import Path

EV = Path(__file__).resolve().parent
PROJECT = 'staff-request-app'
gcloud = shutil.which('gcloud')
assert gcloud
ledger = json.loads((EV/'LIVE-174-PER-FUNCTION-DECISION.json').read_text(encoding='utf-8'))
names = ledger['generationDriftNames']
assert len(names) == 25

def call(args):
    result = subprocess.run([gcloud, *args, '--format=json'], capture_output=True, text=True,
                            encoding='utf-8', errors='replace', timeout=90)
    if result.returncode:
        return {'error': result.stderr.strip(), 'exitCode': result.returncode}
    try: return json.loads(result.stdout)
    except Exception as exc: return {'error': f'JSON parse: {exc}', 'exitCode': result.returncode}

def inspect(name):
    desc = call(['functions','describe',name,'--gen2','--region','us-central1','--project',PROJECT])
    service = str(desc.get('serviceConfig',{}).get('service','')).split('/')[-1]
    function_iam = call(['functions','get-iam-policy',name,'--gen2','--region','us-central1','--project',PROJECT])
    run_iam = call(['run','services','get-iam-policy',service,'--region','us-central1','--project',PROJECT]) if service else {'error':'missing service'}
    return {'name':name,'description':desc,'functionIam':function_iam,'runIam':run_iam}

with cf.ThreadPoolExecutor(max_workers=5) as pool:
    rows = list(pool.map(inspect, names))
out = {'checkedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),'project':PROJECT,
       'readOnly':True,'count':len(rows),'rows':rows}
(EV/'LIVE-GENERATION-25-DETAILS.json').write_text(json.dumps(out,indent=2)+'\n',encoding='utf-8')
errors = [(x['name'],k,v['error']) for x in rows for k,v in x.items() if isinstance(v,dict) and 'error' in v]
print(json.dumps({'count':len(rows),'errors':errors,'withEventTrigger':sum('eventTrigger' in x['description'] for x in rows),
                  'runPublic': [x['name'] for x in rows if any('allUsers' in b.get('members',[]) or 'allAuthenticatedUsers' in b.get('members',[]) for b in x['runIam'].get('bindings',[]))]},indent=2))
