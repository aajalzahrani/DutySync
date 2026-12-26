"""Read-only Cloud Build source provenance for 29 Gen1 rows absent from gcloud list."""
import concurrent.futures as cf
import json
import shutil
import subprocess
from pathlib import Path

EV=Path(__file__).resolve().parent
gcloud=shutil.which('gcloud')
assert gcloud
draft=json.loads((EV/'B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json').read_text(encoding='utf-8'))
targets=[x for x in draft['functions'] if x.get('sourceObject') is None]
assert len(targets)==29

def fetch(row):
    build=row['build'].split('/')[-1]
    p=subprocess.run([gcloud,'builds','describe',build,'--region','us-central1','--project','staff-request-app','--format=json'],
                     capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=90)
    if p.returncode: return {'name':row['name'],'build':build,'error':p.stderr.strip()}
    d=json.loads(p.stdout)
    return {'name':row['name'],'build':build,'buildStatus':d.get('status'),
            'buildCreated':d.get('createTime'),'source':d.get('substitutions',{}).get('_GOOGLE_LABEL_SOURCE'),
            'runtime':d.get('substitutions',{}).get('_GOOGLE_RUNTIME')}

with cf.ThreadPoolExecutor(max_workers=5) as pool: rows=list(pool.map(fetch,targets))
(EV/'LIVE-GEN1-29-BUILD-SOURCES.json').write_text(json.dumps({'rows':rows},indent=2)+'\n',encoding='utf-8')
print(json.dumps({'count':len(rows),'errors':[x for x in rows if 'error' in x],
                  'missingSource':[x['name'] for x in rows if not x.get('source')],
                  'nonSuccess':[x['name'] for x in rows if x.get('buildStatus')!='SUCCESS']},indent=2))
