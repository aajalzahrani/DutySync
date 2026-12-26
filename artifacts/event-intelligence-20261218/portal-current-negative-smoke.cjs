#!/usr/bin/env node
/**
 * portal-handler-negative-auth-isolated-smoke.cjs
 *
 * Isolated negative-auth smoke for the deployed dutysyncWorkbookPortalB138
 * HTTP handler. The handler source is the recovered `after-v4` archive from
 * the PortalReceipt rebase bundle:
 *
 *   C:/Users/abdul/Downloads/DutySync-B138-PortalReceipt-04f51eae9d30/
 *     dutysyncWorkbookPortalB138-after-v4.zip
 *     -> extracted to the session scratchpad as portal-after/
 *
 * The test loads `portal-handler.cjs` in isolation with a minimal mock
 * for the single Firebase coupling (`readQualifiedRelease` state check)
 * and drives the handler with crafted req/res pairs that MUST be rejected
 * at the transport layer before any business function is called.
 *
 * It does not call Firebase, does not read Firestore, and does not touch
 * the user's live services.
 */
'use strict';

const path = require('path');
const fs = require('fs');

const SCRATCH = 'C:/projects/DutySync/artifacts/event-intelligence-20261218/live-source-review-current/dutysyncWorkbookPortalB138';
const HANDLER_SOURCE = path.join(SCRATCH, 'portal-handler.cjs');

if (!fs.existsSync(HANDLER_SOURCE)) {
  console.error('FAIL: portal-handler.cjs not found at ' + HANDLER_SOURCE);
  console.error('Expected the DutySync-B138-PortalReceipt archive to be extracted first.');
  process.exit(1);
}

// Stub the two sibling modules portal-handler requires at parse time.
const Module = require('module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (parent && parent.filename === HANDLER_SOURCE) {
    if (request === './googleOnlyPortalChannel.cjs') return path.join(__dirname, '__portal-negative-stub-channel.js');
    if (request === './portalSlotValidation.cjs') return path.join(__dirname, '__portal-negative-stub-slot.js');
    if (request === './portal-classifier.cjs') return path.join(__dirname, '__portal-negative-stub-classifier.js');
  }
  return origResolve.call(this, request, parent, ...rest);
};

function virtual(moduleId, source) {
  const m = new Module(moduleId);
  m.filename = moduleId;
  m.paths = Module._nodeModulePaths(path.dirname(moduleId));
  m._compile(source, moduleId);
  require.cache[moduleId] = m;
}

virtual(path.join(__dirname, '__portal-negative-stub-channel.js'),
  "module.exports={readQualifiedRelease:()=>({limit:16*1024*1024})};");
virtual(path.join(__dirname, '__portal-negative-stub-slot.js'),
  "module.exports={checkSlotName:()=>({status:'WORKBOOK_NAME_VERIFIED'})};");
virtual(path.join(__dirname, '__portal-negative-stub-classifier.js'),
  "module.exports={classifyOneDriveFile:()=>({rosterType:'cc'})};");

const handlerModule = require(HANDLER_SOURCE);
const { createHandler, ORIGIN } = handlerModule;

function makeReq({method = 'POST', path = '/workbook-channel-intake', headers = {}, body = ''} = {}) {
  const rawBody = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  return {
    method, path,
    get(name) { return headers[name] || headers[name.toLowerCase()]; },
    rawBody,
  };
}

function makeRes() {
  const state = { code: 0, headers: {}, body: null };
  const chain = {
    status(code) { state.code = code; return chain; },
    set(name, value) { state.headers[name] = value; return chain; },
    type(t) { state.headers['Content-Type'] = t; return chain; },
    json(data) { state.body = data; return chain; },
    send(data) { state.body = data; return chain; },
  };
  chain.__state = state;
  return chain;
}

// Sentinel principals and runtime. A positive test would supply a working
// principal. These stand by so the handler can be constructed but should
// NEVER be called in a negative-auth test — if they are, that's a bug.
const principalCalls = [];
const runtimeCalls = [];
const controlCalls = [];

const principal = async (token) => {
  principalCalls.push(token);
  // Mirror the real principal's AUTH_REQUIRED rejection shape.
  const error = new Error('AUTH_REQUIRED'); throw error;
};
const readControl = async () => {
  controlCalls.push(1);
  return {};
};
const runtimeFor = async () => {
  runtimeCalls.push(1);
  return { async web() { throw new Error('should-not-reach-runtime'); } };
};

const handler = createHandler({
  principal, readControl, runtimeFor,
  files: { '/': { body: Buffer.from('<html></html>'), type: 'html' } },
  liveEnabled: true,
  maxTransportBytes: 1024 * 1024,
});

const assertions = [];
const assert = (name, cond, detail) => {
  assertions.push({ name, ok: !!cond, detail });
  console.log((cond ? 'PASS: ' : 'FAIL: ') + name + (cond ? '' : ' -- ' + (detail || '')));
};

async function run() {
  // 1. Missing Origin header: must return 403 UPLOADER_NOT_AUTHORIZED.
  {
    const req = makeReq({ headers: { 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
    const res = makeRes();
    await handler(req, res);
    assert('Missing Origin header is rejected at 403', res.__state.code === 403 && res.__state.body && res.__state.body.status === 'UPLOADER_NOT_AUTHORIZED', JSON.stringify(res.__state));
    assert('principal never called on missing origin', principalCalls.length === 0);
  }

  // 2. Wrong Origin header: must return 403 UPLOADER_NOT_AUTHORIZED.
  {
    const req = makeReq({ headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
    const res = makeRes();
    await handler(req, res);
    assert('Attacker Origin rejected at 403', res.__state.code === 403 && res.__state.body.status === 'UPLOADER_NOT_AUTHORIZED');
    assert('principal never called on wrong origin', principalCalls.length === 0);
  }

  // 3. Wrong Sec-Fetch-Site: must return 403 even with correct Origin.
  {
    const req = makeReq({
      headers: { Origin: ORIGIN, 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('cross-site Sec-Fetch-Site rejected at 403', res.__state.code === 403 && res.__state.body.status === 'UPLOADER_NOT_AUTHORIZED');
  }

  // 4. Correct origin but missing Authorization header: must return 401 AUTH_REQUIRED.
  {
    const req = makeReq({
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('Missing Authorization rejected at 401', res.__state.code === 401 && res.__state.body.status === 'AUTH_REQUIRED');
    assert('principal never called without bearer', principalCalls.length === 0);
  }

  // 5. Correct origin but malformed Authorization (no Bearer prefix): must return 401.
  {
    const req = makeReq({
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Authorization: 'Basic abc123' },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('Non-Bearer Authorization rejected at 401', res.__state.code === 401 && res.__state.body.status === 'AUTH_REQUIRED');
    assert('principal never called with non-Bearer', principalCalls.length === 0);
  }

  // 6. Correct origin, Bearer token that exceeds the 8192 cap: rejected at 401.
  {
    const bigToken = 'x'.repeat(10000);
    const req = makeReq({
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Authorization: 'Bearer ' + bigToken },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('Oversized bearer token rejected at 401', res.__state.code === 401 && res.__state.body.status === 'AUTH_REQUIRED');
    assert('principal never called with oversized token', principalCalls.length === 0);
  }

  // 7. Correct origin, valid-looking bearer, but principal() throws AUTH_REQUIRED:
  //    must propagate as 401 AUTH_REQUIRED, not 503 and not 500 raw error.
  {
    const req = makeReq({
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9' },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('principal() AUTH_REQUIRED -> 401', res.__state.code === 401 && res.__state.body.status === 'AUTH_REQUIRED');
    assert('runtimeFor never reached after auth failure', runtimeCalls.length === 0);
  }

  // 8. Wrong HTTP method (PUT) on the intake route: 405 regardless of auth.
  {
    const req = makeReq({
      method: 'PUT',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9' },
      body: '{"action":"status"}',
    });
    const res = makeRes();
    await handler(req, res);
    assert('PUT method rejected at 405', res.__state.code === 405 && res.__state.body.status === 'METHOD_NOT_ALLOWED');
  }

  // 9. Unknown route: 404 regardless of auth.
  {
    const req = makeReq({
      method: 'GET',
      path: '/admin',
      headers: { Origin: ORIGIN },
    });
    const res = makeRes();
    await handler(req, res);
    assert('Unknown GET route returns 404', res.__state.code === 404 && res.__state.body.status === 'NOT_FOUND');
  }

  // 10. /healthz is the only pre-auth public response — confirm it does not expose secrets.
  {
    const req = makeReq({ method: 'GET', path: '/healthz', headers: {} });
    const res = makeRes();
    await handler(req, res);
    assert('/healthz returns 200 service identity', res.__state.code === 200 && res.__state.body && res.__state.body.service === 'DutySync Workbook Portal');
    const body = JSON.stringify(res.__state.body);
    assert('/healthz body does not leak auth-related keys', !/bearer|token|credential|secret|password/i.test(body));
  }

  // 11. Oversized body on binary route: 413 WORKBOOK_SIZE_INVALID.
  {
    const bigBody = Buffer.alloc(2 * 1024 * 1024);
    const req = makeReq({
      headers: { Origin: ORIGIN, Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9', 'Content-Type': 'application/octet-stream' },
      body: bigBody,
    });
    const res = makeRes();
    await handler(req, res);
    assert('Oversized body rejected at 413', res.__state.code === 413 && res.__state.body.status === 'WORKBOOK_SIZE_INVALID');
  }

  // 12. Wrong Content-Type on POST with auth: 415 WORKBOOK_INPUT_INVALID.
  //     principal is called before Content-Type check; keep tolerant.
  {
    principalCalls.length = 0;
    const principal2 = async () => {};
    const handler2 = createHandler({
      principal: principal2, readControl: async () => ({}),
      runtimeFor: async () => ({ async web() { throw new Error('should-not-reach-runtime'); } }),
      files: {},
      liveEnabled: true,
      maxTransportBytes: 1024 * 1024,
    });
    const req = makeReq({
      headers: { Origin: ORIGIN, Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9', 'Content-Type': 'text/plain' },
      body: 'raw',
    });
    const res = makeRes();
    await handler2(req, res);
    assert('Wrong Content-Type rejected at 415', res.__state.code === 415 && res.__state.body.status === 'WORKBOOK_INPUT_INVALID');
  }

  const failed = assertions.filter(a => !a.ok).length;
  if (failed) {
    console.error('PORTAL_HANDLER_NEGATIVE_AUTH_ISOLATED_SMOKE=FAIL ' + failed + ' assertion(s)');
    process.exit(1);
  }
  console.log('PORTAL_HANDLER_NEGATIVE_AUTH_ISOLATED_SMOKE=PASS ' + assertions.length + ' assertions');
}

run().catch(e => { console.error('SMOKE_CRASH', e); process.exit(2); });
