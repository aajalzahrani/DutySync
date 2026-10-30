'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');

function compile(source, filename, globals = {}) {
  const output = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(output.outputText, { exports, console, setTimeout, clearTimeout, ...globals }, { filename });
  return exports;
}
function productionModule(relative, dependencies) {
  return compile(fs.readFileSync(path.join(root, relative), 'utf8'), relative, {
    require(name) {
      if (!Object.prototype.hasOwnProperty.call(dependencies, name)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  });
}
function productionFunction(relative, name, globals) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const tree = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const matches = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (matches.length !== 1) throw new Error(`Expected one production ${name}; found ${matches.length}`);
  return compile(`${matches[0].getText(tree)}\nexport { ${name} };`, relative, globals)[name];
}
function productionTrigger(relative, name, globals) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const tree = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true);
  const assignment = tree.statements.find(node => ts.isExpressionStatement(node)
    && ts.isBinaryExpression(node.expression) && node.expression.left.getText(tree) === `exports.${name}`);
  const call = assignment?.expression.right;
  if (!call || !ts.isCallExpression(call) || !call.arguments[0]) throw new Error(`Missing production trigger ${name}`);
  return compile(`export const handler = ${call.arguments[0].getText(tree)};`, relative, globals).handler;
}
function productionHookCallback(relative, hook, uniqueAnchor, globals) {
  const absolute=path.resolve(root,relative),source=fs.readFileSync(absolute,'utf8');
  const tree=ts.createSourceFile(relative,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),matches=[];
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(tree)===hook&&node.arguments[0]
      &&node.arguments[0].getText(tree).includes(uniqueAnchor))matches.push(node.arguments[0]);
    ts.forEachChild(node,visit);
  }
  visit(tree);
  if(matches.length!==1)throw Error(`Expected one ${hook} callback for ${uniqueAnchor}; found ${matches.length}`);
  return compile(`export const callback = ${matches[0].getText(tree)};`,relative,globals).callback;
}
module.exports = { productionModule, productionFunction, productionTrigger, productionHookCallback };
