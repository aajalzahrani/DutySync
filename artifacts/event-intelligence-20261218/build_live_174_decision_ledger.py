"""Classify every observed live B138 Function against the preserved 170-source contract."""
import json
from pathlib import Path

EV = Path(__file__).resolve().parent
draft = json.loads((EV / 'B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json').read_text(encoding='utf-8'))
builds = json.loads((EV / 'LIVE-BUILD-PROVENANCE.json').read_text(encoding='utf-8'))
four = {row['name']: row for row in builds['currentBuilds']}
rows = []
for item in draft['functions']:
    name = item['name']
    historical = item.get('historicalB138LocalSource')
    migration = item.get('migrationFromHistoricalContract') or {}
    exact = four.get(name)
    missing = []
    if historical is None:
        missing.append('Separate approved production source contract for added Google Drive Function')
    if migration.get('runtime'):
        missing.append('Production Node24 migration approval linking this build/revision to the approved batch')
    if migration.get('generation'):
        missing.append('Production Gen2 migration approval and trigger compatibility for this Function')
    if name == 'dutysyncWorkbookPortalB138':
        missing.append('Publication receipt tying active Gen1 v17 source to reviewed post-v4 changes')
    elif name == 'processGoogleDrivePortalReceiptB138':
        missing.append('Publication receipt tying active Gen1 v18 source to reviewed post-v3 changes')
    elif name in four:
        missing.append('Release receipt explicitly linking the current Cloud Build source archive and invocation policy')
    rows.append({
        'name': name, 'classification': 'GOOGLE_DRIVE_ADDITION' if exact else ('RUNTIME_OR_GENERATION_DRIFT' if missing else 'MATCHES_HISTORICAL_CONTRACT'),
        'historical': historical, 'current': {k:item.get(k) for k in ('generation','runtime','triggerObserved','triggerKeys','region','memoryMb','serviceAccount','build','revision','sourceObject','sourceArchiveSha256')},
        'drift': migration, 'googleDrivePurposeOwnerAuthorized': bool(exact),
        'sourceArchiveVerifiedAgainstCurrentBuild': bool(exact),
        'currentSourceSha256': exact.get('sourceArchiveSha256') if exact else None,
        'receiptReference': exact.get('receiptReference') if exact else None,
        'remainingEvidence': missing,
        'decision': 'OBSERVED_WITHOUT_RELEASE_AUTHORIZATION' if missing else 'METADATA_MATCHES_HISTORICAL',
    })
assert len(rows) == 174 and len({r['name'] for r in rows}) == 174
out = {'schema':1,'project':'staff-request-app','historicalSourceCount':170,'observedProductionCount':174,
       'purposeOfFourAdditionsOwnerAuthorized':True,'strictGateApproved':False,
       'node24PackageReview':'DutySync-Node24-V84-ZGuVcX/NODE24-V84-RESULT.json: productionAuthorization=false; productionMigration=HOLD',
       'portalReceiptReview':'DutySync-B138-PortalReceipt-04f51eae9d30/RESULT.json: portal v4 and receipt v3 published; current v17/v18 remain unlinked',
       'runtimeDriftNames':[r['name'] for r in rows if r['drift'].get('runtime')],
       'generationDriftNames':[r['name'] for r in rows if r['drift'].get('generation')],
       'rows':rows}
assert len(out['runtimeDriftNames']) == 141 and len(out['generationDriftNames']) == 25
(EV / 'LIVE-174-PER-FUNCTION-DECISION.json').write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
print({'count':len(rows),'runtimeDrift':len(out['runtimeDriftNames']),'generationDrift':len(out['generationDriftNames']),'additions':len(four)})
