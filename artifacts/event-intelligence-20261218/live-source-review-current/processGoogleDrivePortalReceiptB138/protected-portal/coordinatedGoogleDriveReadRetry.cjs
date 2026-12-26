'use strict';
const {performance}=require('node:perf_hooks');
const transient=new Set(['ECONNRESET','ECONNABORTED','ECONNREFUSED','ETIMEDOUT','ESOCKETTIMEDOUT','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','EPIPE','ERR_STREAM_PREMATURE_CLOSE','ERR_SOCKET_CLOSED']);
const known=new Set([...transient,'ENOTFOUND','EACCES','EPERM','ERR_TLS_CERT_ALTNAME_INVALID','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','UNABLE_TO_GET_ISSUER_CERT','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_HANDSHAKE_TIMEOUT','ERR_SSL_WRONG_VERSION_NUMBER','ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR','ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE','ERR_TLS_PROTOCOL_VERSION_CONFLICT','ERR_INVALID_PROTOCOL','ERR_INVALID_URL']);
const statuses=new Set([408,429,500,502,503,504]);
function networkError(prefix,e){const c=typeof e?.code==='string'&&known.has(e.code)?e.code:'UNKNOWN';return Error(prefix+'_'+c);}
function safeCode(e){const c=String(e?.message||'');if(/^GOOGLE_HTTP_[1-5]\d\d$/.test(c))return c;for(const p of ['GOOGLE_TRANSPORT_','GOOGLE_RESPONSE_ERROR_'])if(c.startsWith(p)&&known.has(c.slice(p.length)))return c;if(['GOOGLE_TRANSPORT_UNKNOWN','GOOGLE_RESPONSE_ERROR_UNKNOWN','GOOGLE_TIMEOUT','GOOGLE_RESPONSE_ABORTED','GOOGLE_RESPONSE_CLOSED','CONTENT_ENCODING','RESPONSE_LIMIT','RESPONSE_LENGTH','REQUEST_SCOPE','REQUEST_LIMIT','REQUEST_TIMEOUT_LIMIT'].includes(c))return c;return 'GOOGLE_REQUEST_UNCLASSIFIED';}
function retryable(c){if(/^GOOGLE_HTTP_/.test(c))return statuses.has(Number(c.slice(12)));if(['GOOGLE_TIMEOUT','GOOGLE_RESPONSE_ABORTED','GOOGLE_RESPONSE_CLOSED'].includes(c))return true;for(const p of ['GOOGLE_TRANSPORT_','GOOGLE_RESPONSE_ERROR_'])if(c.startsWith(p)&&transient.has(c.slice(p.length)))return true;return false;}
function retryAfter(h,wall=Date.now()){if(h===undefined)return 0;if(typeof h!=='string'||h.length>100)return null;if(/^\d+$/.test(h)){const n=Number(h)*1000;return Number.isSafeInteger(n)?n:null;}if(!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(h))return null;const t=Date.parse(h);return Number.isFinite(t)?Math.max(0,t-wall):null;}
function session(wire,observe=()=>{},opts={}){
 const now=opts.now??(()=>performance.now()),wall=opts.wall??(()=>Date.now()),sleep=opts.sleep??(ms=>new Promise(r=>setTimeout(r,ms))),jitter=opts.jitter??(()=>Math.floor(Math.random()*251));
 const maxAttempts=opts.maxAttempts??45,budget=opts.budget??245000,started=now();let end=started+budget,calls=0,retries=0;
 const remaining=()=>Math.floor(end-now());
 function emit(operation,attempt,outcome,code){observe({operation,attempt,outcome,...(code?{code}:{}),calls,retries});}
 async function tx(x,operation){
  const max=x.method==='GET'&&x.host==='www.googleapis.com'?3:1;
  for(let attempt=1;attempt<=max;attempt++){
   if(calls>=maxAttempts){emit(operation,attempt,'hold','GOOGLE_ATTEMPT_BUDGET');throw Error('GOOGLE_ATTEMPT_BUDGET');}
   if(remaining()<1000){emit(operation,attempt,'hold','GOOGLE_TIME_BUDGET');throw Error('GOOGLE_TIME_BUDGET');}
   calls++;emit(operation,attempt,'attempt');
   try{const result=await wire({...x,timeoutMs:Math.min(45000,remaining())});if(remaining()<0){emit(operation,attempt,'hold','GOOGLE_TIME_BUDGET');throw Error('GOOGLE_TIME_BUDGET');}emit(operation,attempt,'success');return result;}
   catch(e){if(e?.message==='GOOGLE_TIME_BUDGET')throw e;const c=safeCode(e);if(attempt===max||!retryable(c)){emit(operation,attempt,'hold',c);throw Error(c);}let wait=attempt*750+jitter();if(e.retryAfter!==undefined){const hinted=retryAfter(e.retryAfter,wall());if(hinted===null||hinted>15000){emit(operation,attempt,'hold','GOOGLE_RETRY_AFTER_HOLD');throw Error('GOOGLE_RETRY_AFTER_HOLD');}wait=Math.max(wait,hinted);}if(calls>=maxAttempts||remaining()<wait+1000){const code=calls>=maxAttempts?'GOOGLE_ATTEMPT_BUDGET':'GOOGLE_TIME_BUDGET';emit(operation,attempt,'hold',code);throw Error(code);}retries++;emit(operation,attempt,'retry',c);await sleep(wait);}
  }
  throw Error('GOOGLE_RETRY_INTERNAL');
 }
 function tokenWindow(expire){const ms=Date.parse(expire)-wall()-20000;if(!Number.isFinite(ms)||ms<=0)throw Error('READONLY_TOKEN_RESPONSE');end=Math.min(end,now()+ms);}
 return {tx,tokenWindow,stats:()=>({calls,retries})};
}
module.exports={networkError,safeCode,retryable,retryAfter,session};
