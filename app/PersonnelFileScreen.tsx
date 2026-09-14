import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { EmptyBox, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  PersonnelFileItem,
  PersonnelFileRecord,
  loadPersonnelFileForUser,
  normalizePersonnelStatus,
  personnelStatusLabel,
} from './personnelFileService';
import AdaptiveGrid from './components/AdaptiveGrid';
import {
  cancelPersonnelSubmission,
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

export default function PersonnelFileScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const [record, setRecord] = useState<PersonnelFileRecord | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [portalState, setPortalState] = useState<PersonnelPortalState | null>(null);
  const [portalError, setPortalError] = useState('');
  const [submissionTarget, setSubmissionTarget] = useState<SubmissionTarget | null>(null);
  const [cancellingSubmissionId, setCancellingSubmissionId] = useState('');

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        setLoading(true);
        const result = await loadPersonnelFileForUser(user);
        if (!mounted) return;
        setEnabled(result.settings.enabled || result.settings.employeeHomeCardEnabled);
        setRecord(result.file);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    const unsub = navigation?.addListener?.('focus', load);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, user?.employeeId, user?.id]);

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
    return source.filter((item) => matchesFilter(item, filter));
  }, [filter, portalState?.requirements, record?.items]);

  useEffect(() => {
    let mounted = true;

    async function loadPortalState() {
      if (session.isViewAsActive) {
        if (mounted) {
          setPortalState(null);
          setPortalError('');
        }
        return;
      }
      try {
        const portal = await loadPersonnelPortalState();
        if (!mounted) return;
        setPortalState(portal);
        setPortalError('');
      } catch (error) {
        console.log('Personnel self-service state load error:', error);
        if (!mounted) return;
        setPortalState(null);
        setPortalError('Document updates are temporarily unavailable. Your current Personnel File remains unchanged.');
      }
    }

    void loadPortalState();
    const unsub = navigation?.addListener?.('focus', loadPortalState);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, session.isViewAsActive, user?.employeeId, user?.id]);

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

  async function refreshPortalState() {
    if (session.isViewAsActive) return;
    try {
      const next = await loadPersonnelPortalState();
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
      Alert.alert('Update unavailable', 'This requirement is not configured for self-service updates yet.');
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
      Alert.alert('Could not cancel', String(error?.message || 'The submission could not be cancelled.'));
    } finally {
      setCancellingSubmissionId('');
    }
  }

  const summary = record?.summary || {};
  const hasAction = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0;
  const attentionLabel = buildAttentionLabel(summary);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <>
            <PersonnelHero navigation={navigation} state="loading" />
            <View style={s.loader}><ActivityIndicator color={colors.coral} /><Text style={s.loaderText}>Updating your personnel file…</Text></View>
          </>
        ) : !enabled ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="Personnel File unavailable" subtitle="This feature is currently disabled." />
          </>
        ) : !record ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="No personnel file found" subtitle="Your personnel file will appear here after the next sync." />
          </>
        ) : (
          <>
            <PersonnelHero
              navigation={navigation}
              state={hasAction ? 'action' : 'healthy'}
              syncedAt={record.lastSyncedAt || record.updatedAt || record.sourceUpdatedAt}
            />

            <AdaptiveGrid minItemWidth={100} maxColumns={3} gap={10} testID="personnel-status-grid">
              <Metric label="Active" value={summary.active || 0} tone="ok" icon="checkmark-circle-outline" />
              <Metric label="Expiring" value={summary.nearlyExpired || 0} tone="warn" icon="time-outline" />
              <Metric label="Expired" value={summary.expired || 0} tone="bad" icon="alert-circle-outline" />
              <Metric label="Missing" value={summary.missingRequired || 0} tone="missing" icon="help-circle-outline" />
              <Metric label="Booked" value={summary.booked || 0} tone="info" icon="ticket-outline" />
            </AdaptiveGrid>

            {hasAction ? (
              <TouchableOpacity
                style={s.attentionCard}
                onPress={() => setFilter('action')}
                activeOpacity={0.84}
                accessibilityRole="button"
                accessibilityLabel={`Review priority personnel file items. ${attentionLabel}`}
              >
                <View style={s.attentionIcon}><Ionicons name="warning-outline" size={22} color={colors.coral} /></View>
                <View style={s.attentionBody}>
                  <Text style={s.attentionKicker}>PRIORITY ATTENTION</Text>
                  <Text style={s.attentionTitle}>Review items that need action</Text>
                  <Text style={s.attentionSub}>{attentionLabel}</Text>
                </View>
                <View style={s.attentionAction}>
                  <Text style={s.attentionActionText}>Review</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.coral} />
                </View>
              </TouchableOpacity>
            ) : (
              <View style={s.healthyRibbon}>
                <View style={s.healthyRibbonIcon}><Ionicons name="shield-checkmark-outline" size={21} color={colors.sage} /></View>
                <View style={s.healthyRibbonBody}>
                  <Text style={s.healthyRibbonTitle}>Compliance looks current</Text>
                  <Text style={s.healthyRibbonSub}>No expired or missing required items are flagged.</Text>
                </View>
              </View>
            )}

            <View style={s.credentialsHead}>
              <View>
                <Text style={s.credentialsKicker}>CREDENTIALS</Text>
                <Text style={s.credentialsTitle}>Your records</Text>
              </View>
              <Text style={s.credentialsCount}>{items.length}</Text>
            </View>

            {!!portalError && !session.isViewAsActive && (
              <View style={s.selfServiceNotice}>
                <Ionicons name="cloud-offline-outline" size={18} color={colors.coral} />
                <Text style={s.selfServiceNoticeText}>{portalError}</Text>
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
              <View style={s.itemsWrap}>
                {items.map((item, index) => {
                  const key = String(item.certificateKey || '').trim().toLowerCase();
                  const requirement = requirementByKey.get(key);
                  const pending = pendingByKey.get(key) || null;
                  return (
                    <CertificateRow
                      key={`${item.certificateKey || item.certificateName || index}-${index}`}
                      item={item}
                      requirement={requirement}
                      pending={pending}
                      feedback={reviewFeedbackByKey.get(key) || null}
                      canSelfService={!session.isViewAsActive && !portalError}
                      cancelling={!!pending && cancellingSubmissionId === pending.id}
                      onUpdate={() => openSubmission(item)}
                      onCancelPending={() => { if (pending) confirmCancelSubmission(pending); }}
                    />
                  );
                })}
              </View>
            ) : (
              <EmptyBox title="No items" subtitle="No certificates match this filter." />
            )}

            {!session.isViewAsActive && (
              <TouchableOpacity
                style={s.reviewerAccessCard}
                onPress={() => navigation.navigate('StaffPersonnelFileLookupScreen', { user })}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Open Personnel File reviewer access"
              >
                <View style={s.reviewerAccessIcon}><Ionicons name="shield-checkmark-outline" size={20} color={colors.navy} /></View>
                <View style={s.reviewerAccessCopy}>
                  <Text style={s.reviewerAccessKicker}>AUTHORIZED REVIEWERS</Text>
                  <Text style={s.reviewerAccessTitle}>Personnel File Control Center</Text>
                  <Text style={s.reviewerAccessSub}>Reviewer access is verified by the server, including today’s effective 9Q duty.</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.navy} />
              </TouchableOpacity>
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
    </SafeAreaView>
  );
}

function PersonnelHero({ navigation, state, syncedAt }: { navigation: any; state: 'healthy' | 'action' | 'loading' | 'neutral'; syncedAt?: any }) {
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  const loading = state === 'loading';
  const statusIcon = hasAction ? 'warning-outline' : healthy ? 'shield-checkmark-outline' : loading ? 'sync-outline' : 'document-text-outline';
  const statusText = hasAction ? 'Action needed' : healthy ? 'Up to date' : loading ? 'Checking' : 'Not available';
  const messageKicker = hasAction ? 'ATTENTION' : healthy ? 'YOUR STATUS' : loading ? 'STATUS CHECK' : 'PERSONNEL FILE';
  const messageTitle = hasAction
    ? 'Keep your credentials ready for work.'
    : healthy
      ? 'Your compliance passport is in good shape.'
      : loading
        ? 'Updating your compliance passport.'
        : 'Your records are not available yet.';
  const messageSub = hasAction
    ? 'Expired or missing required records need review.'
    : healthy
      ? 'Important credentials remain easy to scan below.'
      : loading
        ? 'Your current records will appear here shortly.'
        : 'DutySync will show your credentials here when the file is available.';
  return (
    <LinearGradient colors={[colors.navy, '#0A2A52']} style={s.hero}>
      <View style={s.heroTop}>
        <TouchableOpacity
          style={s.heroBack}
          onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          activeOpacity={0.82}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={21} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroHeading}>
          <Text style={s.heroKicker}>COMPLIANCE PASSPORT</Text>
          <Text style={s.heroTitle}>Personnel File</Text>
          <Text style={s.heroSubtitle}>{loading ? 'Checking your current records' : syncedAt ? `Last synced ${formatHumanDate(syncedAt)}` : 'Certificates and expiry status'}</Text>
        </View>
        <View style={[s.heroStatus, hasAction ? s.heroStatusAlert : healthy ? s.heroStatusHealthy : s.heroStatusNeutral]}>
          <Ionicons name={statusIcon} size={18} color="#fff" />
          <Text style={s.heroStatusText}>{statusText}</Text>
        </View>
      </View>

      <View style={s.heroBody}>
        <View style={s.heroMessage}>
          <Text style={s.heroMessageKicker}>{messageKicker}</Text>
          <Text style={s.heroMessageTitle}>{messageTitle}</Text>
          <Text style={s.heroMessageSub}>{messageSub}</Text>
        </View>
        <PassportArt state={state} />
      </View>
    </LinearGradient>
  );
}

function PassportArt({ state }: { state: 'healthy' | 'action' | 'loading' | 'neutral' }) {
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  return (
    <View style={s.passportArt} pointerEvents="none">
      <View style={s.passportGlow} />
      <View style={[s.passportSheet, s.passportSheetBack]} />
      <View style={s.passportSheet}>
        <View style={s.passportBand} />
        <View style={s.passportPhoto}><Ionicons name="person-outline" size={22} color="#667B96" /></View>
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
  const visual = metricVisual(tone);
  return (
    <View style={[s.metricCard, { backgroundColor: visual.surface, borderColor: visual.border }]}>
      <View style={[s.metricIcon, { backgroundColor: visual.iconSurface }]}><Ionicons name={icon} size={18} color={visual.color} /></View>
      <Text style={[s.metricValue, { color: visual.color }]}>{String(value || 0)}</Text>
      <Text style={s.metricLabel}>{label}</Text>
      <View style={[s.metricSignal, { backgroundColor: visual.color }]} />
    </View>
  );
}

function CertificateRow({
  item,
  requirement,
  pending,
  feedback,
  canSelfService,
  cancelling,
  onUpdate,
  onCancelPending,
}: {
  item: PersonnelFileItem;
  requirement?: PersonnelPortalRequirement;
  pending?: PersonnelSubmissionSummary | null;
  feedback?: PersonnelSubmissionSummary | null;
  canSelfService: boolean;
  cancelling: boolean;
  onUpdate: () => void;
  onCancelPending: () => void;
}) {
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  const visual = statusVisual(status);
  const title = String(item.certificateName || item.displayName || item.certificate || item.certificateKey || 'Certificate');
  const expiryAvailable = !!item.expiryDate;
  const canReplace = requirement?.canSubmitReplacement === true || status === 'missing';
  const canBook = requirement?.bookable === true;
  const showAction = canSelfService && !!requirement && !pending && (canReplace || canBook);
  return (
    <View style={[s.itemCard, { borderColor: visual.border, backgroundColor: visual.surface }]}>
      <View style={[s.itemIcon, { backgroundColor: visual.iconSurface }]}>
        <Ionicons name={visual.icon as any} size={21} color={visual.color} />
      </View>
      <View style={s.itemBody}>
        <View style={s.itemTop}>
          <Text style={s.itemTitle} numberOfLines={2}>{title}</Text>
          <View style={[s.statusPill, { backgroundColor: visual.pillSurface }]}>
            <Ionicons name={visual.icon as any} size={13} color={visual.color} />
            <Text style={[s.statusText, { color: visual.color }]}>{personnelStatusLabel(item.status || item.employeeVisibleStatus)}</Text>
          </View>
        </View>
        <View style={s.itemMetaRow}>
          <View style={s.itemMeta}>
            <Ionicons name="calendar-outline" size={15} color={colors.mutedText} />
            <Text style={s.itemSub}>{expiryAvailable ? `Expires ${formatHumanDate(item.expiryDate)}` : 'Expiry not on file'}</Text>
          </View>
          {!!item.bookingDate && (
            <View style={s.itemMeta}>
              <Ionicons name="ticket-outline" size={15} color={colors.mutedText} />
              <Text style={s.itemSub}>Booked {formatHumanDate(item.bookingDate)}</Text>
            </View>
          )}
        </View>
        {!!item.itemType && <Text style={s.itemType}>{String(item.itemType)}</Text>}

        {!!feedback && !pending && (
          <View style={feedback.status === 'changes_requested' ? s.reviewFeedbackRow : s.reviewFeedbackRejectedRow}>
            <View style={s.reviewFeedbackIcon}><Ionicons name={feedback.status === 'changes_requested' ? 'return-down-back-outline' : 'close-circle-outline'} size={17} color={feedback.status === 'changes_requested' ? '#8F5A00' : '#B9443A'} /></View>
            <View style={s.reviewFeedbackCopy}>
              <Text style={feedback.status === 'changes_requested' ? s.reviewFeedbackTitle : s.reviewFeedbackRejectedTitle}>{feedback.status === 'changes_requested' ? 'New document requested' : 'Previous submission rejected'}</Text>
              <Text style={s.reviewFeedbackText}>{feedback.reviewReason || (feedback.status === 'changes_requested' ? 'Please upload a new document for review.' : 'You can submit another document when this requirement is eligible.')}</Text>
            </View>
          </View>
        )}

        {!!pending && (
          <View style={s.pendingSubmissionRow}>
            <View style={s.pendingSubmissionCopy}>
              <View style={s.pendingSubmissionTitleRow}>
                <Ionicons name="hourglass-outline" size={15} color="#5C4DAF" />
                <Text style={s.pendingSubmissionTitle}>{pending.submissionKind === 'booking' ? 'Booking evidence pending' : 'Replacement pending'}</Text>
              </View>
              <Text style={s.pendingSubmissionMeta} numberOfLines={1}>{pending.fileName || 'Document'} · Review required</Text>
            </View>
            <TouchableOpacity
              style={s.pendingCancelBtn}
              onPress={onCancelPending}
              disabled={cancelling}
              hitSlop={TAP_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`Cancel pending ${title} submission`}
            >
              {cancelling ? <ActivityIndicator size="small" color={colors.coral} /> : <Text style={s.pendingCancelText}>Cancel</Text>}
            </TouchableOpacity>
          </View>
        )}

        {showAction && (
          <TouchableOpacity style={s.updateDocumentBtn} onPress={onUpdate} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`Update ${title}`}>
            <Ionicons name="cloud-upload-outline" size={17} color={colors.navy} />
            <Text style={s.updateDocumentText}>{canReplace && canBook ? 'Update or add booking' : canBook ? 'Add booking evidence' : 'Upload replacement'}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.navy} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function PersonnelSubmissionModal({ visible, target, onClose, onSubmitted }: { visible: boolean; target: SubmissionTarget | null; onClose: () => void; onSubmitted: () => Promise<void> | void }) {
  const requirement = target?.requirement || null;
  const item = target?.item || null;
  const currentStatus = normalizePersonnelStatus(item?.status || item?.employeeVisibleStatus);
  const replacementAllowed = requirement?.canSubmitReplacement === true || currentStatus === 'missing';
  const bookingAllowed = requirement?.bookable === true;
  const [submissionKind, setSubmissionKind] = useState<'credential' | 'booking'>('credential');
  const [evidence, setEvidence] = useState<PersonnelPickedEvidence | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [verificationUrl, setVerificationUrl] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSubmissionKind(replacementAllowed ? 'credential' : 'booking');
    setEvidence(null);
    setSelectedDate(null);
    setShowDatePicker(false);
    setVerificationUrl('');
    setBusy(false);
  }, [replacementAllowed, target?.requirement.key, visible]);

  if (!target || !requirement || !item) return null;
  const title = String(item.certificateName || item.displayName || requirement.displayName || 'Personnel File item');
  const expiryRequired = submissionKind === 'credential' && requirement.expiryRequired !== false;
  const canSubmit = !!evidence && (!expiryRequired || !!selectedDate) && (submissionKind !== 'booking' || !!selectedDate) && !busy;

  async function chooseDocument() {
    try {
      const picked = await pickPersonnelEvidence(requirement);
      if (picked) setEvidence(picked);
    } catch (error: any) {
      Alert.alert('File not accepted', String(error?.message || 'Select another PDF or image.'));
    }
  }

  async function submit() {
    if (!canSubmit || !evidence) return;
    try {
      setBusy(true);
      const dateKey = selectedDate ? toPersonnelIsoDate(selectedDate) : null;
      await submitPersonnelEvidence({
        submissionKind,
        requirementKey: requirement.key,
        expiryDate: submissionKind === 'credential' ? dateKey : null,
        bookingDate: submissionKind === 'booking' ? dateKey : null,
        verificationUrl,
        evidence,
      });
      Alert.alert('Submitted for review', 'Your current Personnel File remains active until this submission is reviewed and approved.');
      await onSubmitted();
    } catch (error: any) {
      Alert.alert('Submission failed', String(error?.message || 'The document could not be submitted. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <View style={s.submissionBackdrop}>
        <View style={s.submissionSheet}>
          <View style={s.submissionHandle} />
          <View style={s.submissionHeader}>
            <View style={s.submissionHeaderIcon}><Ionicons name="shield-checkmark-outline" size={22} color={colors.navy} /></View>
            <View style={s.submissionHeaderCopy}>
              <Text style={s.submissionKicker}>SECURE PERSONNEL UPDATE</Text>
              <Text style={s.submissionTitle}>{title}</Text>
              <Text style={s.submissionSubtitle}>Your existing approved record stays active while this update is reviewed.</Text>
            </View>
            <TouchableOpacity style={s.submissionCloseBtn} onPress={onClose} disabled={busy} accessibilityRole="button" accessibilityLabel="Close personnel update">
              <Ionicons name="close" size={20} color={colors.navy} />
            </TouchableOpacity>
          </View>

          {replacementAllowed && bookingAllowed && (
            <View style={s.submissionSegmentRow}>
              <TouchableOpacity style={[s.submissionSegment, submissionKind === 'credential' && s.submissionSegmentActive]} onPress={() => { setSubmissionKind('credential'); setSelectedDate(null); }} disabled={busy}>
                <Ionicons name="document-text-outline" size={16} color={submissionKind === 'credential' ? '#fff' : colors.navy} />
                <Text style={[s.submissionSegmentText, submissionKind === 'credential' && s.submissionSegmentTextActive]}>Replacement</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.submissionSegment, submissionKind === 'booking' && s.submissionSegmentActive]} onPress={() => { setSubmissionKind('booking'); setSelectedDate(null); }} disabled={busy}>
                <Ionicons name="ticket-outline" size={16} color={submissionKind === 'booking' ? '#fff' : colors.navy} />
                <Text style={[s.submissionSegmentText, submissionKind === 'booking' && s.submissionSegmentTextActive]}>Booking</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={s.submissionFieldLabel}>{submissionKind === 'booking' ? 'Confirmed booking date' : requirement.expiryRequired !== false ? 'New expiry date' : 'Document date'}</Text>
          <TouchableOpacity style={s.submissionDateBtn} onPress={() => setShowDatePicker(true)} disabled={busy} accessibilityRole="button">
            <Ionicons name="calendar-outline" size={18} color={colors.navy} />
            <Text style={[s.submissionDateText, !selectedDate && s.submissionPlaceholder]}>{selectedDate ? selectedDate.toLocaleDateString() : 'Select date'}</Text>
          </TouchableOpacity>
          {showDatePicker && (
            <DateTimePicker
              value={selectedDate || new Date()}
              mode="date"
              minimumDate={new Date(new Date().setHours(0, 0, 0, 0))}
              onChange={(_, date) => { setShowDatePicker(false); if (date) setSelectedDate(date); }}
            />
          )}

          {submissionKind === 'credential' && requirement.officialVerificationEligible && (
            <>
              <Text style={s.submissionFieldLabel}>Verification link <Text style={s.submissionOptional}>(optional)</Text></Text>
              <TextInput
                value={verificationUrl}
                onChangeText={setVerificationUrl}
                placeholder="https://official-verification-site/..."
                placeholderTextColor={colors.mutedText}
                style={s.submissionInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!busy}
              />
            </>
          )}

          <TouchableOpacity style={s.filePickerCard} onPress={() => { void chooseDocument(); }} disabled={busy} activeOpacity={0.86} accessibilityRole="button">
            <View style={s.filePickerIcon}><Ionicons name={evidence ? 'checkmark-circle-outline' : 'cloud-upload-outline'} size={23} color={evidence ? colors.sage : colors.navy} /></View>
            <View style={s.filePickerCopy}>
              <Text style={s.filePickerTitle}>{evidence ? evidence.fileName : requirement.documentType === 'image_or_pdf' ? 'Choose PDF or image' : 'Choose PDF'}</Text>
              <Text style={s.filePickerSubtitle}>{evidence ? `${formatPersonnelBytes(evidence.byteSize)} · Ready to submit` : requirement.documentType === 'image_or_pdf' ? 'PDF, JPG, JPEG or PNG · up to 5 MB' : 'PDF · up to 5 MB'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.navy} />
          </TouchableOpacity>

          {!!evidence?.ocrText && (
            <View style={s.ocrNotice}>
              <Ionicons name="scan-outline" size={17} color="#5C4DAF" />
              <Text style={s.ocrNoticeText}>Image text pre-check completed. Final approval still requires Personnel File review.</Text>
            </View>
          )}

          <TouchableOpacity style={[s.submitDocumentBtn, !canSubmit && s.submitDocumentBtnDisabled]} onPress={() => { void submit(); }} disabled={!canSubmit} accessibilityRole="button">
            {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send-outline" size={18} color="#fff" />}
            <Text style={s.submitDocumentText}>{busy ? 'Submitting securely...' : submissionKind === 'booking' ? 'Submit Booking Evidence' : 'Submit for Review'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

function toPersonnelIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

const s = StyleSheet.create({
  scrollContent: { paddingBottom: 44, gap: 14 },
  loader: { minHeight: 130, backgroundColor: '#fff', borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loaderText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },

  hero: { borderRadius: 30, padding: 18, overflow: 'hidden', ...shadow.soft },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  heroBack: { width: 46, height: 46, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroHeading: { flex: 1, minWidth: 0, paddingTop: 1 },
  heroKicker: { color: '#A7B9CF', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.25 },
  heroTitle: { color: '#fff', fontSize: 24, fontWeight: '900', marginTop: 3, letterSpacing: -0.4 },
  heroSubtitle: { color: '#B9C8DB', fontSize: 12.5, fontWeight: '700', marginTop: 4, lineHeight: 17 },
  heroStatus: { minHeight: 40, borderRadius: 16, paddingHorizontal: 11, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  heroStatusAlert: { backgroundColor: 'rgba(255,111,97,0.18)', borderColor: 'rgba(255,140,128,0.25)' },
  heroStatusHealthy: { backgroundColor: 'rgba(60,155,115,0.16)', borderColor: 'rgba(126,217,170,0.25)' },
  heroStatusNeutral: { backgroundColor: 'rgba(157,180,207,0.14)', borderColor: 'rgba(185,200,219,0.20)' },
  heroStatusText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  heroBody: { minHeight: 144, marginTop: 13, flexDirection: 'row', alignItems: 'center' },
  heroMessage: { flex: 1, minWidth: 0, paddingRight: 10 },
  heroMessageKicker: { color: '#FF8C80', fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  heroMessageTitle: { color: '#fff', fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 4, letterSpacing: -0.3 },
  heroMessageSub: { color: '#B9C8DB', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 7 },
  passportArt: { width: 132, height: 128, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  passportGlow: { position: 'absolute', width: 122, height: 122, borderRadius: 61, backgroundColor: 'rgba(102,81,199,0.13)' },
  passportSheet: { position: 'absolute', width: 94, height: 76, borderRadius: 15, backgroundColor: '#F7F4FE', right: 11, bottom: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', padding: 9 },
  passportSheetBack: { right: 21, bottom: 29, opacity: 0.28, transform: [{ rotate: '-7deg' }] },
  passportBand: { height: 9, width: 28, borderRadius: 5, backgroundColor: '#8575D8', marginBottom: 7 },
  passportPhoto: { width: 31, height: 31, borderRadius: 11, backgroundColor: '#E8E3FA', alignItems: 'center', justifyContent: 'center' },
  passportLines: { position: 'absolute', left: 48, right: 9, top: 29, gap: 6 },
  passportLine: { height: 4, borderRadius: 2, backgroundColor: '#B9B5D6' },
  passportBadge: { position: 'absolute', right: 0, bottom: 8, width: 43, height: 43, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.navy },
  passportBadgeAlert: { backgroundColor: colors.coral },
  passportBadgeHealthy: { backgroundColor: colors.sage },
  passportBadgeNeutral: { backgroundColor: '#71859D' },

  metricCard: { minHeight: 120, borderRadius: 24, padding: 13, borderWidth: 1, overflow: 'hidden' },
  metricIcon: { width: 36, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 26, fontWeight: '900', marginTop: 12, letterSpacing: -0.7 },
  metricLabel: { color: colors.text, fontSize: 12.5, fontWeight: '900', marginTop: 2 },
  metricSignal: { position: 'absolute', left: 13, right: 13, bottom: 10, height: 4, borderRadius: 2, opacity: 0.65 },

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

  itemsWrap: { gap: 10 },
  itemCard: { minHeight: 102, borderRadius: 24, borderWidth: 1, padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  itemIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  itemBody: { flex: 1, minWidth: 0 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' },
  itemTitle: { flex: 1, color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  statusPill: { minHeight: 30, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center' },
  statusText: { fontSize: 11.5, fontWeight: '900' },
  itemMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  itemSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800' },
  itemType: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 7, opacity: 0.8 },
  selfServiceNotice: { minHeight: 54, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#FFF6F2', borderWidth: 1, borderColor: 'rgba(198,91,78,0.18)' },
  selfServiceNoticeText: { flex: 1, color: '#7C554F', fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  pendingSubmissionRow: { marginTop: 10, minHeight: 54, borderRadius: 17, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#F5F2FF', borderWidth: 1, borderColor: '#E2DCF8', flexDirection: 'row', alignItems: 'center', gap: 8 },
  pendingSubmissionCopy: { flex: 1, minWidth: 0 },
  pendingSubmissionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pendingSubmissionTitle: { color: '#5141A9', fontSize: 11.5, fontWeight: '900' },
  pendingSubmissionMeta: { marginTop: 3, color: '#6E6880', fontSize: 10.5, lineHeight: 14, fontWeight: '700' },
  pendingCancelBtn: { minHeight: 38, minWidth: 58, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#E2DCEB' },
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
  updateDocumentBtn: { minHeight: 44, marginTop: 10, borderRadius: 15, paddingHorizontal: 11, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF', flexDirection: 'row', alignItems: 'center', gap: 7 },
  updateDocumentText: { flex: 1, color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  submissionBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4,14,30,0.42)' },
  submissionSheet: { maxHeight: '92%', borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: '#FFFDFC', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 28, ...shadow.soft },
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
  submitDocumentBtn: { minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, ...shadow.soft },
  submitDocumentBtnDisabled: { opacity: 0.48 },
  submitDocumentText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
});
