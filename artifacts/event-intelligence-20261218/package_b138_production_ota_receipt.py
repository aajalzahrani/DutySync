"""Package the selected B138 release receipts without credentials or user data."""
import hashlib
import json
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
ev = Path(__file__).resolve().parent
target = Path.home() / 'Downloads/DutySync-B138-Final-Production-OTA-Receipt.zip'
paths = [
    'scripts/firebase-production-release-gate.contract.json',
    'scripts/b138-protection/firebase-production-release-gate.b138.contract.json',
    'scripts/b138-protection/production-infrastructure.b138.json',
    'scripts/firebase-production-release-gate.js',
    'scripts/firebase-production-release-gate-b138-smoke.js',
    'scripts/b138-production-infrastructure-gate.py',
    'scripts/b138-production-infrastructure-negative-smoke.py',
]
names = [
    'B138-PRODUCTION-OTA-SOURCE-MANIFEST.json',
    'B138-PRODUCTION-OTA-CUMULATIVE-DIFF.patch',
    'B138-PRODUCTION-OTA-BUNDLE-HASHES.json',
    'B138-PRODUCTION-OTA-FINAL-GATES.json',
    'B138-PRODUCTION-OTA-PREPUBLICATION.json',
    'B138-PRODUCTION-OTA-PUBLICATION.json',
    'B138-PRODUCTION-OTA-POST-VERIFICATION.json',
    'OWNER-CURRENT-BASELINE-APPROVAL.json',
    'OWNER-MANUAL-QA-DEFERRAL.json',
    'LIVE-174-CURRENT-RECONCILIATION.json',
    'LIVE-174-IAM-RECERT.json',
    'LIVE-BUILD-PROVENANCE.json',
    'LIVE-GEN1-29-BUILD-SOURCES.json',
    'REVIEWED-LIVE-INFRASTRUCTURE.json',
    'ACCESS-PARITY-DIFF.json',
    'ROLLBACK-PLAN.md',
    'FINAL-ACCEPTANCE-CHECKLIST.json',
    'FINAL-ACCEPTANCE-CHECKLIST.md',
    'RESULT.json',
]
paths += [str((ev / name).relative_to(root)).replace('\\', '/') for name in names if (ev / name).is_file()]
logs = ev / 'production-ota-final-gates'
safe_logs = [
    'typecheck.log', 'user-facing-errors.log', 'b138-master-regression.log',
    'event-notification-contract.log', 'firebase-offline.log', 'firebase-smoke.log',
    'production-baseline-negatives.log', 'release-verify.log',
    'firebase-strict.log', 'firebase-strict-retry.log', 'firebase-strict-final.log',
    'expo-export.log', 'eas-publish.log',
]
paths += [str((logs / name).relative_to(root)).replace('\\', '/') for name in safe_logs if (logs / name).is_file()]
paths += [str((ev / 'production-ota-final-export/metadata.json').relative_to(root)).replace('\\', '/')]
rows = []
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for name in sorted(set(paths)):
        file = root / name
        body = file.read_bytes()
        rows.append({'path': name, 'size': len(body), 'sha256': hashlib.sha256(body).hexdigest().upper()})
        archive.writestr(name, body)
    archive.writestr('PACKAGE-MANIFEST.json', json.dumps({'files': rows}, indent=2) + '\n')
digest = hashlib.sha256(target.read_bytes()).hexdigest().upper()
(ev / 'B138-PRODUCTION-OTA-ZIP-RECEIPT.json').write_text(
    json.dumps({'path': str(target), 'sha256': digest, 'files': len(rows), 'bytes': target.stat().st_size}, indent=2) + '\n',
    encoding='utf-8')
print(target, digest, len(rows), target.stat().st_size)
