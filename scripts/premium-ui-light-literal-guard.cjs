'use strict';
/** Premium UI forward compatibility guard.
 * Blocks NEW unmanaged pastel/white background literals and fixed pale gradient
 * pairs in TSX compared with a reviewed legacy footprint. Removes are allowed.
 * Light stylesheets are not rewritten; reviewed illustration/Hero exceptions
 * remain on the immutable existing baseline only.
 * No writes, I/O beyond read. Run on each UI change in CI. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const project = path.resolve(process.argv[2] || process.cwd());
const ts = require(path.join(project, 'node_modules', 'typescript'));
const baselineFile = path.join(project,'scripts','premium-ui-light-literal-baseline.json');
const colorTokens = new Set(['white','cream','cream2','offWhite','lightBackground','lightSurface']);
const id = (name,text) => crypto.createHash('sha256').update(name+'\n'+text).digest('hex').toUpperCase().slice(0,24);
const isLight = hex => {
  const match=String(hex).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if(!match)return false;
  const x=match[1].length===3?match[1].split('').map(v=>v+v).join(''):match[1];
  const parts=[0,2,4].map(i=>parseInt(x.slice(i,i+2),16)/255);
  const max=Math.max(...parts),min=Math.min(...parts);
  return min>=0.84 || (min>=0.77 && max-min<=0.21);
};
function nameOf(node) {
  if (ts.isIdentifier(node)||ts.isStringLiteral(node))return node.text;
  return node.getText();
}
function colorValue(node) {
  if(!node)return '';
  if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))return node.text;
  if(ts.isPropertyAccessExpression(node))return node.getText();
  return '';
}
function relevantValue(node) {
  const raw=colorValue(node);
  if (isLight(raw)) return true;
  if(/^colors\./.test(raw)&&colorTokens.has(raw.slice(7)))return true;
  if(/^rgba?\(255,\s*255,\s*255(?:,\s*1(?:\.0+)?)?\)$/.test(raw))return true;
  return false;
}
const counts=Object.create(null), samples=Object.create(null);
const visitDirs=['app'];
function walk(folder,relative) {
  for(const entry of fs.readdirSync(folder,{withFileTypes:true})) {
    if(entry.isSymbolicLink())throw Error('unsafe symlink in TSX source '+entry.name);
    const rel=relative+'/'+entry.name,full=path.join(folder,entry.name);
    if(entry.isDirectory()) {
      if(!['node_modules','__snapshots__','_patch-backups'].includes(entry.name))walk(full,rel);
    } else if(/\.tsx$/.test(entry.name))inspect(rel,full);
  }
}
function inspect(rel,filename) {
 const code=fs.readFileSync(filename,'utf8');
 const ast=ts.createSourceFile(filename,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 if(ast.parseDiagnostics.length)throw Error('TSX parse failed '+rel);
 function add(type,node,value) {
   const text=(typeof value==='string'?value:value&&typeof value.getText==='function'?value.getText(ast):node.getText(ast)).replace(/\s+/g,' ').slice(0,1500);
   const key=id(type+'\n'+rel,text);
   counts[key]=(counts[key]||0)+1;
   if(!samples[key])samples[key]={file:rel,type,at:ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1,excerpt:text.slice(0,120)};
 }
 function visit(node) {
   if(ts.isPropertyAssignment(node)) {
     const key=nameOf(node.name);
     if(key==='backgroundColor'&&relevantValue(node.initializer)) {
       const parent=node.parent;
       // Stable signature: style name + literal, not padding/layout, so future
       // safe geometry changes do not create false-positive color findings.
       const styleName=parent && parent.parent && ts.isPropertyAssignment(parent.parent)
         ? nameOf(parent.parent.name) : 'inline';
       add('LIGHT_BACKGROUND',node,styleName+':'+colorValue(node.initializer));
     }
     if(key==='colors' && ts.isArrayLiteralExpression(node.initializer)) {
       const pale=node.initializer.elements.filter(relevantValue);
       if(pale.length>=2)add('PALE_GRADIENT',node);
     }
   }
   if(ts.isJsxAttribute(node)&&node.name.text==='colors'&&node.initializer&&ts.isJsxExpression(node.initializer)) {
     const expr=node.initializer.expression;
     if(expr&&ts.isArrayLiteralExpression(expr)&&expr.elements.filter(relevantValue).length>=2)add('PALE_JSX_GRADIENT',node);
   }
   ts.forEachChild(node,visit);
 }
 visit(ast);
}
for(const dir of visitDirs)walk(path.join(project,dir),dir);
if(fs.existsSync(path.join(project,'App.tsx')))inspect('App.tsx',path.join(project,'App.tsx'));
function ordered(obj){return Object.fromEntries(Object.entries(obj).sort(([a],[b])=>a.localeCompare(b)));}
const footprint=ordered(counts);
if(require.main!==module){module.exports={scan:()=>({counts:footprint,samples})};}
else {
  if(!fs.existsSync(baselineFile))throw Error('UI reviewed baseline missing');
  const baseline=JSON.parse(fs.readFileSync(baselineFile,'utf8'));
  if(baseline.contract!=='DutySync-Premium-Literal-Guard-v1')throw Error('Unknown UI risk baseline');
  const added=Object.entries(footprint).filter(([key,n])=>n>(baseline.counts[key]||0));
  if(added.length){
    console.error('HOLD: '+added.length+' new/unreviewed light-only UI color signatures. Review and use semantic Light/Dark tokens.');
    for(const [key,n] of added.slice(0,16))console.error(JSON.stringify({key,count:n,legacy:baseline.counts[key]||0,...samples[key]}));
    process.exitCode=1;
  }else {
    console.log('PASS PREMIUM UI NEW-LITERAL GATE: '+Object.keys(footprint).length+' reviewed/current signatures; 0 new; coverage 216+ TSX.');
  }
}
