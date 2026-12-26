import hashlib
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent
previous = json.loads((root / 'REVIEWED-LIVE-INFRASTRUCTURE.json').read_text(encoding='utf-8'))
current = json.loads((root / 'live-functions-gcloud-refresh-20261220.json').read_text(encoding='utf-8'))
provenance = json.loads((root / 'LIVE-BUILD-PROVENANCE.json').read_text(encoding='utf-8'))
old_by_name = {r['name']: r for r in previous['functions']}
new_by_name = {r['name'].rsplit('/', 1)[-1]: r for r in current}
build_by_name = {r['name']: r for r in provenance['currentBuilds']}
assert len(old_by_name) == len(new_by_name) == 174
rows = []
for name, row in sorted(new_by_name.items()):
    old = old_by_name[name]
    gen = 'v2' if row.get('environment') == 'GEN_2' else 'v1'
    runtime = row.get('buildConfig', {}).get('runtime') if gen == 'v2' else row.get('runtime')
    build = row.get('buildConfig', {}).get('build') if gen == 'v2' else row.get('buildName')
    revision = row.get('serviceConfig', {}).get('revision') if gen == 'v2' else row.get('versionId')
    account = row.get('serviceConfig', {}).get('serviceAccountEmail') if gen == 'v2' else row.get('serviceAccountEmail')
    source = row.get('buildConfig', {}).get('sourceProvenance', {}).get('resolvedStorageSource') if gen == 'v2' else None
    mismatches = []
    for key, new, prior in [('generation', gen, old['generation']), ('runtime', runtime, old['runtime']), ('build', build, old['build']), ('revision', str(revision), str(old['revision'])), ('serviceAccount', account, old['serviceAccount'])]:
        if new != prior:
            mismatches.append(key)
    if source and source != old['sourceObject']:
        mismatches.append('sourceObject')
    source_sha = None
    if name in build_by_name:
        archive = root / f'live-source-{name}.zip'
        source_sha = hashlib.sha256(archive.read_bytes()).hexdigest().upper()
        if source_sha != build_by_name[name]['sourceArchiveSha256']:
            mismatches.append('sourceArchiveSha256')
        if not build.endswith(build_by_name[name]['buildId']):
            mismatches.append('buildId')
    rows.append({'name': name, 'generation': gen, 'runtime': runtime, 'build': build, 'revision': revision, 'serviceAccount': account, 'sourceObject': source or old['sourceObject'], 'sourceArchiveSha256': source_sha or old.get('sourceArchiveSha256'), 'priorReviewMismatches': mismatches})
result = {'project': 'staff-request-app', 'readOnly': True, 'count': len(rows), 'generationCounts': dict(Counter(x['generation'] for x in rows)), 'runtimeCounts': dict(Counter(x['runtime'] for x in rows)), 'mismatchCount': sum(bool(x['priorReviewMismatches']) for x in rows), 'mismatchNames': [x['name'] for x in rows if x['priorReviewMismatches']], 'fourSourceHashesVerified': all(x['sourceArchiveSha256'] for x in rows if x['name'] in build_by_name), 'rows': rows}
(root / 'LIVE-174-CURRENT-RECONCILIATION.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['count', 'generationCounts', 'runtimeCounts', 'mismatchCount', 'mismatchNames', 'fourSourceHashesVerified']}, indent=2))
