'use strict';

const { createCutoverEntrypointBridge } = require('./cutoverEntrypointBridge.cjs');

function bindVersionedGoogleRoute({ db, legacy, loadRuntime, httpsError }) {
  const bridge = createCutoverEntrypointBridge({ db, loadRuntime, httpsError });
  async function route(callVersioned, callLegacy) {
    const result = await callVersioned();
    return result === null ? callLegacy() : result;
  }
  return {
    ...legacy,
    status: () => route(() => bridge.googleCallable({ action: 'status' }), () => legacy.status()),
    sync: (input) => route(() => bridge.googleCallable({
      action: 'sync', type: input?.type, force: input?.force,
    }), () => legacy.sync(input)),
    scheduled: () => route(() => bridge.googleScheduled(), () => legacy.scheduled()),
  };
}

module.exports = { bindVersionedGoogleRoute };
