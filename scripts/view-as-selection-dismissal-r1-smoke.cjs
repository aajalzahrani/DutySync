'use strict';
// Offline React Native interaction harness. Executes the actual reviewed
// ViewAsSheet.tsx through TypeScript transpilation with UI/session mocks.
// No Firebase, app launch, account records, or production writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const ROOT = path.resolve(__dirname, '..');
const FILE = 'app/viewAs/ViewAsSheet.tsx';
const source = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
let passed = 0;
function check(name, cb) { cb(); passed++; console.log('PASS ' + name); }
function harness(platform) {
  const slots = new Map();
  let current = '';
  let cursor = 0;
  let effects = [];
  let visible = true;
  let lastTree = null;
  const frames = new Map();
  let nextFrame = 1;
  const timers = new Map();
  let nextTimer = 1;
  let keyboardDismissals = 0;
  const started = { employee: 0, role: 0 };
  const alerts = [];
  let closeCount = 0;
  const employees = [
    { employeeDocumentId: 'doc-good', employeeId: '2002', fullName: 'Eligible Employee', role: 'employee', isActive: true },
    { employeeDocumentId: 'doc-closed', employeeId: '3003', fullName: 'Inactive Employee', role: 'employee', isActive: false },
    { employeeDocumentId: 'doc-no-id', employeeId: '', fullName: 'Missing Identifier', role: 'employee', isActive: true },
  ];
  function useSlot(init) {
    const key = current;
    const index = cursor++;
    if (!slots.has(key)) slots.set(key, []);
    const data = slots.get(key);
    if (!(index in data)) data[index] = typeof init === 'function' ? init() : init;
    return {data,index};
  }
  function sameDeps(a,b) { return a && b && a.length===b.length && a.every((v,i)=>Object.is(v,b[i])); }
  const react = {
    createElement: (type, props, ...children) => ({type,props:{...(props||{}), children}}),
    useRef: (v) => {const {data,index}=useSlot(null);return data[index]||(data[index]={current:v});},
    useState: (initial) => {const {data,index}=useSlot(initial);return [data[index],(next)=>{data[index]=typeof next==='function'?next(data[index]):next;}];},
    useCallback: (fn,deps) => {const {data,index}=useSlot(null);const obj=data[index];if(!obj||!sameDeps(obj.deps,deps))data[index]={fn,deps};return data[index].fn;},
    useMemo: (fn,deps) => {const {data,index}=useSlot(null);const obj=data[index];if(!obj||!sameDeps(obj.deps,deps))data[index]={value:fn(),deps};return data[index].value;},
    useEffect: (fn,deps) => {
      const {data,index}=useSlot(null);
      const obj=data[index];
      if (!obj || !sameDeps(obj.deps,deps)) {
        if(obj && obj.cleanup) obj.cleanup();
        data[index]={deps,cleanup:null};
        effects.push(()=>{data[index].cleanup = fn()||null;});
      }
    },
  };
  const session = {
    startViewAsEmployee(target) {
      assert.equal(target.employeeDocumentId, 'doc-good');
      assert.equal(target.employeeId, '2002');
      started.employee++;
      return {ok:true};
    },
    startViewAsRole(role) {assert.equal(role,'employee');started.role++;return {ok:true};},
  };
  const colors = {cream:'#fff',mutedText:'#aaa',coral:'#f00',red:'#f00',navy:'#000',text:'#000'};
  const deps = {
    react, '../appearance/reviewedSurfaceAppearance': {useReviewedSurface: (styles)=>({styles,resolved:'light',color:v=>v})},
    '../appearance/reviewedSurfaceSpecs':{reviewedSurfaceSpecs:{viewAs:{}}},
    '../components/AppearanceTextInput':{TextInput:'TextInput'},
    'react-native':{
      ActivityIndicator:'ActivityIndicator',Alert:{alert:(...args)=>alerts.push(args)},InteractionManager:{runAfterInteractions:fn=>{fn();return{cancel(){}}}},
      Keyboard:{dismiss:()=>{keyboardDismissals++;}},KeyboardAvoidingView:'KeyboardAvoidingView',Modal:'Modal',Platform:{OS:platform},Pressable:'Pressable',ScrollView:'ScrollView',
      StyleSheet:{create:x=>x,absoluteFillObject:{}},Text:'Text',TouchableOpacity:'TouchableOpacity',View:'View',
    },
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({bottom:0})},
    '../icons/DutySyncIonicons':{__esModule:true,default:'Icon'},
    '../components/AdaptiveGrid':{__esModule:true,default:'AdaptiveGrid'},
    '../DutySyncUI':{getInitials:x=>String(x).slice(0,2)},
    '../employeeAccess':{
      evaluateEffectiveEmployeeAccess:e=>({allowed:e.isActive!==false,reason:e.isActive===false?'manual_disabled':'legacy_allowed'}),
      getEmployeeSourceView:e=>({effectiveFullName:e.fullName,effectiveEmail:'',staffSourceActive:false,orienteeSourceActive:false,orienteeSourceNotStarted:false,hasStaffSource:false,hasOrienteeSource:false,accessStatus:e.isActive===false?'Manually Disabled':'Active'}),
    },
    '../employeeAuthorityService':{loadViewAsEmployeeDirectory:()=>Promise.resolve([...employees])},
    '../theme':{colors,shadow:{soft:{}}},
    '../session/AppSessionContext':{useAppSession:()=>session},
    './viewAsSelectionPolicy':{resolveViewAsEmployeeSelection:e=>e.employeeId?{documentId:e.employeeDocumentId,employeeId:e.employeeId}:null},
  };
  const compiled = ts.transpileModule(source,{fileName:FILE,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
  assert.equal((compiled.diagnostics||[]).length,0);
  const module = {exports:{}};
  vm.runInNewContext(compiled.outputText,{
    module,exports:module.exports,require:name=>{
      assert.ok(Object.hasOwn(deps,name),'Unexpected source dependency '+name);
      return deps[name];
    },console,setTimeout:(fn,ms)=>{assert.equal(ms,350);const id=nextTimer++;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{const id=nextFrame++;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),
  },{filename:FILE,timeout:1500});
  const Sheet = module.exports.default;
  function render() {
    effects=[];
    function renderNode(node) {
      if(Array.isArray(node))return node.map(renderNode);
      if(node==null||typeof node!=='object')return node;
      if(typeof node.type === 'function') {
        const previous = current; const prevCursor=cursor;
        current = node.type.name || 'anonymous';cursor=0;
        const result = node.type(node.props);
        current=previous;cursor=prevCursor;
        return renderNode(result);
      }
      return {...node,props:{...node.props,children:renderNode(node.props.children)}};
    }
    current=Sheet.name;cursor=0;
    lastTree=renderNode(Sheet({visible,onClose:()=>{visible=false;closeCount++;}}));
    current='';cursor=0;
    for(const effect of effects)effect();
    return lastTree;
  }
  function visit(node,predicate,found=[]) {
    if(Array.isArray(node)){for(const n of node)visit(n,predicate,found);return found;}
    if(!node||typeof node!=='object')return found;
    if(predicate(node))found.push(node);
    visit(node.props?.children,predicate,found);
    return found;
  }
  function findButton(label) {
    const hits=visit(lastTree,n=>n.type==='TouchableOpacity'&&String(n.props?.accessibilityLabel||'').includes(label));
    assert.equal(hits.length,1,'Expected exactly one button for '+label);
    return hits[0];
  }
  function findModal() {const hits=visit(lastTree,n=>n.type==='Modal');assert.equal(hits.length,1);return hits[0];}
  function setSearch(query) {
    const fields=visit(lastTree,n=>n.type==='TextInput'&&n.props?.accessibilityLabel==='Search all employee records for View As');
    assert.equal(fields.length,1);
    fields[0].props.onChangeText(query);
    render();
  }
  function flushFrame() {const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn());}
  function flushCloseDelay() {const callbacks=[...timers.values()];timers.clear();callbacks.forEach(fn=>fn());}
  return {render,findButton,findModal,setSearch,flushFrame,flushCloseDelay,started,alerts,get keyboardDismissals(){return keyboardDismissals;},get closeCount(){return closeCount;},get visible(){return visible;}};
}
async function main() {
  for(const platform of ['ios','android']) {
    const h = harness(platform);
    h.render();
    await Promise.resolve();await Promise.resolve();
    h.render();
    h.setSearch('Employee');
    const blocked = h.findButton('Inactive Employee');
    check(platform+' inactive row is interactive but still cannot activate',()=>{
      assert.equal(blocked.props.disabled,undefined);
      blocked.props.onPress();
      assert.equal(h.started.employee,0);
      assert.equal(h.visible,true);
    });
    h.render();
    check(platform+' inactive row renders an explanation',()=>{
      const tree=h.findModal();
      const text=JSON.stringify(tree);
      assert.match(text,/Cannot preview this employee: Manually Disabled/);
    });
    h.setSearch('Missing Identifier');
    h.findButton('Missing Identifier').props.onPress();
    h.render();
    check(platform+' missing personnel ID remains blocked',()=>{
      assert.equal(h.started.employee,0);
      assert.equal(h.visible,true);
      assert.match(JSON.stringify(h.findModal()),/missing or conflicting employee ID/);
    });
    h.setSearch('Eligible Employee');
    h.findButton('Eligible Employee').props.onPress();
    check(platform+' preview does not start before native picker closes',()=>{
      assert.equal(h.started.employee,0);
      assert.equal(h.closeCount,1);
      assert.equal(h.keyboardDismissals,1);
      h.render();
      assert.equal(h.findModal().props.visible,false);
    });
    if(platform==='ios') {
      h.findModal().props.onDismiss();
      check('iOS onDismiss activates once',()=>assert.equal(h.started.employee,1));
      h.findModal().props.onDismiss();
      check('iOS repeated onDismiss cannot activate twice',()=>assert.equal(h.started.employee,1));
    } else {
      check('Android waits for native fade-out before frames',()=>assert.equal(h.started.employee,0));
      h.flushCloseDelay();
      h.flushFrame();
      check('Android first frame cannot activate preview',()=>assert.equal(h.started.employee,0));
      h.flushFrame();
      check('Android second frame commits once',()=>assert.equal(h.started.employee,1));
    }
  }
  const role = harness('ios');role.render();role.findButton('View as Employee').props.onPress();
  check('Role preview also waits for native dismissal',()=>{assert.equal(role.started.role,0);role.render();assert.equal(role.findModal().props.visible,false);});
  role.findModal().props.onDismiss();
  check('Role preview activates only after dismissal',()=>assert.equal(role.started.role,1));
  console.log(`VIEW-AS SELECTION/DISMISSAL OFFLINE ${passed}/${passed} PASS; REAL DEVICE QA NOT TESTED`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
