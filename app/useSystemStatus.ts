// app/useSystemStatus.ts
import { useEffect, useState } from 'react';
import {
  doc, onSnapshot, Timestamp,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { updateDoc } from './viewAs/guardedFirestore';
import { isViewAsActive } from './viewAs/viewAsRuntime';

export interface SystemStatus {
  isOpen:      boolean;          // true = accepting requests
  closedAt:    Timestamp | null;
  reopenAt:    Timestamp | null; // null = manual reopen only
  closedBy:    string | null;    // employeeId
  closedByName:string | null;
  reason:      string | null;
}

const STATUS_DOC = 'config/systemStatus';

const DEFAULT_STATUS: SystemStatus = {
  isOpen:       true,
  closedAt:     null,
  reopenAt:     null,
  closedBy:     null,
  closedByName: null,
  reason:       null,
};

export function useSystemStatus() {
  const [status,  setStatus]  = useState<SystemStatus>(DEFAULT_STATUS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ref  = doc(db, 'config', 'systemStatus');
    const unsub = onSnapshot(ref, snap => {
      if (!snap.exists()) {
        setStatus(DEFAULT_STATUS);
      } else {
        const data = snap.data() as SystemStatus;
        // Auto-reopen if reopenAt has passed
        if (!data.isOpen && data.reopenAt) {
          const now = new Date().getTime();
          if (data.reopenAt.toDate().getTime() <= now) {
            if (isViewAsActive()) {
              setStatus({ ...data, isOpen: true, closedAt: null, reopenAt: null });
              setLoading(false);
              return;
            }
            void updateDoc(ref, { isOpen: true, closedAt: null, reopenAt: null });
            return;
          }
        }
        setStatus(data);
      }
      setLoading(false);
    }, () => setLoading(false));
    return () => unsub();
  }, []);

  async function lockSystem(
    user: any,
    opts: { reason?: string; reopenAt?: Date | null }
  ) {
    const ref = doc(db, 'config', 'systemStatus');
    await updateDoc(ref, {
      isOpen:       false,
      closedAt:     Timestamp.now(),
      reopenAt:     opts.reopenAt ? Timestamp.fromDate(opts.reopenAt) : null,
      closedBy:     user?.employeeId ?? null,
      closedByName: user?.fullName   ?? null,
      reason:       opts.reason      ?? null,
    });
  }

  async function unlockSystem() {
    const ref = doc(db, 'config', 'systemStatus');
    await updateDoc(ref, {
      isOpen:       true,
      closedAt:     null,
      reopenAt:     null,
      closedBy:     null,
      closedByName: null,
      reason:       null,
    });
  }

  return { status, loading, lockSystem, unlockSystem };
}
