'use strict';
const {isDeepStrictEqual:equal}=require('node:util');

function rebaseSwapCoverage(original,id,intents,canonical){
  if(!original||!Array.isArray(intents)||!intents.length)throw Error('OPERATIONAL_COVERAGE_SOURCE_UNVERIFIED');
  const summary=canonical.cloneCoverageDocument(original,id);
  function projection(members,employeeId){
    return (members||[]).filter(item=>canonical.canonicalLooseEmployeeId(item?.employeeIdNormalized||item?.employeeId)===employeeId)
      .map(item=>JSON.stringify([
        String(item.shiftCode||item.code||''),String(item.shift||''),String(item.targetShift||''),
        String(item.area||''),String(item.category||''),String(item.orienteeCode||'')
      ])).sort();
  }
  for(const change of intents){
    const key=canonical.coverageDocumentId(change.date,change.rosterData);
    if(key!==id||summary.date!==change.date||!canonical.canonicalLooseEmployeeId(change.employeeId)){
      throw Error('OPERATIONAL_COVERAGE_SOURCE_UNVERIFIED');
    }
    const before=canonical.contributionForShift(change,change.oldShift);
    const after=canonical.contributionForShift(change,change.newShift);
    const current=[],old=[],next=[];
    for(const field of canonical.COVERAGE_ARRAY_FIELDS){
      current.push(projection(summary[field],change.employeeId));
      old.push(projection(before[field],change.employeeId));
      next.push(projection(after[field],change.employeeId));
    }
    if(equal(old,next)){
      if(!equal(before.counts,after.counts)||!equal(current,old))throw Error('OPERATIONAL_COVERAGE_AMBIGUOUS_SHIFT');
      continue;
    }
    if(equal(current,next))continue;
    if(!equal(current,old))throw Error('OPERATIONAL_COVERAGE_CONFLICT');
    for(const field of canonical.COVERAGE_COUNT_FIELDS){
      const count=summary[field];
      const minimum=Number(before.counts[field]||0);
      if(!Number.isSafeInteger(count)||count<minimum)throw Error('OPERATIONAL_COVERAGE_COUNT_UNVERIFIED');
    }
    canonical.applyCoverageChange(summary,change);
  }
  // Apply the same deterministic ordering used by the original Swap planner.
  canonical.sortCoverageArrays(summary);
  summary.summaryHash=canonical.summaryHash(summary);
  return summary;
}

module.exports={rebaseSwapCoverage};

