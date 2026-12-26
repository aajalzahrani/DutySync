'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),a=require('node:assert/strict'),ts=require('typescript');
const {productionModule,productionFunction}=require('./helpers/production-source-harness.cjs');
const {undo,paths,inputPaths,correctionPaths}=require('./helpers/premium-dark-reviewed-delta.cjs');
const {corrections,undoContrast}=require('./helpers/premium-dark-contrast-delta.cjs');
const root=path.resolve(__dirname,'..'),baseline=process.env.DUTYSYNC_PHASE2_BASELINE;
a.ok(baseline,'Explicit Phase 2 pre-edit backup required');
const results=[];function test(name,fn){try{fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.message});}}
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{}),p=policy.premiumAppearancePalette;
const tokens=productionModule('app/events/eventExperienceTokens.ts',{});
const requestTokens=productionModule('app/requests/requestExperienceTokens.ts',{});
const theme=productionModule('app/theme.ts',{'./roles':{normalizeRole:x=>x}});
const spec=productionModule('app/appearance/reviewedSurfaceSpecs.ts',{}).reviewedSurfaceSpecs;
const api=productionModule('app/appearance/reviewedSurfaceAppearance.ts',{react:{useMemo:f=>f()},'./PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p.dark,resolved:'dark'})}});
const calendar=productionModule('app/appearance/premiumCalendarAppearance.ts',{});
function evaluateStyleExpression(expression,globals){
 const js=ts.transpileModule('const __actualStyles = ('+expression+');\n__actualStyles;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 return vm.runInNewContext(js,globals);
}
test('RN input preserves all operational props, refs, State, events and focus through manual theme switching',()=>{
 let mode='light',focused=false,focusEvents=0,blurEvents=0;const jsx=(type,props)=>({type,props});
 const Native=function NativeInput(){};Native.State={currentlyFocusedInput:()=>null};const platform={OS:'ios'};
 const react={forwardRef:fn=>fn,useState:()=>[focused,value=>{focused=value;}]};
 const component=productionModule('app/components/AppearanceTextInput.tsx',{react:{default:react,...react},'react/jsx-runtime':{jsx},'react-native':{TextInput:Native,Platform:platform,StyleSheet:{flatten:style=>Array.isArray(style)?Object.assign({},...style):style}},'../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p[mode],resolved:mode})}}).TextInput;
 const ref={current:null},change=()=>{},selection=()=>{},focusEvent={kind:'focus'},blurEvent={kind:'blur'},props={value:'0',style:{height:48,width:'100%'},secureTextEntry:true,multiline:true,maxLength:150,editable:true,selection:{start:0,end:1},onChangeText:change,onChange:change,onSelectionChange:selection,onSubmitEditing:change,onEndEditing:change,autoComplete:'password',testID:'synthetic',onFocus:e=>{a.equal(e,focusEvent);focusEvents++;},onBlur:e=>{a.equal(e,blurEvent);blurEvents++;}};
 const light=component(props,ref);a.equal(light.type,Native);a.equal(light.props.ref,ref);a.equal(light.props.style,props.style);a.equal(light.props.keyboardAppearance,undefined);
 light.props.onFocus(focusEvent);a.equal(focusEvents,1);mode='dark';platform.OS='web';const dark=component(props,ref);
 a.equal(dark.type,light.type);a.equal(dark.props.ref,ref);a.equal(component.State,Native.State);for(const key of ['value','secureTextEntry','multiline','maxLength','editable','selection','onChangeText','onChange','onSelectionChange','onSubmitEditing','onEndEditing','autoComplete','testID'])a.equal(dark.props[key],props[key],key);
 a.equal(dark.props.style[0],props.style);a.equal(dark.props.style[1].color,p.dark.text);a.equal(dark.props.style[1].outlineWidth,2);a.equal(dark.props.keyboardAppearance,'dark');dark.props.onBlur(blurEvent);a.equal(blurEvents,1);a.equal(component(props,ref).props.style[1].outlineWidth,0);
 const disabled=component({...props,editable:false},ref);a.equal(disabled.props.editable,false);a.equal(disabled.props.style[1].color,p.dark.disabledText);
 for(const role of ['danger','success','warning','focus'])a.equal(component({...props,style:[props.style,{borderColor:p.dark[role]}]},ref).props.style[1].borderColor,p.dark[role]);
 a.equal(component({...props,style:{backgroundColor:p.dark.dangerSoft}},ref).props.style[1].backgroundColor,p.dark.dangerSoft);
 mode='light';a.equal(component(props,ref).props.style,props.style);
});
const pairs=[['app/events/components/EventsFilterModal.tsx','eventFilters'],['app/events/components/EventDetailsModal.tsx','eventDetails'],['app/viewAs/ViewAsSheet.tsx','viewAs'],['app/components/DutySyncModalAlert.tsx','modalAlert'],['app/events/components/EventCard.tsx','eventCard'],['app/events/components/EventDetailExperience.tsx','eventExperience'],['app/dashboard/supervisors/OnDutySupervisorsCard.tsx','supervisors'],['app/DutySyncAdBanner.native.tsx','sponsoredNative'],['app/DutySyncAdBanner.tsx','sponsoredWeb'],['app/portal/PortalNotFoundScreen.tsx','portalNotFound']];
const geometry=[];
pairs.push(['app/dailyClinicalProgress/DailyClinicalIdentityStrip.tsx','clinicalIdentity'],['app/educatorHub/SummativeUI.tsx','summative'],['app/educatorHub/EducatorHubUI.tsx','educatorUI']);
pairs.push(['app/educationalActivities/EducationalActivitiesUI.tsx','educationalUI'],['app/educationalActivities/EducationalActivitiesUI.tsx','educationalShared','educationalStyles']);
pairs.push(['app/notifications/NotificationHealthPanel.tsx','notificationHealth'],['app/security/BiometricLockContext.tsx','biometric'],['app/appControl/AppControlRuntimeProvider.tsx','appControlRuntime'],['app/showcase/ExecutiveShowcaseUnavailableScreen.tsx','showcaseUnavailable'],['app/portal/modules/PortalOperationalModule.tsx','portalOperational'],['app/appControl/InternalAnnouncementBanner.tsx','announcement'],['app/components/OperationalPremiumVisuals.tsx','operationalVisuals']);
pairs.push(['app/dailyClinicalProgress/DailyClinicalProgressTimeline.tsx','clinicalTimeline'],['app/timeBalance/TimeBalanceEntryCard.tsx','timeBalanceEntry'],['app/showcase/ExecutiveShowcaseControlScreen.tsx','showcaseControl'],['app/SwapRejectionReasonPanel.tsx','swapReason']);
// Discover every real reviewed hook binding, not just a selected sample. The
// explicit cases above remain mandatory to catch accidental disconnection.
for(const file of paths.keys()){
 const source=fs.readFileSync(root+'/'+file,'utf8'),tree=ts.createSourceFile(file,source,99,true,ts.ScriptKind.TSX);
 function discover(n){if(ts.isCallExpression(n)&&n.expression.getText(tree)==='useReviewedSurface'&&n.arguments.length===2&&ts.isIdentifier(n.arguments[0])&&ts.isPropertyAccessExpression(n.arguments[1])&&n.arguments[1].expression.getText(tree)==='reviewedSurfaceSpecs'){
  const key=n.arguments[1].name.text,base=n.arguments[0].text;if(!pairs.some(p=>p[0]===file&&p[1]===key&&(p[2]||'baseReviewedStyles')===base))pairs.push([file,key,base]);
 }ts.forEachChild(n,discover);}discover(tree);
}
for(const [file,key,baseName='baseReviewedStyles']of pairs){
 const source=fs.readFileSync(root+'/'+file,'utf8'),tree=ts.createSourceFile(file,source,99,true,ts.ScriptKind.TSX);let initializer;
 function find(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)===baseName)initializer=n.initializer.getText(tree);ts.forEachChild(n,find);}find(tree);a.ok(initializer,file);
 // Only literal top-level style constants are admitted, never module execution
 // or a fabricated replacement for operational functions/services.
 const literals={};for(const statement of tree.statements)if(ts.isVariableStatement(statement))for(const d of statement.declarationList.declarations)if(ts.isIdentifier(d.name)&&d.initializer&&(ts.isStringLiteral(d.initializer)||ts.isNumericLiteral(d.initializer)))literals[d.name.text]=ts.isStringLiteral(d.initializer)?d.initializer.text:Number(d.initializer.text);
 const styleGlobals={StyleSheet:{create:s=>s,hairlineWidth:1,absoluteFillObject:{position:'absolute',top:0,bottom:0,left:0,right:0}},...theme,...tokens,...requestTokens,...literals};
 const base=evaluateStyleExpression(initializer,{...styleGlobals,Platform:{OS:'ios',select:values=>values.ios??values.native??values.default}});
 if(/\bPlatform\./.test(initializer))for(const platform of ['android','web'])test(file+' mapped colors and untouched platform-specific dimensions: '+platform,()=>{
  const original=evaluateStyleExpression(initializer,{...styleGlobals,Platform:{OS:platform,select:values=>values[platform]??values.native??values.default}});
  const dark=api.resolveReviewedSurface(original,spec[key],p.dark,'dark');a.equal(api.resolveReviewedSurface(original,spec[key],p.light,'light'),original);
  for(const slot of Object.keys(original))for(const prop of Object.keys(original[slot]))if(!spec[key][slot]?.[prop])a.deepEqual(dark[slot][prop],original[slot][prop]);
 });
 test(file+' complete original Light styles and dimensions preserved',()=>a.equal(api.resolveReviewedSurface(base,spec[key],p.light,'light'),base));
 test(file+' all mapped Dark properties resolve real semantic tokens',()=>{
  const next=api.resolveReviewedSurface(base,spec[key],p.dark,'dark');
  for(const [name,props]of Object.entries(spec[key]))for(const [prop,token]of Object.entries(props))a.equal(next[name][prop],p.dark[token]);
  for(const name of Object.keys(base))for(const prop of Object.keys(base[name]))if(!spec[key][name]?.[prop])a.deepEqual(next[name][prop],base[name][prop],file+' '+name+'.'+prop);
  geometry.push({file,slots:Object.keys(spec[key]).length,unchangedProperties:'PASS'});
 });
 test(file+' exact pre-edit workflow/JSX/Light AST',()=>a.equal(undo(source,file),undo(fs.readFileSync(path.join(baseline,file),'utf8'),file)));
 test(file+' rejects unrelated behavior mutation',()=>a.notEqual(undo(source+'\nexport const unrelatedMutation=1;',file),undo(source,file)));
}
for(const file of new Set([...paths.keys(),...inputPaths,...correctionPaths]))if(!pairs.some(p=>p[0]===file)){
 test(file+' shared style consumption preserves complete workflow AST',()=>a.equal(undo(fs.readFileSync(root+'/'+file,'utf8'),file),undo(fs.readFileSync(baseline+'/'+file,'utf8'),file)));
 test(file+' shared style consumption rejects unrelated mutation',()=>{const source=fs.readFileSync(root+'/'+file,'utf8');a.notEqual(undo(source+'\nexport const unapproved=1;',file),undo(source,file));});
}
const notice=productionModule('app/appearance/reviewedNoticeAppearance.ts',{}).resolveReviewedNoticeTone;
for(const [label,token]of [['ACTION REQUIRED','danger'],['CHECK DETAILS','warning'],['LEARNING UPDATED','success'],['LEARNING NOTICE','info']])test('Actual educational notice semantic pair '+label,()=>{
 const original={label,background:'#FFFFFF',foreground:'#10213D',border:'#CBD5E1',icon:'UNCHANGED'};
 a.equal(notice(original,p.light,'light'),original);const dark=notice(original,p.dark,'dark');a.equal(dark.foreground,p.dark[token]);a.equal(dark.background,p.dark[token+'Soft']);a.equal(dark.icon,original.icon);a.equal(dark.label,original.label);
});
test('Actual web date picker keeps input identity, value/constraints and callbacks; Dark beats old Light caller colors',()=>{
 let mode='light';const element=(type,props,...children)=>({type,props:{...props,children}}),jsx=(type,props)=>({type,props});
 const dependencies={react:{default:{createElement:element},useMemo:f=>f(),useRef:()=>({current:null})},'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',StyleSheet:{create:x=>x,flatten:x=>x}},'../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p[mode],resolved:mode})},'../appearance/premiumCalendarAppearance':calendar};
 const compiled=ts.transpileModule(fs.readFileSync(root+'/app/components/SemanticDateTimePicker.web.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,Date,require:n=>{a.ok(n in dependencies,n);return dependencies[n];}});
 const Picker=exports.default;let response;const value=new Date(2026,9,21,13,5),min=new Date(2026,9,20),max=new Date(2026,9,22),props={value,minimumDate:min,maximumDate:max,style:{backgroundColor:'#FFFFFF',color:'#10213D',height:42},onChange:(event,date)=>{response={event,date};}};
 const light=Picker(props),lightInput=light.props.children[1];a.equal(lightInput.type,'input');a.equal(lightInput.props.value,'2026-10-21');a.equal(lightInput.props.style.color,'#10213D');
 mode='dark';const dark=Picker(props),darkInput=dark.props.children[1];a.equal(dark.type,light.type);a.equal(darkInput.type,lightInput.type);a.equal(darkInput.props.value,lightInput.props.value);a.equal(darkInput.props.min,lightInput.props.min);a.equal(darkInput.props.max,lightInput.props.max);a.equal(darkInput.props.style.height,42);a.equal(darkInput.props.style.color,p.dark.text);a.equal(darkInput.props.style.backgroundColor,p.dark.control);
 a.match(dark.props.children[0].props.children[0],/:focus-visible/);a.equal(Picker({...props,disabled:true}).props.children[1].props.style.color,p.dark.disabledText);
 darkInput.props.onChange({currentTarget:{value:'2026-10-22'}});a.equal(response.event.type,'set');a.equal(response.date.getDate(),22);
});
test('Missing reviewed style fails closed even in Light',()=>a.throws(()=>api.resolveReviewedSurface({}, {missing:{color:'text'}},p.light,'light'),/Unknown reviewed/));
test('Reviewed resolver rejects malformed tokens and geometry overrides in both modes',()=>{
 for(const mode of ['light','dark']){
  a.throws(()=>api.resolveReviewedSurface({card:{}},{card:{padding:'text'}},p[mode],mode),/Unsupported reviewed color property/);
  a.throws(()=>api.resolveReviewedSurface({card:{}},{card:{color:'forged'}},p[mode],mode),/Unknown semantic color token/);
 }
});
test('Presentation parity never masks new calls, writes or unknown semantic tokens',()=>{
 for(const token of ["'not-a-token'","mutateBooking()","(uid = 'forged') ? 'text' : 'danger'","deleteAccount() ? 'text' : 'secondary'"])
  a.throws(()=>undo(`export const color=appearanceColor('#fff', ${token});`,'app/BookingsScreen.tsx'),/semantic tokens/);
});
test('Private mapping has no geometry/layout properties',()=>{for(const slots of Object.values(spec))for(const props of Object.values(slots))for(const k of Object.keys(props))a.match(k,/^(color|backgroundColor|borderColor|borderTopColor|borderBottomColor|borderRightColor|borderLeftColor|shadowColor)$/);});
test('Directional border color support never changes border widths, sides or layout',()=>{
 const base={control:{borderLeftColor:'#ddd',borderLeftWidth:2,borderRightWidth:0,paddingLeft:14}};
 const map={control:{borderLeftColor:'divider'}};
 a.equal(api.resolveReviewedSurface(base,map,p.light,'light'),base);
 const dark=api.resolveReviewedSurface(base,map,p.dark,'dark');
 a.equal(dark.control.borderLeftColor,p.dark.divider);
 for(const key of ['borderLeftWidth','borderRightWidth','paddingLeft'])a.equal(dark.control[key],base.control[key]);
 for(const mode of ['light','dark'])a.throws(()=>api.resolveReviewedSurface(base,{control:{borderLeftWidth:'divider'}},p[mode],mode),/Unsupported reviewed color property/);
});
test('Alert memo reacts to theme; dismissal and action callbacks unchanged',()=>{const s=fs.readFileSync(root+'/app/components/DutySyncModalAlert.tsx','utf8');a.match(s,/\[state, appearance\]/);a.equal(undo(s,'app/components/DutySyncModalAlert.tsx'),undo(fs.readFileSync(baseline+'/app/components/DutySyncModalAlert.tsx','utf8'),'app/components/DutySyncModalAlert.tsx'));});
test('Manual opt-in is enabled; post-OTA device QA remains pending',()=>a.equal(policy.PREMIUM_APPEARANCE_ENABLED,true));
const luma=c=>{a.match(c,/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i);const hex=c.length===4?c.slice(1).split('').map(x=>x+x).join(''):c.slice(1);const rgb=hex.match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
const ratio=(fg,bg)=>{const x=luma(fg),y=luma(bg);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
test('Portal login text links use a readable role without recoloring brand coral or artwork',()=>{
 const portal=productionModule('app/portal/ui/portalTheme.ts',{react:{useMemo:f=>f()},'../../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p.dark,resolved:'dark'})},'../../appearance/premiumPortalPalette':productionModule('app/appearance/premiumPortalPalette.ts',{})}).portalTheme;
 const resolve=productionModule('app/appearance/premiumPortalPalette.ts',{}).resolvePortalPalette;
 a.equal(portal.colors.coral,'#FF6F61');a.ok(ratio(portal.colors.coral,portal.colors.surface)<4.5);
 const source=fs.readFileSync(root+'/app/LoginScreen.web.tsx','utf8');a.match(source,/textLinkText: \{ color: portalTheme.colors.coralText,/);
 for(const mode of ['light','dark']){const colors=resolve(portal.colors,p[mode],mode);a.ok(ratio(colors.coralText,colors.surface)>=4.5);a.equal(colors.coral,'#FF6F61');}
});
const entry=productionModule('app/appearance/premiumEntryAppearance.ts',{});
const mainAppearance=productionModule('app/appearance/premiumScreenAppearance.ts',{react:{useMemo:f=>f()},'./PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p.dark,resolved:'dark'})}});
const mainSlots=productionModule('app/appearance/premiumScreenSlots.ts',{}).premiumScreenSlots;
function actualStyles(file,mode,source){
 const tree=ts.createSourceFile(file,source||fs.readFileSync(root+'/'+file,'utf8'),99,true,ts.ScriptKind.TSX),calls=[];
 function find(n){if(ts.isCallExpression(n)&&n.expression.getText(tree)==='StyleSheet.create')calls.push(n);ts.forEachChild(n,find);}find(tree);a.equal(calls.length,1,file+' real stylesheet only');
 return evaluateStyleExpression(calls[0].arguments[0].getText(tree),{...theme,...tokens,...requestTokens,palette:p[mode],StyleSheet:{absoluteFillObject:{position:'absolute',top:0,bottom:0,left:0,right:0},hairlineWidth:1}});
}
for(const [file,label,button,key]of [
 ['app/ActivateAccountScreen.tsx','buttonText','button','activateAccount'],['app/RequestAccessScreen.tsx','buttonText','button','requestAccess'],
 ['app/ResetPasswordScreen.tsx','buttonText','button','resetPassword'],['app/OwnerPasswordResetScreen.tsx','buttonText','button','ownerPassword'],
 ['app/ForceChangePasswordScreen.tsx','buttonText','button','forcePassword'],['app/LoginScreen.tsx','buttonText','button','LOGIN'],
 ['app/AlertsScreen.tsx','segmentCountTextActive','segmentCountActive','MAIN'],['app/manpower/ManpowerReplySheet.tsx','buttonText','button','PALETTE'],
 ['app/PersonnelDocumentViewer.tsx','retryText','retryButton','FIXED'],
]){
 test('Measured actual control contrast before/after, Light/Dark and unchanged geometry: '+file,()=>{
  const source=fs.readFileSync(root+'/'+file,'utf8'),old=fs.readFileSync(baseline+'/'+file,'utf8');
  for(const rule of corrections[file]){a.equal(source.split(rule.after).length-1,rule.count);a.equal(old.split(rule.before).length-1,rule.count);}
  const before=actualStyles(file,'light',old),light=actualStyles(file,'light');
  a.ok(ratio(before[label].color,before[button].backgroundColor)<4.5,'Established real pre-edit contrast defect');
  a.ok(ratio(light[label].color,light[button].backgroundColor)>=4.5,'Corrected actual Light pair');
  let dark=actualStyles(file,'dark');
  if(key==='LOGIN')dark=entry.adaptLoginAppearance(dark,p.dark,'dark');
  else if(key==='MAIN')dark=mainAppearance.resolveScreenAppearance(dark,p.dark,'dark',mainSlots[file]);
  else if(!['PALETTE','FIXED'].includes(key))dark=api.resolveReviewedSurface(dark,spec[key],p.dark,'dark');
  a.ok(ratio(dark[label].color,dark[button].backgroundColor)>=4.5,'Actual Dark foreground on actual control background');
  for(const slot of Object.keys(before))for(const prop of Object.keys(before[slot]))if(!/color/i.test(prop))a.deepEqual(light[slot][prop],before[slot][prop],slot+'.'+prop);
  a.equal(undo(source,file),undo(old,file),'Complete original behavior AST after exact contrast inversion');
  const rule=corrections[file][0];a.throws(()=>undoContrast(source+rule.after,file),/exact contrast correction/);
 });
}
test('Violet preserves its functional hue with measured Dark text contrast',()=>{a.equal(p.light.violet,theme.colors.purple);a.equal(p.light.violetSoft,theme.colors.purpleSoft);a.ok(ratio(p.dark.violet,p.dark.violetSoft)>=4.5);});
test('Seven equipment status identities remain original, opaque paired and readable independently of surrounding theme',()=>{
 function palette(source){const tree=ts.createSourceFile('equipment.tsx',source,99,true,ts.ScriptKind.TSX);let expression;function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='STATUS_COLORS')expression=n.initializer.getText(tree);ts.forEachChild(n,visit);}visit(tree);a.ok(expression);return evaluateStyleExpression(expression,{colors:theme.colors});}
 const file='app/RespiratoryEquipmentScreen.tsx',current=palette(fs.readFileSync(root+'/'+file,'utf8')),old=palette(fs.readFileSync(baseline+'/'+file,'utf8'));
 a.equal(Object.keys(current).length,7);a.equal(JSON.stringify(current),JSON.stringify(old));
 for(const value of Object.values(current))a.ok(ratio(value.fg,value.bg)>=4.5,'Paired functional equipment status contrast');
});
test('Roster timeline retains real status classification while consuming the current themed sheet',()=>{
 const file='app/components/RosterImport.tsx',normalize=productionFunction(file,'normalizeSyncStatus',{}),choose=productionFunction(file,'getTimelineBadgeStyle',{normalizeSyncStatus:normalize});
 const base=actualStyles(file,'light'),dark=api.resolveReviewedSurface(base,spec.rosterImport,p.dark,'dark');
 for(const [status,key]of [['done','Done'],['imported','Done'],['issues_detected','Issues'],['failed','Failed'],['cooldown','Muted'],['queued','Muted'],['receiving','Live']]){
  a.equal(choose(status,base),base['timelineBadge'+key]);a.equal(choose(status,dark),dark['timelineBadge'+key]);
  a.ok(ratio(choose(status,dark).color,choose(status,dark).backgroundColor)>=4.5);
 }
});
for(const [fg,bg]of [['text','surface'],['secondary','surface'],['text','elevated'],['secondary','elevated'],['selectedText','selection'],['onFilledAction','coralAction'],['onFilledAction','dangerAction'],['onFilledAction','successAction'],['placeholder','control']])test('Mapped Dark contrast '+fg+'/'+bg,()=>{const x=luma(p.dark[fg]),y=luma(p.dark[bg]);a.ok((Math.max(x,y)+.05)/(Math.min(x,y)+.05)>=4.5);});
function renderReviewedFunction(file,name,mode,extra={}){
 const color=(light,token)=>mode==='dark'?p.dark[token]:light;
 return productionFunction(file,name,{
  require(n){a.equal(n,'react/jsx-runtime');return {jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};},
  View:'View',Text:'Text',Ionicons:'Icon',TouchableOpacity:'Touchable',
  colors:theme.colors,baseReviewedStyles:actualStyles(file,mode),reviewedSurfaceSpecs:spec,
  useAppearanceColor:()=>color,
  useReviewedSurface:(base,map)=>({styles:api.resolveReviewedSurface(base,map,p[mode],mode),palette:p[mode],resolved:mode,color}),
  ...extra,
 });
}
const flatStyle=value=>Array.isArray(value)?Object.assign({},...value.filter(Boolean).map(flatStyle)):value||{};
for(const file of Object.keys(require('./fixtures/premium-dark-legacy-presentation.json').files))test('Legacy byte pin reconstructs only the proven presentation delta and rejects any new source: '+file,()=>{
 const restore=require('./helpers/premium-dark-legacy-presentation.cjs').restoreReviewedPresentationText;
 const current=fs.readFileSync(root+'/'+file,'utf8'),original=fs.readFileSync(baseline+'/'+file,'utf8').replace(/\r\n/g,'\n');
 a.equal(restore(file,current),original);a.equal(restore(file,original),original);
 a.equal(undo(current,file),undo(original,file),'Separate full semantic workflow/Light AST equality');
 a.throws(()=>restore(file,current+'\nmutateAttendanceWithoutAuthority();'),/Unreviewed current source/);
 a.throws(()=>restore(file,current.replace('function ','function forged')),/Unreviewed current source/);
 a.throws(()=>restore('functions/index.js',current),/No reviewed presentation contract/);
});
for(const [file,tones,extras]of [
 ['app/PersonnelFileScreen.tsx',['ok','warn','bad','missing','info'],{metricVisual:productionFunction('app/PersonnelFileScreen.tsx','metricVisual',{})}],
 ['app/StaffPersonnelFileLookupScreen.tsx',['ok','bad','purple','warn','info'],{num:value=>Number(value||0)}],
])test('Actual metric JSX pairs every state with its themed surface, preserving zero: '+file,()=>{
 for(const mode of ['light','dark'])for(const tone of tones){
  const metric=renderReviewedFunction(file,'Metric',mode,extras)({label:'Status',value:0,tone,icon:'pulse'}),children=Array.from(metric.props.children),background=flatStyle(metric.props.style).backgroundColor;
  a.equal(String(children[1].props.children),'0');
  a.equal(children[2].props.children,'Status');
  for(const node of [children[1],children[2]])a.ok(ratio(flatStyle(node.props.style).color,background)>=4.5,file+' '+tone+' '+mode);
 }
});
test('Educational management keeps its external layout export but all color consumers use reactive bindings',()=>{
 const source=fs.readFileSync(root+'/app/educationalActivities/EducationalManagementUI.tsx','utf8');
 a.match(source,/export const managementStyles = baseReviewedStyles;/);
 const consumer=fs.readFileSync(root+'/app/EducationalActivityManagementScreen.tsx','utf8');
 const uses=consumer.match(/managementStyles\.[A-Za-z]+/g)||[];a.deepEqual(uses,['managementStyles.grid']);
 a.match(source,/function EducationalManagementFilters[\s\S]*?useReviewedSurface\(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement\)/);
});
const receipt={passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results,geometry,scope:'Static/source and pure semantic functions; UI/device NOT_RUN_POST_OTA'};
if(process.env.DUTYSYNC_PHASE2_OUTPUT)fs.writeFileSync(process.env.DUTYSYNC_PHASE2_OUTPUT,JSON.stringify(receipt,null,2));
console.log(JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
