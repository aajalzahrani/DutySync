'use strict';

const EXCHANGE_AUDIENCE='api://AzureADTokenExchange';
const FLOW_SCOPE='https://service.flow.microsoft.com/.default';
const APP_ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_.~-]+$/;

function flowUrl(value){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
      !(/^[a-z0-9-]+\.environment\.api\.powerplatform\.com$/i.test(url.hostname)||
        /^prod-[a-z0-9-]+\.[a-z0-9-]+\.logic\.azure\.com$/i.test(url.hostname))||
      !/^\/(?:powerautomate\/automations\/direct\/)?workflows\/[a-z0-9-]+\/triggers\/manual\/paths\/invoke$/i.test(url.pathname)||
      [...url.searchParams.keys()].some(key=>key!=='api-version')||
      url.searchParams.getAll('api-version').length!==1||
      !/^(?:1|\d{4}-\d{2}-\d{2})$/.test(url.searchParams.get('api-version')||'')) {
    throw Error('GRAPH_FLOW_ENDPOINT_UNVERIFIED');
  }
  return url;
}

async function boundedJson(response,limit,error){
  if(!response.ok)throw Error(error+response.status);
  const chunks=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.length;
    if(length>limit)throw Error('GRAPH_FLOW_RESPONSE_LIMIT');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function createPowerAutomateTransport({googleAuth,fetchImpl=fetch,now=Date.now}){
  const tokens=new Map();
  return async function readPowerAutomateSnapshot(config,request){
    if(config.qualifiedReadFlow!==true||!APP_ID.test(config.tenantId||'')||!APP_ID.test(config.invokerClientId||'')||
       !Number.isSafeInteger(config.maxWorkbookBytes)||config.maxWorkbookBytes<1)throw Error('GRAPH_FLOW_BINDING_UNAVAILABLE');
    const url=flowUrl(config.readFlowUrl);
    const key=config.tenantId+'/'+config.invokerClientId;
    let auth=tokens.get(key);
    if(!auth||auth.expiry<=now()+60000){
      const google=await googleAuth.getIdTokenClient(EXCHANGE_AUDIENCE);
      const credential=await google.getRequestHeaders();
      const assertion=/^Bearer ([A-Za-z0-9_.~-]{1,8192})$/.exec(
        credential.get?.('authorization')||credential.Authorization||credential.authorization||'')?.[1];
      if(!assertion)throw Error('GRAPH_FLOW_ASSERTION_UNAVAILABLE');
      const tokenResponse=await fetchImpl('https://login.microsoftonline.com/'+config.tenantId+'/oauth2/v2.0/token',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({client_id:config.invokerClientId,scope:FLOW_SCOPE,grant_type:'client_credentials',
          client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:assertion})
      });
      const payload=await boundedJson(tokenResponse,32768,'GRAPH_FLOW_TOKEN_HTTP_');
      if(payload.token_type?.toLowerCase()!=='bearer'||typeof payload.access_token!=='string'||
          payload.access_token.length>8192||!TOKEN.test(payload.access_token)||
          !Number.isSafeInteger(payload.expires_in)||payload.expires_in<1||payload.expires_in>86400){
        throw Error('GRAPH_FLOW_TOKEN_UNVERIFIED');
      }
      auth={token:payload.access_token,expiry:now()+payload.expires_in*1000};
      tokens.set(key,auth);
    }
    const result=await fetchImpl(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{Authorization:'Bearer '+auth.token,'Content-Type':'application/json'},
      body:JSON.stringify(request)});
    if(result.status===401||result.status===403){tokens.delete(key);throw Error('GRAPH_FLOW_AUTHORITY_UNAVAILABLE');}
    const metadataLimit=1024*1024;
    return boundedJson(result,metadataLimit+(request.wantBytes?Math.ceil(config.maxWorkbookBytes*4/3):0),'GRAPH_FLOW_READ_HTTP_');
  };
}

module.exports={createPowerAutomateTransport};

