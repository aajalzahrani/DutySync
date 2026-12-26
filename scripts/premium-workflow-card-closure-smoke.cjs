'use strict';
/** Real DutySync source semantic-card test, offline. Does not call Firebase/EAS.
 * Resolves the actual shipped display helper and the affected component source.
 * No device screenshot is synthesized or claimed here. */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');
const project = path.resolve(process.argv[2] || process.cwd());
const tsPath = path.join(project, 'node_modules', 'typescript');
assert.ok(fs.existsSync(tsPath), 'Project-local TypeScript is required');
const ts = require(tsPath);
let passed = 0;
const test = (label, cb) => { cb(); passed++; console.log('PASS ' + label); };
const source = rel => fs.readFileSync(path.join(project, ...rel.split('/')), 'utf8');
const compile = (str, file) => ts.transpileModule(str, {
  fileName:file, reportDiagnostics:true,
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React},
});
const modules = new Map();
function loadPure(rel) {
  const file = path.join(project, ...rel.split('/'));
  if (modules.has(file)) return modules.get(file).exports;
  const result = compile(fs.readFileSync(file,'utf8'), file);
  assert.equal(result.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error).length,0,'syntax diagnostics '+rel);
  const mod = new Module(file,module);
  modules.set(file,mod);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  mod.require = spec => {
    if (spec === 'react') return { useMemo: fn => fn() };
    if (spec.endsWith('PremiumAppearanceContext')) return { usePremiumAppearance:()=>({}) };
    if (spec.startsWith('.')) {
      const resolved=path.resolve(path.dirname(file),spec+'.ts');
      if (fs.existsSync(resolved)) return loadPure(path.relative(project,resolved).split(path.sep).join('/'));
    }
    return require(spec);
  };
  mod._compile(result.outputText,file);
  return mod.exports;
}
function functionFromSource(rel,name,dependencies) {
  const file=path.join(project, ...rel.split('/'));
  const ast=ts.createSourceFile(file, source(rel), ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const decl=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
  assert.ok(decl, `Missing source function ${name}`);
  const keys=Object.keys(dependencies),values=Object.values(dependencies);
  const js=compile(decl.getText(ast),file).outputText;
  return new Function(...keys,js+`\nreturn ${name};`)(...values);
}
function luminance(hex) {
  const match=String(hex).match(/^#([\dA-F]{6})$/i);
  assert.ok(match, 'Expected opaque solid hex foreground/background: '+hex);
  const parts=[0,2,4].map(n=>parseInt(match[1].slice(n,n+2),16)/255);
  const [r,g,b]=parts.map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
function contrast(a,b) { const l=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(l[0]+.05)/(l[1]+.05); }
const {resolvePremiumWorkflowTone}=loadPure('app/appearance/premiumWorkflowTones.ts');
const {premiumDarkStatusTones,premiumDarkCardTones}=loadPure('app/appearance/premiumCardTones.ts');
const {premiumAppearancePalette}=loadPure('app/appearance/premiumAppearancePolicy.ts');
const statuses=['neutral','success','danger','warning','info','violet'];
for (const status of statuses) {
  const light={bg:'#FFF5E6',fg:'#9A5A00',iconBg:'#EEF4FF',border:'rgba(154,90,0,0.15)'};
  test(status+' preserves exact Light background/foreground/icon/border',()=>{
    assert.deepEqual(resolvePremiumWorkflowTone('light',status,light),light);
  });
  test(status+' uses curated Dark colors and AA status/icon contrast',()=>{
    const actual=resolvePremiumWorkflowTone('dark',status,light);
    assert.equal(actual.bg,premiumDarkStatusTones[status].backgroundColor);
    assert.equal(actual.fg,premiumDarkStatusTones[status].color);
    assert.ok(contrast(actual.fg,actual.bg)>=4.5,`${status} text contrast ${contrast(actual.fg,actual.bg).toFixed(2)}`);
    assert.ok(contrast(actual.fg,actual.iconBg)>=4.5,`${status} icon contrast ${contrast(actual.fg,actual.iconBg).toFixed(2)}`);
    assert.ok(Object.values(premiumDarkCardTones).some(t=>t.iconBg===actual.iconBg));
    assert.notEqual(actual.bg,light.bg);
  });
}
const fakeColors={
  white:'#fff',navy:'#061B35',sageSoft:'#E8F6EE',redSoft:'#FFF0EE',blueSoft:'#E7F6FD',
  purpleSoft:'#EEEAFE', amberSoft:'#FFF3DF',purple:'#6651C7',blue:'#1A56DB',cream2:'#F9F5F0',
};
const getBookingStatusMeta=functionFromSource('app/BookingsScreen.tsx','getBookingStatusMeta',{
  colors:fakeColors,resolvePremiumWorkflowTone,
});
for (const [status,role,originalLight,icon] of [
  ['Confirmed','success','#E8F6EE','checkmark-circle-outline'],
  ['Cancelled','danger','#FFF0EE','close-circle-outline'],
  ['Confirmation Sent','warning','#FFF5E6','paper-plane-outline'],
]) {
  test('Booking '+status+' exact Light status and original workflow label',()=>{
    const x=getBookingStatusMeta(status,'light');
    assert.equal(x.soft,originalLight);assert.equal(x.icon,icon);
    assert.equal(x.impact,status==='Confirmed'?'Affects schedule':status==='Cancelled'?'No schedule impact':'Awaiting confirmation');
  });
  test('Booking '+status+' Dark badge, avatar, impact, details share AA tones',()=>{
    const x=getBookingStatusMeta(status,'dark');
    assert.equal(x.soft,premiumDarkStatusTones[role].backgroundColor);
    assert.equal(x.color,premiumDarkStatusTones[role].color);
    assert.equal(x.avatarFg,x.color);
    assert.notEqual(x.avatarBg,originalLight);
    assert.ok(contrast(x.color,x.soft)>=4.5);
    assert.ok(contrast(x.avatarFg,x.avatarBg)>=4.5);
  });
}
const eventColors={amberText:'#915400',redText:'#B9443A',sageText:'#2B7655',mutedText:'#5F6B7C'};
const toneFor=functionFromSource('app/events/components/EventCard.tsx','toneFor',{
  colors:{...fakeColors,sage:'#3C9B73',blueSoft:'#E7F6FD'},eventExperienceColors:eventColors,
  presentationStatusFor:(x)=>x,resolvePremiumWorkflowTone,
});
for (const [status,eventType,action,semantic] of [
  ['open','leave',true,'warning'],['rejected','leave',false,'danger'],['cancelled','leave',false,'danger'],
  ['closed','leave',false,'success'],['open','code_change',false,'violet'],
  ['open','overtime',false,'info'],['open','time_owing',false,'info'],['open','vacation',false,'success'],
]) {
  test(`EventCard ${status}/${eventType} action=${action} dark status + icon`,()=>{
    const x=toneFor({status,eventType},action,'dark');
    assert.equal(x.bg,premiumDarkStatusTones[semantic].backgroundColor);
    assert.equal(x.fg,premiumDarkStatusTones[semantic].color);
    assert.ok(contrast(x.fg,x.bg)>=4.5);
    assert.ok(contrast(x.fg,x.iconBg)>=4.5);
  });
}
// Exercise actual screen resolver (not just token presence); patch must never
// recolor Light, and must map the specific otherwise-light Events surfaces.
const {premiumScreenSlots}=loadPure('app/appearance/premiumScreenSlots.ts');
const {resolveScreenAppearance}=loadPure('app/appearance/premiumScreenAppearance.ts');
for (const [file,key,token] of [
  ['app/EventsScreen.tsx','actionableScope','accentSoft'],
  ['app/EventsScreen.tsx','actionableScopeIcon','accentSoft'],
  ['app/EventsScreen.tsx','timelineEarlierChip','accentSoft'],
  ['app/RequestsScreen.tsx','swapInboxCardMiniLeft','elevated'],
  ['app/RequestsScreen.tsx','swapInboxCardMiniRight','violetSoft'],
  ['app/RequestsScreen.tsx','swapInboxOrbit','elevated'],
  ['app/RequestsScreen.tsx','swapMiniShift','elevated'],
]) {
  test(`${file} / ${key}: effective Dark surface, Light unchanged`,()=>{
    const base={[key]:{backgroundColor:'#FFFFFF',borderColor:'#E4E0F1',width:29}};
    const light=resolveScreenAppearance(base,premiumAppearancePalette.light,'light',premiumScreenSlots[file]);
    const dark=resolveScreenAppearance(base,premiumAppearancePalette.dark,'dark',premiumScreenSlots[file]);
    assert.deepEqual(light,base);
    assert.equal(dark[key].backgroundColor,premiumAppearancePalette.dark[token]);
    assert.equal(dark[key].width,29);
  });
}
const {reviewedSurfaceSpecs}=loadPure('app/appearance/reviewedSurfaceSpecs.ts');
const {resolveReviewedSurface}=loadPure('app/appearance/reviewedSurfaceAppearance.ts');
for (const [key,token] of [['supportingAction','warningSoft'],['supportingCode','violetSoft']]) {
  test(`EventCard ${key}: effective spec in Dark, unchanged Light`,()=>{
    const base={card:{backgroundColor:'#fff'},title:{color:'#10213D'},subtitle:{color:'#5F6B7C'},metaText:{color:'#5F6B7C'},supportingAction:{backgroundColor:'#FFF8E8',height:32},supportingCode:{backgroundColor:'#F7F5FF',height:32}};
    const spec=reviewedSurfaceSpecs.eventCard;
    assert.deepEqual(resolveReviewedSurface(base,spec,premiumAppearancePalette.light,'light'),base);
    assert.equal(resolveReviewedSurface(base,spec,premiumAppearancePalette.dark,'dark')[key].backgroundColor,premiumAppearancePalette.dark[token]);
  });
}
for (const [key,token] of [
  ['eventPillDanger','dangerSoft'],['eventPillInfo','violetSoft'],
  ['decisionApproved','successSoft'],['decisionRejected','dangerSoft'],
]) {
  test(`Educator internal state card ${key}: Dark visual + frozen Light`,()=>{
    const base={[key]:{backgroundColor:'#FFF0EE',paddingHorizontal:7}};
    const light=resolveReviewedSurface(base,{[key]:reviewedSurfaceSpecs.educatorUI[key]},premiumAppearancePalette.light,'light');
    const dark=resolveReviewedSurface(base,{[key]:reviewedSurfaceSpecs.educatorUI[key]},premiumAppearancePalette.dark,'dark');
    assert.deepEqual(light,base);
    assert.equal(dark[key].backgroundColor,premiumAppearancePalette.dark[token]);
    assert.equal(dark[key].paddingHorizontal,7);
  });
}
for (const [key,token] of [['filterChip','surface'],['filterChipOn','selection'],['filterChipTextOn','selectedText']]) {
  test(`Clinical review internal chip ${key}: Dark visual + original Light`,()=>{
    const original={backgroundColor:'#F4F5F8',color:'#FFFFFF',paddingHorizontal:10};
    const base={[key]:original};
    const spec={[key]:reviewedSurfaceSpecs.clinicalWorkspace[key]};
    assert.deepEqual(resolveReviewedSurface(base,spec,premiumAppearancePalette.light,'light'),base);
    const actual=resolveReviewedSurface(base,spec,premiumAppearancePalette.dark,'dark')[key];
    assert.equal(actual[key==='filterChipTextOn'?'color':'backgroundColor'],premiumAppearancePalette.dark[token]);
    assert.equal(actual.paddingHorizontal,10);
  });
}
test('Educator status icon and label use same semantic Dark resolver',()=>{
  const t=source('app/educatorHub/EducatorHubUI.tsx');
  assert.ok(t.includes('const visual = resolvePremiumWorkflowTone(appearance.resolved'));
  assert.ok(t.includes('color={visual.fg}'));
  assert.ok(t.includes('backgroundColor:visual.bg'));
});
// Validate all modified executable TSX/TS syntactically, find the live slots
// and guard against late Light overrides re-entering the reviewed JSX.
const checkedFiles=[
  'app/EventsScreen.tsx','app/BookingsScreen.tsx','app/RequestsScreen.tsx',
  'app/RequestDetailsScreen.tsx','app/NewRequestScreen.tsx','app/SwapRequestScreen.tsx',
  'app/events/components/EventCard.tsx','app/appearance/premiumWorkflowTones.ts',
  'app/appearance/premiumScreenSlots.ts','app/appearance/reviewedSurfaceSpecs.ts',
  'app/educatorHub/EducatorHubUI.tsx',
];
for(const file of checkedFiles) {
  test(`TypeScript JSX parser: ${file}`,()=>{
    const ast=ts.createSourceFile(file,source(file),ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    assert.equal(ast.parseDiagnostics.length,0,file+' syntax errors');
  });
}
const body=(rel,fn)=>{
  const ast=ts.createSourceFile(rel,source(rel),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const node=ast.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===fn);
  assert.ok(node,`${rel} missing component ${fn}`);
  return node.getText(ast);
};
for (const [rel,fn,need] of [
  ['app/BookingsScreen.tsx','BookingCard','getBookingStatusMeta(status, resolved)'],
  ['app/BookingsScreen.tsx','BookingStatusBadge','getBookingStatusMeta(status, resolved)'],
  ['app/BookingsScreen.tsx','BookingDetailsModal','getBookingStatusMeta(status, resolved)'],
  ['app/BookingsScreen.tsx','ActionButton',"resolved === 'dark'"],
  ['app/RequestsScreen.tsx','RequestTypeTile','resolvePremiumWorkflowTone(resolved'],
  ['app/RequestsScreen.tsx','SwapCommandCard','const statusVisual = resolvePremiumWorkflowTone(resolved'],
  ['app/RequestsScreen.tsx','SwapMicroBadge','resolvePremiumWorkflowTone(resolved'],
  ['app/RequestsScreen.tsx','SwapQuickViewTile','resolvePremiumWorkflowTone(resolved'],
  ['app/RequestsScreen.tsx','LinkedCommandCanvas','resolvePremiumWorkflowTone(resolved'],
  ['app/RequestsScreen.tsx','RequestCard','resolvePremiumWorkflowTone(resolved'],
  ['app/RequestDetailsScreen.tsx','MetricTile','resolvePremiumWorkflowTone(appearance.resolved'],
  ['app/RequestDetailsScreen.tsx','DecisionGlyph','resolvePremiumWorkflowTone(appearance.resolved'],
  ['app/RequestDetailsScreen.tsx','RangeStrip','resolvePremiumWorkflowTone(appearance.resolved'],
  ['app/NewRequestScreen.tsx','CompactFact','resolvePremiumWorkflowTone(appearance.resolved'],
  ['app/NewRequestScreen.tsx','OperationalRangeStrip',"appearance.color(colors.coralSoft, 'accentSoft')"],
]) {
  test(`Effective JSX source uses mode: ${rel}/${fn}`,()=>assert.ok(body(rel,fn).includes(need)));
}
for(const [rel,needle] of [
  ['app/SwapRequestScreen.tsx',"appearanceColor(colors.sageSoft, \"successSoft\")"],
  ['app/NewRequestScreen.tsx',"appearance.color(requestExperienceColors.sageText, 'success')"],
]) test('Reviewed inner-state surface: '+rel,()=>assert.ok(source(rel).includes(needle)));
// Full stylesheet AST hashes lock all original Light shapes/geometry and color
// literals, not only the palette. Hero artwork and Day/Night stay unchanged.
const baseline=JSON.parse(source('scripts/premium-workflow-light-styles.json'));
function styleSheetBlocks(file) {
  const ast=ts.createSourceFile(file,source(file),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const out=[];
  const visit=node=>{
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.expression.getText(ast)==='StyleSheet' && node.expression.name.text==='create') {
      const normalized=node.getText(ast).replace(/\r\n/g,'\n');
      out.push(require('node:crypto').createHash('sha256').update(normalized).digest('hex').toUpperCase());
    }
    ts.forEachChild(node,visit);
  };
  visit(ast);
  return out;
}
for(const [file,expected] of Object.entries(baseline.files)) {
  test('Immutable Light StyleSheet + Hero geometry: '+file,()=>{
    assert.deepEqual(styleSheetBlocks(file),expected);
  });
}
// Prevent fallback to global color substitution and preserve Native app control.
test('Manual appearance remains enabled and System remains gated',()=>{
  const policy=source('app/appearance/premiumAppearancePolicy.ts');
  assert.ok(policy.includes('PREMIUM_APPEARANCE_ENABLED = true'));
  assert.ok(policy.includes("return mode === 'dark' ? 'dark' : 'light';"));
});
console.log('WORKFLOW DARK/LIGHT SOURCE CARD PARITY: '+JSON.stringify({passed,failed:0,deviceQA:'NOT TESTED',productionMutation:false}));
