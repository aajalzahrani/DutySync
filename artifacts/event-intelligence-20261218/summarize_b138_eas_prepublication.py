import datetime as dt
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
ev = Path(__file__).resolve().parent
logs = ev / 'production-ota-final-gates'
def first_json(path):
    text = path.read_text(encoding='utf-8', errors='replace')
    value, _ = json.JSONDecoder().raw_decode(text[text.index('{'):])
    return value

branch = first_json(logs / 'eas-pre-update-list.log')
channel = first_json(logs / 'eas-pre-channel.log')['currentPage']
config = json.loads((root / 'app.json').read_text(encoding='utf-8'))['expo']
mapping = json.loads(channel['branchMapping'])['data']
assert branch['name'] == channel['name'] == 'premium-store-candidate'
assert mapping == [{'branchId': branch['id'], 'branchMappingLogic': 'true'}]
assert channel['updateBranches'][0]['id'] == branch['id']
assert branch['currentPage'][0]['group'] == 'f71a0463-5aee-43e8-97bb-b1f48ddd3050'
updates = channel['updateBranches'][0]['updateGroups'][0]
assert len(updates) == 2 and {u['platform'] for u in updates} == {'android', 'ios'}
assert {u['group'] for u in updates} == {'f71a0463-5aee-43e8-97bb-b1f48ddd3050'}
assert all(u['runtime']['version'] == '1.28.88' for u in updates)
assert config['version'] == '1.28.88' and config['android']['versionCode'] == 138
assert config['ios']['buildNumber'] == '138'
assert config['extra']['eas']['projectId'] == '7fec363c-a8f6-43da-981b-4e9499e5cb4e'
head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
result = {'checkedUtc': dt.datetime.now(dt.timezone.utc).isoformat(), 'projectId': config['extra']['eas']['projectId'],
          'channel': channel['name'], 'channelId': channel['id'], 'branch': branch['name'], 'branchId': branch['id'],
          'runtime': '1.28.88', 'build': 138, 'candidateCommit': head,
          'previousGroup': updates[0]['group'],
          'previousUpdates': [{'platform': u['platform'], 'id': u['id'], 'runtime': u['runtime']['version'],
                               'sourceCommit': u.get('gitCommitHash')} for u in updates],
          'branchMappingVerified': True, 'projectVerified': True, 'twoPlatformRollbackPointVerified': True}
(ev / 'B138-PRODUCTION-OTA-PREPUBLICATION.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(result['candidateCommit'], result['previousGroup'], result['runtime'])
