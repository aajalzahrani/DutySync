"""One-time assembly from the already captured, reviewed production receipts."""
import importlib.util
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EV = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('verifier', ROOT / 'scripts/b138-production-infrastructure-gate.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)

live = json.loads((EV / 'live-functions-recert-current.json').read_text(encoding='utf-8'))
iam_receipt = json.loads((EV / 'LIVE-174-IAM-RECERT.json').read_text(encoding='utf-8'))
gen1 = json.loads((EV / 'LIVE-GEN1-29-BUILD-SOURCES.json').read_text(encoding='utf-8'))
assert len(live) == 174 and iam_receipt['count'] == 174 and not iam_receipt['errors']
iam = {row['name']: row for row in iam_receipt['rows']}
gen1_source = {row['name']: row for row in gen1['rows']}
extra_source = {row['name']: row for row in json.loads((EV / 'LIVE-BUILD-PROVENANCE.json').read_text(encoding='utf-8'))['currentBuilds']}
assert len(iam) == 174 and len(gen1_source) == 29
cli_rows = {}
for line in (EV / 'live-firebase-table-recert.txt').read_text(encoding='utf-8').splitlines():
    line = re.sub(r'\x1b\[[0-9;]*m', '', line)
    parts = [piece.strip() for piece in line.split('│') if piece.strip()]
    if len(parts) == 6 and parts[1] in ('v1', 'v2', 'run'):
        cli_rows[parts[0]] = dict(zip(('name', 'version', 'trigger', 'location', 'memory', 'runtime'), parts))
assert len(cli_rows) == 174

rows = []
for item in live:
    metadata = verifier.metadata(item)
    name = metadata['name'].split('/')[-1]
    assert metadata['state'] == 'ACTIVE' and metadata['build'] and metadata['serviceAccount']
    rec = iam[name]
    provenance = None
    if metadata['generation'] == 'v1':
        if name in gen1_source:
            g = gen1_source[name]
            assert g['buildStatus'] == 'SUCCESS' and metadata['build'].endswith('/' + g['build'])
            provenance = g['source']
        else:
            g = extra_source[name]
            assert g['buildStatus'] == 'SUCCESS' and metadata['build'].endswith('/' + g['buildId'])
            provenance = g['buildSource']
    else:
        assert metadata['source'] and metadata['source'].get('generation')
    assert cli_rows[name]['version'] == metadata['generation']
    assert cli_rows[name]['runtime'] == metadata['runtime']
    rows.append({'metadata': metadata, 'firebaseCli': cli_rows[name],
                 'iam': {'functionIam': verifier.bindings(rec['functionIam']),
                         'runIam': verifier.bindings(rec['runIam']) if rec['runIam'] is not None else None},
                 'gen1BuildSource': provenance})
rows.sort(key=lambda row: row['metadata']['name'])
assert sum(row['metadata']['generation'] == 'v2' for row in rows) == 143
assert sum(row['metadata']['runtime'] == 'nodejs24' for row in rows) == 143

result = {
    'schema': 1, 'project': 'staff-request-app', 'kind': 'owner-approved-current-production-recertification',
    'localSourceExportCount': 170, 'productionCount': 174,
    'ownerAuthorization': 'C:/Users/abdul/.codex/attachments/69007fe0-59d7-4e16-a0d2-c91f1f103cd0/Pasted text.txt',
    'reviewedReceipt': 'artifacts/event-intelligence-20261218/LIVE-174-IAM-RECERT.json',
    'projectRunInvoker': [{'role': 'roles/run.invoker',
                           'members': ['serviceAccount:440521834388-compute@developer.gserviceaccount.com'],
                           'condition': None}],
    'functions': rows,
}
target = ROOT / 'scripts/b138-protection/production-infrastructure.b138.json'
target.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'{target}: {len(rows)} fixed rows')
