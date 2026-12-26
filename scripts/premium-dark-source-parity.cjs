'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),a=require('node:assert/strict'),ts=require('typescript');
const baseline=process.env.DUTYSYNC_DARK_BASELINE;a.ok(baseline,'Explicit verified pre-edit backup required');
const root=path.resolve(__dirname,'..'),printer=ts.createPrinter({removeComments:true}),results=[];
const reviewed=require('./helpers/premium-dark-reviewed-delta.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const pins=JSON.parse(fs.readFileSync(path.join(baseline,'../PRIVATE-PREEDIT-PINS.json'),'utf8').replace(/^\uFEFF/,''));
const controlled=new Set(['app/appearance/premiumAppearancePolicy.ts','app/appearance/PremiumAppearanceContext.tsx','app/appearance/premiumCalendarAppearance.ts','app/portal/ui/portalTheme.ts','app/components/SemanticTextInput.tsx','app/components/SemanticTextInput.web.tsx','app/components/SemanticDateTimePicker.tsx','scripts/helpers/appearance-root-contract.cjs','scripts/helpers/home-current-contract.cjs']);
function canonical(source,file){
 if(file==='app/appearance/PremiumAppearanceModeSelector.tsx'&&!source.includes("{value:'system',label:'System',icon:'phone-portrait-outline'}")){
  // The owner explicitly changed the product contract to manual Light/Dark.
  // Reinsert only that removed choice/type for comparison; all handlers,
  // storage calls, dimensions, wording and other source must remain exact.
  const manual="icon:'sunny-outline'|'moon-outline'}>";
  const dark="  {value:'dark',label:'Dark',icon:'moon-outline'},";
  a.equal(source.split(manual).length,2);a.equal(source.split(dark).length,2);
  source=source.replace(manual,"icon:'sunny-outline'|'moon-outline'|'phone-portrait-outline'}>")
   .replace(dark,dark+"\n  {value:'system',label:'System',icon:'phone-portrait-outline'},");
 }
 source=reviewed.undo(source,file);
 if(file==='App.tsx')source=require('./helpers/premium-dark-root-delta.cjs')(source);
 source=source.replace(/\r\n/g,'\n');
 const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const aliases={headerSurface:'rgba(255,255,255,0.98)',dialogSurface:'#FFFDFC',dialogBorder:'rgba(16,33,61,0.10)',dialogText:'#5F6B7C',dialogIconSurface:'rgba(255,255,255,0.90)',dialogSignalSurface:'rgba(255,255,255,0.94)',dialogSignalLine:'rgba(16,33,61,0.18)'};
 const transform=ts.transform(ast,[ctx=>{
  const f=ctx.factory;const visit=n=>{
   if(ts.isImportDeclaration(n)){
    if(/premiumScreenAppearance|premiumScreenSlots|premiumRootAppearance|premiumAlertAppearance/.test(n.moduleSpecifier.text))return undefined;
    if(file==='app/AppAlert.web.tsx'&&/PremiumAppearanceContext/.test(n.moduleSpecifier.text))return undefined;
    const bindings=n.importClause?.namedBindings;
    if(bindings&&ts.isNamedImports(bindings)){
     const elements=bindings.elements.filter(e=>!['usePortalStyles','PortalTheme'].includes(e.name.text)).map(e=>e.name.text==='useDutySyncUI'?f.updateImportSpecifier(e,false,undefined,f.createIdentifier('ui')):e);
     n=f.updateImportDeclaration(n,n.modifiers,f.updateImportClause(n.importClause,n.importClause.isTypeOnly,n.importClause.name,f.updateNamedImports(bindings,elements)),n.moduleSpecifier,n.attributes);
    }
   }
   if(ts.isVariableStatement(n)){
    const declarations=n.declarationList.declarations.filter(d=>{
     const init=d.initializer;
     if(init&&ts.isCallExpression(init)&&['useDutySyncUI','useScreenAppearance','usePortalStyles'].includes(init.expression.getText(ast)))return false;
     if(file==='app/AppAlert.web.tsx'&&init&&ts.isCallExpression(init)&&init.expression.getText(ast)==='usePremiumAppearance')return false;
     if(init&&ts.isIdentifier(init)&&init.text==='baseScreenStyles'&&d.name.getText(ast)==='s')return false;
     if(init&&ts.isCallExpression(init)&&init.expression.getText(ast)==='createPortalStyles'&&d.name.getText(ast)==='styles')return false;
     return true;
    }).map(d=>{
     if(d.name.getText(ast)==='baseScreenStyles')return f.updateVariableDeclaration(d,f.createIdentifier('s'),d.exclamationToken,d.type,d.initializer);
     if(d.name.getText(ast)==='createPortalStyles'){a.ok(ts.isArrowFunction(d.initializer)&&ts.isCallExpression(d.initializer.body),'Pure reviewed portal style factory');return f.updateVariableDeclaration(d,f.createIdentifier('styles'),d.exclamationToken,d.type,d.initializer.body);}
     return d;
    });
    if(!declarations.length)return undefined;
    n=f.updateVariableStatement(n,n.modifiers,f.updateVariableDeclarationList(n.declarationList,declarations));
   }
   if(ts.isCallExpression(n)&&n.expression.getText(ast)==='adaptPremiumAlertTone')return ts.visitNode(n.arguments[0],visit);
   if(ts.isPropertyAccessExpression(n)&&n.expression.getText(ast)==='portalTheme.colors'){
    if(n.name.text in aliases)return f.createStringLiteral(aliases[n.name.text]);
    const old={iconPrimary:'navy',dangerAction:'danger',successAction:'success'}[n.name.text];
    if(old)return f.updatePropertyAccessExpression(n,n.expression,f.createIdentifier(old));
   }
   if(ts.isPropertyAccessExpression(n)&&n.expression.getText(ast)==='palette'){
    if(n.name.text==='fieldBorder')return f.updatePropertyAccessExpression(n,n.expression,f.createIdentifier('border'));
    if(n.name.text==='errorText')return f.createPropertyAccessExpression(f.createIdentifier('colors'),'red');
    if(n.name.text==='coralAction')return f.createPropertyAccessExpression(f.createIdentifier('colors'),'coral');
   }
   if(ts.isBlock(n))return f.createBlock(ts.visitNodes(n.statements,visit),true);
   if(ts.isStringLiteral(n))return f.createStringLiteral(n.text);
   return ts.visitEachChild(n,visit,ctx);
  };return n=>ts.visitNode(n,visit);
 }]);
 const text=printer.printFile(transform.transformed[0]);transform.dispose();return text;
}
function test(name,fn){try{fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.message});}}
for(const [file,sha]of Object.entries(pins)){
 const before=fs.readFileSync(path.join(baseline,file),'utf8'),now=fs.readFileSync(path.join(root,file));
 if(hash(now)===sha)continue;
 if(file==='app/appearance/premiumEntryAppearance.ts'){
  test('Login changes only paired CTA tokens; all other entry/resource behavior exact',()=>{
   const after="button:{backgroundColor:p.coralAction},buttonText:{color:p.onCoralAction},";
   const current=now.toString('utf8').replace(/\r\n/g,'\n');a.equal(current.split(after).length,2);
   a.equal(current.replace(after,"button:{backgroundColor:'#B4382D'},"),before.replace(/\r\n/g,'\n'));
  });continue;
 }
 if(['scripts/manpower-reply-lifecycle-smoke.cjs','scripts/acting-picker-lifecycle-smoke.cjs'].includes(file)){
  test('Lifecycle fixture imports new input boundary only; every behavioral assertion unchanged: '+file,()=>{
   const binding="    '../components/AppearanceTextInput':{TextInput:'Input'},\n";
   const current=now.toString('utf8').replace(/\r\n/g,'\n');a.equal(current.split(binding).length,2);
   a.equal(current.replace(binding,''),before.replace(/\r\n/g,'\n'));
  });continue;
 }
 if(['scripts/trainee-attendance-wave-smoke.js','scripts/trainee-attendance-control-weekend-smoke.js'].includes(file)){
  test('Legacy audit retains every original hash/assertion; only exact reviewed presentation is reconstructed: '+file,()=>{
   let current=now.toString('utf8').replace(/\r\n/g,'\n');
   const replacements=file.includes('weekend')?[
    ["  const styleSource = require('./helpers/premium-dark-legacy-presentation.cjs').restoreReviewedPresentationText('app/TraineeAttendanceControlPanelScreen.tsx', control);\n",''],
    ['const markerIndex = styleSource.indexOf(marker);','const markerIndex = control.indexOf(marker);'],
    ['const styleBlock = styleSource.slice(markerIndex + marker.length);','const styleBlock = control.slice(markerIndex + marker.length);'],
    ['Array.from(styleSource.matchAll(','Array.from(control.matchAll('],
   ]:[[
    "  const fileHash = (name) => sha256Text(['app/EducationalActivityQrDisplayScreen.tsx', 'app/EducationalActivityQrScannerScreen.tsx'].includes(name)\n    ? require('./helpers/premium-dark-legacy-presentation.cjs').restoreReviewedPresentationText(name, read(name)) : read(name));",
    '  const fileHash = (name) => sha256Text(read(name));',
   ]];
   for(const [after,old]of replacements){a.equal(current.split(after).length,2);current=current.replace(after,old);}
   a.equal(current,before.replace(/\r\n/g,'\n'));
  });continue;
 }
 if(file==='scripts/rca-challenges-owner-preview-smoke.js'){
  test('RCA keeps the original lifecycle hash and every assertion through existing exact appearance inverse',()=>{
   const current=now.toString('utf8').replace(/\r\n/g,'\n');
   const after="sha256(require('./helpers/premium-dark-home-delta.cjs')(home.slice(contractStart, renderStart)))";
   a.equal(current.split(after).length,2);
   a.equal(current.replace(after,'sha256(home.slice(contractStart, renderStart))'),before.replace(/\r\n/g,'\n'));
  });continue;
 }
 if(file==='app/theme.ts'){
  test('Shared caption contrast changes one color only; all role/domain helpers and other theme values exact',()=>{
   const previous=fs.readFileSync(path.join(baseline,file),'utf8').replace(/\r\n/g,'\n');
   const current=now.toString('utf8').replace(/\r\n/g,'\n');
   const correction="mutedText: '#5F6B7C'";a.equal(current.split(correction).length,2);
   a.equal(current.replace(correction,"mutedText: '#7D8798'"),previous);
  });continue;
 }
 if(file==='scripts/premium-appearance-route-audit.cjs'){
  test('Audit adds exact runtime-module evidence only; traversal and prior contract unchanged',()=>{
   const added='moduleFiles:[...files.values()].map(row=>row.file).sort(),';
   a.equal(now.toString('utf8').split(added).length,2,'Exactly one module evidence field');
   a.equal(hash(now.toString('utf8').replace(added,'')),sha);
  });continue;
 }
 if(controlled.has(file))continue;
 if(file==='App.tsx'||/^app\/.*\.tsx$/.test(file))test('Exact non-theme AST and Light stylesheet parity: '+file,()=>{
  const after=canonical(now.toString('utf8'),file),old=canonical(before,file);
  if(after!==old&&process.env.DUTYSYNC_DARK_PARITY_OUTPUT){const output=path.dirname(process.env.DUTYSYNC_DARK_PARITY_OUTPUT);fs.writeFileSync(path.join(output,'PARITY-'+path.basename(file)+'.after.txt'),after);fs.writeFileSync(path.join(output,'PARITY-'+path.basename(file)+'.before.txt'),old);}
  a.equal(after,old,file);
 });
 else test('No out-of-scope pre-existing file change: '+file,()=>a.equal(hash(now),sha));
}
test('Source normalizer rejects unrelated workflow and payload changes',()=>{
 const file='app/BookingsScreen.tsx',source=fs.readFileSync(path.join(root,file),'utf8');
 a.notEqual(canonical(source+'\nexport const unapprovedPayloadMutation = 1;',file),canonical(source,file));
 a.throws(()=>require('./helpers/premium-dark-root-delta.cjs')(fs.readFileSync(root+'/App.tsx','utf8')+'\n// unreviewed\n'));
});
test('Clinical shift identity, coverage, cache isolation, UID identity and all Backend/native/package sources remain exact',()=>{
 const selected=Object.keys(pins).filter(p=>/^(functions\/|android\/|ios\/|app\/dashboard\/|app\/notifications\/|app\/events\/|app\/loadStats\/|app\/operationsPulse\/.*\.ts$)|^(firestore\.|app\.json$|eas\.json$|package)/.test(p));
 for(const file of selected){
  // Explicitly named presentation modules now have independent Phase 2
  // before/after and mutation tests. All other protected sources remain exact.
  if(reviewed.paths.has(file)||reviewed.inputPaths.has(file))a.equal(canonical(fs.readFileSync(path.join(root,file),'utf8'),file),canonical(fs.readFileSync(path.join(baseline,file),'utf8'),file),file);
  else a.equal(hash(fs.readFileSync(path.join(root,file))),pins[file],file);
 }
 for(const required of ['functions/index.js','firestore.rules','firestore.indexes.json','app.json','eas.json','package.json','package-lock.json','app/notifications/notificationQuery.ts','app/events/eventExperienceTokens.ts','app/dashboard/coverage/coverageSelectors.ts'])a.ok(selected.includes(required),'Protected inventory must include '+required);
});
const receipt={passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results,scope:'AST/source parity is not visual QA'};
if(process.env.DUTYSYNC_DARK_PARITY_OUTPUT)fs.writeFileSync(process.env.DUTYSYNC_DARK_PARITY_OUTPUT,JSON.stringify(receipt,null,2));
console.log(JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
