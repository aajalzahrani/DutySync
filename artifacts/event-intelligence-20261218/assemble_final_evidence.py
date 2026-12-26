"""Generate source-linked final independent-review receipts; no publishing."""
import datetime as dt
import hashlib
import json
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
active = '1bb6a31c032ff1059ffb10d485c4708a1ca31f67'
candidate = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
assert candidate == '4887f62c2a1e2c56ebccbb09f4fb86fac06f3ab9'
now = dt.datetime.now(dt.timezone.utc).isoformat()
def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest().upper()

app = json.loads((root / 'app.json').read_text(encoding='utf-8'))['expo']
eas = json.loads((root / 'eas.json').read_text(encoding='utf-8'))
active_receipt = json.loads((out / 'active-b138-source-provenance.json').read_text(encoding='utf-8'))
assert app['version'] == '1.28.88' and app['android']['versionCode'] == 138
assert app['extra']['eas']['projectId'] == active_receipt['projectId']
assert eas['build']['premium-store-candidate']['channel'] == active_receipt['channel']
assert all(u['gitCommitHash'] == active and u['runtimeVersion'] == app['version'] for u in active_receipt['updates'])
save('SOURCE-PROVENANCE.json', {'checkedUtc': now, 'activeB138SourceCommit': active,
    'activeOtaGroup': active_receipt['latestGroup'], 'activeSourceReceipt': 'active-b138-source-provenance.json',
    'candidateCommit': candidate, 'runtimeVersion': app['version'], 'androidVersionCode': 138,
    'iosBuildNumber': app['ios']['buildNumber'], 'easProjectId': active_receipt['projectId'],
    'channel': active_receipt['channel'], 'branchMapping': active_receipt['branchMapping'],
    'candidatePublished': False})

bundles = []
for platform in ('android', 'ios'):
    d = out / f'export-{platform}-acceptance'
    found = list((d / '_expo/static/js' / platform).glob('*.hbc'))
    assert len(found) == 1
    bundle, meta = found[0], d / 'metadata.json'
    bundles.append({'platform': platform, 'sourceCommit': candidate, 'bundle': str(bundle.relative_to(out)).replace('\\', '/'),
                    'bundleSha256': sha(bundle), 'bundleBytes': bundle.stat().st_size,
                    'metadata': str(meta.relative_to(out)).replace('\\', '/'), 'metadataSha256': sha(meta),
                    'exportLog': f'export-{platform}-acceptance.log'})
save('BUNDLE-HASHES.json', {'candidateCommit': candidate, 'exports': bundles})

names = subprocess.check_output(['git', 'diff', '--name-status', active, candidate], cwd=root, text=True)
(out / 'CHANGED-FILE-INVENTORY.txt').write_text(names, encoding='utf-8')
strict = (out / 'firebase-strict-final.log').read_text(encoding='utf-8', errors='replace')
assert 'Production blockers: 2' in strict
blockers = [
    {'id': 'LIVE_FIREBASE_FUNCTION_INVENTORY', 'status': 'BLOCKED',
     'rootCause': 'Four production Functions are outside the local protected contract.',
     'actualError': 'extra=[dutysyncWorkbookPortalB138, googleDriveScheduleSyncApi, processGoogleDrivePortalReceiptB138, processGoogleDriveScheduleSync]',
     'attempts': ['Recovered CLI PATH and reran strict read-only gate'],
     'safeAlternative': 'Offline contract gate passed; no source or production mutation authorized to reconcile deployed inventory.',
     'evidence': 'firebase-strict-final.log'},
    {'id': 'LIVE_FIREBASE_RUNTIME_GENERATION', 'status': 'BLOCKED',
     'rootCause': 'Deployed Function runtimes/generations differ from current immutable contract and functions/package.json engines node 22.',
     'actualError': next(line for line in strict.splitlines() if line.startswith('FAIL Production Function generation/runtime contract')),
     'attempts': ['Recovered CLI PATH and reran strict read-only gate'],
     'safeAlternative': 'Offline source checks passed; changing production or the original contract is prohibited.',
     'evidence': 'firebase-strict-final.log'},
    {'id': 'PHYSICAL_DEVICE_AND_PUSH', 'status': 'BLOCKED',
     'rootCause': 'No physical Android/iOS devices are attached for OS push, account, action and native interaction checks.',
     'actualError': 'adb devices showed emulator-5554 only; no physical-device receipt',
     'attempts': ['Ran current source on Android emulator demo, captured light/dark and details; ran local iOS/Android exports'],
     'safeAlternative': 'Emulator/demo cannot establish physical push and device-dependent release qualification.',
     'evidence': 'VISUAL-EVIDENCE-INDEX.json'},
    {'id': 'INDEPENDENT_REVIEW_OWNER_APPROVAL', 'status': 'BLOCKED',
     'rootCause': 'Independent review and explicit owner approval have not occurred.',
     'actualError': 'Review/approval receipt absent', 'attempts': ['Prepared source-linked review package'],
     'safeAlternative': 'No publication until review and approval.', 'evidence': 'REVIEW-MANIFEST.json'},
]
save('RELEASE-BLOCKERS.json', {'status': 'INDEPENDENT_REVIEW_READY_RELEASE_BLOCKED', 'candidateCommit': candidate,
    'blockers': blockers, 'noProductionPublication': True})
save('MISSING-EVIDENCE.json', {'candidateCommit': candidate, 'items': [
    {'item': 'Live Firebase strict gate PASS', 'reason': 'Two actual production-contract differences; see RELEASE-BLOCKERS.json'},
    {'item': 'Physical Android/iOS and push/action qualification', 'reason': 'Only emulator/demo available; device-dependent checks remain blocked'},
    {'item': 'All-role production access and visual cases', 'reason': 'No authenticated role fixtures or production mutation authorized'},
    {'item': 'Small and large Events layout captures', 'reason': 'Attempted emulator size 720x1600 at density 320; Android restarted into Google Play checking-info overlay before Events could be captured. Restored original 1080x2424 at density 420. The normal Pixel 9 layout is captured.'},
    {'item': 'iOS native visual interaction', 'reason': 'Local export and source smoke pass; iOS runtime device unavailable'},
    {'item': 'Independent review and owner approval', 'reason': 'Final ZIP is submitted for review; approval not present'},
    {'item': 'Production consumption savings', 'reason': 'No candidate published; no post-release measurement exists'},
]})
visual = [
    {'file': 'emulator-events-light-final.png', 'state': 'Android emulator demo, light, Live weekly card with compact timeline metadata', 'candidateCommit': candidate},
    {'file': 'emulator-event-detail-light-final.png', 'state': 'Android emulator demo, light, Absence details and Event Journey', 'candidateCommit': candidate},
    {'file': 'emulator-under-review-week-final.png', 'state': 'Android emulator demo Line Manager, light, Under Review weekly pending event with no action button', 'candidateCommit': candidate},
    {'file': 'emulator-under-review-detail-final.png', 'state': 'Android emulator demo Line Manager, light, read-only pending event and Operation Review journey', 'candidateCommit': candidate},
    {'file': 'emulator-under-review-detail-bottom-final.png', 'state': 'Android emulator demo Line Manager, light, read-only pending detail bottom without decision actions', 'candidateCommit': candidate},
    {'file': 'emulator-events-candidate-after.png', 'state': 'Android emulator demo, dark, Under Review empty state; captured before card-only compaction', 'candidateCommit': candidate, 'limitation': 'No card visible; source subsequently changed only card timeline metadata'},
    {'file': 'emulator-events-live-week-after.png', 'state': 'Android emulator demo, dark, Live weekly cards; before final card-only compaction', 'limitation': 'Historical comparison, not final UI'},
]
save('VISUAL-EVIDENCE-INDEX.json', {'screenshots': visual, 'physicalDeviceVerified': False, 'iosVisualVerified': False})
save('USER-FACING-TEXT-AUDIT.json', {'status': 'PARTIAL', 'candidateCommit': candidate,
    'verified': ['Under Review tracks in-range pending events without action buttons', 'Event Journey shows Current stage or Your next step', 'One-day date uses a single date', 'Timeline card omits duplicate date/shift metadata'],
    'limitations': ['All-role and long-text visual audit remains unverified', 'No physical device/iOS runtime']})
review = {'createdUtc': now, 'candidateCommit': candidate, 'activeB138Commit': active,
          'status': 'INDEPENDENT_REVIEW_READY_RELEASE_BLOCKED', 'checks': {'localCandidateSuite': '23/23 PASS',
          'firebaseOffline': 'PASS', 'firebaseStrict': 'BLOCKED: two actual production-contract differences'},
          'bundleHashes': 'BUNDLE-HASHES.json', 'sourceProvenance': 'SOURCE-PROVENANCE.json',
          'productionPublication': False, 'measurementScheduleChanged': False,
          'checklistCounts': json.loads((out / 'FINAL-ACCEPTANCE-CHECKLIST.json').read_text(encoding='utf-8'))['counts']}
save('REVIEW-MANIFEST.json', review)
(out / 'REVIEW-INDEX.md').write_text(
    '# DutySync B138 final independent review\n\n'
    f'Active B138 `{active}`; final local candidate `{candidate}`. No OTA or Firebase publication occurred.\n\n'
    'The package contains complete active/candidate Git source, binary diff, protection lineage, access matrices, current test receipts, synthetic consumption evidence, Android demo screenshots and Android/iOS local export bundles.\n\n'
    'Local suite: 23/23 PASS. Full Firebase offline gate: PASS. Strict read-only gate: BLOCKED by four extra deployed Functions and Function runtime/generation drift. Physical device/push and independent review/owner approval remain blocked.\n\n'
    'See FINAL-ACCEPTANCE-CHECKLIST, RELEASE-BLOCKERS and MISSING-EVIDENCE for the exact limits.\n', encoding='utf-8')
result_path = out / 'RESULT.json'
result = json.loads(result_path.read_text(encoding='utf-8'))
if 'finalAcceptance20261219' in result:
    result['finalAcceptance20261219']['checklistCounts'] = review['checklistCounts']
result.update({'updatedUtc': now, 'candidateCommit': candidate, 'status': review['status'],
               'localCandidateSuite': '23/23 PASS', 'firebaseOfflineGate': 'PASS',
               'firebaseStrictGate': 'BLOCKED: 2 production-contract differences',
               'androidIosExports': 'PASS from final candidate commit',
               'finalPerformanceEvidence': 'PERFORMANCE-EVIDENCE.json (synthetic local only)',
               'productionModified': False, 'measurementsOrDeployedRevisionsChanged': False,
               'releaseBlockers': 'RELEASE-BLOCKERS.json'})
result_path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(json.dumps({'candidate': candidate, 'bundles': bundles, 'blockers': len(blockers)}, indent=2))
