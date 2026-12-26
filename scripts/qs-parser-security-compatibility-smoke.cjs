'use strict';
const assert=require('node:assert/strict'),http=require('node:http');
const base=process.env.DUTYSYNC_QS_DEPENDENCIES||require('node:path').resolve(__dirname,'../functions/node_modules');
const qs=require(base+'/qs'),express=require(base+'/express'),results=[];
async function test(name,work){try{await work();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,message:e.message});console.error('FAIL '+name+': '+e.message);}}
(async()=>{
 await test('Hostile JSON constructor.isBuffer cannot crash stringify',()=>{assert.doesNotThrow(()=>qs.stringify(JSON.parse('{"x":{"constructor":{"isBuffer":"synthetic"}}}')));});
 await test('Hostile query parse/stringify round trip is safe with plainObjects',()=>{assert.doesNotThrow(()=>qs.stringify(qs.parse('x[constructor][isBuffer]=synthetic',{plainObjects:true})));});
 await test('Normal nested, array, Unicode and zero values retain query semantics',()=>{const value={filters:{name:'اختبار محلي',count:'0'},tags:['DAY','NIGHT']};assert.deepEqual(qs.parse(qs.stringify(value)),value);});
 await test('Prototype keys cannot pollute other requests',()=>{qs.parse('__proto__[polluted]=yes&constructor[prototype][polluted]=yes',{allowPrototypes:true});assert.equal({}.polluted,undefined);});
 await test('Real loopback Express extended query parsing survives hostile and valid requests',async()=>{
  const app=express();app.set('query parser','extended');app.get('/check',(req,res)=>{try{res.json({query:qs.stringify(req.query)});}catch{res.status(500).json({error:'fixture_failed'});}});
  const server=http.createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{const url='http://127.0.0.1:'+server.address().port+'/check?';for(const query of ['x[constructor][isBuffer]=synthetic','value=0&tags[0]=DAY','__proto__[polluted]=yes']){const response=await fetch(url+query);assert.equal(response.status,200);assert.equal(typeof(await response.json()).query,'string');}assert.equal({}.polluted,undefined);}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
 });
 if(process.env.DUTYSYNC_QS_EVIDENCE)require('node:fs').writeFileSync(process.env.DUTYSYNC_QS_EVIDENCE,JSON.stringify({version:require(base+'/qs/package.json').version,results,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass).length,scope:'Dependency parser and actual loopback HTTP; not proof every application advisory is closed'},null,2));
 if(results.some(r=>!r.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
