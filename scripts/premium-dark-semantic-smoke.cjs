'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),ts=require('typescript'),{productionModule,productionFunction}=require('./helpers/production-source-harness.cjs');
const root=path.resolve(__dirname,'..'),results=[],contrast=[];
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{}),p=policy.premiumAppearancePalette;
const screen=productionModule('app/appearance/premiumScreenAppearance.ts',{react:{useMemo:f=>f()},'./PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p.dark,resolved:'dark'})}});
const profiles=productionModule('app/appearance/premiumScreenSlots.ts',{}).premiumScreenSlots;
const portal=productionModule('app/appearance/premiumPortalPalette.ts',{});
function test(name,fn){try{fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.message});}}
function rgba(c){if(c.startsWith('#')){let h=c.slice(1);if(h.length===3)h=h.split('').map(x=>x+x).join('');return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16),h.length===8?parseInt(h.slice(6,8),16)/255:1];}const v=/^rgba?\(([^)]+)\)$/.exec(c);a.ok(v,'Supported explicit color '+c);const parts=v[1].split(',').map(Number);return [...parts.slice(0,3),parts[3]??1];}
function composite(fg,bg){const f=rgba(fg),b=rgba(bg);return f.slice(0,3).map((x,i)=>x*f[3]+b[i]*(1-f[3]));}
function lum(rgb){const c=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];}
function ratio(fg,bg,under='#06101F'){const back=composite(bg,under),front=rgba(fg);const rendered=front.slice(0,3).map((x,i)=>x*front[3]+back[i]*(1-front[3]));const x=lum(rendered),y=lum(back);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function pair(name,fg,bg,min,under=p.dark.background){const value=ratio(fg,bg,under);contrast.push({name,foreground:fg,background:bg,underlay:under,ratio:value,minimum:min,status:value>=min?'PASS':'FAIL'});a.ok(value>=min,name+' '+value);}
test('Manual option enabled; Light default and System resolution are explicit',()=>{a.equal(policy.PREMIUM_APPEARANCE_ENABLED,true);a.equal(policy.normalizePremiumAppearance(null),'light');a.equal(policy.resolvePremiumAppearance('system','dark'),'dark');a.equal(policy.resolvePremiumAppearance('system',null),'light');});
for(const bg of ['background','surface','elevated','control'])for(const fg of ['text','secondary','placeholder'])test('WCAG regular Dark '+fg+' / '+bg,()=>pair(fg+'/'+bg,p.dark[fg],p.dark[bg],4.5));
for(const [fg,bg]of [['success','successSoft'],['warning','warningSoft'],['danger','dangerSoft'],['info','infoSoft'],['accent','accentSoft']])test('WCAG composited state '+fg,()=>pair(fg+'/'+bg,p.dark[fg],p.dark[bg],4.5));
test('Essential control boundary and focus icon contrast',()=>{pair('control border',p.dark.controlBorder,p.dark.control,3);pair('focus',p.dark.focus,p.dark.control,3);});
test('Action text and filled danger/success actions meet 4.5',()=>{pair('on action',p.dark.onAction,p.dark.action,4.5);pair('danger action','#FFFFFF',p.dark.dangerAction,4.5);pair('success action','#FFFFFF',p.dark.successAction,4.5);});
test('Manpower response action and essential field boundary meet contrast without changing Light',()=>{pair('manpower response','#FFFFFF',p.dark.coralAction,4.5);a.equal(p.light.coralAction,'#FF6F61');a.equal(p.light.fieldBorder,'rgba(16,33,61,0.08)');pair('manpower field border',p.dark.fieldBorder,p.dark.surface,3);});
test('Translucent accent labels resolve against each actual Dark surface; selected labels and Portal brand remain readable',()=>{
 for(const under of [p.dark.background,p.dark.surface,p.dark.elevated])pair('accent composite',p.dark.accent,p.dark.accentSoft,4.5,under);
 pair('selected',p.dark.selectedText,p.dark.selection,4.5);pair('Portal coral text','#FF6F61',p.dark.surface,4.5);
});
test('Light identity/Hero locked; only three measured caption-contrast corrections are allowed',()=>{
 const baseline=process.env.DUTYSYNC_DARK_BASELINE;a.ok(baseline,'Explicit preserved source required');
 const src=fs.readFileSync(path.join(baseline,'app/appearance/premiumAppearancePolicy.ts'),'utf8');
 const vm=require('node:vm'),exports={};vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
 for(const [key,value]of Object.entries(exports.premiumAppearancePalette.light)){
  if(['secondary','placeholder','disabledText'].includes(key)){
   a.equal(value,'#7D8798',key+' original must be established');a.equal(p.light[key],'#5F6B7C',key+' reviewed correction');
   a.ok(ratio(value,'#FFFFFF','#FFFFFF')<4.5);a.ok(ratio(p.light[key],'#FFFFFF','#FFFFFF')>=4.5);
  }else a.equal(p.light[key],value,key);
 }
 a.equal(p.dark.hero,exports.premiumAppearancePalette.dark.hero);
});
for(const [file,slots]of Object.entries(profiles))test('Reviewed semantic slots exist and never rewrite Hero: '+file,()=>{
 const source=fs.readFileSync(root+'/'+file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let keys;
 function find(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==='baseScreenStyles')keys=n.initializer.arguments[0].properties.filter(ts.isPropertyAssignment).map(x=>x.name.getText(ast));ts.forEachChild(n,find);}find(ast);a.ok(keys);
 for(const names of Object.values(slots))for(const name of names){a.ok(keys.includes(name),file+': missing '+name);a.doesNotMatch(name,/^hero/i);}
 const base=Object.fromEntries(keys.map(k=>[k,{width:42,padding:12,fontSize:13,color:'#10213D',backgroundColor:'#FFFFFF'}]));
 a.equal(screen.resolveScreenAppearance(base,p.light,'light',slots),base);
 const dark=screen.resolveScreenAppearance(base,p.dark,'dark',slots);for(const key of keys){for(const prop of ['width','padding','fontSize'])a.equal(dark[key][prop],base[key][prop]);}
});
test('Portal keeps Light object and frozen brand colors, while changing semantic canvas',()=>{const light={navy:'#061B35',coral:'#FF6F61',canvas:'#F2F5F9'};a.equal(portal.resolvePortalPalette(light,p.light,'light'),light);const dark=portal.resolvePortalPalette(light,p.dark,'dark');a.equal(dark.navy,light.navy);a.equal(dark.coral,light.coral);a.equal(dark.canvas,p.dark.background);});
test('Production preview boundary cannot enable Dark; dev injection has no Auth/storage effects',()=>{
 const jsx=(type,props)=>({type,props});const ctx={Provider:'PreviewContext'};
 const compile=(dev)=>productionFunction('app/appearance/PremiumAppearanceContext.tsx','PremiumAppearanceTestBoundary',{__DEV__:dev,useMemo:f=>f(),resolvePremiumAppearance:policy.resolvePremiumAppearance,premiumAppearancePalette:p,AppearanceContext:ctx,require:name=>{a.equal(name,'react/jsx-runtime');return{jsx,jsxs:jsx,Fragment:'Fragment'};}});
 const off=compile(false)({children:'Synthetic',mode:'dark'});a.equal(off.type,'Fragment');
 const on=compile(true)({children:'Synthetic',mode:'system',system:'dark'});a.equal(on.type,ctx.Provider);a.equal(on.props.value.resolved,'dark');
 a.doesNotMatch(fs.readFileSync(root+'/App.tsx','utf8'),/PremiumAppearanceTestBoundary/);
});
test('Native semantic input preserves zero, edit callbacks and Light props; Dark only changes presentation',()=>{
 let mode='light';const node=(type,props)=>({type,props});const input=productionModule('app/components/SemanticTextInput.tsx',{
  react:{default:{}},'react/jsx-runtime':{jsx:node},'react-native':{TextInput:'NativeInput'},
  '../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p[mode],resolved:mode})},
 }).default;
 const style={height:54,color:'#10213D'},change=()=>{},props={value:'0',onChangeText:change,style,editable:true,semanticType:'text'};
 const light=input(props);a.equal(light.props.value,'0');a.equal(light.props.onChangeText,change);a.equal(light.props.style,style);a.equal(light.props.keyboardAppearance,undefined);
 mode='dark';const dark=input(props);a.equal(dark.props.onChangeText,change);a.equal(dark.props.value,'0');a.equal(dark.props.keyboardAppearance,'dark');a.equal(dark.props.style[0],style);a.equal(dark.props.style[1].color,p.dark.text);
});
test('Web semantic input keeps real input/select/textarea contracts and zero through focus/change',()=>{
 let mode='light',value,focused=0,blurred=0;const createElement=(type,props,...children)=>({type,props:{...props,children}});
 const react={createElement,Fragment:'Fragment',useState:()=>[false,()=>{}]};
 const input=productionModule('app/components/SemanticTextInput.web.tsx',{react:{default:react},'react-native':{StyleSheet:{flatten:s=>s}},'../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p[mode],resolved:mode})}}).default;
 const props={value:'0',onChangeText:v=>{value=v;},onFocus:()=>focused++,onBlur:()=>blurred++,style:{height:42},minimum:0,maximum:10,step:1};
 const lightRoot=input(props),light=lightRoot.props.children[1];a.equal(lightRoot.type,'Fragment');a.equal(light.type,'input');a.equal(light.props.value,'0');a.equal(light.props.min,0);a.equal(light.props.max,10);a.equal(light.props.step,1);a.equal(light.props.style.height,42);
 light.props.onChange({currentTarget:{value:'0'}});a.equal(value,'0');light.props.onFocus({});light.props.onBlur({});a.equal(focused,1);a.equal(blurred,1);
 mode='dark';const dark=input(props);a.equal(dark.type,lightRoot.type);const field=dark.props.children[1];a.equal(field.type,light.type);a.equal(field.props.value,light.props.value);a.equal(field.props.style.height,42);a.equal(field.props.style.colorScheme,'dark');a.match(dark.props.children[0].props.children[0],/opacity:1/);
 a.equal(input({...props,options:[{label:'Zero',value:'0'}]}).props.children[1].type,'select');a.equal(input({...props,multiline:true}).props.children[1].type,'textarea');
});
test('Native picker preserves date bounds/callbacks and only requests supported iOS Dark appearance',()=>{
 let mode='light';const platform={OS:'ios'},jsx=(type,props)=>({type,props});const picker=productionModule('app/components/SemanticDateTimePicker.tsx',{react:{default:{}},'react/jsx-runtime':{jsx},'react-native':{Platform:platform},'@react-native-community/datetimepicker':{default:'Picker'},'../appearance/PremiumAppearanceContext':{usePremiumAppearance:()=>({palette:p[mode],resolved:mode})}}).default;
 const value=new Date('2026-10-21'),minimumDate=new Date('2026-10-01'),onChange=()=>{},props={value,minimumDate,onChange};
 a.equal(picker(props).props.themeVariant,undefined);mode='dark';let next=picker(props).props;a.equal(next.value,value);a.equal(next.minimumDate,minimumDate);a.equal(next.onChange,onChange);a.equal(next.themeVariant,'dark');platform.OS='android';a.equal(picker(props).props.themeVariant,undefined);
});
const existingLight=ratio(p.light.secondary,p.light.surface,'#FFFFFF');
contrast.push({name:'Reviewed Light secondary on white',foreground:p.light.secondary,background:p.light.surface,ratio:existingLight,minimum:4.5,status:existingLight>=4.5?'PASS':'FAIL',reason:'Explicit measured correction from #7D8798; all other Light identity values remain locked'});
contrast.push({name:'Pre-existing frozen white label on coral action',foreground:'#FFFFFF',background:p.light.coralAction,ratio:ratio('#FFFFFF',p.light.coralAction,'#FFFFFF'),minimum:4.5,status:'FAIL_BASELINE_FROZEN',reason:'Existing Light action color preserved; release exception is reported, not hidden'});
const receipt={passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,results,contrast,visualQA:'NOT_RUN',deviceQA:'NOT_RUN',globalDarkEnabled:true};
if(process.env.DUTYSYNC_DARK_SEMANTIC_OUTPUT)fs.writeFileSync(process.env.DUTYSYNC_DARK_SEMANTIC_OUTPUT,JSON.stringify(receipt,null,2));
console.log(JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;
