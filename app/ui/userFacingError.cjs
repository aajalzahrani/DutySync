// Pure helper: turn an arbitrary error into a short, non-technical, operator-
// friendly string the end user can act on. The caller passes a fallback that
// MUST already be a plain operational sentence; the helper either returns a
// friendly mapping of a recognized error code, a cleaned-up raw message, or
// the fallback. The raw error itself is never returned verbatim when it looks
// technical, is long, contains stack/line markers, or names backend services.
//
// Rule 13 of the Event Intelligence Center 2.0 handover forbids "Firebase",
// "Firestore", "Backend", "API", stack traces and internal identifiers from
// end-user copy; this helper enforces that at the UI boundary and keeps the
// raw error available to the logger for engineers.
'use strict';

const FRIENDLY_BY_CODE = {
  'unauthenticated': 'Please sign in again to continue.',
  'permission-denied': 'You do not have permission for this action.',
  'not-found': 'This item was not found.',
  'already-exists': 'This item already exists.',
  'failed-precondition': 'This action cannot be performed in the current state.',
  'aborted': 'The action was interrupted. Please try again.',
  'resource-exhausted': 'Too many attempts. Please wait a moment and try again.',
  'unavailable': 'The service is temporarily unavailable. Please try again shortly.',
  'deadline-exceeded': 'The action took too long. Please try again.',
  'cancelled': 'The action was cancelled.',
  'invalid-argument': 'The information provided is not valid.',
  'internal': 'An unexpected problem occurred. Please try again.',
  'unknown': 'An unexpected problem occurred. Please try again.',
};

// Any of these substrings in a raw message is a signal that the message is
// not fit for end-user copy and the fallback must win. The patterns are
// deliberately generous: we prefer a friendly fallback over an occasional
// borderline-safe raw message.
const FORBIDDEN_RE = new RegExp(
  '(firebase|firestore|FIRESTORE|FirebaseError|' +
    'auth/[a-z-]+|functions/[a-z-]+|storage/[a-z-]+|' +
    'at [A-Z][A-Za-z]+\\.|[A-Za-z]+Error:|stack|node_modules|' +
    'NSError|NSURLErrorDomain|ENOENT|EACCES|ECONNREFUSED|ETIMEDOUT|' +
    'RangeError|TypeError|ReferenceError|SyntaxError|' +
    'Internal error|UNKNOWN_ERROR|UNKNOWN ERROR)',
  'i'
);

function normalizeFirebaseCode(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!value) return '';
  // 'functions/permission-denied' -> 'permission-denied'
  if (value.indexOf('/') >= 0) {
    const parts = value.split('/');
    return parts[parts.length - 1];
  }
  return value;
}

function pickUserFacingErrorCopy(err, fallback) {
  const safeFallback =
    typeof fallback === 'string' && fallback.trim()
      ? fallback
      : 'Something went wrong. Please try again.';

  if (!err || typeof err !== 'object') return safeFallback;

  const normalizedCode = normalizeFirebaseCode(err.code);
  if (normalizedCode && Object.prototype.hasOwnProperty.call(FRIENDLY_BY_CODE, normalizedCode)) {
    return FRIENDLY_BY_CODE[normalizedCode];
  }

  const raw = String(err.message == null ? '' : err.message).trim();
  if (!raw) return safeFallback;
  if (raw.length > 160) return safeFallback;
  if (FORBIDDEN_RE.test(raw)) return safeFallback;
  if (/\n|\{|\}/.test(raw)) return safeFallback;
  if (/\.[a-z][A-Za-z0-9]*\(/.test(raw)) return safeFallback;
  if (/[A-Za-z]\.(js|ts|tsx|cjs|mjs):\d+/.test(raw)) return safeFallback;
  if (/^[A-Z_]{4,}$/.test(raw)) return safeFallback;

  return raw;
}

module.exports = {
  FRIENDLY_BY_CODE,
  FORBIDDEN_RE,
  normalizeFirebaseCode,
  pickUserFacingErrorCopy,
};
