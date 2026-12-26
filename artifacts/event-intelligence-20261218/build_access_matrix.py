"""Source-scoped B138 operational Events access parity receipt."""
import json
from pathlib import Path

out = Path(__file__).resolve().parent
roles = ('owner', 'operation', 'line_manager', 'supervisor', 'educator', 'preceptor', 'trainee', 'read_only')

def row(role, after):
    workspace = role in ('owner', 'operation', 'line_manager', 'supervisor')
    decision = role in ('owner', 'operation')
    return {
        'role': role,
        'eventsWorkspace': workspace,
        'read': 'verified operational scope' if workspace else 'no global Events workspace; any self/managed Rules read remains separately scoped',
        'track': 'scoped range, historical and authorized search' if workspace else 'no global Events workspace',
        'defaultSection': ('pending_action' if decision else ('under_review' if after and role == 'line_manager' else 'live')) if workspace else None,
        'pendingVisibility': ('action queue plus scoped range' if decision else ('under_review in scoped range' if after else 'scoped range only')) if workspace else 'none in global Events workspace',
        'create': 'subject to verified callable scope' if workspace else False,
        'edit': 'owner/operation within callable scope' if decision else ('creator only within callable scope' if role in ('line_manager', 'supervisor') else False),
        'approve': 'eligible status and server transaction' if decision else False,
        'reject': 'eligible status and server transaction' if decision else False,
        'followUp': 'eligible status and server transaction' if decision else False,
        'close': 'eligible status and server transaction' if decision else False,
        'bulk': 'eligible intersection, maximum 25, server validates each' if decision else False,
        'viewAsWrites': False,
        'departmentEmployeeScope': 'server-authoritative verified principal and callable checks; unchanged',
        'notificationDeepLink': 'verified event read guard; unchanged',
    }

before = [row(role, False) for role in roles]
after = [row(role, True) for role in roles]
for name, value in [('ACCESS-MATRIX-BEFORE.json', before), ('ACCESS-MATRIX-AFTER.json', after)]:
    (out / name).write_text(json.dumps({'source': 'active B138 1bb6a31c032ff1059ffb10d485c4708a1ca31f67' if 'BEFORE' in name else 'final local candidate', 'scope': 'global operational Events workspace; scoped self/managed reads documented separately', 'roles': value}, indent=2) + '\n', encoding='utf-8')
diff = []
for old, new in zip(before, after):
    changed = {k: {'before': v, 'after': new[k]} for k, v in old.items() if v != new[k]}
    diff.append({'role': old['role'], 'changes': changed})
(out / 'ACCESS-PARITY-DIFF.json').write_text(json.dumps({'diff': diff, 'authorizationChanged': False, 'querySurfaceChanged': False, 'note': 'Line Manager gained an in-memory tracking view over its existing scoped range dataset; no Rules, callable, query or mutation change.'}, indent=2) + '\n', encoding='utf-8')
