'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
const {createManpowerAsyncGuard}=productionModule('app/manpower/manpowerAsyncGuard.ts',{});
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{});
const {validateReplyForm}=productionModule('app/manpower/manpowerExperienceContract.ts',{});
function harness(){
  let cursor=0,closed=0,saved=0,calls=0,resolve;
  const hooks=[],effects=[];
  const react={useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return [hooks[i],v=>{hooks[i]=typeof v==='function'?v(hooks[i]):v;}];},
    useRef(initial){const i=cursor++;if(!(i in hooks))hooks[i]={current:initial};return hooks[i];},
    useMemo:f=>f(),useEffect(f,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((d,j)=>d!==old.deps[j])){old?.cleanup?.();effects[i]={deps,cleanup:f()};}}};
  const jsx=(type,props)=>({type,props});
  const module=productionModule('app/manpower/ManpowerReplySheet.tsx',{
    '../components/AppearanceTextInput':{TextInput:'Input'},
    react,'react/jsx-runtime':{jsx,jsxs:jsx},'expo-haptics':{notificationAsync:async()=>{},NotificationFeedbackType:{Success:'success'}},
    'react-native':{ActivityIndicator:'Spinner',KeyboardAvoidingView:'Keyboard',Modal:'Modal',Platform:{OS:'ios'},ScrollView:'Scroll',StyleSheet:{create:x=>x},Text:'Text',TextInput:'Input',TouchableOpacity:'Button',View:'View'},
    'react-native-safe-area-context':{SafeAreaView:'SafeArea'},'../icons/DutySyncIonicons':{default:'Icon'},'../theme':{colors:{},shadow:{soft:{}}},
    './manpowerOperationalService':{submitProtectedManpowerReply:()=>{calls++;return new Promise(r=>{resolve=r;});}},
    './manpowerExperienceContract':{validateReplyForm},'./manpowerAsyncGuard':{createManpowerAsyncGuard},
    '../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:policy.premiumAppearancePalette.light}),usePremiumStyles:f=>f(policy.premiumAppearancePalette.light)},
  });
  const selection=id=>({requestId:id,service:'critical_care',notificationId:'notification-'+id});
  function render(id){cursor=0;return module.default({selection:id?selection(id):null,onClose:()=>{closed++;},onSaved:async()=>{saved++;}});}
  function find(tree,type){const out=[];function visit(x){if(Array.isArray(x))x.forEach(visit);else if(x&&typeof x==='object'){if(x.type===type)out.push(x);visit(x.props?.children);}}visit(tree);return out;}
  function ready(id){let tree=render(id);find(tree,'Input')[0].props.onChangeText('4');tree=render(id);return find(tree,'Button').at(-1).props.onPress;}
  return {render,ready,complete:()=>resolve(),get counts(){return {calls,closed,saved};},unmount(){effects.forEach(e=>e?.cleanup?.());}};
}
const tick=()=>new Promise(r=>setImmediate(r));
async function main(){
  const one=harness(),press=one.ready('a');for(let i=0;i<100;i++)press();assert.equal(one.counts.calls,1);one.complete();await tick();assert.deepEqual(one.counts,{calls:1,closed:1,saved:1});console.log('PASS actual ReplySheet coalesces 100 submits and closes once');
  const two=harness();two.ready('old')();two.render('new');two.complete();await tick();assert.deepEqual(two.counts,{calls:1,closed:0,saved:0});console.log('PASS actual ReplySheet ignores old response after selection changes');
  const three=harness();three.ready('a')();three.unmount();three.complete();await tick();assert.deepEqual(three.counts,{calls:1,closed:0,saved:0});console.log('PASS actual ReplySheet ignores response after unmount');
  console.log('Manpower actual ReplySheet lifecycle: 3/3 PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
