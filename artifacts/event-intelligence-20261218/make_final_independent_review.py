"""Package complete source and selected non-sensitive evidence for independent review."""
import hashlib
import io
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
evidence = Path(__file__).resolve().parent
active = '1bb6a31c032ff1059ffb10d485c4708a1ca31f67'
candidate = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
assert candidate == '4887f62c2a1e2c56ebccbb09f4fb86fac06f3ab9'
name = 'DutySync-B138-Event-Intelligence-Final-Independent-Review.zip'
target = evidence / name
checks = json.loads((evidence / 'FINAL-ACCEPTANCE-CHECKLIST.json').read_text(encoding='utf-8'))
assert len(checks['items']) == 417
manifest = json.loads((evidence / 'REVIEW-MANIFEST.json').read_text(encoding='utf-8'))
assert manifest['candidateCommit'] == candidate
sha = {}

def add(z, arc, data):
    if isinstance(data, str): data = data.encode('utf-8')
    if re.search(r'(^|/)(\.env($|\.)|.*\.(pem|p12|pfx|keystore|db|sqlite|ini)$|service-account.*\.json$)', arc, re.I):
        raise RuntimeError('Sensitive path: ' + arc)
    if b'-----BEGIN PRIVATE KEY-----' in data and b'-----END PRIVATE KEY-----' in data:
        raise RuntimeError('Credential content: ' + arc)
    z.writestr(arc, data, compress_type=zipfile.ZIP_DEFLATED)
    sha[arc] = hashlib.sha256(data).hexdigest().upper()

def file(z, arc, path):
    if not path.is_file(): raise RuntimeError('Missing evidence: ' + str(path))
    add(z, arc, path.read_bytes())

def tree(z, prefix, directory, suffixes=None):
    for path in directory.rglob('*'):
        if path.is_file() and (not suffixes or path.suffix.lower() in suffixes):
            file(z, prefix + '/' + path.relative_to(directory).as_posix(), path)

def archive(z, commit, prefix):
    raw = subprocess.check_output(['git', 'archive', '--format=zip', commit], cwd=root)
    count = 0
    with zipfile.ZipFile(io.BytesIO(raw)) as source:
        for item in source.infolist():
            if not item.is_dir():
                add(z, prefix + '/' + item.filename, source.read(item))
                count += 1
    return count

with zipfile.ZipFile(target, 'w', allowZip64=True) as z:
    for name0 in ('REVIEW-INDEX.md','REVIEW-MANIFEST.json','FINAL-ACCEPTANCE-CHECKLIST.json',
                  'FINAL-ACCEPTANCE-CHECKLIST.md','RESULT.json','RELEASE-BLOCKERS.json',
                  'MISSING-EVIDENCE.json','SOURCE-PROVENANCE.json','BUNDLE-HASHES.json'):
        file(z, '00-REVIEW/' + name0, evidence / name0)
    active_count = archive(z, active, '01-ACTIVE-B138-SOURCE')
    candidate_count = archive(z, candidate, '02-FINAL-CANDIDATE-SOURCE')
    add(z, '03-GIT-DIFF/active-to-candidate.patch', subprocess.check_output(['git','diff','--binary',active,candidate], cwd=root))
    add(z, '03-GIT-DIFF/commits.txt', subprocess.check_output(['git','log','--oneline',f'{active}..{candidate}'], cwd=root))
    file(z, '03-GIT-DIFF/CHANGED-FILE-INVENTORY.txt', evidence / 'CHANGED-FILE-INVENTORY.txt')
    file(z, '04-PROTECTION/historical-contract.json', root / 'scripts/firebase-production-release-gate.contract.json')
    file(z, '04-PROTECTION/b138-reviewed-candidate-contract.json', root / 'scripts/b138-protection/firebase-production-release-gate.b138.contract.json')
    tree(z, '04-PROTECTION/protection-review', evidence / 'protection-review')
    tree(z, '04-PROTECTION/historical-protected-source', evidence / 'historical-protected-source')
    tree(z, '04-PROTECTION/historical-query-source', evidence / 'historical-query-source')
    for name0 in ('active-b138-source-provenance.json','historical-archive-recovery.json',
                  'historical-pin-recovery.json','historical-query-recovery.json'):
        if (evidence / name0).exists(): file(z, '04-PROTECTION/' + name0, evidence / name0)
    for name0 in ('ACCESS-MATRIX-BEFORE.json','ACCESS-MATRIX-AFTER.json','ACCESS-PARITY-DIFF.json'):
        file(z, '05-ACCESS/' + name0, evidence / name0)
    for name0 in ('VISUAL-EVIDENCE-INDEX.json','USER-FACING-TEXT-AUDIT.json'):
        file(z, '06-VISUAL/' + name0, evidence / name0)
    file(z, '09-PERFORMANCE/PERFORMANCE-EVIDENCE.json', evidence / 'PERFORMANCE-EVIDENCE.json')
    for name0 in ('emulator-events-light-final.png','emulator-event-detail-light-final.png',
                  'emulator-under-review-week-final.png','emulator-under-review-detail-final.png',
                  'emulator-under-review-detail-bottom-final.png','emulator-events-candidate-after.png',
                  'emulator-events-live-week-after.png'):
        file(z, '06-VISUAL/' + name0, evidence / name0)
    for name0 in ('frozen-candidate-results.json','remaining-gate-smokes-results.json',
                  'firebase-offline-final.log','firebase-strict-final.log','typecheck-final.log',
                  'events-directory-search-generation-final.log','events-premium-ui-current.log',
                  'final-candidate-suite.log'):
        file(z, '07-TESTS/' + name0, evidence / name0)
    tree(z, '07-TESTS/frozen-candidate-logs', evidence / 'frozen-candidate-logs', {'.log'})
    tree(z, '07-TESTS/remaining-gate-smokes', evidence / 'remaining-gate-smokes', {'.log'})
    for platform in ('android','ios'):
        directory = evidence / f'export-{platform}-acceptance'
        tree(z, f'08-EXPORTS/{platform}', directory, {'.json','.hbc'})
        file(z, f'08-EXPORTS/export-{platform}.log', evidence / f'export-{platform}-acceptance.log')
    add(z, '09-REVIEW-NOTES/limitations.md',
        'Physical-device push/interactive behavior, all-role production access, and iOS runtime visuals are not verified. '
        'The strict read-only Firebase gate found two production-contract differences. No publication or measurement schedule change occurred.\n')
    file_sha = {'note':'Self-hash omitted', 'candidateCommit':candidate, 'files':sha}
    z.writestr('00-REVIEW/FILE-SHA256.json', json.dumps(file_sha, indent=2), compress_type=zipfile.ZIP_DEFLATED)

(evidence / 'FILE-SHA256.json').write_text(json.dumps(file_sha, indent=2) + '\n', encoding='utf-8')
with zipfile.ZipFile(target) as z:
    assert z.testzip() is None
    files = len(z.namelist())
receipt = {'path':str(target), 'bytes':target.stat().st_size,
           'sha256':hashlib.sha256(target.read_bytes()).hexdigest().upper(),
           'activeFiles':active_count,'candidateFiles':candidate_count,'packageFiles':files,
           'candidateCommit':candidate,'status':'INDEPENDENT_REVIEW_READY_RELEASE_BLOCKED'}
(evidence / 'FINAL-ZIP-RECEIPT.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
destination = Path(r'C:\Users\abdul\Downloads') / target.name
shutil.copy2(target, destination)
assert hashlib.sha256(destination.read_bytes()).hexdigest().upper() == receipt['sha256']
print(json.dumps(receipt, indent=2))
