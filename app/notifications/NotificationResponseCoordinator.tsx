import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useRef } from 'react';

import { auth } from '../firebaseConfig';
import { takeNativeManpowerDraft, clearNativeManpowerDraft, parseNativeNotificationResponse } from './manpowerNativeActions';
import { sendNativeManpowerReply } from './manpowerDirectReply';
import { useAppSession } from '../session/AppSessionContext';
import {
  buildNotificationIdentityContext,
  notificationMatchesIdentity,
} from './notificationQuery';
import { NOTIFICATION_HANDLED_TTL_MS } from './notificationLifecycle';
import { markNotificationReadOnce } from './notificationReadService';
import { resolveNotificationResponseRecord } from './notificationHistoryService';
import {
  minimalPendingResponse,
  normalizePendingNotification,
  resolveNotificationRoute,
  type PendingNotificationResponse,
} from './notificationRouting';
import { validateNotificationTarget } from './notificationTargetValidation';

export const NOTIFICATION_PENDING_KEY = 'dutysync:notifications:pending-response:v1';
export const NOTIFICATION_HANDLED_KEY = 'dutysync:notifications:handled-responses:v1';
// Distinct taps on the same OS notification may be separated by minutes.
// Only duplicate callbacks very close together are suppressed.
export const NOTIFICATION_RESPONSE_CALLBACK_DEDUP_MS = 10_000;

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
    if (!data?.responseId) {
      await AsyncStorage.removeItem(NOTIFICATION_PENDING_KEY);
      return null;
    }
    // Do not silently discard old clicks on cold start. processPending handles
    // stale responses with an identity-scoped Alerts fallback after sign-in.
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
    isDemo,
    isShowcaseActive,
    verificationStatus,
  } = useAppSession();
  const processingRef = useRef(false);
  const nativeReplyInFlightRef = useRef<Set<string>>(new Set());
  const activeResponseIdRef = useRef('');
  const queuedResponseRef = useRef<PendingNotificationResponse | null>(null);
  const processPendingRef = useRef<((pending: PendingNotificationResponse) => Promise<void>) | null>(null);
  const sessionKey = [authUid, employeeId, canonicalRole, verificationStatus,
    isViewAsActive, isDemo, isShowcaseActive, currentUser?.employeeDocumentId || currentUser?.id || ''].join('|');
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;
  useEffect(() => () => { sessionKeyRef.current = ''; }, []);

  const processPending = useCallback(async (pending: PendingNotificationResponse) => {
    if (isViewAsActive || isDemo || isShowcaseActive || !pending?.responseId) return;
    const requestedSession = sessionKey;
    const sessionCurrent = () => sessionKeyRef.current === requestedSession
      && (!authUid || auth.currentUser?.uid === authUid);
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
      if (!sessionCurrent()) return;
      if (handled.some((item) => item.id === pending.responseId
        && Date.now() - Number(item.handledAt || 0) < NOTIFICATION_RESPONSE_CALLBACK_DEDUP_MS)) {
        await removePendingIfResponse(pending.responseId);
        return;
      }
      if (verificationStatus === 'loading' || verificationStatus === 'signed_out' || !employeeId || !navigationRef?.isReady?.()) {
        await persistPending(pending);
        return;
      }
      if (verificationStatus === 'blocked') return;
      // An old Push is not authority to open an old entity. Open this user's
      // current Alerts instead; the center performs fresh identity-scoped reads.
      if (pending.expiresAt <= Date.now()) {
        navigationRef.navigate('Alerts', {});
        await markResponseHandled(pending.responseId);
        await removePendingIfResponse(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }
      // UID-less legacy Push contains NO notification/document identifier by
      // design. Never infer a recipient from its token or title/body.
      if (!pending.recipientAuthUid && !pending.notificationId
        && pending.type === 'notification') {
        navigationRef.navigate('Alerts', {});
        await markResponseHandled(pending.responseId);
        await removePendingIfResponse(pending.responseId);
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
      // A local document/exact-ID match or schema label cannot bypass the
      // server's rolling legacy window. Only explicit UID ownership stays local.
      if (!pending.recipientAuthUid) {
        const record = pending.notificationId
          ? await resolveNotificationResponseRecord(pending.notificationId) : null;
        if (!sessionCurrent()) return;
        responseBelongsToUser = record !== null;
        if (record) pending = normalizePendingNotification({...record,notificationId:record.id,
          nativeActionIdentifier:pending.nativeActionIdentifier,nativeTextInput:pending.nativeTextInput},
        {responseId:pending.responseId,createdAt:pending.createdAt,expiresAt:pending.expiresAt});
      }
      if (!responseBelongsToUser) {
        await removePendingIfResponse(pending.responseId);
        await markResponseHandled(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }

      // Old UID-bound Expo payloads were missing the audience/directory
      // details even though the authenticated notification document has them.
      // Recover only from the server's own recipient-scoped exact-ID read;
      // never guess a recipient, trainee, or record from a push title.
      const needsHistoricalContext = Boolean(pending.recipientAuthUid && pending.notificationId && (
        (['daily_clinical_progress', 'daily_progress'].includes(pending.type) && !pending.dailyClinicalAudience)
        || (pending.type === 'management' && pending.entityType === 'spot_check' && !pending.directoryId)
      ));
      if (needsHistoricalContext) {
        const historical = await resolveNotificationResponseRecord(pending.notificationId).catch(() => null);
        if (!sessionCurrent()) return;
        if (!historical || String(historical.recipientAuthUid || '') !== authUid) {
          navigationRef.navigate('Alerts', { notificationId: pending.notificationId,
            safeMessage: 'Open your notifications to review this update.' });
          await markResponseHandled(pending.responseId);
          await removePendingIfResponse(pending.responseId);
          await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
          return;
        }
        pending = normalizePendingNotification({ ...historical, notificationId: historical.id || pending.notificationId,
          nativeActionIdentifier: pending.nativeActionIdentifier, nativeTextInput: pending.nativeTextInput },
        { responseId: pending.responseId, createdAt: pending.createdAt, expiresAt: pending.expiresAt });
      }

      const target = resolveNotificationRoute(pending, canonicalRole, employeeId);
      if (verificationStatus === 'stale_offline' && target.sensitive) {
        await persistPending(pending);
        return;
      }
      if (pending.type === 'manpower_needed'
        && pending.nativeActionIdentifier === 'dutysync_manpower_submit') {
        // Older OS categories may still deliver numeric actions. They are
        // navigation intents only; this release requires explicit in-app reply.
        navigationRef.navigate('Alerts', {notificationId:pending.notificationId,
          safeMessage:'Open your staffing request to review your response.'});
        await markResponseHandled(pending.responseId);
        await removePendingIfResponse(pending.responseId);
        await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
        return;
      }

      const targetAvailable = await validateNotificationTarget(
        target,
        employeeId,
        canonicalRole,
      );
      if (!sessionCurrent()) return;

      // Navigating must not depend on a write succeeding (offline/rules race).
      // The read marker is best-effort and cannot grant access to a target.
      if (pending.notificationId) {
        void markNotificationReadOnce(pending.notificationId).catch(() => false);
      }
      if (!sessionCurrent()) return;

      if (!targetAvailable) {
        navigationRef.navigate('Alerts', {
          notificationId: pending.notificationId,
          safeMessage: target.safeMessage || 'This item is no longer available.',
        });
      } else {
        navigationRef.navigate(target.route, target.params);
      }
      await markResponseHandled(pending.responseId);
      if (!sessionCurrent()) return;
      await removePendingIfResponse(pending.responseId);
      if (!sessionCurrent()) return;
      await (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(() => null);
    } catch (error) {
      if (!sessionCurrent()) return;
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
  }, [authUid, canonicalRole, currentUser, employeeId, isViewAsActive, isDemo, isShowcaseActive, navigationRef, sessionKey, verificationStatus]);

  processPendingRef.current = processPending;

  useEffect(() => {
    if (isViewAsActive || isDemo || isShowcaseActive) return undefined;
    const processResponse = (response:any) => {
      const draft=parseNativeNotificationResponse(response);
      // Numeric quick reply is a deliberate action, NOT a navigation request.
      // The server validates current authority and deadline atomically.
      if (draft) {
        const key=String(response?.notification?.request?.identifier||'')+'|'+String(response?.actionIdentifier||'')+'|'+draft.requestId;
        if (nativeReplyInFlightRef.current.has(key)) return;
        nativeReplyInFlightRef.current.add(key);
        void sendNativeManpowerReply(draft).then((accepted)=>{
          if (accepted) {
            void (Notifications as any).clearLastNotificationResponseAsync?.().catch?.(()=>null);
          } else void processPending(minimalPendingResponse(response));
        }).catch(()=>void processPending(minimalPendingResponse(response)))
          .finally(()=>{nativeReplyInFlightRef.current.delete(key);});
        return;
      }
      void processPending(minimalPendingResponse(response));
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(processResponse);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) processResponse(response);
    }).catch(() => null);
    return () => subscription.remove();
  }, [isViewAsActive, isDemo, isShowcaseActive, processPending]);

  useEffect(() => {
    if (isViewAsActive || isDemo || isShowcaseActive || !employeeId || verificationStatus !== 'verified') return;
    void loadPending().then((pending) => { if (pending) void processPending(pending); });
  }, [employeeId, isViewAsActive, isDemo, isShowcaseActive, processPending, verificationStatus]);

  // Old headless drafts are navigation intents, never automatic submissions.
  // Revalidate ownership before opening the existing authenticated review UI.
  useEffect(() => {
    if (isViewAsActive || isDemo || isShowcaseActive || verificationStatus !== 'verified' || !authUid || !employeeId) return;
    let live = true;
    const requestedSession = sessionKey;
    const sessionCurrent = () => live && sessionKeyRef.current === requestedSession
      && auth.currentUser?.uid === authUid;
    void takeNativeManpowerDraft().then(async (draft) => {
      if (!sessionCurrent() || !draft || draft.recipientAuthUid !== authUid) return;
      try {
        if (!navigationRef?.isReady?.()) return;
        const record = await resolveNotificationResponseRecord(draft.notificationId);
        if (!sessionCurrent()) return;
        if (!record || record.recipientAuthUid !== authUid
          || record.type !== 'manpower_needed' || record.requestId !== draft.requestId) return;
        navigationRef.navigate('Alerts', {
          notificationId:draft.notificationId,safeMessage:'Open your staffing request to review your response.',
        });
        if (!sessionCurrent()) return;
        await clearNativeManpowerDraft();
      } catch {
        // Do not delete a transient offline action. It expires automatically
        // by its own Riyadh response deadline; backend always validates again.
      }
    });
    return () => {live=false;};
  }, [authUid,employeeId,isViewAsActive,isDemo,isShowcaseActive,navigationRef,sessionKey,verificationStatus]);

  return null;
}
