'use strict';

const fs = require('node:fs');
const path = require('node:path').posix;
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const ts = require('typescript');
const [provenance, archiveDir] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(provenance, 'utf8').replace(/^\uFEFF/, ''));
const dataPaths = new Set([
  'employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'swapAvailabilityIndex', 'onCallDaily',
  'manpowerRosterAttestations', 'personnelFiles', 'personnelFileSyncRuns', 'staffDataDirectory',
  'employees', 'personnelFile', 'scheduleDatasets', 'scheduleImportManifests', 'scheduleImportCutover',
  'scheduleOperationalEdits', 'scheduleOperationalEditJournal', 'scheduleImportClientMode',
  'scheduleImportClientViews', 'scheduleImportFreshness', 'googleDriveScheduleSync', 'rosterUploadDailyLimits',
  'oneDriveScheduleSync', 'newEventSourceImportReceipts', 'newEventEmployeeSearchManifests',
]);
const imports = new Set(['importScheduleFromBase64','importStaffDataFromBase64','importPersonnelFileFromBase64',
  'runVersionedWorkbook','createVersionedImportStore','createProtectedGoogleProvider','createRuntimeLoader']);
const writeMethods = new Set(['set', 'create', 'update', 'delete', 'add', 'setPair', 'bulkWriter', 'recursiveDelete']);
const archives = new Map();
const advertisementOnly = new Set(['archiveAdvertisement', 'pauseAdvertisement', 'resumeAdvertisement']);

const python = `import json,re,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
  selected={}
  total=0
  for info in z.infolist():
    n=info.filename.removeprefix('./')
    if not re.fullmatch(r'[a-zA-Z0-9_@./-]+',n) or n.startswith('/') or '..' in n.split('/') or 'node_modules' in n.split('/'):
      continue
    if n.endswith(('.js','.cjs','.mjs')) or n=='package.json':
      if n in selected or info.file_size>8_000_000: raise ValueError('invalid source member')
      total+=info.file_size
      if total>40_000_000: raise ValueError('archive too large')
      selected[n]=z.read(info).decode('utf-8-sig')
  print(json.dumps(selected))`;

function moduleData(name, source) {
  const ast = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const options = { allowJs: true, noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.Latest };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = file => file === name ? ast : undefined;
  const checker = ts.createProgram([name], options, host).getTypeChecker();
  const nested = new Map();
  const properties = new Map();
  const exports = new Map();
  for (const stmt of ast.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isBinaryExpression(stmt.expression) ||
        stmt.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue;
    const { left, right } = stmt.expression;
    const target = left.getText(ast);
    if (target === 'module.exports' && ts.isObjectLiteralExpression(right)) {
      for (const prop of right.properties) if (prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) exports.set(prop.name.text, prop);
    } else {
      const match = /^(?:module\.)?exports\.([A-Za-z_$][\w$]*)$/.exec(target);
      if (match) exports.set(match[1], right);
    }
  }
  function collectNested(node) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      const key = node.name.text;
      nested.set(key, [...(nested.get(key) || []), node]);
    }
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
      const key = node.name.text;
      properties.set(key, [...(properties.get(key) || []), node]);
    }
    ts.forEachChild(node, collectNested);
  }
  collectNested(ast);
  function declaration(node) {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    const target = symbol?.valueDeclaration || (symbol?.declarations?.length === 1 ? symbol.declarations[0] : null);
    return target && [ts.isVariableDeclaration, ts.isFunctionDeclaration, ts.isClassDeclaration, ts.isBindingElement]
      .some(predicate => predicate(target)) ? target : null;
  }
  return { ast, exports, nested, properties, declaration };
}

function archive(sha) {
  if (archives.has(sha)) return archives.get(sha);
  if (!/^[a-f0-9]{64}$/.test(sha)) throw Error('ARCHIVE_DIGEST_INVALID');
  const file = archiveDir + '/' + sha + '.zip';
  if (createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== sha) throw Error('ARCHIVE_DIGEST_CHANGED');
  const extracted = spawnSync('python', ['-c', python, file], { encoding: 'utf8', maxBuffer: 60 * 1024 * 1024, windowsHide: true });
  if (extracted.status !== 0) throw Error('ARCHIVE_PARSE_FAILED');
  const files = JSON.parse(extracted.stdout);
  const main = (files['package.json'] ? JSON.parse(files['package.json']).main : null) || 'index.js';
  const result = { files, main: main.replace(/^\.\//, ''), modules: new Map() };
  archives.set(sha, result);
  return result;
}

function inspect(row) {
  if (!row.archiveSha256) return { ...row, classification: ['UNVERIFIED_SOURCE'], issues: ['Source archive unavailable'] };
  const { main, files, modules } = archive(row.archiveSha256);
  const moduleFor = name => {
    if (!files[name]) return null;
    if (!modules.has(name)) modules.set(name, moduleData(name, files[name]));
    return modules.get(name);
  };
  const initial = moduleFor(main);
  const key = row.entryPoint || row.name;
  const line = (file, node) => moduleFor(file).ast.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const resolveModule = (file, source) => {
    if (!source?.startsWith('.')) return null;
    const resolved = path.normalize(path.join(path.dirname(file), source));
    return [resolved, resolved + '.js', resolved + '.cjs', resolved + '.mjs', resolved + '/index.js'].find(name => files[name]);
  };
  function binding(file, node, steps, seen = new Set()) {
    if (!node) return null;
    const id = file + ':' + node.kind + ':' + node.pos + ':' + node.end;
    if (seen.has(id)) return null;
    const chain = new Set([...seen, id]);
    const onward = (where, value) => binding(where, value, steps, chain);
    if (ts.isIdentifier(node)) return onward(file, moduleFor(file).declaration(node));
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) return onward(file, node.initializer);
    if (ts.isShorthandPropertyAssignment(node)) return onward(file, node.name);
    function member(object, name) {
      if (object?.module) return onward(object.file, moduleFor(object.file).exports.get(name));
      if (object?.node && ts.isObjectLiteralExpression(object.node)) {
        return onward(object.file, object.node.properties.find(item => item.name?.text === name));
      }
      return null;
    }
    if (ts.isBindingElement(node)) return member(onward(file, node.parent.parent.initializer), (node.propertyName || node.name).text);
    if (ts.isPropertyAccessExpression(node)) return member(onward(file, node.expression), node.name.text);
    if (ts.isCallExpression(node)) {
      if (node.expression.getText() === 'Object.freeze' && node.arguments.length === 1) return onward(file, node.arguments[0]);
      if (node.expression.getText() === 'require' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        const target = resolveModule(file, node.arguments[0].text);
        return target ? { file: target, module: true } : null;
      }
      const factory = onward(file, node.expression);
      if (!factory?.node?.body || !ts.isBlock(factory.node.body)) return null;
      const returns = factory.node.body.statements.filter(ts.isReturnStatement);
      if (returns.length !== 1) return null;
      const target = onward(factory.file, returns[0].expression);
      if (target) steps.push({ factoryFile: factory.file, factoryLine: line(factory.file, factory.node), factory: factory.node.name?.text });
      return target;
    }
    return { file, node };
  }
  function registeredExport() {
    for (const stmt of initial?.ast.statements || []) {
      if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) continue;
      const call = stmt.expression;
      let object;
      if (call.expression.getText() === 'Object.assign' && call.arguments[0]?.getText() === 'exports') object = call.arguments[1];
      if (ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'forEach' &&
          ts.isCallExpression(call.expression.expression) && call.expression.expression.expression.getText() === 'Object.entries') {
        const callback = call.arguments[0];
        const member = callback?.parameters?.[0]?.name;
        if (!member || !ts.isArrayBindingPattern(member) || member.elements.length !== 2) continue;
        const [name, handler] = member.elements.map(element => element.name?.getText());
        const assignments = callback.body?.statements?.filter(stmt => ts.isExpressionStatement(stmt) &&
          ts.isBinaryExpression(stmt.expression) &&
          stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          stmt.expression.left.getText() === 'exports[' + name + ']') || [];
        if (assignments.length !== 1) continue;
        const right = assignments[0].expression.right;
        if (right.getText() !== handler &&
            !(ts.isCallExpression(right) && right.expression.getText().endsWith('.onCall') &&
              right.arguments.some(argument => argument.body?.getText().includes('return ' + handler + '(')))) continue;
        object = call.expression.expression.arguments[0];
      }
      if (!object) continue;
      const steps = [];
      const resolved = binding(main, object, steps);
      if (!resolved?.node || !ts.isObjectLiteralExpression(resolved.node)) continue;
      const member = resolved.node.properties.find(property => property.name?.text === key);
      if (member) return { file: resolved.file, member, registeredAt: { file: main, line: line(main, stmt) }, steps };
    }
    return null;
  }
  let entryFile = main;
  let entry = initial?.exports.get(key);
  const registered = entry ? null : registeredExport();
  if (registered) {
    entry = registered.member;
    entryFile = registered.file;
  }
  let indirect = false;
  if (!entry) {
    const matchingFiles = Object.keys(files).filter(file => file !== 'package.json' && files[file].includes(key));
    const definitions = matchingFiles.flatMap(file => (moduleFor(file)?.nested.get(key) || []).map(node => ({ file, node })));
    const registrations = matchingFiles.flatMap(file => (moduleFor(file)?.properties.get(key) || [])
      .filter(node => !ts.isPropertyAssignment(node) || !ts.isStringLiteralLike(node.initializer))
      .map(node => ({ file, node })));
    const forwarding = registrations.filter(candidate => candidate.file === main && ts.isPropertyAssignment(candidate.node) &&
      ts.isPropertyAccessExpression(candidate.node.initializer) && candidate.node.initializer.name.text === key);
    const implementation = registrations.filter(candidate => candidate.file !== main);
    const candidates = definitions.length ? definitions : forwarding.length === 1 && implementation.length === 1 ? implementation : registrations;
    if (candidates.length === 1) {
      entryFile = candidates[0].file;
      entry = candidates[0].node;
      indirect = true;
    }
  }
  if (!entry) return { ...row, classification: ['UNVERIFIED_SOURCE'], issues: ['Entry point is indirect or missing from the static export table'] };

  const reached = new Set();
  const seen = new Set();
  const uses = [];
  const issues = new Set(indirect ? ['Named handler found but export registration needs authoritative tracing'] : []);
  const writeFiles = new Set();
  const writes = [];
  const invokedPorts = [];
  const conditionalManagementCalls = [];
  let importer = false;
  let trigger = Boolean(row.trigger?.trigger || row.trigger?.eventType !== 'http_or_managed_scheduler');
  function walk(file, root) {
    if (!root) return;
    const distinct = file + '@' + root.pos + ':' + root.end;
    if (seen.has(distinct)) return;
    seen.add(distinct);
    reached.add(file);
    const mod = moduleFor(file);
    function visit(node) {
      if (ts.isPropertyAccessExpression(node) && (node.expression.getText(mod.ast) === 'exports' ||
          node.expression.getText(mod.ast) === 'module.exports')) walk(file, mod.exports.get(node.name.text));
      if (ts.isPropertyAccessExpression(node) && (ts.isIdentifier(node.expression) || ts.isPropertyAccessExpression(node.expression))) {
        const selected = binding(file, node, []);
        if (selected?.node && selected.node !== node) {
          walk(selected.file, selected.node);
          return;
        }
      }
      if (ts.isIdentifier(node)) {
        if (imports.has(node.text)) importer = true;
        if (!(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
          const target = mod.declaration(node);
          if (target && ts.isBindingElement(target)) {
            const resolved = binding(file, target, []);
            if (resolved?.node) walk(resolved.file, resolved.node);
            else if (ts.isVariableDeclaration(target.parent.parent)) walk(file, target.parent.parent.initializer);
          } else walk(file, target);
        }
      }
      if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
        for (const value of node.text.split('/').filter(part => dataPaths.has(part))) {
          uses.push({ file, line: mod.ast.getLineAndCharacterOfPosition(node.getStart()).line + 1, collection: value,
            direct: file === entryFile && node.getStart() >= entry.getStart() && node.getEnd() <= entry.getEnd() });
        }
      }
      if (ts.isCallExpression(node)) {
        const expression = node.expression;
        const key = ts.isPropertyAccessExpression(expression) ? expression.name.text : ts.isIdentifier(expression) ? expression.text : '';
        if (ts.isIdentifier(expression) && key === 'resolveEducatorHubAccess') {
          invokedPorts.push({ key, file, line: line(file, node),
            entrypointBinding: 'index.js:educatorHubHandler(action=access)' });
        }
        if (file === 'educationalActivities.js' && ['resolveEducationalManagementAccess', 'assertManager'].includes(key)) {
          conditionalManagementCalls.push({ key, file, line: line(file, node) });
        }
        if (writeMethods.has(key) && ts.isPropertyAccessExpression(expression)) {
          const receiver = expression.expression.getText(mod.ast);
          if (/(?:\b(?:tx|transaction|batch|db|firestore|writer|ref|[\w$]+Ref|[\w$]+Batch)\b|\.doc\(|\.collection\(|\.batch\()/i.test(receiver)) {
            writeFiles.add(file);
            writes.push({ file, line: line(file, node), method: key, receiver: receiver.substring(0, 140) });
          }
        }
        if (/^(onSchedule|onDocument.+|onTaskDispatched|onDispatch|onRun|onCreate|onUpdate|onWrite|schedule|onPublish)$/.test(key)) trigger = true;
        if (key === 'require' || expression.kind === ts.SyntaxKind.ImportKeyword) {
          const source = node.arguments[0];
          if (!source || !ts.isStringLiteralLike(source)) issues.add('Dynamic module binding ' + file);
          else if (source.text.startsWith('.')) {
            const resolved = path.normalize(path.join(path.dirname(file), source.text));
            const match = [resolved, resolved + '.js', resolved + '.cjs', resolved + '.mjs', resolved + '/index.js'].find(name => files[name]);
            if (!match && !resolved.endsWith('.json')) issues.add('Unresolved internal import ' + file + ' ' + source.text);
            if (match) {
              const imported = moduleFor(match);
              const parent = node.parent;
              const picked = ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)
                ? parent.name.elements.map(el => (el.propertyName || el.name).text)
                : ts.isPropertyAccessExpression(parent) ? [parent.name.text] : [];
              if (picked.length && picked.every(name => imported.exports.has(name))) {
                for (const name of picked) walk(match, imported.exports.get(name));
              } else {
                walk(match, imported.ast);
              }
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(root);
  }

  walk(entryFile, entry);
  const dependencies = [...new Map(uses.map(item => [item.file + ':' + item.line + ':' + item.collection, item])).values()];
  const classification = [];
  if (dependencies.length) classification.push('Schedule Readers');
  if (dependencies.length && importer) classification.push('Schedule Writers');
  if (dependencies.some(item => writeFiles.has(item.file)) && !importer) classification.push('Operational Mutation Writers');
  if (trigger) classification.push('Triggers and Scheduled Functions');
  if (!dependencies.length && !importer && issues.size === 0) classification.push('Independent / Unaffected Functions candidate');
  if (row.managedRevisionMatchesTraffic === false) issues.add('Managed archive and actual Cloud Run traffic revision differ');
  const reviewedAdvertisement = row.servingCodeVerified === true && advertisementOnly.has(row.name) &&
    entryFile === 'appControl.js' && entry.getText(moduleFor(entryFile).ast).includes('setAdvertisementStatus') &&
    dependencies.every(item => item.collection === 'employees');
  if (reviewedAdvertisement) return { ...row, classification: ['Independent / Unaffected Functions'],
    dependencyLocations: dependencies, executionEntry: { file: entryFile, line: line(entryFile, entry),
      registration: registered?.registeredAt || null, factoryBindings: registered?.steps || [] },
    modules: [...reached].sort(), possibleWriteModules: [...writeFiles].sort(), possibleWriteLocations: writes,
    decision: 'Employee collection access verifies Owner authority; mutation writes advertisement and app control records only.', issues: [] };
  if (!classification.length) classification.push('Execution path requires focused verification');
  return { ...row, classification, dependencyLocations: dependencies,
    executionEntry: { file: entryFile, line: line(entryFile, entry), registration: registered?.registeredAt || null, factoryBindings: registered?.steps || [] },
    possibleWriteLocations: [...new Map(writes.map(item => [item.file + ':' + item.line + ':' + item.method, item])).values()],
    invokedPorts, conditionalManagementCalls,
    modules: [...reached].sort(),
    possibleWriteModules: [...writeFiles].sort(), issues: [...issues].sort() };
}

const inspected = rows.map(row => {
  try { return inspect(row); }
  catch (error) { return { ...row, classification: ['UNVERIFIED_SOURCE'], issues: [error.message] }; }
});
const counts = {};
for (const row of inspected) for (const category of row.classification) counts[category] = (counts[category] || 0) + 1;
console.log(JSON.stringify({ counts, authoritativeFullDependencyClosure: false, routes: inspected }, null, 2));
