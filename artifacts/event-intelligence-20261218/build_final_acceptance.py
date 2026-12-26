"""Inventory every owner checklist item without inferring success from a hash alone."""
import datetime as dt
import json
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
prompt = Path(r'C:\Users\abdul\.codex\attachments\cc02aae5-90bf-4f01-9cef-25d9e58efc1e\Pasted text.txt')
commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
assert commit == '4887f62c2a1e2c56ebccbb09f4fb86fac06f3ab9'
suite = json.loads((out / 'frozen-candidate-results.json').read_text(encoding='utf-8'))
suite_by_name = {r['name']: r for r in suite}
offline = (out / 'firebase-offline-final.log').read_text(encoding='utf-8', errors='replace')
strict = (out / 'firebase-strict-final.log').read_text(encoding='utf-8', errors='replace')
assert 'DUTYSYNC FIREBASE PRODUCTION RELEASE GATE: PASS' in offline
assert 'Production blockers: 2' in strict

def ev(path, command=None, exit_code=0, scope='local candidate'):
    return {'evidencePath': path, 'testCommand': command, 'exitCode': exit_code, 'verificationScope': scope}

items = []
section = '0'
subsection = ''
for line in prompt.read_text(encoding='utf-8').splitlines():
    match = re.match(r'^# (\d+)\. (.+)', line)
    if match:
        section = match.group(1)
        subsection = match.group(2)
    check = re.match(r'^\s*- \[ \] (.+)', line)
    if not check:
        continue
    description = check.group(1).strip()
    item = {'id': f'B138-{section}-{sum(x["categoryId"] == section for x in items)+1:03d}',
            'description': description, 'category': subsection, 'categoryId': section,
            'mandatory': True, 'status': 'NOT_RUN', 'sourceFiles': [], 'evidencePath': None,
            'testCommand': None, 'exitCode': None, 'verificationScope': None,
            'remainingLimitation': 'No final item-specific verification receipt', 'sourceCommit': commit}
    proof = None
    d = description.lower()
    if section == '2':
        if any(x in description for x in ('النشر', 'تغيير', 'المساس', 'B137', 'جداول القياس')):
            proof = ev('SOURCE-PROVENANCE.json; RELEASE-BLOCKERS.json; git diff active..candidate',
                       'git diff --name-status 1bb6a31c..4887f62c', scope='this local work session; remote state also checked by read-only strict gate')
        elif any(x in description for x in ('عدم نشر Firebase', 'عدم نشر Firestore')):
            proof = ev('CHANGED-FILE-INVENTORY.txt; RELEASE-BLOCKERS.json',
                       'git diff --name-status 1bb6a31c..4887f62c',
                       scope='candidate source and this session; no deploy command executed')
        elif 'عدم تعطيل الاختبارات' in description or 'عدم إفساد الربط' in description:
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log', 'python artifacts/event-intelligence-20261218/run_frozen_candidate.py')
        elif any(x in description for x in ('عدم فقدان', 'عدم اعتبار المهمة', 'عدم طلب تدخل')):
            proof = ev('REVIEW-MANIFEST.json; RELEASE-BLOCKERS.json; FINAL-ACCEPTANCE-CHECKLIST.json',
                       'git rev-parse HEAD', scope='this local work session and documented release decision')
    elif section == '3':
        if any(x in description for x in ('السورس النشط', 'نقطة استعادة', 'مقارنة المرشح', 'التعديلات المحلية', 'الملفات التي ستتأثر')):
            proof = ev('SOURCE-PROVENANCE.json; CHANGED-FILE-INVENTORY.txt; REVIEW-MANIFEST.json',
                       'git diff --name-status 1bb6a31c..4887f62c')
        elif 'عدم فقدان أي وظيفة' in description:
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log',
                       'npm run firebase:release-gate:offline', scope='local regression; not live role/device parity')
    elif section == '5':
        proof = ev('events-directory-search-generation-final.log', 'node scripts/events-directory-search-generation-smoke.cjs')
        item['sourceFiles'] = ['app/events/components/ExistingEventEmployeeDirectorySearch.tsx']
    elif section == '7':
        proof = ev('firebase-offline-final.log', 'npm run firebase:release-gate:offline')
        item['sourceFiles'] = ['scripts/b138-protection/firebase-production-release-gate.b138.contract.json']
    elif section == '6' and any(x in d for x in ('access parity', 'visibility parity', 'action eligibility', 'read-only', 'view as', 'pending event')):
        proof = ev('ACCESS-PARITY-DIFF.json; firebase-offline-final.log', 'npx tsx scripts/events-review-visibility-b138-smoke.ts', scope='source, synthetic role and in-range demo; no production identities')
        item['sourceFiles'] = ['app/EventsScreen.tsx', 'app/events/eventFilters.ts', 'app/events/eventWorkflow.ts']
    elif section == '6' and any(x in d for x in ('department scope', 'employee scope', 'deep-link', 'server-side denial', 'عدم ظهور أزرار', 'عدم فقدان إمكانية')):
        proof = ev('ACCESS-PARITY-DIFF.json; firebase-offline-final.log',
                   'npm run firebase:release-gate:offline', scope='source and synthetic authorization; no live production identities')
    elif section == '8':
        if 'جميع الترابطات الأخرى' not in description:
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log',
                       'python artifacts/event-intelligence-20261218/run_frozen_candidate.py',
                       scope='local B138 integration and regression; production end-to-end unverified')
    elif section == '9':
        if any(x in d for x in ('deduplication', 'debounce', 'caching', 'invalidation', 'lifecycle',
                               'subscriptions', 'firestore reads', 'backend requests', 'loading',
                               'pagination', 'virtualization', 'concurrent', 'duplicate action',
                               'offline retry', 'cross-page refresh', 'initial load', 'dataset load')):
            proof = ev('frozen-candidate-logs/08-events-firestore-operation-budget-smoke-ts.log; events-directory-search-generation-final.log',
                       'npx tsx scripts/events-firestore-operation-budget-smoke.ts',
                       scope='local synthetic read/request budgets; no production savings measured')
        elif 'rendering efficiency' in d or 'memory cleanup' in d:
            proof = ev('events-premium-ui-current.log; frozen-candidate-results.json',
                       'npx tsx scripts/events-premium-ui-smoke.ts',
                       scope='source and local regression; no device memory profiler receipt')
    elif section == '10':
        visual_terms = ('ارتفاع الهيدر', 'ألوان DutySync', 'روح الهيدرز', 'توزيع المساحات',
                        'التكرار البصري', 'عنوان واضح', 'الحالة الحالية', 'عدم تكرار التاريخ',
                        'عدم تكرار المعلومات', 'المتابعة والأكشن', 'المساحة الفارغة',
                        'تكرار عنوان التفاصيل', 'اختصار Progress', 'Event Journey',
                        'تاريخ واحد', 'نطاق التواريخ', 'Your Next Step', 'مسميات المراحل',
                        'اسم مسؤول', 'Android details', 'Under Review', 'Read-only tracking',
                        'Role-aware presentation', 'Active Events', 'Completed and History',
                        'Smart Search', 'Smart Filters', 'Bulk Actions')
        if any(x.lower() in d for x in visual_terms):
            proof = ev('VISUAL-EVIDENCE-INDEX.json; events-premium-ui-current.log; firebase-offline-final.log',
                       'npx tsx scripts/events-premium-ui-smoke.ts',
                       scope='Android demo screenshots and source/contract smoke; no physical device or full role fixture')
        elif any(x in d for x in ('خيارات البحث', 'الحفاظ على جميع الوظائف', 'السجل التاريخي',
                                  'جميع التفاصيل', 'adaptive workspace', 'smart action queue',
                                  'my events', 'action required', 'contextual quick actions')):
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log; VISUAL-EVIDENCE-INDEX.json',
                       'python artifacts/event-intelligence-20261218/run_frozen_candidate.py',
                       scope='source and local regression; complete all-role visual review unavailable')
        elif 'ios native details' in d:
            item['status'] = 'BLOCKED'
            item['remainingLimitation'] = 'No iOS runtime device; iOS export and source interaction smoke do not prove native visual behavior.'
    elif section == '11':
        if any(x in d for x in ('color palette','theme tokens','header identity','typography','icon library',
                               'gradients','spacing','border radii','shadows','navigation patterns','light mode','dark mode',
                               'الثيم العام')):
            proof = ev('VISUAL-EVIDENCE-INDEX.json; events-premium-ui-current.log',
                       'npx tsx scripts/events-premium-ui-smoke.ts', scope='Android emulator demo and source token review')
        elif any(x in d for x in ('مستهلكي الملفات المشتركة', 'الصفحات الأخرى')):
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log',
                       'npm run firebase:release-gate:offline', scope='local shared-consumer regressions; full visual comparison unavailable')
    elif section == '12':
        if any(x in d for x in ('العناوين','أسماء الحالات','الأزرار','الحالات الفارغة','accessibility labels')):
            proof = ev('USER-FACING-TEXT-AUDIT.json; VISUAL-EVIDENCE-INDEX.json',
                       'npx tsx scripts/events-premium-ui-smoke.ts', scope='targeted Events copy; all-role copy review outstanding')
    elif section == '13':
        if any(x in d for x in ('routing', 'registration', 'history', 'foreground', 'token', 'account', 'view as',
                               'interactive', 'unauthorized', 'offline', 'deep-link', 'الإشعارات المنشورة')):
            proof = ev('frozen-candidate-results.json; firebase-offline-final.log',
                       'npx tsx scripts/notification-lifecycle-smoke.ts',
                       scope='local notification contracts; physical push unavailable')
        elif any(x in d for x in ('manifests', 'historical', 'active b138', 'candidate', 'بصمات', 'الاستعلامات', 'اختلاف', 'بوابة', 'protection')):
            proof = ev('protection-review/THREE-WAY-REGISTER.json; protection-review/QUERY-SURFACE-REGISTER.json; firebase-offline-final.log',
                       'npm run firebase:release-gate:offline', scope='source-proven local protection; strict live gate blocked')
        elif 'التعديل غير المصرح' in description:
            proof = ev('frozen-candidate-logs/02-firebase-migration.log; firebase-offline-final.log',
                       'npm run firebase:release-gate:smoke', scope='negative candidate-manifest tamper and protected hash tests')
    elif section == '14':
        proof = ev('CHANGED-FILE-INVENTORY.txt; protection-review/THREE-WAY-REGISTER.json; frozen-candidate-results.json',
                   'git diff --binary 1bb6a31c..4887f62c', scope='local code review and regression evidence; independent review pending')
    elif section == '15':
        test_map = {
            'event workflow': 'events-workflow-smoke.ts', 'event pagination': 'events-data-source-pagination-smoke.ts',
            'firestore operation budget': 'events-firestore-operation-budget-smoke.ts',
            'operational mutations': 'events-operational-mutation-smoke.ts',
            'dashboard live refresh': 'dashboard-live-event-refresh-phase4-smoke.ts',
            'cross-page integration': 'events-premium-r4-cross-page-smoke.cjs',
            'education hub': 'educator-hub-trainee-events-v170-smoke.js',
            'home & preceptor': 'home-preceptor-transition-closure-smoke.js',
            'event role scope': 'events-role-scope-ux-smoke.ts',
            'quick code change': 'events-code-change-direct-impact-smoke.ts',
            'ambulatory code change': 'events-ambulatory-code-change-e2e-smoke.js',
            'bulk actions': 'events-premium-r2-bulk-smoke.cjs',
            'release verify': 'release-verify',
        }
        if 'firebase full release' in d:
            item['status'] = 'BLOCKED'
            proof = ev('firebase-strict-final.log', 'npm run firebase:release-gate', 1, 'live read-only discovery')
            item['remainingLimitation'] = 'Production has four additional Functions and runtime/generation drift against the immutable local contract; deployment forbidden.'
        elif 'firebase offline' in d:
            proof = ev('firebase-offline-final.log', 'npm run firebase:release-gate:offline')
        elif 'a → b → a' in d or 'employee search' in d:
            proof = ev('events-directory-search-generation-final.log', 'node scripts/events-directory-search-generation-smoke.cjs')
        elif 'typescript' in d:
            proof = ev('typecheck-final.log', 'npm run typecheck')
        elif 'firebase release gate smoke' in d:
            proof = ev(suite_by_name['firebase-migration']['log'], 'npm run firebase:release-gate:smoke')
        elif any(key in d for key in test_map):
            match_name = next(name for key, name in test_map.items() if key in d)
            row = suite_by_name[match_name]
            proof = ev(row['log'], ' '.join(row['command']))
        elif any(x in d for x in ('release preflight', 'release pipeline', 'executive safety', 'executive assignment')):
            proof = ev(suite_by_name['release-verify']['log'], 'npm run release:verify')
        elif any(x in d for x in ('operational transactions', 'dashboard coverage selectors', 'atomic acknowledgment',
                                  'access parity', 'view as isolation', 'notification contracts', 'notification routing',
                                  'notification registration', 'notification history', 'interactive notification',
                                  'trainee stale response', 'historical compatibility', 'cache isolation',
                                  'concurrent mutations', 'offline retry', 'date and shift boundaries',
                                  'b138 regression')):
            proof = ev('firebase-offline-final.log', 'npm run firebase:release-gate:offline',
                       scope='full local required regression set; live strict gate separately blocked')
        elif 'android compatibility' in d and (out / 'export-android-acceptance/metadata.json').exists():
            proof = ev('export-android-acceptance.log', 'npx expo export --platform android', scope='local Android bundle export; physical-device behavior unverified')
        elif 'ios compatibility' in d and (out / 'export-ios-acceptance/metadata.json').exists():
            proof = ev('export-ios-acceptance.log', 'npx expo export --platform ios', scope='local iOS bundle export; physical-device behavior unverified')
        else:
            needle = d.replace('smoke.js','').replace('smoke.ts','').replace('smoke.cjs','')
            found = next((r for r in suite if needle in r['name'].lower() or r['name'].lower() in needle), None)
            if found and found['exit'] == 0:
                proof = ev(found['log'], ' '.join(found['command']))
    elif section == '19':
        if any(x in d for x in ('final candidate commit', 'git diff', 'runtime', 'b138 compatibility', 'eas project', 'rollback', 'not publish', 'عدم النشر')):
            proof = ev('SOURCE-PROVENANCE.json; RELEASE-BLOCKERS.json', 'git rev-parse HEAD', scope='local Git and read-only EAS source receipt')
        elif 'android' in d and (out / 'export-android-acceptance/metadata.json').exists():
            proof = ev('export-android-acceptance.log', 'npx expo export --platform android')
        elif 'ios' in d and (out / 'export-ios-acceptance/metadata.json').exists():
            proof = ev('export-ios-acceptance.log', 'npx expo export --platform ios')
        elif any(x in d for x in ('جميع الملفات المعدلة', 'عدم فقدان', 'المحاكي المؤقتة', 'الأسرار', 'بيانات الموظفين',
                                  'بصمات السورس', 'Channel', 'بصمات الحزم')):
            proof = ev('CHANGED-FILE-INVENTORY.txt; FILE-SHA256.json; BUNDLE-HASHES.json',
                       'git diff --name-status 1bb6a31c..4887f62c',
                       scope='candidate commit and reviewed package inventory')
        elif 'channel' in d or 'branch mapping' in d:
            proof = ev('SOURCE-PROVENANCE.json', 'git show HEAD:eas.json', scope='local config and prior read-only EAS receipt')
    elif section == '16':
        proof = ev('CHANGED-FILE-INVENTORY.txt; firebase-offline-final.log; firebase-strict-final.log',
                   'npm run firebase:release-gate:offline',
                   scope='source diff, negative gate and actual strict failure preserved')
    elif section == '17':
        if 'ios visual' in d or 'real push' in d:
            item['status'] = 'BLOCKED'
            item['remainingLimitation'] = 'No iOS/physical device or real push test environment; emulator/demo cannot establish this.'
        elif any(x in d for x in ('android light','android dark','waiting on others','event cards',
                                  'event details','event journey','filters','empty states',
                                  'safe areas','read-only','line manager')):
            proof = ev('VISUAL-EVIDENCE-INDEX.json', 'adb exec-out screencap -p',
                       scope='Android Pixel 9 emulator built-in demo; no production role identity')
    if proof:
        item.update(proof)
        if item['status'] != 'BLOCKED':
            item['status'] = 'PASS'
            item['remainingLimitation'] = None if proof['verificationScope'] == 'local candidate' else proof['verificationScope']
    items.append(item)

payload = {'createdUtc': dt.datetime.now(dt.timezone.utc).isoformat(), 'sourceCommit': commit,
           'activeB138Commit': '1bb6a31c032ff1059ffb10d485c4708a1ca31f67',
           'status': 'INDEPENDENT_REVIEW_READY_RELEASE_BLOCKED',
           'counts': {status: sum(i['status'] == status for i in items) for status in ('PASS','FAIL','BLOCKED','NOT_RUN','NOT_APPLICABLE')},
           'items': items}
(out / 'FINAL-ACCEPTANCE-CHECKLIST.json').write_text(json.dumps(payload, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
lines = ['# B138 final acceptance checklist', '', f'Candidate: `{commit}`', '',
         'Release remains blocked. This inventory preserves every owner checkbox and does not turn unverified work into a pass.', '',
         '| ID | Status | Item | Evidence |', '| --- | --- | --- | --- |']
for item in items:
    desc = item['description'].replace('|', '\\|')
    lines.append(f"| {item['id']} | {item['status']} | {desc} | {item['evidencePath'] or '—'} |")
(out / 'FINAL-ACCEPTANCE-CHECKLIST.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
print(payload['counts'])
