import { cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';
import { educationalViewAsRequest, isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import {
  buildPublishedScheduleCalendarProjection,
  compareSchedulingPointerCandidates,
  isSchedulingPointerActive,
  mergePublishedScheduleCalendar,
  schedulingPointerDates,
  type PublishedCalendarProjection,
  type SchedulingCalendarPointer,
} from './schedulingEngine/production/schedulingCalendarProjection';

export { buildPublishedScheduleCalendarProjection, mergePublishedScheduleCalendar };

export async function loadPublishedSchedulingCalendar(input: { employeeId: string; startDate: string; endDate: string }): Promise<PublishedCalendarProjection> {
  const empty: PublishedCalendarProjection = { items: [], coveredDates: new Set(), activeVersionIds: [], conflicts: [] };
  const canonicalEmployeeId = String(input.employeeId || '').trim();
  if (!canonicalEmployeeId) return empty;
  // The root version contains the entire workforce. Only the authenticated
  // server bridge may read it and return the authorized employee projection.
  const preview = isViewAsEmployeePreview() ? educationalViewAsRequest() : null;
  const read = httpsCallable<any, {
    version:number;employeeId:string;entries:Array<{pointer:SchedulingCalendarPointer;version:any}>;
  }>(cloudFunctions, preview ? 'readEmployeeDirectory' : 'readPublishedSchedulingCalendar');
  const response = await read({...input,employeeId:canonicalEmployeeId,
    ...(preview ? {action:'view_as_calendar',viewAsPreview:preview} : {})});
  if(response.data.version!==1 || response.data.employeeId!==canonicalEmployeeId || !Array.isArray(response.data.entries)) throw new Error('Calendar unavailable.');
  const versions = response.data.entries.filter(({pointer,version})=>{
    const period=schedulingPointerDates(pointer);
    return period && period.startDate<=input.endDate && period.endDate>=input.startDate && isSchedulingPointerActive(pointer,version);
  });
  const ordered = versions.filter((item): item is NonNullable<typeof item> => Boolean(item)).sort(compareSchedulingPointerCandidates);
  return ordered.reduce<PublishedCalendarProjection>((result, item: any) => {
    const projection = buildPublishedScheduleCalendarProjection({ requestedEmployeeId: canonicalEmployeeId, pointer: item.pointer, version: item.version, visibleStartDate: input.startDate, visibleEndDate: input.endDate });
    projection.items.forEach((row) => { if (!result.coveredDates.has(row.date)) result.items.push(row); });
    projection.coveredDates.forEach((date) => { if (result.coveredDates.has(date)) result.conflicts.push(`overlapping-active-pointer:${date}`); result.coveredDates.add(date); });
    result.activeVersionIds.push(...projection.activeVersionIds);
    result.conflicts.push(...projection.conflicts);
    return result;
  }, empty);
}
