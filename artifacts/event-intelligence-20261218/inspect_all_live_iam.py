"""Read-only IAM inventory for all 174 active Functions and their Gen2 Run services."""
import concurrent.futures as cf
import datetime as dt
import json
import shutil
import subprocess
from pathlib import Path

EV=Path(__file__).resolve().parent
gcloud=shutil.which('gcloud')
assert gcloud
items=json.loads((EV/'live-functions-recert-current.json').read_text(encoding='utf-8'))
assert len(items)==174
PROJECT='staff-request-app'
OUT=EV/'LIVE-174-IAM-RECERT.json'

def policy(args):
    p=subprocess.run([gcloud,*args,'--format=json'],capture_output=True,text=True,
                     encoding='utf-8',errors='replace',timeout=100)
    if p.returncode: return {'error':p.stderr.strip(),'exitCode':p.returncode}
    try: return json.loads(p.stdout)
    except Exception as exc: return {'error':str(exc),'exitCode':p.returncode,'stdout':p.stdout[:300]}

def inspect(item):
    name=item['name'].split('/')[-1]
    gen2=item.get('environment')=='GEN_2'
    region=item['name'].split('/locations/')[1].split('/')[0]
    args=['functions','get-iam-policy',name]
    if gen2: args.append('--gen2')
    function_policy=policy(args+['--region',region,'--project',PROJECT])
    service=item.get('serviceConfig',{}).get('service','').split('/')[-1] if gen2 else ''
    run_policy=policy(['run','services','get-iam-policy',service,'--region',region,'--project',PROJECT]) if service else None
    return {'name':name,'generation':'v2' if gen2 else 'v1','region':region,
            'runService':service or None,'functionIam':function_policy,'runIam':run_policy}

rows=[]
with cf.ThreadPoolExecutor(max_workers=6) as pool:
    futures={pool.submit(inspect,item):item['name'].split('/')[-1] for item in items}
    for future in cf.as_completed(futures):
        try: rows.append(future.result())
        except Exception as exc: rows.append({'name':futures[future],'error':str(exc)})
        if len(rows)%25==0:
            OUT.write_text(json.dumps({'checkedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),
                                       'project':PROJECT,'readOnly':True,'rows':sorted(rows,key=lambda x:x['name'])},indent=2)+'\n',encoding='utf-8')
            print(f'IAM read {len(rows)}/174',flush=True)
rows.sort(key=lambda x:x['name'])
errors=[(r['name'],k,v.get('error')) for r in rows for k,v in r.items() if isinstance(v,dict) and v.get('error')]
errors += [(r['name'],'inspect',r['error']) for r in rows if 'error' in r]
OUT.write_text(json.dumps({'checkedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),
                           'project':PROJECT,'readOnly':True,'count':len(rows),'errors':errors,'rows':rows},indent=2)+'\n',encoding='utf-8')
print(json.dumps({'count':len(rows),'errors':errors,'publicFunctions':[r['name'] for r in rows if any('allUsers' in b.get('members',[]) for b in r.get('functionIam',{}).get('bindings',[]))],
                  'publicRun':[r['name'] for r in rows if any('allUsers' in b.get('members',[]) for b in (r.get('runIam') or {}).get('bindings',[]))]},indent=2))
