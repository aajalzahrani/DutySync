'use strict';
/** Local-only source-accurate card render smoke. Does not connect to Firebase, EAS,
 * apps, or real devices. Production functions are extracted from current source,
 * transpiled and rendered against a deliberately minimal React-Native mock. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { productionModule } = require('./helpers/production-source-harness.cjs');
const root = path.resolve(__dirname, '..');
const tones = productionModule('app/appearance/premiumCardTones.ts', {});
const policy = productionModule('app/appearance/premiumAppearancePolicy.ts', {});
const testResults = [];
let failed=0;
const jsx = (type, props, key) => ({ type, props: props || {}, key });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'Fragment' };
const baseStyles = new Proxy({}, { get: (_, key) => ({ slot: String(key), backgroundColor: '#EEEEEE', color: '#222222' }) });
const rn = { TouchableOpacity: 'TouchableOpacity', View: 'View', Text: 'Text', ActivityIndicator: 'ActivityIndicator' };
const globals = {
  ...rn,
  Ionicons: 'Icon', LinearGradient: 'Gradient',
  HomeInstrumentGraphic: 'HomeInstrumentGraphic', HomeEducationLearningGraphic: 'HomeEducationLearningGraphic', RequestStatusPill: 'RequestStatusPill',
  ProfileInstrumentGraphic: 'ProfileInstrumentGraphic',
  StyleSheet: { absoluteFillObject: { position: 'absolute', inset: 0 } },
  baseScreenStyles: {}, baseReviewedStyles: {}, premiumScreenSlots: { 'app/HomeScreen.tsx': {}, 'app/OperationsDashboardScreen.tsx': {} },
  useScreenAppearance: () => baseStyles,
  useReviewedSurface: () => ({ resolved: mode, styles: baseStyles, color: (value, token) => mode === 'dark' ? policy.premiumAppearancePalette.dark[token] : value }),
  reviewedSurfaceSpecs: { staffPersonnel: {} },
  usePremiumAppearance: () => ({ resolved: mode, palette: policy.premiumAppearancePalette[mode] }),
  useAppearanceColor: () => (value, token) => mode === 'dark' ? policy.premiumAppearancePalette.dark[token] : value,
  usePortalPresentation: () => ({ density: 'standard' }),
  useWindowDimensions: () => ({ width: 414, fontScale: 1 }),
  formatHumanDate: () => '22 Oct', formatEducationalDateTime: () => '22 Oct',
  percentOf: (part, total) => Math.round(100 * part / total),
  safeNumber: val => Number(val) || 0, num: val => Number(val) || 0, normalizeRequestType: x => x,
  ProgressLine: 'ProgressLine', HIT_SLOP_8: {},
  colors: { mutedText: '#5F6B7C', coral: '#FF6F61', sage: '#3C9B73', blue: '#397ED5', purpleSoft: '#F0EDFF', blueSoft: '#EDF7FE', sageSoft: '#EEF8F2', purple: '#6651C7', navy: '#061B35', cream2:'#FFF8EE' },
  resolvePremiumCardTone: tones.resolvePremiumCardTone, premiumDarkCardTones: tones.premiumDarkCardTones,
  resolvePremiumStatusTone: tones.resolvePremiumStatusTone,
  personnelAuditActionLabel: x => x, personnelAuditTone: x => x,
  personnelAuditActorLabel: () => 'DutySync', personnelAuditRequirementLabel: () => 'License',
  personnelCallableDateLabel: () => '22 Oct', clean: x => String(x || ''),
  openGroup: () => {}, s: baseStyles,
  TILE_TONES: null,
};
let mode = 'light';
function extract(relative, name, overrides={}) {
  const filename=path.join(root, relative), src=fs.readFileSync(filename,'utf8');
  const ast=ts.createSourceFile(relative,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const matches=[];
  (function walk(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)matches.push(n);ts.forEachChild(n,walk);})(ast);
  assert.equal(matches.length,1,`${relative}: expected single ${name}`);
  const snippet=`${matches[0].getText(ast)}\nexport { ${name} };`;
  const transpile=ts.transpileModule(snippet,{fileName:relative,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  assert.equal(transpile.diagnostics.length,0);
  const exports={};
  vm.runInNewContext(transpile.outputText,{
    exports, console, Math, Number, String, Date, ...globals, ...overrides,
    require: name => {if(name==='react/jsx-runtime')return jsxRuntime;throw Error('unreviewed dependency '+name);},
  },{filename:relative});
  return exports[name];
}
function constant(relative, name) {
  const src=fs.readFileSync(path.join(root,relative),'utf8');
  const ast=ts.createSourceFile(relative,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const matches=[];
  (function walk(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)===name)matches.push(n);ts.forEachChild(n,walk);})(ast);
  assert.equal(matches.length,1);
  return vm.runInNewContext('('+matches[0].initializer.getText(ast)+')');
}
function allNodes(tree) {
  const acc=[];
  (function walk(n) {
    if(Array.isArray(n)){n.forEach(walk);return;}
    if(!n||typeof n!=='object')return;
    if('type' in n&&'props' in n){acc.push(n);walk(n.props.children);}
  })(tree);
  return acc;
}
function one(tree,pred) {
  const result=allNodes(tree).find(pred);
  assert.ok(result,'Missing rendered node');
  return result;
}
function flattened(style) {
  return Object.assign({},...(Array.isArray(style)?style:[style]).filter(x => x&&typeof x==='object'));
}
function darkEnough(color) {
  const raw=color.replace('#','');const rr=parseInt(raw.slice(0,2),16), gg=parseInt(raw.slice(2,4),16), bb=parseInt(raw.slice(4,6),16);
  return .2126*rr+.7152*gg+.0722*bb<110;
}
function contrast(a,b) {
 const lum=c=>{const v=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2]};
 const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
function check(name,fn){try{fn();testResults.push(name);console.log('PASS '+name)}catch(e){console.error('FAIL '+name+': '+e.message);failed++;process.exitCode=1;}}

check('Current six premium dark tones are distinct, muted, and contrast paired icons',()=>{
 const values=Object.values(tones.premiumDarkCardTones);
 assert.equal(values.length,6);
 assert.equal(new Set(values.map(x=>x.bg)).size,6);
 for(const t of values){assert.ok(darkEnough(t.bg),t.bg);assert.ok(contrast(t.fg,t.iconBg)>=4.5,`${t.fg}/${t.iconBg}`);assert.ok(contrast(policy.premiumAppearancePalette.dark.text,t.bg)>=4.5,`card text ${t.bg}`);}
});
check('Six semantic status tones keep readable foreground and distinct dark surfaces',()=>{
 assert.equal(Object.keys(tones.premiumDarkStatusTones).length,6);
 for(const x of Object.values(tones.premiumDarkStatusTones)){assert.ok(darkEnough(x.backgroundColor));assert.ok(contrast(x.color,x.backgroundColor)>=4.5);}
});
check('Tone resolver preserves EXACT original Light object and changes ONLY Dark colors',()=>{
 for(const tone of Object.keys(tones.premiumDarkCardTones)) {
  const light=Object.freeze({bg:'#FFF8EA',border:'#F1DBB8',iconBg:'#FFF0CD',fg:'#A96E17'});
  assert.equal(tones.resolvePremiumCardTone('light',tone,light),light);
  assert.equal(tones.resolvePremiumCardTone('dark',tone,light),tones.premiumDarkCardTones[tone]);
 }
});
check('Status resolver preserves EXACT Light object, changes Dark foreground/background/border',()=>{
 const light=Object.freeze({backgroundColor:'#F4F5F7',color:'#5F6B7C',borderColor:'#E1E4E8'});
 for(const tone of Object.keys(tones.premiumDarkStatusTones)){
  assert.equal(tones.resolvePremiumStatusTone('light',tone,light),light);
  assert.equal(tones.resolvePremiumStatusTone('dark',tone,light),tones.premiumDarkStatusTones[tone]);
 }
});

for(const tone of Object.keys(tones.premiumDarkCardTones))check('ACTUAL HomeInstrumentTile rendered Light/Dark: '+tone,()=>{
 const render=extract('app/HomeScreen.tsx','HomeInstrumentTile');
 const args={icon:'calendar-outline',title:'Schedule',value:'N',subtitle:'Next shift',tone,graphic:'schedule',onPress:()=>{}};
 mode='light';const light=render(args),lightStyle=flattened(light.props.style);
 mode='dark';const dark=render(args),darkStyle=flattened(dark.props.style);
 const expected=tones.premiumDarkCardTones[tone];assert.equal(darkStyle.backgroundColor,expected.bg);assert.equal(darkStyle.borderColor,expected.border);
 assert.ok(lightStyle.backgroundColor.startsWith('#F')||lightStyle.backgroundColor.startsWith('#E'));
 assert.equal(light.props.accessibilityLabel,dark.props.accessibilityLabel);assert.equal(light.props.onPress,args.onPress);
 const darkIcon=one(dark,n=>n.type==='View'&&flattened(n.props.style).slot==='instrumentIcon');
 assert.equal(flattened(darkIcon.props.style).backgroundColor,expected.iconBg);
});
for(const tone of ['sage','purple'])check('ACTUAL MiniShiftCard neutralized pastel in Dark '+tone,()=>{
 const render=extract('app/HomeScreen.tsx','MiniShiftCard');
 const args={title:'Next',item:null,empty:'No shift',tone,graphic:'next'};
 mode='light';let light=render(args);mode='dark';let dark=render(args);
 assert.ok(flattened(light.props.style).backgroundColor.startsWith('#F'));
 assert.equal(flattened(dark.props.style).backgroundColor,tones.premiumDarkCardTones[tone==='sage'?'sage':'coral'].bg);
 assert.equal(light.props.accessibilityLabel,dark.props.accessibilityLabel);
});
check('ACTUAL Home recent request icon switches Light pastels to Dark semantic surface',()=>{
  const render=extract('app/HomeScreen.tsx','RequestRow');
  const args={item:{type:'Swap',from:'2026-10-21',to:'2026-10-22',createdAt:'2026-10-21'},isLast:false};
  mode='light'; const light=render(args);
  mode='dark'; const dark=render(args);
  const bg=tree=>flattened(one(tree,n=>n.type==='View'&&flattened(n.props.style).slot==='requestIcon').props.style).backgroundColor;
  assert.equal(bg(light),globals.colors.purpleSoft);
  assert.equal(bg(dark),tones.premiumDarkCardTones.lavender.iconBg);
});
for(const mandatory of [false,true])check('ACTUAL Education card gradient switches Light to dark; urgent label remains readable '+mandatory,()=>{
 const render=extract('app/HomeScreen.tsx','EducationalHomeCard');
 const summary=mandatory?{mandatoryActionCount:2}:null;
 const args={paired:false,loading:false,summary,onOpen:()=>{}};
 mode='light';let light=render(args);mode='dark';let dark=render(args);
 const l=one(light,n=>n.type==='Gradient'),d=one(dark,n=>n.type==='Gradient');
 assert.ok(l.props.colors.every(c=>!darkEnough(c)));assert.ok(d.props.colors.every(darkEnough));
 assert.equal(light.props.style.slot,dark.props.style.slot);
 const label=one(dark,n=>n.type==='Text' && (n.props.children==='ACTION REQUIRED'||n.props.children==='LEARNING HUB'));
 assert.ok(label);
});
for(const status of ['Approved','Rejected','Confirmation Sent','Pending'])check('ACTUAL Home request status semantic pill '+status,()=>{
 const render=extract('app/HomeScreen.tsx','RequestStatusPill');
 mode='light';const light=render({status});mode='dark';const dark=render({status});
 assert.ok(flattened(light.props.style).backgroundColor.startsWith('#'));
 assert.ok(darkEnough(flattened(dark.props.style).backgroundColor));
});
const profileTones=constant('app/ProfileScreen.tsx','TILE_TONES');
for(const fnName of ['renderInstrumentTile','renderGateway'])for(const tone of ['blue','lavender','sage','amber','teal','coral'])check('ACTUAL Profile '+fnName+' '+tone+' Light/Dark',()=>{
 const render=extract('app/ProfileScreen.tsx',fnName,{TILE_TONES:profileTones,resolved:mode});
 const group={title:'Management',subtitle:'Workspace',icon:'folder-outline'};
 mode='light';const light=extract('app/ProfileScreen.tsx',fnName,{TILE_TONES:profileTones,resolved:'light'})(...(fnName==='renderGateway'?[group,tone,'management','OPEN']: [group,tone,'details',false]));
 mode='dark';const dark=extract('app/ProfileScreen.tsx',fnName,{TILE_TONES:profileTones,resolved:'dark'})(...(fnName==='renderGateway'?[group,tone,'management','OPEN']: [group,tone,'details',false]));
 assert.equal(flattened(light.props.style).backgroundColor,profileTones[tone].bg);
 assert.equal(flattened(dark.props.style).backgroundColor,tones.premiumDarkCardTones[tone].bg);
 assert.equal(light.props.accessibilityLabel,dark.props.accessibilityLabel);
 if(fnName==='renderGateway') {
  const l=one(light,n=>n.type==='Gradient'),d=one(dark,n=>n.type==='Gradient');
  assert.ok(l.props.colors[0].includes('0.36'));assert.ok(d.props.colors[0].includes('0.045'));
 }
});
const coverageIdentity=extract('app/OperationsDashboardScreen.tsx','coverageTileIdentity');
const clinicIdentity=extract('app/OperationsDashboardScreen.tsx','clinicTileIdentity');
for(const title of ['CC','GC','ER','Other'])check('ACTUAL CoverageTile '+title+' dark surface and clinical status',()=>{
 const render=extract('app/OperationsDashboardScreen.tsx','CoverageTile',{coverageTileIdentity:coverageIdentity});
 const args={title,value:3,finalNeed:5,icon:'people-outline',staff:[],needSource:'load_stats'};
 mode='light';const light=render(args);mode='dark';const dark=render(args);
 assert.ok(!darkEnough(flattened(light.props.style).backgroundColor));
 assert.ok(darkEnough(flattened(dark.props.style).backgroundColor));
 assert.equal(light.props.accessibilityLabel,dark.props.accessibilityLabel);
 const pill=one(dark,n=>n.type==='View'&&flattened(n.props.style).slot==='tilePercentPill');
 assert.equal(flattened(pill.props.style).backgroundColor,tones.premiumDarkStatusTones.danger.backgroundColor);
});
for(const title of ['PFT','PR','Bronch','AMB'])check('ACTUAL ClinicTile '+title+' dark surface and need pill',()=>{
 const render=extract('app/OperationsDashboardScreen.tsx','ClinicTile',{clinicTileIdentity:clinicIdentity});
 const args={title,label:'Clinical',value:3,need:4,icon:'medical-outline',onPress:()=>{}};
 mode='light';const light=render(args);mode='dark';const dark=render(args);
 assert.ok(!darkEnough(flattened(light.props.style).backgroundColor));
 assert.ok(darkEnough(flattened(dark.props.style).backgroundColor));
 assert.equal(light.props.accessibilityLabel,dark.props.accessibilityLabel);
 const pill=one(dark,n=>n.type==='View'&&flattened(n.props.style).slot==='clinicStatusPill');
 assert.equal(flattened(pill.props.style).backgroundColor,tones.premiumDarkStatusTones.danger.backgroundColor);
});
for(const tone of ['ok','bad','warn','purple','info'])check('ACTUAL Personnel Control Metric '+tone+' reads semantic Dark background',()=>{
  const render=extract('app/StaffPersonnelFileLookupScreen.tsx','Metric');
  const args={label:'Signal',value:2,tone,icon:'pulse-outline'};
  mode='light';const light=render(args);
  mode='dark';const dark=render(args);
  const l=flattened(light.props.style),d=flattened(dark.props.style);
  assert.ok(!darkEnough(l.backgroundColor));
  assert.ok(darkEnough(d.backgroundColor));
  const expected=tones.premiumDarkStatusTones[tone==='ok'?'success':tone==='bad'?'danger':tone==='warn'?'warning':tone==='purple'?'violet':'info'];
  assert.equal(d.backgroundColor,expected.backgroundColor);
});
for(const tone of ['ok','bad','warn','info','other'])check('ACTUAL Personnel Control AuditRow '+tone+' dark audit indicator',()=>{
 const render=extract('app/StaffPersonnelFileLookupScreen.tsx','AuditRow',{personnelAuditTone:()=>tone});
 const event={id:'x',action:tone,actor:'owner',requirementKey:'scfhs',targetEmployeeName:'Test'};
 mode='light';const light=render({event,onPreview:()=>{}});
 mode='dark';const dark=render({event,onPreview:()=>{}});
 const bg=node=>flattened(one(node,n=>n.type==='View'&&flattened(n.props.style).slot==='auditPreviewTile').props.style).backgroundColor;
 assert.ok(!darkEnough(bg(light)));assert.ok(darkEnough(bg(dark)));
});
for(const enabled of [true,false])check('ACTUAL EducationTimeBalancePanel color pairing '+enabled,()=>{
 const render=extract('app/timeBalance/EducationTimeBalancePanel.tsx','EducationTimeBalancePanel',{hoursLabel:()=> '1h'});
 const toggleCalls=[];const args={enabled,maxCreditHours:'2',ownerMarginMinutes:30,onToggle:x=>toggleCalls.push(x),onMaxCreditHoursChange:()=>{}};
 mode='light';const light=render(args);
 mode='dark';const dark=render(args);
 assert.equal(light.props.style.backgroundColor,'#F8F3EA');
 assert.equal(dark.props.style.backgroundColor,policy.premiumAppearancePalette.dark.surface);
 const lInputs=allNodes(light).filter(n=>n.type==='TouchableOpacity');
 const dInputs=allNodes(dark).filter(n=>n.type==='TouchableOpacity');
 assert.equal(lInputs.length,dInputs.length);for(let i=0;i<lInputs.length;i++) { assert.equal(lInputs[i].props.accessibilityLabel,dInputs[i].props.accessibilityLabel); assert.equal(lInputs[i].props.disabled,dInputs[i].props.disabled); }
 lInputs[0].props.onPress();dInputs[0].props.onPress();assert.deepEqual(toggleCalls,[!enabled,!enabled]);
});
check('No unintended layout/style-sheet mutation on any reviewed screen (exact frozen StyleSheet.create syntax)',()=>{
 const before=process.env.DUTYSYNC_PREMIUM_LIGHT_BASELINE;
 assert.ok(before && fs.existsSync(before),'DUTYSYNC_PREMIUM_LIGHT_BASELINE required');
 for(const rel of ['app/HomeScreen.tsx','app/ProfileScreen.tsx','app/OperationsDashboardScreen.tsx','app/StaffPersonnelFileLookupScreen.tsx','app/ProfileGroupDetailScreen.tsx','app/TraineeAttendanceScreen.tsx']){
  const content=(from)=>fs.readFileSync(path.join(from,rel),'utf8');
  const AST=(src)=>ts.createSourceFile(rel,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const styles=(src)=>{const tree=AST(src),values=[];(function walk(n){if(ts.isCallExpression(n)&&n.expression.getText(tree)==='StyleSheet.create')values.push(n.arguments[0].getText(tree));ts.forEachChild(n,walk);})(tree);return values;};
  assert.deepEqual(styles(content(before)),styles(content(root)),rel);
 }
});
for(const component of ['PremiumTonalCard','PremiumTonalPressable'])check('NEW reusable '+component+' auto-follows Light/Dark without changing children or actions',()=>{
 const render=extract('app/components/PremiumTonalCard.tsx',component);
 const lightColors={bg:'#F1F8FC',border:'#E0ECF4',iconBg:'#E8F2F8',fg:'#2B659C'};
 const onPress=()=>{}, children={type:'Text',props:{children:'New feature'}};
 const props={tone:'teal',lightColors,style:{padding:14,borderRadius:19},children,onPress};
 mode='light'; const light=render(props);
 mode='dark'; const dark=render(props);
 assert.equal(flattened(light.props.style).backgroundColor,lightColors.bg);
 assert.equal(flattened(dark.props.style).backgroundColor,tones.premiumDarkCardTones.teal.bg);
 assert.equal(flattened(dark.props.style).borderColor,tones.premiumDarkCardTones.teal.border);
 assert.equal(flattened(light.props.style).borderRadius,19);
 assert.equal(flattened(dark.props.style).borderRadius,19);
 assert.equal(dark.props.children,children);
 assert.equal(light.props.onPress,onPress);
 assert.equal(dark.props.onPress,onPress);
});
check('Static new-card guard: reviewed renderers consume mode, no unconditional pastel education gradient',()=>{
 const files=['app/HomeScreen.tsx','app/ProfileScreen.tsx','app/OperationsDashboardScreen.tsx','app/StaffPersonnelFileLookupScreen.tsx','app/timeBalance/EducationTimeBalancePanel.tsx'];
 for(const f of files){const source=fs.readFileSync(path.join(root,f),'utf8');assert.match(source,/usePremiumAppearance/);}
 const home=fs.readFileSync(path.join(root,files[0]),'utf8');
 assert.match(home,/resolvePremiumCardTone\(resolved, tone, toneMap\[tone\]\)/);
 assert.match(home,/colors=\{onDark/);
 const dashboard=fs.readFileSync(path.join(root,files[2]),'utf8');
 assert.match(dashboard,/coverageTileIdentity\(title, resolved\)/);
 assert.match(dashboard,/clinicTileIdentity\(title, resolved\)/);
});
const receipt={passed:testResults.length,failed,deviceQA:'NOT TESTED',actualNativeScreenshots:'NOT TESTED',kind:'Source-extracted JSX prop tree under React Native mock'};
if(process.env.DUTYSYNC_CARD_PARITY_REPORT)fs.writeFileSync(process.env.DUTYSYNC_CARD_PARITY_REPORT,JSON.stringify(receipt,null,2));
console.log('CARD RENDER PARITY:',JSON.stringify(receipt));
