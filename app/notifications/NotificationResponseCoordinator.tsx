import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useRef } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { db } from '../firebaseConfig';
import { useAppSession } from '../session/AppSessionContext';
import {
  buildNotificationIdentityContext,
  exactNotificationEmployeeId,
  notificationMatchesIdentity,
} from './notificationQuery';
import { NOTIFICATION_HANDLED_TTL_MS } from './notificationLifecycle';
import { markNotificationReadOnce } from './notificationReadService';
import {
  minimalPendingResponse,
  resolveNotificationRoute,
  type PendingNotificationResponse,
} from './notificationRouting';
import { validateNotificationTarget } from './notificationTargetValidation';

export const NOTIFICATION_PENDING_KEY = 'dutysync:notifications:pending-response:v1';
export const NOTIFICATION_HANDLED_KEY = 'dutysync:notifications:handled-responses:v1';

async function readHandledResponses() {
  try {
    const raw = await AsyncStorage.getItem(NOTIFICATION_HANDLED_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - NOTIFICATION_HANDLED_TTL_MS;
    return Array.isArray(rows)
      ? rows.filter((item) => item?.id && Number(item?.handledAt || 0) >= cutoff).slice(-100)
      : [];
  } catch {
    return [];
  }
}

async function markResponseHandled(id: string) {
  if (!id) return;
  const rows = await readHandledResponses();
  const next = [...rows.filter((item) => item.id !== id), { id, handledAt: Date.now() }].slice(-100);
  await AsyncStorage.setItem(NOTIFICATION_HANDLED_KEY, JSON.stringify(next));
}

async function persistPending(data: PendingNotificationResponse) {
  await AsyncStorage.setItem(NOTIFICATION_PENDING_KEY, JSON.stringify(data));
}

async function removePendingIfResponse(responseId: string) {
  try {
    const raw = await AsyncStorage.getItem(NOTIFICATION_PENDING_KEY);
    const pending = raw ? JSON.parse(raw) : null;
    if (!pending || pending.responseId === responseId) {
      await AsyncStorage.removeItem(NOTIFICATION_PENDING_KEY);
    }
  } catch {
    await AsyncStorage.removeItem(NOTIFICATION_PENDING_KEY).catch(() => null);
  }
}

async function loadPending() {
  try {
    const raw = await AsyncStorage.getItem(NOTIFICATION_PENDING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PendingNotificationResponse;
    if (!data?.responseId || Number(data.expiresAt || 0) <= Date.now()) {
      await AsyncStorage.removeItem(NOTIFICATION_PENDING_KEY);
      return null;
    }
    return data;
  } catch {
    await AsyncStorage.removeItem(NOTIFICATION_PENDING_KEY).catch(() => null);
    return null;
  }
}

export function NotificationResponseCoordinator({ navigationRef }: { navigationRef: any }) {
  const {
    currentUser,
    employeeId,
    authUid,
    canonicalRole,
    isViewAsActive,
    verificationStatus,
  } = useAppSession();
  const processingRef = useRef(false);
  const activeResponseIdRef = useRef('');
  const queuedResponseRef = useRef<PendingNotificationResponse | null>(null);
  const processPendingRef = useRef<((pending: PendingNotificationResponse) => Promise<void>) | null>(null);

  const processPending = useCallback(async (pending: PendingNotificationResponse) => {
    if (isViewAsActive || !pending?.responseId) return;
    if (processingRef.current) {
      if (activeResponseIdRef.current !== pending.responseId) {
        queuedResponseRef.current = pending;
        await persistPending(pending);
      }
      return;
    }

    processingRef.current = true;
    activeResponseIdRef.current = pending.responseId;
    try {
      const handled = await readHandledResponses();
      if (handled.some((item) => item.id === pending.responseId)) {
        await removePendingIfResponse(pending.responseId);
        return;
      }
      if (verificationStatus === 'loading' || verificationStatus === 'signed_out' || !employeeId || !navigationRef?.isReady?.()) {
        await persistPending(pending);
        return;
      }
      if (pending.expiresAt <= Date.now()) {
        await removePendingIfResponse(pending.responseId);
        await markResponseHandled(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }

      const baseIdentity = buildNotificationIdentityContext(
        currentUser,
        authUid,
        employeeId,
        false,
      );
      let responseBelongsToUser = notificationMatchesIdentity(pending, baseIdentity);
      if (!responseBelongsToUser && pending.recipientIdentitySchemaVersion < 2) {
        const possibleOwners = await getDocs(query(
          collection(db, 'employeeNotificationIdentities'),
          where('employeeIdNormalized', '==', employeeId),
          limit(3),
        )).catch(() => null);
        const activeExactIds = new Set((possibleOwners?.docs || [])
          .filter((item) => evaluateEffectiveEmployeeAccess(item.data()).allowed)
          .map((item) => exactNotificationEmployeeId(
            item.data()?.employeeIdExact
              || item.data()?.employeeIdRaw
              || item.data()?.staffProfile?.employeeId
              || item.data()?.employeeId
              || item.id,
          ))
          .filter(Boolean));
        responseBelongsToUser = notificationMatchesIdentity(pending, {
          ...baseIdentity,
          legacyUnique: activeExactIds.size === 1
            && activeExactIds.has(baseIdentity.employeeIdExact),
        });
      }
      if (!responseBelongsToUser) {
        await removePendingIfResponse(pending.responseId);
        await markResponseHandled(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }

      const target = resolveNotificationRoute(pending, canonicalRole, employeeId);
      if (verificationStatus === 'stale_offline' && target.sensitive) {
        await persistPending(pending);
        return;
      }
      if (verificationStatus === 'blocked') {
        await removePendingIfResponse(pending.responseId);
        await markResponseHandled(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }

      const targetAvailable = await validateNotificationTarget(
        target,
        employeeId,
        canonicalRole,
      );

      const marked = pending.notificationId
        ? await markNotificationReadOnce(pending.notificationId).catch(() => false)
        : true;
      if (!marked) {
        await persistPending(pending);
        return;
      }

      if (!targetAvailable) {
        navigationRef.navigate('Alerts', {
          notificationId: pending.notificationId,
          safeMessage: target.safeMessage || 'This item is no longer available.',
        });
      } else {
        navigationRef.navigate(target.route, target.params);
      }
      await markResponseHandled(pending.responseId);
      await removePendingIfResponse(pending.responseId);
      await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
    } catch (error) {
      console.log('Notification response routing error:', error);
      await persistPending(pending);
    } finally {
      processingRef.current = false;
      activeResponseIdRef.current = '';
      const queued = queuedResponseRef.current;
      queuedResponseRef.current = null;
      if (queued && queued.responseId !== pending.responseId) {
        void processPendingRef.current?.(queued);
      }
    }
  }, [authUid, canonicalRole, currentUser, employeeId, isViewAsActive, navigationRef, verificationStatus]);

  processPendingRef.current = processPending;

  useEffect(() => {
    if (isViewAsActive) return undefined;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      void processPending(minimalPendingResponse(response));
    });
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) void processPending(minimalPendingResponse(response));
    }).catch(() => null);
    return () => subscription.remove();
  }, [isViewAsActive, processPending]);

  useEffect(() => {
    if (isViewAsActive || !employeeId || verificationStatus !== 'verified') return;
    void loadPending().then((pending) => { if (pending) void processPending(pending); });
  }, [employeeId, isViewAsActive, processPending, verificationStatus]);

  return null;
}
