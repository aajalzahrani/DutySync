function isV2CallableRequest(requestOrData, responseOrContext) {
  if (!requestOrData || typeof requestOrData !== 'object') return false;
  return Boolean(
    responseOrContext
      && typeof responseOrContext === 'object'
      && (typeof responseOrContext.status === 'function'
        || typeof responseOrContext.send === 'function'
        || typeof responseOrContext.setHeader === 'function'),
  );
}

function normalizeCallableInvocation(requestOrData, responseOrContext) {
  if (isV2CallableRequest(requestOrData, responseOrContext)) {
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
