import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { EmptyBox, formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { useDutySyncModalAlert } from './components/DutySyncModalAlert';
import PersonnelDocumentViewer from './PersonnelDocumentViewer';
import { personnelErrorMessage, personnelReviewerFeedbackMessage, personnelUploadErrorMessage } from './personnelPresentation';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  PersonnelFileItem,
  PersonnelFileRecord,
  loadPersonnelFileForUser,
  normalizePersonnelStatus,
  personnelStatusLabel,
} from './personnelFileService';
import {
  loadPersonnelControlAccess,
  type PersonnelControlAccess,
} from './personnelControlCenterService';
import {
  cancelPersonnelSubmission,
  loadMyPersonnelSubmissionEvidence,
  loadMyPersonnelSubmissionPreview,
  loadPersonnelPortalState,
  pickPersonnelEvidence,
  submitPersonnelEvidence,
  type PersonnelPickedEvidence,
  type PersonnelPortalRequirement,
  type PersonnelPortalState,
  type PersonnelSubmissionSummary,
} from './personnelSubmissionService';

type FilterKey = 'all' | 'action' | 'expired' | 'expiring' | 'active' | 'booked';
type MetricTone = 'ok' | 'warn' | 'bad' | 'missing' | 'info';

type SubmissionTarget = {
  item: PersonnelFileItem;
  requirement: PersonnelPortalRequirement;
};

const TAP_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function useAndroidNoHistoryFallback(navigation: any) {
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    let backSubscription: { remove?: () => void } | null = null;

    const removeBackHandler = () => {
      backSubscription?.remove?.();
      backSubscription = null;
    };
    const installBackHandler = () => {
      removeBackHandler();
      backSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation?.canGoBack?.() === true) return false;
        if (typeof navigation?.reset === 'function') {
          navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'HomeTab' } }] });
        } else {
          goBackOrFallback(navigation, APP_HOME_FALLBACK);
        }
        return true;
      });
    };

    if (navigation?.isFocused?.() === true) installBackHandler();
    const focusUnsubscribe = navigation?.addListener?.('focus', installBackHandler);
    const blurUnsubscribe = navigation?.addListener?.('blur', removeBackHandler);
    return () => {
      removeBackHandler();
      focusUnsubscribe?.();
      blurUnsubscribe?.();
    };
  }, [navigation]);
}

export default function PersonnelFileScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const [record, setRecord] = useState<PersonnelFileRecord | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [fileLoadFailed, setFileLoadFailed] = useState(false);
  const [fileRetry, setFileRetry] = useState(0);
  const routeFilter = String(route?.params?.initialFilter || '').trim().toLowerCase();
  const initialFilter = (['all', 'action', 'expired', 'expiring', 'active', 'booked'].includes(routeFilter) ? routeFilter : 'all') as FilterKey;
  const focusedRequirementKey = String(route?.params?.initialRequirementKey || '').trim().toLowerCase();
  const personnelNotificationId = String(route?.params?.initialPersonnelNotificationId || '').trim();
  const linkedSubmissionId = String(route?.params?.initialSubmissionId || '').trim();
  const linkedSubmissionKind = String(route?.params?.initialSubmissionKind || '').trim().toLowerCase();
  const portalViewerKey = String(session.authUid || user?.employeeDocumentId || user?.employeeId || user?.id || '').trim();
  const [filter, setFilter] = useState<FilterKey>(initialFilter);
  const [credentialsOffsetY, setCredentialsOffsetY] = useState<number | null>(null);
  const [portalState, setPortalState] = useState<PersonnelPortalState | null>(null);
  const [portalStateViewerKey, setPortalStateViewerKey] = useState('');
  const [portalError, setPortalError] = useState('');
  const [linkedSubmissionUnavailable, setLinkedSubmissionUnavailable] = useState(false);
  const [submissionTarget, setSubmissionTarget] = useState<SubmissionTarget | null>(null);
  const [cancellingSubmissionId, setCancellingSubmissionId] = useState('');
  const [viewerSubmission, setViewerSubmission] = useState<PersonnelSubmissionSummary | null>(null);
  const [controlAccess, setControlAccess] = useState<PersonnelControlAccess | null>(null);
  const portalLoadInFlightRef = useRef('');
  const scrollRef = useRef<ScrollView | null>(null);
  const handledPersonnelNotificationRef = useRef('');
  const handledLinkedSubmissionRef = useRef('');
  const activePortalViewerKeyRef = useRef(portalViewerKey);
  activePortalViewerKeyRef.current = portalViewerKey;

  useAndroidNoHistoryFallback(navigation);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter, personnelNotificationId]);

  useEffect(() => {
    let mounted = true;
    let inFlight = false;
    async function load() {
      if (!mounted || inFlight) return;
      inFlight = true;
      try {
        setLoading(true);
        setFileLoadFailed(false);
        const result = await loadPersonnelFileForUser(user);
        if (!mounted) return;
        setEnabled(result.settings.enabled || result.settings.employeeHomeCardEnabled);
        setRecord(result.file);
      } catch {
        if (mounted) {
          setRecord(null);
          setFileLoadFailed(true);
        }
      } finally {
        inFlight = false;
        if (mounted) setLoading(false);
      }
    }
    void load();
    const unsub = navigation?.addListener?.('focus', load);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, session.authUid, user?.employeeId, user?.id, fileRetry]);

  useEffect(() => {
    let mounted = true;
    let inFlight = false;

    async function loadControlAccess() {
      if (session.isViewAsActive) {
        if (mounted) setControlAccess(null);
        return;
      }
      if (!mounted || inFlight) return;
      inFlight = true;
      try {
        const access = await loadPersonnelControlAccess();
        if (!mounted) return;
        setControlAccess(access.allowed === true ? access : null);
      } catch (error: any) {
        const code = String(error?.code || '').toLowerCase();
        if (!code.includes('permission-denied')) {
          console.log('Personnel Control Center access check error:', error);
        }
        if (mounted) setControlAccess(null);
      } finally {
        inFlight = false;
      }
    }

    void loadControlAccess();
    const unsub = navigation?.addListener?.('focus', loadControlAccess);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, session.authUid, session.isViewAsActive]);

  const items = useMemo(() => {
    const source = Array.isArray(record?.items) ? [...record.items] : [];
    const existingKeys = new Set(source.map((item) => String(item.certificateKey || '').trim().toLowerCase()).filter(Boolean));
    (portalState?.requirements || []).forEach((requirement) => {
      if (!requirement.assigned || existingKeys.has(requirement.key)) return;
      source.push({
        certificateKey: requirement.key,
        certificateName: requirement.displayName,
        displayName: requirement.displayName,
        status: 'Missing Required',
        employeeVisibleStatus: 'Missing Required',
        required: true,
        itemType: requirement.key === 'scfhs_license' ? 'License' : requirement.key === 'kfmc_id' ? 'ID' : 'Certificate',
      });
      existingKeys.add(requirement.key);
    });
    const visible = source.filter((item) => matchesFilter(item, filter));
    if (!focusedRequirementKey) return visible;
    return visible.sort((left, right) => {
      const leftFocused = String(left.certificateKey || '').trim().toLowerCase() === focusedRequirementKey ? 0 : 1;
      const rightFocused = String(right.certificateKey || '').trim().toLowerCase() === focusedRequirementKey ? 0 : 1;
      return leftFocused - rightFocused;
    });
  }, [filter, focusedRequirementKey, portalState?.requirements, record?.items]);

  useEffect(() => {
    const signature = `${personnelNotificationId}|${focusedRequirementKey}|${initialFilter}`;
    if (!personnelNotificationId || credentialsOffsetY == null || loading || handledPersonnelNotificationRef.current === signature) return;
    handledPersonnelNotificationRef.current = signature;
    const frame = requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, credentialsOffsetY - 12), animated: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [credentialsOffsetY, focusedRequirementKey, initialFilter, loading, personnelNotificationId]);

  useEffect(() => {
    let mounted = true;

    async function loadPortalState() {
      const requestedViewerKey = portalViewerKey;
      if (session.isViewAsActive) {
        if (mounted) {
          setPortalState(null);
          setPortalStateViewerKey('');
          setPortalError('');
        }
        return;
      }
      if (portalLoadInFlightRef.current === requestedViewerKey) return;
      portalLoadInFlightRef.current = requestedViewerKey;
      try {
        const portal = await loadPersonnelPortalState();
        if (!mounted || activePortalViewerKeyRef.current !== requestedViewerKey) return;
        setPortalStateViewerKey(requestedViewerKey);
        setPortalState(portal);
        setPortalError('');
      } catch (error) {
        console.log('Personnel self-service state load error:', error);
        if (!mounted || activePortalViewerKeyRef.current !== requestedViewerKey) return;
        setPortalState(null);
        setPortalStateViewerKey('');
        setPortalError('Document updates are temporarily unavailable. Your current Personnel File remains unchanged.');
      } finally {
        if (portalLoadInFlightRef.current === requestedViewerKey) portalLoadInFlightRef.current = '';
      }
    }

    void loadPortalState();
    const unsub = navigation?.addListener?.('focus', loadPortalState);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, portalViewerKey, session.isViewAsActive, user?.employeeId, user?.id]);

  // Open only a submission already returned by the authenticated self-service
  // portal. Never fetch an arbitrary document ID or bypass server ownership.
  useEffect(() => {
    if (!linkedSubmissionId) {
      setLinkedSubmissionUnavailable(false);
      return;
    }
    if (!portalState || portalStateViewerKey !== portalViewerKey || session.isViewAsActive || session.isShowcaseActive) return;
    const signature = `${portalViewerKey}|${linkedSubmissionId}|${linkedSubmissionKind}`;
    if (handledLinkedSubmissionRef.current === signature) return;
    handledLinkedSubmissionRef.current = signature;
    const match = portalState.submissions.find((submission) =>
      submission.id === linkedSubmissionId
      && (!linkedSubmissionKind || submission.submissionKind === linkedSubmissionKind));
    if (!match) {
      setLinkedSubmissionUnavailable(true);
      return;
    }
    setLinkedSubmissionUnavailable(false);
    setViewerSubmission(match);
  }, [linkedSubmissionId, linkedSubmissionKind, portalState, portalStateViewerKey, portalViewerKey, session.isViewAsActive, session.isShowcaseActive]);

  const requirementByKey = useMemo(() => new Map((portalState?.requirements || []).map((entry) => [entry.key, entry])), [portalState?.requirements]);
  const pendingByKey = useMemo(() => {
    const map = new Map<string, PersonnelSubmissionSummary>();
    (portalState?.submissions || []).forEach((entry) => {
      if (entry.status !== 'needs_review') return;
      if (!map.has(entry.requirementKey)) map.set(entry.requirementKey, entry);
    });
    return map;
  }, [portalState?.submissions]);

  const reviewFeedbackByKey = useMemo(() => {
    const map = new Map<string, PersonnelSubmissionSummary>();
    (portalState?.submissions || []).forEach((entry) => {
      if (!['changes_requested', 'rejected'].includes(String(entry.status || ''))) return;
      if (!map.has(entry.requirementKey)) map.set(entry.requirementKey, entry);
    });
    return map;
  }, [portalState?.submissions]);

  const approvedByKey = useMemo(() => {
    const map = new Map<string, PersonnelSubmissionSummary>();
    (portalState?.submissions || []).forEach((entry) => {
      if (entry.status !== 'approved' || entry.contentType !== 'application/pdf' || entry.storageAvailable === false) return;
      if (!map.has(entry.requirementKey)) map.set(entry.requirementKey, entry);
    });
    return map;
  }, [portalState?.submissions]);

  async function refreshPortalState() {
    if (session.isViewAsActive) return;
    const requestedViewerKey = portalViewerKey;
    try {
      const next = await loadPersonnelPortalState();
      if (activePortalViewerKeyRef.current !== requestedViewerKey) return;
      setPortalStateViewerKey(requestedViewerKey);
      setPortalState(next);
      setPortalError('');
    } catch (error) {
      console.log('Personnel self-service refresh error:', error);
      setPortalError('Document updates are temporarily unavailable. Your current Personnel File remains unchanged.');
    }
  }

  function openSubmission(item: PersonnelFileItem) {
    if (session.isViewAsActive) return;
    const key = String(item.certificateKey || '').trim().toLowerCase();
    const requirement = requirementByKey.get(key);
    if (!requirement) {
      Alert.alert('Update unavailable', 'This document can’t be updated here yet.');
      return;
    }
    setSubmissionTarget({ item, requirement });
  }

  function confirmCancelSubmission(submission: PersonnelSubmissionSummary) {
    if (cancellingSubmissionId) return;
    Alert.alert(
      'Cancel submission?',
      'The pending document will be removed. Your existing Personnel File record will stay unchanged.',
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Cancel Submission', style: 'destructive', onPress: () => { void cancelSubmission(submission); } },
      ],
    );
  }

  async function cancelSubmission(submission: PersonnelSubmissionSummary) {
    try {
      setCancellingSubmissionId(submission.id);
      await cancelPersonnelSubmission(submission);
      await refreshPortalState();
    } catch (error: any) {
      Alert.alert('Could not cancel', personnelErrorMessage(error, 'The submission could not be cancelled.'));
    } finally {
      setCancellingSubmissionId('');
    }
  }

  const summary = record?.summary || {};
  const hasAction = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0;
  const attentionLabel = buildAttentionLabel(summary);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView ref={scrollRef} contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <>
            <PersonnelHero navigation={navigation} state="loading" />
            <View style={s.loader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loaderText}>Updating your personnel file…</Text></View>
          </>
        ) : fileLoadFailed ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="Personnel File unavailable" subtitle="We couldn't load your personnel file. Please try again." />
            <TouchableOpacity
              style={s.filterChip}
              onPress={() => setFileRetry((value) => value + 1)}
              accessibilityRole="button"
              accessibilityLabel="Retry loading personnel file"
            >
              <Text style={s.filterText}>Try again</Text>
            </TouchableOpacity>
          </>
        ) : !enabled ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="Personnel File unavailable" subtitle="This feature is currently disabled." />
          </>
        ) : !record ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="No personnel file found" subtitle="Your personnel file will appear here when it is ready." />
          </>
        ) : (
          <>
            <PersonnelHero
              navigation={navigation}
              state={hasAction ? 'action' : 'healthy'}
              syncedAt={record.lastSyncedAt || record.updatedAt || record.sourceUpdatedAt}
            />

            {!loading && !session.isViewAsActive && controlAccess?.allowed === true && (
              <TouchableOpacity
                testID="personnel-control-center-entry"
                style={s.reviewerAccessCard}
                onPress={() => navigation.navigate('StaffPersonnelFileLookupScreen', { user })}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Open Personnel File Control Center"
              >
                <View style={s.reviewerAccessIcon}><Ionicons name="shield-checkmark-outline" size={20} color={appearanceColor(colors.navy, 'text')} /></View>
                <View style={s.reviewerAccessCopy}>
                  <Text style={s.reviewerAccessKicker}>AUTHORIZED ACCESS</Text>
                  <Text style={s.reviewerAccessTitle}>Personnel File Control Center</Text>
                  <Text style={s.reviewerAccessSub}>Open the review tools available to your role and current duty assignment.</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.navy, 'text')} />
              </TouchableOpacity>
            )}

            <View style={s.statusGrid} testID="personnel-status-grid">
              <Metric label="Active" value={summary.active || 0} tone="ok" icon="checkmark-circle-outline" />
              <Metric label="Expiring" value={summary.nearlyExpired || 0} tone="warn" icon="time-outline" />
              <Metric label="Expired" value={summary.expired || 0} tone="bad" icon="alert-circle-outline" />
              <Metric label="Missing" value={summary.missingRequired || 0} tone="missing" icon="help-circle-outline" />
              <Metric label="Booked" value={summary.booked || 0} tone="info" icon="ticket-outline" />
            </View>

            {hasAction ? (
              <TouchableOpacity
                style={s.attentionCard}
                onPress={() => setFilter('action')}
                activeOpacity={0.84}
                accessibilityRole="button"
                accessibilityLabel={`Review priority personnel file items. ${attentionLabel}`}
              >
                <View style={s.attentionIcon}><Ionicons name="warning-outline" size={22} color={appearanceColor(colors.coral, 'accent')} /></View>
                <View style={s.attentionBody}>
                  <Text style={s.attentionKicker}>PRIORITY ATTENTION</Text>
                  <Text style={s.attentionTitle}>Review items that need action</Text>
                  <Text style={s.attentionSub}>{attentionLabel}</Text>
                </View>
                <View style={s.attentionAction}>
                  <Text style={s.attentionActionText}>Review</Text>
                  <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.coral, 'accent')} />
                </View>
              </TouchableOpacity>
            ) : (
              <View style={s.healthyRibbon}>
                <View style={s.healthyRibbonIcon}><Ionicons name="shield-checkmark-outline" size={21} color={appearanceColor(colors.sage, 'success')} /></View>
                <View style={s.healthyRibbonBody}>
                  <Text style={s.healthyRibbonTitle}>Compliance looks current</Text>
                  <Text style={s.healthyRibbonSub}>No expired or missing required items are flagged.</Text>
                </View>
              </View>
            )}

            <View style={s.credentialsHead} onLayout={(event) => setCredentialsOffsetY(event.nativeEvent.layout.y)}>
              <View>
                <Text style={s.credentialsKicker}>CREDENTIALS</Text>
                <Text style={s.credentialsTitle}>Your records</Text>
              </View>
              <Text style={s.credentialsCount}>{items.length}</Text>
            </View>

            {!!portalError && !session.isViewAsActive && (
              <View style={s.selfServiceNotice}>
                <Ionicons name="cloud-offline-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.selfServiceNoticeText}>{portalError}</Text>
              </View>
            )}

            {linkedSubmissionUnavailable && !session.isViewAsActive && (
              <View style={s.selfServiceNotice}>
                <Ionicons name="information-circle-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.selfServiceNoticeText}>This submission is no longer available to your account.</Text>
              </View>
            )}

            <View style={s.filterRow}>
              {([
                ['all', 'All'],
                ['action', 'Action'],
                ['expired', 'Expired'],
                ['expiring', 'Expiring'],
                ['active', 'Active'],
                ['booked', 'Booked'],
              ] as Array<[FilterKey, string]>).map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[s.filterChip, filter === key && s.filterChipActive]}
                  onPress={() => setFilter(key)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ selected: filter === key }}
                  accessibilityLabel={`Show ${label.toLowerCase()} personnel file items`}
                >
                  <Text style={[s.filterText, filter === key && s.filterTextActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {items.length ? (
              <TwoColumnGrid>
                {items.map((item, index) => {
                  const key = String(item.certificateKey || '').trim().toLowerCase();
                  const requirement = requirementByKey.get(key);
                  const pending = pendingByKey.get(key) || null;
                  const approved = approvedByKey.get(key) || null;
                  return (
                    <CertificateRow
                      key={`${item.certificateKey || item.certificateName || index}-${index}`}
                      item={item}
                      focused={!!focusedRequirementKey && key === focusedRequirementKey}
                      requirement={requirement}
                      pending={pending}
                      approved={approved}
                      feedback={reviewFeedbackByKey.get(key) || null}
                      canSelfService={!session.isViewAsActive && !portalError}
                      cancelling={!!pending && cancellingSubmissionId === pending.id}
                      onUpdate={() => openSubmission(item)}
                      onView={() => { if (approved) setViewerSubmission(approved); }}
                      onCancelPending={() => { if (pending) confirmCancelSubmission(pending); }}
                    />
                  );
                })}
              </TwoColumnGrid>
            ) : (
              <EmptyBox title="No items" subtitle="No certificates match this filter." />
            )}

          </>
        )}

      </ScrollView>
      <PersonnelSubmissionModal
        visible={!!submissionTarget}
        target={submissionTarget}
        onClose={() => setSubmissionTarget(null)}
        onSubmitted={async () => {
          setSubmissionTarget(null);
          await refreshPortalState();
        }}
      />
      <PersonnelDocumentViewer
        visible={!!viewerSubmission}
        title={viewerSubmission?.requirementName || 'Certificate'}
        submissionId={viewerSubmission?.id || ''}
        submissionKind={viewerSubmission?.submissionKind || 'credential'}
        onClose={() => setViewerSubmission(null)}
        loadPreview={() => loadMyPersonnelSubmissionPreview(viewerSubmission!)}
        loadOriginal={() => loadMyPersonnelSubmissionEvidence(viewerSubmission!)}
      />
    </SafeAreaView>
  );
}

function PersonnelHero({ navigation, state, syncedAt }: { navigation: any; state: 'healthy' | 'action' | 'loading' | 'neutral'; syncedAt?: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 || fontScale > 1.15;
  const showArt = width >= 390 && fontScale <= 1.25;
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  const loading = state === 'loading';
  const statusIcon = hasAction ? 'warning-outline' : healthy ? 'shield-checkmark-outline' : loading ? 'sync-outline' : 'document-text-outline';
  const statusText = hasAction ? 'Action needed' : healthy ? 'Up to date' : loading ? 'Checking' : 'Not available';
  const messageKicker = hasAction ? 'ATTENTION' : healthy ? 'YOUR STATUS' : loading ? 'STATUS CHECK' : 'PERSONNEL FILE';
  const messageTitle = hasAction
    ? 'Some credentials need attention.'
    : healthy
      ? 'Your credentials are current.'
      : loading
        ? 'Refreshing your credential status.'
        : 'Your credentials will appear here.';
  const messageSub = hasAction
    ? 'Review expired or missing records below.'
    : healthy
      ? 'Everything important is easy to scan below.'
      : loading
        ? 'Your current records will appear shortly.'
        : 'DutySync will show them when the file is available.';

  return (
    <LinearGradient colors={[colors.navy, '#0A2A52']} style={[s.hero, compact && s.heroCompact]}>
      <View pointerEvents="none" style={s.heroOrbTop} />
      <View pointerEvents="none" style={s.heroOrbBottom} />

      <View style={s.heroTop}>
        <TouchableOpacity
          style={s.heroBack}
          onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          activeOpacity={0.82}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroHeading}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={s.heroKicker}>COMPLIANCE PASSPORT</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.72}
            maxFontSizeMultiplier={1.15}
            style={s.heroTitle}
          >
            Personnel File
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.76}
            maxFontSizeMultiplier={1.15}
            style={s.heroSubtitle}
          >
            {loading ? 'Checking your current records' : syncedAt ? `Updated ${formatHumanDate(syncedAt)}` : 'Certificates and expiry status'}
          </Text>
        </View>
      </View>

      <View style={s.heroMetaRow}>
        <View style={[s.heroStatus, hasAction ? s.heroStatusAlert : healthy ? s.heroStatusHealthy : s.heroStatusNeutral]}>
          <Ionicons name={statusIcon} size={15} color="#fff" />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={s.heroStatusText}>{statusText}</Text>
        </View>
        {!compact && <Text numberOfLines={1} style={s.heroMetaText}>Private credential overview</Text>}
      </View>

      <View style={[s.heroBody, !showArt && s.heroBodyNoArt]}>
        <View style={s.heroMessage}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={s.heroMessageKicker}>{messageKicker}</Text>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.15} style={s.heroMessageTitle}>{messageTitle}</Text>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.2} style={s.heroMessageSub}>{messageSub}</Text>
        </View>
        {showArt && <PassportArt state={state} />}
      </View>
    </LinearGradient>
  );
}

function PassportArt({ state }: { state: 'healthy' | 'action' | 'loading' | 'neutral' }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  return (
    <View style={s.passportArt} pointerEvents="none">
      <View style={s.passportGlow} />
      <View style={[s.passportSheet, s.passportSheetBack]} />
      <View style={s.passportSheet}>
        <View style={s.passportBand} />
        <View style={s.passportPhoto}><Ionicons name="person-outline" size={22} color={appearanceColor("#667B96", 'secondary')} /></View>
        <View style={s.passportLines}>
          <View style={[s.passportLine, { width: '82%' }]} />
          <View style={[s.passportLine, { width: '64%' }]} />
          <View style={[s.passportLine, { width: '72%' }]} />
        </View>
      </View>
      <View style={[s.passportBadge, hasAction ? s.passportBadgeAlert : healthy ? s.passportBadgeHealthy : s.passportBadgeNeutral]}>
        <Ionicons name={hasAction ? 'alert-outline' : healthy ? 'checkmark' : state === 'loading' ? 'sync-outline' : 'document-text-outline'} size={23} color="#fff" />
      </View>
    </View>
  );
}

function Metric({ label, value, tone, icon }: { label: string; value: any; tone: MetricTone; icon: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const visual = metricVisual(tone);
  return (
    <View style={[s.metricCard, { backgroundColor: appearance.color(visual.surface, 'surface'), borderColor: appearance.color(visual.border, 'border') }]}>
      <View style={[s.metricIcon, { backgroundColor: appearance.color(visual.iconSurface, tone === 'ok' ? 'successSoft' : tone === 'warn' ? 'warningSoft' : tone === 'bad' || tone === 'missing' ? 'dangerSoft' : 'violetSoft') }]}><Ionicons name={icon} size={16} color={appearance.color(visual.color, tone === 'ok' ? 'success' : tone === 'warn' ? 'warning' : tone === 'bad' || tone === 'missing' ? 'danger' : 'violet')} /></View>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[s.metricValue, { color: appearance.color(visual.color, tone === 'ok' ? 'success' : tone === 'warn' ? 'warning' : tone === 'bad' || tone === 'missing' ? 'danger' : 'violet') }]}>{String(value || 0)}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.66} maxFontSizeMultiplier={1.08} style={s.metricLabel}>{label}</Text>
      <View style={[s.metricSignal, { backgroundColor: appearance.color(visual.color, tone === 'ok' ? 'success' : tone === 'warn' ? 'warning' : tone === 'bad' || tone === 'missing' ? 'danger' : 'violet') }]} />
    </View>
  );
}

function TwoColumnGrid({ children }: { children: React.ReactNode }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const nodes = React.Children.toArray(children);
  const rows: React.ReactNode[][] = [];
  for (let index = 0; index < nodes.length; index += 2) rows.push(nodes.slice(index, index + 2));

  return (
    <View style={s.itemsGrid}>
      {rows.map((row, rowIndex) => (
        <View key={`credential-row-${rowIndex}`} style={s.itemsGridRow}>
          {row.map((child, itemIndex) => (
            <View key={(child as any)?.key || `${rowIndex}-${itemIndex}`} style={s.itemGridCell}>
              {child}
            </View>
          ))}
          {row.length === 1 && <View style={s.itemGridSpacer} pointerEvents="none" />}
        </View>
      ))}
    </View>
  );
}

function CertificateRow({
  item,
  focused,
  requirement,
  pending,
  approved,
  feedback,
  canSelfService,
  cancelling,
  onUpdate,
  onView,
  onCancelPending,
}: {
  item: PersonnelFileItem;
  focused: boolean;
  requirement?: PersonnelPortalRequirement;
  pending?: PersonnelSubmissionSummary | null;
  approved?: PersonnelSubmissionSummary | null;
  feedback?: PersonnelSubmissionSummary | null;
  canSelfService: boolean;
  cancelling: boolean;
  onUpdate: () => void;
  onView: () => void;
  onCancelPending: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  const visual = statusVisual(status);
  const title = String(item.certificateName || item.displayName || item.certificate || item.certificateKey || 'Certificate');
  const expiryAvailable = !!item.expiryDate;
  const canReplace = requirement?.canSubmitReplacement === true || status === 'missing';
  const canBook = requirement?.bookable === true;
  const showAction = canSelfService && !!requirement && !pending && (canReplace || canBook);
  return (
    <View style={[s.itemCard, focused && s.itemCardFocused, { borderColor: appearance.color(focused ? colors.purple : visual.border, focused ? 'violet' : 'border'), backgroundColor: appearance.color(visual.surface, 'surface') }]}>
      <View style={s.itemCardTop}>
        <View style={[s.itemIcon, { backgroundColor: visual.iconSurface }]}>
          <Ionicons name={visual.icon as any} size={19} color={visual.color} />
        </View>
        <View style={[s.statusPill, { backgroundColor: visual.pillSurface }]}>
          <Ionicons name={visual.icon as any} size={11} color={visual.color} />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.66}
            maxFontSizeMultiplier={1.08}
            style={[s.statusText, { color: visual.color }]}
          >
            {personnelStatusLabel(item.status || item.employeeVisibleStatus)}
          </Text>
        </View>
      </View>
      <View style={s.itemBody}>
        <Text style={s.itemTitle} numberOfLines={2} maxFontSizeMultiplier={1.15}>{title}</Text>
        <View style={s.itemMetaRow}>
          <View style={s.itemMeta}>
            <Ionicons name="calendar-outline" size={15} color={appearanceColor(colors.mutedText, 'secondary')} />
            <Text style={s.itemSub}>{expiryAvailable ? `Expires ${formatHumanDate(item.expiryDate)}` : 'Expiry not on file'}</Text>
          </View>
          {!!item.bookingDate && (
            <View style={s.itemMeta}>
              <Ionicons name="ticket-outline" size={15} color={appearanceColor(colors.mutedText, 'secondary')} />
              <Text style={s.itemSub}>Booked {formatHumanDate(item.bookingDate)}</Text>
            </View>
          )}
        </View>
        {!!item.itemType && <Text style={s.itemType}>{String(item.itemType)}</Text>}

        {!!approved && (
          <TouchableOpacity style={s.viewDocumentBtn} onPress={onView} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`View ${title}`}>
            <Ionicons name="document-text-outline" size={17} color={appearanceColor("#5C4DAF", 'violet')} />
            <Text style={s.viewDocumentText}>View PDF</Text>
          </TouchableOpacity>
        )}

        {!!feedback && !pending && (
          <View style={feedback.status === 'changes_requested' ? s.reviewFeedbackRow : s.reviewFeedbackRejectedRow}>
            <View style={s.reviewFeedbackIcon}><Ionicons name={feedback.status === 'changes_requested' ? 'return-down-back-outline' : 'close-circle-outline'} size={17} color={feedback.status === 'changes_requested' ? appearanceColor('#8F5A00', 'warning') : appearanceColor('#B9443A', 'danger')} /></View>
            <View style={s.reviewFeedbackCopy}>
              <Text style={feedback.status === 'changes_requested' ? s.reviewFeedbackTitle : s.reviewFeedbackRejectedTitle}>
                {feedback.submissionKind === 'booking'
                  ? feedback.status === 'changes_requested' ? 'Booking correction requested' : 'Booking rejected'
                  : feedback.status === 'changes_requested' ? 'New document requested' : 'Previous submission rejected'}
              </Text>
              <Text style={s.reviewFeedbackText}>{personnelReviewerFeedbackMessage(feedback.reviewReason, feedback.status)}</Text>
            </View>
          </View>
        )}

        {!!pending && (
          <View style={s.pendingSubmissionRow}>
            <View style={s.pendingSubmissionCopy}>
              <View style={s.pendingSubmissionTitleRow}>
                <Ionicons name="hourglass-outline" size={15} color={appearanceColor("#5C4DAF", 'violet')} />
                <Text style={s.pendingSubmissionTitle}>{pending.submissionKind === 'booking' ? 'Booking pending' : 'Replacement pending'}</Text>
              </View>
              <Text style={s.pendingSubmissionMeta} numberOfLines={1}>{pending.submissionKind === 'booking' ? 'Booking date · Awaiting approval or rejection' : `${pending.fileName || 'Document'} · Review required`}</Text>
            </View>
            <TouchableOpacity
              style={s.pendingCancelBtn}
              onPress={onCancelPending}
              disabled={cancelling}
              hitSlop={TAP_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`Cancel pending ${title} submission`}
            >
              {cancelling ? <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} /> : <Text style={s.pendingCancelText}>Cancel</Text>}
            </TouchableOpacity>
          </View>
        )}

        {showAction && (
          <TouchableOpacity style={s.updateDocumentBtn} onPress={onUpdate} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`Update ${title}`}>
            <Ionicons name="cloud-upload-outline" size={17} color={appearanceColor(colors.navy, 'text')} />
            <Text style={s.updateDocumentText}>{canReplace && canBook ? 'Update or add booking' : canBook ? 'Add booking' : 'Upload replacement'}</Text>
            <Ionicons name="chevron-forward" size={16} color={appearanceColor(colors.navy, 'text')} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function PersonnelSubmissionModal({ visible, target, onClose, onSubmitted }: { visible: boolean; target: SubmissionTarget | null; onClose: () => void; onSubmitted: () => Promise<void> | void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.personnelFile);
  const s = appearance.styles;
  const requirement = target?.requirement || null;
  const item = target?.item || null;
  const currentStatus = normalizePersonnelStatus(item?.status || item?.employeeVisibleStatus);
  const replacementAllowed = requirement?.canSubmitReplacement === true || currentStatus === 'missing';
  const bookingAllowed = requirement?.bookable === true;
  const [submissionKind, setSubmissionKind] = useState<'credential' | 'booking'>('credential');
  const [evidence, setEvidence] = useState<PersonnelPickedEvidence | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const modalAlert = useDutySyncModalAlert();

  useEffect(() => {
    modalAlert.dismiss();
    if (!visible) return;
    setSubmissionKind(replacementAllowed ? 'credential' : 'booking');
    setEvidence(null);
    setSelectedDate(null);
    setShowDatePicker(false);
    setBusy(false);
  }, [modalAlert.dismiss, replacementAllowed, target?.requirement.key, visible]);

  if (!target || !requirement || !item) return null;
  const title = String(item.certificateName || item.displayName || requirement.displayName || 'Personnel File item');
  const bookingAttachmentRequired = submissionKind === 'booking' && requirement.bookingRules?.attachmentRequired === true;
  const bookingMinimumDate = personnelDateFromIso(requirement.bookingRules?.minimumBookingDate) || new Date(new Date().setHours(0, 0, 0, 0));
  const canSubmit = submissionKind === 'booking'
    ? !!selectedDate && (!bookingAttachmentRequired || !!evidence) && !busy
    : !!evidence && !busy;

  async function chooseDocument() {
    try {
      const picked = await pickPersonnelEvidence(bookingAttachmentRequired ? { documentType: 'image_or_pdf' } : requirement);
      if (!picked) return;
      setEvidence(picked);
    } catch (error: any) {
      modalAlert.showAlert('File not accepted', personnelUploadErrorMessage(error, 'Select another PDF or image.'), undefined, { tone: 'warning' });
    }
  }

  async function submit() {
    if (!canSubmit) return;
    if (submissionKind === 'credential' && !evidence) return;
    try {
      setBusy(true);
      const dateKey = selectedDate ? toPersonnelIsoDate(selectedDate) : null;
      const submitted = await submitPersonnelEvidence({
        submissionKind,
        requirementKey: requirement.key,
        expiryDate: null,
        bookingDate: submissionKind === 'booking' ? dateKey : null,
        evidence: submissionKind === 'credential' || bookingAttachmentRequired ? evidence : null,
      });
      const approved = submitted?.status === 'approved';
      modalAlert.showAlert(
        submissionKind === 'booking' ? 'Booking submitted' : approved ? 'Certificate approved' : 'Submitted for review',
        submissionKind === 'booking'
          ? bookingAttachmentRequired
            ? 'Your Life Support booking date and attachment were sent for review.'
            : 'Your booking date was sent for review.'
          : approved
            ? 'Your Personnel File has been updated. The approved certificate is now ready for Personnel filing.'
            : 'Your current Personnel File remains active while the document is reviewed.',
        [{ text: 'Done', onPress: () => { void onSubmitted(); } }],
        { tone: 'success' },
      );
    } catch (error: any) {
      modalAlert.showAlert('Submission failed', personnelErrorMessage(error, 'The document could not be submitted. Please try again.'), undefined, { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy || modalAlert.visible ? undefined : onClose}>
      <KeyboardAvoidingView style={s.submissionBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.submissionSheet}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            contentContainerStyle={s.submissionScroll}
          >
          <View style={s.submissionHandle} />
          <View style={s.submissionHeader}>
            <View style={s.submissionHeaderIcon}><Ionicons name="shield-checkmark-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View>
            <View style={s.submissionHeaderCopy}>
              <Text style={s.submissionKicker}>PERSONNEL UPDATE</Text>
              <Text style={s.submissionTitle}>{title}</Text>
              <Text style={s.submissionSubtitle}>Your existing approved record stays active while this update is reviewed.</Text>
            </View>
            <TouchableOpacity style={s.submissionCloseBtn} onPress={onClose} disabled={busy} accessibilityRole="button" accessibilityLabel="Close personnel update">
              <Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} />
            </TouchableOpacity>
          </View>

          {replacementAllowed && bookingAllowed && (
            <View style={s.submissionSegmentRow}>
              <TouchableOpacity style={[s.submissionSegment, submissionKind === 'credential' && s.submissionSegmentActive]} onPress={() => { setSubmissionKind('credential'); setEvidence(null); setSelectedDate(null); }} disabled={busy}>
                <Ionicons name="document-text-outline" size={16} color={submissionKind === 'credential' ? '#fff' : appearanceColor(colors.navy, 'text')} />
                <Text style={[s.submissionSegmentText, submissionKind === 'credential' && s.submissionSegmentTextActive]}>Replacement</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.submissionSegment, submissionKind === 'booking' && s.submissionSegmentActive]} onPress={() => { setSubmissionKind('booking'); setEvidence(null); setSelectedDate(null); }} disabled={busy}>
                <Ionicons name="ticket-outline" size={16} color={submissionKind === 'booking' ? '#fff' : appearanceColor(colors.navy, 'text')} />
                <Text style={[s.submissionSegmentText, submissionKind === 'booking' && s.submissionSegmentTextActive]}>Booking</Text>
              </TouchableOpacity>
            </View>
          )}

          {submissionKind === 'credential' && (
            <TouchableOpacity style={s.filePickerCard} onPress={() => { void chooseDocument(); }} disabled={busy} activeOpacity={0.86} accessibilityRole="button">
              <View style={s.filePickerIcon}><Ionicons name={evidence ? 'checkmark-circle-outline' : 'cloud-upload-outline'} size={23} color={evidence ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.navy, 'text')} /></View>
              <View style={s.filePickerCopy}>
                <Text style={s.filePickerTitle}>{evidence ? evidence.fileName : requirement.documentType === 'image_or_pdf' ? 'Choose PDF or image' : 'Choose PDF'}</Text>
                <Text style={s.filePickerSubtitle}>{evidence ? `${formatPersonnelBytes(evidence.byteSize)} · Ready to submit` : requirement.documentType === 'image_or_pdf' ? 'PDF, JPG, JPEG or PNG · up to 5 MB' : 'PDF · up to 5 MB'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.navy, 'text')} />
            </TouchableOpacity>
          )}

          {submissionKind === 'booking' ? (
            <>
              {bookingAttachmentRequired ? (
                <TouchableOpacity style={s.filePickerCard} onPress={() => { void chooseDocument(); }} disabled={busy} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel="Choose Life Support booking attachment">
                  <View style={s.filePickerIcon}><Ionicons name={evidence ? 'checkmark-circle-outline' : 'attach-outline'} size={23} color={evidence ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.navy, 'text')} /></View>
                  <View style={s.filePickerCopy}>
                    <Text style={s.filePickerTitle}>{evidence ? evidence.fileName : 'Choose booking attachment'}</Text>
                    <Text style={s.filePickerSubtitle}>{evidence ? `${formatPersonnelBytes(evidence.byteSize)} · Ready to submit` : 'Required · PDF, JPG, JPEG or PNG · up to 5 MB'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.navy, 'text')} />
                </TouchableOpacity>
              ) : null}
              <Text style={s.manualDateHint}>
                {bookingAttachmentRequired
                  ? requirement.bookingRules?.cutoffPassed
                    ? `The previous Life Support intake window is closed. Earliest available booking date: ${formatHumanDate(requirement.bookingRules?.minimumBookingDate)} (${requirement.bookingRules?.targetPeriodLabel || 'next eligible period'}).`
                    : `Life Support bookings are available from ${formatHumanDate(requirement.bookingRules?.minimumBookingDate)}. Requests for ${requirement.bookingRules?.targetPeriodLabel || 'the next period'} close on ${formatHumanDate(requirement.bookingRules?.intakeCutoffDate)}.`
                  : 'Enter the confirmed booking date.'}
              </Text>
              <Text style={s.submissionFieldLabel}>Confirmed booking date</Text>
              <TouchableOpacity style={s.submissionDateBtn} onPress={() => setShowDatePicker(true)} disabled={busy} accessibilityRole="button">
                <Ionicons name="calendar-outline" size={18} color={appearanceColor(colors.navy, 'text')} />
                <Text style={[s.submissionDateText, !selectedDate && s.submissionPlaceholder]}>{selectedDate ? selectedDate.toLocaleDateString() : 'Select date'}</Text>
              </TouchableOpacity>
            </>
          ) : evidence ? (
            <View style={s.inspectionCard}>
              <View style={s.inspectionHeader}>
                <Ionicons name="sparkles-outline" size={19} color={appearanceColor("#5C4DAF", 'violet')} />
                <Text style={s.inspectionTitle}>Ready to check</Text>
              </View>
              <Text style={s.inspectionSummary}>DutySync will read the document and apply the approved expiry rules when you submit.</Text>
            </View>
          ) : null}

          {showDatePicker && (
            <DateTimePicker
              value={selectedDate || bookingMinimumDate}
              mode="date"
              minimumDate={bookingMinimumDate}
              onChange={(_, date) => { setShowDatePicker(false); if (date) setSelectedDate(date); }}
            />
          )}

          <TouchableOpacity style={[s.submitDocumentBtn, !canSubmit && s.submitDocumentBtnDisabled]} onPress={() => { void submit(); }} disabled={!canSubmit} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send-outline" size={18} color="#fff" />}
            <Text style={s.submitDocumentText}>{busy ? 'Checking document...' : submissionKind === 'booking' ? 'Submit Booking' : 'Submit Certificate'}</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
        {modalAlert.element}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function toPersonnelIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function personnelDateFromIso(value?: string | null) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatPersonnelBytes(value: number) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function matchesFilter(item: PersonnelFileItem, filter: FilterKey) {
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  if (filter === 'all') return true;
  if (filter === 'action') return status === 'expired' || status === 'missing' || status === 'nearly_expired';
  if (filter === 'expired') return status === 'expired' || status === 'missing';
  if (filter === 'expiring') return status === 'nearly_expired';
  if (filter === 'active') return status === 'active';
  if (filter === 'booked') return status === 'booked';
  return true;
}

function buildAttentionLabel(summary: PersonnelFileRecord['summary'] = {}) {
  const parts: string[] = [];
  const expired = Number(summary?.expired || 0);
  const missing = Number(summary?.missingRequired || 0);
  const expiring = Number(summary?.nearlyExpired || 0);
  if (expired > 0) parts.push(`${expired} expired`);
  if (missing > 0) parts.push(`${missing} missing required`);
  if (expiring > 0) parts.push(`${expiring} expiring soon`);
  return parts.length ? parts.join(' • ') : 'Review the records currently flagged for action.';
}

function metricVisual(tone: MetricTone) {
  if (tone === 'ok') return { color: '#2B7655', surface: '#F0F8F3', border: 'rgba(60,155,115,0.15)', iconSurface: '#DFF2E7' };
  if (tone === 'warn') return { color: '#9A6500', surface: '#FFF8EA', border: 'rgba(245,166,35,0.18)', iconSurface: '#FFEBC4' };
  if (tone === 'bad') return { color: '#B9443A', surface: '#FFF2EF', border: 'rgba(228,82,74,0.17)', iconSurface: '#FFE0DB' };
  if (tone === 'missing') return { color: '#A64D45', surface: '#FFF5F2', border: 'rgba(255,111,97,0.17)', iconSurface: '#FFE8E3' };
  return { color: '#5C4DAF', surface: '#F7F4FE', border: 'rgba(102,81,199,0.16)', iconSurface: '#EAE5FC' };
}

function statusVisual(status: string) {
  if (status === 'active') {
    return { color: '#2B7655', surface: '#FFFFFF', border: 'rgba(60,155,115,0.14)', iconSurface: colors.sageSoft, pillSurface: '#EAF6EF', icon: 'checkmark-circle-outline' };
  }
  if (status === 'expired') {
    return { color: '#B9443A', surface: '#FFFDFC', border: 'rgba(228,82,74,0.22)', iconSurface: '#FFE6E2', pillSurface: '#FFEAE7', icon: 'alert-circle-outline' };
  }
  if (status === 'missing') {
    return { color: '#B9443A', surface: '#FFFDFC', border: 'rgba(228,82,74,0.22)', iconSurface: '#FFE6E2', pillSurface: '#FFEAE7', icon: 'help-circle-outline' };
  }
  if (status === 'booked') {
    return { color: '#5C4DAF', surface: '#FFFFFF', border: 'rgba(102,81,199,0.15)', iconSurface: colors.purpleSoft, pillSurface: '#F0ECFC', icon: 'ticket-outline' };
  }
  return { color: '#8F5A00', surface: '#FFFFFF', border: 'rgba(245,166,35,0.18)', iconSurface: colors.amberSoft, pillSurface: '#FFF3DB', icon: 'time-outline' };
}

const baseReviewedStyles = StyleSheet.create({
  scrollContent: { width: '100%', maxWidth: 960, alignSelf: 'center', paddingBottom: 44, gap: 12 },
  loader: { minHeight: 130, backgroundColor: '#fff', borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loaderText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },

  hero: { borderRadius: 28, padding: 16, overflow: 'hidden', position: 'relative', ...shadow.soft },
  heroCompact: { borderRadius: 24, padding: 14 },
  heroOrbTop: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -86, top: -118, backgroundColor: 'rgba(102,81,199,0.14)' },
  heroOrbBottom: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -78, bottom: -98, backgroundColor: 'rgba(255,111,97,0.07)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroBack: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroHeading: { flex: 1, minWidth: 0 },
  heroKicker: { color: '#A7B9CF', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: '#fff', fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 1, letterSpacing: -0.45 },
  heroSubtitle: { color: '#B9C8DB', fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  heroMetaRow: { minHeight: 32, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroMetaText: { flexShrink: 1, color: 'rgba(214,225,238,0.62)', fontSize: 10.5, fontWeight: '700', textAlign: 'right' },
  heroStatus: { minHeight: 31, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  heroStatusAlert: { backgroundColor: 'rgba(255,111,97,0.18)', borderColor: 'rgba(255,140,128,0.25)' },
  heroStatusHealthy: { backgroundColor: 'rgba(60,155,115,0.16)', borderColor: 'rgba(126,217,170,0.25)' },
  heroStatusNeutral: { backgroundColor: 'rgba(157,180,207,0.14)', borderColor: 'rgba(185,200,219,0.20)' },
  heroStatusText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  heroBody: { minHeight: 94, marginTop: 8, flexDirection: 'row', alignItems: 'center' },
  heroBodyNoArt: { minHeight: 88 },
  heroMessage: { flex: 1, minWidth: 0, paddingRight: 8 },
  heroMessageKicker: { color: '#FF9D91', fontSize: 9, lineHeight: 12, fontWeight: '900', letterSpacing: 0.85 },
  heroMessageTitle: { color: '#fff', fontSize: 17.5, lineHeight: 21, fontWeight: '900', marginTop: 3, letterSpacing: -0.25 },
  heroMessageSub: { color: '#B9C8DB', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 5 },
  passportArt: { width: 104, height: 94, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  passportGlow: { position: 'absolute', width: 90, height: 90, borderRadius: 45, backgroundColor: 'rgba(102,81,199,0.14)' },
  passportSheet: { position: 'absolute', width: 78, height: 62, borderRadius: 13, backgroundColor: '#F7F4FE', right: 8, bottom: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', padding: 7 },
  passportSheetBack: { right: 16, bottom: 22, opacity: 0.28, transform: [{ rotate: '-7deg' }] },
  passportBand: { height: 7, width: 24, borderRadius: 4, backgroundColor: '#8575D8', marginBottom: 6 },
  passportPhoto: { width: 26, height: 26, borderRadius: 9, backgroundColor: '#E8E3FA', alignItems: 'center', justifyContent: 'center' },
  passportLines: { position: 'absolute', left: 40, right: 7, top: 24, gap: 5 },
  passportLine: { height: 3, borderRadius: 2, backgroundColor: '#B9B5D6' },
  passportBadge: { position: 'absolute', right: 0, bottom: 4, width: 36, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.navy },
  passportBadgeAlert: { backgroundColor: colors.coral },
  passportBadgeHealthy: { backgroundColor: colors.sage },
  passportBadgeNeutral: { backgroundColor: '#71859D' },

  statusGrid: { width: '100%', flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  metricCard: { flex: 1, minWidth: 0, minHeight: 86, borderRadius: 18, paddingHorizontal: 5, paddingTop: 8, paddingBottom: 12, borderWidth: 1, alignItems: 'center', overflow: 'hidden' },
  metricIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 4, letterSpacing: -0.4 },
  metricLabel: { width: '100%', color: colors.text, fontSize: 9.5, lineHeight: 12, fontWeight: '900', marginTop: 1, textAlign: 'center' },
  metricSignal: { position: 'absolute', left: 7, right: 7, bottom: 6, height: 3, borderRadius: 2, opacity: 0.62 },

  attentionCard: { minHeight: 92, borderRadius: 25, backgroundColor: '#FFF5F1', borderWidth: 1, borderColor: 'rgba(255,111,97,0.2)', padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11 },
  attentionIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  attentionBody: { flex: 1, minWidth: 0 },
  attentionKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
  attentionTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 },
  attentionSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 17, marginTop: 4 },
  attentionAction: { minHeight: 44, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderColor: colors.lightBorder },
  attentionActionText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  healthyRibbon: { minHeight: 76, borderRadius: 23, backgroundColor: '#F1F8F4', borderWidth: 1, borderColor: 'rgba(60,155,115,0.15)', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  healthyRibbonIcon: { width: 46, height: 46, borderRadius: 17, backgroundColor: '#E0F2E7', alignItems: 'center', justifyContent: 'center' },
  healthyRibbonBody: { flex: 1, minWidth: 0 },
  healthyRibbonTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  healthyRibbonSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 17, marginTop: 3 },

  credentialsHead: { minHeight: 50, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 3 },
  credentialsKicker: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  credentialsTitle: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 2, letterSpacing: -0.4 },
  credentialsCount: { color: colors.mutedText, fontSize: 13, fontWeight: '900', paddingBottom: 3 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  filterChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900' },
  filterTextActive: { color: '#fff' },

  itemsGrid: { width: '100%', gap: 10 },
  itemsGridRow: { width: '100%', flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  itemGridCell: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
  itemGridSpacer: { flex: 1, minWidth: 0 },
  itemCard: { flex: 1, minHeight: 188, borderRadius: 22, borderWidth: 1, padding: 11 },
  itemCardFocused: { borderWidth: 2, shadowColor: '#5C4DAF', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  itemCardTop: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  itemIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  itemBody: { flex: 1, minWidth: 0, marginTop: 9 },
  itemTitle: { color: colors.text, fontSize: 13.5, lineHeight: 17, fontWeight: '900', minHeight: 34 },
  statusPill: { flexShrink: 1, maxWidth: '72%', minHeight: 27, borderRadius: 999, paddingHorizontal: 7, flexDirection: 'row', gap: 3, alignItems: 'center', justifyContent: 'center' },
  statusText: { flexShrink: 1, fontSize: 9.5, fontWeight: '900' },
  itemMetaRow: { gap: 5, marginTop: 7 },
  itemMeta: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  itemSub: { flexShrink: 1, color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  itemType: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 6, opacity: 0.82 },
  viewDocumentBtn: { minHeight: 40, marginTop: 10, borderRadius: 14, paddingHorizontal: 10, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  viewDocumentText: { color: '#5C4DAF', fontSize: 10.5, fontWeight: '900' },
  selfServiceNotice: { minHeight: 54, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#FFF6F2', borderWidth: 1, borderColor: 'rgba(198,91,78,0.18)' },
  selfServiceNoticeText: { flex: 1, color: '#7C554F', fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  pendingSubmissionRow: { marginTop: 9, minHeight: 54, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: '#F5F2FF', borderWidth: 1, borderColor: '#E2DCF8', gap: 7 },
  pendingSubmissionCopy: { flex: 1, minWidth: 0 },
  pendingSubmissionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pendingSubmissionTitle: { color: '#5141A9', fontSize: 11.5, fontWeight: '900' },
  pendingSubmissionMeta: { marginTop: 3, color: '#6E6880', fontSize: 10.5, lineHeight: 14, fontWeight: '700' },
  pendingCancelBtn: { alignSelf: 'flex-start', minHeight: 34, minWidth: 58, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#E2DCEB' },
  pendingCancelText: { color: colors.coral, fontSize: 10.5, fontWeight: '900' },
  reviewFeedbackRow: { marginTop: 10, minHeight: 58, borderRadius: 17, padding: 10, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  reviewFeedbackRejectedRow: { marginTop: 10, minHeight: 58, borderRadius: 17, padding: 10, backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F0D0CA', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  reviewFeedbackIcon: { width: 30, height: 30, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.72)', alignItems: 'center', justifyContent: 'center' },
  reviewFeedbackCopy: { flex: 1, minWidth: 0 },
  reviewFeedbackTitle: { color: '#8F5A00', fontSize: 11.5, fontWeight: '900' },
  reviewFeedbackRejectedTitle: { color: '#B9443A', fontSize: 11.5, fontWeight: '900' },
  reviewFeedbackText: { color: '#6F6250', fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 3 },
  reviewerAccessCard: { minHeight: 76, borderRadius: 22, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DCE5EF', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewerAccessIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#E4ECF5', alignItems: 'center', justifyContent: 'center' },
  reviewerAccessCopy: { flex: 1, minWidth: 0 },
  reviewerAccessKicker: { color: '#5C4DAF', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.7 },
  reviewerAccessTitle: { color: colors.navy, fontSize: 13.5, fontWeight: '900', marginTop: 2 },
  reviewerAccessSub: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 3 },
  updateDocumentBtn: { minHeight: 42, marginTop: 10, borderRadius: 14, paddingHorizontal: 9, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF', flexDirection: 'row', alignItems: 'center', gap: 5 },
  updateDocumentText: { flex: 1, color: colors.navy, fontSize: 10.5, lineHeight: 14, fontWeight: '900' },
  submissionBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4,14,30,0.42)' },
  submissionSheet: { maxHeight: '92%', borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: '#FFFDFC', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, ...shadow.soft },
  submissionScroll: { paddingBottom: 16 },
  submissionHandle: { width: 42, height: 5, borderRadius: 3, alignSelf: 'center', backgroundColor: '#D8DCE3', marginBottom: 14 },
  submissionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginBottom: 14 },
  submissionHeaderIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF0F7' },
  submissionHeaderCopy: { flex: 1, minWidth: 0 },
  submissionKicker: { color: '#5C4DAF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  submissionTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  submissionSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 4 },
  submissionCloseBtn: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F3F6' },
  submissionSegmentRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  submissionSegment: { flex: 1, minHeight: 44, borderRadius: 15, borderWidth: 1, borderColor: '#DDE2E8', backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  submissionSegmentActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  submissionSegmentText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  submissionSegmentTextActive: { color: '#fff' },
  submissionFieldLabel: { color: colors.navy, fontSize: 11.5, fontWeight: '900', marginBottom: 7, marginTop: 2 },
  submissionFieldAfterFile: { marginTop: 14 },
  manualDateHint: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginBottom: 7 },
  submissionOptional: { color: colors.mutedText, fontWeight: '700' },
  submissionDateBtn: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: '#DCE2E9', backgroundColor: '#FAFCFE', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  submissionDateText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  submissionPlaceholder: { color: colors.mutedText },
  submissionInput: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: '#DCE2E9', backgroundColor: '#FAFCFE', paddingHorizontal: 13, color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 12 },
  filePickerCard: { minHeight: 76, borderRadius: 20, borderWidth: 1, borderColor: '#DCE3EC', backgroundColor: '#F8FAFC', padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  filePickerIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#EAF0F7', alignItems: 'center', justifyContent: 'center' },
  filePickerCopy: { flex: 1, minWidth: 0 },
  filePickerTitle: { color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  filePickerSubtitle: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 3 },
  ocrNotice: { marginTop: 10, borderRadius: 16, padding: 10, backgroundColor: '#F5F2FF', borderWidth: 1, borderColor: '#E1DCF7', flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  ocrNoticeText: { flex: 1, color: '#5D5679', fontSize: 10.5, lineHeight: 15, fontWeight: '700' },
  autoDateCard: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: '#D9E9E0', backgroundColor: '#F4FAF6', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 12 },
  autoDateCopy: { flex: 1 },
  autoDateLabel: { color: colors.sage, fontSize: 10, fontWeight: '900', letterSpacing: 0.25 },
  autoDateValue: { color: colors.navy, fontSize: 12.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  inspectionCard: { marginTop: 10, borderRadius: 17, padding: 11, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E1DCF7', gap: 7 },
  inspectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  inspectionTitle: { flex: 1, color: colors.navy, fontSize: 12, fontWeight: '900' },
  inspectionSummary: { flex: 1, color: '#5D5679', fontSize: 10.5, lineHeight: 15, fontWeight: '700' },
  inspectionSignals: { gap: 3 },
  inspectionSignal: { color: '#514E63', fontSize: 10.5, lineHeight: 15, fontWeight: '700' },
  copyValueRow: { marginTop: 2, borderRadius: 13, padding: 9, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E0F1' },
  copyValueLabel: { color: '#746B98', fontSize: 9.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.45 },
  copyValueText: { color: colors.navy, fontSize: 13, lineHeight: 19, fontWeight: '900', marginTop: 3 },
  copyHint: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginTop: 2 },
  submitDocumentBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, ...shadow.soft },
  submitDocumentBtnDisabled: { opacity: 0.48 },
  submitDocumentText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
});
