import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { normalizeEmployeeId } from './useRoster';
import {
  buildPublishedScheduleCalendarProjection,
  mergePublishedScheduleCalendar,
  schedulingPointerDates,
  schedulingEmployeeProjectionId,
  type PublishedCalendarProjection,
  type SchedulingCalendarPointer,
} from './schedulingEngine/production/schedulingCalendarProjection';

export { buildPublishedScheduleCalendarProjection, mergePublishedScheduleCalendar };

async function loadEmployeeProjection(versionId: string, canonicalEmployeeId: string) {
  const candidates = [...new Set([canonicalEmployeeId, normalizeEmployeeId(canonicalEmployeeId)].filter(Boolean))];
  for (const employeeId of candidates) {
    const snap = await getDoc(doc(db, 'scheduleVersions', versionId, 'employees', schedulingEmployeeProjectionId(employeeId)));
    if (snap.exists()) return snap.data();
  }
  return null;
}

export async function loadPublishedSchedulingCalendar(input: { employeeId: string; startDate: string; endDate: string }): Promise<PublishedCalendarProjection> {
  const empty: PublishedCalendarProjection = { items: [], coveredDates: new Set(), activeVersionIds: [], conflicts: [] };
  const canonicalEmployeeId = String(input.employeeId || '').trim();
  if (!canonicalEmployeeId) return empty;
  const pointerSnaps = await getDocs(query(collection(db, 'scheduleActivePeriods'), limit(80)));
  const pointers = pointerSnaps.docs.map((item) => ({ periodId: item.id, ...item.data() } as SchedulingCalendarPointer)).filter((pointer) => {
    const period = schedulingPointerDates(pointer);
    return period && period.startDate <= input.endDate && period.endDate >= input.startDate && pointer.activeVersionId;
  });
  const versions = await Promise.all(pointers.map(async (pointer) => {
    const snap = await getDoc(doc(db, 'scheduleVersions', String(pointer.activeVersionId)));
    if (!snap.exists()) return null;
    const main = snap.data();
    const employee = await loadEmployeeProjection(snap.id, canonicalEmployeeId);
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
