'use strict';

const { OAuth2Client } = require('google-auth-library');
const { createDueReceiptDispatch } = require('./asyncDueReceiptDispatch.cjs');
const PATH = '/internal/workbook-recovery';
const BASE = 'https://us-central1-staff-request-app.cloudfunctions.net/dutysyncWorkbookPortalB138';
const AUDIENCE = BASE;
const SCHEDULER_IDENTITY = 'dutysync-drive-b138-runtime@staff-request-app.iam.gserviceaccount.com';

function createRecoveryEndpoint({ db, readControl, qualified,
  audience = AUDIENCE, schedulerIdentity = SCHEDULER_IDENTITY,
  verify = async token => (await new OAuth2Client().verifyIdToken({ idToken: token, audience })).getPayload(),
}) {
  return async function recover(req, res) {
    res.set('Cache-Control', 'no-store');
    const send = (code, value) => res.status(code).json(value);
    if (req.method !== 'POST') return send(405, { status: 'METHOD_NOT_ALLOWED' });
    const token = /^Bearer ([A-Za-z0-9_.-]{30,8192})$/.exec(req.get('Authorization') || '')?.[1];
    if (!token) return send(401, { status: 'AUTH_REQUIRED' });
    let identity;
    try {
      identity = await verify(token);
    } catch {
      return send(401, { status: 'AUTH_REQUIRED' });
    }
    if (!/^\d{12,30}$/.test(identity?.sub || '') || identity?.email !== schedulerIdentity ||
        identity?.email_verified !== true || identity?.aud !== audience ||
        !['https://accounts.google.com', 'accounts.google.com'].includes(identity?.iss)) {
      return send(403, { status: 'RECOVERY_FORBIDDEN' });
    }
    try {
      const state = await readControl();
      const scheduler = state.channels?.asyncReceiptRecovery;
      if (!qualified(state) || scheduler?.enabled !== true || !/^\d{12,30}$/.test(scheduler.subject || '')) {
        return send(503, { status: 'RECOVERY_UNAVAILABLE' });
      }
      if (identity.sub !== scheduler.subject) return send(403, { status: 'RECOVERY_FORBIDDEN' });
      const result = await createDueReceiptDispatch({db})();
      return send(result.errors ? 503 : 200, { status: result.errors ? 'RECOVERY_RETRY' : 'RECOVERY_DISPATCHED', ...result });
    } catch {
      return send(503, { status: 'RECOVERY_UNAVAILABLE' });
    }
  };
}

module.exports = { createRecoveryEndpoint, PATH, AUDIENCE, SCHEDULER_IDENTITY };

