import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { resolvePremiumStatusTone } from './appearance/premiumCardTones';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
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
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { useDutySyncModalAlert } from './components/DutySyncModalAlert';
import PersonnelDocumentViewer from './PersonnelDocumentViewer';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, formatHumanDate, useDutySyncUI } from './DutySyncUI';
import AdaptiveGrid from './components/AdaptiveGrid';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import {
  acknowledgePersonnelSubmission,
  assignPersonnelRequirement,
  loadPersonnelBookingRegister,
  loadPersonnelComplianceReport,
  loadPersonnelControlHome,
  loadPersonnelEmployeeControlState,
  loadPersonnelRecentAudit,
  loadPersonnelRequirementCatalog,
  loadPersonnelSubmissionEvidence,
  loadPersonnelSubmissionPreview,
  loadPersonnelVerificationSources,
  markPersonnelSubmissionFiled,
  personnelCallableDateLabel,
  personnelEvidenceDataUri,
  removePersonnelRequirement,
  recheckPersonnelSubmissionVerification,
  recordPersonnelDocumentShare,
  retryPersonnelStorageCleanup,
  reviewPersonnelSubmission,
  savePersonnelRequirement,
  searchPersonnelEmployees,
  savePersonnelVerificationSource,
  submitPersonnelCredentialForEmployee,
  type PersonnelAuditEvent,
  type PersonnelComplianceReport,
  type PersonnelComplianceRow,
  type PersonnelControlHome,
  type PersonnelControlSubmission,
  type PersonnelEmployeeControlState,
  type PersonnelEmployeeSearchResult,
  type PersonnelRequirement,
  type PersonnelSubmissionEvidence,
  type PersonnelVerificationSource,
} from './personnelControlCenterService';
import {
  pickPersonnelEvidence,
  type PersonnelPickedEvidence,
} from './personnelSubmissionService';
import {
  generatedPersonnelRequirementKey,
  personnelAuditActionLabel,
  personnelAuditActorLabel,
  personnelAuditRequirementLabel,
  personnelAuditTone,
  personnelBlockingBehaviorLabel,
  personnelBookingPolicyLabel,
  personnelDocumentTypeLabel,
  personnelErrorMessage,
  personnelExpirySourceNote,
  personnelReviewFindings,
  personnelUploadErrorMessage,
} from './personnelPresentation';

const HIT = { top: 8, bottom: 8, left: 8, right: 8 } as const;
type TabKey = 'action' | 'reports' | 'admin' | 'activity';
type ActionLane = 'review' | 'booking' | 'filing';
type BookingLaneView = 'review' | 'confirmed';
type FilingLaneView = 'new' | 'done';
type ComplianceFilter = 'all' | 'action' | 'expired' | 'expiring' | 'missing' | 'compliant';

function num(value: any) { return Number(value || 0); }
function clean(value: any) { return String(value || '').trim(); }
function lower(value: any) { return clean(value).toLowerCase(); }
function pretty(value: any) { return clean(value).replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()); }
function controlRequirementKey(value: any) { return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }
function personnelDateFromIso(value: any) {
  const match = clean(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  return date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]) ? date : null;
}
function personnelIsoFromDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function bytesLabel(value: any) {
  const bytes = num(value);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function verificationStatusCopy(status: any) {
  const value = lower(status);
  if (value === 'officially_verified') return { title: 'Official verification', detail: 'Verified with the issuing organization.', tone: 'ok' as const };
  if (['official_invalid', 'official_not_found', 'official_revoked'].includes(value)) return { title: 'Official verification failed', detail: 'This certificate could not be confirmed by the issuing organization.', tone: 'bad' as const };
  if (value === 'official_identity_mismatch') return { title: 'Official verification failed', detail: 'The holder confirmed by the issuing organization does not match this employee.', tone: 'bad' as const };
  if (value === 'official_credential_mismatch') return { title: 'Official verification failed', detail: 'The credential confirmed by the issuing organization does not match this requirement.', tone: 'bad' as const };
  if (value === 'official_date_conflict') return { title: 'Official verification failed', detail: 'The dates confirmed by the issuing organization conflict with the submitted certificate.', tone: 'bad' as const };
  if (value === 'suspicious_verification_link') return { title: 'Security check', detail: 'The verification link in the submitted certificate could not be trusted.', tone: 'bad' as const };
  if (['source_unavailable', 'official_timeout', 'official_rate_limited'].includes(value)) return { title: 'Needs review', detail: "The issuing organization's verification service is temporarily unavailable.", tone: 'warn' as const };
  if (['official_captcha_required', 'official_unsupported', 'official_inconclusive'].includes(value)) return { title: 'Needs review', detail: 'The official verification requires reviewer confirmation.', tone: 'warn' as const };
  if (value === 'preliminary_match') return { title: 'Document check complete', detail: 'The submitted document details are consistent. Official verification is still required.', tone: 'purple' as const };
  if (value === 'preliminary_mismatch') return { title: 'Document check needs attention', detail: 'One or more submitted document details do not match this requirement.', tone: 'bad' as const };
  if (value === 'assisted') return { title: 'Needs review', detail: 'Complete the check using the issuing organization’s official verification page.', tone: 'purple' as const };
  return { title: 'Under review', detail: 'Review the submitted document and any official verification result before applying the update.', tone: 'purple' as const };
}

function credentialExpiryLabel(value: any, precision: any) {
  const iso = clean(value);
  if (lower(precision) !== 'month') return iso;
  const match = iso.match(/^(\d{4})-(\d{2})/);
  if (!match) return iso;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return iso;
  return new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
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

async function openOfficialUrl(url: any, showAlert: (title: string, message: string) => void) {
  const value = clean(url);
  if (!/^https:\/\//i.test(value)) {
    showAlert('Official page unavailable', 'DutySync did not receive a trusted official verification link.');
    return;
  }
  try {
    await Linking.openURL(value);
  } catch {
    showAlert('Could not open official page', 'The verification website could not be opened on this device. Try again or use the displayed certificate number on the provider website.');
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

export default function StaffPersonnelFileLookupScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  useAndroidNoHistoryFallback(navigation);
  const [home, setHome] = useState<PersonnelControlHome | null>(null);
  const [tab, setTab] = useState<TabKey>('action');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionLane, setActionLane] = useState<ActionLane>('review');
  const initialActionLane = String(route?.params?.initialActionLane || '').toLowerCase();

  useEffect(() => {
    if (!['review', 'booking', 'filing'].includes(initialActionLane)) return;
    setTab('action');
    setActionLane(initialActionLane as ActionLane);
  }, [initialActionLane]);

  const [selectedSubmission, setSelectedSubmission] = useState<PersonnelControlSubmission | null>(null);
  const [recordViewer, setRecordViewer] = useState<PersonnelControlSubmission | null>(null);
  const [bookingLoadingMore, setBookingLoadingMore] = useState(false);
  const [bookingLoadError, setBookingLoadError] = useState('');
  const [ackBusyId, setAckBusyId] = useState('');
  const [report, setReport] = useState<PersonnelComplianceReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [complianceFilter, setComplianceFilter] = useState<ComplianceFilter>('all');
  const [staffSearch, setStaffSearch] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [employeeSearchResults, setEmployeeSearchResults] = useState<PersonnelEmployeeSearchResult[]>([]);
  const [employeeSearchLoading, setEmployeeSearchLoading] = useState(false);
  const [employeeSearchError, setEmployeeSearchError] = useState('');
  const [employeeSearchTouched, setEmployeeSearchTouched] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<PersonnelEmployeeSearchResult | null>(null);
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
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditCursor, setAuditCursor] = useState('');
  const [cleanupBusyId, setCleanupBusyId] = useState('');
  const [filingBusyId, setFilingBusyId] = useState('');
  const [auditViewer, setAuditViewer] = useState<{ submissionId: string; submissionKind: string; title: string } | null>(null);
  const requestInFlightRef = useRef({ home: false, compliance: false, requirements: false, audit: false, employeeSearch: false });

  async function refreshHome() {
    if (requestInFlightRef.current.home) return;
    requestInFlightRef.current.home = true;
    try {
      setLoading(true);
      setError('');
      const next = await loadPersonnelControlHome();
      setHome(next);
    } catch (loadError) {
      console.log('Personnel Control Center load error:', loadError);
      setHome(null);
      setError(personnelErrorMessage(loadError, 'Personnel File Control Center could not be loaded.'));
    } finally {
      requestInFlightRef.current.home = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshHome();
    const unsubscribe = navigation?.addListener?.('focus', refreshHome);
    return () => unsubscribe?.();
  }, [navigation]);

  async function ensureCompliance(force = false) {
    if ((!force && report) || reportLoading || requestInFlightRef.current.compliance) return;
    requestInFlightRef.current.compliance = true;
    try {
      setReportLoading(true);
      setReportError('');
      setReport(await loadPersonnelComplianceReport());
    } catch (loadError) {
      console.log('Personnel compliance report error:', loadError);
      setReportError('Personnel report could not be loaded.');
    } finally {
      requestInFlightRef.current.compliance = false;
      setReportLoading(false);
    }
  }

  async function ensureRequirements(force = false) {
    if ((!force && requirements.length) || requirementsLoading || requestInFlightRef.current.requirements) return;
    requestInFlightRef.current.requirements = true;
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
      setRequirementsError('Personnel administration settings could not be loaded.');
    } finally {
      requestInFlightRef.current.requirements = false;
      setRequirementsLoading(false);
    }
  }

  async function ensureAudit(force = false, append = false) {
    if ((!force && !append && audit.length) || auditLoading || requestInFlightRef.current.audit) return;
    if (append && !auditHasMore) return;
    requestInFlightRef.current.audit = true;
    try {
      setAuditLoading(true);
      setAuditError('');
      const page = await loadPersonnelRecentAudit(append ? auditCursor : '');
      if (append) {
        const merged = new Map<string, PersonnelAuditEvent>();
        [...audit, ...page.events].forEach((event) => merged.set(event.id, event));
        setAudit(Array.from(merged.values()));
      } else {
        setAudit(page.events);
      }
      setAuditHasMore(page.hasMore);
      setAuditCursor(page.nextCursor);
    } catch (loadError) {
      console.log('Personnel history error:', loadError);
      setAuditError('Personnel history could not be loaded.');
    } finally {
      requestInFlightRef.current.audit = false;
      setAuditLoading(false);
    }
  }

  function selectTab(next: TabKey) {
    setTab(next);
    if (next === 'reports') void ensureCompliance();
    if (next === 'admin') void ensureRequirements();
    if (next === 'activity') void ensureAudit();
  }

  async function runEmployeeSearch() {
    const query = clean(employeeSearch);
    setEmployeeSearchTouched(true);
    if (query.length < 2 || employeeSearchLoading || requestInFlightRef.current.employeeSearch) {
      if (query.length < 2) setEmployeeSearchError('Enter at least 2 characters from the employee name or KFMC ID.');
      return;
    }
    requestInFlightRef.current.employeeSearch = true;
    try {
      setEmployeeSearchLoading(true);
      setEmployeeSearchError('');
      setEmployeeSearchResults(await searchPersonnelEmployees(query));
    } catch (searchError) {
      console.log('Personnel employee search error:', searchError);
      setEmployeeSearchResults([]);
      setEmployeeSearchError(personnelErrorMessage(searchError, 'Employee search is temporarily unavailable.'));
    } finally {
      requestInFlightRef.current.employeeSearch = false;
      setEmployeeSearchLoading(false);
    }
  }

  async function openEmployee(result: PersonnelEmployeeSearchResult) {
    if (!result?.employeeId || employeeLoading) return;
    try {
      setEmployeeLoading(true);
      const nextState = await loadPersonnelEmployeeControlState({
        employeeId: result.employeeId,
        employeeDocumentId: result.employeeDocumentId,
      });
      setEmployeeState(nextState);
      setSelectedEmployee({
        ...result,
        employeeDocumentId: nextState.employeeDocumentId || result.employeeDocumentId,
        employeeId: nextState.employeeId,
        employeeName: nextState.employeeName || result.employeeName || `Employee ${nextState.employeeId}`,
        isActive: true,
      });
      if (!requirements.length) await ensureRequirements();
    } catch (loadError) {
      console.log('Personnel employee detail error:', loadError);
      setSelectedEmployee(null);
      setEmployeeState(null);
      setTimeout(() => Alert.alert('Employee not available', personnelErrorMessage(loadError, 'The employee file could not be opened. Search again and try another result.')), 0);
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
      setEmployeeState(await loadPersonnelEmployeeControlState({ employeeId: selectedEmployee.employeeId, employeeDocumentId: selectedEmployee.employeeDocumentId }));
    } catch (actionError) {
      throw actionError;
    } finally {
      setEmployeeLoading(false);
    }
  }

  async function refreshAfterCredentialSubmission() {
    if (!selectedEmployee) return false;
    try {
      setEmployeeLoading(true);
      const [nextEmployeeState, nextReport] = await Promise.all([
        loadPersonnelEmployeeControlState({ employeeId: selectedEmployee.employeeId, employeeDocumentId: selectedEmployee.employeeDocumentId }),
        report ? loadPersonnelComplianceReport() : Promise.resolve(null),
      ]);
      setEmployeeState(nextEmployeeState);
      if (nextReport) setReport(nextReport);
      await refreshHome();
      return true;
    } catch (refreshError) {
      console.log('Personnel credential refresh error:', refreshError);
      return false;
    } finally {
      setEmployeeLoading(false);
    }
  }

  async function loadMoreBookings() {
    if (!home?.bookingRegister?.hasMore || bookingLoadingMore) return;
    try {
      setBookingLoadingMore(true);
      setBookingLoadError('');
      const page = await loadPersonnelBookingRegister(home.bookingRegister.nextCursor);
      setHome((current) => {
        if (!current) return current;
        const merged = new Map<string, PersonnelControlSubmission>();
        [...current.bookingRegister.submissions, ...page.submissions].forEach((item) => merged.set(item.id, item));
        return {
          ...current,
          bookingRegister: { ...page, pendingTruncated: current.bookingRegister.pendingTruncated === true || page.pendingTruncated === true, submissions: Array.from(merged.values()) },
        };
      });
    } catch (loadError) {
      console.log('Personnel booking register load error:', loadError);
      setBookingLoadError(personnelErrorMessage(loadError, 'More bookings could not be loaded.'));
    } finally {
      setBookingLoadingMore(false);
    }
  }

  async function retryCleanup(item: PersonnelControlSubmission) {
    try {
      setCleanupBusyId(item.id);
      await retryPersonnelStorageCleanup(item.id, item.submissionKind);
      await refreshHome();
      if (tab === 'activity' || audit.length) await ensureAudit(true);
    } catch (cleanupError) {
      Alert.alert('Follow-up still pending', personnelErrorMessage(cleanupError, 'The submitted file could not be cleaned up yet.'));
    } finally {
      setCleanupBusyId('');
    }
  }

  async function completeFiling(item: PersonnelControlSubmission) {
    if (filingBusyId) return;
    try {
      setFilingBusyId(item.id);
      await markPersonnelSubmissionFiled({ submissionId: item.id });
      await refreshHome();
      await ensureAudit(true);
    } catch (filingError) {
      Alert.alert('Filing not completed', personnelErrorMessage(filingError, 'This record could not be filed. Reload and try again.'));
    } finally {
      setFilingBusyId('');
    }
  }

  function patchSubmission(item: PersonnelControlSubmission) {
    const same = (entry: PersonnelControlSubmission) => entry.id === item.id && entry.submissionKind === item.submissionKind;
    setHome((current) => {
      if (!current) return current;
      const reviewQueue = current.reviewQueue.map((entry) => same(entry) ? { ...entry, ...item } : entry);
      const bookingSubmissions = current.bookingRegister.submissions.map((entry) => same(entry) ? { ...entry, ...item } : entry);
      const filingQueue = current.filingQueue.map((entry) => same(entry) ? { ...entry, ...item } : entry);
      const unacknowledged = [...reviewQueue, ...bookingSubmissions, ...filingQueue].filter((entry) => entry.acknowledgedByMe !== true).length;
      return {
        ...current,
        reviewQueue,
        bookingRegister: { ...current.bookingRegister, submissions: bookingSubmissions },
        filingQueue,
        reviewSummary: { ...current.reviewSummary, unacknowledged },
      };
    });
    setSelectedSubmission((current) => current && same(current) ? { ...current, ...item } : current);
    setRecordViewer((current) => current && same(current) ? { ...current, ...item } : current);
    setEmployeeState((current) => {
      if (!current?.file || !Array.isArray(current.file.items)) return current;
      const items = current.file.items.map((record: any) => {
        const activity = record?.controlActivity && typeof record.controlActivity === 'object' ? record.controlActivity : {};
        const slot = item.submissionKind === 'booking' ? activity.booking : activity.credential;
        if (!slot || clean(slot.id) !== item.id) return record;
        return {
          ...record,
          controlActivity: {
            ...activity,
            [item.submissionKind === 'booking' ? 'booking' : 'credential']: {
              ...slot,
              id: item.id,
              submissionKind: item.submissionKind,
              status: item.status,
              acknowledgedByMe: item.acknowledgedByMe === true,
              acknowledgedAt: item.acknowledgedAt || null,
              acknowledgementCount: num(item.acknowledgementCount),
            },
          },
        };
      });
      return { ...current, file: { ...current.file, items } };
    });
  }

  async function acknowledgeItem(item: PersonnelControlSubmission) {
    if (item.acknowledgedByMe === true) return;
    const busyKey = `${item.submissionKind}:${item.id}`;
    if (ackBusyId) return;
    try {
      setAckBusyId(busyKey);
      const updated = await acknowledgePersonnelSubmission({ submissionId: item.id, submissionKind: item.submissionKind });
      patchSubmission(updated);
      if (audit.length) void ensureAudit(true);
    } catch (ackError) {
      Alert.alert('Acknowledgement not saved', personnelErrorMessage(ackError, 'The acknowledgement could not be saved. Please try again.'));
    } finally {
      setAckBusyId('');
    }
  }

  async function acknowledgeEmployeeActivity(activity: any, fallback: { requirementKey?: string; requirementName?: string }) {
    const id = clean(activity?.id);
    const submissionKind = clean(activity?.submissionKind) || 'credential';
    if (!id || activity?.acknowledgedByMe === true) return;
    await acknowledgeItem({
      id,
      submissionKind,
      status: clean(activity?.status) || 'approved',
      requirementKey: clean(fallback.requirementKey),
      requirementName: clean(fallback.requirementName),
      employeeId: selectedEmployee?.employeeId || '',
      employeeName: selectedEmployee?.employeeName || '',
      fileName: '',
      contentType: '',
      byteSize: 0,
      acknowledgedByMe: false,
    });
  }

  async function recordDocumentShare(submissionId: string, submissionKind: string, channel: 'email' | 'share') {
    await recordPersonnelDocumentShare({ submissionId, submissionKind, channel });
    if (audit.length) void ensureAudit(true);
  }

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
      <KeyboardAvoidingView style={s.screenFlex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={[ui.scroll, s.scroll]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        >
          <ProfileJourneyHero
            title="Personnel Control"
            subtitle="One operational workspace for team actions, staff files, reports, administration, and history."
            eyebrow="PERSONNEL OPERATIONS"
            kind="personnel"
            tone="sage"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />

          {loading ? (
            <StatePanel icon="sync-outline" title="Opening Personnel Control" text="Checking your access." loading />
          ) : error ? (
            <EmptyBox title="Access restricted" subtitle={error} />
          ) : !home || !access?.allowed ? (
            <EmptyBox title="Access restricted" subtitle="Personnel Control access is not active for this account." />
          ) : (
            <>
              <View style={s.accessRow}>
                <View style={s.accessBadge}><Ionicons name="shield-checkmark-outline" size={17} color={appearanceColor("#2B7655", 'success')} /><Text style={s.accessBadgeText}>{roleLabel}</Text></View>
                <Text style={s.accessDate}>Today · {access.todayDateKey || '—'}</Text>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} keyboardShouldPersistTaps="handled">
                {([
                  ['action', 'Action Center', 'flash-outline'],
                  ['reports', 'Reports', 'analytics-outline'],
                  ['admin', 'Administration', 'options-outline'],
                  ['activity', 'History', 'time-outline'],
                ] as Array<[TabKey, string, any]>).map(([key, label, icon]) => (
                  <TouchableOpacity key={key} style={[s.tab, tab === key && s.tabActive]} onPress={() => selectTab(key)} accessibilityRole="button" accessibilityState={{ selected: tab === key }}>
                    <Ionicons name={icon} size={16} color={tab === key ? '#fff' : appearanceColor(colors.navy, 'text')} />
                    <Text style={[s.tabText, tab === key && s.tabTextActive]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {tab === 'action' && (
                <ActionCenterTab
                  home={home}
                  initialActionLane={initialActionLane}
                  lane={actionLane}
                  setLane={setActionLane}
                  ackBusyId={ackBusyId}
                  filingBusyId={filingBusyId}
                  bookingLoadingMore={bookingLoadingMore}
                  bookingLoadError={bookingLoadError}
                  employeeSearch={employeeSearch}
                  setEmployeeSearch={(value: string) => { setEmployeeSearch(value); setEmployeeSearchError(''); setEmployeeSearchTouched(false); }}
                  employeeSearchResults={employeeSearchResults}
                  employeeSearchLoading={employeeSearchLoading}
                  employeeSearchError={employeeSearchError}
                  employeeSearchTouched={employeeSearchTouched}
                  employeeLoading={employeeLoading}
                  canAcknowledge={access?.capabilities?.canAcknowledge === true}
                  canManageCredentials={access?.capabilities?.canManageCredentials === true}
                  onSearchEmployee={() => { void runEmployeeSearch(); }}
                  onOpenEmployee={(row: PersonnelEmployeeSearchResult) => { void openEmployee(row); }}
                  onOpenReview={setSelectedSubmission}
                  onOpenRecord={setRecordViewer}
                  onAcknowledge={acknowledgeItem}
                  onCompleteFiling={completeFiling}
                  onRefresh={refreshHome}
                  onLoadMoreBookings={() => { void loadMoreBookings(); }}
                  auditEvents={audit}
                  auditLoading={auditLoading}
                  auditError={auditError}
                  auditHasMore={auditHasMore}
                  onEnsureFilingHistory={() => { void ensureAudit(); }}
                  onLoadMoreFilingHistory={() => { void ensureAudit(false, true); }}
                  onPreviewFiled={(event: PersonnelAuditEvent) => {
                    const submissionId = clean(event.submissionId || event.details?.submissionId);
                    if (!submissionId) return;
                    const submissionKind = clean(event.submissionKind || event.details?.submissionKind || 'credential') || 'credential';
                    setAuditViewer({
                      submissionId,
                      submissionKind,
                      title: personnelAuditRequirementLabel(event.requirementName, event.requirementKey),
                    });
                  }}
                />
              )}

              {tab === 'reports' && (
                <ComplianceTab
                  report={report}
                  loading={reportLoading}
                  error={reportError}
                  rows={reportRows}
                  search={staffSearch}
                  setSearch={setStaffSearch}
                  filter={complianceFilter}
                  setFilter={setComplianceFilter}
                  onRefresh={() => ensureCompliance(true)}
                />
              )}

              {tab === 'admin' && (
                <RequirementsTab
                  access={access}
                  requirements={requirements}
                  sources={sources}
                  loading={requirementsLoading}
                  error={requirementsError}
                  onEdit={(item) => setEditingRequirement(item)}
                  onAdd={() => setEditingRequirement('new')}
                  onRefresh={() => ensureRequirements(true)}
                  lifecycleIssues={home?.lifecycleIssues || []}
                  cleanupBusyId={cleanupBusyId}
                  onRetryCleanup={retryCleanup}
                />
              )}

              {tab === 'activity' && (
                <AuditTab
                  events={audit}
                  loading={auditLoading}
                  error={auditError}
                  hasMore={auditHasMore}
                  onPreview={(event: PersonnelAuditEvent) => {
                    const submissionId = clean(event.submissionId || event.details?.submissionId);
                    if (!submissionId) return;
                    const submissionKind = clean(event.submissionKind || event.details?.submissionKind || (event.action === 'booking_evidence_submitted' ? 'booking' : 'credential')) || 'credential';
                    setAuditViewer({
                      submissionId,
                      submissionKind,
                      title: personnelAuditRequirementLabel(event.requirementName, event.requirementKey),
                    });
                  }}
                  onRefresh={() => ensureAudit(true)}
                  onLoadMore={() => ensureAudit(false, true)}
                />
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <ReviewModal
        submission={selectedSubmission}
        todayDateKey={access?.todayDateKey || ''}
        ackBusy={!!selectedSubmission && ackBusyId === `${selectedSubmission.submissionKind}:${selectedSubmission.id}`}
        canAcknowledge={access?.capabilities?.canAcknowledge === true}
        onAcknowledge={acknowledgeItem}
        onDocumentShared={(channel) => selectedSubmission ? recordDocumentShare(selectedSubmission.id, selectedSubmission.submissionKind, channel) : Promise.resolve()}
        onClose={() => setSelectedSubmission(null)}
        onVerificationChanged={async () => { await refreshHome(); }}
        onReviewed={async () => {
          setSelectedSubmission(null);
          await refreshHome();
          if (audit.length || tab === 'activity') await ensureAudit(true);
          if (report) await ensureCompliance(true);
          if (selectedEmployee) {
            setEmployeeState(await loadPersonnelEmployeeControlState({ employeeId: selectedEmployee.employeeId, employeeDocumentId: selectedEmployee.employeeDocumentId }));
          }
        }}
      />

      <EmployeeModal
        row={selectedEmployee}
        state={employeeState}
        requirements={requirements}
        loading={employeeLoading}
        ackBusyId={ackBusyId}
        canAcknowledge={access?.capabilities?.canAcknowledge === true}
        canAssign={access?.capabilities?.canAssignRequirements === true}
        canManageCredentials={access?.capabilities?.canManageCredentials === true}
        onAcknowledgeActivity={acknowledgeEmployeeActivity}
        onDocumentShared={recordDocumentShare}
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

      <PersonnelDocumentViewer
        visible={!!recordViewer}
        title={recordViewer?.requirementName || pretty(recordViewer?.requirementKey) || 'Personnel document'}
        submissionId={recordViewer?.id || ''}
        submissionKind={recordViewer?.submissionKind || 'credential'}
        onClose={() => setRecordViewer(null)}
        loadPreview={() => loadPersonnelSubmissionPreview(recordViewer!.id, recordViewer!.submissionKind)}
        loadOriginal={() => loadPersonnelSubmissionEvidence(recordViewer!.id, recordViewer!.submissionKind)}
        onShareCompleted={(channel) => recordDocumentShare(recordViewer!.id, recordViewer!.submissionKind, channel)}
      />

      <PersonnelDocumentViewer
        visible={!!auditViewer}
        title={auditViewer?.title || 'Personnel document'}
        submissionId={auditViewer?.submissionId || ''}
        submissionKind={auditViewer?.submissionKind || 'credential'}
        onClose={() => setAuditViewer(null)}
        loadPreview={() => loadPersonnelSubmissionPreview(auditViewer!.submissionId, auditViewer!.submissionKind)}
        loadOriginal={() => loadPersonnelSubmissionEvidence(auditViewer!.submissionId, auditViewer!.submissionKind)}
        onShareCompleted={(channel) => recordDocumentShare(auditViewer!.submissionId, auditViewer!.submissionKind, channel)}
      />
    </SafeAreaView>
  );
}

function ActionCenterTab({
  home,
  initialActionLane,
  lane,
  setLane,
  ackBusyId,
  filingBusyId,
  bookingLoadingMore,
  bookingLoadError,
  employeeSearch,
  setEmployeeSearch,
  employeeSearchResults,
  employeeSearchLoading,
  employeeSearchError,
  employeeSearchTouched,
  employeeLoading,
  canAcknowledge,
  canManageCredentials,
  onSearchEmployee,
  onOpenEmployee,
  onOpenReview,
  onOpenRecord,
  onAcknowledge,
  onCompleteFiling,
  onRefresh,
  onLoadMoreBookings,
  auditEvents,
  auditLoading,
  auditError,
  auditHasMore,
  onEnsureFilingHistory,
  onLoadMoreFilingHistory,
  onPreviewFiled,
}: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const [bookingView, setBookingView] = useState<BookingLaneView>('review');
  const [filingView, setFilingView] = useState<FilingLaneView>('new');

  useEffect(() => {
    if (initialActionLane === 'booking') setBookingView('review');
    if (initialActionLane === 'filing') setFilingView('new');
  }, [initialActionLane]);

  const reviewQueue: PersonnelControlSubmission[] = Array.isArray(home?.reviewQueue) ? home.reviewQueue : [];
  const bookings: PersonnelControlSubmission[] = Array.isArray(home?.bookingRegister?.submissions) ? home.bookingRegister.submissions : [];
  const filingQueue: PersonnelControlSubmission[] = Array.isArray(home?.filingQueue) ? home.filingQueue : [];
  const pendingBookings = bookings.filter((item) => lower(item.status) === 'needs_review');
  const confirmedBookings = bookings.filter((item) => lower(item.status) === 'approved');
  const visibleBookings = bookingView === 'review' ? pendingBookings : confirmedBookings;
  const filedEvents: PersonnelAuditEvent[] = (Array.isArray(auditEvents) ? auditEvents : []).filter((event: PersonnelAuditEvent) => event.action === 'personnel_submission_filed');
  const reviewCount = reviewQueue.length;
  const bookingReviewCount = pendingBookings.length;
  const filingCount = filingQueue.length;
  const actionTotal = reviewCount + bookingReviewCount + filingCount;
  const newToYou = [...reviewQueue, ...bookings, ...filingQueue].filter((item) => item.acknowledgedByMe !== true).length;
  const bookingReviewCountLabel = home?.bookingRegister?.pendingTruncated ? `${bookingReviewCount}+` : String(bookingReviewCount);

  return (
    <View style={s.sectionGap}>
      <View style={s.commandCard}>
        <View style={s.commandGlowA} />
        <View style={s.commandGlowB} />
        <View style={s.commandCopy}>
          <Text style={s.commandEyebrow}>ACTION CENTER</Text>
          <Text style={s.commandTitle}>{actionTotal ? `${actionTotal} action${actionTotal === 1 ? '' : 's'} need attention` : 'Team work is clear'}</Text>
          <Text style={s.commandSubtitle}>
            {actionTotal
              ? 'Certificate review, booking decisions, and physical filing are separated into clear team lanes.'
              : confirmedBookings.length
                ? `${confirmedBookings.length} confirmed booking${confirmedBookings.length === 1 ? '' : 's'} remain visible below for follow-up.`
                : 'There are no Personnel actions waiting right now.'}
          </Text>
          <View style={s.commandStatusRow}>
            <View style={s.commandStatusPill}>
              <Ionicons name="eye-outline" size={14} color="#D7E7DE" />
              <Text style={s.commandStatusText}>{newToYou} new to you</Text>
            </View>
            <View style={s.commandStatusPill}>
              <Ionicons name="ticket-outline" size={14} color="#D7E7DE" />
              <Text style={s.commandStatusText}>{bookingReviewCountLabel} bookings need review</Text>
            </View>
          </View>
        </View>
        <View style={s.commandIcon}><Ionicons name={actionTotal ? 'flash-outline' : 'checkmark-done-outline'} size={26} color="#fff" /></View>
      </View>

      <AdaptiveGrid minItemWidth={100} maxColumns={3} gap={10}>
        <ActionLaneCard
          active={lane === 'review'}
          icon="shield-checkmark-outline"
          eyebrow="DECISIONS"
          title="Review & Approval"
          value={reviewCount}
          detail={reviewCount ? 'Certificates waiting for review' : 'No certificate reviews waiting'}
          tone="blue"
          onPress={() => setLane('review')}
        />
        <ActionLaneCard
          active={lane === 'booking'}
          icon="ticket-outline"
          eyebrow="BOOKING REGISTER"
          title="Bookings"
          value={bookingReviewCountLabel}
          detail={bookingReviewCount ? `${bookingReviewCount} awaiting review · ${confirmedBookings.length} confirmed` : confirmedBookings.length ? `${confirmedBookings.length} confirmed upcoming · none awaiting review` : 'No bookings awaiting review'}
          tone="purple"
          onPress={() => setLane('booking')}
        />
        <ActionLaneCard
          active={lane === 'filing'}
          icon="folder-open-outline"
          eyebrow="RECORD COMPLETION"
          title="Filing"
          value={filingCount}
          detail={filingCount ? 'Approved certificates ready to file' : 'Filing queue is complete'}
          tone="green"
          onPress={() => setLane('filing')}
        />
      </AdaptiveGrid>

      <View style={s.staffSearchPanel}>
        <View style={s.staffSearchHeader}>
          <View style={s.staffSearchIcon}><Ionicons name="people-outline" size={23} color="#fff" /></View>
          <View style={s.flex}>
            <Text style={s.staffSearchEyebrow}>STAFF FILE</Text>
            <Text style={s.staffSearchTitle}>Find a staff member</Text>
            <Text style={s.staffSearchSubtitle}>
              Search by employee name or KFMC ID to open the current Personnel file{canManageCredentials ? ' or add a certificate on the employee’s behalf.' : '.'}
            </Text>
          </View>
        </View>
        <View style={s.staffSearchRow}>
          <View style={s.staffSearchInputWrap}>
            <Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
            <TextInput
              value={employeeSearch}
              onChangeText={setEmployeeSearch}
              placeholder="Employee name or KFMC ID"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              style={s.staffSearchInput}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={onSearchEmployee}
              accessibilityLabel="Search staff by employee name or KFMC ID"
            />
          </View>
          <TouchableOpacity
            style={[s.staffSearchButton, (employeeSearchLoading || clean(employeeSearch).length < 2) && s.disabled]}
            onPress={onSearchEmployee}
            disabled={employeeSearchLoading || clean(employeeSearch).length < 2}
            accessibilityRole="button"
            accessibilityLabel="Search staff"
          >
            {employeeSearchLoading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search-outline" size={17} color="#fff" />}
            <Text style={s.staffSearchButtonText}>Search</Text>
          </TouchableOpacity>
        </View>
        {employeeSearchError ? <Text style={s.staffSearchError}>{employeeSearchError}</Text> : null}
        {employeeSearchResults.length ? (
          <View style={s.staffResultStack}>
            {employeeSearchResults.map((row: PersonnelEmployeeSearchResult) => (
              <PersonnelStaffSearchResultRow
                key={row.employeeDocumentId || row.employeeId}
                row={row}
                busy={employeeLoading}
                onOpen={() => onOpenEmployee(row)}
              />
            ))}
          </View>
        ) : employeeSearchTouched && !employeeSearchLoading && !employeeSearchError ? (
          <View style={s.staffSearchEmpty}>
            <Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
            <Text style={s.staffSearchEmptyText}>No matching active staff member was found.</Text>
          </View>
        ) : null}
      </View>

      {lane === 'review' ? (
        <View style={s.sectionGap}>
          <SectionHeader eyebrow="REVIEW & APPROVAL" title="Certificates waiting for a decision" subtitle="Certificate reviews only. Approve sends the certificate to Filing; reject or request a new document leaves the current approved record unchanged." action="Refresh" onAction={onRefresh} />
          <View style={s.stack}>
            {reviewQueue.map((item) => (
              <ReviewQueueRow key={`review:${item.id}`} item={item} onPress={() => onOpenReview(item)} />
            ))}
            {!reviewQueue.length ? <StatePanel icon="checkmark-circle-outline" title="Review queue complete" text="There are no certificates waiting for a decision." /> : null}
          </View>
        </View>
      ) : null}

      {lane === 'booking' ? (
        <View style={s.sectionGap}>
          <SectionHeader eyebrow="BOOKINGS" title="Booking decisions" subtitle="Approve confirms the booking in the employee file. Reject closes the booking request and keeps or restores the underlying credential state." action="Refresh" onAction={onRefresh} />
          <View style={s.chipRow}>
            <Chip label={`Needs Review ${pendingBookings.length}`} active={bookingView === 'review'} onPress={() => setBookingView('review')} />
            <Chip label={`Confirmed ${confirmedBookings.length}${home?.bookingRegister?.hasMore ? '+' : ''}`} active={bookingView === 'confirmed'} onPress={() => setBookingView('confirmed')} />
          </View>
          {home?.bookingRegister?.pendingTruncated ? (
            <View style={s.registerNotice}>
              <Ionicons name="information-circle-outline" size={18} color={appearanceColor("#6A57B6", 'violet')} />
              <Text style={s.registerNoticeText}>More booking requests are waiting than fit in the first review page. Complete or refresh the queue to continue.</Text>
            </View>
          ) : null}
          <View style={s.stack}>
            {visibleBookings.map((item) => (
              <BookingRegisterRow
                key={`booking:${item.id}`}
                item={item}
                canAcknowledge={canAcknowledge}
                ackBusy={ackBusyId === `booking:${item.id}`}
                onAcknowledge={() => onAcknowledge(item)}
                onReview={() => onOpenReview(item)}
              />
            ))}
            {!visibleBookings.length ? (
              <StatePanel
                icon={bookingView === 'review' ? 'checkmark-circle-outline' : 'ticket-outline'}
                title={bookingView === 'review' ? 'No bookings need review' : 'No confirmed upcoming bookings'}
                text={bookingView === 'review' ? 'Booking requests that need a decision will appear here.' : 'Approved upcoming bookings will remain visible here.'}
              />
            ) : null}
          </View>
          {bookingLoadError ? <Text style={s.staffSearchError}>{bookingLoadError}</Text> : null}
          {bookingView === 'confirmed' && home?.bookingRegister?.hasMore ? (
            <TouchableOpacity style={[s.loadMoreButton, bookingLoadingMore && s.disabled]} onPress={onLoadMoreBookings} disabled={bookingLoadingMore} accessibilityRole="button" accessibilityLabel="Load more confirmed bookings">
              {bookingLoadingMore ? <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} /> : <Ionicons name="ticket-outline" size={17} color={appearanceColor(colors.navy, 'text')} />}
              <Text style={s.loadMoreText}>Load More Bookings</Text>
            </TouchableOpacity>
          ) : bookingView === 'confirmed' && confirmedBookings.length ? <Text style={s.recordsCompleteText}>All current confirmed bookings are loaded.</Text> : null}
        </View>
      ) : null}

      {lane === 'filing' ? (
        <View style={s.sectionGap}>
          <SectionHeader eyebrow="FILING" title="Approved certificates ready for filing" subtitle="Auto-approved and reviewer-approved certificates enter New. Mark Filed only after the physical file step is complete; completed work moves to Done." action="Refresh" onAction={onRefresh} />
          <View style={s.chipRow}>
            <Chip label={`New ${filingQueue.length}`} active={filingView === 'new'} onPress={() => setFilingView('new')} />
            <Chip
              label={`Done ${filedEvents.length}`}
              active={filingView === 'done'}
              onPress={() => { setFilingView('done'); onEnsureFilingHistory(); }}
            />
          </View>

          {filingView === 'new' ? (
            <View style={s.stack}>
              {filingQueue.map((item) => (
                <FilingQueueRow
                  key={`filing:${item.id}`}
                  item={item}
                  busy={filingBusyId === item.id}
                  canAcknowledge={canAcknowledge}
                  ackBusy={ackBusyId === `${item.submissionKind}:${item.id}`}
                  onAcknowledge={() => onAcknowledge(item)}
                  onOpen={() => onOpenRecord(item)}
                  onComplete={() => onCompleteFiling(item)}
                />
              ))}
              {!filingQueue.length ? <StatePanel icon="folder-open-outline" title="Filing queue complete" text="There are no approved certificates waiting for physical filing." /> : null}
            </View>
          ) : (
            <View style={s.stack}>
              {auditLoading && !filedEvents.length ? <StatePanel icon="time-outline" title="Loading filed records" text="Loading recent completed filing work." loading /> : null}
              {auditError && !filedEvents.length ? <StatePanel icon="alert-circle-outline" title="Filed records unavailable" text={auditError} action="Retry" onAction={onEnsureFilingHistory} /> : null}
              {filedEvents.map((event) => <FiledHistoryRow key={`filed:${event.id}`} event={event} onOpen={() => onPreviewFiled(event)} />)}
              {!auditLoading && !auditError && !filedEvents.length ? <StatePanel icon="checkmark-done-outline" title="No filed records yet" text="Records will move here after the team completes filing." /> : null}
              {auditHasMore ? (
                <TouchableOpacity style={[s.loadMoreButton, auditLoading && s.disabled]} onPress={onLoadMoreFilingHistory} disabled={auditLoading} accessibilityRole="button" accessibilityLabel="Load more filed records">
                  {auditLoading ? <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} /> : <Ionicons name="time-outline" size={17} color={appearanceColor(colors.navy, 'text')} />}
                  <Text style={s.loadMoreText}>Load More Filed Records</Text>
                </TouchableOpacity>
              ) : filedEvents.length ? <Text style={s.recordsCompleteText}>All loaded filing history is complete.</Text> : null}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

function ActionLaneCard({ active, icon, eyebrow, title, value, detail, tone, onPress }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const toneStyle = tone === 'purple' ? s.laneCardPurple : tone === 'green' ? s.laneCardGreen : s.laneCardBlue;
  const iconColor = tone === 'purple' ? '#6551B4' : tone === 'green' ? '#2B7655' : '#35679F';
  return (
    <TouchableOpacity style={[s.laneCard, toneStyle, active && s.laneCardActive]} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={`${title}, ${value}`}>
      <View style={s.laneCardTop}>
        <View style={s.laneIcon}><Ionicons name={icon} size={20} color={appearance.color(iconColor, tone === 'purple' ? 'violet' : tone === 'green' ? 'success' : 'info')} /></View>
        <Text style={s.laneValue}>{value}</Text>
      </View>
      <Text style={s.laneEyebrow}>{eyebrow}</Text>
      <Text style={s.laneTitle}>{title}</Text>
      <Text style={s.laneDetail}>{detail}</Text>
      <View style={[s.laneSelection, active && s.laneSelectionActive]}>
        <Ionicons name={active ? 'checkmark-circle' : 'arrow-forward-circle-outline'} size={16} color={active ? '#fff' : appearanceColor(colors.navy, 'text')} />
        <Text style={[s.laneSelectionText, active && s.laneSelectionTextActive]}>{active ? 'Selected' : 'Open'}</Text>
      </View>
    </TouchableOpacity>
  );
}

function PersonnelStaffSearchResultRow({ row, busy, onOpen }: { row: PersonnelEmployeeSearchResult; busy: boolean; onOpen: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  return (
    <View style={s.staffResultRow}>
      <View style={s.staffResultAvatar}><Ionicons name="person-outline" size={18} color={appearanceColor(colors.navy, 'text')} /></View>
      <View style={s.flex}>
        <Text style={s.staffResultName}>{row.employeeName || `Employee ${row.employeeId}`}</Text>
        <Text style={s.staffResultMeta}>KFMC ID {row.employeeId}{row.department ? ` · ${row.department}` : ''}</Text>
      </View>
      <TouchableOpacity style={[s.staffOpenButton, busy && s.disabled]} onPress={onOpen} disabled={busy} accessibilityRole="button" accessibilityLabel={`Open Personnel file for ${row.employeeName || row.employeeId}`}>
        {busy ? <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} /> : <Ionicons name="folder-open-outline" size={17} color={appearanceColor(colors.navy, 'text')} />}
        <Text style={s.staffOpenButtonText}>Open File</Text>
      </TouchableOpacity>
    </View>
  );
}

function ReviewQueueRow({ item, onPress }: { item: PersonnelControlSubmission; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const acknowledged = item.acknowledgedByMe === true;
  return (
    <TouchableOpacity style={s.reviewRow} onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`Review ${item.requirementName || 'certificate'} for ${item.employeeName || 'employee'}`}>
      <View style={[s.reviewIcon, s.reviewIconBlue]}><Ionicons name="document-text-outline" size={20} color={appearanceColor("#35679F", 'info')} /></View>
      <View style={s.flex}>
        <Text style={s.rowKicker}>CERTIFICATE REVIEW</Text>
        <Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text>
        <Text style={s.rowMeta}>{item.employeeName || 'Employee'} · {item.employeeId || 'No ID'}</Text>
        <Text style={s.rowSub}>{personnelCallableDateLabel(item.submittedAt)}{item.byteSize ? ` · ${bytesLabel(item.byteSize)}` : ''}</Text>
      </View>
      <View style={s.rowRight}>
        <View style={[s.ackPill, acknowledged ? s.ackPillDone : s.ackPillPending]}>
          <Ionicons name={acknowledged ? 'checkmark-circle-outline' : 'sparkles-outline'} size={12} color={acknowledged ? appearanceColor('#2B7655', 'success') : appearanceColor('#8F5A00', 'warning')} />
          <Text style={[s.ackPillText, { color: acknowledged ? appearanceColor('#2B7655', 'success') : appearanceColor('#8F5A00', 'warning') }]}>{acknowledged ? 'Acknowledged' : 'New to you'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />
      </View>
    </TouchableOpacity>
  );
}

function BookingRegisterRow({ item, canAcknowledge, ackBusy, onAcknowledge, onReview }: { item: PersonnelControlSubmission; canAcknowledge: boolean; ackBusy: boolean; onAcknowledge: () => void; onReview: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const pending = lower(item.status) === 'needs_review';
  const reconciledLegacy = lower(item.reconciliationSource) === 'legacy_personnel_file';
  const acknowledged = item.acknowledgedByMe === true;
  return (
    <View style={[s.bookingRow, pending ? s.bookingRowPending : s.bookingRowConfirmed]}>
      <View style={[s.bookingIcon, pending ? s.bookingIconPending : s.bookingIconConfirmed]}>
        <Ionicons name={pending ? 'time-outline' : 'ticket-outline'} size={21} color={pending ? appearanceColor('#8F5A00', 'warning') : appearanceColor('#5C4DAF', 'violet')} />
      </View>
      <View style={s.flex}>
        <View style={s.bookingTitleLine}>
          <View style={s.flex}>
            <Text style={s.rowKicker}>{pending ? 'AWAITING BOOKING REVIEW' : 'CONFIRMED BOOKING'}</Text>
            <Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text>
          </View>
          <View style={[s.bookingStatePill, pending ? s.bookingStatePending : s.bookingStateConfirmed]}>
            <Text style={[s.bookingStateText, { color: pending ? appearanceColor('#8F5A00', 'warning') : appearanceColor('#5C4DAF', 'violet') }]}>{pending ? 'Awaiting Review' : 'Confirmed'}</Text>
          </View>
        </View>
        <Text style={s.rowMeta}>{item.employeeName || 'Employee'} · {item.employeeId || 'No ID'}</Text>
        <View style={s.bookingDateLine}>
          <Ionicons name="calendar-outline" size={14} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.bookingDateText}>{item.bookingDate ? formatHumanDate(item.bookingDate) : 'Booking date unavailable'}</Text>
        </View>
        <Text style={s.rowSub}>
          {reconciledLegacy ? 'Existing booking · review required' : `Submitted ${personnelCallableDateLabel(item.submittedAt)}${item.submittedOnBehalf ? ' · Added on behalf of employee' : ''}`}
        </Text>
        <View style={s.recordActions}>
          {pending ? (
            <TouchableOpacity style={s.bookingReviewButton} onPress={onReview} accessibilityRole="button" accessibilityLabel={`Review booking for ${item.employeeName || item.employeeId}`}>
              <Ionicons name="clipboard-outline" size={16} color="#fff" />
              <Text style={s.bookingReviewButtonText}>Review Booking</Text>
            </TouchableOpacity>
          ) : null}
          {canAcknowledge ? (
            <TouchableOpacity style={[s.recordAckButton, acknowledged && s.recordAckButtonDone, ackBusy && s.disabled]} onPress={onAcknowledge} disabled={acknowledged || ackBusy} accessibilityRole="button" accessibilityLabel={`Acknowledge booking for ${item.employeeName || item.employeeId}`}>
              {ackBusy ? <ActivityIndicator size="small" color={acknowledged ? appearanceColor('#2B7655', 'success') : '#fff'} /> : <Ionicons name={acknowledged ? 'checkmark-circle' : 'eye-outline'} size={15} color={acknowledged ? appearanceColor('#2B7655', 'success') : '#fff'} />}
              <Text style={[s.recordAckText, acknowledged && s.recordAckTextDone]}>{acknowledged ? 'Acknowledged' : 'Acknowledge'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function FilingQueueRow({ item, busy, canAcknowledge, ackBusy, onAcknowledge, onOpen, onComplete }: { item: PersonnelControlSubmission; busy: boolean; canAcknowledge: boolean; ackBusy: boolean; onAcknowledge: () => void; onOpen: () => void; onComplete: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const acknowledged = item.acknowledgedByMe === true;
  const approvalMode = lower(item.approvalMode);
  const approvalRoute = approvalMode === 'official_auto_approval'
    ? 'Auto-approved after official verification'
    : approvalMode === 'internal_auto_approval'
      ? 'Auto-approved after document verification'
      : 'Approved after Personnel review';
  return (
    <View style={s.filingRow}>
      <View style={s.filingIcon}><Ionicons name="folder-open-outline" size={21} color={appearanceColor("#35679F", 'info')} /></View>
      <View style={s.flex}>
        <View style={s.approvedTitleRow}>
          <View style={s.flex}>
            <Text style={s.rowKicker}>READY FOR FILING</Text>
            <Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text>
          </View>
          <View style={[s.ackPill, acknowledged ? s.ackPillDone : s.ackPillPending]}>
            <Text style={[s.ackPillText, { color: acknowledged ? appearanceColor('#2B7655', 'success') : appearanceColor('#8F5A00', 'warning') }]}>{acknowledged ? 'Acknowledged' : 'New to you'}</Text>
          </View>
        </View>
        <Text style={s.rowMeta}>{item.employeeName || 'Employee'} · {item.employeeId || 'No ID'}</Text>
        <Text style={s.rowSub}>{approvalRoute} · {personnelCallableDateLabel(item.reviewedAt || item.submittedAt)}</Text>
        <View style={s.recordActions}>
          {item.storageAvailable ? (
            <TouchableOpacity style={s.recordSecondaryButton} onPress={onOpen} disabled={busy}>
              <Ionicons name="document-text-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
              <Text style={s.recordSecondaryText}>Open Document</Text>
            </TouchableOpacity>
          ) : null}
          {canAcknowledge ? (
            <TouchableOpacity style={[s.recordAckButton, acknowledged && s.recordAckButtonDone, ackBusy && s.disabled]} onPress={onAcknowledge} disabled={acknowledged || ackBusy || busy} accessibilityRole="button" accessibilityLabel={`Acknowledge filing record for ${item.employeeName || item.employeeId}`}>
              {ackBusy ? <ActivityIndicator size="small" color={acknowledged ? appearanceColor('#2B7655', 'success') : '#fff'} /> : <Ionicons name={acknowledged ? 'checkmark-circle' : 'eye-outline'} size={15} color={acknowledged ? appearanceColor('#2B7655', 'success') : '#fff'} />}
              <Text style={[s.recordAckText, acknowledged && s.recordAckTextDone]}>{acknowledged ? 'Acknowledged' : 'Acknowledge'}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[s.filingCompleteButton, busy && s.disabled]} onPress={onComplete} disabled={busy}>
            {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="checkmark-done-outline" size={16} color="#fff" />}
            <Text style={s.filingCompleteText}>{busy ? 'Completing...' : 'Mark Filed'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function FiledHistoryRow({ event, onOpen }: { event: PersonnelAuditEvent; onOpen: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const employee = clean(event.targetEmployeeName) || 'Employee';
  const employeeId = clean(event.targetEmployeeId) || 'No ID';
  const requirement = personnelAuditRequirementLabel(event.requirementName, event.requirementKey);
  const filedBy = personnelAuditActorLabel(event.actor, event.action);
  const submissionId = clean(event.submissionId || event.details?.submissionId);
  const canOpen = !!submissionId && event.documentAvailable !== false;
  return (
    <View style={s.filingRow}>
      <View style={[s.filingIcon, { backgroundColor: appearanceColor('#EAF6EF', 'successSoft') }]}><Ionicons name="checkmark-done-outline" size={21} color={appearanceColor("#2B7655", 'success')} /></View>
      <View style={s.flex}>
        <View style={s.approvedTitleRow}>
          <View style={s.flex}>
            <Text style={s.rowKicker}>FILED</Text>
            <Text style={s.rowTitle}>{requirement}</Text>
          </View>
          <View style={[s.statusBadge, s.statusBadgeOk]}><Text style={[s.statusBadgeText, { color: appearanceColor('#2B7655', 'success') }]}>Done</Text></View>
        </View>
        <Text style={s.rowMeta}>{employee} · {employeeId}</Text>
        <Text style={s.rowSub}>Filed {personnelCallableDateLabel(event.createdAt)} · {filedBy}</Text>
        {canOpen ? (
          <View style={s.recordActions}>
            <TouchableOpacity style={s.recordSecondaryButton} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open filed ${requirement}`}>
              <Ionicons name="document-text-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
              <Text style={s.recordSecondaryText}>Open Document</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function DocumentMaintenanceRow({ item, busy, onComplete }: { item: PersonnelControlSubmission; busy: boolean; onComplete: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  return (
    <View style={s.filingFollowupRow}>
      <View style={s.filingFollowupIcon}><Ionicons name="folder-open-outline" size={20} color={appearanceColor("#8F5A00", 'warning')} /></View>
      <View style={s.flex}>
        <Text style={s.rowKicker}>DOCUMENT MAINTENANCE</Text>
        <Text style={s.rowTitle}>{item.requirementName || pretty(item.requirementKey)}</Text>
        <Text style={s.rowMeta}>{item.employeeName || 'Employee'} · {item.employeeId || 'No ID'}</Text>
        <Text style={s.rowSub}>A secure document cleanup task needs an administrative retry. This is not filing work.</Text>
      </View>
      <TouchableOpacity style={[s.followupCompleteButton, busy && s.disabled]} onPress={onComplete} disabled={busy}>
        {busy ? <ActivityIndicator size="small" color={appearanceColor("#8F5A00", 'warning')} /> : <Ionicons name="refresh-outline" size={16} color={appearanceColor("#8F5A00", 'warning')} />}
        <Text style={s.followupCompleteText}>Complete</Text>
      </TouchableOpacity>
    </View>
  );
}


function ComplianceTab({ report, loading, error, rows, search, setSearch, filter, setFilter, onRefresh }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  if (loading && !report) return <StatePanel icon="analytics-outline" title="Preparing Personnel reports" text="Loading the current staff readiness summary." loading />;
  if (error && !report) return <StatePanel icon="alert-circle-outline" title="Report unavailable" text={error} action="Retry" onAction={onRefresh} />;
  if (!report) return <StatePanel icon="analytics-outline" title="Personnel reports" text="Load the current staff readiness summary." action="Load" onAction={onRefresh} />;
  const m = report.metrics || {};
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="REPORTS" title="Personnel readiness" subtitle={report.truncated ? `Showing the first ${report.limit} records.` : `${num(m.employees)} employee records reviewed.`} action="Refresh" onAction={onRefresh} />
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
      <TextInput value={search} onChangeText={setSearch} placeholder="Search employee name or KFMC ID" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} autoCapitalize="none" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
        {([['all', 'All'], ['action', 'Action'], ['expired', 'Expired'], ['expiring', 'Expiring'], ['missing', 'Missing'], ['compliant', 'Compliant']] as Array<[ComplianceFilter, string]>).map(([key, label]) => <Chip key={key} label={label} active={filter === key} onPress={() => setFilter(key)} />)}
      </ScrollView>
      <View style={s.stack}>
        {rows.map((row: PersonnelComplianceRow) => <ComplianceRow key={row.employeeId} row={row} />)}
        {!rows.length && <StatePanel icon="search-outline" title="No matching employees" text="Try another filter or search value." />}
      </View>
    </View>
  );
}

function ComplianceRow({ row }: { row: PersonnelComplianceRow }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const action = num(row.summary.actionNeeded) > 0 || num(row.summary.blockingIssues) > 0;
  return (
    <View style={s.employeeRow}>
      <View style={[s.employeeAvatar, action ? s.employeeAvatarWarn : s.employeeAvatarOk]}><Ionicons name={action ? 'warning-outline' : 'checkmark-outline'} size={19} color={action ? appearanceColor('#B9443A', 'danger') : appearanceColor('#2B7655', 'success')} /></View>
      <View style={s.flex}><Text style={s.rowTitle}>{row.employeeName}</Text><Text style={s.rowMeta}>KFMC ID {row.employeeId}</Text><Text style={s.rowSub}>Expired {num(row.summary.expired)} · Expiring {num(row.summary.nearlyExpired)} · Missing {num(row.summary.missingRequired)}</Text></View>
      <View style={[s.statusBadge, action ? s.statusBadgeWarn : s.statusBadgeOk]}><Text style={[s.statusBadgeText, { color: action ? appearanceColor('#B9443A', 'danger') : appearanceColor('#2B7655', 'success') }]}>{action ? 'Action' : 'Compliant'}</Text></View>
    </View>
  );
}

function RequirementsTab({ access, requirements, sources, loading, error, onEdit, onAdd, onRefresh, lifecycleIssues, cleanupBusyId, onRetryCleanup }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const canConfigure = access?.capabilities?.canConfigureRequirements === true;
  const sourceMap = new Map<string, PersonnelVerificationSource>();
  (sources as PersonnelVerificationSource[]).forEach((item) => {
    sourceMap.set(item.requirementKey || item.id || '', item);
  });
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="ADMINISTRATION" title="Requirements & policies" subtitle={canConfigure ? 'Manage Personnel requirements, booking rules, and official verification settings.' : 'View the current Personnel requirements and policies.'} action={canConfigure ? 'Add' : 'Refresh'} onAction={canConfigure ? onAdd : onRefresh} />
      {loading && !requirements.length ? (
        <StatePanel icon="options-outline" title="Loading requirements" text="Loading Personnel requirements." loading />
      ) : error && !requirements.length ? (
        <StatePanel icon="alert-circle-outline" title="Requirements unavailable" text={error} action="Retry" onAction={onRefresh} />
      ) : (
        <View style={s.stack}>
          {requirements.map((item: PersonnelRequirement) => {
            const source = sourceMap.get(item.key);
            return (
              <TouchableOpacity key={item.key} style={s.requirementRow} onPress={() => onEdit(item)} activeOpacity={0.86}>
                <View style={[s.requirementIcon, { backgroundColor: item.enabled === false ? appearanceColor('#F1F2F4', 'disabledSurface') : appearanceColor('#EEF8F1', 'successSoft') }]}><Ionicons name={item.bookable ? 'ticket-outline' : 'document-text-outline'} size={19} color={item.enabled === false ? appearanceColor('#7C838C', 'disabledText') : appearanceColor('#2B7655', 'success')} /></View>
                <View style={s.flex}><Text style={s.rowTitle}>{item.displayName}</Text><Text style={s.rowSub}>{personnelDocumentTypeLabel(item.documentType)} · {num(item.warningDays)} day warning · {item.bookable ? 'Booking available' : 'Booking unavailable'}{source?.officialUrl ? ' · Online verification' : ''}</Text></View>
                <View style={[s.statusBadge, item.enabled === false ? s.statusBadgeNeutral : s.statusBadgeOk]}><Text style={[s.statusBadgeText, { color: item.enabled === false ? appearanceColor('#6C747E', 'disabledText') : appearanceColor('#2B7655', 'success') }]}>{item.enabled === false ? 'Off' : 'Active'}</Text></View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      {Array.isArray(lifecycleIssues) && lifecycleIssues.length ? (
        <View style={s.sectionGap}>
          <SectionHeader eyebrow="MAINTENANCE" title="Document follow-up" subtitle="Administrative storage follow-up is kept separate from certificate Filing." />
          <View style={s.stack}>
            {lifecycleIssues.map((item: PersonnelControlSubmission) => (
              <DocumentMaintenanceRow
                key={`maintenance:${item.submissionKind}:${item.id}`}
                item={item}
                busy={cleanupBusyId === item.id}
                onComplete={() => onRetryCleanup(item)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function AuditTab({ events, loading, error, hasMore, onPreview, onRefresh, onLoadMore }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  return (
    <View style={s.sectionGap}>
      <SectionHeader eyebrow="HISTORY" title="Personnel history" subtitle="A chronological record of reviews, approvals, rejections, filing, document activity, and administration changes." action="Refresh" onAction={onRefresh} />
      {loading && !events.length ? <StatePanel icon="time-outline" title="Loading history" text="Loading Personnel history." loading /> : error && !events.length ? <StatePanel icon="alert-circle-outline" title="History unavailable" text={error} /> : (
        <View style={s.stack}>
          {events.map((event: PersonnelAuditEvent) => (
            <AuditRow key={event.id} event={event} onPreview={onPreview} />
          ))}
          {!events.length && <StatePanel icon="time-outline" title="No history yet" text="Personnel actions will appear here after they occur." />}
        </View>
      )}
      {hasMore ? (
        <TouchableOpacity style={[s.loadMoreButton, loading && s.disabled]} onPress={onLoadMore} disabled={loading} accessibilityRole="button" accessibilityLabel="Load more Personnel history">
          {loading ? <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} /> : <Ionicons name="time-outline" size={17} color={appearanceColor(colors.navy, 'text')} />}
          <Text style={s.loadMoreText}>Load More History</Text>
        </TouchableOpacity>
      ) : events.length ? <Text style={s.recordsCompleteText}>All available history is loaded.</Text> : null}
    </View>
  );
}

function AuditRow({ event, onPreview }: { event: PersonnelAuditEvent; onPreview: (event: PersonnelAuditEvent) => void }) {
  const appearanceColor = useAppearanceColor();
  const { resolved } = usePremiumAppearance();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const actionLabel = personnelAuditActionLabel(event.action);
  const tone = personnelAuditTone(event.action);
  const actorLabel = personnelAuditActorLabel(event.actor, event.action);
  const requirementLabel = personnelAuditRequirementLabel(event.requirementName, event.requirementKey);
  const employeeLabel = clean(event.targetEmployeeName) || (event.targetEmployeeId ? 'Employee' : requirementLabel);
  const submissionId = clean(event.submissionId || event.details?.submissionId);
  const submissionKind = clean(event.submissionKind || event.details?.submissionKind || (event.action === 'booking_evidence_submitted' ? 'booking' : 'credential')) || 'credential';
  const canPreview = !!submissionId && event.documentAvailable !== false;
  const isBooking = submissionKind === 'booking';
  const lightVisual = tone === 'ok'
    ? { icon: 'checkmark-circle-outline' as const, color: '#2B7655', bg: '#EAF6EF', border: '#D4E9DC' }
    : tone === 'bad'
      ? { icon: 'close-circle-outline' as const, color: '#B9443A', bg: '#FFF2EF', border: '#F0D0CA' }
      : tone === 'warn'
        ? { icon: 'alert-circle-outline' as const, color: '#8F5A00', bg: '#FFF8EA', border: '#F0DFB9' }
        : tone === 'info'
          ? { icon: isBooking ? 'ticket-outline' as const : 'document-text-outline' as const, color: '#35679F', bg: '#F1F6FB', border: '#D9E5F0' }
          : { icon: 'time-outline' as const, color: '#68717C', bg: '#F4F5F7', border: '#E1E4E8' };
  const status = resolvePremiumStatusTone(resolved,
    tone === 'ok' ? 'success' : tone === 'bad' ? 'danger' : tone === 'warn' ? 'warning' : tone === 'info' ? 'info' : 'neutral',
    { backgroundColor: lightVisual.bg, color: lightVisual.color, borderColor: lightVisual.border });
  const visual = { ...lightVisual, bg: status.backgroundColor, color: status.color, border: status.borderColor || lightVisual.border };
  const byline = actorLabel === 'DutySync' ? 'DutySync' : `By ${actorLabel}`;
  return (
    <View style={[s.auditCard, { borderColor: visual.border }]}>
      <View style={s.auditCardTop}>
        <View style={[s.auditPreviewTile, { backgroundColor: visual.bg, borderColor: visual.border }]}>
          <Ionicons name={visual.icon} size={24} color={visual.color} />
          <Text style={[s.auditPreviewType, { color: visual.color }]}>{isBooking ? 'BOOKING' : 'RECORD'}</Text>
        </View>
        <View style={s.flex}>
          <View style={[s.auditStatusPill, { backgroundColor: visual.bg }]}>
            <View style={[s.auditStatusDot, { backgroundColor: visual.color }]} />
            <Text style={[s.auditStatusText, { color: visual.color }]}>{actionLabel}</Text>
          </View>
          <Text style={s.auditEmployeeName}>{employeeLabel}</Text>
          <Text style={s.auditRequirementName}>{requirementLabel}</Text>
          <Text style={s.auditMeta}>{byline} · {personnelCallableDateLabel(event.createdAt)}</Text>
        </View>
      </View>
      {canPreview && (
        <View style={s.auditActions}>
          <TouchableOpacity style={s.auditPreviewButton} onPress={() => onPreview(event)} accessibilityRole="button" accessibilityLabel={`Preview ${requirementLabel}`}>
            <Ionicons name="eye-outline" size={16} color={appearanceColor(colors.navy, 'text')} />
            <Text style={s.auditPreviewButtonText}>Quick Preview</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function DocumentDetails({ details }: { details: NonNullable<PersonnelControlSubmission['documentDetails']> }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const expiryNote = personnelExpirySourceNote(details.expirySource);
  const employeeReference = clean(details.employeeReference);
  const referenceValue = employeeReference || 'Not printed';
  const credential = clean(details.credentialId || details.certificateNumber || details.registrationNumber || details.policyNumber) || 'Not printed';
  const dateValue = clean(details.completionDate || details.issueDate) || 'Not detected';
  return (
    <View style={s.documentDetailsCard}>
      <View style={s.evidenceHeader}>
        <View style={s.flex}><Text style={s.cardTitle}>Document details</Text><Text style={s.cardSubtitle}>Information read from the submitted certificate</Text></View>
        <Ionicons name="document-text-outline" size={22} color={appearanceColor("#5C4DAF", 'violet')} />
      </View>
      <AdaptiveGrid minItemWidth={132} maxColumns={2} gap={8}>
        <InfoTile label="Certificate" value={clean(details.certificateType) || 'Not detected'} />
        <InfoTile label="Holder" value={clean(details.holderName) || 'Not detected'} />
        <InfoTile label="Employee reference" value={referenceValue} />
        <InfoTile label={clean(details.insurer) ? 'Insurer' : 'Issuer'} value={clean(details.insurer || details.issuer) || 'Not detected'} />
        <InfoTile label={details.completionDate ? 'Completion date' : 'Issue date'} value={dateValue} />
        {!!clean(details.effectiveDate || details.coverageStartDate) && <InfoTile label="Effective date" value={clean(details.effectiveDate || details.coverageStartDate)} />}
        <InfoTile label="Expiry" value={clean(details.expiryDate) ? `${details.expiryDate}${expiryNote ? ` · ${expiryNote}` : ''}` : 'Not detected'} />
        <InfoTile label="Credential number" value={credential} />
        <InfoTile label="Document" value={details.pageCount ? `${details.pageCount} page${details.pageCount === 1 ? '' : 's'} · PDF` : 'PDF'} />
      </AdaptiveGrid>
    </View>
  );
}

function ReviewModal({ submission, todayDateKey, ackBusy, canAcknowledge, onAcknowledge, onDocumentShared, onClose, onReviewed, onVerificationChanged }: {
  submission: PersonnelControlSubmission | null;
  todayDateKey: string;
  ackBusy: boolean;
  canAcknowledge: boolean;
  onAcknowledge: (submission: PersonnelControlSubmission) => Promise<void> | void;
  onDocumentShared: (channel: 'email' | 'share') => Promise<void> | void;
  onClose: () => void;
  onReviewed: () => Promise<void> | void;
  onVerificationChanged: () => Promise<void> | void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const [reason, setReason] = useState('');
  const [reviewerExpiryDate, setReviewerExpiryDate] = useState('');
  const [expiryCalendarOpen, setExpiryCalendarOpen] = useState(false);
  const [evidence, setEvidence] = useState<PersonnelSubmissionEvidence | null>(null);
  const [loadingEvidence, setLoadingEvidence] = useState(false);
  const [verificationOverride, setVerificationOverride] = useState<PersonnelControlSubmission['verification'] | undefined>(undefined);
  const [verificationRefreshing, setVerificationRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const modalAlert = useDutySyncModalAlert();

  useEffect(() => { modalAlert.dismiss(); setReason(''); setReviewerExpiryDate(''); setExpiryCalendarOpen(false); setEvidence(null); setLoadingEvidence(false); setVerificationOverride(undefined); setVerificationRefreshing(false); setBusy(false); setViewerOpen(false); }, [modalAlert.dismiss, submission?.id]);
  if (!submission) return null;

  const reviewReasonCodes = Array.from(new Set((submission.reviewReasonCodes || []).map((value) => clean(value)).filter(Boolean)));
  const reviewFindings = personnelReviewFindings(reviewReasonCodes);
  if (!reviewFindings.length && clean(submission.reviewReason)) reviewFindings.push({ code: 'review_required', message: 'Some certificate details need manual confirmation.' });
  const expiryRequired = submission.submissionKind !== 'booking' && submission.expiryRequired !== false;
  const expiryUnresolved = expiryRequired && !clean(submission.expiryDate);
  const resolvedExpiryReasonCodes = reviewerExpiryDate ? ['expiry_not_detected', 'expiry_ambiguous'] : [];
  const displayedReviewFindings = expiryUnresolved && !reviewFindings.some((entry) => entry.code === 'expiry_not_detected' || entry.code === 'expiry_ambiguous')
    ? [...reviewFindings, { code: 'expiry_not_detected', message: 'Expiry date could not be confirmed automatically.' }]
    : reviewFindings;
  const approveBlocked = busy || (expiryUnresolved && !reviewerExpiryDate);
  const reconciledLegacyBooking = submission.submissionKind === 'booking' && lower(submission.reconciliationSource) === 'legacy_personnel_file';
  const acknowledged = submission.acknowledgedByMe === true;

  async function loadEvidence() {
    try {
      setLoadingEvidence(true);
      const next = evidence || await loadPersonnelSubmissionEvidence(submission.id, submission.submissionKind);
      setEvidence(next);
    } catch (loadError) {
      modalAlert.showAlert('Evidence unavailable', personnelErrorMessage(loadError, 'The submitted evidence could not be loaded.'));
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
      modalAlert.showAlert('Verification not refreshed', personnelErrorMessage(refreshError, 'The official verification could not be refreshed. Review the document and try again.'));
    } finally {
      setVerificationRefreshing(false);
    }
  }

  function confirmDecision(decision: 'approve' | 'reject' | 'request_new_document') {
    if (busy) return;
    if (decision === 'approve' && expiryUnresolved && !reviewerExpiryDate) { modalAlert.showAlert('Expiry date required', 'Confirm the expiry date shown on the submitted document before approving.'); return; }
    if (decision !== 'approve' && reason.trim().length < 3) { modalAlert.showAlert('Add a review reason', submission.submissionKind === 'booking' ? 'A short reason is required before rejecting the booking.' : 'A short reason is required before returning or rejecting a document.'); return; }
    const booking = submission.submissionKind === 'booking';
    if (booking && decision === 'request_new_document') { modalAlert.showAlert('Booking decision', 'Booking requests use Approve or Reject.'); return; }
    const title = booking
      ? decision === 'approve' ? 'Approve booking date?' : 'Reject booking date?'
      : decision === 'approve' ? 'Approve Personnel evidence?' : decision === 'request_new_document' ? 'Request a new document?' : 'Reject Personnel evidence?';
    const message = booking
      ? decision === 'approve'
        ? 'This confirms the booking in the employee’s Personnel File. The booking workflow ends here and does not go to Filing.'
        : reconciledLegacyBooking
          ? 'This booking will be rejected and removed from the employee’s current booking status. The underlying credential status will be recalculated.'
          : 'This booking will be rejected. The underlying credential status remains unchanged.'
      : decision === 'approve'
        ? 'This will update the employee’s Personnel File with the approved information and replace the previous approved document.'
        : decision === 'request_new_document'
          ? 'The current approved Personnel record stays unchanged. The employee can submit a new document using your review reason.'
          : 'The current approved Personnel record stays unchanged. This submitted evidence will be rejected.';
    modalAlert.showAlert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: decision === 'approve' ? 'Approve' : decision === 'request_new_document' ? 'Request New' : 'Reject', style: decision === 'approve' ? 'default' : 'destructive', onPress: () => { void submitDecision(decision); } }]);
  }

  async function submitDecision(decision: 'approve' | 'reject' | 'request_new_document') {
    if (busy) return;
    try {
      setBusy(true);
      await reviewPersonnelSubmission({
        submissionId: submission.id,
        submissionKind: submission.submissionKind,
        decision,
        reviewReason: reason.trim(),
        reviewerExpiryDate: decision === 'approve' && reviewerExpiryDate ? reviewerExpiryDate : undefined,
      });
      await onReviewed();
    } catch (reviewError) {
      modalAlert.showAlert('Review not completed', personnelErrorMessage(reviewError, 'The Personnel review could not be completed. Reload and try again.'));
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
  const assistedStatus = ['assisted', 'source_unavailable', 'official_timeout', 'official_rate_limited', 'official_captcha_required', 'official_unsupported', 'official_inconclusive', 'needs_review', 'preliminary_match', 'preliminary_mismatch', 'suspicious_verification_link'].includes(String(verification?.status || ''));
  const canOpenPreparedOfficial = !verification?.directUrl && !!verification?.officialUrl && (!!reference?.value || !heartSubmission || providerKey === 'aap_nrp') && assistedStatus;
  const officialActionLabel = providerKey === 'aha' ? 'Verify eCard with AHA' : providerKey === 'sha' ? 'Open SHA verification' : providerKey === 'aap_nrp' ? 'Open official NRP guidance' : 'Open official page';
  const courseDisplay = verification?.courseName || submission.documentDetails?.certificateType || (verification?.courseMatched == null ? 'Checked during review' : verification?.courseMatched ? 'Matches requirement' : 'Does not match requirement');
  const officialSignalText = verification?.status === 'officially_verified' ? 'Verified' : ['official_invalid', 'official_not_found', 'official_revoked', 'official_identity_mismatch', 'official_credential_mismatch', 'official_date_conflict'].includes(String(verification?.status || '')) ? 'Failed' : verification?.status === 'suspicious_verification_link' ? 'Needs security review' : ['source_unavailable', 'official_timeout', 'official_rate_limited'].includes(String(verification?.status || '')) ? 'Unavailable' : 'Not confirmed';
  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy || modalAlert.visible ? undefined : viewerOpen ? () => setViewerOpen(false) : onClose}>
      <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={s.modalSheet}>
        <View style={s.modalHandle} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.modalScroll} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
          <View style={s.modalHeader}><View style={s.modalHeaderIcon}><Ionicons name="shield-checkmark-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View><View style={s.flex}><Text style={s.modalKicker}>PERSONNEL REVIEW</Text><Text style={s.modalTitle}>{submission.requirementName || pretty(submission.requirementKey)}</Text><Text style={s.modalSubtitle}>{submission.employeeName || 'Employee'} · {submission.employeeId}</Text></View><TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View>

          <View style={[s.acknowledgePanel, acknowledged && s.acknowledgePanelDone]}>
            <View style={[s.acknowledgeIcon, acknowledged && s.acknowledgeIconDone]}><Ionicons name={acknowledged ? 'checkmark-circle' : 'eye-outline'} size={20} color={acknowledged ? appearanceColor('#2B7655', 'success') : appearanceColor('#5C4DAF', 'violet')} /></View>
            <View style={s.flex}><Text style={s.cardTitle}>{acknowledged ? 'Acknowledged' : 'Acknowledge this item'}</Text><Text style={s.cardSubtitle}>{acknowledged ? `You acknowledged this item${submission.acknowledgedAt ? ` · ${personnelCallableDateLabel(submission.acknowledgedAt)}` : ''}.` : 'This only confirms you have seen the item. It does not approve or reject it.'}</Text></View>
            {canAcknowledge && !acknowledged ? <TouchableOpacity style={[s.acknowledgeButton, ackBusy && s.disabled]} onPress={() => { void onAcknowledge(submission); }} disabled={ackBusy || busy}>{ackBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.acknowledgeButtonText}>Acknowledge</Text>}</TouchableOpacity> : null}
          </View>

          <AdaptiveGrid minItemWidth={112} maxColumns={2} gap={9}>
            <InfoTile label="Submission" value={submission.submissionKind === 'booking' ? 'Booking date' : 'Credential replacement'} />
            {reconciledLegacyBooking ? <InfoTile label="Source" value="Existing booking · review required" /> : null}
            <InfoTile label="Submitted" value={personnelCallableDateLabel(submission.submittedAt)} />
            {submission.submittedOnBehalf && <InfoTile label="Submitted by" value={submission.submittedByEmployeeId || 'Personnel Control'} />}
            <InfoTile label={submission.submissionKind === 'booking' ? 'Booking date' : submission.expiryOverride ? 'Applied expiry' : 'Expiry date'} value={submission.bookingDate || submission.expiryDate || 'Not provided'} />
            {submission.submissionKind !== 'booking' && submission.expiryOverride && submission.detectedExpiryDate && <InfoTile label="Detected expiry" value={submission.detectedExpiryDate} />}
            {submission.submissionKind !== 'booking' && <InfoTile label="File" value={`${submission.fileName || 'Document'} · ${bytesLabel(submission.byteSize)}`} />}
          </AdaptiveGrid>

          {!!displayedReviewFindings.length && (
            <View style={s.reviewFindingsPanel}>
              <View style={s.evidenceHeader}>
                <View style={s.flex}><Text style={s.cardTitle}>Needs review</Text><Text style={s.cardSubtitle}>Check these items before making a decision.</Text></View>
                <Ionicons name="alert-circle-outline" size={22} color={appearanceColor("#8F5A00", 'warning')} />
              </View>
              <View style={s.reviewFindingsList}>
                {displayedReviewFindings.map((entry) => <View key={entry.code} style={s.reviewFindingRow}><Ionicons name="ellipse" size={7} color={appearanceColor("#8F5A00", 'warning')} /><Text style={s.reviewFindingText}>{entry.message}</Text></View>)}
              </View>
            </View>
          )}

          {expiryUnresolved && (
            <View style={s.expiryRequiredPanel}>
              <View style={s.evidenceHeader}>
                <View style={s.flex}><Text style={s.cardTitle}>Expiry date required</Text><Text style={s.cardSubtitle}>Confirm the date shown on the submitted certificate before approving.</Text></View>
                <Ionicons name="calendar-outline" size={22} color={appearanceColor("#5C4DAF", 'violet')} />
              </View>
              <TouchableOpacity style={s.expiryDateButton} onPress={() => setExpiryCalendarOpen((value) => !value)} disabled={busy} accessibilityRole="button" accessibilityLabel="Select expiry date">
                <Ionicons name="calendar-clear-outline" size={18} color={appearanceColor("#5C4DAF", 'violet')} />
                <Text style={[s.expiryDateButtonText, !reviewerExpiryDate && s.expiryDatePlaceholder]}>{reviewerExpiryDate || 'Select expiry date'}</Text>
                <Ionicons name={expiryCalendarOpen ? 'chevron-up' : 'chevron-down'} size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
              </TouchableOpacity>
              {expiryCalendarOpen && <DutySyncDateRangeCalendar mode="single" title="Expiry Date" subtitle="Select the date shown on the submitted certificate." singleLabel="Expiry" singleDate={personnelDateFromIso(reviewerExpiryDate)} fallbackDate={personnelDateFromIso(reviewerExpiryDate) || personnelDateFromIso(todayDateKey) || new Date()} minimumDate={personnelDateFromIso(todayDateKey)} applyLabel="Confirm Date" onApplyDate={(date) => { setReviewerExpiryDate(personnelIsoFromDate(date)); setExpiryCalendarOpen(false); }} onClose={() => setExpiryCalendarOpen(false)} />}
            </View>
          )}

          {submission.submissionKind !== 'booking' && (
            <View style={s.precheckPanel}>
              <View style={s.evidenceHeader}><View style={s.flex}><Text style={s.cardTitle}>Verification</Text><Text style={[s.cardSubtitle, { color: verificationTone }]}>{verificationCopy.title}</Text></View><Ionicons name={verificationCopy.tone === 'ok' ? 'checkmark-circle' : verificationCopy.tone === 'bad' ? 'alert-circle' : 'shield-checkmark-outline'} size={24} color={verificationTone} /></View>
              <Text style={s.cardSubtitle}>{verificationCopy.detail}</Text>
              {!!verification?.providerName && <View style={s.precheckWrap}><Signal label="Issuer / Provider" neutral text={verification.providerName} /><Signal label="Submitted course" ok={verification?.courseMatched === true} neutral={verification?.courseMatched == null} text={courseDisplay} />{verification?.holderName ? <Signal label="Certificate holder" ok={verification?.nameMatched === true} neutral={verification?.nameMatched == null} text={verification.holderName} /> : null}{verification?.expiryDate ? <Signal label="Expiry" ok={verification?.expiryMatched === true} neutral={verification?.expiryMatched == null} text={credentialExpiryLabel(verification.expiryDate, verification.expiryPrecision)} /> : null}<Signal label="Official verification" ok={verification?.status === 'officially_verified'} neutral={!['official_invalid', 'official_not_found', 'official_revoked', 'official_identity_mismatch', 'official_credential_mismatch', 'official_date_conflict', 'suspicious_verification_link'].includes(String(verification?.status || '')) && verification?.status !== 'officially_verified'} text={officialSignalText} />{verification?.securityState === 'suspicious' ? <Signal label="Security check" text="The verification link in this document could not be trusted" /> : null}</View>}
              {!!reference?.value && <View style={s.copyRefBox}><Text style={s.copyRefLabel}>{reference.label}</Text><Text selectable style={s.copyRefValue}>{reference.value}</Text><Text style={s.copyRefHint}>{providerKey === 'aha' ? 'DutySync read this eCard Code automatically · press and hold to copy' : providerKey === 'sha' ? 'DutySync uses this ID for the SHA official check · press and hold to copy' : 'Press and hold the number to copy'}</Text></View>}
              {heartSubmission && submission.status === 'needs_review' && <TouchableOpacity style={[s.linkBtn, { marginTop: 10 }]} onPress={() => { void refreshVerification(); }} disabled={verificationRefreshing || busy}>{verificationRefreshing ? <ActivityIndicator size="small" color={appearanceColor("#5C4DAF", 'violet')} /> : <Ionicons name="refresh-outline" size={17} color={appearanceColor("#5C4DAF", 'violet')} />}<Text style={s.linkBtnText}>{providerKey === 'sha' ? 'Run SHA verification again' : 'Refresh certificate check'}</Text></TouchableOpacity>}
              {!!verification?.directUrl && <TouchableOpacity style={[s.linkBtn, { marginTop: 8 }]} onPress={() => openOfficialUrl(verification.directUrl, modalAlert.showAlert)}><Ionicons name="open-outline" size={17} color={appearanceColor("#5C4DAF", 'violet')} /><Text style={s.linkBtnText}>{providerKey === 'aha' ? 'View official AHA eCard' : 'Open official result'}</Text></TouchableOpacity>}
              {canOpenPreparedOfficial && <TouchableOpacity style={[s.linkBtn, { marginTop: 8 }]} onPress={() => openOfficialUrl(verification?.officialUrl, modalAlert.showAlert)}><Ionicons name="open-outline" size={17} color={appearanceColor("#5C4DAF", 'violet')} /><Text style={s.linkBtnText}>{officialActionLabel}</Text></TouchableOpacity>}
              {heartSubmission && !verification?.directUrl && !reference?.value && <Text style={s.copyRefHint}>Certificate ID / eCard Code was not detected. Review the submitted document or request a clearer image before using the official site.</Text>}
              {!verification && p.verificationSourceMatched === true && !!submission.verificationUrl && <TouchableOpacity style={[s.linkBtn, { marginTop: 10 }]} onPress={() => openOfficialUrl(submission.verificationUrl, modalAlert.showAlert)}><Ionicons name="open-outline" size={17} color={appearanceColor("#5C4DAF", 'violet')} /><Text style={s.linkBtnText}>Open verification link</Text></TouchableOpacity>}
            </View>
          )}

          {submission.submissionKind !== 'booking' && !heartSubmission && <View style={s.precheckPanel}><Text style={s.cardTitle}>Document checks</Text><View style={s.precheckWrap}>
            <Signal label="Certificate type" ok={p.keywordMatched === true} neutral={p.keywordMatched == null} text={p.keywordMatched == null ? 'Review document' : p.keywordMatched ? 'Matched' : 'Needs review'} />
            <Signal label="Employee reference" ok={p.employeeIdMatched === true} neutral={p.employeeIdMatched == null} text={p.employeeIdMatched == null ? 'Review document' : p.employeeIdMatched ? 'Matched' : 'Needs review'} />
          </View></View>}

          {submission.submissionKind !== 'booking' && submission.documentDetails ? <DocumentDetails details={submission.documentDetails} /> : null}

          {(submission.submissionKind !== 'booking' || submission.storageAvailable) && (
            <View style={s.evidenceCard}>
              <View style={s.evidenceHeader}><View style={s.flex}><Text style={s.cardTitle}>{submission.submissionKind === 'booking' ? 'Booking attachment' : 'Submitted document'}</Text><Text style={s.cardSubtitle}>{submission.fileName || 'Uploaded document'}</Text></View><TouchableOpacity style={s.secondarySmall} onPress={() => { if (submission.contentType === 'application/pdf') setViewerOpen(true); else void loadEvidence(); }} disabled={loadingEvidence || busy}>{loadingEvidence ? <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} /> : <Text style={s.secondarySmallText}>{submission.contentType === 'application/pdf' ? 'View PDF' : evidence ? 'Reload' : 'Load'}</Text>}</TouchableOpacity></View>
              {!!imageEvidence && <Image source={{ uri: imageEvidence }} resizeMode="contain" style={s.evidenceImage} />}
            </View>
          )}

          <Text style={s.fieldLabel}>Review note (optional for approval)</Text>
          <TextInput value={reason} onChangeText={setReason} placeholder="Add the decision reason or reviewer note" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} multiline maxLength={500} style={[s.searchInput, s.reasonInput]} editable={!busy} />

          <TouchableOpacity style={[s.approveBtn, approveBlocked && s.disabled]} onPress={() => confirmDecision('approve')} disabled={approveBlocked}><Ionicons name="checkmark-circle-outline" size={18} color="#fff" /><Text style={s.approveText}>{submission.submissionKind === 'booking' ? 'Approve Booking' : 'Approve & Send to Filing'}</Text></TouchableOpacity>
          {submission.submissionKind === 'booking' ? (
            <TouchableOpacity style={[s.rejectBtn, busy && s.disabled]} onPress={() => confirmDecision('reject')} disabled={busy}><Ionicons name="close-circle-outline" size={17} color={appearanceColor("#B9443A", 'danger')} /><Text style={s.rejectText}>Reject Booking</Text></TouchableOpacity>
          ) : (
            <View style={s.decisionRow}><TouchableOpacity style={[s.requestBtn, busy && s.disabled]} onPress={() => confirmDecision('request_new_document')} disabled={busy}><Ionicons name="return-down-back-outline" size={17} color={appearanceColor("#8F5A00", 'warning')} /><Text style={s.requestText}>Request New Document</Text></TouchableOpacity><TouchableOpacity style={[s.rejectBtn, busy && s.disabled]} onPress={() => confirmDecision('reject')} disabled={busy}><Ionicons name="close-circle-outline" size={17} color={appearanceColor("#B9443A", 'danger')} /><Text style={s.rejectText}>Reject</Text></TouchableOpacity></View>
          )}
        </ScrollView>
      </View>
      {modalAlert.element}
      <PersonnelDocumentViewer
        embedded
        visible={viewerOpen}
        title={submission.requirementName || pretty(submission.requirementKey)}
        submissionId={submission.id}
        submissionKind={submission.submissionKind}
        onClose={() => setViewerOpen(false)}
        loadPreview={() => loadPersonnelSubmissionPreview(submission.id, submission.submissionKind)}
        loadOriginal={() => loadPersonnelSubmissionEvidence(submission.id, submission.submissionKind)}
        onShareCompleted={onDocumentShared}
      />
      </KeyboardAvoidingView>
    </Modal>
  );
}

function EmployeeModal({ row, state, requirements, loading, ackBusyId, canAcknowledge, canAssign, canManageCredentials, onAcknowledgeActivity, onDocumentShared, onClose, onToggleAssignment, onCredentialSubmitted }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const [credentialRequirement, setCredentialRequirement] = useState<PersonnelRequirement | null>(null);
  const [viewerTarget, setViewerTarget] = useState<{ id: string; title: string } | null>(null);
  const modalAlert = useDutySyncModalAlert();

  useEffect(() => {
    modalAlert.dismiss();
    setCredentialRequirement(null);
    setViewerTarget(null);
  }, [modalAlert.dismiss, row?.employeeId]);

  if (!row) return null;
  const items = Array.isArray(state?.file?.items) ? state.file.items : [];
  const enabledRequirements = (requirements as PersonnelRequirement[])
    .filter((item) => item.enabled !== false && ['pdf', 'image_or_pdf'].includes(clean(item.documentType)));
  const requirementByKey = new Map<string, PersonnelRequirement>(
    enabledRequirements.map((item: PersonnelRequirement) => [controlRequirementKey(item.key), item] as [string, PersonnelRequirement]),
  );
  const currentKeys = new Set(items.map((item: any) => controlRequirementKey(item.certificateKey || item.key || item.certificateName || item.certificate)).filter(Boolean));
  const availableToAdd = enabledRequirements.filter((item) => !currentKeys.has(controlRequirementKey(item.key)));

  async function toggleRequirement(requirement: PersonnelRequirement, assigned: boolean) {
    try {
      await onToggleAssignment(requirement, assigned);
    } catch (actionError) {
      modalAlert.showAlert('Could not update requirement', personnelErrorMessage(actionError, 'The employee requirement could not be updated.'), undefined, { tone: 'danger' });
    }
  }

  return (
    <>
      <Modal visible transparent animationType="slide" onRequestClose={modalAlert.visible ? undefined : viewerTarget ? () => setViewerTarget(null) : onClose}>
        <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={s.modalSheet}>
            <View style={s.modalHandle} />
            <ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
              <View style={s.modalHeader}>
                <View style={s.modalHeaderIcon}><Ionicons name="person-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View>
                <View style={s.flex}>
                  <Text style={s.modalKicker}>EMPLOYEE PERSONNEL FILE</Text>
                  <Text style={s.modalTitle}>{row.employeeName}</Text>
                  <Text style={s.modalSubtitle}>KFMC ID {row.employeeId}</Text>
                </View>
                <TouchableOpacity style={s.closeBtn} onPress={onClose}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
              </View>

              {loading && !state ? (
                <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginVertical: 30 }} />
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
                          const credentialActivity = item?.controlActivity?.credential || null;
                          const bookingActivity = item?.controlActivity?.booking || null;
                          const title = item.certificateName || item.displayName || pretty(item.certificateKey);
                          return (
                            <View key={`${item.certificateKey || index}`} style={s.employeeRecordCard}>
                              <View style={s.employeeRecordTop}>
                                <View style={s.flex}>
                                  <Text style={s.rowTitle}>{title}</Text>
                                  <Text style={s.rowMeta}>{item.itemType || 'Record'} · {item.expiryDate ? `Expires ${formatHumanDate(item.expiryDate)}` : 'No expiry on file'}</Text>
                                  {item.bookingDate ? <Text style={s.rowSub}>Booked {formatHumanDate(item.bookingDate)}</Text> : null}
                                </View>
                                <Text style={[s.itemStatus, lower(item.status).includes('expir') || lower(item.status).includes('miss') ? s.itemStatusBad : s.itemStatusGood]}>{clean(item.employeeVisibleStatus || item.status || 'Unknown')}</Text>
                              </View>
                              <View style={s.recordActions}>
                                {item.evidenceSubmissionId ? (
                                  <TouchableOpacity style={s.recordSecondaryButton} onPress={() => setViewerTarget({ id: clean(item.evidenceSubmissionId), title: clean(title) })} disabled={loading}>
                                    <Ionicons name="document-text-outline" size={15} color={appearanceColor("#5C4DAF", 'violet')} />
                                    <Text style={s.recordSecondaryText}>View Document</Text>
                                  </TouchableOpacity>
                                ) : null}
                                {canManageCredentials && requirement ? (
                                  <TouchableOpacity style={s.recordSecondaryButton} onPress={() => setCredentialRequirement(requirement)} disabled={loading}>
                                    <Ionicons name="cloud-upload-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
                                    <Text style={s.recordSecondaryText}>Update Certificate</Text>
                                  </TouchableOpacity>
                                ) : null}
                              </View>
                              {credentialActivity ? (
                                <CurrentRecordAcknowledgement
                                  label="Certificate activity"
                                  activity={credentialActivity}
                                  canAcknowledge={canAcknowledge}
                                  busy={ackBusyId === `${clean(credentialActivity.submissionKind) || 'credential'}:${clean(credentialActivity.id)}`}
                                  onAcknowledge={() => onAcknowledgeActivity(credentialActivity, { requirementKey: itemKey, requirementName: title })}
                                />
                              ) : null}
                              {bookingActivity ? (
                                <CurrentRecordAcknowledgement
                                  label="Booking activity"
                                  activity={bookingActivity}
                                  canAcknowledge={canAcknowledge}
                                  busy={ackBusyId === `${clean(bookingActivity.submissionKind) || 'booking'}:${clean(bookingActivity.id)}`}
                                  onAcknowledge={() => onAcknowledgeActivity(bookingActivity, { requirementKey: itemKey, requirementName: title })}
                                />
                              ) : null}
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
                              <Ionicons name="add-circle-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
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
                        <TouchableOpacity key={item.key} style={[s.assignmentChip, assigned && s.assignmentChipActive]} disabled={!canAssign || loading} onPress={() => { void toggleRequirement(item, assigned); }}>
                          <Ionicons name={assigned ? 'checkmark-circle' : 'add-circle-outline'} size={15} color={assigned ? '#fff' : appearanceColor(colors.navy, 'text')} />
                          <Text style={[s.assignmentText, assigned && s.assignmentTextActive]}>{item.displayName}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}
            </ScrollView>
          </View>
          {modalAlert.element}
          <PersonnelDocumentViewer
            embedded
            visible={!!viewerTarget}
            title={viewerTarget?.title || 'Certificate'}
            submissionId={viewerTarget?.id || ''}
            submissionKind="credential"
            onClose={() => setViewerTarget(null)}
            loadPreview={() => loadPersonnelSubmissionPreview(viewerTarget!.id, 'credential')}
            loadOriginal={() => loadPersonnelSubmissionEvidence(viewerTarget!.id, 'credential')}
            onShareCompleted={(channel) => onDocumentShared(viewerTarget!.id, 'credential', channel)}
          />
        </KeyboardAvoidingView>
      </Modal>

      <ControlCredentialUpdateModal
        employeeId={row.employeeId}
        employeeName={row.employeeName}
        requirement={credentialRequirement}
        onClose={() => setCredentialRequirement(null)}
        onSubmitted={onCredentialSubmitted}
      />
    </>
  );
}

function CurrentRecordAcknowledgement({ label, activity, canAcknowledge, busy, onAcknowledge }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const acknowledged = activity?.acknowledgedByMe === true;
  return (
    <View style={[s.currentAckRow, acknowledged && s.currentAckRowDone]}>
      <View style={[s.currentAckIcon, acknowledged && s.currentAckIconDone]}>
        <Ionicons name={acknowledged ? 'checkmark-circle-outline' : 'eye-outline'} size={17} color={acknowledged ? appearanceColor('#2B7655', 'success') : appearanceColor('#8F5A00', 'warning')} />
      </View>
      <View style={s.flex}>
        <Text style={s.currentAckLabel}>{label}</Text>
        <Text style={s.currentAckState}>{acknowledged ? 'Acknowledged by you' : 'New to you'}</Text>
      </View>
      {canAcknowledge && !acknowledged ? (
        <TouchableOpacity style={[s.currentAckButton, busy && s.disabled]} onPress={onAcknowledge} disabled={busy} accessibilityRole="button" accessibilityLabel={`Acknowledge ${label}`}>
          {busy ? <ActivityIndicator size="small" color={appearanceColor("#8F5A00", 'warning')} /> : <Text style={s.currentAckButtonText}>Acknowledge</Text>}
        </TouchableOpacity>
      ) : null}
    </View>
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
  onSubmitted: () => Promise<boolean | void> | boolean | void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const [evidence, setEvidence] = useState<PersonnelPickedEvidence | null>(null);
  const [busy, setBusy] = useState(false);
  const modalAlert = useDutySyncModalAlert();

  useEffect(() => {
    modalAlert.dismiss();
    setEvidence(null);
    setBusy(false);
  }, [employeeId, modalAlert.dismiss, requirement?.key]);

  if (!requirement) return null;

  async function chooseDocument() {
    if (busy) return;
    try {
      const picked = await pickPersonnelEvidence({ documentType: requirement.documentType });
      if (!picked) return;
      setEvidence(picked);
    } catch (inspectionError) {
      modalAlert.showAlert('Document unavailable', personnelUploadErrorMessage(inspectionError, 'The selected certificate could not be opened. Try again.'));
    }
  }

  function confirmSubmit() {
    if (!evidence) {
      modalAlert.showAlert('Select a certificate', 'Choose the employee certificate before submitting.');
      return;
    }
    modalAlert.showAlert(
      'Submit certificate?',
      `Submit ${requirement.displayName} for ${employeeName}?`,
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
      const submitted = await submitPersonnelCredentialForEmployee({
        employeeId,
        requirementKey: requirement.key,
        evidence,
      });
      const refreshed = await onSubmitted();
      const approved = submitted?.status === 'approved';
      modalAlert.showAlert(
        approved ? 'Certificate approved' : 'Submitted to Review',
        refreshed === false
          ? `${requirement.displayName} was submitted. Refresh Personnel File Control to see the latest status.`
          : approved
            ? `${requirement.displayName} is now in ${employeeName}'s Personnel File.`
            : `${requirement.displayName} is waiting for review.`,
        [{ text: 'Done', onPress: onClose }],
        { tone: 'success' },
      );
    } catch (submitError) {
      modalAlert.showAlert('Submission not completed', personnelErrorMessage(submitError, 'The certificate could not be submitted. Reload and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy || modalAlert.visible ? undefined : onClose}>
      <KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={s.modalHeader}>
              <View style={s.modalHeaderIcon}><Ionicons name="cloud-upload-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View>
              <View style={s.flex}>
                <Text style={s.modalKicker}>UPDATE CERTIFICATE</Text>
                <Text style={s.modalTitle}>{requirement.displayName}</Text>
                <Text style={s.modalSubtitle}>{employeeName} - KFMC ID {employeeId}</Text>
              </View>
              <TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
            </View>

            <View style={s.precheckPanel}>
              <Text style={s.cardTitle}>Employee certificate</Text>
              <Text style={s.cardSubtitle}>Submit the certificate for this employee.</Text>
            </View>

            <TouchableOpacity style={s.approveBtn} onPress={() => { void chooseDocument(); }} disabled={busy}>
              <Ionicons name="document-attach-outline" size={18} color="#fff" />
              <Text style={s.approveText}>{evidence ? 'Choose Different Document' : 'Choose Certificate'}</Text>
            </TouchableOpacity>

            {evidence ? (
              <View style={s.evidenceCard}>
                <Text style={s.cardTitle}>Selected document</Text>
                <Text style={s.cardSubtitle}>{evidence.fileName} - {bytesLabel(evidence.byteSize)}</Text>
              </View>
            ) : null}

            {evidence ? (
              <View style={s.precheckPanel}>
                <Text style={s.cardTitle}>Ready to check</Text>
                <Text style={s.cardSubtitle}>DutySync will read the document and apply the approved expiry rules when you submit.</Text>
              </View>
            ) : null}

            <TouchableOpacity style={[s.approveBtn, (!evidence || busy) && s.disabled]} onPress={confirmSubmit} disabled={!evidence || busy}>
              {busy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send-outline" size={18} color="#fff" />}
              <Text style={s.approveText}>{busy ? 'Checking document...' : 'Submit Certificate'}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
        {modalAlert.element}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function RequirementEditor({ value, sources, canConfigure, canConfigureSources, onClose, onSaved }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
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
  const modalAlert = useDutySyncModalAlert();

  useEffect(() => {
    modalAlert.dismiss();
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
  }, [existing?.key, modalAlert.dismiss, open, source?.officialUrl]);

  if (!value) return null;
  async function save() {
    if (!canConfigure) return;
    try {
      setBusy(true);
      const effectiveKey = clean(existing?.key || key || generatedPersonnelRequirementKey(displayName));
      if (!effectiveKey) throw new Error('A requirement name is required.');
      const saved = await savePersonnelRequirement({ key: effectiveKey, displayName, warningDays: Number(warningDays || 30), enabled, expiryRequired, documentRequired: documentType !== 'none' && documentType !== 'date_only', documentType, bookingPolicy, bookable: bookingPolicy === 'bookable', verificationMode: existing?.verificationMode || 'internal', officialVerificationEligible: existing?.officialVerificationEligible === true, blockingBehavior } as any);
      if (canConfigureSources && !onlineVerificationDisabled && (officialUrl.trim() || allowedHosts.trim() || source)) {
        await savePersonnelVerificationSource({ requirementKey: saved.key, displayName: saved.displayName, officialUrl: officialUrl.trim(), allowedHosts: allowedHosts.split(',').map((item) => item.trim()).filter(Boolean), enabled: true });
      }
      await onSaved();
    } catch (saveError) { modalAlert.showAlert('Could not save requirement', personnelErrorMessage(saveError, 'The requirement could not be saved.'), undefined, { tone: 'danger' }); }
    finally { setBusy(false); }
  }
  return <Modal visible={open} transparent animationType="slide" onRequestClose={busy || modalAlert.visible ? undefined : onClose}><KeyboardAvoidingView style={s.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={s.modalSheet}><View style={s.modalHandle} /><ScrollView contentContainerStyle={s.modalScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
    <View style={s.modalHeader}><View style={s.modalHeaderIcon}><Ionicons name="options-outline" size={22} color={appearanceColor(colors.navy, 'text')} /></View><View style={s.flex}><Text style={s.modalKicker}>REQUIREMENT SETTINGS</Text><Text style={s.modalTitle}>{existing ? existing.displayName : 'New Personnel requirement'}</Text><Text style={s.modalSubtitle}>{canConfigure ? 'Manage requirement settings' : 'View requirement settings'}</Text></View><TouchableOpacity style={s.closeBtn} onPress={onClose} disabled={busy}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View>
    <Text style={s.fieldLabel}>Requirement name</Text><TextInput value={displayName} onChangeText={setDisplayName} editable={canConfigure && !busy} style={s.searchInput} />
    <Text style={s.fieldLabel}>Warning days</Text><TextInput value={warningDays} onChangeText={setWarningDays} editable={canConfigure && !busy} keyboardType="number-pad" style={s.searchInput} />
    <ToggleRow label="Requirement enabled" value={enabled} onChange={setEnabled} disabled={!canConfigure || busy} /><ToggleRow label="Expiry date required" value={expiryRequired} onChange={setExpiryRequired} disabled={!canConfigure || busy} />
    <Text style={s.fieldLabel}>Document type</Text><View style={s.chipRow}>{['pdf', 'image_or_pdf', 'date_only', 'none'].map((item) => <Chip key={item} label={personnelDocumentTypeLabel(item)} active={documentType === item} disabled={!canConfigure || busy} onPress={() => setDocumentType(item)} />)}</View>
    <Text style={s.fieldLabel}>Booking policy</Text><View style={s.chipRow}>{['bookable', 'not_bookable', 'unconfigured'].map((item) => <Chip key={item} label={personnelBookingPolicyLabel(item)} active={bookingPolicy === item} disabled={!canConfigure || busy} onPress={() => setBookingPolicy(item)} />)}</View>
    <Text style={s.fieldLabel}>Blocking behavior</Text><View style={s.chipRow}>{['blocking', 'non_blocking', 'inherit'].map((item) => <Chip key={item} label={personnelBlockingBehaviorLabel(item)} active={blockingBehavior === item} disabled={!canConfigure || busy} onPress={() => setBlockingBehavior(item)} />)}</View>
    {onlineVerificationDisabled ? (
      <View style={s.precheckPanel}><Text style={s.cardTitle}>Document review</Text><Text style={s.cardSubtitle}>SCFHS details are reviewed from the submitted document.</Text></View>
    ) : (
      <><Text style={s.subheading}>Official verification</Text><Text style={s.fieldLabel}>Official verification page</Text><TextInput value={officialUrl} onChangeText={setOfficialUrl} editable={canConfigureSources && !busy} autoCapitalize="none" keyboardType="url" placeholder="https://..." placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} /><Text style={s.fieldLabel}>Approved verification websites</Text><TextInput value={allowedHosts} onChangeText={setAllowedHosts} editable={canConfigureSources && !busy} autoCapitalize="none" placeholder="example.org, verify.example.org" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} /></>
    )}
    {canConfigure ? <TouchableOpacity style={[s.approveBtn, busy && s.disabled]} onPress={() => { void save(); }} disabled={busy || !displayName.trim() || !(existing?.key || generatedPersonnelRequirementKey(displayName))}>{busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="save-outline" size={18} color="#fff" />}<Text style={s.approveText}>Save Requirement</Text></TouchableOpacity> : <StatePanel icon="lock-closed-outline" title="Read-only" text="Owner or Operation access is required to change requirement configuration." />}
  </ScrollView></View>{modalAlert.element}</KeyboardAvoidingView></Modal>;
}

function SectionHeader({ eyebrow, title, subtitle, action, onAction }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; return <View style={s.sectionHeader}><View style={s.flex}><Text style={s.sectionEyebrow}>{eyebrow}</Text><Text style={s.sectionTitle}>{title}</Text><Text style={s.sectionSubtitle}>{subtitle}</Text></View>{action && <TouchableOpacity style={s.headerAction} onPress={onAction}><Text style={s.headerActionText}>{action}</Text></TouchableOpacity>}</View>; }
function StatePanel({ icon, title, text, loading, action, onAction }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; return <View style={s.statePanel}>{loading ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : <Ionicons name={icon} size={24} color={appearanceColor(colors.navy, 'text')} />}<Text style={s.stateTitle}>{title}</Text><Text style={s.stateText}>{text}</Text>{action && <TouchableOpacity style={s.stateAction} onPress={onAction}><Text style={s.stateActionText}>{action}</Text></TouchableOpacity>}</View>; }
function Chip({ label, active, onPress, disabled }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; return <TouchableOpacity style={[s.chip, active && s.chipActive, disabled && s.disabled]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!disabled }}><Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text></TouchableOpacity>; }
function ToggleRow({ label, value, onChange, disabled }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; return <View style={s.toggleRow}><Text style={s.toggleLabel}>{label}</Text><Switch value={!!value} onValueChange={onChange} disabled={disabled} trackColor={{ false: '#D9DEE6', true: colors.sage }} thumbColor="#fff" /></View>; }
function InfoTile({ label, value }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; return <View style={s.infoTile}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue}>{String(value || '—')}</Text></View>; }
function Signal({ label, text, ok, neutral }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles; const tone = neutral ? '#6C747E' : ok ? '#2B7655' : '#B9443A'; return <View style={s.signal}><Ionicons name={neutral ? 'remove-circle-outline' : ok ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={15} color={appearance.color(tone, neutral ? 'secondary' : ok ? 'success' : 'danger')} /><View><Text style={s.signalLabel}>{label}</Text><Text style={[s.signalValue, { color: appearance.color(tone, neutral ? 'secondary' : ok ? 'success' : 'danger') }]}>{text}</Text></View></View>; }
function Metric({ label, value, tone, icon }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffPersonnel);
  const s = appearance.styles;
  const visual: any = tone === 'ok' ? { c: '#2B7655', bg: '#F0F8F3' } : tone === 'bad' ? { c: '#B9443A', bg: '#FFF2EF' } : tone === 'purple' ? { c: '#5C4DAF', bg: '#F7F4FE' } : tone === 'warn' ? { c: '#9A6500', bg: '#FFF8EA' } : { c: '#35679F', bg: '#F1F6FB' };
  const status = resolvePremiumStatusTone(appearance.resolved,
    tone === 'ok' ? 'success' : tone === 'bad' ? 'danger' : tone === 'purple' ? 'violet' : tone === 'warn' ? 'warning' : 'info',
    { backgroundColor: visual.bg, color: visual.c });
  return <View style={[s.metric, { backgroundColor: status.backgroundColor }]}><Ionicons name={icon} size={18} color={status.color} /><Text style={[s.metricValue, { color: status.color }]}>{num(value)}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 10, paddingBottom: 80, gap: 14 },
  flex: { flex: 1, minWidth: 0 }, screenFlex: { flex: 1 }, sectionGap: { gap: 12 }, stack: { gap: 10 }, disabled: { opacity: 0.5 },
  commandStatusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 }, commandStatusPill: { minHeight: 29, borderRadius: 15, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }, commandStatusText: { color: '#D7E7DE', fontSize: 9.5, fontWeight: '900' },
  laneGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, laneCard: { flexGrow: 1, flexBasis: 210, minWidth: 0, minHeight: 154, borderRadius: 24, borderWidth: 1, padding: 14, overflow: 'hidden', ...shadow.soft }, laneCardBlue: { backgroundColor: '#F1F7FC', borderColor: '#D8E6F2' }, laneCardPurple: { backgroundColor: '#F6F3FD', borderColor: '#E3DDF8' }, laneCardGreen: { backgroundColor: '#F1F8F4', borderColor: '#D7E8DC' }, laneCardActive: { borderWidth: 2, borderColor: colors.navy }, laneCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }, laneIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.82)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' }, laneValue: { color: colors.navy, fontSize: 25, fontWeight: '900' }, laneEyebrow: { color: colors.coral, fontSize: 9, fontWeight: '900', letterSpacing: 0.9, marginTop: 12 }, laneTitle: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900', marginTop: 2 }, laneDetail: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 4, flexGrow: 1 }, laneSelection: { alignSelf: 'flex-start', minHeight: 32, borderRadius: 16, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE3EA', marginTop: 10 }, laneSelectionActive: { backgroundColor: colors.navy, borderColor: colors.navy }, laneSelectionText: { color: colors.navy, fontSize: 9.5, fontWeight: '900' }, laneSelectionTextActive: { color: '#fff' },
  staffSearchPanel: { borderRadius: 27, padding: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE4EC', gap: 12, ...shadow.soft }, staffSearchHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 }, staffSearchIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, staffSearchEyebrow: { color: '#35679F', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9 }, staffSearchTitle: { color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900', marginTop: 2 }, staffSearchSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 4 }, staffSearchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }, staffSearchInputWrap: { flexGrow: 1, flexBasis: 220, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#D6E0E9', backgroundColor: '#F9FBFD', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }, staffSearchInput: { flex: 1, minWidth: 0, minHeight: 48, color: colors.text, fontSize: 13, fontWeight: '800', paddingVertical: 0 }, staffSearchButton: { minHeight: 50, borderRadius: 16, paddingHorizontal: 15, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, staffSearchButtonText: { color: '#fff', fontSize: 11.5, fontWeight: '900' }, staffSearchError: { color: '#B9443A', fontSize: 10.5, lineHeight: 15, fontWeight: '800' }, staffResultStack: { gap: 8 }, staffResultRow: { minHeight: 66, borderRadius: 18, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E0E7EE', padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9 }, staffResultAvatar: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#EAF0F7', alignItems: 'center', justifyContent: 'center' }, staffResultName: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900' }, staffResultMeta: { color: colors.mutedText, fontSize: 10, lineHeight: 14, fontWeight: '700', marginTop: 2 }, staffOpenButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#D8E1EA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }, staffOpenButtonText: { color: colors.navy, fontSize: 10, fontWeight: '900' }, staffSearchEmpty: { minHeight: 48, borderRadius: 15, backgroundColor: '#F8FAFC', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11 }, staffSearchEmptyText: { flex: 1, color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700' },
  bookingRow: { minHeight: 132, borderRadius: 24, borderWidth: 1, padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11, ...shadow.soft }, bookingRowPending: { backgroundColor: '#FFF9EF', borderColor: '#F0DFB9' }, bookingRowConfirmed: { backgroundColor: '#F7F4FE', borderColor: '#E3DDF8' }, bookingIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, bookingIconPending: { backgroundColor: '#FFF0C8' }, bookingIconConfirmed: { backgroundColor: '#EDE8FB' }, bookingTitleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, bookingStatePill: { minHeight: 28, borderRadius: 14, paddingHorizontal: 8, justifyContent: 'center', borderWidth: 1 }, bookingStatePending: { backgroundColor: '#FFF5DA', borderColor: '#E9D6A8' }, bookingStateConfirmed: { backgroundColor: '#EFEAFB', borderColor: '#DDD4F4' }, bookingStateText: { fontSize: 9.5, fontWeight: '900' }, bookingDateLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 7 }, bookingDateText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, bookingReviewButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 12, backgroundColor: '#8F5A00', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, bookingReviewButtonText: { color: '#fff', fontSize: 10.5, fontWeight: '900' }, registerNotice: { minHeight: 48, borderRadius: 16, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8', paddingHorizontal: 11, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 8 }, registerNoticeText: { flex: 1, color: '#5C4DAF', fontSize: 10.5, lineHeight: 15, fontWeight: '800' },
  accessRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  accessBadge: { minHeight: 36, borderRadius: 18, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#EEF8F1', borderWidth: 1, borderColor: '#D7E8DC' },
  accessBadgeText: { color: '#2B7655', fontSize: 11.5, fontWeight: '900' }, accessDate: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  commandCard: { minHeight: 136, borderRadius: 28, overflow: 'hidden', backgroundColor: colors.navy, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14, ...shadow.soft }, commandGlowA: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(239,125,112,0.16)', top: -95, right: -35 }, commandGlowB: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(128,176,145,0.16)', bottom: -65, left: 34 }, commandCopy: { flex: 1, minWidth: 0, zIndex: 1 }, commandEyebrow: { color: '#9FC9B1', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, commandTitle: { color: '#fff', fontSize: 20, lineHeight: 25, fontWeight: '900', marginTop: 5 }, commandSubtitle: { color: '#C7D1DD', fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 6, maxWidth: 650 }, commandIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  tabs: { gap: 8, paddingVertical: 2 }, tab: { minHeight: 44, borderRadius: 17, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, tabActive: { backgroundColor: colors.navy, borderColor: colors.navy }, tabText: { color: colors.navy, fontSize: 12, fontWeight: '900' }, tabTextActive: { color: '#fff' },
  metric: { minHeight: 104, borderRadius: 22, padding: 12, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' }, metricValue: { fontSize: 24, fontWeight: '900', marginTop: 10 }, metricLabel: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 2 },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 2 }, sectionEyebrow: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 }, sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 2 }, sectionSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 4, maxWidth: 720 }, headerAction: { minHeight: 40, borderRadius: 14, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, headerActionText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 40, borderRadius: 999, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, chipActive: { backgroundColor: colors.navy, borderColor: colors.navy }, chipText: { color: colors.navy, fontSize: 11, fontWeight: '900' }, chipTextActive: { color: '#fff' },
  statePanel: { minHeight: 150, borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 7 }, stateTitle: { color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }, stateText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', textAlign: 'center', maxWidth: 520 }, stateAction: { minHeight: 42, borderRadius: 15, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy, marginTop: 6 }, stateActionText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  reviewRow: { minHeight: 100, borderRadius: 23, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11, ...shadow.soft }, reviewIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, reviewIconBlue: { backgroundColor: '#EAF2FB' }, reviewIconPurple: { backgroundColor: '#F0ECFC' }, rowKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }, rowTitle: { color: colors.text, fontSize: 14.5, lineHeight: 19, fontWeight: '900', marginTop: 2 }, rowMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 }, rowSub: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', lineHeight: 15, marginTop: 3 }, rowRight: { alignItems: 'flex-end', gap: 12 },
  ackPill: { minHeight: 27, borderRadius: 14, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1 }, ackPillDone: { backgroundColor: '#EEF8F1', borderColor: '#D7E8DC' }, ackPillPending: { backgroundColor: '#FFF8EA', borderColor: '#F0DFB9' }, ackPillText: { fontSize: 9.5, fontWeight: '900' },
  approvedRow: { minHeight: 126, borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11, ...shadow.soft }, approvedTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }, recordActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 11 }, recordSecondaryButton: { minHeight: 40, borderRadius: 14, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF' }, recordSecondaryText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, recordAckButton: { minHeight: 40, borderRadius: 14, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.navy, borderWidth: 1, borderColor: colors.navy }, recordAckButtonDone: { backgroundColor: '#EEF8F1', borderColor: '#D7E8DC' }, recordAckText: { color: '#fff', fontSize: 10.5, fontWeight: '900' }, recordAckTextDone: { color: '#2B7655' },
  filingRow: { minHeight: 126, borderRadius: 24, backgroundColor: '#F8FBFE', borderWidth: 1, borderColor: '#D8E6F2', padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11, ...shadow.soft }, filingIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF2FB' }, filingCompleteButton: { minHeight: 40, borderRadius: 14, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#35679F', borderWidth: 1, borderColor: '#35679F' }, filingCompleteText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  filingFollowupRow: { minHeight: 102, borderRadius: 23, backgroundColor: '#FFF9EF', borderWidth: 1, borderColor: '#F0DFB9', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11 }, filingFollowupIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0C8' }, followupCompleteButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5D4AF' }, followupCompleteText: { color: '#8F5A00', fontSize: 10.5, fontWeight: '900' },
  employeeLookupCard: { minHeight: 150, borderRadius: 26, padding: 15, flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: '#EEF4FA', borderWidth: 1, borderColor: '#D6E2EE', overflow: 'hidden' }, employeeLookupIcon: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy }, employeeLookupEyebrow: { color: '#35679F', fontSize: 9.5, fontWeight: '900', letterSpacing: 1 }, employeeLookupTitle: { color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '900', marginTop: 3 }, employeeLookupSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 4 }, employeeLookupRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 }, employeeLookupInput: { flexGrow: 1, flexBasis: 160, minHeight: 46, borderRadius: 15, borderWidth: 1, borderColor: '#CFDCE8', backgroundColor: '#fff', paddingHorizontal: 12, color: colors.text, fontSize: 13, fontWeight: '800' }, employeeLookupButton: { minHeight: 46, borderRadius: 15, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.navy }, employeeLookupButtonText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  lifecycleNotice: { borderRadius: 18, padding: 11, flexDirection: 'row', gap: 8, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9' }, lifecycleNoticeText: { flex: 1, color: '#7A5A22', fontSize: 11, lineHeight: 16, fontWeight: '700' },
  loadMoreButton: { minHeight: 48, borderRadius: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE6EF' }, loadMoreText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, recordsCompleteText: { color: colors.mutedText, fontSize: 10.5, lineHeight: 16, fontWeight: '800', textAlign: 'center', paddingVertical: 4 },
  searchInput: { minHeight: 52, borderRadius: 17, borderWidth: 1, borderColor: '#DCE2E9', backgroundColor: '#fff', paddingHorizontal: 13, color: colors.text, fontSize: 13, fontWeight: '700' }, reasonInput: { minHeight: 92, paddingTop: 12, textAlignVertical: 'top' },
  employeeRow: { minHeight: 86, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, employeeAvatar: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, employeeAvatarWarn: { backgroundColor: '#FFE6E2' }, employeeAvatarOk: { backgroundColor: '#E0F2E7' }, statusBadge: { minHeight: 30, borderRadius: 15, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' }, statusBadgeWarn: { backgroundColor: '#FFEAE7' }, statusBadgeOk: { backgroundColor: '#EAF6EF' }, statusBadgeNeutral: { backgroundColor: '#EFF1F3' }, statusBadgeText: { fontSize: 10.5, fontWeight: '900' },
  requirementRow: { minHeight: 92, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, requirementIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lifecycleCard: { borderRadius: 24, backgroundColor: '#FFF9EF', borderColor: '#F0DFB9' }, cardTitle: { color: colors.text, fontSize: 15, fontWeight: '900' }, cardSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 3 }, lifecycleRow: { minHeight: 64, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(16,33,61,0.08)', marginTop: 10, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }, retryBtn: { minHeight: 40, minWidth: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5D4AF' }, retryBtnText: { color: '#8F5A00', fontSize: 10.5, fontWeight: '900' },
  auditCard: { borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, padding: 13, gap: 12, ...shadow.soft },
  auditCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  auditPreviewTile: { width: 64, height: 72, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 7 },
  auditPreviewType: { fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  auditStatusPill: { alignSelf: 'flex-start', minHeight: 27, borderRadius: 14, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  auditStatusDot: { width: 7, height: 7, borderRadius: 4 },
  auditStatusText: { fontSize: 9.5, fontWeight: '900' },
  auditEmployeeName: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900', marginTop: 7 },
  auditRequirementName: { color: colors.navy, fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 2 },
  auditMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '700', marginTop: 4 },
  auditActions: { flexDirection: 'row', gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(16,33,61,0.08)' },
  auditPreviewButton: { flex: 1, minHeight: 44, borderRadius: 15, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF' },
  auditPreviewButtonText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  auditReviewButton: { flex: 1, minHeight: 44, borderRadius: 15, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.navy },
  auditReviewButtonText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4,14,30,0.48)' }, modalSheet: { maxHeight: '94%', borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: '#FFFDFC', paddingTop: 9, ...shadow.soft }, modalHandle: { width: 42, height: 5, borderRadius: 3, alignSelf: 'center', backgroundColor: '#D8DCE3', marginBottom: 8 }, modalScroll: { paddingHorizontal: 17, paddingBottom: 34, gap: 12 }, modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, modalHeaderIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF0F7' }, modalKicker: { color: '#5C4DAF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }, modalTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900', marginTop: 2 }, modalSubtitle: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 }, closeBtn: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F3F6' },
  acknowledgePanel: { minHeight: 78, borderRadius: 20, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8' }, acknowledgePanelDone: { backgroundColor: '#F0F8F3', borderColor: '#D7E8DC' }, acknowledgeIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEE9FB' }, acknowledgeIconDone: { backgroundColor: '#DFF0E6' }, acknowledgeButton: { minHeight: 42, borderRadius: 14, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#5C4DAF' }, acknowledgeButtonText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  infoTile: { minHeight: 76, borderRadius: 18, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E7ED', padding: 11 }, infoLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 }, infoValue: { color: colors.text, fontSize: 12, lineHeight: 17, fontWeight: '900', marginTop: 5 },
  precheckPanel: { borderRadius: 20, padding: 12, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8' }, documentDetailsCard: { borderRadius: 20, padding: 12, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#DDE6EF', gap: 10 }, precheckWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, signal: { width: '48%', minHeight: 54, borderRadius: 15, backgroundColor: '#fff', padding: 9, flexDirection: 'row', alignItems: 'flex-start', gap: 7 }, signalLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800' }, signalValue: { fontSize: 10.5, fontWeight: '900', marginTop: 2 },
  reviewFindingsPanel: { borderRadius: 20, padding: 12, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9', gap: 10 }, reviewFindingsList: { gap: 7 }, reviewFindingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, reviewFindingText: { flex: 1, color: '#704900', fontSize: 12, lineHeight: 18, fontWeight: '800' },
  expiryRequiredPanel: { borderRadius: 20, padding: 12, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8', gap: 10 }, expiryDateButton: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#D9D0F4', backgroundColor: '#fff', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 }, expiryDateButtonText: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' }, expiryDatePlaceholder: { color: colors.mutedText },
  copyRefBox: { marginTop: 10, borderRadius: 14, padding: 10, backgroundColor: '#F8F7FC', borderWidth: 1, borderColor: '#E4E0F1' }, copyRefLabel: { color: '#746B98', fontSize: 9.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.45 }, copyRefValue: { color: colors.navy, fontSize: 13, lineHeight: 19, fontWeight: '900', marginTop: 3 }, copyRefHint: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginTop: 2 },
  linkBtn: { minHeight: 48, borderRadius: 16, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F7F4FE', borderWidth: 1, borderColor: '#E3DDF8' }, linkBtnText: { color: '#5C4DAF', fontSize: 12, fontWeight: '900' }, evidenceCard: { borderRadius: 20, padding: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, evidenceHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 }, secondarySmall: { minHeight: 40, borderRadius: 14, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#DDE6EF' }, secondarySmallText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, evidenceImage: { width: '100%', height: 300, borderRadius: 16, backgroundColor: '#F4F5F7', marginTop: 12 },
  fieldLabel: { color: colors.navy, fontSize: 11.5, fontWeight: '900', marginBottom: -5, marginTop: 3 }, approveBtn: { minHeight: 52, borderRadius: 18, backgroundColor: '#2B7655', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, approveText: { color: '#fff', fontSize: 13, fontWeight: '900' }, decisionRow: { flexDirection: 'row', gap: 8 }, requestBtn: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 }, requestText: { color: '#8F5A00', fontSize: 11, fontWeight: '900', textAlign: 'center' }, rejectBtn: { minWidth: 100, minHeight: 50, borderRadius: 17, backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F0D0CA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 }, rejectText: { color: '#B9443A', fontSize: 11, fontWeight: '900' },
  subheading: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 6 }, employeeRecordCard: { borderRadius: 19, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 11, gap: 9 }, employeeRecordTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, itemRow: { minHeight: 68, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }, itemStatus: { maxWidth: 100, fontSize: 10.5, fontWeight: '900', textAlign: 'right' }, itemStatusGood: { color: '#2B7655' }, itemStatusBad: { color: '#B9443A' }, currentAckRow: { minHeight: 54, borderRadius: 16, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0DFB9', padding: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }, currentAckRowDone: { backgroundColor: '#EEF8F1', borderColor: '#D7E8DC' }, currentAckIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#FFF0C8', alignItems: 'center', justifyContent: 'center' }, currentAckIconDone: { backgroundColor: '#DFF0E6' }, currentAckLabel: { color: colors.text, fontSize: 10.5, fontWeight: '900' }, currentAckState: { color: colors.mutedText, fontSize: 9.5, lineHeight: 13, fontWeight: '700', marginTop: 1 }, currentAckButton: { minHeight: 38, borderRadius: 13, paddingHorizontal: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E6D5AE', alignItems: 'center', justifyContent: 'center' }, currentAckButtonText: { color: '#8F5A00', fontSize: 9.5, fontWeight: '900' }, assignmentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, assignmentChip: { minHeight: 40, borderRadius: 15, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE3EA' }, assignmentChipActive: { backgroundColor: colors.navy, borderColor: colors.navy }, assignmentText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, assignmentTextActive: { color: '#fff' }, toggleRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(16,33,61,0.08)' }, toggleLabel: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '800' },
});
