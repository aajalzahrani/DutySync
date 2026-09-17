import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from './icons/DutySyncIonicons';

import { showSystemAlert } from './AppAlert';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, formatHumanDate, ui } from './DutySyncUI';
import AdaptiveGrid from './components/AdaptiveGrid';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import {
  assignPersonnelRequirement,
  loadPersonnelComplianceReport,
  loadPersonnelControlHome,
  loadPersonnelEmployeeControlState,
  inspectPersonnelEvidenceForEmployee,
  loadPersonnelRecentAudit,
  loadPersonnelRequirementCatalog,
  loadPersonnelSubmissionEvidence,
  loadPersonnelVerificationSources,
  openPersonnelPdfEvidence,
  personnelCallableDateLabel,
  personnelEvidenceDataUri,
  removePersonnelRequirement,
  recheckPersonnelSubmissionVerification,
  retryPersonnelStorageCleanup,
  reviewPersonnelSubmission,
  savePersonnelRequirement,
  savePersonnelVerificationSource,
  submitPersonnelCredentialForEmployee,
  type PersonnelAuditEvent,
  type PersonnelComplianceReport,
  type PersonnelComplianceRow,
  type PersonnelControlHome,
  type PersonnelControlSubmission,
  type PersonnelEmployeeControlState,
  type PersonnelRequirement,
  type PersonnelSubmissionEvidence,
  type PersonnelVerificationSource,
} from './personnelControlCenterService';
import {
  pickPersonnelEvidence,
  type PersonnelEvidenceInspection,
  type PersonnelPickedEvidence,
} from './personnelSubmissionService';

const HIT = { top: 8, bottom: 8, left: 8, right: 8 } as const;
type TabKey = 'review' | 'compliance' | 'requirements' | 'audit';
type QueueFilter = 'all' | 'credential' | 'booking' | 'precheck';
type ComplianceFilter = 'all' | 'action' | 'expired' | 'expiring' | 'missing' | 'compliant';

function num(value: any) { return Number(value || 0); }
function clean(value: any) { return String(value || '').trim(); }
function lower(value: any) { return clean(value).toLowerCase(); }
function pretty(value: any) { return clean(value).replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()); }
function controlRequirementKey(value: any) { return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function dateFromKey(value: string) {
  const match = clean(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}
function bytesLabel(value: any) {
  const bytes = num(value);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errorMessage(error: any, fallback: string) {
  const code = lower(error?.code || error?.message);
  if (code.includes('permission-denied')) return 'Personnel File Control Center access is not active for this account.';
  if (code.includes('unauthenticated')) return 'Please sign in again to continue.';
  return fallback;
}

function verificationStatusCopy(status: any) {
  const value = lower(status);
  if (value === 'officially_verified') return { title: 'Officially verified', detail: 'The official provider result matched the submitted certificate.', tone: 'ok' as const };
  if (value === 'official_invalid') return { title: 'Official verification failed', detail: 'The official source reported this certificate ID as invalid.', tone: 'bad' as const };
  if (value === 'official_mismatch') return { title: 'Official result needs attention', detail: 'The official record was found, but one or more certificate details did not match.', tone: 'bad' as const };
  if (value === 'preliminary_match') return { title: 'Preliminary check passed', detail: 'The certificate details and verification link matched. Complete the official check before approval if needed.', tone: 'ok' as const };
  if (value === 'preliminary_mismatch') return { title: 'Preliminary check needs attention', detail: 'One or more certificate details did not match.', tone: 'bad' as const };
  if (value === 'source_unavailable') return { title: 'Provider unavailable', detail: 'The automatic check could not be completed. Use the official verification page below.', tone: 'warn' as const };
  if (value === 'assisted') return { title: 'Official check ready', detail: 'Open the official verification page below to complete verification.', tone: 'purple' as const };
  return { title: 'Under review', detail: 'Review the document and verification result before applying the update.', tone: 'purple' as const };
}

const HEART_VERIFICATION_KEYS = new Set(['bls_certificate', 'acls_certificate', 'pals_certificate', 'nrp_certificate']);

function compactReviewDigits(value: any, length: number) {
  const digits = clean(value).replace(/\D/g, '');
  return digits.length === length ? digits : '';
}

function reviewerVerificationReference(submission: PersonnelControlSubmission, verification: PersonnelControlSubmission['verification']) {
  const provider = lower(verification?.provider);
  const explicit = clean(verification?.lookupValue);
  const explicitIsValid = provider !== 'aha' || (/\d/.test(explicit) && !['international', 'myecards', 'student', 'employer', 'verify', 'ecard', 'ecards'].includes(lower(explicit)));
  if (explicit && explicitIsValid) return { label: clean(verification?.lookupLabel) || 'Certificate number', value: explicit };

  const signal = `${clean(submission.ocrText)} ${clean(verification?.barcodeValue)} ${clean(verification?.directUrl)}`;
  if (provider === 'sha' || /saudi\s+heart\s+association|shacpr\.org\.sa|e\s*certificate/i.test(signal)) {
    const match = signal.match(/\be\s*certificate\s*(?:id|number|no\.?)\s*[:#]?\s*((?:\d[\s-]*){8,18})/i)
      || signal.match(/\becertificate\s*(?:id|number|no\.?)\s*[:#]?\s*((?:\d[\s-]*){8,18})/i);
    const value = clean(match?.[1]).replace(/\D/g, '');
    if (value.length >= 8 && value.length <= 18) return { label: 'eCertificate ID', value };
  }

  if (provider === 'aha' || /american\s+heart\s+association|ecards\.heart\.org|\becard\b|\baha\b/i.test(signal)) {
    const urlMatch = signal.match(/[?&](?:ecard|ecardcode|ecard_code|code|card|cardid|card_id|certificate|certificateid|certificate_id|id)=([A-Za-z0-9-]{6,40})/i);
    if (urlMatch?.[1]) {
      try {
        const value = clean(decodeURIComponent(urlMatch[1]));
        if (value) return { label: 'eCard Code', value };
      } catch {}
    }
    const labeled = signal.match(/\becard\s*(?:code|id)?\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i)
      || signal.match(/\b(?:card|certificate)\s*(?:code|id)\s*[:#]?\s*([A-Za-z0-9-]{6,40})\b/i);
    if (labeled?.[1]) return { label: 'eCard Code', value: clean(labeled[1]) };

    const numeric: string[] = [];
    const numericPattern = /(?:^|[^\d])((?:\d[\s-]*){12})(?!\d)/g;
    let numericMatch: RegExpExecArray | null;
    while ((numericMatch = numericPattern.exec(signal)) !== null) {
      const value = compactReviewDigits(numericMatch[1], 12);
      if (value) numeric.push(value);
    }
    const unique = Array.from(new Set(numeric));
    if (unique.length === 1) return { label: 'eCard Code', value: unique[0] };
  }
  return null;
}

async function openOfficialUrl(url: any) {
  const value = clean(url);
  if (!/^https:\/\//i.test(value)) {
    showSystemAlert('Official page unavailable', 'DutySync did not receive a valid HTTPS verification link.');
    return;
  }
  try {
    await Linking.openURL(value);
  } catch {
    showSystemAlert('Could not open official page', 'The verification website could not be opened on this device. Try again or use the displayed certificate number on the provider website.');
  }
}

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

export default function StaffPersonnelFileLookupScreen({ navigation }: any) {
  const session = useAppSession();
  useAndroidNoHistoryFallback(navigation);
  const [home, setHome] = useState<PersonnelControlHome | null>(null);
  const [tab, setTab] = useState<TabKey>('review');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [selectedSubmission, setSelectedSubmission] = useState<PersonnelControlSubmission | null>(null);
  const [report, setReport] = useState<PersonnelComplianceReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [complianceFilter, setComplianceFilter] = useState<ComplianceFilter>('all');
  const [staffSearch, setStaffSearch] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<PersonnelComplianceRow | null>(null);
  const [employeeState, setEmployeeState] = useState<PersonnelEmployeeControlState | null>(null);
  const [employeeLoading, setEmployeeLoading] = useState(false);
  const [requirements, setRequirements] = useState<PersonnelRequirement[]>([]);
  const [sources, setSources] = useState<PersonnelVerificationSource[]>([]);
  const [requirementsLoading, setRequirementsLoading] = useState(false);
  const [requirementsError, setRequirementsError] = useState('');
  const [editingRequirement, setEditingRequirement] = useState<PersonnelRequirement | null | 'new'>(null);
  const [audit, setAudit] = useState<PersonnelAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [cleanupBusyId, setCleanupBusyId] = useState('');

  async function refreshHome() {
    try {
      setLoading(true);
      setError('');
      const next = await loadPersonnelControlHome();
      setHome(next);
    } catch (loadError) {
      console.log('Personnel Control Center load error:', loadError);
      setHome(null);
      setError(errorMessage(loadError, 'Personnel File Control Center could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshHome();
    const unsubscribe = navigation?.addListener?.('focus', refreshHome);
    return () => unsubscribe?.();
  }, [navigation]);

  async function ensureCompliance() {
    if (report || reportLoading) return;
    try {
      setReportLoading(true);
      setReportError('');
      setReport(await loadPersonnelComplianceReport());
    } catch (loadError) {
      console.log('Personnel compliance report error:', loadError);
      setReportError('Compliance report could not be loaded.');
    } finally {
      setReportLoading(false);
    }
  }

  async function ensureRequirements(force = false) {
    if ((!force && requirements.length) || requirementsLoading) return;
    try {
      setRequirementsLoading(true);
      setRequirementsError('');
      const [catalog, verificationSources] = await Promise.all([
        loadPersonnelRequirementCatalog(),
        loadPersonnelVerificationSources(),
      ]);
      setRequirements(catalog);
      setSources(verificationSources);
    } catch (loadError) {
      console.log('Personnel requirements error:', loadError);
      setRequirementsError('Requirement configuration could not be loaded.');
    } finally {
      setRequirementsLoading(false);
    }
  }

  async function ensureAudit(force = false) {
    if ((!force && audit.length) || auditLoading) return;
    try {
      setAuditLoading(true);
      setAuditError('');
      setAudit(await loadPersonnelRecentAudit());
    } catch (loadError) {
      console.log('Personnel audit error:', loadError);
      setAuditError('Personnel audit history could not be loaded.');
    } finally {
      setAuditLoading(false);
    }
  }

  function selectTab(next: TabKey) {
    setTab(next);
    if (next === 'compliance') void ensureCompliance();
    if (next === 'requirements') void ensureRequirements();
    if (next === 'audit') void ensureAudit();
  }

  async function openEmployee(row: PersonnelComplianceRow) {
    try {
      setSelectedEmployee(row);
      setEmployeeLoading(true);
      setEmployeeState(await loadPersonnelEmployeeControlState(row.employeeId));
      if (!requirements.length) await ensureRequirements();
    } catch (loadError) {
      console.log('Personnel employee detail error:', loadError);
      setSelectedEmployee(null);
      setEmployeeState(null);
      showSystemAlert('Could not load employee', 'The Personnel File details could not be loaded.');
    } finally {
      setEmployeeLoading(false);
    }
  }

  async function toggleAssignment(requirement: PersonnelRequirement, assigned: boolean) {
    if (!selectedEmployee || employeeLoading) return;
    try {
      setEmployeeLoading(true);
      if (assigned) await removePersonnelRequirement(selectedEmployee.employeeId, requirement.key);
      else await assignPersonnelRequirement(selectedEmployee.employeeId, requirement.key);
      setEmployeeState(await loadPersonnelEmployeeControlState(selectedEmployee.employeeId));
    } catch (actionError) {
      showSystemAlert('Could not update requirement', errorMessage(actionError, 'The employee requirement could not be updated.'));
    } finally {
      setEmployeeLoading(false);
    }
  }

  async function refreshAfterCredentialSubmission() {
    if (!selectedEmployee) return;
    try {
      setEmployeeLoading(true);
      const [nextEmployeeState, nextReport] = await Promise.all([
        loadPersonnelEmployeeControlState(selectedEmployee.employeeId),
        loadPersonnelComplianceReport(),
      ]);
      setEmployeeState(nextEmployeeState);
      setReport(nextReport);
      await refreshHome();
    } catch (refreshError) {
      console.log('Personnel credential refresh error:', refreshError);
      showSystemAlert('Submitted', 'The document was submitted for review. Refresh Personnel File Control to see the latest status.');
    } finally {
      setEmployeeLoading(false);
    }
  }

  async function retryCleanup(item: PersonnelControlSubmission) {
    try {
      setCleanupBusyId(item.id);
      await retryPersonnelStorageCleanup(item.id, item.submissionKind);
      await refreshHome();
      if (tab === 'audit') await ensureAudit(true);
    } catch (cleanupError) {
      showSystemAlert('Follow-up still pending', errorMessage(cleanupError, 'The submitted file could not be cleaned up yet.'));
    } finally {
      setCleanupBusyId('');
    }
  }

  const queue = useMemo(() => {
    const rows = home?.reviewQueue || [];
    if (queueFilter === 'credential') return rows.filter((item) => item.submissionKind !== 'booking');
    if (queueFilter === 'booking') return rows.filter((item) => item.submissionKind === 'booking');
    if (queueFilter === 'precheck') return rows.filter((item) => item.precheck?.outcome === 'auto_supported_needs_review');
    return rows;
  }, [home?.reviewQueue, queueFilter]);

  const reportRows = useMemo(() => {
    const rows = report?.employees || [];
    const needle = lower(staffSearch);
    return rows.filter((row) => {
      const summary = row.summary || ({} as any);
      const matchesSearch = !needle || `${row.employeeName} ${row.employeeId}`.toLowerCase().includes(needle);
      if (!matchesSearch) return false;
      if (complianceFilter === 'action') return num(summary.actionNeeded) > 0 || num(summary.blockingIssues) > 0;
      if (complianceFilter === 'expired') return num(summary.expired) > 0;
      if (complianceFilter === 'expiring') return num(summary.nearlyExpired) > 0;
      if (complianceFilter === 'missing') return num(summary.missingRequired) > 0;
      if (complianceFilter === 'compliant') return summary.compliant === true;
      return true;
    });
  }, [complianceFilter, report?.employees, staffSearch]);

  const access = home?.access;
  const roleLabel = access?.reason === 'duty_9q' ? '9Q Personnel Control' : pretty(access?.role || access?.reason || 'Personnel Control');

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scroll]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
        <ProfileJourneyHero
          title="Personnel File Control Center"
          subtitle="Review documents, monitor expiry, manage requirements, and track decisions."
          eyebrow="PERSONNEL CONTROL"
          kind="personnel"
          tone="sage"
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          preview={session.isViewAsActive}
        />

        {loading ? (
          <StatePanel icon="sync-outline" title="Verifying control access" text="Checking your access." loading />
        ) : error ? (
          <EmptyBox title="Access restricted" subtitle={error} />
        ) : !home || !access?.allowed ? (
          <EmptyBox title="Access restricted" subtitle="Personnel File Control Center access is not active for this account." />
        ) : (
          <>
            <View style={s.accessRow}>
              <View style={s.accessBadge}><Ionicons name="shield-checkmark-outline" size={17} color="#2B7655" /><Text style={s.accessBadgeText}>{roleLabel}</Text></View>
              <Text style={s.accessDate}>Today · {access.todayDateKey || '—'}</Text>
            </View>

            <AdaptiveGrid minItemWidth={100} maxColumns={4} gap={10}>
              <Metric label="Needs Review" value={home.reviewSummary.total} tone="warn" icon="hourglass-outline" />
              <Metric label="Credentials" value={home.reviewSummary.credentials} tone="info" icon="document-text-outline" />
              <Metric label="Bookings" value={home.reviewSummary.bookings} tone="purple" icon="ticket-outline" />
              <Metric label="Follow-up" value={home.lifecycleIssues.length} tone={home.lifecycleIssues.length ? 'bad' : 'ok'} icon="sparkles-outline" />
            </AdaptiveGrid>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
              {([
                ['review', 'Review', 'checkmark-done-outline'],
                ['compliance', 'Compliance', 'analytics-outline'],
                ['requirements', 'Requirements', 'options-outline'],
                ['audit', 'Activity', 'time-outline'],
              ] as Array<[TabKey, string, any]>).map(([key, label, icon]) => (
                <TouchableOpacity key={key} style={[s.tab, tab === key && s.tabActive]} onPress={() => selectTab(key)} accessibilityRole="button" accessibilityState={{ selected: tab === key }}>
                  <Ionicons name={icon} size={16} color={tab === key ? '#fff' : colors.navy} />
                  <Text style={[s.tabText, tab === key && s.tabTextActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {tab === 'review' && (
              <ReviewTab home={home} rows={queue} filter={queueFilter} setFilter={setQueueFilter} onOpen={setSelectedSubmission} onRefresh={refreshHome} />
            )}

            {tab === 'compliance' && (
              <ComplianceTab
                report={report}
                loading={reportLoading}
                error={reportError}
                rows={reportRows}
                search={staffSearch}
                setSearch={setStaffSearch}
                filter={complianceFilter}
                setFilter={setComplianceFilter}
                onOpen={openEmployee}
                onRefresh={async () => { setReport(null); await ensureCompliance(); }}
              />
            )}

            {tab === 'requirements' && (
              <RequirementsTab
                access={access}
                requirements={requirements}
                sources={sources}
                loading={requirementsLoading}
                error={requirementsError}
                onEdit={(item) => setEditingRequirement(item)}
                onAdd={() => setEditingRequirement('new')}
                onRefresh={() => ensureRequirements(true)}
              />
            )}

            {tab === 'audit' && (
              <AuditTab
                events={audit}
                loading={auditLoading}
                error={auditError}
                lifecycle={home.lifecycleIssues}
                cleanupBusyId={cleanupBusyId}
                onRetryCleanup={retryCleanup}
                onRefresh={async () => { await Promise.all([ensureAudit(true), refreshHome()]); }}
              />
            )}
          </>
        )}
      </ScrollView>

      <ReviewModal
        submission={selectedSubmission}
        onClose={() => setSelectedSubmission(null)}
        onVerificationChanged={async () => { await refreshHome(); }}
        onReviewed={async () => { setSelectedSubmission(null); await refreshHome(); if (report) { setReport(null); await ensureCompliance(); } }}
      />

      <EmployeeModal
        row={selectedEmployee}
        state={employeeState}
        requirements={requirements}
        loading={employeeLoading}
        canAssign={access?.capabilities?.canAssignRequirements === true}
        canManageCredentials={access?.capabilities?.canManageCredentials === true}
        onClose={() => { setSelectedEmployee(null); setEmployeeState(null); }}
        onToggleAssignment={toggleAssignment}
        onCredentialSubmitted={refreshAfterCredentialSubmission}
      />

      <RequirementEditor
        value={editingRequirement}
        sources={sources}
        canConfigure={access?.capabilities?.canConfigureRequirements === true}
        canConfigureSources={access?.capabilities?.canConfigureVerificationSources === true}
        onClose={() => setEditingRequirement(null)}
        onSaved={async () => { setEditingRequirement(null); await ensureRequirements(true); }}
      />
    </SafeAreaView>
  );
}

function ReviewTab({ home, rows, filter, setFilter, onOpen, onRefresh }: any) {
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="REVIEW WORKSPACE" title="Documents waiting for a decision" subtitle="The current approved Personnel record stays active until a replacement is approved." action="Refresh" onAction={onRefresh} />
      <View style={s.chipRow}>
        {([['all', 'All'], ['credential', 'Credentials'], ['booking', 'Bookings'], ['precheck', 'Checked']] as Array<[QueueFilter, string]>).map(([key, label]) => (
          <Chip key={key} label={label} active={filter === key} onPress={() => setFilter(key)} />
        ))}
      </View>
      {!rows.length ? (
        <StatePanel icon="checkmark-circle-outline" title="Review queue is clear" text="No Personnel evidence is waiting for review." />
      ) : (
        <View style={s.stack}>
          {rows.map((item: PersonnelControlSubmission) => <ReviewQueueRow key={`${item.submissionKind}:${item.id}`} item={item} onPress={() => onOpen(item)} />)}
        </View>
      )}
      {!!home.lifecycleIssues?.length && (
        <View style={s.lifecycleNotice}><Ionicons name="information-circle-outline" size={18} color="#8F5A00" /><Text style={s.lifecycleNoticeText}>{home.lifecycleIssues.length} submitted file item{home.lifecycleIssues.length === 1 ? '' : 's'} need attention. Open Activity to retry.</Text></View>
      )}
    </View>
  );
}

function ReviewQueueRow({ item, onPress }: { item: PersonnelControlSubmission; onPress: () => void }) {
  const supported = item.precheck?.outcome === 'auto_supported_needs_review';
  return (
    <TouchableOpacity style={s.reviewRow} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`Review ${item.requirementName} for ${item.employeeName}`}>
      <View style={[s.reviewIcon, item.submissionKind === 'booking' ? s.reviewIconPurple : s.reviewIconBlue]}><Ionicons name={item.submissionKind === 'booking' ? 'ticket-outline' : 'document-text-outline'} size={20} color={item.submissionKind === 'booking' ? '#5C4DAF' : '#35679F'} /></View>
      <View style={s.flex}>
        <Text style={s.rowKicker}>{item.submissionKind === 'booking' ? 'BOOKING DATE' : 'CREDENTIAL REPLACEMENT'}</Text>
        <Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text>
        <Text style={s.rowMeta}>{item.employeeName || 'Employee'} · {item.employeeId || 'No ID'}</Text>
        <Text style={s.rowSub}>{personnelCallableDateLabel(item.submittedAt)} · {bytesLabel(item.byteSize)}</Text>
      </View>
      <View style={s.rowRight}>
        {supported && <View style={s.precheckBadge}><Ionicons name="scan-outline" size={12} color="#5C4DAF" /><Text style={s.precheckBadgeText}>Supported</Text></View>}
        <Ionicons name="chevron-forward" size={19} color={colors.mutedText} />
      </View>
    </TouchableOpacity>
  );
}

function ComplianceTab({ report, loading, error, rows, search, setSearch, filter, setFilter, onOpen, onRefresh }: any) {
  if (loading && !report) return <StatePanel icon="analytics-outline" title="Preparing compliance report" text="Loading the current Personnel File summary." loading />;
  if (error && !report) return <StatePanel icon="alert-circle-outline" title="Report unavailable" text={error} action="Retry" onAction={onRefresh} />;
  if (!report) return <StatePanel icon="analytics-outline" title="Compliance report" text="Load the current Personnel File summary." action="Load" onAction={onRefresh} />;
  const m = report.metrics || {};
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="COMPLIANCE REPORT" title="Current Personnel readiness" subtitle={report.truncated ? `Showing the first ${report.limit} records.` : `${num(m.employees)} employee records reviewed.`} action="Refresh" onAction={onRefresh} />
      <AdaptiveGrid minItemWidth={96} maxColumns={4} gap={10}>
        <Metric label="Employees" value={m.employees} tone="info" icon="people-outline" />
        <Metric label="Compliant" value={m.compliantEmployees} tone="ok" icon="shield-checkmark-outline" />
        <Metric label="Action" value={m.actionNeededEmployees} tone="warn" icon="warning-outline" />
        <Metric label="Blocking" value={m.blockingIssues} tone="bad" icon="lock-closed-outline" />
        <Metric label="Expired" value={m.expired} tone="bad" icon="alert-circle-outline" />
        <Metric label="Expiring" value={m.expiring} tone="warn" icon="time-outline" />
        <Metric label="Missing" value={m.missing} tone="bad" icon="help-circle-outline" />
        <Metric label="Booked" value={m.booked} tone="purple" icon="ticket-outline" />
      </AdaptiveGrid>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search employee name or KFMC ID" placeholderTextColor={colors.mutedText} style={s.searchInput} autoCapitalize="none" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
        {([['all', 'All'], ['action', 'Action'], ['expired', 'Expired'], ['expiring', 'Expiring'], ['missing', 'Missing'], ['compliant', 'Compliant']] as Array<[ComplianceFilter, string]>).map(([key, label]) => <Chip key={key} label={label} active={filter === key} onPress={() => setFilter(key)} />)}
      </ScrollView>
      <View style={s.stack}>
        {rows.map((row: PersonnelComplianceRow) => <ComplianceRow key={row.employeeId} row={row} onPress={() => onOpen(row)} />)}
        {!rows.length && <StatePanel icon="search-outline" title="No matching employees" text="Try another filter or search value." />}
      </View>
    </View>
  );
}

function ComplianceRow({ row, onPress }: { row: PersonnelComplianceRow; onPress: () => void }) {
  const action = num(row.summary.actionNeeded) > 0 || num(row.summary.blockingIssues) > 0;
  return (
    <TouchableOpacity style={s.employeeRow} onPress={onPress} activeOpacity={0.86}>
      <View style={[s.employeeAvatar, action ? s.employeeAvatarWarn : s.employeeAvatarOk]}><Ionicons name={action ? 'warning-outline' : 'checkmark-outline'} size={19} color={action ? '#B9443A' : '#2B7655'} /></View>
      <View style={s.flex}><Text style={s.rowTitle}>{row.employeeName}</Text><Text style={s.rowMeta}>KFMC ID {row.employeeId}</Text><Text style={s.rowSub}>Expired {num(row.summary.expired)} · Expiring {num(row.summary.nearlyExpired)} · Missing {num(row.summary.missingRequired)}</Text></View>
      <View style={[s.statusBadge, action ? s.statusBadgeWarn : s.statusBadgeOk]}><Text style={[s.statusBadgeText, { color: action ? '#B9443A' : '#2B7655' }]}>{action ? 'Action' : 'Compliant'}</Text></View>
    </TouchableOpacity>
  );
}

function RequirementsTab({ access, requirements, sources, loading, error, onEdit, onAdd, onRefresh }: any) {
  if (loading && !requirements.length) return <StatePanel icon="options-outline" title="Loading requirements" text="Loading Personnel requirements." loading />;
  if (error && !requirements.length) return <StatePanel icon="alert-circle-outline" title="Requirements unavailable" text={error} action="Retry" onAction={onRefresh} />;
  const canConfigure = access?.capabilities?.canConfigureRequirements === true;
  const sourceMap = new Map<string, PersonnelVerificationSource>();
  (sources as PersonnelVerificationSource[]).forEach((item) => {
    sourceMap.set(item.requirementKey || item.id || '', item);
  });
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="REQUIREMENT CATALOG" title="Personnel requirements" subtitle={canConfigure ? 'Owner and Operation can update requirements. Reviewers can view the current settings.' : 'View the current Personnel requirements.'} action={canConfigure ? 'Add' : 'Refresh'} onAction={canConfigure ? onAdd : onRefresh} />
      <View style={s.stack}>
        {requirements.map((item: PersonnelRequirement) => {
          const source = sourceMap.get(item.key);
          return (
            <TouchableOpacity key={item.key} style={s.requirementRow} onPress={() => onEdit(item)} activeOpacity={0.86}>
              <View style={[s.requirementIcon, { backgroundColor: item.enabled === false ? '#F1F2F4' : '#EEF8F1' }]}><Ionicons name={item.bookable ? 'ticket-outline' : 'document-text-outline'} size={19} color={item.enabled === false ? '#7C838C' : '#2B7655'} /></View>
              <View style={s.flex}><Text style={s.rowTitle}>{item.displayName}</Text><Text style={s.rowSub}>{pretty(item.documentType)} · {num(item.warningDays)} day warning · {item.bookable ? 'Bookable' : 'Not bookable'}{source?.officialUrl ? ' · Online verification' : ''}</Text></View>
              <View style={[s.statusBadge, item.enabled === false ? s.statusBadgeNeutral : s.statusBadgeOk]}><Text style={[s.statusBadgeText, { color: item.enabled === false ? '#6C747E' : '#2B7655' }]}>{item.enabled === false ? 'Off' : 'Active'}</Text></View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function AuditTab({ events, loading, error, lifecycle, cleanupBusyId, onRetryCleanup, onRefresh }: any) {
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="ACTIVITY" title="Recent Personnel activity" subtitle="Review recent Personnel actions and any follow-up items." action="Refresh" onAction={onRefresh} />
      {!!lifecycle.length && (
        <PremiumCard style={s.lifecycleCard}>
          <Text style={s.cardTitle}>File cleanup needed</Text>
          <Text style={s.cardSubtitle}>Some submitted files still need cleanup. Retrying will not affect approved records.</Text>
          {lifecycle.map((item: PersonnelControlSubmission) => (
            <View key={`${item.submissionKind}:${item.id}`} style={s.lifecycleRow}>
              <View style={s.flex}><Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text><Text style={s.rowMeta}>{item.employeeName || item.employeeId} · File cleanup pending</Text></View>
              <TouchableOpacity style={s.retryBtn} onPress={() => onRetryCleanup(item)} disabled={cleanupBusyId === item.id}>{cleanupBusyId === item.id ? <ActivityIndicator size="small" color="#8F5A00" /> : <Text style={s.retryBtnText}>Retry</Text>}</TouchableOpacity>
            </View>
          ))}
        </PremiumCard>
      )}
      {loading && !events.length ? <StatePanel icon="time-outline" title="Loading activity" text="Loading recent Personnel activity." loading /> : error && !events.length ? <StatePanel icon="alert-circle-outline" title="Activity unavailable" text={error} /> : (
        <View style={s.stack}>{events.map((event: PersonnelAuditEvent) => <AuditRow key={event.id} event={event} />)}{!events.length && <StatePanel icon="time-outline" title="No recent activity" text="Personnel actions will appear here after they occur." />}</View>
      )}
    </View>
  );
}

function AuditRow({ event }: { event: PersonnelAuditEvent }) {
  const actor = event.actor || {};
  return (
    <View style={s.auditRow}>
      <View style={s.auditDot} />
      <View style={s.flex}><Text style={s.rowTitle}>{pretty(event.action)}</Text><Text style={s.rowMeta}>{actor.employeeId ? `By ${actor.employeeId}` : 'DutySync'}</Text><Text style={s.rowSub}>{event.targetEmployeeId ? `Employee ${event.targetEmployeeId} · ` : ''}{personnelCallableDateLabel(event.createdAt)}</Text></View>
    </View>
  );
}

function ReviewModal({ submission, onClose, onReviewed, onVerificationChanged }: { submission: PersonnelControlSubmission | null; onClose: () => void; onReviewed: () => Promise<void> | void; onVerificationChanged: () => Promise<void> | void }) {
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<PersonnelSubmissionEvidence | null>(null);
  const [loadingEvidence, setLoadingEvidence] = useState(false);
  const [verificationOverride, setVerificationOverride] = useState<PersonnelControlSubmission['verification'] | undefined>(undefined);
  const [verificationRefreshing, setVerificationRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setReason(''); setEvidence(null); setLoadingEvidence(false); setVerificationOverride(undefined); setVerificationRefreshing(false); setBusy(false); }, [submission?.id]);
  if (!submission) return null;

  async function loadEvidence(openPdf = false) {
    try {
      setLoadingEvidence(true);
      const next = evidence || await loadPersonnelSubmissionEvidence(submission.id, submission.submissionKind);
      setEvidence(next);
      if (openPdf && next.contentType === 'application/pdf') await openPersonnelPdfEvidence(next, submission.id);
    } catch (loadError) {
      showSystemAlert('Evidence unavailable', errorMessage(loadError, 'The submitted evidence could not be loaded.'));
    } finally { setLoadingEvidence(false); }
  }

  async function refreshVerification() {
    if (verificationRefreshing || busy) return;
    try {
      setVerificationRefreshing(true);
      const updated = await recheckPersonnelSubmissionVerification({
        submissionId: submission.id,
        submissionKind: submission.submissionKind,
      });
      setVerificationOverride(updated?.verification || null);
      await onVerificationChanged();
    } catch (refreshError) {
      showSystemAlert('Verification not refreshed', errorMessage(refreshError, 'The official verification could not be refreshed. Review the document and try again.'));
    } finally {
      setVerificationRefreshing(false);
    }
  }

  function confirmDecision(decision: 'approve' | 'reject' | 'request_new_document') {
    if (busy) return;
    if (decision !== 'approve' && reason.trim().length < 3) { showSystemAlert('Add a review reason', 'A short reason is required before returning or rejecting a document.'); return; }
    const booking = submission.submissionKind === 'booking';
    const title = booking
      ? decision === 'approve' ? 'Approve booking date?' : decision === 'request_new_document' ? 'Request a corrected booking date?' : 'Reject booking date?'
      : decision === 'approve' ? 'Approve Personnel evidence?' : decision === 'request_new_document' ? 'Request a new document?' : 'Reject Personnel evidence?';
    const message = booking
      ? decision === 'approve'
        ? 'This will record the confirmed booking date in the employee’s Personnel File.'
        : decision === 'request_new_document'
          ? 'The employee can submit a corrected booking date using your review reason.'
          : 'This booking date will be rejected and the current Personnel record will stay unchanged.'
      : decision === 'approve'
        ? 'This will update the employee’s Personnel File with the approved information and replace the previous approved document.'
        : decision === 'request_new_document'
          ? 'The current approved Personnel record stays unchanged. The employee can submit a new document using your review reason.'
          : 'The current approved Personnel record stays unchanged. This submitted evidence will be rejected.';
    showSystemAlert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: decision === 'approve' ? 'Approve' : decision === 'request_new_document' ? 'Request New' : 'Reject', style: decision === 'approve' ? 'default' : 'destructive', onPress: () => { void submitDecision(decision); } }]);
  }

  async function submitDecision(decision: 'approve' | 'reject' | 'request_new_document') {
    if (busy) return;
    try {
      setBusy(true);
      await reviewPersonnelSubmission({ submissionId: submission.id, submissionKind: submission.submissionKind, decision, reviewReason: reason.trim() });
      await onReviewed();
    } catch (reviewError) {
      showSystemAlert('Review not completed', errorMessage(reviewError, 'The Personnel review could not be completed. Reload and try again.'));
    } finally { setBusy(false); }
  }

  const imageEvidence = evidence && evidence.contentType.startsWith('image/') ? personnelEvidenceDataUri(evidence) : '';
  const p = submission.precheck || {};
  const verification = verificationOverride === undefined ? (submission.verification || null) : verificationOverride;
  const verificationCopy = verificationStatusCopy(verification?.status);
  const verificationTone = verificationCopy.tone === 'ok' ? '#2B7655' : verificationCopy.tone === 'bad' ? '#B9443A' : verificationCopy.tone === 'warn' ? '#8F5A00' : '#5C4DAF';
  const reference = reviewerVerificationReference(submission, verification);
  const providerKey = lower(verification?.provider);
  const heartSubmission = HEART_VERIFICATION_KEYS.has(lower(submission.requirementKey));
  const assistedStatus = ['assisted', 'source_unavailable', 'needs_review', 'preliminary_match', 'preliminary_mismatch'].includes(String(verification?.status || ''));
  const canOpenPreparedOfficial = !verification?.directUrl && !!verification?.officialUrl && (!!reference?.value || !heartSubmission) && assistedStatus;
  const officialActionLabel = providerKey === 'aha' ? 'Verify eCard with AHA' : providerKey === 'sha' ? 'Open SHA verification' : 'Open official page';
  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={s.modalSheet}>
        <View style={s.modalHandle} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.modalScroll} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
          <View style={s.modalHeader}><View style={s.modalHeaderIcon}><Ionicons name="shield-checkmark-outline" size={22} color={colors.navy} /></View><View style={s.flex}><Text style={s.modalKicker}>PERSONNEL REVIEW</Text><Text style={s.modalTitle}>{submission.requirementName || pretty(submission.requirementKey)}</Text><Text style={s.modalSubtitle}>{submission.employeeName || 'Employee'} · {submission.employeeId}</Text></View><TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy}><Ionicons name="close" size={20} color={colors.navy} /></TouchableOpacity></View>

          <AdaptiveGrid minItemWidth={112} maxColumns={2} gap={9}>
            <InfoTile label="Submission" value={submission.submissionKind === 'booking' ? 'Booking date' : 'Credential replacement'} />
            <InfoTile label="Submitted" value={personnelCallableDateLabel(submission.submittedAt)} />
            {submission.submittedOnBehalf && <InfoTile label="Submitted by" value={submission.submittedByEmployeeId || 'Personnel Control'} />}
            <InfoTile label={submission.submissionKind === 'booking' ? 'Booking date' : submission.expiryOverride ? 'Applied expiry' : 'Expiry date'} value={submission.bookingDate || submission.expiryDate || 'Not provided'} />
            {submission.submissionKind !== 'booking' && submission.expiryOverride && submission.detectedExpiryDate && <InfoTile label="Detected expiry" value={submission.detectedExpiryDate} />}
            {submission.submissionKind !== 'booking' && <InfoTile label="File" value={`${submission.fileName || 'Document'} · ${bytesLabel(submission.byteSize)}`} />}
          </AdaptiveGrid>

          {submission.submissionKind !== 'booking' && (
            <View style={s.precheckPanel}>
              <View style={s.evidenceHeader}><View style={s.flex}><Text style={s.cardTitle}>Verification</Text><Text style={[s.cardSubtitle, { color: verificationTone }]}>{verificationCopy.title}</Text></View><Ionicons name={verificationCopy.tone === 'ok' ? 'checkmark-circle' : verificationCopy.tone === 'bad' ? 'alert-circle' : 'shield-checkmark-outline'} size={24} color={verificationTone} /></View>
              <Text style={s.cardSubtitle}>{verification?.summary || verificationCopy.detail}</Text>
              {!!verification?.providerName && <View style={s.precheckWrap}><Signal label="Provider" ok={verification?.status === 'officially_verified'} neutral={verification?.status !== 'officially_verified'} text={verification.providerName} /><Signal label="Course" ok={verification?.courseMatched === true} neutral={verification?.courseMatched == null} text={verification?.courseName || (verification?.courseMatched == null ? 'Checked during review' : verification?.courseMatched ? 'Matched' : 'Mismatch')} />{verification?.holderName ? <Signal label="Certificate holder" ok={verification?.nameMatched === true} neutral={verification?.nameMatched == null} text={verification.holderName} /> : null}{verification?.expiryDate ? <Signal label="Expiry" ok={verification?.expiryMatched === true} neutral={verification?.expiryMatched == null} text={verification.expiryDate} /> : null}</View>}
              {!!reference?.value && <View style={s.copyRefBox}><Text style={s.copyRefLabel}>{reference.label}</Text><Text selectable style={s.copyRefValue}>{reference.value}</Text><Text style={s.copyRefHint}>{providerKey === 'aha' ? 'DutySync read this eCard Code automatically · press and hold to copy' : providerKey === 'sha' ? 'DutySync uses this ID for the SHA official check · press and hold to copy' : 'Press and hold the number to copy'}</Text></View>}
              {verification?.barcodeDetected ? <Signal label="Official source" ok={verification?.barcodeTrusted === true} neutral={verification?.barcodeTrusted == null} text={verification?.barcodeTrusted === true ? 'Recognized official source' : verification?.barcodeTrusted === false ? 'Source needs review' : 'Detected'} /> : null}
              {heartSubmission && submission.status === 'needs_review' && <TouchableOpacity style={[s.linkBtn, { marginTop: 10 }]} onPress={() => { void refreshVerification(); }} disabled={verificationRefreshing || busy}>{verificationRefreshing ? <ActivityIndicator size="small" color="#5C4DAF" /> : <Ionicons name="refresh-outline" size={17} color="#5C4DAF" />}<Text style={s.linkBtnText}>{providerKey === 'sha' ? 'Run SHA verification again' : 'Refresh certificate check'}</Text></TouchableOpacity>}
              {!!verification?.directUrl && <TouchableOpacity style={[s.linkBtn, { marginTop: 8 }]} onPress={() => openOfficialUrl(verification.directUrl)}><Ionicons name="open-outline" size={17} color="#5C4DAF" /><Text style={s.linkBtnText}>{providerKey === 'aha' ? 'View official AHA eCard' : 'Open official result'}</Text></TouchableOpacity>}
              {canOpenPreparedOfficial && <TouchableOpacity style={[s.linkBtn, { marginTop: 8 }]} onPress={() => openOfficialUrl(verification?.officialUrl)}><Ionicons name="open-outline" size={17} color="#5C4DAF" /><Text style={s.linkBtnText}>{officialActionLabel}</Text></TouchableOpacity>}
              {heartSubmission && !verification?.directUrl && !reference?.value && <Text style={s.copyRefHint}>Certificate ID / eCard Code was not detected. Review the submitted document or request a clearer image before using the official site.</Text>}
              {!verification && p.verificationSourceMatched === true && !!submission.verificationUrl && <TouchableOpacity style={[s.linkBtn, { marginTop: 10 }]} onPress={() => openOfficialUrl(submission.verificationUrl)}><Ionicons name="open-outline" size={17} color="#5C4DAF" /><Text style={s.linkBtnText}>Open verification link</Text></TouchableOpacity>}
            </View>
          )}

          {submission.submissionKind !== 'booking' && !heartSubmission && <View style={s.precheckPanel}><Text style={s.cardTitle}>Document checks</Text><View style={s.precheckWrap}>
            <Signal label="Certificate type" ok={p.keywordMatched === true} neutral={p.keywordMatched == null} text={p.keywordMatched == null ? 'Review document' : p.keywordMatched ? 'Matched' : 'Needs review'} />
            <Signal label="Employee reference" ok={p.employeeIdMatched === true} neutral={p.employeeIdMatched == null} text={p.employeeIdMatched == null ? 'Review document' : p.employeeIdMatched ? 'Matched' : 'Needs review'} />
          </View></View>}

          {submission.submissionKind !== 'booking' && (
            <View style={s.evidenceCard}>
              <View style={s.evidenceHeader}><View style={s.flex}><Text style={s.cardTitle}>Submitted document</Text><Text style={s.cardSubtitle}>{submission.fileName || 'Uploaded document'}</Text></View><TouchableOpacity style={s.secondarySmall} onPress={() => { void loadEvidence(submission.contentType === 'application/pdf'); }} disabled={loadingEvidence || busy}>{loadingEvidence ? <ActivityIndicator size="small" color={colors.navy} /> : <Text style={s.secondarySmallText}>{submission.contentType === 'application/pdf' ? 'Open PDF' : evidence ? 'Reload' : 'Load'}</Text>}</TouchableOpacity></View>
              {!!imageEvidence && <Image source={{ uri: imageEvidence }} resizeMode="contain" style={s.evidenceImage} />}
              {!!submission.ocrText && <View style={s.ocrBox}><Text style={s.ocrLabel}>READ FROM DOCUMENT</Text><Text style={s.ocrText}>{submission.ocrText}</Text></View>}
            </View>
          )}

          <Text style={s.fieldLabel}>Review note {submission.status === 'needs_review' ? '' : '(optional)'}</Text>
          <TextInput value={reason} onChangeText={setReason} placeholder="Add the decision reason or reviewer note" placeholderTextColor={colors.mutedText} multiline maxLength={500} style={[s.searchInput, s.reasonInput]} editable={!busy} />

          <TouchableOpacity style={[s.approveBtn, busy && s.disabled]} onPress={() => confirmDecision('approve')} disabled={busy}><Ionicons name="checkmark-circle-outline" size={18} color="#fff" /><Text style={s.approveText}>{submission.submissionKind === 'booking' ? 'Approve Booking' : 'Approve & Apply'}</Text></TouchableOpacity>
          <View style={s.decisionRow}><TouchableOpacity style={[s.requestBtn, busy && s.disabled]} onPress={() => confirmDecision('request_new_document')} disabled={busy}><Ionicons name="return-down-back-outline" size={17} color="#8F5A00" /><Text style={s.requestText}>{submission.submissionKind === 'booking' ? 'Request Correction' : 'Request New Document'}</Text></TouchableOpacity><TouchableOpacity style={[s.rejectBtn, busy && s.disabled]} onPress={() => confirmDecision('reject')} disabled={busy}><Ionicons name="close-circle-outline" size={17} color="#B9443A" /><Text style={s.rejectText}>Reject</Text></TouchableOpacity></View>
        </ScrollView>
      </View></KeyboardAvoidingView>
    </Modal>
  );
}

function EmployeeModal({ row, state, requirements, loading, canAssign, canManageCredentials, onClose, onToggleAssignment, onCredentialSubmitted }: any) {
  const [credentialRequirement, setCredentialRequirement] = useState<PersonnelRequirement | null>(null);

  useEffect(() => {
    setCredentialRequirement(null);
  }, [row?.employeeId]);

  if (!row) return null;
  const items = Array.isArray(state?.file?.items) ? state.file.items : [];
  const enabledRequirements = (requirements as PersonnelRequirement[])
    .filter((item) => item.enabled !== false && ['pdf', 'image_or_pdf'].includes(clean(item.documentType)));
  const requirementByKey = new Map<string, PersonnelRequirement>(
    enabledRequirements.map((item: PersonnelRequirement) => [controlRequirementKey(item.key), item] as [string, PersonnelRequirement]),
  );
  const currentKeys = new Set(items.map((item: any) => controlRequirementKey(item.certificateKey || item.key || item.certificateName || item.certificate)).filter(Boolean));
  const availableToAdd = enabledRequirements.filter((item) => !currentKeys.has(controlRequirementKey(item.key)));

  return (
    <>
      <Modal visible transparent animationType="slide" onRequestClose={onClose}>
        <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
              <View style={s.modalHeader}>
                <View style={s.modalHeaderIcon}><Ionicons name="person-outline" size={22} color={colors.navy} /></View>
                <View style={s.flex}>
                  <Text style={s.modalKicker}>EMPLOYEE PERSONNEL FILE</Text>
                  <Text style={s.modalTitle}>{row.employeeName}</Text>
                  <Text style={s.modalSubtitle}>KFMC ID {row.employeeId}</Text>
                </View>
                <TouchableOpacity style={s.closeBtn} onPress={onClose}><Ionicons name="close" size={20} color={colors.navy} /></TouchableOpacity>
              </View>

              {loading && !state ? (
                <ActivityIndicator color={colors.coral} style={{ marginVertical: 30 }} />
              ) : (
                <>
                  {!state?.file ? (
                    <EmptyBox title="No Personnel File" subtitle="No approved Personnel File is available yet. You can still submit a certificate for this employee." />
                  ) : (
                    <>
                      <AdaptiveGrid minItemWidth={96} maxColumns={3} gap={9}>
                        <Metric label="Active" value={state.file.summary?.active} tone="ok" icon="checkmark-circle-outline" />
                        <Metric label="Expired" value={state.file.summary?.expired} tone="bad" icon="alert-circle-outline" />
                        <Metric label="Missing" value={state.file.summary?.missingRequired} tone="bad" icon="help-circle-outline" />
                        <Metric label="Expiring" value={state.file.summary?.nearlyExpired} tone="warn" icon="time-outline" />
                        <Metric label="Booked" value={state.file.summary?.booked} tone="purple" icon="ticket-outline" />
                        <Metric label="Blocking" value={state.file.summary?.blockingIssues} tone="bad" icon="lock-closed-outline" />
                      </AdaptiveGrid>

                      <Text style={s.subheading}>Current records</Text>
                      <View style={s.stack}>
                        {items.length ? items.map((item: any, index: number) => {
                          const itemKey = controlRequirementKey(item.certificateKey || item.key || item.certificateName || item.certificate);
                          const requirement = requirementByKey.get(itemKey) || null;
                          return (
                            <View key={`${item.certificateKey || index}`} style={s.itemRow}>
                              <View style={s.flex}>
                                <Text style={s.rowTitle}>{item.certificateName || item.displayName || pretty(item.certificateKey)}</Text>
                                <Text style={s.rowMeta}>{item.itemType || 'Record'} - {item.expiryDate ? `Expires ${formatHumanDate(item.expiryDate)}` : 'No expiry on file'}</Text>
                                {item.bookingDate ? <Text style={s.rowSub}>Booked {formatHumanDate(item.bookingDate)}</Text> : null}
                              </View>
                              <View style={{ alignItems: 'flex-end', gap: 7 }}>
                                <Text style={[s.itemStatus, lower(item.status).includes('expir') || lower(item.status).includes('miss') ? s.itemStatusBad : s.itemStatusGood]}>{clean(item.employeeVisibleStatus || item.status || 'Unknown')}</Text>
                                {canManageCredentials && requirement ? (
                                  <TouchableOpacity style={s.secondarySmall} onPress={() => setCredentialRequirement(requirement)} disabled={loading}>
                                    <Ionicons name="cloud-upload-outline" size={15} color={colors.navy} />
                                    <Text style={s.secondarySmallText}>Update</Text>
                                  </TouchableOpacity>
                                ) : null}
                              </View>
                            </View>
                          );
                        }) : <EmptyBox title="No approved records" subtitle="Approved certificates will appear here." />}
                      </View>
                    </>
                  )}

                  {canManageCredentials ? (
                    <>
                      <Text style={s.subheading}>Certificate actions</Text>
                      <Text style={s.cardSubtitle}>Upload a certificate on behalf of this employee. The current approved record stays unchanged until the new document is reviewed and approved.</Text>
                      {availableToAdd.length ? (
                        <View style={s.assignmentWrap}>
                          {availableToAdd.map((item: PersonnelRequirement) => (
                            <TouchableOpacity key={item.key} style={s.assignmentChip} disabled={loading} onPress={() => setCredentialRequirement(item)}>
                              <Ionicons name="add-circle-outline" size={15} color={colors.navy} />
                              <Text style={s.assignmentText}>{item.displayName}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : (
                        <Text style={s.rowSub}>All enabled document requirements already have a current record. Use Update on the record you want to replace.</Text>
                      )}
                    </>
                  ) : null}

                  <Text style={s.subheading}>Assigned requirements</Text>
                  <Text style={s.cardSubtitle}>{canAssign ? 'Tap a requirement to assign or remove it for this employee.' : 'Requirement assignments are read-only for your access.'}</Text>
                  <View style={s.assignmentWrap}>
                    {(requirements as PersonnelRequirement[]).filter((item) => item.enabled !== false).map((item: PersonnelRequirement) => {
                      const assigned = state?.requirements?.[item.key]?.assigned === true;
                      return (
                        <TouchableOpacity key={item.key} style={[s.assignmentChip, assigned && s.assignmentChipActive]} disabled={!canAssign || loading} onPress={() => onToggleAssignment(item, assigned)}>
                          <Ionicons name={assigned ? 'checkmark-circle' : 'add-circle-outline'} size={15} color={assigned ? '#fff' : colors.navy} />
                          <Text style={[s.assignmentText, assigned && s.assignmentTextActive]}>{item.displayName}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ControlCredentialUpdateModal
        employeeId={row.employeeId}
        employeeName={row.employeeName}
        requirement={credentialRequirement}
        onClose={() => setCredentialRequirement(null)}
        onSubmitted={async () => {
          setCredentialRequirement(null);
          await onCredentialSubmitted();
        }}
      />
    </>
  );
}

function ControlCredentialUpdateModal({
  employeeId,
  employeeName,
  requirement,
  onClose,
  onSubmitted,
}: {
  employeeId: string;
  employeeName: string;
  requirement: PersonnelRequirement | null;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}) {
  const [evidence, setEvidence] = useState<PersonnelPickedEvidence | null>(null);
  const [inspection, setInspection] = useState<PersonnelEvidenceInspection | null>(null);
  const [detectedExpiryDate, setDetectedExpiryDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [expiryOverride, setExpiryOverride] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [inspectionBusy, setInspectionBusy] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEvidence(null);
    setInspection(null);
    setDetectedExpiryDate('');
    setExpiryDate('');
    setExpiryOverride(false);
    setShowDatePicker(false);
    setInspectionBusy(false);
    setBusy(false);
  }, [employeeId, requirement?.key]);

  if (!requirement) return null;

  async function chooseDocument() {
    if (inspectionBusy || busy) return;
    try {
      setInspectionBusy(true);
      const picked = await pickPersonnelEvidence({ documentType: requirement.documentType });
      if (!picked) return;
      setEvidence(picked);
      setInspection(null);
      setDetectedExpiryDate('');
      setExpiryDate('');
      setExpiryOverride(false);

      const nextInspection = await inspectPersonnelEvidenceForEmployee({
        employeeId,
        requirementKey: requirement.key,
        evidence: picked,
      });
      const detected = clean(nextInspection?.expiryDate);
      setInspection(nextInspection);
      setDetectedExpiryDate(detected);
      setExpiryDate(detected);
    } catch (inspectionError) {
      showSystemAlert('Document check unavailable', errorMessage(inspectionError, 'The selected certificate could not be checked. Try again.'));
    } finally {
      setInspectionBusy(false);
    }
  }

  function selectExpiry(date?: Date) {
    setShowDatePicker(false);
    if (!date) return;
    const next = localDateKey(date);
    setExpiryDate(next);
    setExpiryOverride(next !== detectedExpiryDate);
  }

  function confirmSubmit() {
    if (!evidence) {
      showSystemAlert('Select a certificate', 'Choose the employee certificate before submitting.');
      return;
    }
    if (requirement.expiryRequired !== false && !expiryDate) {
      showSystemAlert('Expiry date required', 'Confirm the certificate expiry date before submitting.');
      return;
    }
    showSystemAlert(
      'Submit certificate for review?',
      `This submits ${requirement.displayName} for ${employeeName}. The current approved Personnel record stays unchanged until review approval.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Submit', onPress: () => { void submitUpdate(); } },
      ],
    );
  }

  async function submitUpdate() {
    if (!evidence || busy) return;
    try {
      setBusy(true);
      await submitPersonnelCredentialForEmployee({
        employeeId,
        requirementKey: requirement.key,
        expiryDate,
        expiryOverride,
        evidence,
      });
      await onSubmitted();
      showSystemAlert('Submitted to Review', `${requirement.displayName} was submitted on behalf of ${employeeName}. It will replace the approved record only after review approval.`);
    } catch (submitError) {
      showSystemAlert('Submission not completed', errorMessage(submitError, 'The certificate could not be submitted. Reload and try again.'));
    } finally {
      setBusy(false);
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const inspectionStatus = clean(inspection?.status);
  const inspectionCopy = inspection ? verificationStatusCopy(inspectionStatus) : null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy ? undefined : onClose}>
      <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={s.modalHeader}>
              <View style={s.modalHeaderIcon}><Ionicons name="cloud-upload-outline" size={22} color={colors.navy} /></View>
              <View style={s.flex}>
                <Text style={s.modalKicker}>UPDATE CERTIFICATE</Text>
                <Text style={s.modalTitle}>{requirement.displayName}</Text>
                <Text style={s.modalSubtitle}>{employeeName} - KFMC ID {employeeId}</Text>
              </View>
              <TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy || inspectionBusy}><Ionicons name="close" size={20} color={colors.navy} /></TouchableOpacity>
            </View>

            <View style={s.precheckPanel}>
              <Text style={s.cardTitle}>Controlled update</Text>
              <Text style={s.cardSubtitle}>You are submitting this document on behalf of the employee. DutySync records both the employee and your Personnel File Control identity in the audit trail.</Text>
            </View>

            <TouchableOpacity style={s.approveBtn} onPress={() => { void chooseDocument(); }} disabled={busy || inspectionBusy}>
              {inspectionBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="document-attach-outline" size={18} color="#fff" />}
              <Text style={s.approveText}>{evidence ? 'Choose Different Document' : 'Choose Certificate'}</Text>
            </TouchableOpacity>

            {evidence ? (
              <View style={s.evidenceCard}>
                <Text style={s.cardTitle}>Selected document</Text>
                <Text style={s.cardSubtitle}>{evidence.fileName} - {bytesLabel(evidence.byteSize)}</Text>
              </View>
            ) : null}

            {inspection ? (
              <View style={s.precheckPanel}>
                <Text style={s.cardTitle}>{inspection.providerName || 'Document pre-check'}</Text>
                <Text style={s.cardSubtitle}>{inspection.summary || inspectionCopy?.detail || 'Certificate details were read for review.'}</Text>
                <View style={s.precheckWrap}>
                  {inspectionStatus ? <Signal label="Check" ok={inspectionStatus === 'officially_verified' || inspectionStatus === 'preliminary_match'} neutral={!['official_invalid', 'official_mismatch', 'preliminary_mismatch'].includes(inspectionStatus)} text={inspectionCopy?.title || pretty(inspectionStatus)} /> : null}
                  {detectedExpiryDate ? <Signal label="Detected expiry" ok neutral={false} text={detectedExpiryDate} /> : null}
                </View>
              </View>
            ) : null}

            {requirement.expiryRequired !== false ? (
              <>
                <Text style={s.fieldLabel}>Expiry date</Text>
                <TouchableOpacity style={s.searchInput} onPress={() => setShowDatePicker(true)} disabled={busy || inspectionBusy} accessibilityRole="button">
                  <Text style={{ color: expiryDate ? colors.text : colors.mutedText, fontWeight: '800' }}>{expiryDate || 'Select expiry date'}</Text>
                </TouchableOpacity>
                {detectedExpiryDate ? (
                  <Text style={s.rowSub}>{expiryOverride ? `Control override - detected ${detectedExpiryDate}` : 'Using the expiry date detected from the document.'}</Text>
                ) : (
                  <Text style={s.rowSub}>DutySync did not detect an expiry date. Select it manually before submitting.</Text>
                )}
                {showDatePicker ? (
                  <DateTimePicker
                    value={expiryDate ? dateFromKey(expiryDate) : today}
                    mode="date"
                    minimumDate={today}
                    onChange={(_, date) => selectExpiry(date)}
                  />
                ) : null}
              </>
            ) : null}

            <TouchableOpacity style={[s.approveBtn, (!evidence || busy || inspectionBusy) && s.disabled]} onPress={confirmSubmit} disabled={!evidence || busy || inspectionBusy}>
              {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send-outline" size={18} color="#fff" />}
              <Text style={s.approveText}>Submit to Review</Text>
            </TouchableOpacity>
            <Text style={s.cardSubtitle}>No approved certificate is overwritten at submission time. Apply happens only through the existing Personnel review workflow.</Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function RequirementEditor({ value, sources, canConfigure, canConfigureSources, onClose, onSaved }: any) {
  const open = !!value;
  const existing = value && value !== 'new' ? value as PersonnelRequirement : null;
  const onlineVerificationDisabled = existing?.key === 'scfhs_license';
  const source = existing && !onlineVerificationDisabled ? (sources || []).find((item: PersonnelVerificationSource) => (item.requirementKey || item.id) === existing.key) : null;
  const [key, setKey] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [warningDays, setWarningDays] = useState('30');
  const [enabled, setEnabled] = useState(true);
  const [expiryRequired, setExpiryRequired] = useState(true);
  const [documentType, setDocumentType] = useState('pdf');
  const [bookingPolicy, setBookingPolicy] = useState('unconfigured');
  const [blockingBehavior, setBlockingBehavior] = useState('inherit');
  const [officialUrl, setOfficialUrl] = useState('');
  const [allowedHosts, setAllowedHosts] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKey(existing?.key || '');
    setDisplayName(existing?.displayName || '');
    setWarningDays(String(existing?.warningDays || 30));
    setEnabled(existing?.enabled !== false);
    setExpiryRequired(existing?.expiryRequired !== false);
    setDocumentType(existing?.documentType || 'pdf');
    setBookingPolicy(existing?.bookingPolicy || 'unconfigured');
    setBlockingBehavior(existing?.blockingBehavior || 'inherit');
    setOfficialUrl(source?.officialUrl || '');
    setAllowedHosts(Array.isArray(source?.allowedHosts) ? source.allowedHosts.join(', ') : '');
    setBusy(false);
  }, [existing?.key, open, source?.officialUrl]);

  if (!value) return null;
  async function save() {
    if (!canConfigure) return;
    try {
      setBusy(true);
      const saved = await savePersonnelRequirement({ key, displayName, warningDays: Number(warningDays || 30), enabled, expiryRequired, documentRequired: documentType !== 'none' && documentType !== 'date_only', documentType, bookingPolicy, bookable: bookingPolicy === 'bookable', verificationMode: existing?.verificationMode || 'internal', officialVerificationEligible: existing?.officialVerificationEligible === true, blockingBehavior } as any);
      if (canConfigureSources && !onlineVerificationDisabled && (officialUrl.trim() || allowedHosts.trim() || source)) {
        await savePersonnelVerificationSource({ requirementKey: saved.key, displayName: saved.displayName, officialUrl: officialUrl.trim(), allowedHosts: allowedHosts.split(',').map((item) => item.trim()).filter(Boolean), enabled: true });
      }
      await onSaved();
    } catch (saveError) { showSystemAlert('Could not save requirement', errorMessage(saveError, String(saveError?.message || 'The requirement could not be saved.'))); }
    finally { setBusy(false); }
  }
  return <Modal visible={open} transparent animationType="slide" onRequestClose={busy ? undefined : onClose}><KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={s.modalSheet}><View style={s.modalHandle} /><ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
    <View style={s.modalHeader}><View style={s.modalHeaderIcon}><Ionicons name="options-outline" size={22} color={colors.navy} /></View><View style={s.flex}><Text style={s.modalKicker}>REQUIREMENT SETTINGS</Text><Text style={s.modalTitle}>{existing ? existing.displayName : 'New Personnel requirement'}</Text><Text style={s.modalSubtitle}>{canConfigure ? 'Manage requirement settings' : 'View requirement settings'}</Text></View><TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy}><Ionicons name="close" size={20} color={colors.navy} /></TouchableOpacity></View>
    <Text style={s.fieldLabel}>Reference code</Text><TextInput value={key} onChangeText={setKey} editable={!existing && canConfigure && !busy} placeholder="example_certificate" placeholderTextColor={colors.mutedText} style={s.searchInput} autoCapitalize="none" />
    <Text style={s.fieldLabel}>Display name</Text><TextInput value={displayName} onChangeText={setDisplayName} editable={canConfigure && !busy} style={s.searchInput} />
    <Text style={s.fieldLabel}>Warning days</Text><TextInput value={warningDays} onChangeText={setWarningDays} editable={canConfigure && !busy} keyboardType="number-pad" style={s.searchInput} />
    <ToggleRow label="Requirement enabled" value={enabled} onChange={setEnabled} disabled={!canConfigure || busy} /><ToggleRow label="Expiry date required" value={expiryRequired} onChange={setExpiryRequired} disabled={!canConfigure || busy} />
    <Text style={s.fieldLabel}>Document type</Text><View style={s.chipRow}>{['pdf', 'image_or_pdf', 'date_only', 'none'].map((item) => <Chip key={item} label={pretty(item)} active={documentType === item} disabled={!canConfigure || busy} onPress={() => setDocumentType(item)} />)}</View>
    <Text style={s.fieldLabel}>Booking policy</Text><View style={s.chipRow}>{['bookable', 'not_bookable', 'unconfigured'].map((item) => <Chip key={item} label={pretty(item)} active={bookingPolicy === item} disabled={!canConfigure || busy} onPress={() => setBookingPolicy(item)} />)}</View>
    <Text style={s.fieldLabel}>Blocking behavior</Text><View style={s.chipRow}>{['blocking', 'non_blocking', 'inherit'].map((item) => <Chip key={item} label={pretty(item)} active={blockingBehavior === item} disabled={!canConfigure || busy} onPress={() => setBlockingBehavior(item)} />)}</View>
    {onlineVerificationDisabled ? (
      <View style={s.precheckPanel}><Text style={s.cardTitle}>Document review only</Text><Text style={s.cardSubtitle}>SCFHS is reviewed from the submitted document. DutySync does not perform an online SCFHS verification.</Text></View>
    ) : (
      <><Text style={s.subheading}>Verification source</Text><Text style={s.fieldLabel}>Official verification page</Text><TextInput value={officialUrl} onChangeText={setOfficialUrl} editable={canConfigureSources && !busy} autoCapitalize="none" keyboardType="url" placeholder="https://..." placeholderTextColor={colors.mutedText} style={s.searchInput} /><Text style={s.fieldLabel}>Approved website domains</Text><TextInput value={allowedHosts} onChangeText={setAllowedHosts} editable={canConfigureSources && !busy} autoCapitalize="none" placeholder="example.org, verify.example.org" placeholderTextColor={colors.mutedText} style={s.searchInput} /></>
    )}
    {canConfigure ? <TouchableOpacity style={[s.approveBtn, busy && s.disabled]} onPress={() => { void save(); }} disabled={busy || !key.trim() || !displayName.trim()}>{busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="save-outline" size={18} color="#fff" />}<Text style={s.approveText}>Save Requirement</Text></TouchableOpacity> : <StatePanel icon="lock-closed-outline" title="Read-only" text="Owner or Operation access is required to change requirement configuration." />}
  </ScrollView></View></KeyboardAvoidingView></Modal>;
}

function SectionHeader({ eyebrow, title, subtitle, action, onAction }: any) { return <View style={s.sectionHeader}><View style={s.flex}><Text style={s.sectionEyebrow}>{eyebrow}</Text><Text style={s.sectionTitle}>{title}</Text><Text style={s.sectionSubtitle}>{subtitle}</Text></View>{action && <TouchableOpacity style={s.headerAction} onPress={onAction}><Text style={s.headerActionText}>{action}</Text></TouchableOpacity>}</View>; }
function StatePanel({ icon, title, text, loading, action, onAction }: any) { return <View style={s.statePanel}>{loading ? <ActivityIndicator color={colors.coral} /> : <Ionicons name={icon} size={24} color={colors.navy} />}<Text style={s.stateTitle}>{title}</Text><Text style={s.stateText}>{text}</Text>{action && <TouchableOpacity style={s.stateAction} onPress={onAction}><Text style={s.stateActionText}>{action}</Text></TouchableOpacity>}</View>; }
function Chip({ label, active, onPress, disabled }: any) { return <TouchableOpacity style={[s.chip, active && s.chipActive, disabled && s.disabled]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!disabled }}><Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text></TouchableOpacity>; }
function ToggleRow({ label, value, onChange, disabled }: any) { return <View style={s.toggleRow}><Text style={s.toggleLabel}>{label}</Text><Switch value={!!value} onValueChange={onChange} disabled={disabled} trackColor={{ false: '#D9DEE6', true: colors.sage }} thumbColor="#fff" /></View>; }
function InfoTile({ label, value }: any) { return <View style={s.infoTile}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue}>{String(value || '—')}</Text></View>; }
function Signal({ label, text, ok, neutral }: any) { const tone = neutral ? '#6C747E' : ok ? '#2B7655' : '#B9443A'; return <View style={s.signal}><Ionicons name={neutral ? 'remove-circle-outline' : ok ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={15} color={tone} /><View><Text style={s.signalLabel}>{label}</Text><Text style={[s.signalValue, { color: tone }]}>{text}</Text></View></View>; }
function Metric({ label, value, tone, icon }: any) { const visual: any = tone === 'ok' ? { c: '#2B7655', bg: '#F0F8F3' } : tone === 'bad' ? { c: '#B9443A', bg: '#FFF2EF' } : tone === 'purple' ? { c: '#5C4DAF', bg: '#F7F4FE' } : tone === 'warn' ? { c: '#9A6500', bg: '#FFF8EA' } : { c: '#35679F', bg: '#F1F6FB' }; return <View style={[s.metric, { backgroundColor: visual.bg }]}><Ionicons name={icon} size={18} color={visual.c} /><Text style={[s.metricValue, { color: visual.c }]}>{num(value)}</Text><Text style={s.metricLabel}>{label}</Text></View>; }

const s = StyleSheet.create({
  scroll: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 10, paddingBottom: 80, gap: 14 },
  flex: { flex: 1, minWidth: 0 }, sectionGap: { gap: 12 }, stack: { gap: 10 }, disabled: { opacity: 0.5 },
  accessRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  accessBadge: { minHeight: 36, borderRadius: 18, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EEF8F1', borderWidth: 1, borderColor: '#D7E8DC' },
  accessBadgeText: { color: '#2B7655', fontSize: 11.5, fontWeight: '900' }, accessDate: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  tabs: { gap: 8, paddingVertical: 2 }, tab: { minHeight: 44, borderRadius: 17, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, tabActive: { backgroundColor: colors.navy, borderColor: colors.navy }, tabText: { color: colors.navy, fontSize: 12, fontWeight: '900' }, tabTextActive: { color: '#fff' },
  metric: { minHeight: 104, borderRadius: 22, padding: 12, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' }, metricValue: { fontSize: 24, fontWeight: '900', marginTop: 10 }, metricLabel: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 2 },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 2 }, sectionEyebrow: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 }, sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 2 }, sectionSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 4, maxWidth: 720 }, headerAction: { minHeight: 40, borderRadius: 14, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, headerActionText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 40, borderRadius: 999, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, chipActive: { backgroundColor: colors.navy, borderColor: colors.navy }, chipText: { color: colors.navy, fontSize: 11, fontWeight: '900' }, chipTextActive: { color: '#fff' },
  statePanel: { minHeight: 150, borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 7 }, stateTitle: { color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }, stateText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', textAlign: 'center', maxWidth: 520 }, stateAction: { minHeight: 42, borderRadius: 15, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy, marginTop: 6 }, stateActionText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  reviewRow: { minHeight: 100, borderRadius: 23, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11, ...shadow.soft }, reviewIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, reviewIconBlue: { backgroundColor: '#EAF2FB' }, reviewIconPurple: { backgroundColor: '#F0ECFC' }, rowKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }, rowTitle: { color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900', marginTop: 2 }, rowMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 }, rowSub: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', lineHeight: 15, marginTop: 3 }, rowRight: { alignItems: 'flex-end', gap: 12 }, precheckBadge: { minHeight: 27, borderRadius: 14, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F0ECFC' }, precheckBadgeText: { color: '#5C4DAF', fontSize: 9.5, fontWeight: '900' },
  lifecycleNotice: { borderRadius: 18, padding: 11, flexDirection: 'row', gap: 8, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9' }, lifecycleNoticeText: { flex: 1, color: '#7A5A22', fontSize: 11, lineHeight: 16, fontWeight: '700' },
  searchInput: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: '#DCE2E9', backgroundColor: '#fff', paddingHorizontal: 13, color: colors.text, fontSize: 13, fontWeight: '700' }, reasonInput: { minHeight: 92, paddingTop: 12, textAlignVertical: 'top' },
  employeeRow: { minHeight: 86, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, employeeAvatar: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, employeeAvatarWarn: { backgroundColor: '#FFE6E2' }, employeeAvatarOk: { backgroundColor: '#E0F2E7' }, statusBadge: { minHeight: 30, borderRadius: 15, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' }, statusBadgeWarn: { backgroundColor: '#FFEAE7' }, statusBadgeOk: { backgroundColor: '#EAF6EF' }, statusBadgeNeutral: { backgroundColor: '#EFF1F3' }, statusBadgeText: { fontSize: 10.5, fontWeight: '900' },
  requirementRow: { minHeight: 92, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, requirementIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lifecycleCard: { borderRadius: 24, backgroundColor: '#FFF9EF', borderColor: '#F0DFB9' }, cardTitle: { color: colors.text, fontSize: 15, fontWeight: '900' }, cardSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 3 }, lifecycleRow: { minHeight: 64, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(16,33,61,0.08)', marginTop: 10, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }, retryBtn: { minHeight: 40, minWidth: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5D4AF' }, retryBtnText: { color: '#8F5A00', fontSize: 10.5, fontWeight: '900' },
  auditRow: { minHeight: 78, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', gap: 10 }, auditDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.sage, marginTop: 6 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4,14,30,0.48)' }, modalSheet: { maxHeight: '94%', borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: '#FFFDFC', paddingTop: 9, ...shadow.soft }, modalHandle: { width: 42, height: 5, borderRadius: 3, alignSelf: 'center', backgroundColor: '#D8DCE3', marginBottom: 8 }, modalScroll: { paddingHorizontal: 17, paddingBottom: 34, gap: 12 }, modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, modalHeaderIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF0F7' }, modalKicker: { color: '#5C4DAF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }, modalTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900', marginTop: 2 }, modalSubtitle: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 }, closeBtn: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F3F6' },
  infoTile: { minHeight: 76, borderRadius: 18, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E7ED', padding: 11 }, infoLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 }, infoValue: { color: colors.text, fontSize: 12, lineHeight: 17, fontWeight: '900', marginTop: 5 },
  precheckPanel: { borderRadius: 20, padding: 12, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8' }, precheckWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, signal: { width: '48%', minHeight: 54, borderRadius: 15, backgroundColor: '#fff', padding: 9, flexDirection: 'row', alignItems: 'flex-start', gap: 7 }, signalLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800' }, signalValue: { fontSize: 10.5, fontWeight: '900', marginTop: 2 },
  copyRefBox: { marginTop: 10, borderRadius: 14, padding: 10, backgroundColor: '#F8F7FC', borderWidth: 1, borderColor: '#E4E0F1' }, copyRefLabel: { color: '#746B98', fontSize: 9.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.45 }, copyRefValue: { color: colors.navy, fontSize: 13, lineHeight: 19, fontWeight: '900', marginTop: 3 }, copyRefHint: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginTop: 2 },
  linkBtn: { minHeight: 48, borderRadius: 16, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8' }, linkBtnText: { color: '#5C4DAF', fontSize: 12, fontWeight: '900' }, evidenceCard: { borderRadius: 20, padding: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, evidenceHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 }, secondarySmall: { minHeight: 40, borderRadius: 14, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF' }, secondarySmallText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, evidenceImage: { width: '100%', height: 300, borderRadius: 16, backgroundColor: '#F4F5F7', marginTop: 12 }, ocrBox: { borderRadius: 16, padding: 10, backgroundColor: '#F7F4FE', marginTop: 10 }, ocrLabel: { color: '#5C4DAF', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 }, ocrText: { color: '#514E63', fontSize: 10.5, lineHeight: 16, fontWeight: '600', marginTop: 5 },
  fieldLabel: { color: colors.navy, fontSize: 11.5, fontWeight: '900', marginBottom: -5, marginTop: 3 }, approveBtn: { minHeight: 52, borderRadius: 18, backgroundColor: '#2B7655', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, approveText: { color: '#fff', fontSize: 13, fontWeight: '900' }, decisionRow: { flexDirection: 'row', gap: 8 }, requestBtn: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 }, requestText: { color: '#8F5A00', fontSize: 11, fontWeight: '900', textAlign: 'center' }, rejectBtn: { minWidth: 100, minHeight: 50, borderRadius: 17, backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F0D0CA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 }, rejectText: { color: '#B9443A', fontSize: 11, fontWeight: '900' },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 6 }, itemRow: { minHeight: 68, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }, itemStatus: { maxWidth: 100, fontSize: 10.5, fontWeight: '900', textAlign: 'right' }, itemStatusGood: { color: '#2B7655' }, itemStatusBad: { color: '#B9443A' }, assignmentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, assignmentChip: { minHeight: 40, borderRadius: 15, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE3EA' }, assignmentChipActive: { backgroundColor: colors.navy, borderColor: colors.navy }, assignmentText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, assignmentTextActive: { color: '#fff' }, toggleRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(16,33,61,0.08)' }, toggleLabel: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '800' },
});
