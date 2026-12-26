'use strict';

const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VERSION=/^projects\/440521834388\/secrets\/dutysync-b138-onedrive-graph-client\/versions\/[1-9][0-9]*$/;
const tokenPattern=/^[A-Za-z0-9._~+/=-]+$/;

function createGraphTokenReader({ googleAuth, fetchImpl=fetch, now=Date.now }) {
  let cached;
  return async function readGraphToken(config) {
    const {tenantId, clientId, secretVersion}=config;
    if (!ID.test(tenantId||'') || !ID.test(clientId||'') || !VERSION.test(secretVersion||'')) {
      throw Error('GRAPH_RUNTIME_IDENTITY_UNCONFIGURED');
    }
    const key=JSON.stringify([tenantId,clientId,secretVersion]);
    if(cached?.key===key&&cached.expiresAt>now()+60_000)return cached.token;
    const identityToken=await googleAuth.getAccessToken();
    if(!identityToken)throw Error('GRAPH_SECRET_ACCESS_UNVERIFIED');
    const secret=await fetchImpl('https://secretmanager.googleapis.com/v1/'+secretVersion+':access',{
      headers:{Authorization:'Bearer '+identityToken},redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!secret.ok)throw Error('GRAPH_SECRET_ACCESS_HTTP_'+secret.status);
    const record=await secret.json();
    if(record.name!==secretVersion||typeof record.payload?.data!=='string')throw Error('GRAPH_SECRET_VERSION_CHANGED');
    const credential=Buffer.from(record.payload.data,'base64');
    let result;
    try {
      if(!credential.length||credential.length>8192)throw Error('GRAPH_SECRET_FORMAT_INVALID');
      result=await fetchImpl('https://login.microsoftonline.com/'+tenantId+'/oauth2/v2.0/token',{
        method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},redirect:'error',signal:AbortSignal.timeout(12000),
        body:new URLSearchParams({client_id:clientId,client_secret:credential.toString('utf8'),
          grant_type:'client_credentials',scope:'https://graph.microsoft.com/.default'})
      });
    } finally {credential.fill(0);}
    if(!result.ok)throw Error('GRAPH_TOKEN_HTTP_'+result.status);
    const payload=await result.json();
    if(payload.token_type?.toLowerCase()!=='bearer'||!tokenPattern.test(payload.access_token||'')||
       !Number.isSafeInteger(payload.expires_in)||payload.expires_in<1||payload.expires_in>86400)throw Error('GRAPH_TOKEN_UNVERIFIED');
    cached={key,token:payload.access_token,expiresAt:now()+payload.expires_in*1000};
    return cached.token;
  };
}
module.exports={createGraphTokenReader};

