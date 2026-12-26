'use strict';

const MAILBOX='dutysyncapp@gmail.com';
const BASE='https://gmail.googleapis.com/gmail/v1/users/me';
const ID=/^[A-Za-z0-9_-]{1,512}$/;
const PART=/^\d+(?:\.\d+)*$/;

function createGmailMailboxRead({readToken,fetchImpl=fetch,maxWorkbookBytes}) {
  if(!Number.isSafeInteger(maxWorkbookBytes)||maxWorkbookBytes<1)throw Error('GMAIL_READ_CONFIGURATION_INVALID');
  async function json(token,url,limit){
    const response=await fetchImpl(BASE+url,{headers:{Authorization:'Bearer '+token},
      redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('GMAIL_READ_HTTP_'+response.status);
    let size=0;
    const chunks=[];
    for await(const part of response.body) {
      size+=part.length;
      if(size>limit)throw Error('GMAIL_RESPONSE_LIMIT');
      chunks.push(Buffer.from(part));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  async function authorizedToken(mailbox){
    if(mailbox!==MAILBOX)throw Error('GMAIL_WRONG_MAILBOX');
    const token=await readToken();
    if(typeof token!=='string'||!token||token.length>8192)throw Error('GMAIL_READ_TOKEN_UNAVAILABLE');
    const profile=await json(token,'/profile',16384);
    if(profile.emailAddress!==MAILBOX)throw Error('GMAIL_WRONG_MAILBOX');
    return token;
  }
  async function readGmailMessage(mailbox,messageId){
    if(!ID.test(messageId||''))throw Error('GMAIL_MESSAGE_ID_INVALID');
    const token=await authorizedToken(mailbox);
    return json(token,'/messages/'+messageId+'?format=metadata&fields=id%2CinternalDate%2ClabelIds',65536);
  }
  async function readGmailPart(mailbox,messageId,partId,limit){
    if(!ID.test(messageId||'')||!PART.test(partId||'')||!Number.isSafeInteger(limit)||limit>maxWorkbookBytes||limit<1){
      throw Error('GMAIL_ATTACHMENT_REQUEST_INVALID');
    }
    const token=await authorizedToken(mailbox);
    const message=await json(token,'/messages/'+messageId+'?format=full&fields=id%2ClabelIds%2Cpayload',
      Math.ceil(maxWorkbookBytes*4/3)+262144);
    if(message.id!==messageId||!Array.isArray(message.labelIds)||message.labelIds.some(label=>['SENT','DRAFT'].includes(label)))return null;
    const unpack=part=>[part,...(part.parts||[]).flatMap(unpack)];
    const matches=message.payload?unpack(message.payload).filter(part=>part.partId===partId):[];
    if(matches.length!==1||!matches[0].filename)return null;
    const body=matches[0].body;
    if(!Number.isSafeInteger(body?.size)||body.size<1||body.size>limit)return null;
    const data=body.attachmentId
      ? ID.test(body.attachmentId)
        ? await json(token,'/messages/'+messageId+'/attachments/'+body.attachmentId,Math.ceil(limit*4/3)+4096)
        : null
      : body;
    if(!data||typeof data.data!=='string'||data.data.length>Math.ceil(limit*4/3)+4||
        !/^[A-Za-z0-9_-]+={0,2}$/.test(data.data))return null;
    const bytes=Buffer.from(data.data,'base64url');
    if(bytes.length!==body.size||bytes.length>limit||bytes.toString('base64url')!==data.data.replace(/=+$/,''))return null;
    return bytes;
  }
  return {readGmailMessage,readGmailPart};
}
module.exports={createGmailMailboxRead};

