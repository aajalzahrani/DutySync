'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
module.exports=function reviewed9dHomeLifecycle(text){
 // Do not accept arbitrary Home edits. Only this reviewed current lifecycle
 // may reconstruct the immutable pre-9D Home lifecycle below.
 assert.equal(sha(text),'1C9ABB82DDF5609B24F77BD243249DFDEC13F043C9DFE1DF6E639162E886AC92');
 const ttl='const EDUCATOR_WEEKEND_PROOF_TTL_MS = 60 * 1000;\n';
 assert.equal(text.split(ttl).length,2);text=text.replace(ttl,'');
 const from='  const rosterEducatorHubAccess = useMemo(',to='  const educatorHubHomeAccess = useMemo(';
 assert.equal(text.split(from).length,2);text=text.replace(from,to);
 const start=text.indexOf('  const educatorDateKey = buildDashboardTimeContext(homeClockNow).riyadhCalendarDateKey;');
 const end=text.indexOf('  const [recentRequests, setRecentRequests]',start);
 assert.ok(start>=0&&end>start);text=text.slice(0,start)+'\n'+text.slice(end);
 return text;
};
