'use strict';
// This fallback is deliberately sign-in/read-only. Activation needs a separate
// verified coordinator release. The limit is conservative for Gen1's 10 MB cap.
const LIMIT=8*1024*1024;
function createGen1(handler){return async(req,res)=>{
 const fail=(code,status)=>res.status(code).set('Cache-Control','no-store').json({status});
 if(req.path==='/healthz'&&req.method==='GET')return handler(req,res);
 if(req.path!=='/workbook-channel-intake')return fail(404,'NOT_FOUND');
 if(req.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED');
 if(req.get('Content-Encoding')&&req.get('Content-Encoding')!=='identity')return fail(415,'WORKBOOK_INPUT_INVALID');
 if(Buffer.isBuffer(req.rawBody)&&req.rawBody.length>LIMIT)return fail(413,'WORKBOOK_SIZE_INVALID');
 return handler(req,res);
};}
module.exports={createGen1,LIMIT};
