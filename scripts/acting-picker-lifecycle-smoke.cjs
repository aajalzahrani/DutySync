'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{});
function harness(){
  let cursor=0,unmounted=false,lateUpdates=0;const hooks=[],effects=[],requests=[];
  const react={useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return[hooks[i],v=>{if(unmounted)lateUpdates++;hooks[i]=typeof v==='function'?v(hooks[i]):v;}];},useRef(initial){const i=cursor++;if(!(i in hooks))hooks[i]={current:initial};return hooks[i];},useEffect(f,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((x,j)=>x!==old.deps[j])){old?.cleanup?.();effects[i]={deps,cleanup:f()};}}};
  const jsx=(type,props)=>({type,props});
  const mod=productionModule('app/manpower/ActingChairpersonField.tsx',{
    '../components/AppearanceTextInput':{TextInput:'Input'},
    react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{ActivityIndicator:'Spinner',StyleSheet:{create:x=>x},Text:'Text',TextInput:'Input',TouchableOpacity:'Button',View:'View'},
    '../icons/DutySyncIonicons':{default:'Icon'},'../theme':{colors:{},shadow:{soft:{}}},
    '../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:policy.premiumAppearancePalette.light}),usePremiumStyles:f=>f(policy.premiumAppearancePalette.light)},
    '../employeeAuthorityService':{loadManpowerChairpersons:async()=>null,searchEmployeeAuthorityRecords:q=>new Promise((resolve,reject)=>requests.push({q,resolve,reject}))},
  });
  function render(){cursor=0;return mod.default({value:null,onChange:()=>{},excludeEmployeeId:'self'});}
  function input(tree){if(tree?.type==='Input')return tree;for(const x of [tree?.props?.children].flat(Infinity)){if(x&&typeof x==='object'){const found=input(x);if(found)return found;}}}
  return{render,requests,search(q){input(render()).props.onChangeText(q);render();},get results(){return hooks[1];},get lateUpdates(){return lateUpdates;},get error(){return hooks[3];},unmount(){effects.forEach(x=>x?.cleanup?.());unmounted=true;}};
}
const debounce=()=>new Promise(r=>setTimeout(r,420)),tick=()=>new Promise(r=>setImmediate(r));
const employee=id=>({employeeId:id,_docId:'doc-'+id,fullName:'Synthetic Employee',isActive:true,hasAuthUid:true,role:'employee'});
async function main(){
  const a=harness();a.search('AA');await debounce();assert.equal(a.requests.length,1);a.unmount();a.requests[0].resolve([employee('A001')]);await tick();assert.equal(a.lateUpdates,0);console.log('PASS actual Acting picker never commits after unmount');
  const b=harness();b.search('AA');await debounce();b.search('BB');await debounce();b.requests[0].resolve([employee('A001')]);await tick();assert.equal(b.results.length,0);b.requests[1].resolve([employee('B001')]);await tick();assert.equal(b.results.length,1);assert.equal(b.results[0].employeeId,'B001');console.log('PASS actual Acting picker ignores older query and preserves alphanumeric identity');
  const c=harness();c.search('AA');await debounce();c.requests[0].reject(Error('synthetic offline'));await tick();assert.match(c.error,/Could not load employees/);assert.equal(c.results.length,0);c.unmount();console.log('PASS actual Acting picker surfaces failure separately from empty results');
  b.unmount();console.log('Acting picker actual lifecycle: 3/3 PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
