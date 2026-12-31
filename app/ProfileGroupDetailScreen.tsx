import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import * as Application from 'expo-application';
import { LinearGradient } from 'expo-linear-gradient';
import { useFeatureGates, saveFeatureGates } from './ownerFeatureGates';
import DateTimePicker from '@react-native-community/datetimepicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from './viewAs/guardedFunctions';

import { EmptyBox, FieldRow, PremiumCard, canUseDashboard, getInitials, roleKey, useDutySyncUI } from './DutySyncUI';
import { auth, cloudFunctions, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { canonicalEmployeeId } from './employeeAccess';
import TechnicalSupportPanel from './technicalSupport/TechnicalSupportPanel';
import { listOwnerTechnicalSupportRequests } from './technicalSupport/technicalSupportService';
import { ProfileDetailHeroGraphic, type ProfileDetailHeroKind } from './profile/ProfilePremiumVisuals';
import RosterImport from './components/RosterImport';
import {
  PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
  PERSONNEL_BLOCKING_CERTIFICATE_LABELS,
  canViewStaffPersonnelFiles,
} from './personnelFileService';
import { isDemoUser } from './demoData';
import { useAppSession } from './session/AppSessionContext';
import { useBiometricLock } from './security/BiometricLockContext';
import { useNotificationCenter } from './notifications/NotificationProvider';
import NotificationHealthPanel from './notifications/NotificationHealthPanel';
import {
  isAccountDeletionAuthenticationError,
  requestPermanentAccountDeletion,
} from './accountDeletionService';
import { dataLoadErrorMessage } from './dataLoading/dataLoadingCore';
import { startPerformancePhase } from './performance/performanceLogger';
import { loadAssignedEducatorAccess } from './educatorHub/educatorHubService';

type GroupKey =
  | 'myProfile'
  | 'security'
  | 'notifications'
  | 'notificationHealth'
  | 'communicationDirectory'
  | 'myTools'
  | 'management'
  | 'operation'
  | 'owner'
  | 'contactUs'
  | 'technicalSupportAdmin'
  | 'policies'
  | 'about'
  | 'broadcastNotification'
  | 'personnelFileControls';

type DetailTone = 'blue' | 'sage' | 'coral' | 'lavender' | 'teal' | 'amber';

type DetailMeta = {
  title: string;
  subtitle: string;
  eyebrow: string;
  tone: DetailTone;
  kind: ProfileDetailHeroKind;
};

const DETAIL_TONES: Record<DetailTone, { accent: string; soft: string; border: string; gradient: readonly [string, string, string] }> = {
  blue: { accent: '#4E79BD', soft: '#EEF5FF', border: '#D7E5F8', gradient: ['#071C38', '#0B2B52', '#173B66'] },
  sage: { accent: '#3C835D', soft: '#EEF8F1', border: '#D7E8DC', gradient: ['#071C38', '#103A3B', '#174C43'] },
  coral: { accent: '#C65B4E', soft: '#FFF1EC', border: '#F1D3CA', gradient: ['#071C38', '#3A2638', '#67352E'] },
  lavender: { accent: '#6651C7', soft: '#F5F1FF', border: '#E0D9F8', gradient: ['#071C38', '#292953', '#3B326E'] },
  teal: { accent: '#278783', soft: '#EDF9F7', border: '#D2EAE6', gradient: ['#071C38', '#123C49', '#19565A'] },
  amber: { accent: '#A96E17', soft: '#FFF7E8', border: '#F0DFB9', gradient: ['#071C38', '#3D3326', '#5D4525'] },
};

const TAP_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

type BroadcastAudienceKind = 'all' | 'specific_employee' | 'on_duty_now' | 'next_shift' | 'operational_group' | 'role_group';
type BroadcastOperationalGroup = 'cc' | 'gc' | 'er';
type BroadcastOperationalSlot = 'current' | 'next';
type BroadcastRoleGroup = 'supervisor' | 'line_manager' | 'operation';

type BroadcastAudienceEmployeeTarget = {
  employeeDocumentId?: string;
  employeeId?: string;
  employeeName?: string;
};

type BroadcastAudience = {
  kind: BroadcastAudienceKind;
  employees?: BroadcastAudienceEmployeeTarget[];
  employeeDocumentId?: string;
  employeeId?: string;
  employeeName?: string;
  group?: BroadcastOperationalGroup;
  slot?: BroadcastOperationalSlot;
  role?: BroadcastRoleGroup;
  includeOrientees?: boolean;
};

type BroadcastEmployeeCandidate = {
  employeeDocumentId: string;
  employeeId: string;
  employeeName: string;
  email?: string;
  role: string;
  department?: string;
  sourceLabel?: string;
  accessAllowed?: boolean;
  accessReason?: string;
};

type BroadcastRecipientPreviewRow = {
  employeeId: string;
  employeeDocumentId?: string;
  employeeName: string;
  role: string;
  department?: string;
  sourceLabel?: string;
  group?: string;
  shift?: string;
  shiftCode?: string;
};

type BroadcastPreview = {
  previewVersion?: number;
  previewToken?: string;
  broadcastId?: string;
  eligibleCount: number;
  excludedCount: number;
  excludedReasons: Record<string, number>;
  targetLabel?: string;
  audience?: BroadcastAudience;
  context?: { serviceDate?: string; shift?: string; window?: string } | null;
  recipientPreview?: BroadcastRecipientPreviewRow[];
  hiddenRecipientCount?: number;
  verifiedAtMs?: number;
  expiresAtMs?: number;
};

const broadcastPreviewCache = new Map<string, BroadcastPreview>();
const broadcastPreviewInFlight = new Map<string, Promise<BroadcastPreview>>();

function broadcastAudienceKey(audience: BroadcastAudience) {
  const employeeTargets = Array.isArray(audience.employees)
    ? audience.employees
      .map((target) => `${target.employeeDocumentId || ''}|${target.employeeId || ''}`)
      .sort()
      .join(',')
    : '';
  return [
    audience.kind,
    audience.role || '',
    audience.group || '',
    audience.slot || '',
    typeof audience.includeOrientees === 'boolean' ? (audience.includeOrientees ? 'orientees:on' : 'orientees:off') : '',
    employeeTargets,
    audience.employeeDocumentId || '',
    audience.employeeId || '',
  ].join(':');
}

function broadcastPreviewIsFresh(preview: BroadcastPreview | null | undefined, safetyMs = 0) {
  return !!preview?.previewToken && Number(preview.expiresAtMs || 0) > Date.now() + Math.max(0, safetyMs);
}

function broadcastReasonLabel(reason: string) {
  const labels: Record<string, string> = {
    no_active_device: 'No active notification device',
    manual_disabled: 'Account disabled',
    legacy_inactive: 'Inactive account',
    source_not_started: 'Access has not started',
    source_expired: 'Access expired',
    access_blocked: 'Access unavailable',
    missing_employee_profile: 'Schedule record has no employee profile',
    missing_employee_id: 'Employee ID missing',
    employee_not_found: 'Employee record not found',
  };
  return labels[reason] || reason.replace(/_/g, ' ');
}


type ScheduledBroadcastItem = {
  id: string;
  title: string;
  body: string;
  audience: BroadcastAudience | null;
  targetLabel: string;
  status: 'scheduled' | 'processing' | 'sent' | 'failed' | 'cancelled' | string;
  scheduledAtMs: number;
  revision: number;
  recipientCount?: number;
  excludedCount?: number;
  failureReason?: string;
};

type BroadcastDeliveryMode = 'now' | 'schedule';

const MAX_BROADCAST_SPECIFIC_EMPLOYEES = 100;

function createBroadcastId() {
  return `broadcast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function normalizeRole(role: any) {
  return roleKey(role);
}

function GroupActionRow({ icon, title, subtitle, onPress, tone = colors.coral, badge }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.profileGroupDetail);
  const s = appearance.styles;
  return (
    <TouchableOpacity
      style={s.actionRow}
      onPress={onPress}
      activeOpacity={0.88}
      delayPressIn={0}
      hitSlop={TAP_HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={`${title}${subtitle ? `. ${subtitle}` : ''}`}
      accessibilityHint="Opens this Profile action"
    >
      <View style={[s.actionIconWrap, { backgroundColor: appearance.color(`${tone}18`, 'elevated'), borderColor: appearance.color(`${tone}25`, 'border') }]}>
        <Ionicons name={icon} size={21} color={appearance.color(tone, tone === DETAIL_TONES.sage.accent || tone === DETAIL_TONES.teal.accent ? 'success' : tone === DETAIL_TONES.blue.accent ? 'info' : tone === DETAIL_TONES.lavender.accent ? 'violet' : tone === DETAIL_TONES.amber.accent ? 'warning' : 'accent')} />
      </View>
      <View style={s.actionCopy}>
        <Text style={s.actionTitle}>{title}</Text>
        {!!subtitle && <Text style={s.actionSubtitle}>{subtitle}</Text>}
      </View>
      {!!badge && <View style={[s.actionBadge, { backgroundColor: appearance.color(`${tone}16`, 'elevated'), borderColor: appearance.color(`${tone}28`, 'border') }]}><Text style={[s.actionBadgeText, { color: appearance.color(tone, tone === DETAIL_TONES.sage.accent || tone === DETAIL_TONES.teal.accent ? 'success' : tone === DETAIL_TONES.blue.accent ? 'info' : tone === DETAIL_TONES.lavender.accent ? 'violet' : tone === DETAIL_TONES.amber.accent ? 'warning' : 'accent') }]}>{badge}</Text></View>}
      <View style={[s.actionArrow, { backgroundColor: appearance.color(`${tone}10`, 'elevated') }]}>
        <Ionicons name="arrow-forward" size={17} color={appearance.color(tone, tone === DETAIL_TONES.sage.accent || tone === DETAIL_TONES.teal.accent ? 'success' : tone === DETAIL_TONES.blue.accent ? 'info' : tone === DETAIL_TONES.lavender.accent ? 'violet' : tone === DETAIL_TONES.amber.accent ? 'warning' : 'accent')} />
      </View>
    </TouchableOpacity>
  );
}

function SettingRow({ label, value, onValueChange, disabled }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.profileGroupDetail);
  const s = appearance.styles;
  return (
    <View style={s.settingRow}>
      <Text style={s.settingLabel}>{label}</Text>
      <Switch
        value={!!value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: '#D9DEE6', true: colors.sage }}
        thumbColor="#fff"
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: !!value, disabled: !!disabled }}
      />
    </View>
  );
}

export default function ProfileGroupDetailScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.profileGroupDetail);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const { currentDeviceState, setDeviceEnabled } = useNotificationCenter();
  const biometric = useBiometricLock();
  const groupKey = (route?.params?.groupKey || 'myProfile') as GroupKey;
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const demo = isDemoUser(user);

  useEffect(() => {
    if (groupKey === 'security' && !demo && !session.isViewAsActive) {
      void biometric.refreshAvailability();
    }
  }, [biometric.refreshAvailability, demo, groupKey, session.isViewAsActive]);
  const normalizedRole = normalizeRole(user?.role);
  const verifiedForManagement = demo || session.verificationStatus === 'verified';
  const ownerOnly = verifiedForManagement && normalizedRole === 'owner';
  const featureGates = useFeatureGates();
  const primaryOwner = ownerOnly && (() => {
    try { return canonicalEmployeeId(user?.employeeIdNormalized || user?.employeeId || user?.id) === '7838'; }
    catch { return false; }
  })();
  const [technicalSupportInProcessCount, setTechnicalSupportInProcessCount] = useState(0);
  useEffect(() => {
    if (groupKey !== 'owner' || !primaryOwner || demo || session.isViewAsActive || session.isShowcaseActive) {
      setTechnicalSupportInProcessCount(0);
      return undefined;
    }
    let active = true;
    const refresh = async () => {
      try {
        const requests = await listOwnerTechnicalSupportRequests();
        if (active) setTechnicalSupportInProcessCount(requests.filter((item) => item.status === 'in_process').length);
      } catch {
        if (active) setTechnicalSupportInProcessCount(0);
      }
    };
    void refresh();
    const unsubscribe = navigation?.addListener?.('focus', () => { void refresh(); });
    return () => { active = false; if (typeof unsubscribe === 'function') unsubscribe(); };
  }, [demo, groupKey, navigation, primaryOwner, session.isShowcaseActive, session.isViewAsActive]);
  const ownerOrOperation = verifiedForManagement && ['owner', 'operation'].includes(normalizedRole);
  const canViewManagement = ownerOrOperation
    || canViewStaffPersonnelFiles(user?.role);
  const canViewStaffAndOrienteeDirectories = ['owner', 'operation', 'line_manager', 'supervisor', 'admin', 'management'].includes(normalizedRole);
  const [canViewOrienteeDirectoryFromEducation, setCanViewOrienteeDirectoryFromEducation] = useState(false);
  useEffect(() => {
    if (groupKey !== 'communicationDirectory' || demo || session.isViewAsActive) {
      setCanViewOrienteeDirectoryFromEducation(false);
      return undefined;
    }
    let active = true;
    void loadAssignedEducatorAccess()
      .then((value) => { if (active) setCanViewOrienteeDirectoryFromEducation(value?.canAssign === true); })
      .catch(() => { if (active) setCanViewOrienteeDirectoryFromEducation(false); });
    return () => { active = false; };
  }, [demo, groupKey, session.isViewAsActive]);
  const canViewOrienteeDirectoryEntry = canViewStaffAndOrienteeDirectories || canViewOrienteeDirectoryFromEducation;
  const [savingNotificationsSetting, setSavingNotificationsSetting] = useState(false);
  const [accountDeletionState, setAccountDeletionState] = useState<'idle' | 'deleting'>('idle');
  const accountDeletionInFlightRef = useRef<Promise<void> | null>(null);
  const [rosterModal, setRosterModal] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  // targetScope remains part of the callable payload for backward compatibility with installed clients.
  const [broadcastTargetScope, setBroadcastTargetScope] = useState<'all' | 'supervisor' | 'line_manager' | 'operation'>('all');
  const [broadcastAudienceKind, setBroadcastAudienceKind] = useState<BroadcastAudienceKind>('all');
  const [broadcastRoleGroup, setBroadcastRoleGroup] = useState<BroadcastRoleGroup>('supervisor');
  const [broadcastOperationalGroup, setBroadcastOperationalGroup] = useState<BroadcastOperationalGroup>('cc');
  const [broadcastOperationalSlot, setBroadcastOperationalSlot] = useState<BroadcastOperationalSlot>('current');
  const [broadcastIncludeOrientees, setBroadcastIncludeOrientees] = useState(true);
  const [broadcastEmployeeQuery, setBroadcastEmployeeQuery] = useState('');
  const [broadcastEmployeeResults, setBroadcastEmployeeResults] = useState<BroadcastEmployeeCandidate[]>([]);
  const [selectedBroadcastEmployees, setSelectedBroadcastEmployees] = useState<BroadcastEmployeeCandidate[]>([]);
  const broadcastEmployeeSearchInputRef = useRef<TextInput | null>(null);
  const [searchingBroadcastEmployees, setSearchingBroadcastEmployees] = useState(false);
  const [broadcastEmployeeSearchError, setBroadcastEmployeeSearchError] = useState('');
  const [broadcastId, setBroadcastId] = useState(createBroadcastId);
  const broadcastPreviewAccountKey = String(user?.authUid || auth.currentUser?.uid || user?.employeeDocumentId || user?.employeeId || 'anonymous');
  const [broadcastPreview, setBroadcastPreview] = useState<BroadcastPreview | null>(null);
  const [broadcastPreviewVerified, setBroadcastPreviewVerified] = useState(false);
  const [loadingBroadcastPreview, setLoadingBroadcastPreview] = useState(false);
  const [broadcastPreviewError, setBroadcastPreviewError] = useState('');
  const [broadcastDirectory, setBroadcastDirectory] = useState<BroadcastEmployeeCandidate[]>([]);
  const [broadcastDirectoryLoaded, setBroadcastDirectoryLoaded] = useState(false);
  const [broadcastDeliveryMode, setBroadcastDeliveryMode] = useState<BroadcastDeliveryMode>('now');
  const [broadcastScheduleAt, setBroadcastScheduleAt] = useState(() => new Date(Date.now() + 30 * 60 * 1000));
  const [broadcastSchedulePicker, setBroadcastSchedulePicker] = useState<'date' | 'time' | null>(null);
  const [scheduledBroadcasts, setScheduledBroadcasts] = useState<ScheduledBroadcastItem[]>([]);
  const [loadingScheduledBroadcasts, setLoadingScheduledBroadcasts] = useState(false);
  const [savingScheduledBroadcast, setSavingScheduledBroadcast] = useState(false);
  const [editingScheduledBroadcastId, setEditingScheduledBroadcastId] = useState('');

  const broadcastDraftRevisionRef = useRef(0);
  const [loadingPersonnelFileControls, setLoadingPersonnelFileControls] = useState(false);
  const [personnelFileControlsError, setPersonnelFileControlsError] = useState('');
  const [savingPersonnelFileControls, setSavingPersonnelFileControls] = useState(false);
  const [personnelFileControls, setPersonnelFileControls] = useState({
    blockSwap: true,
    blockDaysOff: true,
    blockBooking: false,
    blockingCertificateKeys: { ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS },
  });

  useEffect(() => {
    if (groupKey === 'broadcastNotification' && ownerOnly) void loadScheduledBroadcasts();
  }, [groupKey, ownerOnly]);

  useEffect(() => {
    let mounted = true;

    async function loadPersonnelFileControls() {
      if (groupKey !== 'personnelFileControls' || !ownerOnly || demo) return;
      try {
        setLoadingPersonnelFileControls(true);
        setPersonnelFileControlsError('');
        const snap = await getDoc(doc(db, 'settings', 'personnelFile'));
        const data: any = snap.exists() ? snap.data() : {};
        if (!mounted) return;
        setPersonnelFileControls({
          blockSwap: data?.enforcement?.blockSwap !== false,
          blockDaysOff: data?.enforcement?.blockDaysOff !== false,
          blockBooking: data?.enforcement?.blockBooking === true,
          blockingCertificateKeys: {
            ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
            ...(data?.blockingCertificateKeys || {}),
          },
        });
      } catch (error) {
        console.log('Personnel file controls load error:', error);
        if (mounted) setPersonnelFileControlsError('Personnel File controls could not be verified. Existing settings are hidden until the data can be loaded safely.');
      } finally {
        if (mounted) setLoadingPersonnelFileControls(false);
      }
    }

    void loadPersonnelFileControls();

    return () => {
      mounted = false;
    };
  }, [demo, groupKey, ownerOnly]);

  const broadcastAudience = useMemo<BroadcastAudience>(() => {
    if (broadcastAudienceKind === 'specific_employee') {
      const first = selectedBroadcastEmployees[0];
      return {
        kind: 'specific_employee',
        employees: selectedBroadcastEmployees.map((employee) => ({
          employeeDocumentId: employee.employeeDocumentId,
          employeeId: employee.employeeId,
          employeeName: employee.employeeName,
        })),
        // Keep the first selected recipient in the legacy scalar fields so an
        // installed older callable can still fail safely to an exact one-person preview.
        employeeDocumentId: first?.employeeDocumentId || '',
        employeeId: first?.employeeId || '',
        employeeName: first?.employeeName || '',
      };
    }
    if (broadcastAudienceKind === 'role_group') {
      return { kind: 'role_group', role: broadcastRoleGroup };
    }
    if (broadcastAudienceKind === 'operational_group') {
      return { kind: 'operational_group', group: broadcastOperationalGroup, slot: broadcastOperationalSlot };
    }
    if (broadcastAudienceKind === 'on_duty_now' || broadcastAudienceKind === 'next_shift') {
      return { kind: broadcastAudienceKind, includeOrientees: broadcastIncludeOrientees };
    }
    return { kind: broadcastAudienceKind };
  }, [broadcastAudienceKind, broadcastIncludeOrientees, broadcastOperationalGroup, broadcastOperationalSlot, broadcastRoleGroup, selectedBroadcastEmployees]);

  function invalidateBroadcastPreview() {
    broadcastDraftRevisionRef.current += 1;
    setBroadcastPreviewVerified(false);
    setBroadcastPreview(null);
    setBroadcastPreviewError('');
  }

  function selectBroadcastAudienceKind(kind: BroadcastAudienceKind) {
    setBroadcastAudienceKind(kind);
    if (kind === 'all' || kind === 'specific_employee' || kind === 'on_duty_now' || kind === 'next_shift' || kind === 'operational_group') {
      setBroadcastTargetScope('all');
    } else {
      setBroadcastTargetScope(broadcastRoleGroup);
    }
    invalidateBroadcastPreview();
  }

  function updateBroadcastTitle(value: string) {
    setBroadcastTitle(value);
    invalidateBroadcastPreview();
  }

  function updateBroadcastBody(value: string) {
    setBroadcastBody(value);
    invalidateBroadcastPreview();
  }

  function selectBroadcastRoleGroup(role: BroadcastRoleGroup) {
    setBroadcastRoleGroup(role);
    setBroadcastTargetScope(role);
    invalidateBroadcastPreview();
  }

  function selectBroadcastOperationalGroup(group: BroadcastOperationalGroup) {
    setBroadcastOperationalGroup(group);
    invalidateBroadcastPreview();
  }

  function selectBroadcastOperationalSlot(slot: BroadcastOperationalSlot) {
    setBroadcastOperationalSlot(slot);
    invalidateBroadcastPreview();
  }

  function selectBroadcastOrienteeScope(includeOrientees: boolean) {
    setBroadcastIncludeOrientees(includeOrientees);
    invalidateBroadcastPreview();
  }

  function broadcastEmployeeSelectionKey(candidate: BroadcastEmployeeCandidate) {
    return `${candidate.employeeDocumentId || ''}:${candidate.employeeId || ''}`;
  }

  function selectBroadcastEmployee(candidate: BroadcastEmployeeCandidate) {
    const key = broadcastEmployeeSelectionKey(candidate);
    const alreadySelected = selectedBroadcastEmployees.some((employee) => broadcastEmployeeSelectionKey(employee) === key || (!!candidate.employeeId && employee.employeeId === candidate.employeeId));
    if (alreadySelected) return;
    if (selectedBroadcastEmployees.length >= MAX_BROADCAST_SPECIFIC_EMPLOYEES) {
      setBroadcastEmployeeSearchError(`Up to ${MAX_BROADCAST_SPECIFIC_EMPLOYEES} specific employees can be selected.`);
      return;
    }
    setSelectedBroadcastEmployees((current) => {
      const duplicate = current.some((employee) => broadcastEmployeeSelectionKey(employee) === key || (!!candidate.employeeId && employee.employeeId === candidate.employeeId));
      if (duplicate || current.length >= MAX_BROADCAST_SPECIFIC_EMPLOYEES) return current;
      return [...current, candidate];
    });
    setBroadcastEmployeeQuery('');
    setBroadcastEmployeeResults([]);
    setBroadcastEmployeeSearchError('');
    invalidateBroadcastPreview();
    requestAnimationFrame(() => broadcastEmployeeSearchInputRef.current?.focus());
  }

  function removeBroadcastEmployee(candidate: BroadcastEmployeeCandidate) {
    const key = broadcastEmployeeSelectionKey(candidate);
    setSelectedBroadcastEmployees((current) => current.filter((employee) => broadcastEmployeeSelectionKey(employee) !== key));
    invalidateBroadcastPreview();
    requestAnimationFrame(() => broadcastEmployeeSearchInputRef.current?.focus());
  }

  function clearBroadcastEmployees() {
    setSelectedBroadcastEmployees([]);
    setBroadcastEmployeeQuery('');
    setBroadcastEmployeeResults([]);
    setBroadcastEmployeeSearchError('');
    invalidateBroadcastPreview();
    requestAnimationFrame(() => broadcastEmployeeSearchInputRef.current?.focus());
  }

  async function ensureBroadcastDirectoryLoaded() {
    if (broadcastDirectoryLoaded || searchingBroadcastEmployees) return broadcastDirectory;
    setSearchingBroadcastEmployees(true);
    try {
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Authentication is required.');
      const idToken = await currentAuthUser.getIdToken();
      const callable = httpsCallable(cloudFunctions, 'previewBroadcastRecipients');
      const response: any = await callable({ action: 'directory_v1', idToken });
      const candidates = Array.isArray(response?.data?.candidates) ? response.data.candidates as BroadcastEmployeeCandidate[] : [];
      setBroadcastDirectory(candidates);
      setBroadcastDirectoryLoaded(true);
      return candidates;
    } finally {
      setSearchingBroadcastEmployees(false);
    }
  }

  async function searchBroadcastEmployeeDirectory() {
    if (!ownerOnly || searchingBroadcastEmployees) return;
    const query = broadcastEmployeeQuery.trim();
    if (!query) {
      setBroadcastEmployeeResults([]);
      setBroadcastEmployeeSearchError('Enter a name, employee ID, email, or department.');
      return;
    }
    try {
      setBroadcastEmployeeSearchError('');
      const candidates = broadcastDirectoryLoaded ? broadcastDirectory : await ensureBroadcastDirectoryLoaded();
      const needle = query.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
      const digits = query.replace(/\D/g, '').replace(/^0+/, '');
      const matches = candidates.filter((candidate) => {
        const values = [candidate.employeeName, candidate.employeeId, candidate.email, candidate.department, candidate.role, candidate.sourceLabel]
          .map((value) => String(value || '').normalize('NFKC').toLowerCase());
        if (values.some((value) => value.includes(needle))) return true;
        if (digits) return String(candidate.employeeId || '').replace(/\D/g, '').replace(/^0+/, '').includes(digits);
        return false;
      }).slice(0, 30);
      setBroadcastEmployeeResults(matches);
      if (!matches.length) setBroadcastEmployeeSearchError('No employee record matched this search. Try another name or employee ID.');
    } catch (error) {
      console.log('Broadcast employee search error:', error);
      setBroadcastEmployeeResults([]);
      setBroadcastEmployeeSearchError(dataLoadErrorMessage(error, 'Employee search is unavailable. Please try again.'));
    }
  }

  async function loadScheduledBroadcasts() {
    if (!ownerOnly || loadingScheduledBroadcasts) return;
    try {
      setLoadingScheduledBroadcasts(true);
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Authentication is required.');
      const idToken = await currentAuthUser.getIdToken();
      const callable = httpsCallable(cloudFunctions, 'listScheduledBroadcasts');
      const response: any = await callable({ idToken });
      const items = Array.isArray(response?.data?.items) ? response.data.items as ScheduledBroadcastItem[] : [];
      setScheduledBroadcasts(items);
    } catch (error) {
      console.log('Scheduled broadcasts load error:', error);
    } finally {
      setLoadingScheduledBroadcasts(false);
    }
  }

  async function saveScheduledBroadcast() {
    if (!ownerOnly || savingScheduledBroadcast) return;
    const title = broadcastTitle.trim();
    const body = broadcastBody.trim();
    if (!title || !body) { Alert.alert('Complete the message', 'Enter the broadcast title and message.'); return; }
    if (broadcastAudience.kind === 'specific_employee' && selectedBroadcastEmployees.length === 0) { Alert.alert('Select employees', 'Add at least one employee.'); return; }
    if (broadcastScheduleAt.getTime() < Date.now() + 60_000) { Alert.alert('Choose a later time', 'Schedule at least one minute from now.'); return; }
    Keyboard.dismiss();
    try {
      setSavingScheduledBroadcast(true);
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Authentication is required.');
      const idToken = await currentAuthUser.getIdToken();
      const callable = httpsCallable(cloudFunctions, 'scheduleBroadcastNotification');
      await callable({ idToken, scheduleId: editingScheduledBroadcastId || undefined, title, body, audience: broadcastAudience, targetScope: broadcastTargetScope, scheduledAtMs: broadcastScheduleAt.getTime() });
      setBroadcastTitle(''); setBroadcastBody(''); setEditingScheduledBroadcastId(''); setBroadcastDeliveryMode('now'); setBroadcastScheduleAt(new Date(Date.now() + 30 * 60 * 1000));
      setSelectedBroadcastEmployees([]); setBroadcastEmployeeQuery(''); setBroadcastEmployeeResults([]); setBroadcastPreview(null); setBroadcastPreviewVerified(false); setBroadcastId(createBroadcastId());
      await loadScheduledBroadcasts();
      Alert.alert('Scheduled', 'Broadcast queued for the selected time.');
    } catch (error) {
      Alert.alert('Schedule failed', dataLoadErrorMessage(error, 'The broadcast could not be scheduled.'));
    } finally { setSavingScheduledBroadcast(false); }
  }

  async function cancelScheduledBroadcast(item: ScheduledBroadcastItem) {
    try {
      const currentAuthUser = auth.currentUser; if (!currentAuthUser) throw new Error('Authentication is required.');
      const idToken = await currentAuthUser.getIdToken();
      const callable = httpsCallable(cloudFunctions, 'cancelScheduledBroadcast');
      await callable({ idToken, scheduleId: item.id });
      await loadScheduledBroadcasts();
    } catch (error) { Alert.alert('Cancel failed', dataLoadErrorMessage(error, 'The scheduled broadcast could not be cancelled.')); }
  }

  function editScheduledBroadcast(item: ScheduledBroadcastItem) {
    setEditingScheduledBroadcastId(item.id); setBroadcastTitle(item.title); setBroadcastBody(item.body); setBroadcastDeliveryMode('schedule'); setBroadcastScheduleAt(new Date(item.scheduledAtMs));
    const audience = item.audience;
    if (audience?.kind) {
      setBroadcastAudienceKind(audience.kind);
      setBroadcastIncludeOrientees(audience.includeOrientees !== false);
      if (audience.group) setBroadcastOperationalGroup(audience.group);
      if (audience.slot) setBroadcastOperationalSlot(audience.slot);
      if (audience.role) setBroadcastRoleGroup(audience.role);
      if (audience.kind === 'specific_employee') {
        const selected = (audience.employees || []).map((employee) => ({
          employeeDocumentId: String(employee.employeeDocumentId || ''),
          employeeId: String(employee.employeeId || ''),
          employeeName: String(employee.employeeName || employee.employeeId || 'Employee'),
          role: 'employee',
          sourceLabel: 'Selected',
          accessAllowed: true,
        }));
        setSelectedBroadcastEmployees(selected);
      }
    }
    invalidateBroadcastPreview();
  }

  function duplicateScheduledBroadcast(item: ScheduledBroadcastItem) {
    editScheduledBroadcast({ ...item, id: '', scheduledAtMs: Date.now() + 30 * 60 * 1000 });
    setEditingScheduledBroadcastId('');
  }

  async function verifyBroadcastRecipients() {
    if (!ownerOnly || loadingBroadcastPreview) return;
    const title = broadcastTitle.trim();
    const body = broadcastBody.trim();
    if (!title || !body) {
      Alert.alert('Complete the message', 'Enter the broadcast title and message before verifying recipients.');
      return;
    }
    if (broadcastAudience.kind === 'specific_employee' && selectedBroadcastEmployees.length === 0) {
      Alert.alert('Select employees', 'Add at least one employee before verifying recipients.');
      return;
    }

    Keyboard.dismiss();
    const audienceKey = broadcastAudienceKey(broadcastAudience);
    const previewKey = `${broadcastPreviewAccountKey}:${broadcastId}:${audienceKey}:${title}:${body}`;
    const requestRevision = broadcastDraftRevisionRef.current;
    const cachedPreview = broadcastPreviewCache.get(previewKey) || null;
    if (broadcastPreviewIsFresh(cachedPreview, 10_000)) {
      setBroadcastPreview(cachedPreview);
      const cachedHasRecipients = Number(cachedPreview.eligibleCount || 0) > 0;
      setBroadcastPreviewVerified(cachedHasRecipients);
      setBroadcastPreviewError(cachedHasRecipients ? '' : 'No eligible recipients were found for this audience. Choose a different audience and verify again.');
      return;
    }

    setBroadcastPreviewVerified(false);
    setLoadingBroadcastPreview(true);
    setBroadcastPreviewError('');
    const performance = startPerformancePhase('broadcast-notification', 'recipient-preview');
    try {
      let request = broadcastPreviewInFlight.get(previewKey);
      if (!request) {
        request = (async () => {
          const currentAuthUser = auth.currentUser;
          if (!currentAuthUser) {
            const authError: any = new Error('Authentication is required.');
            authError.code = 'unauthenticated';
            throw authError;
          }
          const idToken = await currentAuthUser.getIdToken();
          const callable = httpsCallable(cloudFunctions, 'previewBroadcastRecipients');
          const response: any = await callable({
            action: 'preview_v2',
            targetScope: broadcastTargetScope, idToken,
            audience: broadcastAudience,
            title,
            body,
            broadcastId,
          });
          return response?.data as BroadcastPreview;
        })();
        broadcastPreviewInFlight.set(previewKey, request);
        void request.finally(() => {
          if (broadcastPreviewInFlight.get(previewKey) === request) broadcastPreviewInFlight.delete(previewKey);
        }).catch(() => null);
      }
      const nextPreview = await request;
      if (requestRevision !== broadcastDraftRevisionRef.current) {
        performance.success({ stale: true });
        return;
      }
      if (!nextPreview || typeof nextPreview.eligibleCount !== 'number' || !nextPreview.previewToken) {
        const responseError: any = new Error('Recipient preview response is invalid.');
        responseError.code = 'invalid-response';
        throw responseError;
      }
      broadcastPreviewCache.set(previewKey, nextPreview);
      performance.success({ eligible: nextPreview.eligibleCount, excluded: nextPreview.excludedCount });
      setBroadcastPreview(nextPreview);
      const hasRecipients = Number(nextPreview.eligibleCount || 0) > 0;
      setBroadcastPreviewVerified(hasRecipients);
      if (!hasRecipients) setBroadcastPreviewError('No eligible recipients were found for this audience. Choose a different audience and verify again.');
    } catch (error) {
      performance.failure(error);
      console.log('Broadcast preview error:', error);
      setBroadcastPreview(null);
      setBroadcastPreviewError(dataLoadErrorMessage(
        error,
        'Recipient preview is unavailable. Sending is disabled until it can be verified.',
      ));
    } finally {
      setLoadingBroadcastPreview(false);
    }
  }


  const groupMeta = useMemo<DetailMeta>(() => {
    const map: Record<GroupKey, DetailMeta> = {
      myProfile: { title: 'My Details', subtitle: 'Your DutySync work identity and account details.', eyebrow: 'WORK IDENTITY', tone: 'blue', kind: 'details' },
      security: { title: 'Security', subtitle: 'Secure app unlock and device authentication.', eyebrow: 'ACCOUNT SECURITY', tone: 'sage', kind: 'security' },
      notifications: { title: 'Notifications', subtitle: 'Control push delivery for this device.', eyebrow: 'DEVICE ALERTS', tone: 'coral', kind: 'notifications' },
      notificationHealth: { title: 'Notification Health', subtitle: 'Review permission and current on-duty delivery readiness.', eyebrow: 'OPERATIONS HEALTH', tone: 'sage', kind: 'health' },
      communicationDirectory: { title: 'Communication Directory', subtitle: 'Reach the right DutySync and RCA contacts quickly.', eyebrow: 'PEOPLE & CONTACTS', tone: 'blue', kind: 'directory' },
      myTools: { title: 'My Tools', subtitle: 'Utilities and quick references for everyday work.', eyebrow: 'PERSONAL TOOLKIT', tone: 'teal', kind: 'tools' },
      management: { title: 'Management', subtitle: 'People, schedules, and Personnel File access for your role.', eyebrow: 'WORKFORCE MANAGEMENT', tone: 'blue', kind: 'management' },
      operation: { title: 'Operations', subtitle: 'Operational workspaces, monitoring, imports, and controls.', eyebrow: 'OPERATIONS WORKSPACE', tone: 'coral', kind: 'operation' },
      owner: { title: 'Owner Space', subtitle: 'Protected owner-only controls and account administration.', eyebrow: 'OWNER CONTROL', tone: 'amber', kind: 'owner' },
      contactUs: { title: 'Contact us', subtitle: 'Send and track technical support requests for DutySync.', eyebrow: 'DUTYSYNC SUPPORT', tone: 'teal', kind: 'notifications' },
      technicalSupportAdmin: { title: 'Technical Support', subtitle: 'Review technical support requests and close resolved issues.', eyebrow: 'OWNER SUPPORT', tone: 'amber', kind: 'owner' },
      policies: { title: 'Policies', subtitle: 'DutySync privacy and user policy information.', eyebrow: 'POLICIES & PRIVACY', tone: 'lavender', kind: 'policies' },
      about: { title: 'About DutySync', subtitle: 'App version, role access, support, and product information.', eyebrow: 'APP INFORMATION', tone: 'blue', kind: 'about' },
      broadcastNotification: { title: 'Broadcast Notification', subtitle: 'Build, verify and send an exact recipient audience with confidence.', eyebrow: 'OWNER BROADCAST', tone: 'coral', kind: 'broadcast' },
      personnelFileControls: { title: 'Personnel File Controls', subtitle: 'Configure the existing Personnel File enforcement rules.', eyebrow: 'OWNER ENFORCEMENT', tone: 'sage', kind: 'personnel' },
    };
    return map[groupKey] || map.myProfile;
  }, [groupKey]);

  const detailTone = DETAIL_TONES[groupMeta.tone];
  const compactDetailHero = width < 370 || fontScale > 1.16;

  async function updateNotificationsEnabled(nextEnabled: boolean) {
    try {
      setSavingNotificationsSetting(true);
      if (!demo) await setDeviceEnabled(!!nextEnabled);
    } catch (error) {
      console.log('Notification setting save error:', error);
      Alert.alert('Could not update notifications', 'Please check your connection and try again.');
    } finally {
      setSavingNotificationsSetting(false);
    }
  }

  async function updateBiometricUnlock(nextEnabled: boolean) {
    const result = await biometric.setEnabled(nextEnabled);
    if (result.ok === false) Alert.alert('Secure app unlock', result.message);
  }

  async function testBiometricUnlock() {
    const result = await biometric.testUnlock();
    if (result.ok === false) {
      Alert.alert('Secure app unlock', result.message);
      return;
    }
    Alert.alert('Verified', 'Secure device authentication is working for DutySync on this device.');
  }

  function confirmPermanentAccountDeletion() {
    if (accountDeletionState === 'deleting' || accountDeletionInFlightRef.current) return;
    Alert.alert(
      'Permanently Delete Account?',
      'You will be signed out and will no longer be able to use this account. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Account', style: 'destructive', onPress: () => { void submitAccountDeletion(); } },
      ],
      { cancelable: true },
    );
  }

  function beginAccountDeletion() {
    if (session.isViewAsActive) {
      Alert.alert('View As', 'Exit View As before changing your account.');
      return;
    }
    if (accountDeletionState === 'deleting' || accountDeletionInFlightRef.current) return;
    if (demo) {
      Alert.alert('Demo account', 'Account deletion is unavailable in demo mode.');
      return;
    }
    Alert.alert(
      'Delete Account?',
      'This permanently deletes your DutySync account and account-related data. This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: confirmPermanentAccountDeletion },
      ],
      { cancelable: true },
    );
  }

  async function submitAccountDeletion() {
    if (accountDeletionInFlightRef.current) return accountDeletionInFlightRef.current;
    const deletionPromise = (async () => {
      setAccountDeletionState('deleting');
      let completed = false;
      try {
        await requestPermanentAccountDeletion();
        await session.completeAccountDeletionLocally();
        completed = true;
        navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
        Alert.alert('Account Deleted', 'Your DutySync account has been permanently deleted.');
      } catch (error) {
        if (isAccountDeletionAuthenticationError(error)) {
          await session.signOutSafely();
          completed = true;
          navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
          Alert.alert('Session expired', 'Please sign in again to manage your account.');
          return;
        }
        console.log('Account deletion error:', String((error as any)?.code || 'request_failed'));
        Alert.alert('Unable to delete account', 'Unable to delete the account right now. Please try again.');
      } finally {
        accountDeletionInFlightRef.current = null;
        if (!completed) setAccountDeletionState('idle');
      }
    })();
    accountDeletionInFlightRef.current = deletionPromise;
    return deletionPromise;
  }

  async function savePersonnelFileControls(nextPatch: Partial<typeof personnelFileControls>) {
    const previous = personnelFileControls;
    const next = {
      ...personnelFileControls,
      ...nextPatch,
      blockingCertificateKeys: {
        ...personnelFileControls.blockingCertificateKeys,
        ...(nextPatch.blockingCertificateKeys || {}),
      },
    };
    setPersonnelFileControls(next);

    try {
      setSavingPersonnelFileControls(true);
      const enforcementEnabled = !!(next.blockSwap || next.blockDaysOff);
      const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
      await callable({
        action: 'update_settings',
        patch: {
          enabled: true,
          employeeHomeCardEnabled: true,
          enforcement: {
            enabled: enforcementEnabled,
            blockSwap: !!next.blockSwap,
            blockDaysOff: !!next.blockDaysOff,
            blockBooking: !!next.blockBooking,
          },
          blockingCertificateKeys: next.blockingCertificateKeys,
        },
      });
    } catch (error) {
      console.log('Personnel file controls save error:', error);
      setPersonnelFileControls(previous);
      Alert.alert('Could not save Personnel File controls', 'Please check your connection and try again.');
    } finally {
      setSavingPersonnelFileControls(false);
    }
  }

  function confirmBroadcastSend() {
    if (!broadcastPreviewVerified || !broadcastPreview?.previewToken || broadcasting) return;
    Keyboard.dismiss();
    if (!broadcastPreviewIsFresh(broadcastPreview)) {
      invalidateBroadcastPreview();
      Alert.alert('Recipient Preview Expired', 'Verify recipients again before sending. DutySync will not send from an expired snapshot.');
      return;
    }
    const recipientCount = Number(broadcastPreview.eligibleCount || 0);
    if (!recipientCount) {
      Alert.alert('No eligible recipients', 'Verify a different audience before sending.');
      return;
    }
    const targetLabel = broadcastPreview.targetLabel || 'selected audience';
    Alert.alert(
      'Send Broadcast?',
      `${targetLabel} · ${recipientCount} verified recipient${recipientCount === 1 ? '' : 's'}\n\nDutySync will send to the exact verified recipient snapshot shown in this preview.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Send Broadcast', onPress: () => { void sendBroadcast(); } },
      ],
      { cancelable: true },
    );
  }

  async function sendBroadcast() {
    if (!ownerOnly || broadcasting || !broadcastPreviewVerified || !broadcastPreview?.previewToken) return;
    if (!broadcastPreviewIsFresh(broadcastPreview)) {
      invalidateBroadcastPreview();
      Alert.alert('Recipient Preview Expired', 'Verify recipients again before sending.');
      return;
    }
    const title = broadcastTitle.trim();
    const body = broadcastBody.trim();
    if (!title || !body) {
      Alert.alert('Missing details', 'Please enter both title and message.');
      return;
    }

    try {
      setBroadcasting(true);
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Please sign in again before sending a broadcast.');
      const idToken = await currentAuthUser.getIdToken(true);
      const callable = httpsCallable(cloudFunctions, 'sendBroadcastNotification');
      const response: any = await callable({
        title,
        body,
        idToken,
        targetScope: broadcastTargetScope,
        broadcastId,
        previewToken: broadcastPreview.previewToken,
      });
      const sentCount = Number(response?.data?.recipientCount || broadcastPreview.eligibleCount || 0);
      setBroadcastTitle('');
      setBroadcastBody('');
      setBroadcastAudienceKind('all');
      setBroadcastTargetScope('all');
      setSelectedBroadcastEmployees([]);
      setBroadcastEmployeeQuery('');
      setBroadcastEmployeeResults([]);
      setBroadcastPreview(null);
      setBroadcastPreviewVerified(false);
      setBroadcastId(createBroadcastId());
      Alert.alert('Broadcast Sent', `${sentCount} verified recipient${sentCount === 1 ? '' : 's'} received the broadcast workflow.`);
      navigation.goBack();
    } catch (error: any) {
      console.log('Broadcast send error:', error);
      const code = String(error?.code || '').toLowerCase();
      if (code.includes('failed-precondition') || code.includes('permission-denied')) {
        setBroadcastPreviewVerified(false);
        setBroadcastPreviewError('Recipient verification is no longer valid. Verify the audience again before sending.');
      }
      Alert.alert('Send failed', dataLoadErrorMessage(error, 'The broadcast could not be sent right now. Verify recipients again, then retry.'));
    } finally {
      setBroadcasting(false);
    }
  }


  function renderRowList(items: Array<{ key: string; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; badge?: string }>) {
    return (
      <PremiumCard style={s.actionListCard}>
        {items.map((item, index) => (
          <View key={item.key}>
            <GroupActionRow {...item} tone={detailTone.accent} />
            {index < items.length - 1 && <View style={s.divider} />}
          </View>
        ))}
      </PremiumCard>
    );
  }

  function renderGroupContent() {
    switch (groupKey) {
      case 'myProfile':
        return (
          <>
            <PremiumCard style={s.identityDetailCard}>
              <View style={s.identityDetailTop}>
                <View style={[s.identityBadge, { backgroundColor: detailTone.soft }]}>
                  <Ionicons name="id-card-outline" size={24} color={detailTone.accent} />
                </View>
                <View style={s.identityDetailCopy}>
                  <Text style={s.blockTitle}>{user?.fullName || user?.employeeName || 'DutySync User'}</Text>
                  <Text style={s.blockSubtitle}>{String(user?.role || 'employee').replace(/_/g, ' ')}</Text>
                </View>
              </View>
              <View style={s.detailFacts}>
                <FieldRow label="Employee ID" value={user?.employeeId || 'Not available'} />
                <FieldRow label="Line Manager" value={user?.lineManagerName || user?.lineManagerEmployeeId || 'Not available'} />
                <FieldRow label="App Version" value={`${Application.nativeApplicationVersion || 'App'} (${Application.nativeBuildVersion || 'Build'})`} />
              </View>
            </PremiumCard>

            {session.isViewAsActive ? (
              <View style={s.readOnlyAccountCard}>
                <Ionicons name="lock-closed-outline" size={20} color={appearanceColor(colors.purple, 'violet')} />
                <View style={s.readOnlyAccountCopy}>
                  <Text style={s.readOnlyAccountTitle}>Account actions stay with your real account</Text>
                  <Text style={s.readOnlyAccountText}>Account changes are unavailable in View As.</Text>
                </View>
              </View>
            ) : (
              <>
                <View style={s.subsectionHeading}>
                  <Text style={s.subsectionEyebrow}>ACCOUNT</Text>
                  <Text style={s.subsectionTitleLarge}>Danger zone</Text>
                </View>
                <PremiumCard style={s.dangerCard}>
                  <TouchableOpacity
                    testID="my-profile-delete-account"
                    style={[s.deleteAccountRow, accountDeletionState === 'deleting' && s.disabledRow]}
                    onPress={beginAccountDeletion}
                    disabled={accountDeletionState === 'deleting'}
                    activeOpacity={0.86}
                    accessibilityRole="button"
                    accessibilityLabel="Delete Account"
                    accessibilityHint="Permanently deletes your DutySync account after two confirmation steps"
                    accessibilityState={{ disabled: accountDeletionState === 'deleting', busy: accountDeletionState === 'deleting' }}
                  >
                    <View style={s.deleteAccountIcon}>
                      {accountDeletionState === 'deleting'
                        ? <ActivityIndicator color={appearanceColor(colors.red, 'danger')} />
                        : <Ionicons name="trash-outline" size={22} color={appearanceColor(colors.red, 'danger')} />}
                    </View>
                    <View style={s.deleteAccountCopy}>
                      <Text style={s.deleteAccountTitle}>{accountDeletionState === 'deleting' ? 'Deleting Account...' : 'Delete Account'}</Text>
                      <Text style={s.deleteAccountSubtitle}>Permanently delete your DutySync account and associated account data.</Text>
                    </View>
                    {accountDeletionState !== 'deleting' && <Ionicons name="chevron-forward" size={20} color={appearanceColor(colors.red, 'danger')} />}
                  </TouchableOpacity>
                </PremiumCard>
              </>
            )}
          </>
        );
      case 'notifications':
        if (session.isViewAsActive) {
          return (
            <PremiumCard style={s.surfaceCard}>
              <Text style={s.blockTitle}>Notifications on this device</Text>
              <Text style={s.blockSubtitle}>Available after exiting View As.</Text>
            </PremiumCard>
          );
        }
        const permissionDenied = currentDeviceState?.permissionStatus === 'denied';
        const deviceEnabled = currentDeviceState?.enabled === true;
        return (
          <PremiumCard style={s.surfaceCard}>
            {!currentDeviceState && !demo ? (
              <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginVertical: 18 }} />
            ) : (
              <>
                <Text style={s.blockTitle}>Notifications on this device</Text>
                <Text style={s.blockSubtitle}>{permissionDenied ? 'Permission denied' : deviceEnabled ? 'Enabled on this device' : 'Disabled on this device'}</Text>
                <View style={s.settingRow}>
                  <Text style={s.settingLabel}>Notifications on this device</Text>
                  <Switch
                    value={deviceEnabled}
                    onValueChange={updateNotificationsEnabled}
                    disabled={savingNotificationsSetting || demo || permissionDenied}
                    trackColor={{ false: '#D9DEE6', true: colors.sage }}
                    thumbColor="#fff"
                    accessibilityRole="switch"
                    accessibilityLabel="Notifications on this device"
                    accessibilityState={{ checked: deviceEnabled, disabled: savingNotificationsSetting || demo || permissionDenied }}
                  />
                </View>
                {permissionDenied && (
                  <TouchableOpacity style={s.secondaryBtn} onPress={() => Linking.openSettings()} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel="Open device notification settings">
                    <Text style={s.secondaryBtnText}>Open Settings</Text>
                  </TouchableOpacity>
                )}
                {!!demo && <Text style={s.helperText}>Demo mode does not save notification preferences.</Text>}
              </>
            )}
          </PremiumCard>
        );
      case 'security': {
        if (demo || session.isViewAsActive) {
          return <EmptyBox title="Security settings are unavailable in this mode." />;
        }
        const ready = biometric.availability.reason === 'ready';
        const availabilityText = ready
          ? biometric.availability.strongEnough && biometric.availability.deviceCredentialAvailable
            ? `${biometric.availability.label} is ready, with device credential fallback available.`
            : `${biometric.availability.label} is ready.`
          : biometric.availability.reason === 'not_enrolled'
            ? 'Set up Face ID, Touch ID, fingerprint, or a secure device passcode/PIN first.'
            : biometric.availability.reason === 'weak_only'
              ? 'Set up a secure device PIN, pattern, password, or a strong biometric method first.'
              : Platform.OS === 'web'
                ? 'Available on iPhone and Android.'
                : 'Secure device authentication is unavailable.';
        return (
          <PremiumCard style={s.surfaceCard}>
            <View style={s.securityHero}>
              <View style={s.securityIcon}>
                <Ionicons name="finger-print-outline" size={25} color={appearanceColor(colors.coral, 'accent')} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.blockTitle}>Secure App Unlock</Text>
                <Text style={s.blockSubtitle}>Use Face ID, Touch ID, fingerprint, or your device passcode/PIN when returning to DutySync.</Text>
              </View>
            </View>
            <View style={s.settingRow}>
              <View style={s.securitySettingCopy}>
                <Text style={s.settingLabel}>Secure app unlock</Text>
                <Text style={s.securityStatus}>
                  {biometric.enabled
                    ? biometric.availability.strongEnough && biometric.availability.deviceCredentialAvailable
                      ? `On · ${biometric.availability.label} + device credential fallback`
                      : `On · ${biometric.availability.label}`
                    : availabilityText}
                </Text>
              </View>
              <Switch
                value={biometric.enabled}
                onValueChange={(value) => { void updateBiometricUnlock(value); }}
                disabled={!biometric.hydrated || biometric.busy || (!ready && !biometric.enabled)}
                trackColor={{ false: '#D9DEE6', true: colors.sage }}
                thumbColor="#fff"
                accessibilityRole="switch"
                accessibilityLabel="Secure app unlock"
                accessibilityState={{ checked: biometric.enabled, disabled: !biometric.hydrated || biometric.busy || (!ready && !biometric.enabled) }}
              />
            </View>
            {biometric.enabled && (
              <TouchableOpacity
                style={s.secondaryBtn}
                onPress={() => { void testBiometricUnlock(); }}
                activeOpacity={0.86}
                disabled={biometric.busy}
              >
                <Text style={s.secondaryBtnText}>{biometric.busy ? 'Verifying...' : 'Test secure unlock'}</Text>
              </TouchableOpacity>
            )}
            <Text style={s.helperText}>Authentication stays with iOS or Android. DutySync never receives your biometric, PIN, pattern, password, or device passcode.</Text>
          </PremiumCard>
        );
      }
      case 'communicationDirectory':
        return renderRowList([
          ...(canViewStaffAndOrienteeDirectories ? [
            {
              key: 'staff-directory',
              title: 'Staff Directory',
              subtitle: 'Search staff contact and work profile details.',
              icon: 'people-circle-outline' as keyof typeof Ionicons.glyphMap,
              onPress: () => navigation.navigate('StaffDirectory', { user }),
            },
          ] : []),
          ...(canViewOrienteeDirectoryEntry ? [
            {
              key: 'orientee-directory',
              title: 'Orientee Directory',
              subtitle: 'Search training profiles and manage Assigned Educator ownership.',
              icon: 'school-outline' as keyof typeof Ionicons.glyphMap,
              onPress: () => navigation.navigate('OrienteeDirectory', { user }),
            },
          ] : []),
          {
            key: 'rca-directory',
            title: 'RCA Directory',
            subtitle: 'Phones and contacts across RCA.',
            icon: 'call-outline',
            onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'rcaDirectory' }),
          },
          {
            key: 'leave-communication',
            title: 'Leave Communication',
            subtitle: 'Who to contact during and after working hours.',
            icon: 'chatbubbles-outline',
            onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'leaveCommunication' }),
          },
        ]);
      case 'myTools':
        return renderRowList([
          {
            key: 'helpful-tools',
            title: 'Helpful Tools',
            subtitle: 'Open calculators and quick utility tools.',
            icon: 'construct-outline',
            onPress: () => navigation.navigate('HelpfulTools', { user }),
          },
          {
            key: 'app-tour',
            title: 'App Tour',
            subtitle: 'Replay the DutySync introduction screens.',
            icon: 'play-circle-outline',
            onPress: () => navigation.navigate('Onboarding', { user }),
          },
        ]);
      case 'management':
        if (!canViewManagement) return <EmptyBox title="Access restricted" subtitle="This section is available to Line Manager, Operation, and Owner roles." />;
        return renderRowList([
          ...(ownerOrOperation || canViewStaffPersonnelFiles(user?.role) ? [{
            key: 'employee-management',
            title: 'Employee Management',
            subtitle: 'Manage employees and access active staff tools.',
            icon: 'people-outline' as const,
            onPress: () => navigation.navigate('EmployeeManagement', { user }),
          }] : []),
          ...(ownerOrOperation || canViewStaffPersonnelFiles(user?.role) ? [{
            key: 'staff-schedule-lookup',
            title: 'Staff Schedule Lookup',
            subtitle: 'Search and review employee schedule details.',
            icon: 'calendar-outline' as const,
            onPress: () => navigation.navigate('StaffScheduleLookup', { user }),
          },
          {
            key: 'staff-personnel-files',
            title: 'Staff Personnel Files',
            subtitle: 'Search and view employee Personnel File status.',
            icon: 'folder-open-outline' as const,
            onPress: () => navigation.navigate('StaffPersonnelFileLookupScreen', { user }),
          }] : []),
        ]);
      case 'notificationHealth':
        if (!ownerOrOperation) return <EmptyBox title="Access restricted" subtitle="Notification Health is available to Operation and Owner roles." />;
        return <NotificationHealthPanel />;
      case 'operation':
        if (!ownerOrOperation) return <EmptyBox title="Access restricted" subtitle="This section is available to Operation and Owner roles." />;
        return (
          <>
            {renderRowList([
              {
                key: 'operations-portal',
                title: 'Operational Portal',
                subtitle: 'Open the desktop-style operational workspace.',
                icon: 'desktop-outline',
                onPress: () => navigation.navigate('OperationsPortal', { module: 'dashboard' }),
              },
              {
                key: 'upload-schedule',
                title: 'Upload Schedule',
                subtitle: 'Import schedule files manually.',
                icon: 'cloud-upload-outline',
                onPress: () => setRosterModal(true),
              },
              {
                key: 'respiratory-equipment',
                title: 'Respiratory Equipment',
                subtitle: 'Manage devices, lists, and equipment imports.',
                icon: 'barcode-outline',
                onPress: () => navigation.navigate('RespiratoryEquipmentAdmin', { user }),
              },
              {
                key: 'notification-health',
                title: 'Notification Health',
                subtitle: 'See denied permissions, device readiness, and on-duty delivery risk.',
                icon: 'pulse-outline',
                onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'notificationHealth', user }),
              },
              {
                key: 'coverage-settings',
                title: 'Coverage Settings',
                subtitle: 'Manage ideal hours and minimum coverage.',
                icon: 'options-outline',
                onPress: () => navigation.navigate('IdealSettings', { user }),
              },
              {
                key: 'request-settings',
                title: 'Request Settings',
                subtitle: 'Control request submission windows and rules.',
                icon: 'settings-outline',
                onPress: () => navigation.navigate('RequestSettings', { user }),
              },
            ])}
            <RosterImport visible={rosterModal} user={user} onClose={() => setRosterModal(false)} />
          </>
        );
      case 'owner':
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        return (
          <>
            <View style={{ marginBottom: 18, padding: 16, backgroundColor: '#FFF9F2', borderRadius: 18, borderWidth: 1, borderColor: '#F5E6D0' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Ionicons name="toggle-outline" size={18} color="#B9443A" />
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '900' }}>التحكم بالاستهلاك</Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F0E0CC' }}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>تعليق رفع الجداول</Text>
                  <Text style={{ color: '#5F6B7C', fontSize: 12, fontWeight: '600', marginTop: 2 }}>من {featureGates.scheduleUploadWindowStart} إلى {featureGates.scheduleUploadWindowEnd}</Text>
                </View>
                <Switch
                  value={featureGates.scheduleUploadWindowEnabled}
                  onValueChange={(v) => saveFeatureGates({ scheduleUploadWindowEnabled: v })}
                  trackColor={{ false: '#D1D5DB', true: '#F97316' }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F0E0CC' }}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>Smart Swap</Text>
                  <Text style={{ color: '#5F6B7C', fontSize: 12, fontWeight: '600', marginTop: 2 }}>البحث الذكي عن بدائل المناوبات</Text>
                </View>
                <Switch
                  value={featureGates.smartSwapEnabled}
                  onValueChange={(v) => saveFeatureGates({ smartSwapEnabled: v })}
                  trackColor={{ false: '#D1D5DB', true: '#10B981' }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12 }}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }}>تقليل تحديث الداشبورد</Text>
                  <Text style={{ color: '#5F6B7C', fontSize: 12, fontWeight: '600', marginTop: 2 }}>يتحدث كل ٣ ساعات بدل اللحظي</Text>
                </View>
                <Switch
                  value={featureGates.dashboardThrottleEnabled}
                  onValueChange={(v) => saveFeatureGates({ dashboardThrottleEnabled: v })}
                  trackColor={{ false: '#D1D5DB', true: '#F97316' }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>
            {renderRowList([
          {
            key: 'executive-showcase',
            title: 'Executive Showcase',
            subtitle: 'Assign a separate employee account a 30-minute Executive Showcase preview.',
            icon: 'sparkles-outline',
            onPress: () => navigation.navigate('ExecutiveShowcaseControl'),
          },
          {
            key: 'app-control',
            title: 'App Control',
            subtitle: 'Manage releases, maintenance, and announcements.',
            icon: 'options-outline',
            onPress: () => navigation.navigate('AppControl'),
          },
          {
            key: 'broadcast',
            title: 'Broadcast Notification',
            subtitle: 'Send one title and body to a selected employee group.',
            icon: 'megaphone-outline',
            onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'broadcastNotification', user }),
          },
          {
            key: 'access-requests',
            title: 'Access Requests',
            subtitle: 'Review account requests waiting for approval.',
            icon: 'person-add-outline',
            onPress: () => navigation.navigate('AccessRequests', { user }),
          },
          {
            key: 'reset-password',
            title: 'Reset Employee Password',
            subtitle: 'Issue a temporary password for one employee.',
            icon: 'key-outline',
            onPress: () => navigation.navigate('OwnerPasswordReset', { user }),
          },
          ...(primaryOwner ? [{
            key: 'technical-support',
            title: 'Technical Support',
            subtitle: 'Review new support requests and close resolved issues.',
            icon: 'help-buoy-outline' as keyof typeof Ionicons.glyphMap,
            badge: technicalSupportInProcessCount > 0 ? String(technicalSupportInProcessCount) : undefined,
            onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'technicalSupportAdmin', user }),
          }] : []),
          {
            key: 'personnel-controls',
            title: 'Personnel File Controls',
            subtitle: 'Choose what blocks Swap and Days Off.',
            icon: 'shield-checkmark-outline',
            onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'personnelFileControls', user }),
          },
        ])}
          </>
        );
      case 'contactUs':
        if (demo || session.isViewAsActive || session.isShowcaseActive) return <EmptyBox title="Support is unavailable in this mode." />;
        return <TechnicalSupportPanel mode="requester" initialRequestId={String(route?.params?.requestId || '')} />;
      case 'technicalSupportAdmin':
        if (!primaryOwner || demo || session.isViewAsActive || session.isShowcaseActive) return <EmptyBox title="Access restricted" subtitle="This section is available to the primary Owner only." />;
        return <TechnicalSupportPanel mode="owner" initialRequestId={String(route?.params?.requestId || '')} />;
      case 'policies':
        return renderRowList([
          {
            key: 'privacy-policy',
            title: 'Privacy Policy',
            subtitle: 'Open the DutySync Privacy Policy.',
            icon: 'lock-closed-outline',
            onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),
          },
          {
            key: 'user-policy',
            title: 'User Policy',
            subtitle: 'Open the DutySync User Policy.',
            icon: 'document-text-outline',
            onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),
          },
        ]);
      case 'about':
        return (
          <>
            <PremiumCard style={s.surfaceCard}>
              <FieldRow label="App" value="DutySync" />
              <FieldRow label="Version" value={`${Application.nativeApplicationVersion || 'App'} (${Application.nativeBuildVersion || 'Build'})`} />
              <FieldRow label="Role Access" value={canUseDashboard(user?.role) ? 'Dashboard enabled' : 'Standard employee access'} />
            </PremiumCard>
            {renderRowList([
              {
                key: 'about-resource',
                title: 'About DutySync',
                subtitle: 'Support contact and product details.',
                icon: 'information-circle-outline',
                onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'about' }),
              },
            ])}
          </>
        );
      case 'broadcastNotification': {
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        const audienceColumns = width >= 760 && fontScale <= 1.08 ? 3 : width >= 390 && fontScale <= 1.16 ? 2 : 1;
        const audienceTileWidth: '31.7%' | '48.5%' | '100%' = audienceColumns === 3 ? '31.7%' : audienceColumns === 2 ? '48.5%' : '100%';
        const audienceOptions: Array<{ kind: BroadcastAudienceKind; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap; tone: string; soft: string }> = [
          { kind: 'all', title: 'All Eligible', subtitle: 'Everyone currently eligible for DutySync notifications.', icon: 'people-outline', tone: '#4E79BD', soft: '#EEF5FF' },
          { kind: 'specific_employee', title: 'Specific Employees', subtitle: 'Add one or more Staff or Orientees.', icon: 'person-add-outline', tone: '#6651C7', soft: '#F4F0FF' },
          { kind: 'on_duty_now', title: 'On Duty Now', subtitle: 'Current effective DutySync shift.', icon: 'radio-outline', tone: '#C65B4E', soft: '#FFF0EB' },
          { kind: 'next_shift', title: 'Next Shift', subtitle: 'Next effective DutySync shift.', icon: 'time-outline', tone: '#7B63CC', soft: '#F3F0FF' },
          { kind: 'operational_group', title: 'Operational Group', subtitle: 'Target CC, GC or ER on the current or next shift.', icon: 'grid-outline', tone: '#2B7655', soft: '#EDF8F1' },
          { kind: 'role_group', title: 'Role Group', subtitle: 'Supervisors, Line Managers or Operation.', icon: 'git-network-outline', tone: '#A96E17', soft: '#FFF6E5' },
        ];
        const previewRows = Array.isArray(broadcastPreview?.recipientPreview) ? broadcastPreview!.recipientPreview! : [];
        const contextLabel = broadcastPreview?.context?.serviceDate
          ? `${broadcastPreview.context.shift === 'night' ? 'Night' : 'Day'} · ${broadcastPreview.context.serviceDate}`
          : '';
        const canVerifyAudience = broadcastAudience.kind !== 'specific_employee' || selectedBroadcastEmployees.length > 0;
        return (
          <>
            <View style={s.broadcastSteps}>
              {[
                { n: '1', label: 'Message', active: true },
                { n: '2', label: 'Audience', active: true },
                { n: '3', label: 'Verify', active: broadcastPreviewVerified },
              ].map((step, index) => (
                <React.Fragment key={step.n}>
                  <View style={s.broadcastStepItem}>
                    <View style={[s.broadcastStepDot, step.active && s.broadcastStepDotActive]}><Text style={[s.broadcastStepNumber, step.active && s.broadcastStepNumberActive]}>{step.n}</Text></View>
                    <Text style={[s.broadcastStepLabel, step.active && s.broadcastStepLabelActive]}>{step.label}</Text>
                  </View>
                  {index < 2 && <View style={[s.broadcastStepLine, index === 0 && s.broadcastStepLineActive]} />}
                </React.Fragment>
              ))}
            </View>

            <PremiumCard style={s.composerCard}>
              <View style={s.composerHeader}>
                <View style={[s.composerIcon, { backgroundColor: detailTone.soft }]}>
                  <Ionicons name="create-outline" size={22} color={detailTone.accent} />
                </View>
                <View style={s.composerCopy}>
                  <Text style={s.blockTitle}>Compose message</Text>
                  <Text style={s.blockSubtitle}>Message and audience are locked together when recipients are verified.</Text>
                </View>
              </View>
              <Text style={s.fieldLabel}>Title</Text>
              <TextInput
                value={broadcastTitle}
                onChangeText={updateBroadcastTitle}
                placeholder="Broadcast title"
                placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                style={s.input}
                maxLength={120}
                accessibilityLabel="Broadcast title"
              />
              <Text style={s.fieldLabel}>Message</Text>
              <TextInput
                value={broadcastBody}
                onChangeText={updateBroadcastBody}
                placeholder="Write the message employees should receive"
                placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                multiline
                maxLength={1000}
                style={[s.input, s.textarea]}
                accessibilityLabel="Broadcast message"
              />
              <View style={s.characterRow}>
                <Text style={s.characterText}>{broadcastTitle.length}/120 title</Text>
                <Text style={s.characterText}>{broadcastBody.length}/1000 message</Text>
              </View>
            </PremiumCard>

            <PremiumCard style={s.audienceCard}>
              <View style={s.audienceHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={s.subsectionEyebrow}>RECIPIENT BUILDER</Text>
                  <Text style={s.subsectionTitleLarge}>Who should receive this?</Text>
                  <Text style={s.audienceIntro}>Choose one verified audience. Operational audiences use the current DutySync roster plus active Event and confirmed leave impacts.</Text>
                </View>
                <View style={[s.verifiedBadge, broadcastPreviewVerified && s.verifiedBadgeActive]}>
                  <Ionicons name={broadcastPreviewVerified ? 'checkmark-circle' : 'shield-outline'} size={15} color={broadcastPreviewVerified ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.mutedText, 'secondary')} />
                  <Text style={[s.verifiedBadgeText, broadcastPreviewVerified && { color: appearanceColor(colors.sage, 'success') }]}>
                    {broadcastPreviewVerified ? 'Verified' : 'Preview required'}
                  </Text>
                </View>
              </View>

              <View style={s.audienceGrid}>
                {audienceOptions.map((item) => {
                  const selected = broadcastAudienceKind === item.kind;
                  return (
                    <TouchableOpacity
                      key={item.kind}
                      style={[
                        s.audienceTile,
                        { width: audienceTileWidth, backgroundColor: appearance.color(selected ? item.soft : '#FAFBFC', selected ? 'selection' : 'surface'), borderColor: appearance.color(selected ? `${item.tone}55` : '#E5E9EE', selected ? 'focus' : 'border') },
                        selected && s.audienceTileSelected,
                      ]}
                      onPress={() => selectBroadcastAudienceKind(item.kind)}
                      activeOpacity={0.88}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Broadcast audience ${item.title}`}
                    >
                      <View style={[s.audienceTileIcon, { backgroundColor: appearance.color(item.soft, 'elevated') }]}>
                        <Ionicons name={item.icon} size={21} color={appearance.color(item.tone, item.kind === 'all' ? 'info' : item.kind === 'specific_employee' || item.kind === 'next_shift' ? 'violet' : item.kind === 'operational_group' ? 'success' : item.kind === 'role_group' ? 'warning' : 'accent')} />
                      </View>
                      <Text style={s.audienceTileTitle}>{item.title}</Text>
                      <Text style={s.audienceTileSubtitle}>{item.subtitle}</Text>
                      <View style={[s.audienceSelectionMark, selected && { backgroundColor: appearance.color(item.tone, 'selection'), borderColor: appearance.color(item.tone, 'focus') }]}>
                        {selected && <Ionicons name="checkmark" size={13} color="#fff" />}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {broadcastAudienceKind === 'specific_employee' && (
                <View style={s.audienceConfigurator}>
                  <View style={s.configuratorHeading}>
                    <View style={s.configuratorIcon}><Ionicons name="people-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.configuratorTitle}>Select employees</Text>
                      <Text style={s.configuratorSubtitle}>Search and add recipients.</Text>
                    </View>
                  </View>

                  <View style={s.employeeSearchRow}>
                    <TextInput
                      ref={broadcastEmployeeSearchInputRef}
                      value={broadcastEmployeeQuery}
                      onChangeText={(value) => { setBroadcastEmployeeQuery(value); setBroadcastEmployeeSearchError(''); setBroadcastEmployeeResults([]); }}
                      onSubmitEditing={() => { void searchBroadcastEmployeeDirectory(); }}
                      returnKeyType="search"
                      blurOnSubmit={false}
                      placeholder="Name, employee ID, email, department"
                      placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={s.employeeSearchInput}
                      accessibilityLabel="Search employees for broadcast"
                    />
                    <TouchableOpacity
                      style={[s.employeeSearchBtn, searchingBroadcastEmployees && s.primaryBtnDisabled]}
                      onPress={() => { void searchBroadcastEmployeeDirectory(); }}
                      disabled={searchingBroadcastEmployees}
                      accessibilityRole="button"
                      accessibilityLabel="Search employee directory"
                    >
                      {searchingBroadcastEmployees ? <ActivityIndicator color="#fff" /> : <Ionicons name="search" size={19} color="#fff" />}
                    </TouchableOpacity>
                  </View>

                  {!!selectedBroadcastEmployees.length && (
                    <View style={s.selectedEmployeesBlock}>
                      <View style={s.selectedEmployeesHeader}>
                        <Text style={s.selectedEmployeesCount}>{selectedBroadcastEmployees.length} selected</Text>
                        {selectedBroadcastEmployees.length > 1 && (
                          <TouchableOpacity onPress={clearBroadcastEmployees} hitSlop={TAP_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Clear selected employees">
                            <Text style={s.clearEmployeesText}>Clear</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.selectedEmployeesRow}>
                        {selectedBroadcastEmployees.map((employee) => (
                          <View key={broadcastEmployeeSelectionKey(employee)} style={s.selectedEmployeeChip}>
                            <View style={s.selectedEmployeeChipAvatar}><Text style={s.selectedEmployeeChipAvatarText}>{getInitials(employee.employeeName || employee.employeeId)}</Text></View>
                            <View style={s.selectedEmployeeChipCopy}>
                              <Text style={s.selectedEmployeeChipName} numberOfLines={1}>{employee.employeeName || 'Employee'}</Text>
                              <Text style={s.selectedEmployeeChipMeta} numberOfLines={1}>{employee.employeeId || 'No ID'}</Text>
                            </View>
                            <TouchableOpacity onPress={() => removeBroadcastEmployee(employee)} hitSlop={TAP_HIT_SLOP} accessibilityRole="button" accessibilityLabel={`Remove ${employee.employeeName || employee.employeeId}`}>
                              <Ionicons name="close-circle" size={20} color={appearanceColor("#6651C7", 'violet')} />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </ScrollView>
                    </View>
                  )}

                  {!!broadcastEmployeeSearchError && <Text style={s.previewError}>{broadcastEmployeeSearchError}</Text>}
                  {!!broadcastEmployeeResults.length && (
                    <View style={s.employeeResults}>
                      {broadcastEmployeeResults.slice(0, 12).map((candidate) => {
                        const unavailable = candidate.accessAllowed === false;
                        const alreadySelected = selectedBroadcastEmployees.some((employee) => broadcastEmployeeSelectionKey(employee) === broadcastEmployeeSelectionKey(candidate) || (!!candidate.employeeId && employee.employeeId === candidate.employeeId));
                        const disabled = unavailable || alreadySelected;
                        return (
                          <TouchableOpacity
                            key={`${candidate.employeeDocumentId}:${candidate.employeeId}`}
                            style={[s.employeeResultRow, disabled && s.employeeResultRowDisabled]}
                            onPress={() => { if (!disabled) selectBroadcastEmployee(candidate); }}
                            disabled={disabled}
                            activeOpacity={0.86}
                            accessibilityRole="button"
                            accessibilityState={{ disabled }}
                            accessibilityLabel={`${candidate.employeeName}, ${candidate.employeeId}, ${unavailable ? 'unavailable' : alreadySelected ? 'already selected' : 'add employee'}`}
                          >
                            <View style={[s.employeeResultAvatar, disabled && { backgroundColor: appearanceColor('#F1F2F4', 'disabledSurface') }]}><Text style={[s.employeeResultAvatarText, disabled && { color: appearanceColor(colors.mutedText, 'secondary') }]}>{getInitials(candidate.employeeName || candidate.employeeId)}</Text></View>
                            <View style={s.recipientCopy}>
                              <Text style={s.recipientName}>{candidate.employeeName || 'Employee'}</Text>
                              <Text style={s.recipientMeta}>{candidate.employeeId || 'No employee ID'} · {String(candidate.role || 'employee').replace(/_/g, ' ')}</Text>
                              <Text style={s.recipientSubMeta}>{candidate.sourceLabel || 'Employee'}{candidate.department ? ` · ${candidate.department}` : ''}</Text>
                            </View>
                            <View style={[s.employeeStatusChip, disabled ? s.employeeStatusChipMuted : s.employeeStatusChipReady]}>
                              <Ionicons name={unavailable ? 'lock-closed-outline' : alreadySelected ? 'checkmark-circle' : 'add-circle-outline'} size={13} color={disabled ? appearanceColor('#7A8088', 'disabledText') : appearanceColor('#2B7655', 'success')} />
                              <Text style={[s.employeeStatusText, disabled ? { color: appearanceColor('#7A8088', 'disabledText') } : { color: appearanceColor('#2B7655', 'success') }]}>{unavailable ? 'Unavailable' : alreadySelected ? 'Added' : 'Add'}</Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                      {broadcastEmployeeResults.length > 12 && <Text style={s.resultsMoreText}>+{broadcastEmployeeResults.length - 12} more matches</Text>}
                    </View>
                  )}
                </View>
              )}


              {(broadcastAudienceKind === 'on_duty_now' || broadcastAudienceKind === 'next_shift') && (
                <View style={s.audienceConfigurator}>
                  <Text style={s.configuratorTitle}>Recipient scope</Text>
                  <View style={s.segmentRow}>
                    {([
                      { key: false, label: 'Staff only' },
                      { key: true, label: 'Staff + Orientees' },
                    ] as const).map((item) => {
                      const selected = broadcastIncludeOrientees === item.key;
                      return (
                        <TouchableOpacity
                          key={String(item.key)}
                          style={[s.segmentChip, s.segmentChipWide, selected && s.segmentChipActive]}
                          onPress={() => selectBroadcastOrienteeScope(item.key)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={item.label}
                        >
                          <Ionicons name={item.key ? 'people-outline' : 'person-outline'} size={16} color={selected ? '#fff' : appearanceColor(colors.navy, 'text')} />
                          <Text style={[s.segmentChipText, selected && s.segmentChipTextActive]}>{item.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {broadcastAudienceKind === 'operational_group' && (
                <View style={s.audienceConfigurator}>
                  <Text style={s.configuratorTitle}>Operational group</Text>
                  <Text style={s.configuratorSubtitle}>ER includes its operational D40–D45 / D50 assignments under the existing DutySync code model.</Text>
                  <View style={s.segmentRow}>
                    {(['cc', 'gc', 'er'] as BroadcastOperationalGroup[]).map((group) => {
                      const selected = broadcastOperationalGroup === group;
                      return (
                        <TouchableOpacity key={group} style={[s.segmentChip, selected && s.segmentChipActive]} onPress={() => selectBroadcastOperationalGroup(group)} accessibilityRole="button" accessibilityState={{ selected }}>
                          <Text style={[s.segmentChipText, selected && s.segmentChipTextActive]}>{group.toUpperCase()}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={[s.fieldLabel, { marginTop: 12 }]}>Shift window</Text>
                  <View style={s.segmentRow}>
                    {([
                      { key: 'current' as const, label: 'On Duty Now', icon: 'radio-outline' as const },
                      { key: 'next' as const, label: 'Next Shift', icon: 'time-outline' as const },
                    ]).map((item) => {
                      const selected = broadcastOperationalSlot === item.key;
                      return (
                        <TouchableOpacity key={item.key} style={[s.segmentChip, s.segmentChipWide, selected && s.segmentChipActive]} onPress={() => selectBroadcastOperationalSlot(item.key)} accessibilityRole="button" accessibilityState={{ selected }}>
                          <Ionicons name={item.icon} size={16} color={selected ? '#fff' : appearanceColor(colors.navy, 'text')} />
                          <Text style={[s.segmentChipText, selected && s.segmentChipTextActive]}>{item.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {broadcastAudienceKind === 'role_group' && (
                <View style={s.audienceConfigurator}>
                  <Text style={s.configuratorTitle}>Role group</Text>
                  <Text style={s.configuratorSubtitle}>The existing Supervisor, Line Manager and Operation broadcast scopes remain supported.</Text>
                  <View style={s.segmentRow}>
                    {([
                      { key: 'supervisor' as const, label: 'Supervisors' },
                      { key: 'line_manager' as const, label: 'Line Managers' },
                      { key: 'operation' as const, label: 'Operation' },
                    ]).map((item) => {
                      const selected = broadcastRoleGroup === item.key;
                      return (
                        <TouchableOpacity key={item.key} style={[s.segmentChip, selected && s.segmentChipActive]} onPress={() => selectBroadcastRoleGroup(item.key)} accessibilityRole="button" accessibilityState={{ selected }}>
                          <Text style={[s.segmentChipText, selected && s.segmentChipTextActive]}>{item.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={s.audienceConfigurator}>
                <Text style={s.configuratorTitle}>Delivery</Text>
                <View style={s.segmentRow}>
                  {([{ key: 'now' as const, label: 'Send now', icon: 'send-outline' as const }, { key: 'schedule' as const, label: 'Schedule', icon: 'calendar-outline' as const }]).map((item) => {
                    const selected = broadcastDeliveryMode === item.key;
                    return <TouchableOpacity key={item.key} style={[s.segmentChip, s.segmentChipWide, selected && s.segmentChipActive]} onPress={() => { setBroadcastDeliveryMode(item.key); invalidateBroadcastPreview(); }} accessibilityRole="button" accessibilityState={{ selected }}>
                      <Ionicons name={item.icon} size={16} color={selected ? '#fff' : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentChipText, selected && s.segmentChipTextActive]}>{item.label}</Text>
                    </TouchableOpacity>;
                  })}
                </View>
                {broadcastDeliveryMode === 'schedule' && (
                  <View style={s.scheduleTimeRow}>
                    <TouchableOpacity style={s.scheduleTimeBtn} onPress={() => setBroadcastSchedulePicker('date')} accessibilityRole="button"><Ionicons name="calendar-outline" size={17} color={appearanceColor(colors.navy, 'text')} /><Text style={s.scheduleTimeText}>{broadcastScheduleAt.toLocaleDateString()}</Text></TouchableOpacity>
                    <TouchableOpacity style={s.scheduleTimeBtn} onPress={() => setBroadcastSchedulePicker('time')} accessibilityRole="button"><Ionicons name="time-outline" size={17} color={appearanceColor(colors.navy, 'text')} /><Text style={s.scheduleTimeText}>{broadcastScheduleAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text></TouchableOpacity>
                    {broadcastSchedulePicker && <DateTimePicker value={broadcastScheduleAt} mode={broadcastSchedulePicker} minimumDate={new Date()} onChange={(_, date) => { setBroadcastSchedulePicker(null); if (date) setBroadcastScheduleAt(date); }} />}
                  </View>
                )}
              </View>

              {broadcastDeliveryMode === 'schedule' ? (
                <TouchableOpacity style={[s.verifyBtn, (!canVerifyAudience || savingScheduledBroadcast || !broadcastTitle.trim() || !broadcastBody.trim()) && s.verifyBtnDisabled]} onPress={() => { void saveScheduledBroadcast(); }} disabled={!canVerifyAudience || savingScheduledBroadcast || !broadcastTitle.trim() || !broadcastBody.trim()} accessibilityRole="button">
                  {savingScheduledBroadcast ? <ActivityIndicator color="#fff" /> : <Ionicons name="calendar-outline" size={19} color="#fff" />}
                  <Text style={s.verifyBtnText}>{savingScheduledBroadcast ? 'Scheduling...' : editingScheduledBroadcastId ? 'Update Schedule' : 'Schedule Broadcast'}</Text>
                </TouchableOpacity>
              ) : (
              <TouchableOpacity
                style={[s.verifyBtn, (!canVerifyAudience || loadingBroadcastPreview || !broadcastTitle.trim() || !broadcastBody.trim()) && s.verifyBtnDisabled]}
                onPress={() => { void verifyBroadcastRecipients(); }}
                disabled={!canVerifyAudience || loadingBroadcastPreview || !broadcastTitle.trim() || !broadcastBody.trim()}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Verify broadcast recipients"
                accessibilityState={{ disabled: !canVerifyAudience || loadingBroadcastPreview || !broadcastTitle.trim() || !broadcastBody.trim(), busy: loadingBroadcastPreview }}
              >
                {loadingBroadcastPreview ? <ActivityIndicator color="#fff" /> : <Ionicons name="shield-checkmark-outline" size={19} color="#fff" />}
                <Text style={s.verifyBtnText}>{loadingBroadcastPreview ? 'Verifying recipients...' : 'Verify Recipients'}</Text>
              </TouchableOpacity>
              )}
              {!!broadcastPreviewError && broadcastDeliveryMode === 'now' && <Text style={s.previewError}>{broadcastPreviewError}</Text>}
            </PremiumCard>

            {!!scheduledBroadcasts.length && (
              <PremiumCard style={s.previewCardV2}>
                <View style={s.previewVerifiedHeader}><View><Text style={s.previewKicker}>SCHEDULED</Text><Text style={s.previewTitleV2}>Scheduled broadcasts</Text></View>{loadingScheduledBroadcasts && <ActivityIndicator color={appearanceColor(colors.navy, 'text')} />}</View>
                {scheduledBroadcasts.filter((item) => ['scheduled', 'processing', 'failed'].includes(item.status)).map((item) => (
                  <View key={item.id} style={s.scheduledRow}>
                    <View style={s.recipientCopy}><Text style={s.recipientName}>{item.title}</Text><Text style={s.recipientMeta}>{new Date(item.scheduledAtMs).toLocaleString()} · {item.targetLabel}</Text>{item.status === 'failed' && <Text style={s.previewError}>Failed · {item.failureReason || 'Retry by editing'}</Text>}</View>
                    <View style={s.scheduledActions}>
                      {item.status !== 'processing' && <TouchableOpacity onPress={() => editScheduledBroadcast(item)} hitSlop={TAP_HIT_SLOP}><Ionicons name="create-outline" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>}
                      <TouchableOpacity onPress={() => duplicateScheduledBroadcast(item)} hitSlop={TAP_HIT_SLOP}><Ionicons name="copy-outline" size={19} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
                      {item.status !== 'processing' && <TouchableOpacity onPress={() => { Alert.alert('Cancel scheduled broadcast?', item.title, [{ text: 'Keep', style: 'cancel' }, { text: 'Cancel Broadcast', style: 'destructive', onPress: () => { void cancelScheduledBroadcast(item); } }]); }} hitSlop={TAP_HIT_SLOP}><Ionicons name="close-circle-outline" size={20} color={appearanceColor("#C65B4E", 'accent')} /></TouchableOpacity>}
                    </View>
                  </View>
                ))}
              </PremiumCard>
            )}

            {broadcastPreview && (
              <PremiumCard style={broadcastPreviewVerified ? { ...s.previewCardV2, ...s.previewCardVerified } : s.previewCardV2}>
                <View style={s.previewVerifiedHeader}>
                  <View style={[s.previewShield, broadcastPreviewVerified && s.previewShieldVerified]}>
                    <Ionicons name={broadcastPreviewVerified ? 'checkmark-circle' : 'shield-outline'} size={24} color={broadcastPreviewVerified ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.navy, 'text')} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.previewKicker}>{broadcastPreviewVerified ? 'VERIFIED RECIPIENT SNAPSHOT' : 'RECIPIENT PREVIEW'}</Text>
                    <Text style={s.previewTitleV2}>{broadcastPreview.targetLabel || 'Selected Audience'}</Text>
                    {!!contextLabel && <Text style={s.previewContext}>{contextLabel} · Asia/Riyadh operational window</Text>}
                  </View>
                </View>

                <View style={s.previewStatGrid}>
                  <View style={s.previewStatReady}>
                    <Text style={s.previewStatValueReady}>{broadcastPreview.eligibleCount}</Text>
                    <Text style={s.previewStatLabel}>verified recipients</Text>
                  </View>
                  <View style={s.previewStatNeutral}>
                    <Text style={s.previewStatValue}>{broadcastPreview.excludedCount}</Text>
                    <Text style={s.previewStatLabel}>excluded</Text>
                  </View>
                </View>

                {!!previewRows.length && (
                  <View style={s.recipientPreviewList}>
                    <Text style={s.recipientPreviewTitle}>Recipient preview</Text>
                    {previewRows.slice(0, 8).map((recipient, index) => (
                      <View key={`${recipient.employeeId}:${index}`} style={s.recipientPreviewRow}>
                        <View style={s.recipientAvatar}><Text style={s.recipientAvatarText}>{getInitials(recipient.employeeName || recipient.employeeId)}</Text></View>
                        <View style={s.recipientCopy}>
                          <Text style={s.recipientName}>{recipient.employeeName || 'Employee'}</Text>
                          <Text style={s.recipientMeta}>{recipient.employeeId || 'No employee ID'} · {String(recipient.role || 'employee').replace(/_/g, ' ')}</Text>
                        </View>
                        {!!recipient.group && <View style={s.recipientGroupChip}><Text style={s.recipientGroupText}>{recipient.group}{recipient.shiftCode ? ` · ${recipient.shiftCode}` : ''}</Text></View>}
                      </View>
                    ))}
                    {(previewRows.length > 8 || Number(broadcastPreview.hiddenRecipientCount || 0) > 0) && (
                      <Text style={s.resultsMoreText}>+{Math.max(0, previewRows.length - 8) + Number(broadcastPreview.hiddenRecipientCount || 0)} more verified recipients in this snapshot.</Text>
                    )}
                  </View>
                )}

                {!!Object.keys(broadcastPreview.excludedReasons || {}).length && (
                  <View style={s.exclusionBox}>
                    <View style={s.exclusionHeader}><Ionicons name="information-circle-outline" size={18} color={appearanceColor("#8A6A2E", 'warning')} /><Text style={s.exclusionTitle}>Excluded from this audience</Text></View>
                    <View style={s.exclusionWrap}>
                      {Object.entries(broadcastPreview.excludedReasons).map(([reason, count]) => (
                        <View key={reason} style={s.exclusionChip}><Text style={s.exclusionChipText}>{broadcastReasonLabel(reason)} · {count}</Text></View>
                      ))}
                    </View>
                  </View>
                )}

                <View style={s.snapshotNotice}>
                  <Ionicons name="lock-closed-outline" size={17} color={appearanceColor("#6651C7", 'violet')} />
                  <Text style={s.snapshotNoticeText}>Send uses this exact verified recipient snapshot. It expires after a short safety window, and changing the message or audience requires verification again.</Text>
                </View>
              </PremiumCard>
            )}

            <TouchableOpacity
              style={[s.primaryBtn, (broadcasting || !broadcastPreviewVerified) && s.primaryBtnDisabled]}
              onPress={confirmBroadcastSend}
              disabled={broadcasting || !broadcastPreviewVerified}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel="Send verified broadcast"
              accessibilityState={{ disabled: broadcasting || !broadcastPreviewVerified, busy: broadcasting }}
            >
              {broadcasting ? <ActivityIndicator color="#fff" /> : (
                <>
                  <Ionicons name="send-outline" size={18} color="#fff" />
                  <Text style={s.primaryBtnText}>{broadcastPreviewVerified ? `Send to ${broadcastPreview?.eligibleCount || 0} Verified Recipient${Number(broadcastPreview?.eligibleCount || 0) === 1 ? '' : 's'}` : 'Verify Recipients to Send'}</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        );
      }
      case 'personnelFileControls':
        if (!ownerOnly) return <EmptyBox title="Access restricted" subtitle="This section is available to the Owner role only." />;
        return (
          <PremiumCard style={s.surfaceCard}>
            {loadingPersonnelFileControls ? (
              <View style={s.statePanel}>
                <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.stateTitle}>Verifying Personnel File controls</Text>
                <Text style={s.stateText}>Current enforcement settings are loading.</Text>
              </View>
            ) : personnelFileControlsError ? (
              <View style={s.errorStatePanel}>
                <View style={s.errorStateIcon}><Ionicons name="alert-circle-outline" size={24} color={appearanceColor(colors.red, 'danger')} /></View>
                <Text style={s.stateTitle}>Controls could not be verified</Text>
                <Text style={s.stateText}>{personnelFileControlsError}</Text>
              </View>
            ) : (
              <>
                <View style={s.controlIntro}>
                  <View style={[s.controlIntroIcon, { backgroundColor: detailTone.soft }]}>
                    <Ionicons name="shield-checkmark-outline" size={23} color={detailTone.accent} />
                  </View>
                  <View style={s.controlIntroCopy}>
                    <Text style={s.blockTitle}>Link Personnel File with Requests</Text>
                    <Text style={s.blockSubtitle}>Choose which existing actions are blocked when a required blocking certificate is missing or expired.</Text>
                  </View>
                </View>
                <SettingRow
                  label="Link Personnel File with Swap"
                  value={personnelFileControls.blockSwap}
                  disabled={savingPersonnelFileControls}
                  onValueChange={(value: boolean) => savePersonnelFileControls({ blockSwap: value })}
                />
                <SettingRow
                  label="Link Personnel File with Days Off"
                  value={personnelFileControls.blockDaysOff}
                  disabled={savingPersonnelFileControls}
                  onValueChange={(value: boolean) => savePersonnelFileControls({ blockDaysOff: value })}
                />

                <View style={s.subsection}>
                  <Text style={s.subsectionEyebrow}>ENFORCEMENT</Text>
                  <Text style={s.subsectionTitleLarge}>Blocking Certificates</Text>
                  <Text style={s.helperText}>Expired or missing records below can block Swap or Days Off when enabled.</Text>
                  {Object.entries(PERSONNEL_BLOCKING_CERTIFICATE_LABELS).map(([key, label]) => (
                    <SettingRow
                      key={key}
                      label={label}
                      value={personnelFileControls.blockingCertificateKeys[key] !== false}
                      disabled={savingPersonnelFileControls}
                      onValueChange={(value: boolean) =>
                        savePersonnelFileControls({
                          blockingCertificateKeys: {
                            [key]: value,
                          },
                        })
                      }
                    />
                  ))}
                </View>
              </>
            )}
          </PremiumCard>
        );
      default:
        return <EmptyBox title="Not available" subtitle="This section is not ready yet." />;
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
      >
        <ScrollView
          contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 96, 120) }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        >
          <View style={s.contentShell}>
            <LinearGradient
              colors={detailTone.gradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={s.detailHero}
            >
              <View pointerEvents="none" style={[s.heroOrb, { backgroundColor: `${detailTone.accent}22` }]} />
              <View style={s.heroTopRow}>
                <TouchableOpacity
                  style={s.backBtn}
                  onPress={() => navigation.goBack()}
                  activeOpacity={0.86}
                  hitSlop={TAP_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={`Back from ${groupMeta.title}`}
                >
                  <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <View style={s.heroModePill}>
                  <View style={[s.heroModeDot, { backgroundColor: detailTone.accent }]} />
                  <Text style={s.heroModeText}>{groupMeta.eyebrow}</Text>
                </View>
              </View>

              <View style={s.heroMainRow}>
                <View style={s.heroCopy}>
                  <Text style={s.title}>{groupMeta.title}</Text>
                  <Text style={s.subtitle}>{groupMeta.subtitle}</Text>
                </View>
                <View style={[s.heroGraphic, compactDetailHero && s.heroGraphicCompact]}>
                  <ProfileDetailHeroGraphic kind={groupMeta.kind} tone={groupMeta.tone} compact={compactDetailHero} />
                </View>
              </View>
            </LinearGradient>

            <View style={s.bodyWrap}>
              {renderGroupContent()}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 10 : 14,
  },
  contentShell: {
    width: '100%',
    maxWidth: 940,
    alignSelf: 'center',
  },
  bodyWrap: {
    marginTop: 14,
  },
  detailHero: {
    minHeight: 178,
    borderRadius: 30,
    padding: 18,
    overflow: 'hidden',
    ...shadow.soft,
  },
  heroOrb: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    right: -82,
    top: -98,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backBtn: {
    width: 46,
    height: 46,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  heroModePill: {
    minHeight: 30,
    borderRadius: 15,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  heroModeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  heroModeText: {
    color: '#D9E5F2',
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  heroMainRow: {
    marginTop: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: '#FFFDFC',
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '900',
    letterSpacing: -0.55,
  },
  subtitle: {
    color: '#D9E3EF',
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    marginTop: 5,
    maxWidth: 560,
  },
  heroGraphic: {
    width: 150,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroGraphicCompact: {
    width: 112,
  },
  actionListCard: {
    paddingVertical: 4,
    paddingHorizontal: 14,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 76,
    paddingVertical: 10,
  },
  actionIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionTitle: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '900',
  },
  actionSubtitle: {
    color: colors.mutedText,
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 4,
    lineHeight: 18,
  },
  actionBadge: { minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  actionBadgeText: { fontSize: 11.5, fontWeight: '900' },
  actionArrow: {
    width: 34,
    height: 34,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(16,33,61,0.09)',
    marginLeft: 60,
  },
  surfaceCard: {
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  identityDetailCard: {
    borderRadius: 26,
    paddingTop: 16,
    backgroundColor: 'rgba(255,255,255,0.97)',
  },
  identityDetailTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    marginBottom: 8,
  },
  identityBadge: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityDetailCopy: {
    flex: 1,
    minWidth: 0,
  },
  detailFacts: {
    marginTop: 4,
  },
  blockTitle: {
    color: colors.text,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '900',
  },
  blockSubtitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 14,
  },
  readOnlyAccountCard: {
    borderRadius: 22,
    padding: 15,
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#F4F0FF',
    borderWidth: 1,
    borderColor: '#DED6F8',
  },
  readOnlyAccountCopy: {
    flex: 1,
    minWidth: 0,
  },
  readOnlyAccountTitle: {
    color: '#42368D',
    fontSize: 14,
    fontWeight: '900',
  },
  readOnlyAccountText: {
    marginTop: 4,
    color: '#665F83',
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  subsectionHeading: {
    marginTop: 8,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  subsectionEyebrow: {
    color: colors.coral,
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  subsectionTitleLarge: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginTop: 2,
  },
  dangerCard: {
    borderRadius: 24,
    backgroundColor: '#FFF7F6',
    borderColor: '#F0D3D0',
  },
  deleteAccountRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  disabledRow: { opacity: 0.65 },
  deleteAccountIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    backgroundColor: colors.redSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteAccountCopy: { flex: 1, minWidth: 0 },
  deleteAccountTitle: { color: colors.red, fontSize: 16, fontWeight: '900' },
  deleteAccountSubtitle: { color: '#786E72', fontSize: 12.5, fontWeight: '600', lineHeight: 18, marginTop: 4 },
  securityHero: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  securityIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sageSoft,
  },
  securitySettingCopy: { flex: 1, paddingRight: 12 },
  securityStatus: { marginTop: 4, color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  settingRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(16,33,61,0.09)',
    paddingVertical: 10,
  },
  settingLabel: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800', lineHeight: 19 },
  helperText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '600', lineHeight: 18, marginTop: 8 },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#D9E0E9',
    backgroundColor: '#FFFDFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryBtnText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  composerCard: { borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.97)' },
  composerHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 2 },
  composerIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  composerCopy: { flex: 1, minWidth: 0 },
  fieldLabel: { color: colors.navy, fontSize: 12.5, fontWeight: '900', marginBottom: 7, marginTop: 2 },
  input: {
    minHeight: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#DDE3EA',
    backgroundColor: '#FFFDFC',
    paddingHorizontal: 15,
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 12,
  },
  textarea: { minHeight: 122, paddingTop: 15, textAlignVertical: 'top' },
  broadcastSteps: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginBottom: 12,
  },
  broadcastStepItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  broadcastStepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECEFF3',
    borderWidth: 1,
    borderColor: '#DDE2E8',
  },
  broadcastStepDotActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  broadcastStepNumber: { color: colors.mutedText, fontSize: 11.5, fontWeight: '900' },
  broadcastStepNumberActive: { color: '#fff' },
  broadcastStepLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  broadcastStepLabelActive: { color: colors.navy },
  broadcastStepLine: { flex: 1, height: 1, backgroundColor: '#E0E4E9', marginHorizontal: 8 },
  broadcastStepLineActive: { backgroundColor: '#B8C7DA' },
  characterRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: -4 },
  characterText: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  audienceIntro: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 6, maxWidth: 620 },
  verifiedBadgeActive: { backgroundColor: colors.sageSoft },
  audienceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  audienceTile: {
    minHeight: 150,
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
    position: 'relative',
    overflow: 'hidden',
  },
  audienceTileSelected: { transform: [{ translateY: -1 }] },
  audienceTileIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  audienceTileTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', paddingRight: 22 },
  audienceTileSubtitle: { color: colors.mutedText, fontSize: 11.8, lineHeight: 16.5, fontWeight: '600', marginTop: 5, paddingRight: 2 },
  audienceSelectionMark: {
    position: 'absolute',
    right: 12,
    top: 12,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#DDE2E7',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  audienceConfigurator: {
    marginTop: 14,
    borderRadius: 22,
    padding: 14,
    backgroundColor: '#F8F7FC',
    borderWidth: 1,
    borderColor: '#E6E1F4',
  },
  configuratorHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginBottom: 12 },
  configuratorIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEE9FF' },
  configuratorTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900' },
  configuratorSubtitle: { color: colors.mutedText, fontSize: 11.8, lineHeight: 17, fontWeight: '600', marginTop: 4 },
  employeeSearchRow: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  employeeSearchInput: {
    flex: 1,
    minHeight: 52,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#DDD9EA',
    backgroundColor: '#FFFDFC',
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  employeeSearchBtn: { width: 52, height: 52, borderRadius: 17, backgroundColor: '#6651C7', alignItems: 'center', justifyContent: 'center' },
  employeeResults: { marginTop: 10, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E4EA', backgroundColor: '#fff' },
  employeeResultRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E8EAF0' },
  employeeResultRowDisabled: { opacity: 0.62, backgroundColor: '#F8F9FA' },
  employeeResultAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#EDE9FF', alignItems: 'center', justifyContent: 'center' },
  employeeResultAvatarText: { color: '#5141A9', fontSize: 12, fontWeight: '900' },
  employeeStatusChip: { minHeight: 28, borderRadius: 14, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  employeeStatusChipReady: { backgroundColor: '#E8F6EE' },
  employeeStatusChipMuted: { backgroundColor: '#EFF1F3' },
  employeeStatusText: { fontSize: 10, fontWeight: '900' },
  selectedEmployeesBlock: { marginTop: 10 },
  selectedEmployeesHeader: { minHeight: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  selectedEmployeesCount: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  clearEmployeesText: { color: '#6651C7', fontSize: 11.5, fontWeight: '900' },
  selectedEmployeesRow: { gap: 8, paddingRight: 6 },
  selectedEmployeeChip: { maxWidth: 220, minHeight: 50, borderRadius: 17, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#DCD5F4', paddingHorizontal: 9, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
  selectedEmployeeChipAvatar: { width: 32, height: 32, borderRadius: 12, backgroundColor: '#EDE9FF', alignItems: 'center', justifyContent: 'center' },
  selectedEmployeeChipAvatarText: { color: '#5141A9', fontSize: 10.5, fontWeight: '900' },
  selectedEmployeeChipCopy: { minWidth: 0, flexShrink: 1 },
  selectedEmployeeChipName: { color: colors.text, fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  selectedEmployeeChipMeta: { color: colors.mutedText, fontSize: 10, lineHeight: 13, fontWeight: '700' },
  segmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  segmentChip: { minHeight: 42, borderRadius: 15, paddingHorizontal: 12, borderWidth: 1, borderColor: '#DDE2E8', backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  segmentChipWide: { flexGrow: 1 },
  segmentChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  segmentChipText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  segmentChipTextActive: { color: '#fff' },
  scheduleTimeRow: { marginTop: 12, gap: 8 },
  scheduleTimeBtn: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: '#D8E1EA', backgroundColor: '#FAFCFE', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  scheduleTimeText: { color: colors.navy, fontWeight: '700', fontSize: 14 },
  scheduledRow: { minHeight: 62, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E9EE', flexDirection: 'row', alignItems: 'center', gap: 10 },
  scheduledActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },

  verifyBtn: { minHeight: 54, borderRadius: 18, marginTop: 16, backgroundColor: '#C65B4E', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, ...shadow.soft },
  verifyBtnDisabled: { opacity: 0.48 },
  verifyBtnText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  previewCardV2: { borderRadius: 27, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#E1E6ED' },
  previewCardVerified: { borderColor: '#CFE5D7', backgroundColor: '#FBFEFC' },
  previewVerifiedHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  previewShield: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F7' },
  previewShieldVerified: { backgroundColor: colors.sageSoft },
  previewKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.75 },
  previewTitleV2: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  previewContext: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 4 },
  previewStatGrid: { flexDirection: 'row', gap: 10, marginTop: 14 },
  previewStatReady: { flex: 1, minHeight: 72, borderRadius: 18, backgroundColor: colors.sageSoft, padding: 12, justifyContent: 'center' },
  previewStatNeutral: { flex: 1, minHeight: 72, borderRadius: 18, backgroundColor: '#F0F3F7', padding: 12, justifyContent: 'center' },
  previewStatValueReady: { color: '#2B7655', fontSize: 24, lineHeight: 27, fontWeight: '900' },
  previewStatValue: { color: colors.navy, fontSize: 24, lineHeight: 27, fontWeight: '900' },
  previewStatLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', marginTop: 2 },
  recipientPreviewList: { marginTop: 14, borderRadius: 20, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E4E8ED', paddingHorizontal: 12, paddingVertical: 10 },
  recipientPreviewTitle: { color: colors.navy, fontSize: 12, fontWeight: '900', marginBottom: 5 },
  recipientPreviewRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E8EC' },
  recipientAvatar: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#E8EFF8', alignItems: 'center', justifyContent: 'center' },
  recipientAvatarText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  recipientCopy: { flex: 1, minWidth: 0 },
  recipientName: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900' },
  recipientMeta: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '700', marginTop: 2, textTransform: 'capitalize' },
  recipientSubMeta: { color: '#77718B', fontSize: 10.2, lineHeight: 14, fontWeight: '600', marginTop: 1 },
  recipientGroupChip: { minHeight: 27, borderRadius: 13, paddingHorizontal: 8, backgroundColor: '#EEF5FF', alignItems: 'center', justifyContent: 'center' },
  recipientGroupText: { color: '#42699C', fontSize: 9.8, fontWeight: '900' },
  resultsMoreText: { color: colors.mutedText, fontSize: 10.8, lineHeight: 16, fontWeight: '700', paddingVertical: 8 },
  exclusionBox: { marginTop: 12, borderRadius: 18, backgroundColor: '#FFF8E9', borderWidth: 1, borderColor: '#EFE0B8', padding: 11 },
  exclusionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  exclusionTitle: { color: '#74592B', fontSize: 11.5, fontWeight: '900' },
  exclusionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  exclusionChip: { minHeight: 28, borderRadius: 14, paddingHorizontal: 8, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#EDDEB8', justifyContent: 'center' },
  exclusionChipText: { color: '#785F34', fontSize: 9.8, fontWeight: '800' },
  snapshotNotice: { marginTop: 12, borderRadius: 18, padding: 11, backgroundColor: '#F4F0FF', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  snapshotNoticeText: { flex: 1, color: '#5F5780', fontSize: 10.8, lineHeight: 16, fontWeight: '700' },
  audienceCard: { borderRadius: 26, backgroundColor: '#FFFDFC' },
  audienceHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  verifiedBadge: {
    minHeight: 30,
    borderRadius: 15,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F5F6F8',
  },
  verifiedBadgeText: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900' },
  scopeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 14 },
  scopeChip: {
    minHeight: 46,
    paddingHorizontal: 13,
    borderRadius: 17,
    backgroundColor: '#F6F8FA',
    borderWidth: 1,
    borderColor: '#E1E6EC',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  scopeChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  scopeChipText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  scopeChipTextActive: { color: '#fff' },
  previewLoading: { minHeight: 74, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 9 },
  previewLoadingText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '700' },
  previewBox: { borderRadius: 20, backgroundColor: '#F6F8FB', borderWidth: 1, borderColor: '#E0E6ED', padding: 13, marginBottom: 4 },
  previewTopRow: { flexDirection: 'row', gap: 9, marginBottom: 7 },
  previewCountBadge: { flex: 1, minHeight: 58, borderRadius: 16, padding: 10, justifyContent: 'center', backgroundColor: colors.sageSoft },
  previewCountBadgeMuted: { flex: 1, minHeight: 58, borderRadius: 16, padding: 10, justifyContent: 'center', backgroundColor: '#EFF2F6' },
  previewCount: { color: '#2B7655', fontSize: 20, fontWeight: '900' },
  previewCountMuted: { color: colors.navy, fontSize: 20, fontWeight: '900' },
  previewCountLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', marginTop: 1 },
  previewReason: { color: colors.mutedText, fontSize: 12, fontWeight: '600', lineHeight: 17, textTransform: 'capitalize' },
  previewError: { color: colors.red, fontSize: 12.5, fontWeight: '800', lineHeight: 18, marginTop: 8 },
  primaryBtn: {
    minHeight: 58,
    borderRadius: 20,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 9,
    marginTop: 2,
    ...shadow.soft,
  },
  primaryBtnDisabled: { opacity: 0.56 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  controlIntro: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 4 },
  controlIntroIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  controlIntroCopy: { flex: 1, minWidth: 0 },
  subsection: { marginTop: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(16,33,61,0.10)', paddingTop: 16 },
  statePanel: { minHeight: 164, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  errorStatePanel: { minHeight: 174, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  errorStateIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  stateTitle: { color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', marginTop: 8 },
  stateText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '600', textAlign: 'center', marginTop: 5 },
});
