"use strict";

const { reconcileRecipients } = require("./manpowerRecipientHandoff");

function managed(snapshot) {
  return snapshot?.exists === true && snapshot.data()?.manpowerBookingManaged === true;
}

function createBookingHandoffTrigger({ db, admin, enabled, now = () => new Date(), reconcile = reconcileRecipients }) {
  return async function onBookingWrite(change) {
    // Delivery comes from the durable Firestore event, independently of the
    // callable's post-commit callback. Event payloads never confer authority.
    if (!enabled() || (!managed(change.before) && !managed(change.after))) return null;
    // Do not catch: the platform retries a failed delivery. Reconciliation
    // reads current authority, so duplicate/out-of-order events are safe.
    return reconcile({ db, admin, now: now(), enabled: true });
  };
}

module.exports = { createBookingHandoffTrigger };
