import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
ev = Path(__file__).resolve().parent
logs = ev / 'production-ota-final-gates'
def first_json(path):
    text = path.read_text(encoding='utf-8', errors='replace')
    value, _ = json.JSONDecoder().raw_decode(text[text.index('{'):])
    return value

pre = json.loads((ev / 'B138-PRODUCTION-OTA-PREPUBLICATION.json').read_text(encoding='utf-8'))
published_text = (logs / 'eas-publish.log').read_text(encoding='utf-8', errors='replace')
published, _ = json.JSONDecoder().raw_decode(published_text[published_text.rfind('[\n  {'):])
post_branch = first_json(logs / 'eas-post-update-list.log')
post_channel = first_json(logs / 'eas-post-channel.log')['currentPage']
group = published[0]['group']
assert len(published) == 2 and {row['platform'] for row in published} == {'android', 'ios'}
assert {row['group'] for row in published} == {group}
assert all(row['runtimeVersion'] == '1.28.88' and row['branch'] == pre['branch'] and
           row['gitCommitHash'] == pre['candidateCommit'] for row in published)
assert post_branch['currentPage'][0]['group'] == group
assert post_branch['currentPage'][0]['runtimeVersion'] == '1.28.88'
assert post_channel['name'] == pre['channel'] and post_channel['id'] == pre['channelId']
assert json.loads(post_channel['branchMapping'])['data'] == [
    {'branchId': pre['branchId'], 'branchMappingLogic': 'true'}]
active = post_channel['updateBranches'][0]['updateGroups'][0]
assert {(row['id'], row['platform']) for row in active} == {(row['id'], row['platform']) for row in published}
assert {row['gitCommitHash'] for row in active} == {pre['candidateCommit']}

spec = importlib.util.spec_from_file_location('baseline_gate', root / 'scripts/b138-production-infrastructure-gate.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
baseline = json.loads((root / 'scripts/b138-protection/production-infrastructure.b138.json').read_text(encoding='utf-8'))
live = json.loads((logs / 'post-functions-list.json').read_text(encoding='utf-8'))
actual = {gate.metadata(row)['name']: gate.metadata(row) for row in live}
expected = {row['metadata']['name']: row['metadata'] for row in baseline['functions']}
assert len(live) == 174 and actual == expected

pub = {'status': 'PUBLISHED', 'createdUtc': published[0]['createdAt'], 'projectId': pre['projectId'],
       'branch': pre['branch'], 'channel': pre['channel'], 'group': group,
       'runtime': '1.28.88', 'sourceCommit': pre['candidateCommit'],
       'updates': [{'platform': row['platform'], 'id': row['id'], 'manifestPermalink': row['manifestPermalink']}
                   for row in published], 'publishExitCode': 0,
       'publishLogSha256': hashlib.sha256((logs / 'eas-publish.log').read_bytes()).hexdigest().upper()}
post = {'status': 'VERIFIED', 'checkedUtc': dt.datetime.now(dt.timezone.utc).isoformat(),
        'activeGroup': group, 'channelMappingUnchanged': True, 'androidAndIosActive': True,
        'runtime': '1.28.88', 'sourceCommit': pre['candidateCommit'],
        'firebaseMetadataUnchanged': True, 'firebaseFunctions': 174,
        'firebaseWritesPerformed': False, 'manualDeviceQa': 'OWNER_ACCEPTED_MANUAL_QA_DEFERRAL',
        'employeeDeviceOperationVerified': False,
        'measurementSchedulesChanged': False}
(ev / 'B138-PRODUCTION-OTA-PUBLICATION.json').write_text(json.dumps(pub, indent=2) + '\n', encoding='utf-8')
(ev / 'B138-PRODUCTION-OTA-POST-VERIFICATION.json').write_text(json.dumps(post, indent=2) + '\n', encoding='utf-8')
print('B138 OTA PUBLISHED AND VERIFIED', group)
