// app/useSwaps.ts
import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';

export type ShiftType = 'Day' | 'Night';

export type SwapStatus =
  | 'pending_b'
  | 'rejected_by_b'
  | 'pending_supervisor'
  | 'approved'
  | 'rejected_by_supervisor'
  | 'closed_shift_started';

export interface SwapItem {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;

  yourShiftDate: string;
  yourShiftType: ShiftType;

  colleagueShiftDate: string;
  colleagueShiftType: ShiftType;

  note: string;

  hasTrainee: boolean;
  traineeName: string;
  traineeEmployeeId: string;

  status: SwapStatus;

  createdAt?: any;
  updatedAt?: any;
  respondedByBAt?: any;
  supervisorDecisionAt?: any;
}

function normalizeShift(value: any): ShiftType {
  return value === 'Night' ? 'Night' : 'Day';
}

function normalizeStatus(value: any): SwapStatus {
  if (value === 'rejected_by_b') return 'rejected_by_b';
  if (value === 'pending_supervisor') return 'pending_supervisor';
  if (value === 'approved') return 'approved';
  if (value === 'rejected_by_supervisor') return 'rejected_by_supervisor';
  if (value === 'closed_shift_started') return 'closed_shift_started';
  return 'pending_b';
}

function getSortableTime(item: any) {
  if (item?.updatedAt?.toDate && typeof item.updatedAt.toDate === 'function') {
    return item.updatedAt.toDate().getTime();
  }
  if (item?.createdAt?.toDate && typeof item.createdAt.toDate === 'function') {
    return item.createdAt.toDate().getTime();
  }
  return 0;
}

function normalizeSwap(docSnap: any): SwapItem {
  const raw = docSnap.data() || {};

  return {
    id: docSnap.id,
    fromUserId: String(raw.fromUserId || ''),
    fromUserName: String(raw.fromUserName || ''),
    toUserId: String(raw.toUserId || ''),
    toUserName: String(raw.toUserName || ''),
    yourShiftDate: String(raw.yourShiftDate || ''),
    yourShiftType: normalizeShift(raw.yourShiftType),
    colleagueShiftDate: String(raw.colleagueShiftDate || ''),
    colleagueShiftType: normalizeShift(raw.colleagueShiftType),
    note: String(raw.note || ''),
    hasTrainee: Boolean(raw.hasTrainee),
    traineeName: String(raw.traineeName || ''),
    traineeEmployeeId: String(raw.traineeEmployeeId || ''),
    status: normalizeStatus(raw.status),
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
    respondedByBAt: raw.respondedByBAt || null,
    supervisorDecisionAt: raw.supervisorDecisionAt || null,
  };
}

export function useMySentSwaps(userId: string) {
  const [swaps, setSwaps] = useState<SwapItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) {
      setSwaps([]);
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, 'swaps'),
      where('fromUserId', '==', userId),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      snapshot => {
        const data = snapshot.docs.map(normalizeSwap);
        data.sort((a, b) => getSortableTime(b) - getSortableTime(a));
        setSwaps(data);
        setLoading(false);
      },
      error => {
        console.log('useMySentSwaps error:', error);
        setSwaps([]);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [userId]);

  return { swaps, loading };
}

export function useMyReceivedSwaps(userId: string) {
  const [swaps, setSwaps] = useState<SwapItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) {
      setSwaps([]);
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, 'swaps'),
      where('toUserId', '==', userId),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      snapshot => {
        const data = snapshot.docs.map(normalizeSwap);
        data.sort((a, b) => getSortableTime(b) - getSortableTime(a));
        setSwaps(data);
        setLoading(false);
      },
      error => {
        console.log('useMyReceivedSwaps error:', error);
        setSwaps([]);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [userId]);

  return { swaps, loading };
}

export function useSupervisorSwapApprovals(enabled: boolean) {
  const [swaps, setSwaps] = useState<SwapItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!enabled) {
      setSwaps([]);
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, 'swaps'),
      where('status', '==', 'pending_supervisor'),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      snapshot => {
        const data = snapshot.docs.map(normalizeSwap);
        data.sort((a, b) => getSortableTime(b) - getSortableTime(a));
        setSwaps(data);
        setLoading(false);
      },
      error => {
        console.log('useSupervisorSwapApprovals error:', error);
        setSwaps([]);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [enabled]);

  return { swaps, loading };
}

export function useAllMySwaps(userId: string) {
  const sent = useMySentSwaps(userId);
  const received = useMyReceivedSwaps(userId);

  const allSwaps = useMemo(() => {
    const map = new Map<string, SwapItem>();

    [...sent.swaps, ...received.swaps].forEach(item => {
      map.set(item.id, item);
    });

    return [...map.values()].sort((a, b) => getSortableTime(b) - getSortableTime(a));
  }, [sent.swaps, received.swaps]);

  return {
    swaps: allSwaps,
    loading: sent.loading || received.loading,
  };
}