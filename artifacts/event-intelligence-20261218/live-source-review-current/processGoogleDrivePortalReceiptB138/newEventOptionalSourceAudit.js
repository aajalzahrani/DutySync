'use strict';
// Staff/Orientee import success is not conditional on the *optional* Event
// search certification readback. A failed readback is always unverified, never
// a positive receipt and never an exception after the import has committed.
async function optionalSearchCertificationReadback({db,rows,kind,verifyIdentity,readDirectory}){
  if(typeof verifyIdentity!=='function'||typeof readDirectory!=='function')
    throw Error('optional_search_audit_misconfigured');
  const unverified={sourceIdentityDigest:'',readbackIdentityDigest:'',
    sourceDuplicateCount:0,sourceReadbackVerified:false};
  try{
    const identityReadback=await verifyIdentity(db,rows,kind);
    if(identityReadback?.sourceReadbackVerified!==true)
      return {identityReadback:{...unverified,...identityReadback,sourceReadbackVerified:false},sourceDirectory:null};
    const sourceDirectory=await readDirectory(db,kind);
    if(!sourceDirectory||typeof sourceDirectory.digest!=='string'||!Number.isSafeInteger(sourceDirectory.rows))
      throw Error('directory_snapshot_unverified');
    return {identityReadback,sourceDirectory};
  }catch{
    // Never log employee IDs, names, entire error messages or profile fields.
    console.warn('[new-event-search-audit] certification readback unavailable');
    return {identityReadback:unverified,sourceDirectory:null};
  }
}
module.exports={optionalSearchCertificationReadback};
