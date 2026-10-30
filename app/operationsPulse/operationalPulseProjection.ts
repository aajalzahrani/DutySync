import type { OperationsPulseData } from './operationsPulseData';
import type { CoverageDay } from '../dashboard/coverage/coverageTypes';
import type { ManpowerDailyCoverage } from '../manpower/manpowerOperationalService';
import { selectRealCoverageNeed } from '../dashboard/coverage/realCoverageNeed';

/** New UI projection; never overwrites historical materialized planning points. */
export function projectOperationalPulse(data: OperationsPulseData, date: string, day: (CoverageDay & {sourceDocumentCount?:number}) | null,
  models: Partial<Record<'DAY'|'NIGHT', ManpowerDailyCoverage>>): OperationsPulseData {
  return {...data, coveragePoints:data.coveragePoints.map(point => {
    if (point.date !== date) return {...point, operational:undefined};
    const shift=point.shift === 'night'?'NIGHT':'DAY';
    // Cross-area moves can originate in any roster source. A partial day
    // cannot prove a zero scheduled count for an absent group.
    const list=day?.sourceDocumentCount===4 ? (shift==='NIGHT'?day.onDutyStaffNight:day.onDutyStaffDay) : null;
    const scheduled=list ? list.filter(member => String(member.area || '').toLowerCase() === point.group && !member.isExcluded).length : null;
    const need=selectRealCoverageNeed({group:point.group,dateKey:date,shift,scheduled:scheduled??0,
      loadStats:null,operationalModel:models[shift]});
    return {...point,rosterStatus:!day?'missing' as const:day.sourceDocumentCount===4?'complete' as const:'partial' as const,
      rosterDocuments:day?.sourceDocumentCount??0,operational:{version:1 as const,need:need.finalNeed,hours:need.needByHours,chair:need.chairNeed,
      scheduled,source:need.needSource,provisional:need.provisional}};
  })};
}
