// app/useAuditLog.ts
import { useEffect, useState } from 'react';
import {
  collection, query,
  where, orderBy, onSnapshot, Timestamp,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { addDoc } from './viewAs/guardedFirestore';

export type AuditAction = 'created' | 'approved' | 'rejected' | 'edited' | 'cancelled';

export interface AuditEntry {
  id: string;
  requestId: string;
  action: AuditAction;
  fromStatus?: string;
  toStatus?: string;
  managerId: string;
  managerName: string;
  changedAt: Timestamp;
  note?: string;
  changes?: { field: string; from: string; to: string }[];
}

const ACTION_LABELS: Record<AuditAction, { label: string; icon: string; color: string }> = {
  created:   { label: ' ',   icon: '', color: '#38BDF8' },
  approved:  { label: ' ', icon: '', color: '#10B981' },
  rejected:  { label: ' ',     icon: '', color: '#EF4444' },
  edited:    { label: ' ',   icon: '', color: '#F59E0B' },
  cancelled: { label: ' ',   icon: '', color: '#7FA3C8' },
};
export { ACTION_LABELS };

//  Write a single audit entry 
export async function logAudit(
  requestId: string,
  action: AuditAction,
  manager: { employeeId: string; fullName: string },
  opts?: {
    fromStatus?: string;
    toStatus?: string;
    note?: string;
    changes?: { field: string; from: string; to: string }[];
  }
) {
  await addDoc(collection(db, 'auditLogs'), {
    requestId,
    action,
    fromStatus: opts?.fromStatus ?? null,
    toStatus:   opts?.toStatus   ?? null,
    managerId:   manager.employeeId,
    managerName: manager.fullName,
    changedAt: Timestamp.now(),
    note:    opts?.note    ?? null,
    changes: opts?.changes ?? [],
  });
}

//  Read audit log for a specific request 
export function useAuditLog(requestId: string) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!requestId) { setLoading(false); return; }

    const q = query(
      collection(db, 'auditLogs'),
      where('requestId', '==', requestId),
      orderBy('changedAt', 'asc'),
    );

    const unsub = onSnapshot(q, snap => {
      setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() } as AuditEntry)));
      setLoading(false);
    }, () => setLoading(false));

    return () => unsub();
  }, [requestId]);

  return { entries, loading };
}
