'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
// Independent provenance: git8d7793c0d7bdf560e414273e49d6a7e9097cf076.
// Its protected lifecycle differs from current HEAD only in this diagnostic
// noun, not a condition, effect dependency, query, assignment or return value.
const originalHash='AFCDD72BE93A3207AB3C2FC1F261BA700958E63AA3A88581F4A9DEE16CD41837';
const currentLog="console.log('Orientee calendar preceptor load error:', error);";
const originalLog="console.log('Orientee calendar trainer load error:', error);";
module.exports=function verifyCalendarLifecycle(source){
  source=source.replace(/\r\n/g,'\n');
  const start=source.indexOf('  useEffect(() => {\n    const currentMonth');
  const end=source.indexOf('  function changeMonth',start);
  assert(start>=0&&end>start,'Calendar lifecycle anchors must exist');
  const block=source.slice(start,end);
  assert.equal(block.split(currentLog).length,2,'Exactly one reviewed diagnostic-copy change is permitted');
  assert.equal(crypto.createHash('sha256').update(block.replace(currentLog,originalLog)).digest('hex').toUpperCase(),originalHash,'Calendar logic must remain exactly equal to the independently recovered historical lifecycle');
  return true;
};
