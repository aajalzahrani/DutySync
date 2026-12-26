"""Verify the owner-reviewed, fixed B138 production infrastructure baseline."""
import concurrent.futures as futures
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / 'scripts/b138-protection/production-infrastructure.b138.json'
PROJECT = 'staff-request-app'
GCLOUD = shutil.which('gcloud')


def command(args):
    for attempt in range(3):
        try:
            result = subprocess.run([GCLOUD, *args, '--format=json'], capture_output=True,
                                    text=True, encoding='utf-8', errors='replace', timeout=45)
        except subprocess.TimeoutExpired as error:
            if attempt == 2:
                raise RuntimeError(f"gcloud {' '.join(args)} timed out after 3 attempts") from error
            time.sleep(2 ** attempt)
            continue
        if not result.returncode:
            return json.loads(result.stdout)
        detail = result.stderr.strip() or result.stdout.strip()
        if attempt == 2 or not any(marker in detail for marker in
                                    ('ConnectionError', 'NameResolutionError', 'getaddrinfo failed', 'timed out')):
            raise RuntimeError(f"gcloud {' '.join(args)}: {detail}")
        time.sleep(2 ** attempt)
    raise RuntimeError('unreachable gcloud retry state')


def metadata(item):
    gen2 = item.get('environment') == 'GEN_2'
    if gen2:
        build = item.get('buildConfig') or {}
        service = item.get('serviceConfig') or {}
        return {
            'name': item.get('name'), 'generation': 'v2', 'state': item.get('state'),
            'runtime': build.get('runtime'), 'entryPoint': build.get('entryPoint'),
            'build': build.get('build'), 'source': (build.get('source') or {}).get('storageSource'),
            'serviceAccount': service.get('serviceAccountEmail'),
            'runService': service.get('service'), 'revision': service.get('revision'),
            'memory': service.get('availableMemory'), 'eventTrigger': item.get('eventTrigger'),
            'deploymentLabels': {k: v for k, v in (item.get('labels') or {}).items()
                                 if k.startswith('deployment-') or k == 'firebase-functions-hash'},
        }
    return {
        'name': item.get('name'), 'generation': 'v1', 'state': item.get('status'),
        'runtime': item.get('runtime'), 'entryPoint': item.get('entryPoint'),
        'build': item.get('buildName'), 'source': item.get('sourceUploadUrl'),
        'serviceAccount': item.get('serviceAccountEmail'), 'runService': None,
        'revision': item.get('versionId'), 'memory': item.get('availableMemoryMb'),
        'eventTrigger': item.get('eventTrigger'),
        'deploymentLabels': {k: v for k, v in (item.get('labels') or {}).items()
                             if k.startswith('deployment-') or k == 'firebase-functions-hash'},
    }


def bindings(policy):
    return sorted([{
        'role': row.get('role'), 'members': sorted(row.get('members') or []),
        'condition': row.get('condition'),
    } for row in policy.get('bindings') or []], key=lambda x: json.dumps(x, sort_keys=True))


def policy_for(row):
    name = row['name'].split('/')[-1]
    region = row['name'].split('/locations/')[1].split('/')[0]
    gen2 = row['generation'] == 'v2'
    args = ['functions', 'get-iam-policy', name]
    if gen2:
        args.append('--gen2')
    function_iam = bindings(command(args + ['--region', region, '--project', PROJECT]))
    run_iam = None
    if gen2:
        run_service = (row['runService'] or '').split('/')[-1]
        run_iam = bindings(command(['run', 'services', 'get-iam-policy', run_service,
                                    '--region', region, '--project', PROJECT]))
    return name, {'functionIam': function_iam, 'runIam': run_iam}


def compare_evidence(baseline, live, policies, run_invoker):
    actual = {metadata(item)['name'].split('/')[-1]: metadata(item) for item in live}
    expected = {row['metadata']['name'].split('/')[-1]: row for row in baseline['functions']}
    errors = []
    if len(expected) != 174 or len(actual) != len(live) or set(actual) != set(expected):
        errors.append({'kind': 'inventory', 'missing': sorted(set(expected)-set(actual)),
                       'extra': sorted(set(actual)-set(expected))})
    for name in sorted(set(expected) & set(actual)):
        if actual[name] != expected[name]['metadata']:
            errors.append({'kind': 'metadata', 'name': name,
                           'fields': sorted(k for k in expected[name]['metadata']
                                            if actual[name].get(k) != expected[name]['metadata'][k])})
        if name in policies and policies[name] != expected[name]['iam']:
            errors.append({'kind': 'iam', 'name': name})
    if run_invoker != baseline['projectRunInvoker']:
        errors.append({'kind': 'project-run-invoker'})
    return errors


def main():
    if not GCLOUD:
        raise RuntimeError('gcloud executable is unavailable')
    baseline = json.loads(BASELINE.read_text(encoding='utf-8'))
    if baseline.get('project') != PROJECT or len(baseline.get('functions', [])) != 174:
        raise RuntimeError('Fixed B138 production baseline is malformed')
    live = command(['functions', 'list', '--regions=us-central1', '--project', PROJECT])
    errors = []
    policies = {}
    with futures.ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {pool.submit(policy_for, metadata(item)): metadata(item)['name'].split('/')[-1] for item in live}
        for job in futures.as_completed(jobs):
            name = jobs[job]
            try:
                _, policy = job.result()
                policies[name] = policy
            except Exception as exc:
                errors.append({'kind': 'iam-read', 'name': name, 'error': str(exc)})
    project_iam = command(['projects', 'get-iam-policy', PROJECT])
    run_invoker = [row for row in bindings(project_iam) if row['role'] == 'roles/run.invoker']
    errors.extend(compare_evidence(baseline, live, policies, run_invoker))
    result = {'status': 'PASS' if not errors else 'BLOCKED', 'count': len(live),
              'metadataVerified': len(baseline['functions']) - len([e for e in errors if e['kind'] in ('inventory', 'metadata')]),
              'iamVerified': len(baseline['functions']) - len([e for e in errors if e['kind'] in ('iam', 'iam-read')]),
              'errors': errors}
    print(json.dumps(result, separators=(',', ':')))
    return 0 if not errors else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:
        print(json.dumps({'status': 'BLOCKED', 'error': str(error)}))
        sys.exit(1)
