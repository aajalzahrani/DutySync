'use strict';

const { STATUS_CODES } = require('node:http');
const publicErrors = new Set(['AUTH_REQUIRED', 'UPLOADER_NOT_AUTHORIZED', 'WORKBOOK_INVALID',
  'WORKBOOK_INPUT_INVALID', 'WORKBOOK_SIZE_INVALID', 'INGESTION_REPLAY_CONFLICT', 'INTAKE_UNAVAILABLE', 'RETRY_LATER']);
const statuses = { AUTH_REQUIRED: 401, UPLOADER_NOT_AUTHORIZED: 403, WORKBOOK_INVALID: 422,
  WORKBOOK_INPUT_INVALID: 400, WORKBOOK_SIZE_INVALID: 413, INGESTION_REPLAY_CONFLICT: 409, INTAKE_UNAVAILABLE: 503, RETRY_LATER: 429 };

function createPortalHttp({ accept, origin, maxWorkbookBytes, reserveRequest, readStatus, ownerAction }) {
  if (typeof reserveRequest !== 'function' || new URL(origin).origin !== origin ||
      !origin.startsWith('https://') || !Number.isSafeInteger(maxWorkbookBytes) || maxWorkbookBytes < 1) {
    throw Error('PORTAL_CONFIGURATION_INVALID');
  }
  return async function upload(req, res) {
    function send(code, status) {
      res.status(code).set('Cache-Control', 'no-store').json(typeof status === 'string' ? {status} : status);
    }
    if (req.method !== 'POST') return send(405, STATUS_CODES[405]);
    if (req.get('Origin') !== origin || (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')) {
      return send(403, 'UPLOADER_NOT_AUTHORIZED');
    }
    const token = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') || '')?.[1];
    if (!token || token.length > 8192) return send(401, 'AUTH_REQUIRED');
    const statusRequest=typeof readStatus==='function'&&req.get('Content-Type')==='application/json';
    if(!statusRequest&&req.get('Content-Type')!=='application/octet-stream')return send(415,'WORKBOOK_INPUT_INVALID');
    if(!Buffer.isBuffer(req.rawBody)||req.rawBody.length<1||
        req.rawBody.length>(statusRequest?512:maxWorkbookBytes))return send(413,'WORKBOOK_SIZE_INVALID');
    let fileName;
    try { fileName = decodeURIComponent(req.get('X-Workbook-Name') || ''); }
    catch (_) { return send(400, 'WORKBOOK_INPUT_INVALID'); }
    try {
      if (!await reserveRequest(req)) return send(429, 'RETRY_LATER');
      if(statusRequest){
        let body;
        try {body=JSON.parse(req.rawBody.toString('utf8'));}
        catch (_) {return send(400,'WORKBOOK_INPUT_INVALID');}
        if(typeof body?.action==='string'&&body.action.startsWith('owner')&&typeof ownerAction==='function'){
          return send(200,await ownerAction({token,body}));
        }
        if(body?.action==='statusSummary'){
          if(Object.keys(body).some(key=>!['action','ids'].includes(key))||
              (Object.hasOwn(body,'ids')&&(!Array.isArray(body.ids)||body.ids.length>6||
                new Set(body.ids).size!==body.ids.length||body.ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))))
            return send(400,'WORKBOOK_INPUT_INVALID');
          return send(200,await readStatus({token,summary:true,ids:body.ids}));
        }
        if(body?.action!=='status'||typeof body.id!=='string'||!/^[a-f0-9]{64}$/.test(body.id)){
          return send(400,'WORKBOOK_INPUT_INVALID');
        }
        return send(200,await readStatus({token,id:body.id}));
      }
      const result = await accept({channel:'web', token, fileName, bytes:req.rawBody, requestId:req.get('X-Upload-Id')});
      return send(202, result);
    } catch (error) {
      const code = error?.message;
      if (publicErrors.has(code)) return send(statuses[code], code);
      if (['auth/id-token-expired','auth/id-token-revoked','auth/argument-error','auth/invalid-id-token','auth/user-disabled']
        .includes(error?.code)) return send(401, 'AUTH_REQUIRED');
      return send(503, 'INTAKE_UNAVAILABLE');
    }
  };
}

module.exports = { createPortalHttp };



