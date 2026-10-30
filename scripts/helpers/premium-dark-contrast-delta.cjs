'use strict';
const a=require('node:assert/strict'),corrections=require('./premium-dark-contrast-corrections.json');
const correctionPaths=new Set(Object.keys(corrections));
/** Exact, independently contrast-tested presentation changes only. An absent,
 * doubled or partially applied correction fails closed. Everything outside
 * these count-pinned spans is retained for the complete before/after AST guard. */
function undoContrast(source,file){
 for(const rule of corrections[file]||[]){
  const after=source.split(rule.after).length-1,before=source.split(rule.before).length-1;
  if(after){a.equal(after,rule.count,file+' exact contrast correction');a.equal(before,0,file+' no mixed correction');source=source.split(rule.after).join(rule.before);}
  else a.equal(before,rule.count,file+' established contrast baseline');
 }
 return source;
}
module.exports={undoContrast,correctionPaths,corrections};
