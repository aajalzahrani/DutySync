"""Download exact deployed source archives for six migrated public callable Functions."""
import concurrent.futures as cf
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

EV = Path(__file__).resolve().parent
gcloud = shutil.which('gcloud')
assert gcloud
details = json.loads((EV/'LIVE-GENERATION-25-DETAILS.json').read_text(encoding='utf-8'))
targets = [x for x in details['rows'] if any('allUsers' in b.get('members',[]) for b in x['runIam'].get('bindings',[]))]
assert len(targets) == 6

def fetch(row):
    d = row['description']
    s = d['buildConfig']['source']['storageSource']
    uri = f"gs://{s['bucket']}/{s['object']}#{s['generation']}"
    dest = EV/f"recert-source-{row['name']}.zip"
    result = subprocess.run([gcloud,'storage','cp',uri,str(dest)],capture_output=True,text=True,timeout=180)
    if result.returncode:
        return {'name':row['name'],'error':result.stderr.strip(),'exitCode':result.returncode}
    data = dest.read_bytes()
    return {'name':row['name'],'source':uri,'file':dest.name,'bytes':len(data),
            'sha256':hashlib.sha256(data).hexdigest().upper(),
            'build':d['buildConfig']['build'],'revision':d['serviceConfig'].get('revision')}

with cf.ThreadPoolExecutor(max_workers=3) as pool: rows = list(pool.map(fetch,targets))
(EV/'LIVE-GENERATION-6-CALLABLE-SOURCES.json').write_text(json.dumps({'rows':rows},indent=2)+'\n',encoding='utf-8')
print(json.dumps(rows,indent=2))
