'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
const {createManpowerAsyncGuard}=productionModule('app/manpower/manpowerAsyncGuard.ts',{});
const {premiumAppearancePalette}=productionModule('app/appearance/premiumAppearancePolicy.ts',{});
function harness(){
  let cursor=0,preview=false,resolve,confirmation;
  const hooks=[],effects=[],calls=[];
  const react={useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return [hooks[i],v=>{hooks[i]=typeof v==='function'?v(hooks[i]):v;}];},useRef(initial){const i=cursor++;if(!(i in hooks))hooks[i]={current:initial};return hooks[i];},useMemo:f=>f(),useEffect(f,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((x,j)=>x!==old.deps[j])){old?.cleanup?.();effects[i]={deps,cleanup:f()};}}};
  const jsx=(type,props)=>({type,props});
  const module=productionModule('app/manpower/ManpowerCalendarCard.tsx',{
    react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{ActivityIndicator:'Spinner',Alert:{alert:(_title,_message,buttons)=>{confirmation=buttons.at(-1).onPress;}},ScrollView:'Scroll',StyleSheet:{create:x=>x},Text:'Text',TouchableOpacity:'Button',View:'View'},
    '../icons/DutySyncIonicons':{default:'Icon'},'../theme':{colors:{},shadow:{soft:{}}},'../firebaseConfig':{cloudFunctions:{}},
    '../viewAs/guardedFunctions':{httpsCallable:()=>payload=>{calls.push(payload.action);return new Promise(r=>{resolve=r;});}},
    '../session/AppSessionContext':{useAppSession:()=>({isViewAsActive:preview,isShowcaseActive:false})},
    './manpowerRuntimeRelease':{invalidateManpowerReleaseCache:()=>{}},'./manpowerAsyncGuard':{createManpowerAsyncGuard},
    '../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:premiumAppearancePalette.light}),usePremiumStyles:factory=>factory(premiumAppearancePalette.light)},
  });
  function render(){cursor=0;return module.default({enabled:true});}
  function buttons(tree){const result=[];function visit(x){if(Array.isArray(x))x.forEach(visit);else if(x&&typeof x==='object'){if(x.type==='Button')result.push(x);visit(x.props?.children);}}visit(tree);return result;}
  return {render,buttons,calls,complete(){resolve({data:{calendar:{revision:1,days:{'2026-10-15':'workday'},manpowerDeliveryEnabled:false}}});},preview(){preview=true;render();},confirm(){return confirmation();},get calendar(){return hooks[2];},unmount(){effects.forEach(e=>e?.cleanup?.());}};
}
const tick=()=>new Promise(r=>setImmediate(r));
async function main(){
  const one=harness(),open=one.buttons(one.render())[0].props.onPress;for(let i=0;i<100;i++)open();assert.deepEqual(one.calls,['read']);one.preview();one.complete();await tick();assert.equal(one.calendar,null);console.log('PASS actual Calendar coalesces opens and ignores completion after View As');
  const two=harness();two.buttons(two.render())[0].props.onPress();two.unmount();two.complete();await tick();assert.equal(two.calendar,null);console.log('PASS actual Calendar ignores completion after unmount');
  const three=harness();three.buttons(three.render())[0].props.onPress();three.complete();await tick();
  const delivery=three.buttons(three.render()).find(x=>x.props.accessibilityLabel==='Enable Manpower reminders');assert.ok(delivery);delivery.props.onPress();three.preview();await three.confirm();assert.deepEqual(three.calls,['read']);console.log('PASS actual Calendar confirmation cannot write after View As activation');
  console.log('Manpower actual Calendar lifecycle: 3/3 PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
