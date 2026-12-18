'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');


function loadAccessHelper() {
  const source = read('app/events/eventCreationAccess.ts');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      strict: true,
    },
    reportDiagnostics: true,
    fileName: 'eventCreationAccess.ts',
  });
  const errors = (compiled.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, 'eventCreationAccess.ts transpiles without TypeScript diagnostics');
  const module = { exports: {} };
  const script = new vm.Script(`(function(exports,module,require){${compiled.outputText}\n})`, { filename: 'eventCreationAccess.js' });
  script.runInThisContext()(module.exports, module, require);
  return module.exports;
}

const access = loadAccessHelper();
const resolve = access.resolveEventPrefillAccess;
const isAccessCode = access.isEventCreationAccessMutationCode;

assert.deepEqual(resolve({ employeeId: '100', allowedEmployeeIds: undefined, scopeReady: true }), { allowed: true, pending: false, message: '' });
assert.deepEqual(resolve({ employeeId: '100', allowedEmployeeIds: ['100', '200'], scopeReady: false }), { allowed: false, pending: true, message: '' });
assert.equal(resolve({ employeeId: '00100', allowedEmployeeIds: ['100', '200'], scopeReady: true }).allowed, true, 'canonical employee identity preserves valid prefill scope');
assert.equal(resolve({ employeeId: '300', allowedEmployeeIds: ['100', '200'], scopeReady: true }).allowed, false, 'out-of-scope prefill is denied before opening the Event modal');
assert.match(resolve({ employeeId: '300', allowedEmployeeIds: ['100', '200'], scopeReady: true }).message, /outside your current Event access scope/i);
assert.equal(isAccessCode('scope_denied'), true);
assert.equal(isAccessCode('not_allowed'), true);
assert.equal(isAccessCode('trainee_coverage_scope_too_large'), false);
assert.equal(isAccessCode('replacement_trainer_unavailable'), false);
console.log('PASS Event prefill scope helper');

const events = read('app/EventsScreen.tsx');
const education = read('app/educatorHub/EducationTrainerWorkspace.tsx');
const mutation = read('functions/shiftEventMutation.js').replace(/\r\n/g,'\n');

assert(events.includes("from './events/eventCreationAccess'"));
assert(!events.includes("if (!canCreateEvent || !eventPrefill) return;\n    if (currentRole === 'line_manager' && !scopeReady) return;"));
assert(events.includes('allowedEmployeeIds: eventCreationAllowedEmployeeIds'));
assert(events.includes("Alert.alert('Employee unavailable', access.message)"));
assert(events.includes('allowedEmployeeIds={eventCreationAllowedEmployeeIds}'));
assert(events.includes('const prefillAccess = resolveEventPrefillAccess({'));
assert(events.includes('setLookupWarning(prefillAccess.message)'));
assert(events.includes("sourceLabel: String(prefill.source || '').trim().toLowerCase().startsWith('education_hub') ? 'Education Hub' : 'Dashboard'"));
console.log('PASS every Line Manager may open an Event prefill for any employee while Acting Supervisor scope remains explicit');

assert(events.includes('const [eventAccessError, setEventAccessError] = useState'));
assert(events.includes('error instanceof ShiftEventOperationalMutationError && isEventCreationAccessMutationCode(error.mutationCode)'));
assert(events.includes("setTraineeCoverageError('');\n            setEventAccessError(error.message"));
assert(events.includes("setTraineeCoverageError('Could not check orientee coverage. Try again.');"));
assert(events.includes("Alert.alert('Event unavailable', eventAccessError)"));
assert(events.includes('!!eventAccessError || (traineeCoverage?.required === true && !traineeCoverageComplete)'));
assert(events.includes("if (!loading && !error && !preview?.required) return null;"));
console.log('PASS access failures no longer masquerade as Training Coverage and no-trainee success renders no coverage card');

assert(education.includes("source: 'education_hub'"));
assert(education.includes("source: 'education_hub_quick_code_change'"));
assert(!education.includes("eventPrefill: {\n        source: 'dashboard'"));
console.log('PASS Education Hub Event shortcut identifies its real source');

const tokens = {
  collection: (events.match(/collection\(/g) || []).length,
  getDoc: (events.match(/getDoc\(/g) || []).length,
  getDocs: (events.match(/getDocs\(/g) || []).length,
  onSnapshot: (events.match(/onSnapshot\(/g) || []).length,
  setInterval: (events.match(/setInterval\(/g) || []).length,
  query: (events.match(/query\(/g) || []).length,
  where: (events.match(/where\(/g) || []).length,
  limit: (events.match(/limit\(/g) || []).length,
};
// R4 adds exactly ONE user-triggered, bounded employee-directory name-prefix query.
// It must not become an automatic listener, an unbounded Event scan or a new
// backend permission path. Keep the original two single-document lookups and
// original ID-based directory query unchanged.
assert.deepEqual(tokens, { collection: 2, getDoc: 2, getDocs: 2, onSnapshot: 0, setInterval: 0, query: 2, where: 1, limit: 2 });
assert(events.includes('async function findEmployeeByName() {'), 'R4 name lookup is an explicit user action');
assert(events.includes('if (!term || !canOpenEvents || demo) return;'), 'name lookup is gated by valid input and role');
assert(events.includes("collection(db, 'employeeDirectory'),\n        orderBy('fullNameKey', 'asc'),\n        startAt(term),\n        endAt(`${term}\\uf8ff`),\n        limit(EVENT_NAME_SEARCH_RESULT_LIMIT),"), 'R4 name lookup must use an indexed, prefix-bounded, capped directory query');
assert(read('app/events/eventEmployeeNameSearch.ts').includes('export const EVENT_NAME_SEARCH_RESULT_LIMIT = 12;'), 'R4 directory search cap is 12');
assert(!events.includes("getDocs(collection(db, 'shiftEvents'))"), 'R4 must not read all Events');
assert(!education.includes('onSnapshot('));
assert(!education.includes('setInterval('));
assert(!read('app/events/eventCreationAccess.ts').match(/firebase|firestore|httpsCallable|onSnapshot|setInterval/i));
console.log('PASS original read budget plus one explicit indexed 12-result name search; no listeners/polling/new callable');

// Object injection still accepts all caller properties. The removed binding
// was unread; exercise the actual role/Acting gate rather than its spelling.
const createAuthorityProof = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'event-create-authority-contract-smoke.cjs')], { encoding: 'utf8', windowsHide: true });
assert.equal(createAuthorityProof.status, 0, createAuthorityProof.stdout + createAuthorityProof.stderr);
assert(mutation.includes('if (CREATE_ROLES.has(role)) {\n    return null;\n  }'));
assert(!mutation.includes('This employee is outside your managed employee scope.'));
assert(mutation.includes('const EVENT_OPERATIONS_ROLES = new Set(["owner", "operation"]);'));
assert(mutation.includes('const BULK_ACTOR_ROLES = new Set(["owner", "operation"]);'));
assert(mutation.includes('const CREATE_ROLES = new Set(["owner", "operation", "line_manager", "supervisor"]);'));
assert(mutation.includes('const preview = await buildTraineeCoveragePreview({'));
assert(mutation.includes('required: items.length > 0'));
assert(mutation.includes('if (!EVENT_OPERATIONS_ROLES.has(role)'));
assert(mutation.includes('!sameEventCreator(current, actor, canonicalEmployeeId)'));
assert(mutation.includes('await assertCurrentEventPrincipal({'));
console.log('PASS Events global create/preview and signed owner-operation-only decisions with author-restricted edits');

console.log('EDUCATION HUB EVENT + TRAINEE COVERAGE SCOPE v1.1.0: PASS');
