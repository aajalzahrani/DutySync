'use strict';
/** Pure boundary validator. A lock screen never conveys authenticated authority. */
const NUMERIC_CATEGORY = 'dutysync_manpower_numeric';
const CLINICS_CATEGORY = 'dutysync_manpower_clinics';
const NUMERIC_ACTION = 'dutysync_manpower_submit';
const OPEN_ACTION = 'dutysync_manpower_open';
const REQUEST_RE = /^\d{4}-\d{2}-\d{2}_(NIGHT|CLINIC)_(critical_care|general_care|ambulatory_er|ambulatory_clinics)$/;
function strictNumber(text) {
  if (typeof text !== 'string' || !/^\d{1,9}$/.test(text.trim())) return null;
  const number = Number(text.trim());
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}
function parseNativeReply({actionIdentifier, userText, requestId, manpowerService, notificationId}, now = Date.now()) {
  if (actionIdentifier !== NUMERIC_ACTION || typeof requestId !== 'string'
    || !REQUEST_RE.test(requestId) || requestId.endsWith('_ambulatory_clinics')
    || !['critical_care','general_care','ambulatory_er'].includes(manpowerService)
    || !requestId.endsWith('_'+manpowerService)
    || typeof notificationId !== 'string' || !/^[a-zA-Z0-9_-]{1,180}$/.test(notificationId)) return null;
  const number = strictNumber(userText);
  if (number === null || (manpowerService === 'general_care' && number < 2)) return null;
  const date = requestId.slice(0,10);
  const dayStamp = new Date(date+'T13:00:00+03:00').getTime();
  const parsedDate = new Date(date+'T00:00:00Z');
  const matchDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(parsedDate.getTime())
    && parsedDate.toISOString().slice(0,10) === date;
  if (!matchDate || !Number.isFinite(dayStamp)
    || now < dayStamp || now >= dayStamp + 3*3600*1000) return null;
  return Object.freeze({requestId,notificationId,value:number,createdAt:now});
}
module.exports = {NUMERIC_CATEGORY,CLINICS_CATEGORY,NUMERIC_ACTION,OPEN_ACTION,parseNativeReply,strictNumber};
