function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isV2CallableRequest(requestOrData) {
  if (!requestOrData || typeof requestOrData !== 'object' || Array.isArray(requestOrData)) return false;

  // firebase-functions v2 passes a CallableRequest as the first handler argument.
  // rawRequest is an envelope shape hint, not proof of trusted authentication:
  // a v1 payload may contain the same keys. normalizeCallableInvocation also
  // checks the actual second context argument before accepting this shape.
  return hasOwn(requestOrData, 'rawRequest') && hasOwn(requestOrData, 'data');
}

function normalizeCallableInvocation(requestOrData, responseOrContext) {
  // A v1 client can send rawRequest/data/auth keys in its payload. The actual
  // v1 context argument MUST take precedence over that untrusted shape.
  // A v2 optional streaming response is not an authentication context.
  const second = responseOrContext;
  const legacyContextProvided = second && typeof second === 'object' && !Array.isArray(second)
    && (hasOwn(second, 'rawRequest') || hasOwn(second, 'auth') || hasOwn(second, 'app')
      || (typeof second.sendChunk !== 'function' && !hasOwn(second, 'rawResponse') && typeof second.status !== 'function'));
  const result = !legacyContextProvided && isV2CallableRequest(requestOrData)
    ? {
      payload: requestOrData.data && typeof requestOrData.data === 'object'
        ? requestOrData.data
        : {},
      context: requestOrData,
    }
    : {
    payload: requestOrData?.data && typeof requestOrData.data === 'object'
      ? requestOrData.data
      : requestOrData || {},
    context: responseOrContext || {},
    };
  if (result.context?.auth?.token?.firebase?.tenant != null) {
    const { HttpsError } = require('firebase-functions/https');
    throw new HttpsError('permission-denied', 'This account is not available in this application.');
  }
  return result;
}

module.exports = {
  isV2CallableRequest,
  normalizeCallableInvocation,
};
