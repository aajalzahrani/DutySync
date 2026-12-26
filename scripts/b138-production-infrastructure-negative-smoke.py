"""Offline negative tests of the fixed production metadata and IAM comparator."""
import copy
import importlib.util
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
evidence = root / 'artifacts/event-intelligence-20261218'
spec = importlib.util.spec_from_file_location('production_gate', root / 'scripts/b138-production-infrastructure-gate.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
baseline = json.loads((root / 'scripts/b138-protection/production-infrastructure.b138.json').read_text(encoding='utf-8'))
live = json.loads((evidence / 'live-functions-recert-current.json').read_text(encoding='utf-8'))
iam_rows = json.loads((evidence / 'LIVE-174-IAM-RECERT.json').read_text(encoding='utf-8'))['rows']
policies = {row['name']: {'functionIam': gate.bindings(row['functionIam']),
                          'runIam': gate.bindings(row['runIam']) if row['runIam'] is not None else None}
            for row in iam_rows}
run_invoker = baseline['projectRunInvoker']
assert not gate.compare_evidence(baseline, live, policies, run_invoker)

def rejected(kind, mutate):
    items = copy.deepcopy(live)
    bindings = copy.deepcopy(policies)
    mutate(items, bindings)
    errors = gate.compare_evidence(baseline, items, bindings, run_invoker)
    assert any(error['kind'] == kind for error in errors), (kind, errors)

rejected('inventory', lambda items, _: items.append(copy.deepcopy(items[0])))
rejected('inventory', lambda items, _: items.pop())
rejected('metadata', lambda items, _: items[0]['buildConfig'].__setitem__('runtime', 'nodejs22'))
rejected('metadata', lambda items, _: items[0].__setitem__('environment', 'GEN_1'))
rejected('metadata', lambda items, _: items[0].__setitem__('eventTrigger', {'eventType': 'changed'}))
rejected('metadata', lambda items, _: items[0]['buildConfig'].__setitem__('build', 'unauthorized-build'))
rejected('metadata', lambda items, _: items[0]['buildConfig']['source']['storageSource'].__setitem__('generation', '0'))
rejected('iam', lambda _, bindings: bindings[next(iter(bindings))]['runIam'].append(
    {'role': 'roles/run.invoker', 'members': ['allUsers'], 'condition': None}))
assert gate.compare_evidence(baseline, live, policies, [])[0]['kind'] == 'project-run-invoker'
print('B138 production baseline negatives: 9/9 PASS')
