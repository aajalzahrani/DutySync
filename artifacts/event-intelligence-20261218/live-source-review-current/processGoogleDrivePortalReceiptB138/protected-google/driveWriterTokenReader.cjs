'use strict';

const WRITER=/^[a-z][a-z0-9-]{4,29}@staff-request-app\.iam\.gserviceaccount\.com$/;

function createDriveWriterTokenReader({googleAuth,fetchImpl=fetch}) {
  return async function readToken(identity) {
    if(!WRITER.test(identity||''))throw Error('GOOGLE_PRIVATE_WRITER_IDENTITY_UNVERIFIED');
    const source=await googleAuth.getAccessToken();
    if(!source)throw Error('GOOGLE_PRIVATE_WRITER_AUTH_UNAVAILABLE');
    const result=await fetchImpl('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
      encodeURIComponent(identity)+':generateAccessToken',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+source,'Content-Type':'application/json'},
      body:JSON.stringify({scope:['https://www.googleapis.com/auth/drive.file'],lifetime:'300s'})
    });
    if(!result.ok)throw Error('GOOGLE_PRIVATE_WRITER_TOKEN_HTTP_'+result.status);
    const payload=await result.json();
    if(typeof payload.accessToken!=='string'||payload.accessToken.length>8192||
        !/^[A-Za-z0-9._~+/=-]+$/.test(payload.accessToken)||Date.parse(payload.expireTime)<=Date.now()+20000){
      throw Error('GOOGLE_PRIVATE_WRITER_TOKEN_UNVERIFIED');
    }
    return payload.accessToken;
  };
}
module.exports={createDriveWriterTokenReader};

