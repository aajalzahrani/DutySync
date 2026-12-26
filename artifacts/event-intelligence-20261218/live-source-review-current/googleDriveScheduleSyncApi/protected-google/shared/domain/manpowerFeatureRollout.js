"use strict";
/** Two independent server-side guards: no implicit go-live from a code deploy. */
const {approvedCalendar} = require('./manpowerOperationalCycle');
const importedWorkweek = require('./manpowerImportedWorkweek');
const RELEASE_ENV = 'DUTYSYNC_MANPOWER_RELEASE';
function isReleaseEnvironmentEnabled(env = process.env) {
  return env && env[RELEASE_ENV] === 'enabled';
}
function isCertifiedManpowerRelease(calendar, env = process.env) {
  return isReleaseEnvironmentEnabled(env) && (
    importedWorkweek.isTrustedWorkweek(calendar)
    || (!!approvedCalendar(calendar) && calendar.manpowerDeliveryEnabled === true));
}
function canDeliverInCurrentCalendar(calendar) {
  return !!approvedCalendar(calendar) && calendar.manpowerDeliveryEnabled === true;
}
module.exports = {RELEASE_ENV,isReleaseEnvironmentEnabled,isCertifiedManpowerRelease,canDeliverInCurrentCalendar};
