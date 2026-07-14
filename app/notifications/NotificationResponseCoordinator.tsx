import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';

import { db } from '../firebaseConfig';
import { useAppSession } from '../session/AppSessionContext';
import {
  minimalPendingResponse,
  resolveNotificationRoute,
  type PendingNotificationResponse,
} from './notificationRouting';

const PENDING_KEY = 'dutysync:notifications:pending-response:v1';
const HANDLED_KEY = 'dutysync:notifications:handled-responses:v1';
const HANDLED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function readHandledResponses() {
  try {
    const raw = await AsyncStorage.getItem(HANDLED_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - HANDLED_TTL_MS;
    return Array.isArray(rows) ? rows.filter((item) => item?.id && Number(item?.handledAt || 0) >= cutoff).slice(-100) : [];
  } catch {
    return [];
  }
}

async function markResponseHandled(id: string) {
  if (!id) return;
  const rows = await readHandledResponses();
  const next = [...rows.filter((item) => item.id !== id), { id, handledAt: Date.now() }].slice(-100);
  await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify(next));
}

async function persistPending(data: PendingNotificationResponse) {
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(data));
}

async function loadPending() {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PendingNotificationResponse;
    if (!data?.responseId || Number(data.expiresAt || 0) <= Date.now()) {
      await AsyncStorage.removeItem(PENDING_KEY);
      return null;
    }
    return data;
  } catch {
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
    return null;
  }
}

function entityBelongsToUser(entity: any, employeeId: string, role: string, collectionName: string) {
  if (['owner', 'operation', 'line_manager', 'supervisor'].includes(role)) return true;
  if (collectionName === 'accessRequests') return employeeId === '7838' && role === 'owner';
  const candidates = [
    entity?.employeeId,
    entity?.employeeIdNormalized,
    entity?.userId,
    entity?.fromUserId,
    entity?.toUserId,
    entity?.recipientEmployeeId,
  ].map((value) => String(value || '').trim()).filter(Boolean);
  return candidates.includes(employeeId);
}

export function NotificationResponseCoordinator({ navigationRef }: { navigationRef: any }) {
  const { employeeId, canonicalRole, verificationStatus } = useAppSession();
  const processingRef = useRef(false);

  const processPending = useCallback(async (pending: PendingNotificationResponse) => {
    if (!pending?.responseId || processingRef.current) return;
    const handled = await readHandledResponses();
    if (handled.some((item) => item.id === pending.responseId)) {
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
      return;
    }
    if (verificationStatus === 'loading' || verificationStatus === 'signed_out' || !employeeId || !navigationRef?.isReady?.()) {
      await persistPending(pending);
      return;
    }
    if (pending.expiresAt <= Date.now()) {
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
      return;
    }
    if (!pending.recipientEmployeeId || pending.recipientEmployeeId !== employeeId) {
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
      await markResponseHandled(pending.responseId);
      navigationRef.navigate('Alerts', { safeMessage: 'This notification belongs to another account.' });
      return;
    }
    const target = resolveNotificationRoute(pending, canonicalRole, employeeId);
    if (verificationStatus === 'stale_offline' && target.sensitive) {
      await persistPending(pending);
      return;
    }
    if (verificationStatus === 'blocked') {
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
      return;
    }

    processingRef.current = true;
    try {
      if (target.entityCollection && target.entityId) {
        const entitySnap = await getDoc(doc(db, target.entityCollection, target.entityId));
        if (!entitySnap.exists() || !entityBelongsToUser(entitySnap.data(), employeeId, canonicalRole, target.entityCollection)) {
          await markResponseHandled(pending.responseId);
          await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
          navigationRef.navigate('Alerts', { safeMessage: 'This item is no longer available.' });
          return;
        }
      }
      navigationRef.navigate(target.route, target.params);
      await markResponseHandled(pending.responseId);
      await AsyncStorage.removeItem(PENDING_KEY).catch(() => null);
      await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
    } catch (error) {
      console.log('Notification response routing error:', error);
      await persistPending(pending);
    } finally {
      processingRef.current = false;
    }
  }, [canonicalRole, employeeId, navigationRef, verificationStatus]);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const pending = minimalPendingResponse(response);
      void processPending(pending);
    });
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) void processPending(minimalPendingResponse(response));
    }).catch(() => null);
    return () => subscription.remove();
  }, [processPending]);

  useEffect(() => {
    if (!employeeId || verificationStatus !== 'verified') return;
    void loadPending().then((pending) => { if (pending) void processPending(pending); });
  }, [employeeId, processPending, verificationStatus]);

  return null;
}
