import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { employeeDirectoryDocumentId, employeeIdText } from './schedulingEngine/production/schedulingEmployeeIdentity';
import {
  buildPublishedScheduleCalendarProjection,
  mergePublishedScheduleCalendar,
  schedulingPointerDates,
  schedulingEmployeeProjectionId,
  type PublishedCalendarProjection,
  type SchedulingCalendarPointer,
} from './schedulingEngine/production/schedulingCalendarProjection';

export { buildPublishedScheduleCalendarProjection, mergePublishedScheduleCalendar };

export async function loadPublishedSchedulingCalendar(input: { employeeId: string; startDate: string; endDate: string }): Promise<PublishedCalendarProjection> {
  const empty: PublishedCalendarProjection = { items: [], coveredDates: new Set(), activeVersionIds: [], conflicts: [] };
  if (!String(input.employeeId || '').trim()) return empty;
  const employeeDocumentId = employeeDirectoryDocumentId(input.employeeId);
  const directorySnap = employeeDocumentId ? await getDoc(doc(db, 'employees', employeeDocumentId)) : null;
  const directoryData = directorySnap?.exists() ? directorySnap.data() : null;
  const canonicalEmployeeId = employeeIdText(directoryData?.staffProfile?.employeeId || directoryData?.employeeIdRaw || directoryData?.employeeId || input.employeeId) || String(input.employeeId).trim();
  const pointerSnaps = await getDocs(query(collection(db, 'scheduleActivePeriods'), limit(80)));
  const pointers = pointerSnaps.docs.map((item) => ({ periodId: item.id, ...item.data() } as SchedulingCalendarPointer)).filter((pointer) => {
    const period = schedulingPointerDates(pointer);
    return period && period.startDate <= input.endDate && period.endDate >= input.startDate && pointer.activeVersionId;
  });
  const versions = await Promise.all(pointers.map(async (pointer) => {
    const snap = await getDoc(doc(db, 'scheduleVersions', String(pointer.activeVersionId)));
    if (!snap.exists()) return null;
    const main = snap.data();
    const employeeSnap = await getDoc(doc(db, 'scheduleVersions', snap.id, 'employees', schedulingEmployeeProjectionId(canonicalEmployeeId)));
    const employee = employeeSnap.exists() ? employeeSnap.data() : null;
    const version = employee ? {
      versionId: snap.id,
      assignments: Array.isArray(employee.assignments) ? employee.assignments : [],
      inputSnapshot: { workforce: { included: [{ employeeId: employee.employeeId, workforceGroup: employee.workforceGroup }] } },
    } : { versionId: snap.id, assignments: [], inputSnapshot: { workforce: { included: [] } } };
    return { pointer: { ...pointer, startDate: pointer.startDate || main.startDate, endDate: pointer.endDate || main.endDate }, version };
  }));
  return versions.filter(Boolean).reduce<PublishedCalendarProjection>((result, item: any) => {
    const projection = buildPublishedScheduleCalendarProjection({ requestedEmployeeId: canonicalEmployeeId, pointer: item.pointer, version: item.version, visibleStartDate: input.startDate, visibleEndDate: input.endDate });
    projection.items.forEach((row) => { if (!result.coveredDates.has(row.date)) result.items.push(row); });
    projection.coveredDates.forEach((date) => result.coveredDates.add(date));
    result.activeVersionIds.push(...projection.activeVersionIds);
    result.conflicts.push(...projection.conflicts);
    return result;
  }, empty);
}
