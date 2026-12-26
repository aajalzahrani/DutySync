import React, { useEffect, useRef, useState } from 'react';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { httpsCallable } from './viewAs/guardedFunctions';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';

import { auth, cloudFunctions, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, StatusBadge, formatDateTime, roleKey, useDutySyncUI } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { useAppSession } from './session/AppSessionContext';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

const PRIMARY_OWNER_EMPLOYEE_ID = '7838';

type AccessRequestRow = {
  id: string;
  fullName: string;
  employeeId: string;
  email: string;
  requestedRole: string;
  reason: string;
  status: string;
  createdAt?: any;
  reviewedAt?: any;
  reviewedBy?: string;
};

const accessRequestsCache = new Map<string, AccessRequestRow[]>();

function normalizeRequest(id: string, raw: any): AccessRequestRow {
  return {
    id,
    fullName: String(raw?.fullName || raw?.name || 'Unknown'),
    employeeId: String(raw?.employeeId || ''),
    email: String(raw?.email || ''),
    requestedRole: String(raw?.requestedRole || 'employee'),
    reason: String(raw?.reason || raw?.notes || ''),
    status: String(raw?.status || 'pending'),
    createdAt: raw?.createdAt || null,
    reviewedAt: raw?.reviewedAt || null,
    reviewedBy: String(raw?.reviewedBy || ''),
  };
}

export default function AccessRequestsScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.accessRequests);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const isOwner = roleKey(user?.role) === 'owner';
  const focusRequestId = String(route?.params?.requestId || '').trim();
  const [focusedRequestMissing, setFocusedRequestMissing] = useState(false);
  const isPrimaryOwner = normalizeEmployeeIdForSafety(user?.employeeId || user?.id) === PRIMARY_OWNER_EMPLOYEE_ID;
  const cacheKey = String(user?.authUid || user?.employeeDocumentId || user?.employeeId || user?.id || 'owner');
  const cachedRequests = accessRequestsCache.get(cacheKey) || null;
  const [loading, setLoading] = useState(isOwner && !cachedRequests);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<AccessRequestRow[]>(cachedRequests || []);
  const [loadError, setLoadError] = useState('');
  const mountedRef = useRef(true);
  const requestSequenceRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    if (!isOwner) {
      setLoading(false);
      setRequests([]);
      return;
    }
    void loadRequests();
    return () => {
      mountedRef.current = false;
      requestSequenceRef.current += 1;
    };
  }, [isOwner, focusRequestId]);

  async function loadRequests(isRefresh = false) {
    if (inFlightRef.current) {
      await inFlightRef.current;
      return loadRequests(isRefresh);
    }
    const requestSequence = ++requestSequenceRef.current;
    const performance = startPerformancePhase('access-requests', isRefresh ? 'refresh' : 'initial-load');
    const promise = (async () => {
    try {
      if (isRefresh) setRefreshing(true);
      else if (!requests.length) setLoading(true);
      setLoadError('');
      const [snap, focusSnap] = await Promise.all([
        getDocs(query(collection(db, 'accessRequests'), orderBy('createdAt', 'desc'), limit(100))),
        focusRequestId ? getDoc(doc(db, 'accessRequests', focusRequestId)) : Promise.resolve(null),
      ]);
      if (!mountedRef.current || requestSequence !== requestSequenceRef.current) return;
      const nextRequests = snap.docs.map((document) => normalizeRequest(document.id, document.data()));
      const match = focusSnap?.exists() ? normalizeRequest(focusSnap.id, focusSnap.data()) : null;
      setFocusedRequestMissing(Boolean(focusRequestId && !match));
      if (match) {
        const index = nextRequests.findIndex((item) => item.id === match.id);
        if (index >= 0) nextRequests.splice(index, 1);
        nextRequests.unshift(match);
      }
      accessRequestsCache.set(cacheKey, nextRequests);
      setRequests(nextRequests);
      performance.success({ rows: nextRequests.length });
    } catch (error) {
      performance.failure(error);
      console.log('Access requests load error:', error);
      if (mountedRef.current && requestSequence === requestSequenceRef.current) {
        setLoadError(dataLoadErrorMessage(error, 'Access requests are temporarily unavailable.'));
      }
    } finally {
      if (mountedRef.current && requestSequence === requestSequenceRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
    })();
    inFlightRef.current = promise;
    try {
      await promise;
    } finally {
      if (inFlightRef.current === promise) inFlightRef.current = null;
    }
  }

  async function reviewRequest(item: AccessRequestRow, decision: 'approved' | 'rejected') {
    if (decision === 'approved' && isProtectedAccessRole(item.requestedRole) && !isPrimaryOwner) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }
    const currentAuthUser = auth.currentUser;
    if (!currentAuthUser) {
      Alert.alert('Sign in required', 'Please sign out and sign in again before reviewing requests.');
      return;
    }

    Alert.alert(
      decision === 'approved' ? 'Approve request?' : 'Reject request?',
      `This will mark the request as ${decision}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: decision === 'approved' ? 'Approve' : 'Reject',
          style: decision === 'approved' ? 'default' : 'destructive',
          onPress: async () => {
            try {
              const fn = httpsCallable(cloudFunctions, 'reviewAccessRequest');
              const idToken = await currentAuthUser.getIdToken(true);
              await fn({
                requestId: item.id,
                decision,
                idToken,
              });
              Alert.alert('Done', `Request marked as ${decision}.`);
              loadRequests(true);
            } catch (error: any) {
              console.log('Review access request error:', error);
              Alert.alert('Update failed', 'Could not update the access request. Please try again.');
            }
          },
        },
      ]
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[ui.scroll, s.journeyScroll]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => isOwner && loadRequests(true)} />}
        showsVerticalScrollIndicator={false}
      >
        {!isPortalPresentation && (
          <ProfileJourneyHero
            title="Access Requests"
            subtitle="Approve or reject access requests."
            eyebrow="OWNER ACCESS CONTROL"
            kind="owner"
            tone="amber"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />
        )}

        <PremiumCard>
          <Text style={s.cardTitle}>Owner review</Text>
          <Text style={s.helper}>New access requests appear here for review.</Text>
        </PremiumCard>

        {!!loadError && <Text style={s.loadError}>{loadError}</Text>}
        {isOwner && focusedRequestMissing && !loading && !loadError && (
          <Text style={s.loadError}>This access request is no longer available.</Text>
        )}

        {!isOwner ? (
          <EmptyBox title="Not allowed" subtitle="Only the Owner can review access requests." />
        ) : loading ? (
          <ActivityIndicator color={appearance.color(colors.coral, 'accent')} style={{ marginTop: 40 }} />
        ) : requests.length === 0 ? (
          <EmptyBox title="No access requests" subtitle="New requests will appear here once users submit them." />
        ) : (
          requests.map((item) => (
            <PremiumCard key={item.id}>
              <View style={s.cardHead}>
                <View style={s.iconBox}>
                  <Ionicons name="person-add-outline" size={22} color={appearance.color(colors.coral, 'accent')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.itemTitle}>{item.fullName}</Text>
                  <Text style={s.itemSub}>{item.employeeId || 'No employee ID'} · {item.email}</Text>
                </View>
                <StatusBadge status={item.status} />
              </View>

              <View style={s.detailBox}>
                <Text style={s.detailLabel}>Requested role</Text>
                <Text style={s.detailValue}>{formatRole(item.requestedRole)}</Text>
                <Text style={[s.detailLabel, { marginTop: 12 }]}>Submitted</Text>
                <Text style={s.detailValue}>{formatDateTime(item.createdAt)}</Text>
                {!!item.reason && (
                  <>
                    <Text style={[s.detailLabel, { marginTop: 12 }]}>Reason</Text>
                    <Text style={s.detailValue}>{item.reason}</Text>
                  </>
                )}
              </View>

              {!!item.reviewedAt && (
                <Text style={s.reviewMeta}>Reviewed by {item.reviewedBy || 'Owner'} · {formatDateTime(item.reviewedAt)}</Text>
              )}

              {item.status === 'pending' ? (
                <View style={s.actions}>
                  <TouchableOpacity style={[s.actionBtn, { backgroundColor: appearance.color(colors.sage, 'successAction') }]} onPress={() => reviewRequest(item, 'approved')} activeOpacity={0.88}>
                    <Text style={s.actionText}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.actionBtn, { backgroundColor: appearance.color(colors.red, 'dangerAction') }]} onPress={() => reviewRequest(item, 'rejected')} activeOpacity={0.88}>
                    <Text style={s.actionText}>Reject</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={s.reviewedBox}>
                  <Text style={s.reviewedText}>Already reviewed</Text>
                </View>
              )}
            </PremiumCard>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function formatRole(role: string) {
  const value = String(role || '').trim().toLowerCase();
  if (value === 'line_manager') return 'Line Manager';
  if (value === 'operation') return 'Operation';
  if (value === 'supervisor') return 'Supervisor';
  return 'Employee';
}

function normalizeEmployeeIdForSafety(value: any) {
  return String(value || '').trim().replace(/^0+(?=\d)/, '');
}

function isProtectedAccessRole(role: string) {
  const value = String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return value === 'owner' || value === 'operation' || value === 'operations';
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  iconBox: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  itemSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 3, lineHeight: 17 },
  detailBox: { backgroundColor: 'rgba(16,33,61,0.03)', borderRadius: 18, padding: 14, marginBottom: 12 },
  detailLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  detailValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 4, lineHeight: 20 },
  reviewMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginBottom: 10 },
  actions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  reviewedBox: { backgroundColor: colors.sageSoft, borderRadius: 16, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  reviewedText: { color: colors.sage, fontWeight: '900' },
  loadError: { color: colors.red, fontSize: 13, fontWeight: '800', lineHeight: 19, marginBottom: 12 },
});
