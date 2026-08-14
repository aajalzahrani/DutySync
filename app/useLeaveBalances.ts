// app/useLeaveBalances.ts
import { useEffect, useState, useCallback } from 'react';
import { doc, onSnapshot, Timestamp } from 'firebase/firestore';
import { updateDoc } from './viewAs/guardedFirestore';
import { db } from './firebaseConfig';
import { isViewAsActive } from './viewAs/viewAsRuntime';

export interface LeaveBalance {
  total: number;
  used: number;
  remaining: number;
  accrued: number;
  lastUpdated: Timestamp | null;
}

export interface LeaveBalances {
  annual: LeaveBalance & { accrualRate: number }; // days/month  admin-editable
  eidFitr: LeaveBalance;
  eidAdha: LeaveBalance;
  lastMonthlyUpdate: string | null; // "YYYY-MM"
}

export const DEFAULT_BALANCES: LeaveBalances = {
  annual: {
    total: 21, used: 0, remaining: 21, accrued: 0,
    accrualRate: parseFloat((21 / 12).toFixed(4)), // 1.75
    lastUpdated: null,
  },
  eidFitr: { total: 4, used: 0, remaining: 4, accrued: 4, lastUpdated: null },
  eidAdha: { total: 4, used: 0, remaining: 4, accrued: 4, lastUpdated: null },
  lastMonthlyUpdate: null,
};

function currentYearMonth() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
}

export function useLeaveBalances(employeeId: string) {
  const [balances, setBalances] = useState<LeaveBalances | null>(null);
  const [loading, setLoading]   = useState(true);

  //  Real-time listener 
  useEffect(() => {
    if (!employeeId) return;
    const ref = doc(db, 'employees', employeeId);

    const unsub = onSnapshot(ref, snap => {
      if (!snap.exists()) { setLoading(false); return; }
      const stored = snap.data()?.leaveBalances as LeaveBalances | undefined;
      if (!stored) {
        if (!isViewAsActive()) void updateDoc(ref, { leaveBalances: DEFAULT_BALANCES });
        setBalances(DEFAULT_BALANCES);
      } else {
        // Ensure accrualRate exists (migration for old docs)
        if (!stored.annual.accrualRate) {
          stored.annual.accrualRate = parseFloat((21 / 12).toFixed(4));
        }
        setBalances(stored);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [employeeId]);

  //  Monthly accrual (runs when balances load / month changes) 
  useEffect(() => {
    if (!balances || !employeeId) return;
    const thisMonth = currentYearMonth();
    if (balances.lastMonthlyUpdate === thisMonth) return;

    const rate       = balances.annual.accrualRate ?? (21 / 12);
    const newAccrued = parseFloat(Math.min(balances.annual.total, balances.annual.accrued + rate).toFixed(2));
    const newRemain  = parseFloat(Math.max(0, newAccrued - balances.annual.used).toFixed(2));

    const updated: LeaveBalances = {
      ...balances,
      annual: { ...balances.annual, accrued: newAccrued, remaining: newRemain, lastUpdated: Timestamp.now() },
      lastMonthlyUpdate: thisMonth,
    };
    if (isViewAsActive()) {
      setBalances(updated);
      return;
    }
    void updateDoc(doc(db, 'employees', employeeId), { leaveBalances: updated });
  }, [balances?.lastMonthlyUpdate, employeeId]);

  //  Deduct days after approval 
  const deductLeave = useCallback(async (
    type: 'annual' | 'eidFitr' | 'eidAdha', days: number
  ) => {
    if (!balances || !employeeId) return;
    const cur     = balances[type];
    const newUsed = parseFloat((cur.used + days).toFixed(2));
    const newRem  = parseFloat(Math.max(0, cur.remaining - days).toFixed(2));
    await updateDoc(doc(db, 'employees', employeeId), {
      [`leaveBalances.${type}.used`]:        newUsed,
      [`leaveBalances.${type}.remaining`]:   newRem,
      [`leaveBalances.${type}.lastUpdated`]: Timestamp.now(),
    });
  }, [balances, employeeId]);

  //  Admin: set any numeric field 
  const setBalance = useCallback(async (
    type: 'annual' | 'eidFitr' | 'eidAdha',
    field: 'total' | 'used' | 'accrualRate',
    value: number
  ) => {
    if (!balances || !employeeId) return;
    const ref = doc(db, 'employees', employeeId);
    const cur = balances[type] as any;

    if (field === 'accrualRate') {
      // Only for annual
      await updateDoc(ref, {
        'leaveBalances.annual.accrualRate': value,
        'leaveBalances.annual.lastUpdated': Timestamp.now(),
      });
      return;
    }

    const newTotal = field === 'total' ? value : cur.total;
    const newUsed  = field === 'used'  ? value : cur.used;
    const newRem   = parseFloat(Math.max(0, newTotal - newUsed).toFixed(2));

    await updateDoc(ref, {
      [`leaveBalances.${type}.total`]:       newTotal,
      [`leaveBalances.${type}.used`]:        newUsed,
      [`leaveBalances.${type}.remaining`]:   newRem,
      [`leaveBalances.${type}.accrued`]:     newTotal,
      [`leaveBalances.${type}.lastUpdated`]: Timestamp.now(),
    });
  }, [balances, employeeId]);

  return { balances, loading, deductLeave, setBalance };
}
