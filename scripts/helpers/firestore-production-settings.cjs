'use strict';
// Harnesses constructing their own Admin client must use the same settings as
// the production entrypoint. Execute the actual AST statement, not a substitute.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
module.exports=function configure(db){
 const file=path.resolve(__dirname,'../../functions/index.js'),source=fs.readFileSync(file,'utf8');
 const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
 const matches=tree.statements.filter(n=>ts.isExpressionStatement(n)&&ts.isCallExpression(n.expression)&&n.expression.expression.getText(tree)==='db.settings');
 assert.equal(matches.length,1,'Exactly one production client settings statement');
 const statement=matches[0].getText(tree);vm.runInNewContext(statement,{db},{filename:file});return statement;
};
