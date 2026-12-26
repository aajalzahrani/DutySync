'use strict';
const assert=require('node:assert/strict'),grpc=require('@grpc/grpc-js');
const service={echo:{path:'/Synthetic/Echo',requestStream:false,responseStream:false,requestSerialize:x=>Buffer.from(JSON.stringify(x)),requestDeserialize:x=>JSON.parse(x),responseSerialize:x=>Buffer.from(JSON.stringify(x)),responseDeserialize:x=>JSON.parse(x)}};
async function main(){
 assert.equal(require('@grpc/grpc-js/package.json').version,require('../package.json').overrides['@grpc/grpc-js']);
 const server=new grpc.Server();server.addService(service,{echo:(call,reply)=>{if(call.request.fail)throw Error('SYNTHETIC-INTERNAL-MARKER');reply(null,{value:call.request.value});}});
 const port=await new Promise((resolve,reject)=>server.bindAsync('127.0.0.1:0',grpc.ServerCredentials.createInsecure(),(error,value)=>error?reject(error):resolve(value)));
 const Client=grpc.makeGenericClientConstructor(service,'Synthetic'),client=new Client('127.0.0.1:'+port,grpc.credentials.createInsecure());
 try{const invoke=data=>new Promise(resolve=>client.echo(data,(error,value)=>resolve({error,value})));const echo=await invoke({value:'SYNTHETIC'});assert.equal(echo.error,null);assert.equal(echo.value.value,'SYNTHETIC');const failure=await invoke({fail:true});assert(failure.error);assert.equal(failure.error.code,grpc.status.UNKNOWN);assert(!failure.error.details.includes('SYNTHETIC-INTERNAL-MARKER'));console.log('PASS installed gRPC version, real loopback echo, and confidential generic server error');}
 finally{client.close();await new Promise(resolve=>server.tryShutdown(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
