#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// The original B137 contract remains immutable and directly selectable for
// historical verification. Local B138 qualification uses a separately reviewed,
// SHA-pinned candidate contract; neither path is computed from live source.
const HISTORICAL_CONTRACT_PATH = path.join(__dirname, 'firebase-production-release-gate.contract.json');
const CONTRACT_PATH = process.argv.includes('--historical-baseline')
  ? HISTORICAL_CONTRACT_PATH
  : path.join(__dirname, 'b138-protection', 'firebase-production-release-gate.b138.contract.json');
const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx']);
const QUERY_TOKEN_RE = /(\.where\s*\(|\bwhere\s*\(|\.orderBy\s*\(|\borderBy\s*\(|\bcollectionGroup\s*\(|\bstartAfter\s*\(|\bstartAt\s*\(|\bendBefore\s*\(|\bendAt\s*\()/;
const INEQUALITY_OPERATORS = new Set(['<', '<=', '>', '>=', '!=', 'not-in']);

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

const WINDOWS_SHELL_COMMANDS = new Set(['npm', 'npx', 'firebase', 'gcloud']);

function quoteWindowsShellArg(value) {
  const text = String(value);
  if (text.includes('\0')) throw new Error('Command argument contains a NUL byte.');
  // Do not quote ordinary CLI tokens on Windows. cmd.exe can preserve literal
  // quotes when /S /C is combined with an already-quoted token, which caused
  // Firebase/gcloud to receive names such as "functions:list" and "firestore".
  // Quote only tokens that contain cmd metacharacters, whitespace, or parentheses.
  if (/^[A-Za-z0-9_./:=@,+-]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function prepareSpawn(command, args, platform = process.platform, env = process.env) {
  if (platform !== 'win32' || !WINDOWS_SHELL_COMMANDS.has(command)) {
    return { executable: command, args };
  }

  const commandLine = [command, ...args.map(quoteWindowsShellArg)].join(' ');
  return {
    executable: env.ComSpec || env.COMSPEC || 'cmd.exe',
    args: ['/d', '/s', '/c', commandLine],
  };
}

function run(command, args, options = {}) {
  const invocation = prepareSpawn(command, args);
  const result = spawnSync(invocation.executable, invocation.args, {
    cwd: options.cwd || ROOT,
    env: { ...process.env, ...(options.env || {}) },
    encoding: 'utf8',
    maxBuffer: options.maxBuffer || 32 * 1024 * 1024,
    stdio: options.inherit ? 'inherit' : 'pipe',
    windowsHide: true,
  });

  if (result.error) {
    const error = new Error(`${command} could not be started: ${result.error.message}`);
    error.code = 'COMMAND_START_FAILED';
    throw error;
  }

  if (result.status !== 0) {
    const stderr = String(result.stderr || '').trim();
    const stdout = String(result.stdout || '').trim();
    const detail = stderr || stdout || `exit code ${result.status}`;
    const error = new Error(`${command} ${args.join(' ')} failed: ${detail}`);
    error.code = 'COMMAND_FAILED';
    error.exitCode = result.status;
    throw error;
  }

  return String(result.stdout || '');
}

function walkSourceFiles() {
  const result = [];
  for (const base of ['app', 'functions']) {
    const root = path.join(ROOT, base);
    if (!fs.existsSync(root)) continue;
    const stack = [root];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'build') continue;
        const absolute = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(absolute);
        else if (SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) result.push(absolute);
      }
    }
  }
  return result.sort();
}

function relative(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

function computeQuerySurface() {
  const files = {};
  for (const filePath of walkSourceFiles()) {
    const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const selected = new Set();
    for (let i = 0; i < lines.length; i += 1) {
      if (!QUERY_TOKEN_RE.test(lines[i])) continue;
      for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j += 1) selected.add(j);
    }
    if (!selected.size) continue;
    const normalized = [...selected]
      .sort((a, b) => a - b)
      .map((index) => lines[index].replace(/\s+$/g, ''))
      .join('\n')
      .trim();
    files[relative(filePath)] = sha256(normalized);
  }

  const overallInput = Object.entries(files)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, hash]) => `${name}:${hash}`)
    .join('\n');

  return {
    overallSha256: sha256(overallInput),
    fileCount: Object.keys(files).length,
    files,
  };
}

function parseSimpleConstantMaps(text) {
  const maps = new Map();
  const objectRe = /const\s+([A-Za-z_$][\w$]*)\s*=\s*\{([\s\S]*?)\n\};/g;
  for (const match of text.matchAll(objectRe)) {
    const entries = new Map();
    const body = match[2];
    for (const item of body.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*['"]([^'"]+)['"]/g)) {
      entries.set(item[1], item[2]);
    }
    if (entries.size) maps.set(match[1], entries);
  }
  return maps;
}

function resolveCollectionExpression(raw, constantMaps) {
  const clean = String(raw || '').trim();
  const literal = clean.match(/^['"]([^'"]+)['"]$/);
  if (literal) return literal[1];
  const property = clean.match(/^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/);
  if (property && constantMaps.get(property[1])?.has(property[2])) return constantMaps.get(property[1]).get(property[2]);
  return clean;
}

function findBalancedCall(text, openParenIndex, maxLength = 8000) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  const endLimit = Math.min(text.length, openParenIndex + maxLength);
  for (let i = openParenIndex; i < endLimit; i += 1) {
    const char = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function parseWheres(text) {
  const filters = [];
  const re = /(?:\.where|\bwhere)\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]/g;
  for (const match of text.matchAll(re)) filters.push({ field: match[1], operator: match[2] });
  return filters;
}

function scanMultiRangeQueries(sourceFiles = walkSourceFiles()) {
  const sites = [];
  for (const filePath of sourceFiles) {
    const text = fs.readFileSync(filePath, 'utf8');
    const constantMaps = parseSimpleConstantMaps(text);

    for (const match of text.matchAll(/\bdb\.collection\s*\(/g)) {
      const open = match.index + match[0].lastIndexOf('(');
      const argEnd = findBalancedCall(text, open, 500);
      if (argEnd < 0) continue;
      const collectionExpr = text.slice(open + 1, argEnd - 1);
      const collection = resolveCollectionExpression(collectionExpr, constantMaps);
      let end = argEnd;
      // Read this query's fluent chain only. A semicolon can terminate an
      // entire Promise.all and must not combine its independent queries.
      for (;;) {
        const next = text.slice(end).match(/^\s*\.\s*[A-Za-z_$][\w$]*\s*\(/);
        if (!next) break;
        const callOpen = end + next[0].lastIndexOf('(');
        const callEnd = findBalancedCall(text, callOpen, 5000);
        if (callEnd < 0) throw new Error(`Unterminated query chain in ${relative(filePath)}`);
        end = callEnd;
      }
      const chunk = text.slice(match.index, end);
      const filters = parseWheres(chunk);
      const inequalityFields = new Set(filters.filter((f) => INEQUALITY_OPERATORS.has(f.operator)).map((f) => f.field));
      if (inequalityFields.size > 1) sites.push({ source: relative(filePath), collectionGroup: collection, filters });
    }

    for (const match of text.matchAll(/\bquery\s*\(/g)) {
      const open = match.index + match[0].lastIndexOf('(');
      const end = findBalancedCall(text, open, 5000);
      if (end < 0) continue;
      const chunk = text.slice(match.index, end);
      const collectionMatch = chunk.match(/collection\s*\(\s*db\s*,\s*['"]([^'"]+)['"]/);
      if (!collectionMatch) continue;
      const filters = parseWheres(chunk);
      const inequalityFields = new Set(filters.filter((f) => INEQUALITY_OPERATORS.has(f.operator)).map((f) => f.field));
      if (inequalityFields.size > 1) sites.push({ source: relative(filePath), collectionGroup: collectionMatch[1], filters });
    }
  }

  const unique = new Map();
  for (const site of sites) {
    const key = querySiteKey(site);
    if (!unique.has(key)) unique.set(key, site);
  }
  return [...unique.values()].sort((a, b) => querySiteKey(a).localeCompare(querySiteKey(b)));
}

function querySiteKey(site) {
  const filters = [...site.filters]
    .map((item) => `${item.field}:${item.operator}`)
    .sort()
    .join(',');
  return `${site.source}|${site.collectionGroup}|${filters}`;
}

function canonicalIndex(index) {
  const resourceName = String(index.name || '');
  const nameMatch = resourceName.match(/\/collectionGroups\/([^/]+)\/indexes\//);
  const collectionGroup = index.collectionGroup || (nameMatch ? nameMatch[1] : undefined);
  const fields = (index.fields || [])
    .filter((field) => field.fieldPath !== '__name__')
    .map((field) => {
      if (field.order) return { fieldPath: field.fieldPath, mode: 'order', value: field.order };
      if (field.arrayConfig) return { fieldPath: field.fieldPath, mode: 'array', value: field.arrayConfig };
      if (field.vectorConfig) return { fieldPath: field.fieldPath, mode: 'vector', value: JSON.stringify(field.vectorConfig) };
      return { fieldPath: field.fieldPath, mode: 'unknown', value: '' };
    });
  return {
    collectionGroup,
    queryScope: index.queryScope || 'COLLECTION',
    fields,
  };
}

function indexKey(index) {
  const canonical = canonicalIndex(index);
  return `${canonical.collectionGroup}|${canonical.queryScope}|${canonical.fields.map((f) => `${f.fieldPath}:${f.mode}:${f.value}`).join('|')}`;
}

function canonicalFieldOverrides(items) {
  return (items || []).map((item) => JSON.stringify(item)).sort();
}

function parseJsonFromOutput(output) {
  const clean = String(output || '').replace(/^\uFEFF/, '').trim();
  const objectStart = clean.indexOf('{');
  const arrayStart = clean.indexOf('[');
  let start = -1;
  if (objectStart >= 0 && arrayStart >= 0) start = Math.min(objectStart, arrayStart);
  else start = Math.max(objectStart, arrayStart);
  if (start < 0) throw new Error('Command did not return JSON.');
  const candidate = clean.slice(start);
  return JSON.parse(candidate);
}

function parseFunctionsList(output) {
  const clean = require('../functions/shared/asciiControls').stripAnsiSgr(String(output || ''))
    .replace(/Γöé/g, '│');
  const rows = [];
  for (const rawLine of clean.split(/\r?\n/)) {
    if (!rawLine.includes('│')) continue;
    const parts = rawLine.split('│').map((part) => part.trim()).filter(Boolean);
    if (parts.length !== 6 || !['v1', 'v2', 'run'].includes(parts[1]) || parts[0] === 'Function') continue;
    rows.push({
      name: parts[0],
      version: parts[1],
      trigger: parts[2],
      location: parts[3],
      memory: parts[4],
      runtime: parts[5],
    });
  }
  if (!rows.length) {
    for (const rawLine of clean.split(/\r?\n/)) {
      const match = rawLine.match(/([A-Za-z][A-Za-z0-9_]+)\s+[^A-Za-z0-9]+\s*(v1|v2|run)\s+[^A-Za-z0-9]+\s*([^|]+?)(?:\s+[^A-Za-z0-9]+\s*)(us-[a-z0-9-]+)\s+[^A-Za-z0-9]+\s*(\d+|---)\s+[^A-Za-z0-9]+\s*(nodejs\d+)/);
      if (match) rows.push({ name: match[1], version: match[2], trigger: match[3].trim(), location: match[4], memory: match[5], runtime: match[6] });
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function deployedTriggerClass(trigger) {
  if (trigger === 'callable') return 'callable';
  if (trigger === 'https') return 'https';
  if (trigger === 'scheduled') return 'scheduled';
  if (trigger === 'taskQueue') return 'taskQueue';
  if (trigger.includes('cloud.firestore') && (trigger.endsWith('document.create') || /^google\.cloud\.firestore\.document\.v[0-9]+\.created(?:\.withAuthContext)?$/.test(trigger))) return 'firestore:create';
  if (trigger.includes('cloud.firestore')) return 'firestore:write';
  return trigger;
}

function localTriggerClass(endpoint, trigger) {
  const ep = endpoint || {};
  const tr = trigger || {};
  if (ep.callableTrigger || tr.labels?.['deployment-callable'] === 'true') return 'callable';
  if (ep.httpsTrigger || tr.httpsTrigger) return 'https';
  if (ep.scheduleTrigger) return 'scheduled';
  if (ep.taskQueueTrigger) return 'taskQueue';
  const eventType = ep.eventTrigger?.eventType || tr.eventTrigger?.eventType || '';
  if (/firestore/i.test(eventType) && /(create|created)/i.test(eventType)) return 'firestore:create';
  if (/firestore/i.test(eventType)) return 'firestore:write';
  if (/pubsub/i.test(eventType) && tr.labels?.['deployment-scheduled'] === 'true') return 'scheduled';
  return 'unknown';
}

function loadLocalFunctions(projectId) {
  const script = String.raw`
const path = require('path');
const root = process.argv[1];
const projectId = process.argv[2];
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || projectId;
process.env.FIREBASE_CONFIG = process.env.FIREBASE_CONFIG || JSON.stringify({ projectId });
console.log = (...args) => process.stderr.write(args.join(' ') + '\n');
console.info = console.log;
console.warn = console.log;
const mod = require(path.join(root, 'functions', 'index.js'));
const rows = Object.entries(mod).map(([name, fn]) => {
  const ep = fn && fn.__endpoint ? fn.__endpoint : {};
  const tr = fn && fn.__trigger ? fn.__trigger : {};
  const platform = ep.platform || tr.platform || '';
  let version = 'unknown';
  if (platform === 'gcfv2' || platform === 'v2') version = 'v2';
  else if (platform === 'gcfv1' || platform === 'v1') version = 'v1';
  else if (fn && fn.__trigger && !fn.__endpoint) version = 'v1';
  let triggerClass = 'unknown';
  if (ep.callableTrigger || (tr.labels && tr.labels['deployment-callable'] === 'true')) triggerClass = 'callable';
  else if (ep.httpsTrigger || tr.httpsTrigger) triggerClass = 'https';
  else if (ep.scheduleTrigger) triggerClass = 'scheduled';
  else if (ep.taskQueueTrigger) triggerClass = 'taskQueue';
  else {
    const eventType = (ep.eventTrigger && ep.eventTrigger.eventType) || (tr.eventTrigger && tr.eventTrigger.eventType) || '';
    if (/firestore/i.test(eventType) && /(create|created)/i.test(eventType)) triggerClass = 'firestore:create';
    else if (/firestore/i.test(eventType)) triggerClass = 'firestore:write';
    else if (/pubsub/i.test(eventType)) triggerClass = 'scheduled';
  }
  return { name, version, triggerClass };
}).sort((a, b) => a.name.localeCompare(b.name));
process.stdout.write('__DUTYSYNC_LOCAL_FUNCTIONS__' + JSON.stringify(rows));
`;
  const output = run(process.execPath, ['-e', script, ROOT, projectId], {
    env: { GCLOUD_PROJECT: projectId, FIREBASE_CONFIG: JSON.stringify({ projectId }) },
    maxBuffer: 16 * 1024 * 1024,
  });
  const marker = '__DUTYSYNC_LOCAL_FUNCTIONS__';
  const markerIndex = output.lastIndexOf(marker);
  if (markerIndex < 0) throw new Error('Local function inventory marker was not produced.');
  return JSON.parse(output.slice(markerIndex + marker.length).trim());
}

function compareFunctionContract(contract, localRows, deployedRows, mode, report, productionDiscoveryAvailable = true, productionRows = null) {
  const expected = new Map(contract.expectedFunctions.map((item) => [item.name, item]));
  const local = new Map(localRows.map((item) => [item.name, item]));
  const deployed = new Map(deployedRows.map((item) => [item.name, item]));

  const missingLocal = [...expected.keys()].filter((name) => !local.has(name));
  const extraLocal = [...local.keys()].filter((name) => !expected.has(name));
  if (missingLocal.length || extraLocal.length) {
    report.fail('Local Function topology', `missing=[${missingLocal.join(', ')}] extra=[${extraLocal.join(', ')}]`);
  } else {
    report.pass('Local Function topology', `${local.size} exports match the contract`);
  }

  const localDrift = [];
  for (const [name, expectedItem] of expected) {
    const localItem = local.get(name);
    if (!localItem) continue;
    if (localItem.version !== 'unknown' && localItem.version !== expectedItem.version) localDrift.push(`${name}: ${localItem.version} != ${expectedItem.version}`);
    const expectedClass = deployedTriggerClass(expectedItem.trigger);
    if (localItem.triggerClass !== 'unknown' && localItem.triggerClass !== expectedClass) localDrift.push(`${name}: ${localItem.triggerClass} != ${expectedClass}`);
  }
  if (localDrift.length) report.fail('Local Function generation/trigger contract', localDrift.slice(0, 12).join('; '));
  else report.pass('Local Function generation/trigger contract', 'no v1/v2 or trigger-class drift detected');

  if (mode === 'offline' || !productionDiscoveryAvailable) return;

  const pendingCreateValues = String(process.env.DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_CREATE || '').split(',').map((v) => v.trim()).filter(Boolean);
  let allowedPendingCreate = new Set(pendingCreateValues);
  if (pendingCreateValues.length !== allowedPendingCreate.size) {
    report.fail('Production Function pending-create allowance', 'duplicate Function names are not allowed');
    allowedPendingCreate = new Set();
  }
  const productionExpected = productionRows ? new Map(productionRows.map((item) => [item.name, item])) : expected;
  const unknownPendingCreates = [...allowedPendingCreate].filter((name) => !productionExpected.has(name));
  if (unknownPendingCreates.length) {
    report.fail('Production Function pending-create allowance', `unknown Functions=[${unknownPendingCreates.join(', ')}]`);
    allowedPendingCreate = new Set();
  }
  if (allowedPendingCreate.size && mode !== 'predeploy') {
    report.fail('Production Function pending-create allowance', 'DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_CREATE is valid only in predeploy mode');
    allowedPendingCreate = new Set();
  }
  const runtimeRollout = loadRuntimeRolloutManifest(contract, mode, report);
  const functionChanges = loadFunctionChangeManifest(contract, mode, report);
  const missingDeployed = [...productionExpected.keys()].filter((name) => !deployed.has(name) && !allowedPendingCreate.has(name));
  const extraDeployed = [...deployed.keys()].filter((name) => !productionExpected.has(name));
  if (missingDeployed.length || extraDeployed.length) {
    report.fail('Production Function inventory', `missing=[${missingDeployed.join(', ')}] extra=[${extraDeployed.join(', ')}]`);
  } else {
    const allowed = [...productionExpected.keys()].filter((name) => !deployed.has(name) && allowedPendingCreate.has(name));
    report.pass('Production Function inventory', `${deployed.size} deployed; pending-create allowance=[${allowed.join(', ')}]`);
  }

  const drift = [];
  for (const [name, expectedItem] of productionExpected) {
    const actual = deployed.get(name);
    if (!actual) continue;
    const plannedChange = functionChanges?.get(name);
    for (const field of ['version', 'trigger', 'location', 'memory', 'runtime']) {
      if (plannedChange) {
        if (String(actual[field]) !== String(plannedChange.from[field])) {
          drift.push(`${name}.${field}: ${actual[field]} != manifest from ${plannedChange.from[field]}`);
        }
        continue;
      }
      if (field === 'runtime' && runtimeRollout) {
        const expectedRuntime = runtimeRollout.completed.has(name) ? runtimeRollout.to : runtimeRollout.from;
        if (String(actual[field]) !== expectedRuntime) drift.push(`${name}.runtime: ${actual[field]} != manifest ${expectedRuntime}`);
        continue;
      }
      if (String(actual[field]) === String(expectedItem[field])) continue;
      drift.push(`${name}.${field}: ${actual[field]} != ${expectedItem[field]}`);
    }
  }
  if (drift.length) report.fail('Production Function generation/runtime contract', drift.slice(0, 15).join('; '));
  else if (functionChanges?.size) {
    report.pass('Production Function generation/runtime contract', `${functionChanges.size} exact predeploy Function change(s) match deployed from-state and reviewed to-state`);
  } else if (runtimeRollout) {
    report.pass('Production Function generation/runtime contract', `all non-runtime fields match; manifest pins ${runtimeRollout.completed.size} ${runtimeRollout.to} and ${runtimeRollout.pending.size} ${runtimeRollout.from}`);
  } else {
    report.pass('Production Function generation/runtime contract', 'version/trigger/location/memory/runtime all match');
  }
}

function loadReviewedProductionBaseline(contract, mode, report) {
  if (!contract.reviewedProductionBaseline) return null;
  const pin = contract.reviewedProductionBaseline;
  const baselinePath = path.join(ROOT, pin.file);
  const verifierPath = path.join(ROOT, pin.verifier);
  for (const [label, file, expectedHash] of [
    ['baseline', baselinePath, pin.sha256],
    ['verifier', verifierPath, pin.verifierSha256],
  ]) {
    if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== expectedHash) {
      report.fail('Reviewed production baseline integrity', `${label} SHA256 differs from the fixed contract`);
      return null;
    }
  }
  const baseline = readJson(baselinePath);
  const rows = baseline.functions || [];
  const names = rows.map((row) => row.firebaseCli?.name);
  if (baseline.project !== contract.projectId || baseline.kind !== 'owner-approved-current-production-recertification' ||
      rows.length !== 174 || new Set(names).size !== 174 || rows.some((row) => !row.metadata?.build || !row.metadata?.serviceAccount || !row.iam)) {
    report.fail('Reviewed production baseline integrity', '174 unique, sourced, IAM-pinned production Functions are required');
    return null;
  }
  report.pass('Reviewed production baseline integrity', '174 fixed production rows and verifier hashes match');
  if (mode === 'strict') {
    try {
      const output = run('python', [pin.verifier]);
      const result = parseJsonFromOutput(output);
      if (result.status !== 'PASS' || result.count !== 174 || result.metadataVerified !== 174 || result.iamVerified !== 174) {
        throw new Error(`unexpected verifier result: ${JSON.stringify(result)}`);
      }
      report.pass('Reviewed production metadata/IAM', '174 active Function builds, sources, accounts, revisions and IAM policies match');
    } catch (error) {
      report.fail('Reviewed production metadata/IAM', error.message);
    }
  }
  return rows.map((row) => row.firebaseCli);
}

function loadRuntimeRolloutManifest(contract, mode, report) {
  const legacyAllowance = String(process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION || '').trim();
  const manifestPath = String(process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST || '').trim();
  const deployTargets = String(process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (legacyAllowance) {
    report.fail('Production runtime rollout manifest', 'DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION is not accepted; use the per-Function rollout manifest');
  }
  if (!manifestPath) {
    if (deployTargets.length && !String(process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST || '').trim()) {
      report.fail('Production runtime rollout manifest', 'deploy targets were provided without an approved rollout manifest');
    }
    return null;
  }
  if (mode !== 'predeploy') {
    report.fail('Production runtime rollout manifest', 'DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST is valid only in predeploy mode');
    return null;
  }
  const errors = [];
  if (!path.isAbsolute(manifestPath)) errors.push('manifest path must be absolute');
  let manifest = null;
  try {
    manifest = readJson(manifestPath);
  } catch (error) {
    errors.push(`manifest could not be read: ${error.message}`);
  }
  if (!manifest) {
    report.fail('Production runtime rollout manifest', errors.join('; '));
    return null;
  }

  const expectedNames = contract.expectedFunctions.map((item) => item.name).sort();
  const expectedNameSet = new Set(expectedNames);
  const completedList = Array.isArray(manifest.completedFunctions) ? manifest.completedFunctions.map(String) : [];
  const pendingList = Array.isArray(manifest.pendingFunctions) ? manifest.pendingFunctions.map(String) : [];
  const nextBatch = Array.isArray(manifest.nextBatch) ? manifest.nextBatch.map(String) : [];
  const completed = new Set(completedList);
  const pending = new Set(pendingList);
  const next = new Set(nextBatch);
  const expectedTarget = `nodejs${contract.expectedRuntime?.functionsNode || ''}`;
  const expectedDigest = sha256(expectedNames.join('\n'));

  if (manifest.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (manifest.projectId !== contract.projectId) errors.push(`projectId ${manifest.projectId || ''} != ${contract.projectId}`);
  if (manifest.fromRuntime !== 'nodejs20') errors.push(`fromRuntime ${manifest.fromRuntime || ''} != nodejs20`);
  if (manifest.toRuntime !== expectedTarget) errors.push(`toRuntime ${manifest.toRuntime || ''} != ${expectedTarget}`);
  if (manifest.fromRuntime === manifest.toRuntime) errors.push('fromRuntime and toRuntime must differ');
  if (Number(manifest.functionCount) !== expectedNames.length) errors.push(`functionCount ${manifest.functionCount} != ${expectedNames.length}`);
  if (manifest.functionNamesSha256 !== expectedDigest) errors.push('functionNamesSha256 does not match the authoritative Function inventory');
  if (completed.size !== completedList.length) errors.push('completedFunctions contains duplicates');
  if (pending.size !== pendingList.length) errors.push('pendingFunctions contains duplicates');
  if (next.size !== nextBatch.length) errors.push('nextBatch contains duplicates');
  if (!nextBatch.length || nextBatch.length > 10) errors.push('nextBatch must contain 1 to 10 Functions');

  const unknown = [...new Set([...completed, ...pending])].filter((name) => !expectedNameSet.has(name)).sort();
  const overlap = [...completed].filter((name) => pending.has(name)).sort();
  const missing = expectedNames.filter((name) => !completed.has(name) && !pending.has(name));
  const nextOutsidePending = [...next].filter((name) => !pending.has(name)).sort();
  if (unknown.length) errors.push(`unknown Functions=[${unknown.join(', ')}]`);
  if (overlap.length) errors.push(`completed/pending overlap=[${overlap.join(', ')}]`);
  if (missing.length) errors.push(`unclassified Functions=[${missing.join(', ')}]`);
  if (nextOutsidePending.length) errors.push(`nextBatch not pending=[${nextOutsidePending.join(', ')}]`);

  const normalizedTargets = [...deployTargets].sort();
  const normalizedNext = [...next].sort();
  if (normalizedTargets.length !== deployTargets.length) errors.push('DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS contains duplicates');
  if (normalizedTargets.join('\n') !== normalizedNext.join('\n')) errors.push('DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS must exactly match nextBatch');

  if (errors.length) {
    report.fail('Production runtime rollout manifest', errors.join('; '));
    return null;
  }
  report.pass('Production runtime rollout manifest', `${completed.size} completed; ${pending.size} pending; next batch ${nextBatch.length}`);
  return { from: manifest.fromRuntime, to: manifest.toRuntime, completed, pending, nextBatch };
}

function loadFunctionChangeManifest(contract, mode, report) {
  const manifestPath = String(process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST || '').trim();
  if (!manifestPath) return null;

  const errors = [];
  const deployTargets = String(process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (mode !== 'predeploy') errors.push('DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST is valid only in predeploy mode');
  if (String(process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST || '').trim()) errors.push('runtime and Function-change manifests cannot be combined');
  if (!path.isAbsolute(manifestPath)) errors.push('manifest path must be absolute');

  let manifest = null;
  try {
    manifest = readJson(manifestPath);
  } catch (error) {
    errors.push(`manifest could not be read: ${error.message}`);
  }
  if (!manifest) {
    report.fail('Production Function change manifest', errors.join('; '));
    return null;
  }

  const fields = ['version', 'trigger', 'location', 'memory', 'runtime'];
  const expected = new Map(contract.expectedFunctions.map((item) => [item.name, item]));
  const changes = Array.isArray(manifest.changes) ? manifest.changes : [];
  const names = changes.map((change) => String(change?.name || '').trim());
  if (manifest.schemaVersion !== 1) errors.push('schemaVersion must be 1');
  if (manifest.projectId !== contract.projectId) errors.push(`projectId ${manifest.projectId || ''} != ${contract.projectId}`);
  if (!changes.length || changes.length > 10) errors.push('changes must contain 1 to 10 Functions');
  if (new Set(names).size !== names.length) errors.push('changes contains duplicate Function names');
  if (new Set(deployTargets).size !== deployTargets.length) errors.push('DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS contains duplicates');
  if ([...names].sort().join('\n') !== [...deployTargets].sort().join('\n')) {
    errors.push('DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS must exactly match manifest changes');
  }

  const approved = new Map();
  for (const change of changes) {
    const name = String(change?.name || '').trim();
    const expectedItem = expected.get(name);
    if (!expectedItem) {
      errors.push(`unknown Function ${name || '<empty>'}`);
      continue;
    }
    const from = change?.from;
    const to = change?.to;
    if (!from || typeof from !== 'object' || !to || typeof to !== 'object') {
      errors.push(`${name} must define from and to objects`);
      continue;
    }
    const unexpectedFrom = Object.keys(from).filter((field) => !fields.includes(field));
    const unexpectedTo = Object.keys(to).filter((field) => !fields.includes(field));
    if (unexpectedFrom.length || unexpectedTo.length) errors.push(`${name} contains unsupported topology fields`);
    let differs = false;
    for (const field of fields) {
      if (from[field] == null || to[field] == null) errors.push(`${name}.${field} must be explicit in from and to`);
      if (String(to[field]) !== String(expectedItem[field])) errors.push(`${name}.${field} to-state does not match the reviewed contract`);
      if (String(from[field]) !== String(to[field])) differs = true;
    }
    if (!differs) errors.push(`${name} from-state and to-state must differ`);
    approved.set(name, { from, to });
  }

  if (errors.length) {
    report.fail('Production Function change manifest', errors.join('; '));
    return null;
  }
  report.pass('Production Function change manifest', `${approved.size} exact Function change(s); deploy targets match`);
  return approved;
}

function loadLocalIndexConfig() {
  return readJson(path.join(ROOT, 'firestore.indexes.json'));
}

function databaseCliArgs(databaseId) {
  const normalized = String(databaseId || '').trim();
  if (!normalized || normalized === '(default)') return [];
  return ['--database', normalized];
}

function fetchDeployedIndexConfig(projectId, databaseId) {
  return parseJsonFromOutput(run('firebase', [
    'firestore:indexes',
    '--project', projectId,
    ...databaseCliArgs(databaseId),
  ], { env: { DEBUG: '' } }));
}

function fetchIndexStates(contract) {
  const output = run('gcloud', [
    'firestore', 'indexes', 'composite', 'list',
    '--project', contract.projectId,
    ...databaseCliArgs(contract.databaseId),
    '--format=json',
  ]);
  const parsed = parseJsonFromOutput(output);
  return Array.isArray(parsed) ? parsed : (parsed.indexes || []);
}

function fetchTaskQueueIamPolicy(contract, requirement) {
  const output = run('gcloud', [
    'tasks', 'queues', 'get-iam-policy', requirement.queue,
    '--location', requirement.location,
    '--project', contract.projectId,
    '--format=json',
  ]);
  return parseJsonFromOutput(output);
}

function hasIamBinding(policy, requirement) {
  const bindings = Array.isArray(policy?.bindings) ? policy.bindings : [];
  return bindings.some((binding) => (
    binding?.role === requirement.role
    && Array.isArray(binding?.members)
    && binding.members.includes(requirement.member)
  ));
}

function verifyTaskQueueIamBindings(contract, mode, report) {
  const requirements = Array.isArray(contract.requiredTaskQueueIamBindings)
    ? contract.requiredTaskQueueIamBindings
    : [];
  if (!requirements.length) {
    report.fail('Cloud Tasks IAM contract', 'No required queue IAM bindings are defined.');
    return;
  }
  if (mode === 'offline') {
    report.pass('Cloud Tasks IAM contract', `${requirements.length} required binding(s) configured for live validation`);
    return;
  }
  const pendingAllowanceValues = String(process.env.DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_QUEUE_IAM || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const pendingAllowances = new Set(pendingAllowanceValues);
  const knownIds = new Set(requirements.map((item) => item.id));
  const pendingFunctionCreates = new Set(String(process.env.DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_CREATE || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean));
  if (pendingAllowanceValues.length !== pendingAllowances.size) {
    report.fail('Cloud Tasks IAM pending-create allowance', 'duplicate requirement IDs are not allowed');
  }
  const unknownAllowances = [...pendingAllowances].filter((id) => !knownIds.has(id));
  if (unknownAllowances.length) {
    report.fail('Cloud Tasks IAM pending-create allowance', `unknown requirement IDs=[${unknownAllowances.join(', ')}]`);
  }
  if (pendingAllowances.size && mode !== 'predeploy') {
    report.fail('Cloud Tasks IAM pending-create allowance', 'DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_QUEUE_IAM is valid only in predeploy mode');
  }
  for (const requirement of requirements) {
    const label = `Cloud Tasks IAM: ${requirement.id}`;
    const pendingAllowed = mode === 'predeploy'
      && pendingAllowances.has(requirement.id)
      && pendingFunctionCreates.has(requirement.queue);
    if (mode === 'predeploy' && pendingAllowances.has(requirement.id) && !pendingFunctionCreates.has(requirement.queue)) {
      report.fail(label, `pending queue IAM requires matching pending Function create allowance for ${requirement.queue}`);
      continue;
    }
    try {
      const policy = fetchTaskQueueIamPolicy(contract, requirement);
      if (pendingAllowances.has(requirement.id)) {
        report.fail(label, 'pending-create allowance is stale because the queue already exists');
        continue;
      }
      if (!hasIamBinding(policy, requirement)) {
        report.fail(label, `${requirement.member} is missing ${requirement.role} on ${requirement.queue}`);
      } else {
        report.pass(label, `${requirement.member} has ${requirement.role} on ${requirement.queue}`);
      }
    } catch (error) {
      if (pendingAllowed && /NOT_FOUND: Queue does not exist/i.test(String(error.message || ''))) {
        report.pass(label, `${requirement.queue} is an exact reviewed pending create; IAM must be verified immediately after creation`);
      } else {
        report.fail(label, error.message);
      }
    }
  }
}

function compareIndexes(contract, localConfig, deployedConfig, states, mode, report, discovery = {}) {
  const localIndexes = localConfig.indexes || [];
  const deployedIndexes = deployedConfig.indexes || [];
  const localKeys = localIndexes.map(indexKey);
  const deployedKeys = deployedIndexes.map(indexKey);
  const localSet = new Set(localKeys);
  const deployedSet = new Set(deployedKeys);

  const duplicates = localKeys.filter((key, index) => localKeys.indexOf(key) !== index);
  if (duplicates.length) report.fail('Local Firestore index uniqueness', `${new Set(duplicates).size} duplicate definitions`);
  else report.pass('Local Firestore index uniqueness', `${localSet.size} unique composite indexes`);

  for (const critical of contract.criticalQueryIndexes || []) {
    const requiredKey = indexKey(critical.requiredIndex);
    if (!localSet.has(requiredKey)) report.fail(`Critical index: ${critical.id}`, 'missing from firestore.indexes.json');
    else report.pass(`Critical index: ${critical.id}`, `${critical.collectionGroup} index present locally`);
  }

  if (mode !== 'offline' && discovery.deployedIndexesAvailable !== false) {
    const missing = [...localSet].filter((key) => !deployedSet.has(key));
    const extra = [...deployedSet].filter((key) => !localSet.has(key));
    if (missing.length || extra.length) report.fail('Local/deployed Firestore index parity', `missing deployed=${missing.length}, extra deployed=${extra.length}`);
    else report.pass('Local/deployed Firestore index parity', `${localSet.size}/${deployedSet.size} definitions match`);

  }

  if (mode !== 'offline' && discovery.indexStatesAvailable !== false) {
    const stateByKey = new Map();
    for (const item of states || []) stateByKey.set(indexKey(item), String(item.state || '').toUpperCase());
    const notReady = [];
    for (const key of localSet) {
      const state = stateByKey.get(key);
      if (state !== 'READY') notReady.push(`${key} [${state || 'NOT_FOUND'}]`);
    }
    if (notReady.length) report.fail('Firestore index readiness', notReady.slice(0, 12).join('; '));
    else report.pass('Firestore index readiness', `${localSet.size} composite indexes are READY`);
  }

  const localOverrides = canonicalFieldOverrides(localConfig.fieldOverrides);
  const deployedOverrides = canonicalFieldOverrides(deployedConfig.fieldOverrides);
  if (mode !== 'offline' && discovery.deployedIndexesAvailable !== false) {
    if (JSON.stringify(localOverrides) !== JSON.stringify(deployedOverrides)) report.fail('Firestore fieldOverride parity', 'local and deployed field overrides differ');
    else report.pass('Firestore fieldOverride contract', `${localOverrides.length} field overrides`);
  } else {
    report.pass('Firestore fieldOverride contract', `${localOverrides.length} field overrides`);
  }
}

function verifyQuerySurface(contract, report) {
  const current = computeQuerySurface();
  const expected = contract.querySurface || {};
  if (current.overallSha256 === expected.overallSha256 && current.fileCount === expected.fileCount) {
    report.pass('Firestore query surface', `${current.fileCount} query-bearing files match reviewed fingerprint`);
    return current;
  }
  const expectedFiles = expected.files || {};
  const changed = new Set();
  for (const name of new Set([...Object.keys(current.files), ...Object.keys(expectedFiles)])) {
    if (current.files[name] !== expectedFiles[name]) changed.add(name);
  }
  report.fail('Firestore query surface', `review required; changed files: ${[...changed].sort().slice(0, 20).join(', ')}`);
  return current;
}

function verifyMultiRangeContracts(contract, localIndexes, report) {
  const sites = scanMultiRangeQueries();
  const expectedKeys = new Map((contract.criticalQueryIndexes || []).map((item) => [querySiteKey(item), item]));
  const actualKeys = new Map(sites.map((item) => [querySiteKey(item), item]));
  const unknown = [...actualKeys.keys()].filter((key) => !expectedKeys.has(key));
  const missing = [...expectedKeys.keys()].filter((key) => !actualKeys.has(key));
  if (unknown.length || missing.length) {
    report.fail('Multi-range query contracts', `unknown=[${unknown.join('; ')}] missing=[${missing.join('; ')}]`);
    return;
  }
  const localSet = new Set((localIndexes.indexes || []).map(indexKey));
  const badIndex = [];
  for (const item of contract.criticalQueryIndexes || []) {
    if (!localSet.has(indexKey(item.requiredIndex))) badIndex.push(item.id);
  }
  if (badIndex.length) report.fail('Multi-range query index mapping', `missing indexes for ${badIndex.join(', ')}`);
  else report.pass('Multi-range query contracts', `${actualKeys.size} multi-field inequality queries explicitly mapped to indexes`);
}

function verifyRuntimeContract(contract, report) {
  const functionsPackage = readJson(path.join(ROOT, 'functions', 'package.json'));
  const functionsLock = readJson(path.join(ROOT, 'functions', 'package-lock.json'));
  const nodeEngine = String(functionsPackage.engines?.node || '');
  const functionsVersion = functionsLock.packages?.['node_modules/firebase-functions']?.version || '';
  if (nodeEngine === String(contract.expectedRuntime.functionsNode)) report.pass('Functions Node runtime source contract', `node ${nodeEngine}`);
  else report.fail('Functions Node runtime source contract', `${nodeEngine} != ${contract.expectedRuntime.functionsNode}`);
  if (functionsVersion === contract.expectedRuntime.firebaseFunctions) report.pass('firebase-functions dependency contract', functionsVersion);
  else report.fail('firebase-functions dependency contract', `${functionsVersion} != ${contract.expectedRuntime.firebaseFunctions}`);
}

function verifyProtectedFiles(contract, report) {
  for (const [name, expectedHash] of Object.entries(contract.protectedFiles || {})) {
    const absolute = path.join(ROOT, name);
    if (!fs.existsSync(absolute)) {
      report.fail(`Protected file: ${name}`, 'missing');
      continue;
    }
    const actual = sha256(fs.readFileSync(absolute));
    if (actual === expectedHash) report.pass(`Protected file: ${name}`, 'byte-for-byte unchanged');
    else report.fail(`Protected file: ${name}`, `SHA256 changed: ${actual}`);
  }
}

function runSmokeChecks(contract, report) {
  for (const check of contract.requiredSmokeChecks || []) {
    process.stdout.write(`-> ${check.label}\n`);
    try {
      run(check.command, check.args, { inherit: true, maxBuffer: 64 * 1024 * 1024 });
      report.pass(`Regression: ${check.label}`, 'PASS');
    } catch (error) {
      report.fail(`Regression: ${check.label}`, error.message);
      break;
    }
  }
}

function createReport() {
  const rows = [];
  return {
    rows,
    pass(label, detail = '') { rows.push({ status: 'PASS', label, detail }); console.log(`PASS ${label}${detail ? ` - ${detail}` : ''}`); },
    warn(label, detail = '') { rows.push({ status: 'WARN', label, detail }); console.log(`WARN ${label}${detail ? ` - ${detail}` : ''}`); },
    fail(label, detail = '') { rows.push({ status: 'FAIL', label, detail }); console.error(`FAIL ${label}${detail ? ` - ${detail}` : ''}`); },
    failures() { return rows.filter((row) => row.status === 'FAIL'); },
  };
}

function parseMode() {
  const index = process.argv.indexOf('--mode');
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return 'strict';
}

function refreshQuerySurface(contract) {
  if (process.env.DUTYSYNC_QUERY_REVIEW_ACK !== 'I_REVIEWED_FIRESTORE_INDEX_IMPACT') {
    throw new Error('Refusing to refresh query surface. Set DUTYSYNC_QUERY_REVIEW_ACK=I_REVIEWED_FIRESTORE_INDEX_IMPACT after reviewing Firestore index impact.');
  }
  const localIndexes = loadLocalIndexConfig();
  const report = createReport();
  verifyMultiRangeContracts(contract, localIndexes, report);
  if (report.failures().length) throw new Error('Multi-range query contracts must be updated before refreshing query surface.');
  contract.querySurface = computeQuerySurface();
  writeJson(CONTRACT_PATH, contract);
  console.log(`Updated query surface contract: ${contract.querySurface.fileCount} files, ${contract.querySurface.overallSha256}`);
}

function main() {
  const contract = readJson(CONTRACT_PATH);
  if (process.argv.includes('--refresh-query-surface')) {
    refreshQuerySurface(contract);
    return;
  }

  const mode = parseMode();
  if (!['strict', 'predeploy', 'offline'].includes(mode)) throw new Error(`Unsupported mode: ${mode}`);
  const report = createReport();

  console.log('');
  console.log('============================================================');
  console.log(` DUTYSYNC FIREBASE PRODUCTION RELEASE GATE - ${mode.toUpperCase()}`);
  console.log('============================================================');
  console.log(`Project: ${contract.projectId}`);
  console.log('');

  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== contract.projectId) {
    report.fail('Firebase target project', `${process.env.GCLOUD_PROJECT} != ${contract.projectId}`);
  } else {
    report.pass('Firebase target project', contract.projectId);
  }

  verifyRuntimeContract(contract, report);
  verifyProtectedFiles(contract, report);
  const reviewedProductionRows = loadReviewedProductionBaseline(contract, mode, report);

  const localIndexes = loadLocalIndexConfig();
  verifyQuerySurface(contract, report);
  verifyMultiRangeContracts(contract, localIndexes, report);

  let localFunctions = [];
  try {
    localFunctions = loadLocalFunctions(contract.projectId);
    report.pass('Local Function discovery', `${localFunctions.length} exports discovered from functions/index.js`);
  } catch (error) {
    report.fail('Local Function discovery', error.message);
  }

  let deployedFunctions = [];
  let deployedIndexes = { indexes: [], fieldOverrides: [] };
  let indexStates = [];
  let deployedFunctionsAvailable = mode === 'offline';
  let deployedIndexesAvailable = mode === 'offline';
  let indexStatesAvailable = mode === 'offline';
  if (mode !== 'offline') {
    try {
      deployedFunctions = parseFunctionsList(run('firebase', ['functions:list', '--project', contract.projectId], { maxBuffer: 32 * 1024 * 1024 }));
      if (!deployedFunctions.length) throw new Error('No deployed functions could be parsed.');
      deployedFunctionsAvailable = true;
      report.pass('Production Function discovery', `${deployedFunctions.length} deployed functions`);
    } catch (error) {
      report.fail('Production Function discovery', error.message);
    }
    try {
      deployedIndexes = fetchDeployedIndexConfig(contract.projectId, contract.databaseId);
      deployedIndexesAvailable = true;
      report.pass('Production Firestore index discovery', `${(deployedIndexes.indexes || []).length} deployed index definitions`);
    } catch (error) {
      report.fail('Production Firestore index discovery', error.message);
    }
    try {
      indexStates = fetchIndexStates(contract);
      indexStatesAvailable = true;
      report.pass('Firestore index state discovery', `${indexStates.length} composite index states`);
    } catch (error) {
      report.fail('Firestore index state discovery', `${error.message}. gcloud is required for READY-state enforcement.`);
    }
  }

  if (localFunctions.length) compareFunctionContract(contract, localFunctions, deployedFunctions, mode, report, deployedFunctionsAvailable, reviewedProductionRows);
  compareIndexes(contract, localIndexes, deployedIndexes, indexStates, mode, report, {
    deployedIndexesAvailable,
    indexStatesAvailable,
  });
  verifyTaskQueueIamBindings(contract, mode, report);

  if (!report.failures().length) runSmokeChecks(contract, report);

  const failures = report.failures();
  console.log('');
  console.log('============================================================');
  if (failures.length) {
    console.error('DUTYSYNC FIREBASE PRODUCTION RELEASE GATE: BLOCKED');
    console.error(`Production blockers: ${failures.length}`);
    for (const failure of failures) console.error(`- ${failure.label}: ${failure.detail}`);
    console.log('============================================================');
    process.exitCode = 1;
    return;
  }
  console.log('DUTYSYNC FIREBASE PRODUCTION RELEASE GATE: PASS');
  console.log(`Functions contract: ${contract.expectedFunctions.length}`);
  console.log(`Firestore composite indexes: ${(localIndexes.indexes || []).length}`);
  console.log(`Reviewed query-bearing files: ${contract.querySurface.fileCount}`);
  console.log('Production blockers: 0');
  console.log('============================================================');
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error('');
    console.error('DUTYSYNC FIREBASE PRODUCTION RELEASE GATE: FATAL');
    console.error(error && error.stack ? error.stack : error);
    process.exit(1);
  }
}

module.exports = {
  canonicalIndex,
  compareFunctionContract,
  computeQuerySurface,
  deployedTriggerClass,
  indexKey,
  hasIamBinding,
  loadFunctionChangeManifest,
  loadRuntimeRolloutManifest,
  localTriggerClass,
  parseFunctionsList,
  querySiteKey,
  scanMultiRangeQueries,
  sha256,
  prepareSpawn,
  quoteWindowsShellArg,
  databaseCliArgs,
  verifyProtectedFiles,
};
