function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isV2CallableRequest(requestOrData) {
  if (!requestOrData || typeof requestOrData !== 'object' || Array.isArray(requestOrData)) return false;

  // firebase-functions v2 passes a CallableRequest as the first handler argument.
  // rawRequest is part of that request envelope and is always distinct from a
  // normal callable payload used by v1. Do not inspect the second argument:
  // in v2 it is an optional CallableResponse for streaming, not an Express
  // response/context discriminator.
  return hasOwn(requestOrData, 'rawRequest') && hasOwn(requestOrData, 'data');
}

function normalizeCallableInvocation(requestOrData, responseOrContext) {
  if (isV2CallableRequest(requestOrData)) {
    return {
      payload: requestOrData.data && typeof requestOrData.data === 'object'
        ? requestOrData.data
        : {},
      context: requestOrData,
    };
  }
  return {
    payload: requestOrData?.data && typeof requestOrData.data === 'object'
      ? requestOrData.data
      : requestOrData || {},
    context: responseOrContext || {},
  };
}

module.exports = {
  isV2CallableRequest,
  normalizeCallableInvocation,
};
