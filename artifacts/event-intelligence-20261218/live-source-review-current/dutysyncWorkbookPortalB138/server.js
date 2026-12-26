'use strict';
const http=require('node:http');
const {MAX,ORIGIN}=require('./portal-handler.cjs');
const {portalUpload}=require('./index.js');
function adapter(req,res){
 let parsed;try{parsed=new URL(req.url,ORIGIN)}catch{return res.writeHead(400).end()}
 req.path=parsed.pathname;req.get=name=>{const v=req.headers[name.toLowerCase()];return typeof v==='string'?v:undefined};
 res.set=(k,v)=>{res.setHeader(k,v);return res};res.status=n=>{res.statusCode=n;return res};
 res.type=t=>{res.setHeader('Content-Type',t==='html'?'text/html; charset=utf-8':t);return res};
 res.send=b=>{if(!res.writableEnded)res.end(b);return res};res.json=b=>{res.type('application/json; charset=utf-8');return res.send(JSON.stringify(b))};
 const fail=(code,status)=>{res.statusCode=code;res.setHeader('Cache-Control','no-store');res.setHeader('Connection','close');res.json({status})};
 const invoke=()=>Promise.resolve(portalUpload(req,res)).catch(()=>{if(!res.headersSent)fail(503,'INTAKE_UNAVAILABLE');else res.destroy()});
 // Reject anonymous/cross-origin/unsupported requests before buffering. This is
 // a transport guard, not authentication; the actual token is verified below.
 if(req.method!=='POST'||req.path!=='/workbook-channel-intake'){req.rawBody=Buffer.alloc(0);return invoke()}
 if(req.get('Origin')!==ORIGIN || (req.get('Sec-Fetch-Site')&&req.get('Sec-Fetch-Site')!=='same-origin'))return fail(403,'UPLOADER_NOT_AUTHORIZED');
 const token=/^Bearer ([^\s]+)$/.exec(req.get('Authorization')||'')?.[1];if(!token||token.length>8192)return fail(401,'AUTH_REQUIRED');
 if(req.get('Content-Encoding')&&req.get('Content-Encoding')!=='identity')return fail(415,'WORKBOOK_INPUT_INVALID');
 const ct=req.get('Content-Type'),limit=ct==='application/json'?256:ct==='application/octet-stream'?MAX:0;
 if(!limit)return fail(415,'WORKBOOK_INPUT_INVALID');const length=req.get('Content-Length');
 if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)<1||Number(length)>limit))return fail(413,'WORKBOOK_SIZE_INVALID');
 let bytes=0,parts=[],done=false;req.setTimeout(30000,()=>{if(!done){done=true;fail(408,'RETRY_LATER');req.destroy()}});
 req.on('data',b=>{if(done)return;bytes+=b.length;if(bytes>limit){done=true;parts=[];fail(413,'WORKBOOK_SIZE_INVALID');req.pause();return}parts.push(b)});
 req.on('end',()=>{if(done)return;done=true;req.rawBody=Buffer.concat(parts,bytes);parts=[];invoke()});
 req.on('error',()=>{if(!done){done=true;fail(400,'WORKBOOK_INPUT_INVALID')}});
}
const server=http.createServer({maxHeaderSize:16384,requestTimeout:45000,headersTimeout:15000},adapter);
server.listen(Number(process.env.PORT||8080),'0.0.0.0');
