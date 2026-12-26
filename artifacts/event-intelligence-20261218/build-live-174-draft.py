import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
current = json.loads((out / 'LIVE-174-CURRENT-RECONCILIATION.json').read_text())
firebase = json.loads((out / 'live-functions-refresh-20261220.json').read_text())['result']
prior = json.loads((out / 'REVIEWED-LIVE-INFRASTRUCTURE.json').read_text())
historical = json.loads((root / 'scripts/b138-protection/firebase-production-release-gate.b138.contract.json').read_text())
builds = {row['name']: row for row in json.loads((out / 'LIVE-BUILD-PROVENANCE.json').read_text())['currentBuilds']}
fby = {row['id']: row for row in firebase}
old = {row['name']: row for row in prior['functions']}
exp = {row['name']: row for row in historical['expectedFunctions']}
records = []
for row in current['rows']:
    name = row['name']
    fb = fby[name]
    trigger_keys = sorted(key for key in fb if key.endswith('Trigger'))
    legacy = exp.get(name)
    migration = {'generation': legacy and legacy['version'] != row['generation'], 'runtime': legacy and legacy['runtime'] != row['runtime']}
    pinned = builds.get(name)
    record = {
        'name': name, 'region': fb['region'], 'generation': row['generation'], 'runtime': row['runtime'],
        'triggerKeys': trigger_keys, 'triggerObserved': old[name]['triggerObserved'],
        'entryPoint': fb.get('entryPoint'), 'memoryMb': fb.get('availableMemoryMb'),
        'revision': row['revision'], 'build': row['build'], 'sourceObject': row['sourceObject'],
        'sourceArchiveSha256': row['sourceArchiveSha256'], 'serviceAccount': row['serviceAccount'],
        'historicalB138LocalSource': legacy, 'migrationFromHistoricalContract': migration,
        'review': {
            'metadataMatchesPriorReadOnlyInventory': not row['priorReviewMismatches'],
            'exactCurrentArchiveVerified': bool(pinned),
            'authorizationTests': ['portal-current-negative.log', 'portal-current-integration.log'] if name == 'dutysyncWorkbookPortalB138' else ['drive-current-auth-shape.log'] if name == 'googleDriveScheduleSyncApi' else [],
            'deploymentAuthorizationReceiptVerified': False if migration['generation'] or migration['runtime'] or name in {'dutysyncWorkbookPortalB138','processGoogleDrivePortalReceiptB138'} else None,
        },
    }
    if pinned:
        record['review']['sourceArchiveSha256MatchesPinnedBuild'] = hashlib.sha256((out / f'live-source-{name}.zip').read_bytes()).hexdigest().upper() == pinned['sourceArchiveSha256']
        record['review']['functionIam'] = json.loads((out / f'live-iam-refresh-{name}.json').read_text()).get('bindings', [])
        service = {'googleDriveScheduleSyncApi': 'googledriveschedulesyncapi', 'processGoogleDriveScheduleSync': 'processgoogledriveschedulesync'}.get(name)
        record['review']['runIam'] = json.loads((out / f'live-run-iam-refresh-{service}.json').read_text()).get('bindings', []) if service else []
    records.append(record)
assert len(records) == 174
draft = {
    'schema': 1, 'project': 'staff-request-app', 'kind': 'reviewed-production-infrastructure-candidate',
    'notApprovedForStrictGate': True,
    'reason': 'Exact 174-row metadata is stable and four source archives/IAM are pinned, but current Gen1 v17/v18 semantic authorization receipts and bulk Node24/Gen2 production migration approval are not proven by local candidate-only receipts.',
    'localSourceExportCount': 170, 'deployedCount': 174, 'historicalContractsPreserved': True,
    'extraFunctionNames': sorted(set(fby) - set(exp)),
    'runtimeDriftCount': sum(bool(x['migrationFromHistoricalContract']['runtime']) for x in records),
    'generationDriftCount': sum(bool(x['migrationFromHistoricalContract']['generation']) for x in records),
    'evidence': ['live-functions-refresh-20261220.json', 'live-functions-gcloud-refresh-20261220.json', 'LIVE-174-CURRENT-RECONCILIATION.json', 'LIVE-BUILD-PROVENANCE.json', 'FIREBASE-LIVE-EVIDENCE-RECOVERY.json'],
    'functions': records,
}
(out / 'B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json').write_text(json.dumps(draft, indent=2) + '\n')
print(json.dumps({key: draft[key] for key in ['deployedCount','localSourceExportCount','extraFunctionNames','runtimeDriftCount','generationDriftCount','notApprovedForStrictGate']}, indent=2))
