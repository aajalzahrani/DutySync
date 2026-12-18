'use strict';
const assert=require('node:assert/strict');
/** The existing immutable lifecycle hash remains authoritative. Only the exact
 * named appearance reads below may be removed before that hash is checked. */
module.exports=function undoHomeAppearanceBindings(block){
 if(block.includes('const EDUCATOR_WEEKEND_PROOF_TTL_MS = 60 * 1000;')) {
  // The incident's exact SHA-reviewed Home coverage must be reverted before
  // the older 9D/Time Balance lifecycle inverse. Unknown sources fail closed.
  block=require('./reviewed-hanin-home-coverage-delta.cjs').undo(block);
  block=require('./reviewed-9d-home-delta.cjs')(block);
 }
 const style="  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);\n";
 if(!block.includes(style))return block;
 assert.equal(block.split(style).length-1,1,'One Home style context read');
 const shared='  const ui = useDutySyncUI();\n';
 assert.equal(block.split(shared).length-1,1,'One Home shared UI context read');
 const color='  const appearanceColor = useAppearanceColor();\n';
 if(block.includes(color))assert.equal(block.split(color).length-1,1,'One Home inline-color context read');
 return block.replace(style,'').replace(shared,'').replace(color,'');
};
