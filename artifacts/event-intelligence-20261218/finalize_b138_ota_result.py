import datetime as dt
import json
from collections import Counter
from pathlib import Path

ev = Path(__file__).resolve().parent
pre = json.loads((ev / 'B138-PRODUCTION-OTA-PREPUBLICATION.json').read_text(encoding='utf-8'))
pub = json.loads((ev / 'B138-PRODUCTION-OTA-PUBLICATION.json').read_text(encoding='utf-8'))
post = json.loads((ev / 'B138-PRODUCTION-OTA-POST-VERIFICATION.json').read_text(encoding='utf-8'))
assert pub['status'] == 'PUBLISHED' and post['status'] == 'VERIFIED'
strict = (ev / 'production-ota-final-gates/firebase-strict-final.log').read_text(encoding='utf-8', errors='replace')
assert 'DUTYSYNC FIREBASE PRODUCTION RELEASE GATE: PASS' in strict and 'Production blockers: 0' in strict
gates = json.loads((ev / 'B138-PRODUCTION-OTA-FINAL-GATES.json').read_text(encoding='utf-8'))
assert all(row['exit'] == 0 for row in gates if row['name'] != 'firebase-strict')
now = dt.datetime.now(dt.timezone.utc).isoformat()
status = 'B138_OTA_PUBLISHED_AND_VERIFIED_MANUAL_QA_DEFERRED'

checklist_path = ev / 'FINAL-ACCEPTANCE-CHECKLIST.json'
checklist = json.loads(checklist_path.read_text(encoding='utf-8'))
for item in checklist['items']:
    if item['id'] == 'B138-15-036':
        item.update(status='PASS', exitCode=0, evidencePath='production-ota-final-gates/firebase-strict-final.log; scripts/b138-protection/production-infrastructure.b138.json',
                    verificationScope='read-only live production, owner-approved current baseline',
                    remainingLimitation=None, candidateCommit=pre['candidateCommit'])
    elif item['id'] in ('B138-10-037', 'B138-17-003', 'B138-17-031'):
        item.update(status='NOT_RUN', ownerDeferral='OWNER_ACCEPTED_MANUAL_QA_DEFERRAL',
                    evidencePath='OWNER-MANUAL-QA-DEFERRAL.json', candidateCommit=pre['candidateCommit'])
checklist['counts'] = dict(Counter(item['status'] for item in checklist['items']))
checklist.update(status=status, candidateCommit=pre['candidateCommit'], updatedUtc=now,
                 ownerAuthorizationSupersedesHistoricalNoPublishItem=True,
                 finalReleaseEvidence='B138-PRODUCTION-OTA-POST-VERIFICATION.json')
checklist_path.write_text(json.dumps(checklist, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

md_path = ev / 'FINAL-ACCEPTANCE-CHECKLIST.md'
md = md_path.read_text(encoding='utf-8')
lines = md.splitlines()
lines[2] = f"Candidate: `{pre['candidateCommit']}`; active baseline before release: `1bb6a31c032ff1059ffb10d485c4708a1ca31f67`."
lines[4] = f"Counts: {checklist['counts']}. OTA group `{pub['group']}` published and verified on B138. Historical no-publish item belonged to the previous review phase and is superseded by the owner's final release authorization. Manual device and push tests remain NOT_RUN by owner deferral."
for index, line in enumerate(lines):
    if line.startswith('| B138-15-036 |'):
        lines[index] = '| B138-15-036 | PASS | Firebase Full Release Gate. | production-ota-final-gates/firebase-strict-final.log; 174 current production Functions recertified |'
    elif line.startswith('| B138-10-037 |'):
        lines[index] = '| B138-10-037 | NOT_RUN | اختبار iOS native details. | OWNER_ACCEPTED_MANUAL_QA_DEFERRAL; native device result unverified |'
    elif line.startswith('| B138-17-003 |'):
        lines[index] = '| B138-17-003 | NOT_RUN | iOS visual QA عند توفر البيئة. | OWNER_ACCEPTED_MANUAL_QA_DEFERRAL; native device result unverified |'
    elif line.startswith('| B138-17-031 |'):
        lines[index] = '| B138-17-031 | NOT_RUN | Real push interactions عند توفر بيئة اختبار مناسبة. | OWNER_ACCEPTED_MANUAL_QA_DEFERRAL; real push result unverified |'
md_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')

result_path = ev / 'RESULT.json'
result = json.loads(result_path.read_text(encoding='utf-8'))
result.update(status=status, releaseDecision='OTA_PUBLISHED_AND_VERIFIED_ON_B138',
              checkedUtc=now, updatedUtc=now, productionModified=True,
              measurementsOrDeployedRevisionsChanged=True,
              firebaseInfrastructureModified=False,
              productionOta={'group': pub['group'], 'androidUpdate': next(u['id'] for u in pub['updates'] if u['platform'] == 'android'),
                             'iosUpdate': next(u['id'] for u in pub['updates'] if u['platform'] == 'ios'),
                             'runtime': pub['runtime'], 'candidateCommit': pre['candidateCommit'],
                             'publishedUtc': pub['createdUtc'], 'verifiedUtc': post['checkedUtc'],
                             'manualQa': 'OWNER_ACCEPTED_MANUAL_QA_DEFERRAL',
                             'employeeDeviceOperationVerified': False,
                             'firebaseLiveGate': 'PASS', 'firebaseInfrastructureChanged': False,
                             'measurementSchedulesChanged': False,
                             'prePublicationGroup': pre['previousGroup']})
result_path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(status, checklist['counts'])
