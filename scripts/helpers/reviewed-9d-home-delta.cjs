'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
module.exports=function reviewed9dHomeLifecycle(text){
 // Do not accept arbitrary Home edits. Only this reviewed current lifecycle
 // may reconstruct the immutable pre-9D Home lifecycle below.
 const inputHash=sha(text);
 if(inputHash==='9812C9D465AF9DAE33B759AB970114A9FA01D4B2228E96D429CF6081D0F57F86') {
   // Invert only the SHA-pinned Patch02 Home shortcut inserted inside the
   // historical Time Balance lifecycle slice. Never widen old expectations.
   const reviewedDirectEntryBlock="  // This is only an entry-point hint. A live server transaction rechecks Chair\n  // and Acting authority at every actual save. Never grant Load Stats edits.\n  const directWindow = (() => {\n    try {\n      const hour=Number(new Intl.DateTimeFormat('en-GB',{\n        timeZone:'Asia/Riyadh',hour:'2-digit',hourCycle:'h23',\n      }).format(homeClockNow));\n      return hour>=13 && hour<16;\n    } catch {return false;}\n  })();\n  const directAccessLookup= !showcase && !session.isViewAsActive && !isDemoUser(user)\n    && session.verificationStatus==='verified' && !!session.authUid && directWindow;\n  const manpowerRelease=useManpowerRuntimeRelease(directAccessLookup);\n  const [hasDirectNeed,setHasDirectNeed]=useState(false);\n  const directClockBucket=Math.floor(homeClockNow.getTime()/3600000);\n  useEffect(()=>{\n    let live=true;\n    setHasDirectNeed(false);\n    if (!directAccessLookup || !manpowerRelease.operational) return ()=>{live=false;};\n    void readManpowerDirectChoices().then(rows=>{\n      if (live) setHasDirectNeed(rows.length>0);\n    }).catch(()=>{if(live)setHasDirectNeed(false);});\n    return ()=>{live=false;};\n  },[session.authUid,manpowerRelease.operational,directAccessLookup,directClockBucket]);\n\n";
   assert.equal(text.split(reviewedDirectEntryBlock).length,2,'UNREVIEWED_HOME_DIRECT_ENTRY_COUNT');
   text=text.replace(reviewedDirectEntryBlock,'\n');
 }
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
