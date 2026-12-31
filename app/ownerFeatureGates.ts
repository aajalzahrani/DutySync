import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from './firebaseConfig';
import { setDoc } from './viewAs/guardedFirestore';

export type OwnerFeatureGates = {
  scheduleUploadWindowEnabled: boolean;
  scheduleUploadWindowStart: string;
  scheduleUploadWindowEnd: string;
  smartSwapEnabled: boolean;
  dashboardThrottleEnabled: boolean;
  dashboardThrottleIntervalMs: number;
};

const DEFAULTS: OwnerFeatureGates = {
  scheduleUploadWindowEnabled: false,
  scheduleUploadWindowStart: '06:30',
  scheduleUploadWindowEnd: '15:00',
  smartSwapEnabled: true,
  dashboardThrottleEnabled: false,
  dashboardThrottleIntervalMs: 3 * 60 * 60 * 1000,
};

const GATE_DOC_PATH = 'settings/ownerFeatureGates';

function normalize(data: any): OwnerFeatureGates {
  return {
    scheduleUploadWindowEnabled: data?.scheduleUploadWindowEnabled ?? DEFAULTS.scheduleUploadWindowEnabled,
    scheduleUploadWindowStart: data?.scheduleUploadWindowStart ?? DEFAULTS.scheduleUploadWindowStart,
    scheduleUploadWindowEnd: data?.scheduleUploadWindowEnd ?? DEFAULTS.scheduleUploadWindowEnd,
    smartSwapEnabled: data?.smartSwapEnabled ?? DEFAULTS.smartSwapEnabled,
    dashboardThrottleEnabled: data?.dashboardThrottleEnabled ?? DEFAULTS.dashboardThrottleEnabled,
    dashboardThrottleIntervalMs: data?.dashboardThrottleIntervalMs ?? DEFAULTS.dashboardThrottleIntervalMs,
  };
}

let cachedGates: OwnerFeatureGates = { ...DEFAULTS };
let listeners: Array<(g: OwnerFeatureGates) => void> = [];

export function getCachedFeatureGates(): OwnerFeatureGates {
  return cachedGates;
}

export function subscribeFeatureGates(cb: (g: OwnerFeatureGates) => void): () => void {
  listeners.push(cb);
  cb(cachedGates);
  return () => { listeners = listeners.filter((l) => l !== cb); };
}

let unsubFirestore: (() => void) | null = null;

export function startFeatureGatesListener(): () => void {
  if (unsubFirestore) return unsubFirestore;
  const ref = doc(db, GATE_DOC_PATH);
  unsubFirestore = onSnapshot(ref, (snap) => {
    cachedGates = normalize(snap.data());
    listeners.forEach((cb) => cb(cachedGates));
  }, () => {
    cachedGates = { ...DEFAULTS };
    listeners.forEach((cb) => cb(cachedGates));
  });
  return unsubFirestore;
}

export async function loadFeatureGates(): Promise<OwnerFeatureGates> {
  const ref = doc(db, GATE_DOC_PATH);
  const snap = await getDoc(ref);
  cachedGates = normalize(snap.data());
  return cachedGates;
}

export async function saveFeatureGates(gates: Partial<OwnerFeatureGates>): Promise<void> {
  const ref = doc(db, GATE_DOC_PATH);
  await setDoc(ref, gates, { merge: true });
  cachedGates = { ...cachedGates, ...gates };
  listeners.forEach((cb) => cb(cachedGates));
}

export function useFeatureGates(): OwnerFeatureGates {
  const [gates, setGates] = useState<OwnerFeatureGates>(cachedGates);
  useEffect(() => subscribeFeatureGates(setGates), []);
  return gates;
}

export function isScheduleUploadBlocked(gates: OwnerFeatureGates): boolean {
  if (!gates.scheduleUploadWindowEnabled) return false;
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return hhmm >= gates.scheduleUploadWindowStart && hhmm < gates.scheduleUploadWindowEnd;
}

export function getDashboardRefreshInterval(gates: OwnerFeatureGates, defaultMs: number): number {
  if (!gates.dashboardThrottleEnabled) return defaultMs;
  return gates.dashboardThrottleIntervalMs;
}
