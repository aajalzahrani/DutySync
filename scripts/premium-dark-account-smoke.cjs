'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{productionModule}=require('./helpers/production-source-harness.cjs');
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{});
const coordinator=productionModule('app/appearance/appearancePreferenceCoordinator.ts',{'./premiumAppearancePolicy':policy});
const {appearanceAccountKey,createScopedAppearancePreferences}=productionModule('app/appearance/scopedAppearancePreferences.ts',{'./premiumAppearancePolicy':policy,'./appearancePreferenceCoordinator':coordinator});
const results=[],defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
async function test(name,fn){try{await fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.message});}}
async function main(){
 await test('Manual OTA capability has Light default, explicit Dark opt-in and no claimed native System support',()=>{
  for(const mode of ['light','system'])a.equal(policy.resolveManualPremiumAppearance(mode),'light');
  a.equal(policy.resolveManualPremiumAppearance('dark'),'dark');
  const native=JSON.parse(fs.readFileSync(path.join(__dirname,'../app.json'),'utf8'));
  a.equal(native.expo.userInterfaceStyle,'light');
 });
 await test('Unsupported saved System is preserved without rewrite or automatic Dark; explicit Dark survives reload',async()=>{
  const key=appearanceAccountKey('A'),store=new Map([[key,'system']]),writes=[],seen=[];
  const ports={read:async k=>store.get(k),write:async(k,v)=>{writes.push({k,v});store.set(k,v);},publish:v=>seen.push(v)};
  const c=createScopedAppearancePreferences(ports);await c.selectAccount('A');
  a.equal(seen.at(-1).mode,'system');a.equal(policy.resolveManualPremiumAppearance(seen.at(-1).mode),'light');a.equal(writes.length,0);a.equal(store.get(key),'system');
  await c.setMode('dark');c.deactivate();await createScopedAppearancePreferences(ports).selectAccount('A');
  a.equal(policy.resolveManualPremiumAppearance(seen.at(-1).mode),'dark');a.equal(writes.length,1);
 });
 await test('Actual selector renders only manual Light/Dark choices when its reviewed gate is enabled',async()=>{
  const jsx=(type,props)=>({type,props}),calls=[];
  const react={useState:value=>[value,()=>{}],useRef:value=>({current:value}),useEffect:fn=>{fn();}};
  const selector=productionModule('app/appearance/PremiumAppearanceModeSelector.tsx',{
   react:{default:react,...react},'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{StyleSheet:{create:x=>x},Text:'Text',TouchableOpacity:'Button',View:'View'},
   '../icons/DutySyncIonicons':{default:'Icon'},'../theme':{shadow:{soft:{}}},
   './premiumAppearancePolicy':{...policy,PREMIUM_APPEARANCE_ENABLED:true},
   './PremiumAppearanceContext':{usePremiumAppearance:()=>({mode:'light',palette:policy.premiumAppearancePalette.light,setMode:async value=>calls.push(value)}),usePremiumStyles:fn=>fn(policy.premiumAppearancePalette.light)},
  }).default;
  const result=selector(),options=result.props.children[1].props.children;
  a.equal(options.length,2);a.deepEqual(Array.from(options,n=>n.props.accessibilityLabel),['Light appearance','Dark appearance']);
  a.equal(options[0].props.accessibilityState.selected,true);a.equal(options[1].props.accessibilityState.selected,false);
  options[1].props.onPress();await Promise.resolve();a.deepEqual(calls,['dark']);
  const provider=fs.readFileSync(path.join(__dirname,'../app/appearance/PremiumAppearanceContext.tsx'),'utf8');
  a.match(provider,/resolved=resolveManualPremiumAppearance\(mode\)/);a.match(provider,/mode:resolved,resolved,hydrated/);
  a.match(provider,/next !== 'light' && next !== 'dark'/);a.doesNotMatch(provider,/Appearance\.getColorScheme|Appearance\.addChangeListener/);
 });
 await test('Guest and authenticated accounts have noncolliding encoded keys',()=>{a.notEqual(appearanceAccountKey(null),appearanceAccountKey('guest'));a.notEqual(appearanceAccountKey('A'),appearanceAccountKey('B'));a.match(appearanceAccountKey('A/B'),/A%2FB$/);});
 await test('A preference never becomes B or signed-out guest preference',async()=>{const store=new Map(),seen=[];const c=createScopedAppearancePreferences({read:async k=>store.get(k),write:async(k,v)=>store.set(k,v),publish:v=>seen.push(v)});await c.selectAccount('A');await c.setMode('dark');await c.selectAccount('B');a.equal(seen.at(-1).mode,'light');await c.selectAccount(null);a.equal(seen.at(-1).mode,'light');await c.selectAccount('A');a.equal(seen.at(-1).mode,'dark');});
 await test('Late A hydration is rejected after B selection',async()=>{const gate=defer(),seen=[];const c=createScopedAppearancePreferences({read:k=>k===appearanceAccountKey('A')?gate.promise:Promise.resolve('system'),write:async()=>{},publish:v=>seen.push(v)});const old=c.selectAccount('A');await Promise.resolve();await c.selectAccount('B');gate.resolve('dark');await old;a.equal(seen.at(-1).mode,'system');a.ok(!seen.some(v=>v.mode==='dark'));});
 await test('Pending save stays on initiating account and cannot recolor the next account',async()=>{const gate=defer(),writes=[],seen=[];const c=createScopedAppearancePreferences({read:async()=>null,write:async(k,v)=>{writes.push({k,v});await gate.promise;},publish:v=>seen.push(v)});await c.selectAccount('A');const old=c.setMode('dark');await Promise.resolve();await c.selectAccount('B');gate.resolve();await old;a.equal(writes[0].k,appearanceAccountKey('A'));a.equal(seen.at(-1).mode,'light');});
 await test('Failed/offline save never reports a successful appearance choice',async()=>{const seen=[];const c=createScopedAppearancePreferences({read:async()=>null,write:async()=>{throw Error('Synthetic offline');},publish:v=>seen.push(v)});await c.selectAccount('A');await a.rejects(c.setMode('dark'));a.equal(seen.at(-1).mode,'light');});
 await test('Read failure recovers hydration with Light; unmount rejects late completion',async()=>{const seen=[];const c=createScopedAppearancePreferences({read:async()=>{throw Error('Synthetic');},write:async()=>{},publish:v=>seen.push(v)});await c.selectAccount('A');a.deepEqual(JSON.parse(JSON.stringify(seen.at(-1))),{mode:'light',hydrated:true});const gate=defer();const d=createScopedAppearancePreferences({read:()=>gate.promise,write:async()=>{},publish:v=>seen.push(v)});const pending=d.selectAccount('B');await Promise.resolve();const count=seen.length;d.deactivate();gate.resolve('dark');await pending;a.equal(seen.length,count);});
 await test('Provider identity source remains Firebase Auth UID, not View As or Showcase',()=>{const src=fs.readFileSync(path.join(__dirname,'../app/appearance/PremiumAppearanceContext.tsx'),'utf8');a.match(src,/onAuthStateChanged\(auth,user=>\{void preferences\.selectAccount\(user\?\.uid\|\|null\)/);a.doesNotMatch(src,/viewerUser|viewerEmployeeId|showcaseUser/);a.equal(policy.PREMIUM_APPEARANCE_ENABLED,true);});
 const receipt={passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results,scope:'Synthetic coordinator and source tests; not actual UI login/logout/device QA'};
 if(process.env.DUTYSYNC_DARK_ACCOUNT_OUTPUT)fs.writeFileSync(process.env.DUTYSYNC_DARK_ACCOUNT_OUTPUT,JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
