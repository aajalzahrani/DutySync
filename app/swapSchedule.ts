import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { normalizeEmployeeId } from './useRoster';
import { writeBatch } from './viewAs/guardedFirestore';

type RosterDocHit = {
  id: string;
  data: any;
};

async function findRosterDoc(employeeId: string, date: string): Promise<RosterDocHit | null> {
  const normalized = normalizeEmployeeId(employeeId);
  if (!normalized || !date) return null;

  const snap = await getDocs(query(collection(db, 'employeeRosters'), where('employeeIdNormalized', '==', normalized), limit(80)));
  const match = snap.docs.find((row) => {
    const data: any = row.data() || {};
    return Boolean(data.shifts && data.shifts[date]);
  });

  return match ? { id: match.id, data: match.data() } : null;
}

function withSwapTrace(shift: any, swapId: string, swappedWith: string, originalShift: any, updatedBy: string) {
  return {
    ...(shift || {}),
    originalShift: originalShift || null,
    swapId,
    swappedWith,
    scheduleUpdatedBy: updatedBy,
    scheduleUpdatedAt: new Date().toISOString(),
  };
}

export async function applyApprovedSwapToSchedule(item: any, actor: any) {
  const fromUserId = String(item.fromUserId || '').trim();
  const toUserId = String(item.toUserId || '').trim();
  const fromDate = String(item.yourShiftDate || '').trim();
  const toDate = String(item.colleagueShiftDate || '').trim();

  if (!fromUserId || !toUserId || !fromDate || !toDate) {
    throw new Error('Swap is missing employee IDs or dates.');
  }

  const [fromDoc, toDoc] = await Promise.all([
    findRosterDoc(fromUserId, fromDate),
    findRosterDoc(toUserId, toDate),
  ]);

  if (!fromDoc || !toDoc) {
    throw new Error('Could not find both schedule rows for this swap.');
  }

  const fromShift = fromDoc.data.shifts?.[fromDate];
  const toShift = toDoc.data.shifts?.[toDate];
  if (!fromShift || !toShift) {
    throw new Error('Could not find both shift dates for this swap.');
  }

  const updatedBy = String(actor?.fullName || actor?.employeeId || 'system');
  const batch = writeBatch(db);
  batch.update(doc(db, 'employeeRosters', fromDoc.id), {
    [`shifts.${fromDate}`]: withSwapTrace(toShift, item.id, toUserId, fromShift, updatedBy),
  });
  batch.update(doc(db, 'employeeRosters', toDoc.id), {
    [`shifts.${toDate}`]: withSwapTrace(fromShift, item.id, fromUserId, toShift, updatedBy),
  });
  batch.update(doc(db, 'swaps', item.id), {
    scheduleApplied: true,
    scheduleAppliedAt: new Date().toISOString(),
    scheduleAppliedBy: updatedBy,
  });
  await batch.commit();
}
