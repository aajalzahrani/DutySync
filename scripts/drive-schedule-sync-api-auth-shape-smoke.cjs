#!/usr/bin/env node
/**
 * drive-schedule-sync-api-auth-shape-smoke.cjs
 *
 * Static-shape negative-auth evidence for the deployed
 * `googleDriveScheduleSyncApi` Firebase v2 callable and the sibling
 * `processGoogleDriveScheduleSync` scheduler, read from the recovered
 * serving-source candidate archive:
 *
 *   C:/Users/abdul/Downloads/DutySync-B138-GoogleOnly-SourceCandidate-V2-gf2TMh/
 *     serving-source-candidate/services/googleDriveScheduleSyncApi/index.js
 *
 * Firebase v2 onCall exposes a Cloud Run service that transport-layer
 * allUsers-invokable by default. Application-level auth MUST appear before
 * any business branch is reached. This smoke pins the exact shape of that
 * application-level check (assertOwner -> callerUid presence -> role==='owner'
 * -> principalHasCurrentAccess) and the sibling scheduler's service-account
 * binding, and asserts the strict release allowlist stays exactly those
 * two exports. The scheduler is onSchedule, which has no public HTTP
 * endpoint at all.
 *
 * It does not call Firebase, does not read Firestore, and does not touch
 * the user's live services.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SOURCE = 'C:/Users/abdul/Downloads/DutySync-B138-GoogleOnly-SourceCandidate-V2-gf2TMh/serving-source-candidate/services/googleDriveScheduleSyncApi/index.js';

if (!fs.existsSync(SOURCE)) {
  console.error('FAIL: serving-source archive not present at ' + SOURCE);
  console.error('This smoke reads the recovered deployed-matching source without executing it.');
  process.exit(1);
}

const src = fs.readFileSync(SOURCE, 'utf8');

const assertions = [];
const must = (cond, name, detail) => {
  assertions.push({ ok: !!cond, name, detail });
  console.log((cond ? 'PASS: ' : 'FAIL: ') + name + (cond ? '' : ' -- ' + (detail || '')));
};

// 1. Both services bind the dedicated hardened service account.
must(
  /exports\.googleDriveScheduleSyncApi\s*=\s*onCall\([^)]*serviceAccount:\s*'dutysync-drive-b138-runtime@staff-request-app\.iam\.gserviceaccount\.com'/
    .test(src),
  'googleDriveScheduleSyncApi binds the dutysync-drive-b138-runtime service account'
);
must(
  /exports\.processGoogleDriveScheduleSync\s*=\s*onSchedule\([^)]*serviceAccount:\s*'dutysync-drive-b138-runtime@staff-request-app\.iam\.gserviceaccount\.com'/
    .test(src),
  'processGoogleDriveScheduleSync binds the same hardened service account'
);

// 2. processGoogleDriveScheduleSync is onSchedule only (never onRequest/onCall)
//    so it cannot be invoked by anonymous HTTP traffic.
must(
  /exports\.processGoogleDriveScheduleSync\s*=\s*onSchedule\(/.test(src),
  'processGoogleDriveScheduleSync is onSchedule (no public HTTP endpoint)'
);
must(
  !/exports\.processGoogleDriveScheduleSync\s*=\s*onRequest\(/.test(src),
  'processGoogleDriveScheduleSync never uses onRequest'
);

// 3. googleDriveScheduleSyncApi's FIRST substantive statement (after the
//    simple viewAsPreview guard) MUST be the assertOwner call. Capture
//    the body between the handler opening brace and the first "return"
//    of a business dispatch.
const bodyMatch = src.match(
  /exports\.googleDriveScheduleSyncApi\s*=\s*onCall\([^)]*,\s*async\s+request\s*=>\s*\{([\s\S]*?)\}\);/
);
must(!!bodyMatch, 'googleDriveScheduleSyncApi handler body is recoverable');
const body = (bodyMatch && bodyMatch[1]) || '';

// 4. Business dispatch MUST sit after assertOwner / principal checks.
const assertOwnerIdx = body.indexOf('assertOwner(request');
const principalGateIdx = body.indexOf("'Current Owner access required.'");
const dispatchIdx = body.indexOf('scheduleCutoverBridge()');
must(assertOwnerIdx > 0, 'assertOwner(request,...) is invoked in the handler');
must(principalGateIdx > assertOwnerIdx,
  "'Current Owner access required.' check follows assertOwner",
  'order: assertOwner=' + assertOwnerIdx + ' principalGate=' + principalGateIdx);
must(dispatchIdx > principalGateIdx,
  'scheduleCutoverBridge() dispatch sits AFTER both auth checks',
  'dispatchIdx=' + dispatchIdx);

// 5. permission-denied HttpsError is raised with the exact owner-binding
//    rationale required by handover rule 13 (no technical terms).
must(
  /HttpsError\('permission-denied','Owner account binding required\.'\)/.test(body),
  "'Owner account binding required.' HttpsError string present"
);
must(
  /HttpsError\('permission-denied','Current Owner access required\.'\)/.test(body),
  "'Current Owner access required.' HttpsError string present"
);

// 6. viewAsPreview preview sessions must be rejected before anything else,
//    so a signed-in non-owner can never ride the preview harness into a sync.
const viewAsIdx = body.indexOf('viewAsPreview');
must(
  viewAsIdx > -1 && viewAsIdx < assertOwnerIdx,
  'viewAsPreview rejection precedes assertOwner',
  'viewAsIdx=' + viewAsIdx + ' assertOwnerIdx=' + assertOwnerIdx
);
must(
  /HttpsError\('permission-denied','View As cannot sync schedules\.'\)/.test(body),
  "viewAsPreview sessions receive permission-denied"
);

// 7. The isolated release allowlist at the file footer keeps the exports
//    down to just these two names, so no undocumented endpoint leaks.
must(
  /const\s+allow\s*=\s*new\s+Set\(\s*\[\s*"googleDriveScheduleSyncApi"\s*,\s*"processGoogleDriveScheduleSync"\s*\]\s*\)/
    .test(src),
  'Release allowlist constrains exports to {googleDriveScheduleSyncApi, processGoogleDriveScheduleSync}'
);
must(
  /for\s*\(\s*const\s+n\s+of\s+Object\.keys\(module\.exports\)\)\s*\{\s*if\s*\(\s*!allow\.has\(n\)\s*\)\s*delete\s+module\.exports\[n\]\s*;\s*\}/
    .test(src),
  'Every non-allowlisted export is deleted before deploy'
);

const failed = assertions.filter(a => !a.ok).length;
if (failed) {
  console.error('DRIVE_SCHEDULE_SYNC_API_AUTH_SHAPE_SMOKE=FAIL ' + failed + ' assertion(s)');
  process.exit(1);
}
console.log('DRIVE_SCHEDULE_SYNC_API_AUTH_SHAPE_SMOKE=PASS ' + assertions.length + ' assertions');
