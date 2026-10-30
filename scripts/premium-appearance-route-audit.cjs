'use strict';
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
const files=new Map();
function resolve(from,relative){
  if(!relative.startsWith('.'))return [];
  const base=path.resolve(path.dirname(from),relative);
  return [base,...['.ios.tsx','.android.tsx','.native.tsx','.web.tsx','.tsx','.ios.ts','.android.ts','.native.ts','.web.ts','.ts','.native.js','.js'].map(x=>base+x),...['index.tsx','index.ts','index.js'].map(x=>path.join(base,x))]
    .filter(x=>x.startsWith(root+path.sep)&&!x.includes('node_modules')&&fs.existsSync(x)&&fs.statSync(x).isFile());
}
function parse(file){
  if(files.has(file))return files.get(file);
  const source=fs.readFileSync(file,'utf8'),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const row={file:path.relative(root,file).replaceAll('\\','/'),imports:[],symbols:new Map(),aliases:new Map(),routes:[],fixedColorLiterals:0,usesAppearance:/usePremium(?:Styles|Appearance)/.test(source),localComponents:new Set(),runtimeEdges:[]};
  files.set(file,row);
  function visit(n){
    if(ts.isImportDeclaration(n)&&ts.isStringLiteral(n.moduleSpecifier)){
      const targets=resolve(file,n.moduleSpecifier.text);if(targets.length){row.imports.push(...targets);const clause=n.importClause;if(clause?.name)row.symbols.set(clause.name.text,targets);if(clause?.namedBindings&&ts.isNamedImports(clause.namedBindings))for(const item of clause.namedBindings.elements)if(!item.isTypeOnly)row.symbols.set(item.name.text,targets);}
    }
    if(ts.isFunctionDeclaration(n)&&n.name){
      const refs=new Set();function collect(node){if(ts.isIdentifier(node))refs.add(node.text);ts.forEachChild(node,collect);}collect(n.body||n);
      row.aliases.set(n.name.text,[...refs].filter(name=>name!==n.name.text));
      if(n.body&&/<[A-Za-z]/.test(n.body.getText(tree)))row.localComponents.add(n.name.text);
    }
    if(ts.isExportDeclaration(n)&&n.moduleSpecifier&&ts.isStringLiteral(n.moduleSpecifier))row.imports.push(...resolve(file,n.moduleSpecifier.text));
    if(ts.isCallExpression(n)&&((ts.isIdentifier(n.expression)&&n.expression.text==='require')||n.expression.kind===ts.SyntaxKind.ImportKeyword)){
      const argument=n.arguments[0],literal=argument&&ts.isStringLiteralLike(argument),targets=literal?resolve(file,argument.text):[];
      row.runtimeEdges.push({file:row.file,line:tree.getLineAndCharacterOfPosition(n.getStart(tree)).line+1,kind:n.expression.kind===ts.SyntaxKind.ImportKeyword?'dynamic-import':'require',argument:argument?.getText(tree)||null,resolved:targets.map(f=>path.relative(root,f).replaceAll('\\','/')),literal:Boolean(literal)});
      row.imports.push(...targets);
    }
    if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.initializer){const refs=new Set();function identifiers(node){if(ts.isIdentifier(node))refs.add(node.text);ts.forEachChild(node,identifiers);}identifiers(n.initializer);row.aliases.set(n.name.text,[...refs]);}
    if((ts.isJsxSelfClosingElement(n)||ts.isJsxOpeningElement(n))&&/\.Screen$/.test(n.tagName.getText(tree))){
      const attrs=n.attributes.properties.filter(ts.isJsxAttribute),name=attrs.find(a=>a.name.getText(tree)==='name'),component=attrs.find(a=>a.name.getText(tree)==='component');
      if(name?.initializer&&ts.isStringLiteral(name.initializer)){
        const expression=component?.initializer&&ts.isJsxExpression(component.initializer)?component.initializer.expression:null;
        row.routes.push({name:name.initializer.text,component:expression?.getText(tree)||null,line:tree.getLineAndCharacterOfPosition(n.getStart(tree)).line+1});
      }
    }
    if(ts.isStringLiteral(n)&&/^(#[a-f0-9]{3,8}|rgba?\()/i.test(n.text))row.fixedColorLiterals++;
    ts.forEachChild(n,visit);
  }
  visit(tree);for(const target of row.imports)parse(target);return row;
}
parse(path.join(root,'App.tsx'));
function closure(file,seen=new Set()){
  if(seen.has(file))return seen;seen.add(file);for(const next of files.get(file)?.imports||[])closure(next,seen);return seen;
}
const routes=[];
function componentTargets(row,name,seen=new Set()){
  if(!name||seen.has(name))return [];seen.add(name);
  return [...new Set([...(row.symbols.get(name)||[]),...(row.aliases.get(name)||[]).flatMap(alias=>componentTargets(row,alias,seen))])];
}
for(const row of files.values())for(const route of row.routes){
  const targets=componentTargets(row,route.component);
  const deps=[...new Set(targets.flatMap(target=>[...closure(target)]))];
  routes.push({...route,registrationFile:row.file,componentFiles:row.localComponents.has(route.component)?[row.file]:targets.map(target=>path.relative(root,target).replaceAll('\\','/')),
    reachableModules:deps.length,fixedColorLiterals:deps.reduce((n,f)=>n+files.get(f).fixedColorLiterals,0),
    appearanceConsumers:deps.filter(f=>files.get(f).usesAppearance).map(f=>files.get(f).file),
    componentResolution:row.localComponents.has(route.component)?'RESOLVED_LOCAL_JSX_DECLARATION':targets.length?'RESOLVED_STATIC_IMPORT_OR_ALIAS':'UNRESOLVED_REQUIRES_MANUAL_REVIEW',
    visualQA:'NOT_RUN',themeCompletion:'UNVERIFIED',releaseReady:false});
}
const appearancePolicy=fs.readFileSync(path.join(root,'app/appearance/premiumAppearancePolicy.ts'),'utf8');
const darkEnabled=/PREMIUM_APPEARANCE_ENABLED\s*=\s*true\s+as\s+boolean/.test(appearancePolicy);
const result={scope:'Literal route registrations and local JSX declarations, import/export plus literal runtime require/import edges from App.tsx, including platform variants. Nonliteral runtime edges and data-generated routes remain manual review.',
  darkEnabled,runtimeModules:files.size,moduleFiles:[...files.values()].map(row=>row.file).sort(),registeredLiteralRoutes:routes.length,routes,runtimeEdges:[...files.values()].flatMap(row=>row.runtimeEdges),
  limitation:'Dependency closures overapproximate imported modules and are not component-level render traces. Local style references may depend on global declarations; nonliteral edges are not resolved. Source scans cannot prove contrast, layout, system chrome or visual completion.'};
if(process.argv[2]){
  const output=path.resolve(process.argv[2]),downloads=path.resolve(process.env.USERPROFILE||'C:/Users/abdul','Downloads')+path.sep;
  if(!output.startsWith(downloads))throw Error('Evidence output must be outside the project in Downloads');
  fs.writeFileSync(output,JSON.stringify(result,null,2));
}
console.log(JSON.stringify({runtimeModules:files.size,registeredLiteralRoutes:routes.length,visualQA:'NOT_RUN',darkEnabled}));
