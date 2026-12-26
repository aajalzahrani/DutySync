import { openScheduleReadForCurrentMode } from '../versionedScheduleReader';
import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { assertViewAsMutationAllowed } from '../viewAs/viewAsRuntime';
import { assertExecutiveShowcaseProductionAllowed } from '../showcase/executiveShowcaseRuntime';
import { TextInput } from './AppearanceTextInput';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Linking,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import { httpsCallable } from '../viewAs/guardedFunctions';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  orderBy,
  query,
  limit,
  where,
  serverTimestamp,
} from 'firebase/firestore';

import { auth, cloudFunctions, db } from '../firebaseConfig';
import {
  classifyScheduleCode,
  isEducation9DCode,
  normalizeScheduleCode,
} from '../scheduleCodeContract';
import {
  RosterType,
  ShiftType,
  classifyShift,
  getPeriodForDate,
  getShiftLabel,
  getShiftTime,
  normalizeEmployeeId,
  toIsoDate,
} from '../useRoster';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../theme';
import { setDoc, writeBatch } from '../viewAs/guardedFirestore';
import Ionicons from '../icons/DutySyncIonicons';
import ProfileJourneyHero from '../profile/ProfileJourneyChrome';
import { useFeatureGates, isScheduleUploadBlocked } from '../ownerFeatureGates';

type Props = {
  visible: boolean;
  onClose: () => void;
  user?: any;
};

type DirectoryUploadKind = 'personnel_file' | 'staff_data' | 'orientee_data';
type UploadStatusKind = RosterType | DirectoryUploadKind;
type ManualUploadKind = UploadStatusKind;

const SCHEDULE_UPLOAD_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];
const DIRECTORY_UPLOAD_TYPES: DirectoryUploadKind[] = ['personnel_file', 'staff_data'];
const UPLOAD_STATUS_TYPES: UploadStatusKind[] = [...SCHEDULE_UPLOAD_TYPES, ...DIRECTORY_UPLOAD_TYPES];


type RosterUploadStatus = {
  rosterType: UploadStatusKind;
  label: string;
  sourceFile: string;
  uploadedBy: string;
  uploadedByEmployeeId: string;
  uploadedAtText: string;
  periodText: string;
  rowsCount: number;
  employeesCount: number;
  status: 'Uploaded' | 'Missing';
};

type ParsedRosterRow = {
  rosterType: RosterType;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  date: string;
  weekday?: string;
  hijriDay?: string;
  shiftCode: string;
  shiftType: ShiftType;
  shiftLabel: string;
  startTime: string | null;
  endTime: string | null;
  period: number;
  year: number;
  sourceFile: string;
  effectiveRosterType: RosterType;
};

type EmployeeRosterDoc = {
  rosterType: RosterType;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  employeeNameKey: string;
  period: number;
  year: number;
  startDate: string;
  endDate: string;
  sourceFile: string;
  rosterHash: string;
  shifts: Record<
    string,
    {
      code: string;
      codeKey: string;
      type: ShiftType;
      label: string;
      startTime: string | null;
      endTime: string | null;
      rosterType: RosterType;
      period: number;
      year: number;
    }
  >;
};

type CoverageSummary = {
  date: string;
  rosterType: RosterType;
  ccDay: number;
  ccNight: number;
  gcDay: number;
  gcNight: number;
  erDay: number;
  erNight: number;
  activePftClinic: number;
  activePrClinic: number;
  activeBronchoscopyClinic: number;
  activeAmbulatoryClinic: number;
  racdCoordinator: number;
  educator9D: number;
  supervisorDay: number;
  supervisorNight: number;
  adminDay: number;
  shortDay: number;
  educationShift: number;
  other: number;
  vacation: number;
  off: number;
  totalRows: number;
  sourceFile: string;
  summaryHash: string;
};

type SwapAvailabilitySummary = {
  id: string;
  date: string;
  rosterType: RosterType;
  shift: 'day' | 'night';
  sourceFile: string;
  candidates: {
    employeeId: string;
    employeeIdNormalized: string;
    employeeName: string;
    rosterType: RosterType;
    sourceRosterType: RosterType;
    area: string;
    shiftCode: string;
    shiftLabel: string;
    date: string;
    shift: 'day' | 'night';
    prevWork: boolean;
    nextWork: boolean;
    workRunLength: number;
    workRunPosition: number;
    isMiddleOfWorkRun: boolean;
    hasSupervisorShift: boolean;
  }[];
  hash: string;
};

type SwapDailyContextSummary = {
  id: string;
  date: string;
  rosterType: RosterType;
  sourceFile: string;
  employees: {
    employeeId: string;
    employeeIdNormalized: string;
    employeeName: string;
    rosterType: RosterType;
    shiftCode: string;
    shiftLabel: string;
    shift: 'day' | 'night' | null;
    isWorking: boolean;
    prevWork: boolean;
    nextWork: boolean;
    workRunLength: number;
    workRunPosition: number;
    hasSupervisorShift: boolean;
  }[];
  hash: string;
};

type RosterIssue = {
  severity: 'error' | 'warning';
  date?: string;
  employeeId?: string;
  employeeName?: string;
  shiftCode?: string;
  message: string;
};

type OneDriveSyncSettings = {
  enabled: boolean;
  folderUrl: string;
  folderName: string;
  webhookSecret: string;
  lastStatus: string;
  lastMessage: string;
  lastSyncAt: any;
  lastRequestedAt: any;
  lastFileName: string;
  lastImportResult: any;
  lastIssueErrors: RosterIssue[];
  lastIssueWarnings: RosterIssue[];
  pendingRosterTypes?: string[];
};

type RecentSyncEvent = {
  id: string;
  fileName: string;
  rosterType: string;
  status: string;
  message: string;
  createdAtText: string;
};

class ScheduleIssueOverrideError extends Error {
  issues: RosterIssue[];
  fileName: string;

  constructor(fileName: string, issues: RosterIssue[]) {
    super(`${fileName}: ${issues.filter((issue) => issue.severity === 'error').length} schedule issue(s) found.`);
    this.name = 'ScheduleIssueOverrideError';
    this.fileName = fileName;
    this.issues = issues;
  }
}

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

// Client projection is server-owned and readable by current authorized users.
// A missing projection preserves the pre-cutover behavior. A cached or unknown
// projection never permits a mutation. The protected provider keeps legacy data paths.
const GOOGLE_RELEASE = 'google-legacy-protected-b138-v1';
const GOOGLE_PORTAL = 'https://dutysync-upload-440521834388.web.app/upload';
const GOOGLE_TYPES = ['cc', 'gc', 'ambulatory', 'admin', 'staff_data', 'personnel_file'] as const;
type GoogleWorkbookType = typeof GOOGLE_TYPES[number];
type ProviderMode = 'unknown' | 'legacy' | 'google' | 'transition';
type ProviderView = { mode: ProviderMode; portalEnabled: boolean };
function providerView(data: any, exists: boolean): ProviderView {
  if (!exists) return { mode: 'legacy', portalEnabled: false };
  if (data?.mode === 'legacy' && data?.providerPolicy === 'google_only_v1' && data?.releaseId === GOOGLE_RELEASE) {
    return { mode: data?.enabled === true ? 'google' : 'transition', portalEnabled: data?.enabled === true && data?.portalEnabled === true };
  }
  if (data?.mode === 'versioned' && data?.providerPolicy === 'google_only_v1'
    && typeof data.releaseId === 'string' && data.releaseId.length > 0
    && Number.isSafeInteger(data.revision) && data.revision > 0 && data.enabled === true) {
    return { mode: 'google', portalEnabled: data.portalEnabled === true };
  }
  if (data?.mode === 'legacy' && (data?.providerPolicy == null || data?.providerPolicy === 'dual_v1')) return { mode: 'legacy', portalEnabled: false };
  return { mode: 'transition', portalEnabled: false };
}
function summarizeGoogleResult(value: any, type: GoogleWorkbookType) {
  if (value?.type !== type || !Array.isArray(value.results) || !['complete', 'pending'].includes(value.status)) return { ok: false, count: 0, review: 0 };
  const keys = new Set<string>();
  let count = 0, review = 0;
  for (const row of value.results) {
    if (typeof row?.scopeKey !== 'string' || keys.has(row.scopeKey) || !(type === 'staff_data' || type === 'personnel_file' ? row.scopeKey === type : new RegExp('^' + type + '_[0-9]{4}_p(?:[1-9]|10)$').test(row.scopeKey))) return { ok: false, count: 0, review: 0 };
    keys.add(row.scopeKey);
    if (['imported', 'unchanged'].includes(row.status) && row.certification !== 'hold') count++;
    else review++;
  }
  return { ok: value.status === 'complete' && count > 0 && review === 0, count, review };
}

export default function RosterImport({ visible, onClose, user }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  const insets = useSafeAreaInsets();
  const featureGates = useFeatureGates();
  const uploadBlocked = isScheduleUploadBlocked(featureGates);
  const [loading, setLoading] = useState(false);
  const [lastMessage, setLastMessage] = useState('');
  const [uploadStatuses, setUploadStatuses] = useState<RosterUploadStatus[]>(getEmptyUploadStatuses());
  const [selectedTab, setActiveTab] = useState<'manual' | 'onedrive' | 'google_drive'>(
    String(user?.role || '').trim().toLowerCase() === 'owner' ? 'google_drive' : 'manual',
  );
  const [provider, setProvider] = useState<ProviderView>({ mode: 'unknown', portalEnabled: false });
  const activeTab = provider.mode === 'google' && selectedTab === 'onedrive' ? 'google_drive' : selectedTab;
  const sessionUid = auth.currentUser?.uid;
  const [syncSettings, setSyncSettings] = useState<OneDriveSyncSettings>(emptySyncSettings());
  const [recentSyncEvents, setRecentSyncEvents] = useState<RecentSyncEvent[]>([]);
  const [savingSync, setSavingSync] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncingByRoster, setSyncingByRoster] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setProvider({ mode: 'unknown', portalEnabled: false });
    if (!visible || !sessionUid) return;
    let current = true;
    const ref = doc(db, 'scheduleImportClientMode', 'current');
    const apply = (snap: any) => {
      if (!current || auth.currentUser?.uid !== sessionUid) return;
      if (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) {
        setProvider({ mode: 'unknown', portalEnabled: false });
        return;
      }
      setProvider(providerView(snap.data(), snap.exists()));
    };
    const unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, apply, () => {
      if (current) setProvider({ mode: 'unknown', portalEnabled: false });
    });
    // Listener is authoritative. Do not let a slow initial fetch overwrite it.
    return () => { current = false; unsubscribe(); };
  }, [visible, sessionUid]);

  async function freshProvider(expected: ProviderMode) {
    assertViewAsMutationAllowed('Schedule provider');
    assertExecutiveShowcaseProductionAllowed('Schedule provider');
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication is required. Please sign in again.');
    const snap = await getDocFromServer(doc(db, 'scheduleImportClientMode', 'current'));
    if (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites) throw new Error('Schedule provider could not be verified.');
    if (auth.currentUser?.uid !== uid) throw new Error('Your account changed. Please try again.');
    const next = providerView(snap.data(), snap.exists());
    if (next.mode !== expected) throw new Error('Schedule provider changed. Refresh and try again.');
    return next;
  }

  async function openGoogleUploadPortal() {
    try {
      const next = await freshProvider('google');
      if (!next.portalEnabled) throw new Error('Upload portal is not enabled yet.');
      // Do not include an app ID token or any user information in the URL.
      await Linking.openURL(GOOGLE_PORTAL);
    } catch (error: any) {
      Alert.alert('Upload portal unavailable', error?.message || 'Please try again.');
    }
  }

  useEffect(() => {
    if (visible) {
      loadRosterUploadStatuses();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || provider.mode !== 'legacy') return;

    const ref = doc(db, 'settings', 'oneDriveScheduleSync');
    const unsubscribe = onSnapshot(ref, (snap) => {
      const data: any = snap.exists() ? snap.data() : {};
      setSyncSettings({
        enabled: data.enabled === true,
        folderUrl: String(data.folderUrl || ''),
        folderName: String(data.folderName || ''),
        webhookSecret: String(data.webhookSecret || ''),
        lastStatus: String(data.lastStatus || 'Not configured'),
        lastMessage: String(data.lastMessage || ''),
        lastSyncAt: data.lastSyncAt || null,
        lastRequestedAt: data.lastRequestedAt || null,
        lastFileName: String(data.lastFileName || ''),
        lastImportResult: data.lastImportResult || null,
        lastIssueErrors: Array.isArray(data.lastIssueErrors) ? data.lastIssueErrors : [],
        lastIssueWarnings: Array.isArray(data.lastIssueWarnings) ? data.lastIssueWarnings : [],
      });
    }, (error) => {
      console.log('OneDrive sync live listener error:', error);
    });

    return () => unsubscribe();
  }, [visible, provider.mode]);

  useEffect(() => {
    if (!visible || activeTab !== 'onedrive' || provider.mode !== 'legacy') return;

    const eventsQuery = query(
      collection(db, 'oneDriveScheduleSyncEvents'),
      orderBy('createdAt', 'desc'),
      limit(6),
    );

    const unsubscribe = onSnapshot(eventsQuery, (snap) => {
      const rows = snap.docs.map((d) => {
        const data: any = d.data() || {};
        return {
          id: d.id,
          fileName: getSyncEventFileName(data),
          rosterType: formatSyncEventRosterType(String(data.rosterType || '')),
          status: String(data.status || '').toLowerCase(),
          message: String(data.message || ''),
          createdAtText: formatUploadDate(data.createdAt),
        };
      }).filter((event) => !shouldHideSyncEvent(event));
      setRecentSyncEvents(rows.slice(0, 6));
    }, (error) => {
      console.log('OneDrive recent events listener error:', error);
      setRecentSyncEvents([]);
    });

    return () => unsubscribe();
  }, [visible, activeTab, provider.mode]);

  async function loadRosterUploadStatuses() {
    try {
      const rows = await Promise.all(
        SCHEDULE_UPLOAD_TYPES.map(async (rosterType) => {
          const reads = await openScheduleReadForCurrentMode(db);
          const snap = reads.pin ? await reads.readDocument('rosterUploads', rosterType)
            : await getDocFromServer(reads.documentReference('rosterUploads', rosterType));
          if (!snap.exists()) return makeMissingStatus(rosterType);

          const data: any = snap.data() || {};
          return {
            rosterType,
            label: getRosterTypeLabel(rosterType),
            sourceFile: String(data.sourceFile || ''),
            uploadedBy: String(data.uploadedBy || 'Not available'),
            uploadedByEmployeeId: String(data.uploadedByEmployeeId || ''),
            uploadedAtText: formatUploadDate(data.uploadedAt),
            periodText: data.period && data.year ? `Period ${data.period} ${data.year}` : 'Period not available',
            rowsCount: Number(data.rowsCount || 0),
            employeesCount: Number(data.employeesCount || 0),
            status: 'Uploaded' as const,
          };
        })
      );

      const directoryStatuses: RosterUploadStatus[] = [];
      try {
        const settingsByType: Record<DirectoryUploadKind, string> = {
          personnel_file: 'personnelFile',
          staff_data: 'staffDataDirectory',
          orientee_data: 'orienteeDataDirectory',
        };

        for (const type of DIRECTORY_UPLOAD_TYPES) {
          let status = makeMissingStatus(type);
          const snap = await getDocFromServer(doc(db, 'settings', settingsByType[type]));
          if (snap.exists()) {
            const data: any = snap.data() || {};
            const lastSyncAt = data.lastSyncAt || null;
            const lastSyncFileName = String(data.lastSyncFileName || '');
            status = {
              rosterType: type,
              label: getRosterTypeLabel(type),
              sourceFile: lastSyncFileName,
              uploadedBy: `${getRosterTypeLabel(type)} sync`,
              uploadedByEmployeeId: '',
              uploadedAtText: formatUploadDate(lastSyncAt),
              periodText: String(data.lastSelectedSheet || 'Sheet not available'),
              rowsCount: Number(data.lastSyncRows || 0),
              employeesCount: Number(data.lastSyncEmployees || 0),
              status: lastSyncAt || lastSyncFileName ? 'Uploaded' : 'Missing',
            };
          }
          directoryStatuses.push(status);
        }
      } catch (directoryError) {
        console.log('Directory status load error:', directoryError);
        directoryStatuses.push(...DIRECTORY_UPLOAD_TYPES.map(makeMissingStatus));
      }

      setUploadStatuses([...rows, ...directoryStatuses]);
    } catch (error) {
      console.log('Roster upload status load error:', error);
      setUploadStatuses(getEmptyUploadStatuses());
    }
  }

  async function loadOneDriveSyncSettings() {
    try {
      const snap = await getDocFromServer(doc(db, 'settings', 'oneDriveScheduleSync'));
      const data: any = snap.exists() ? snap.data() : {};
      setSyncSettings({
        enabled: data.enabled === true,
        folderUrl: String(data.folderUrl || ''),
        folderName: String(data.folderName || ''),
        webhookSecret: String(data.webhookSecret || ''),
        lastStatus: String(data.lastStatus || 'Not configured'),
        lastMessage: String(data.lastMessage || ''),
        lastSyncAt: data.lastSyncAt || null,
        lastRequestedAt: data.lastRequestedAt || null,
        lastFileName: String(data.lastFileName || ''),
        lastImportResult: data.lastImportResult || null,
        lastIssueErrors: Array.isArray(data.lastIssueErrors) ? data.lastIssueErrors : [],
        lastIssueWarnings: Array.isArray(data.lastIssueWarnings) ? data.lastIssueWarnings : [],
      });
    } catch (error) {
      console.log('OneDrive sync settings load error:', error);
      setSyncSettings(emptySyncSettings());
    }
  }

  async function saveOneDriveSyncSettings() {
    try {
      await freshProvider('legacy');
      setSavingSync(true);
      const nextSecret = syncSettings.webhookSecret.trim() || generateWebhookSecret();
      await setDoc(doc(db, 'settings', 'oneDriveScheduleSync'), {
        enabled: syncSettings.enabled,
        folderUrl: syncSettings.folderUrl.trim(),
        folderName: syncSettings.folderName.trim(),
        webhookSecret: nextSecret,
        lastStatus: syncSettings.enabled ? 'Configured' : 'Paused',
        updatedAt: serverTimestamp(),
        updatedBy: getUploadUserId(user),
        updatedByName: getUploadUserName(user),
      }, { merge: true });
      setSyncSettings((prev) => ({ ...prev, webhookSecret: nextSecret, lastStatus: prev.enabled ? 'Configured' : 'Paused' }));
      Alert.alert('Saved', 'OneDrive sync settings were saved.');
    } catch (error) {
      console.log('OneDrive sync settings save error:', error);
      Alert.alert('Error', 'Could not save OneDrive sync settings.');
    } finally {
      setSavingSync(false);
    }
  }

  async function requestOneDriveSyncNow() {
    const previousSettings = syncSettings;
    try {
      await freshProvider('legacy');
      setSyncingNow(true);
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) {
        throw new Error('Please sign in again before requesting a sync.');
      }
      const idToken = await currentAuthUser.getIdToken(true);
      setSyncSettings((prev) => ({
        ...prev,
        lastStatus: 'Sync requested',
        lastMessage: 'Sync request sent. Waiting for Power Automate to pick it up.',
        lastRequestedAt: new Date(),
      }));
      await freshProvider('legacy');
      if (auth.currentUser?.uid !== currentAuthUser.uid) throw new Error('Your account changed. Sync stopped.');
      const callable = httpsCallable(cloudFunctions, 'requestOneDriveScheduleSync');
      await callable({
        requestedByEmployeeId: getUploadUserId(user),
        requestedByName: getUploadUserName(user),
        forceSync: true,
        idToken,
      });
      Alert.alert('Sync requested', 'The OneDrive sync request was saved. The next file can bypass cooldown once because you are Owner.');
    } catch (error: any) {
      console.log('OneDrive sync now error:', error);
      setSyncSettings(previousSettings);
      Alert.alert('Sync not available', error?.message || 'Could not request OneDrive sync. Make sure functions are deployed.');
    } finally {
      setSyncingNow(false);
    }
  }

  async function requestOneDriveSyncByRoster(rosterType: UploadStatusKind) {
    const key = String(rosterType);
    try {
      await freshProvider('legacy');
      setSyncingByRoster((prev) => ({ ...prev, [key]: true }));
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Please sign in again before requesting a sync.');
      const idToken = await currentAuthUser.getIdToken(true);
      await freshProvider('legacy');
      if (auth.currentUser?.uid !== currentAuthUser.uid) throw new Error('Your account changed. Sync stopped.');
      const callable = httpsCallable(cloudFunctions, 'requestOneDriveScheduleSync');
      await callable({
        requestedByEmployeeId: getUploadUserId(user),
        requestedByName: getUploadUserName(user),
        forceSync: true,
        rosterType,
        idToken,
      });
      Alert.alert('Sync requested', `${getRosterTypeLabel(rosterType)} sync was requested.`);
    } catch (error: any) {
      console.log('OneDrive roster sync error:', error);
      Alert.alert('Sync not available', error?.message || 'Could not request per-roster sync.');
    } finally {
      setSyncingByRoster((prev) => ({ ...prev, [key]: false }));
    }
  }

  const uploadIds = React.useRef(new WeakMap<object, string>());

  async function importRosterFile(file: any, uploadKind?: ManualUploadKind | null, options: { acceptScheduleIssues?: boolean } = {}) {
    await freshProvider('legacy');
    const session = auth.currentUser;
    const rosterType = uploadKind || detectManualUploadKind(file.name);

    if (!rosterType) {
      throw new Error(`${file.name}: file name must contain Personnel File, Staff Data, Admin, CC, GC, or Ambulatory.`);
    }

    const base64 = await FileSystem.readAsStringAsync(file.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const idToken = await session?.getIdToken?.();
    if (!idToken) {
      throw new Error('Authentication is required. Please sign out and sign in again.');
    }

    let coordinatorUploadId = uploadIds.current.get(file);
    if (!coordinatorUploadId) {
      // Allocate a client operation ID locally. This does not write a Firestore document.
      coordinatorUploadId = doc(collection(db, 'scheduleWorkbookUploadIds')).id;
      uploadIds.current.set(file, coordinatorUploadId);
    }
    await freshProvider('legacy');
    if (!session || auth.currentUser?.uid !== session.uid) throw new Error('Your account changed. Upload stopped.');
    const callable = httpsCallable(cloudFunctions, 'importScheduleManually');
    const response: any = await callable({
      fileName: file.name,
      fileContentBase64: base64,
      coordinatorUploadId,
      rosterTypeHint: rosterType,
      idToken,
      requestedByEmployeeId: getUploadUserId(user),
      requestedByName: getUploadUserName(user),
      acceptScheduleIssues: !!options.acceptScheduleIssues,
    });

    const result = response?.data?.result || response?.data || {};
    const effectiveType = String(result.rosterType || result.type || rosterType);
    if (response?.data?.coordinatorContract === 'v1') {
      const statuses: Record<string, string> = {
        accepted_for_transition: 'File accepted. Processing will resume after the schedule transition.',
        commit_pending: 'The synchronization result is pending verification.',
        imported: 'The newest workbook was imported. Check the active source in the workbook status.',
        unchanged: 'The newest eligible workbook is unchanged.',
        older_than_active: 'Skipped because the active workbook is newer.',
        source_unavailable: 'A workbook source could not be verified. The active data remains available.',
        freshness_conflict: 'Conflicting workbooks have the same freshness. The active data was preserved.',
        freshness_changed_before_commit: 'A newer upload arrived during processing. Check the workbook status.',
      };
      const message = statuses[String(result.status)];
      if (!message) {
        throw new Error(result.status === 'latest_invalid'
          ? 'The newest workbook could not be validated. The active data was preserved.'
          : 'A completed synchronization could not be verified.');
      }
      return { rosterType: effectiveType, message, coordinated: true };
    }
    return {
      rosterType: effectiveType,
      coordinated: false,
      message: result.message || `${getRosterTypeLabel(effectiveType)} uploaded successfully.`,
    };
  }

  async function importRosterFileWithReview(file: any, uploadKind?: ManualUploadKind | null) {
    return await importRosterFile(file, uploadKind);
  }

  async function pickAndImport() {
    try {
      setLoading(true);
      setLastMessage('');

      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
      });

      if (result.canceled) return;

      const upload = await importRosterFileWithReview(result.assets[0]);
      setLastMessage(upload.message);
      await loadRosterUploadStatuses();
      Alert.alert(upload.coordinated ? 'Workbook result' : `${getRosterTypeLabel(upload.rosterType)} uploaded`, upload.message);
    } catch (error: any) {
      console.log('Schedule import error:', error);
      Alert.alert('Import failed', error?.message || 'Could not import schedule.');
    } finally {
      setLoading(false);
    }
  }

  async function pickAndImportPersonnelFile() {
    try {
      setLoading(true);
      setLastMessage('');

      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
      });

      if (result.canceled) return;

      const upload = await importRosterFile(result.assets[0], 'personnel_file');
      setLastMessage(upload.message);
      await loadRosterUploadStatuses();
      Alert.alert(upload.coordinated ? 'Personnel File result' : 'Personnel File uploaded', upload.message);
    } catch (error: any) {
      console.log('Personnel File import error:', error);
      Alert.alert('Import failed', error?.message || 'Could not import Personnel File.');
    } finally {
      setLoading(false);
    }
  }

  async function pickAndImportMultiple() {
    try {
      setLoading(true);
      setLastMessage('');

      const result = await (DocumentPicker.getDocumentAsync as any)({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (result.canceled) return;

      const assets = result.assets || [];
      if (assets.length === 0) return;

      const detected = assets.map((file: any) => ({ file, rosterType: detectManualUploadKind(file.name) }));
      const invalid = detected.filter((x: any) => !x.rosterType).map((x: any) => x.file.name);

      if (invalid.length > 0) {
        Alert.alert('Invalid file name', `These files could not be detected:\n${invalid.join('\n')}\n\nFile names must contain Personnel File, Staff Data, Admin, CC, GC, or Ambulatory.`);
        return;
      }

      const duplicates = findDuplicateRosterTypes(detected.map((x: any) => x.rosterType));
      if (duplicates.length > 0) {
        Alert.alert('Duplicate schedule type', `You selected more than one file for: ${duplicates.map(getRosterTypeLabel).join(', ')}. Please select one file per schedule type.`);
        return;
      }

      const messages: string[] = [];
      const uploadedScheduleTypes: RosterType[] = [];

      for (const item of detected) {
        const upload = await importRosterFileWithReview(item.file, item.rosterType);
        if (SCHEDULE_UPLOAD_TYPES.includes(upload.rosterType as RosterType)) {
          uploadedScheduleTypes.push(upload.rosterType as RosterType);
        }
        messages.push(upload.message);
      }

      const missingTypes = SCHEDULE_UPLOAD_TYPES.filter((type) => !uploadedScheduleTypes.includes(type));
      const summary = [
        ...messages,
        missingTypes.length ? `Missing/not selected: ${missingTypes.map(getRosterTypeLabel).join(', ')}` : 'All schedule files were selected.',
      ].join('\n\n');

      setLastMessage(summary);
      await loadRosterUploadStatuses();
      Alert.alert('Schedule upload result', summary);
    } catch (error: any) {
      console.log('Multiple schedule import error:', error);
      Alert.alert('Import failed', error?.message || 'Could not import selected schedules.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[s.overlay, { paddingTop: Math.max(16, insets.top + 12), paddingBottom: Math.max(16, insets.bottom + 12) }]}>
        <KeyboardAvoidingView style={s.modalKeyboardWrap} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[s.modal, { maxHeight: Platform.OS === 'ios' ? '86%' : '90%' }]}>
          <ProfileJourneyHero
            title="Schedule Uploads"
            subtitle="Google Drive transition ready (B138). Verified operational workbook imports."
            eyebrow="OPERATIONS IMPORT"
            kind="operation"
            tone="coral"
            rightAccessory={(
              <TouchableOpacity
                onPress={onClose}
                style={s.journeyCloseButton}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Close schedule uploads"
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          />

          {uploadBlocked ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, minHeight: 260 }}>
              <Ionicons name="time-outline" size={48} color={colors.navy3} />
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 16, textAlign: 'center' }}>
                الخدمة غير متاحة حالياً
              </Text>
              <Text style={{ color: '#5F6B7C', fontSize: 14, fontWeight: '600', marginTop: 8, textAlign: 'center', lineHeight: 20 }}>
                رفع الجداول متاح خارج أوقات العمل فقط.{'\n'}
                من الساعة {featureGates.scheduleUploadWindowStart} إلى {featureGates.scheduleUploadWindowEnd} الخدمة معلّقة.
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={{ marginTop: 24, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 14, backgroundColor: colors.navy3 }}
                activeOpacity={0.86}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>إغلاق</Text>
              </TouchableOpacity>
            </View>
          ) : (

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {(provider.mode === 'legacy' || provider.mode === 'google') && <View style={s.tabRow}>
              <TabButton label={provider.mode === 'google' ? 'Upload Portal' : 'Manual Upload'} active={activeTab === 'manual'} onPress={() => setActiveTab('manual')} />
              {provider.mode === 'legacy' && <TabButton label="OneDrive Sync" active={activeTab === 'onedrive'} onPress={() => setActiveTab('onedrive')} />}
              <TabButton label="Google Drive" active={activeTab === 'google_drive'} onPress={() => setActiveTab('google_drive')} />
            </View>}

            <View style={s.statusBox}>
              <View style={s.statusHeaderRow}>
                <Text style={s.infoTitle}>Schedule Upload Status</Text>
                <TouchableOpacity onPress={loadRosterUploadStatuses} disabled={loading} style={s.refreshButton}>
                  <Text style={s.refreshText}>Refresh</Text>
                </TouchableOpacity>
              </View>

              {uploadStatuses.map((item) => (
                <View key={item.rosterType} style={s.statusCard}>
                  <View style={s.statusTopRow}>
                    <Text style={s.statusTitle}>{item.label}</Text>
                    <Text style={[s.statusBadge, item.status === 'Uploaded' ? s.statusUploaded : s.statusMissing]}>
                      {item.status}
                    </Text>
                  </View>
                  <Text style={s.statusLine}>Last Upload: {item.uploadedAtText}</Text>
                  <Text style={s.statusLine}>Uploaded By: {item.uploadedBy}</Text>
                  <Text style={s.statusLine}>File: {item.sourceFile || 'Not available'}</Text>
                  <Text style={s.statusLine}>{item.periodText}  Employees: {item.employeesCount || 0}</Text>
                </View>
              ))}
            </View>

            {!!lastMessage && (
              <View style={s.successBox}>
                <Text style={s.successText}>{lastMessage}</Text>
              </View>
            )}

            {provider.mode === 'unknown' || provider.mode === 'transition' ? (
              <View style={s.infoBox}><Text style={s.infoText}>Schedule provider is being verified. Upload and sync are temporarily unavailable.</Text></View>
            ) : provider.mode === 'google' && activeTab === 'manual' ? (
              <View style={s.simpleSectionCard}>
                <Text style={s.simpleSectionTitle}>Verified workbook upload</Text>
                <Text style={s.simpleSectionCaption}>Sign in to the upload portal. Choose CC, GC, Ambulatory, Admin, Staff Data or Personnel Files and verify the Excel file name before uploading.</Text>
                <TouchableOpacity accessibilityRole="button" style={[s.uploadButton, !provider.portalEnabled && { opacity: 0.55 }]} disabled={!provider.portalEnabled} onPress={openGoogleUploadPortal}>
                  <Text style={s.uploadText}>{provider.portalEnabled ? 'Open DutySync Upload Portal' : 'Portal not enabled'}</Text>
                </TouchableOpacity>
                <Text style={s.simpleSectionCaption}>Check the upload receipt for the import result. Orientee Data remains app-managed.</Text>
              </View>
            ) : activeTab === 'manual' ? (
              <>
                <View style={s.infoBox}>
                  <Text style={s.infoText}>File name must include Personnel File, Admin, CC, GC, or Ambulatory.</Text>
                </View>

                <TouchableOpacity
                  style={[s.uploadButton, loading && { opacity: 0.7 }]}
                  onPress={pickAndImport}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={s.uploadText}>Upload Schedule Excel</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[s.multiUploadButton, loading && { opacity: 0.7 }]}
                  onPress={pickAndImportPersonnelFile}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  <Text style={s.multiUploadText}>Upload Personnel File</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[s.multiUploadButton, loading && { opacity: 0.7 }]}
                  onPress={pickAndImportMultiple}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  <Text style={s.multiUploadText}>Upload Multiple Schedule Files</Text>
                </TouchableOpacity>
              </>
            ) : activeTab === 'onedrive' ? (
              <OneDriveSyncPanel
                settings={syncSettings}
                setSettings={setSyncSettings}
                recentSyncEvents={recentSyncEvents}
                uploadStatuses={uploadStatuses}
                saving={savingSync}
                syncingNow={syncingNow}
                syncingByRoster={syncingByRoster}
                onSave={saveOneDriveSyncSettings}
                onSyncNow={requestOneDriveSyncNow}
                onSyncRoster={requestOneDriveSyncByRoster}
              />
            ) : (
              <GoogleDriveSyncPanel user={user} active={visible && activeTab === 'google_drive'} onImported={loadRosterUploadStatuses} provider={provider} freshProvider={freshProvider} />
            )}

            <TouchableOpacity style={s.cancelButton} onPress={onClose}>
              <Text style={s.cancelText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
          )}
        </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}


function getRosterTypeLabel(rosterType: string) {
  if (rosterType === 'personnel_file') return 'Personnel File';
  if (rosterType === 'staff_data') return 'Staff Data';
  if (rosterType === 'orientee_data') return 'Orientee Data';
  if (rosterType === 'cc') return 'CC Schedule';
  if (rosterType === 'gc') return 'GC Schedule';
  if (rosterType === 'ambulatory') return 'Ambulatory Schedule';
  if (rosterType === 'admin') return 'Admin Schedule';
  return String(rosterType).toUpperCase();
}

function formatSyncEventRosterType(rosterType: string) {
  const normalized = String(rosterType || '').trim().toLowerCase();
  if (!normalized) return '';
  return getRosterTypeLabel(normalized);
}

function getSyncEventFileName(data: any) {
  const direct = String(data?.originalFileName || data?.fileName || '').trim();
  if (direct && !/^UNKNOWN-schedule\.xlsx$/i.test(direct)) return direct;
  const normalized = String(data?.rosterType || '').trim().toLowerCase();
  if (normalized) {
    const label = getRosterTypeLabel(normalized);
    return label ? `${label}.xlsx` : 'Not available';
  }
  return direct || 'Not available';
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  return (
    <TouchableOpacity style={[s.tabBtn, active && s.tabBtnOn]} onPress={onPress} activeOpacity={0.85}>
      <Text style={[s.tabText, active && s.tabTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

function OneDriveSyncPanel({
  settings,
  setSettings,
  recentSyncEvents,
  uploadStatuses,
  saving,
  syncingNow,
  syncingByRoster,
  onSave,
  onSyncNow,
  onSyncRoster,
}: {
  settings: OneDriveSyncSettings;
  setSettings: React.Dispatch<React.SetStateAction<OneDriveSyncSettings>>;
  recentSyncEvents: RecentSyncEvent[];
  uploadStatuses: RosterUploadStatus[];
  saving: boolean;
  syncingNow: boolean;
  syncingByRoster: Record<string, boolean>;
  onSave: () => void;
  onSyncNow: () => void;
  onSyncRoster: (rosterType: UploadStatusKind) => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  const webhookUrl = 'https://us-central1-staff-request-app.cloudfunctions.net/oneDriveScheduleWebhook';
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [showSelectedSync, setShowSelectedSync] = React.useState(false);
  const [showTimeline, setShowTimeline] = React.useState(false);

  const overview = getSimpleSyncOverview(settings);
  const cleanMessage = sanitizeSyncMessage(settings.lastMessage);
  const importSummary = getFriendlyImportSummary(settings.lastImportResult);
  const orderedStatuses = UPLOAD_STATUS_TYPES
    .map((type) => uploadStatuses.find((item) => item.rosterType === type) || makeMissingStatus(type));

  return (
    <View>
      <View style={s.syncHeroCard}>
        <View style={s.syncHeroTopRow}>
          <View style={s.syncHeroTitleWrap}>
            <Text style={s.syncHeroEyebrow}>Schedule Sync</Text>
            <Text style={s.syncHeroTitle}>{overview.title}</Text>
            <Text style={s.syncHeroText}>{overview.text}</Text>
          </View>
          <View style={[s.syncHeroBadge, overview.kind === 'good' && s.syncHeroBadgeGood, overview.kind === 'busy' && s.syncHeroBadgeBusy, overview.kind === 'bad' && s.syncHeroBadgeBad, overview.kind === 'off' && s.syncHeroBadgeOff]}>
            <Text style={[s.syncHeroBadgeText, overview.kind === 'bad' && s.syncHeroBadgeTextBad, overview.kind === 'off' && s.syncHeroBadgeTextOff]}>{overview.badge}</Text>
          </View>
        </View>

        <View style={s.syncHeroMetaGrid}>
          <View style={s.syncHeroMetaItem}>
            <Text style={s.syncHeroMetaLabel}>Last sync</Text>
            <Text style={s.syncHeroMetaValue}>{formatUploadDate(settings.lastSyncAt)}</Text>
          </View>
          <View style={s.syncHeroMetaItem}>
            <Text style={s.syncHeroMetaLabel}>Last file</Text>
            <Text style={s.syncHeroMetaValue} numberOfLines={2}>{settings.lastFileName || 'Waiting for file'}</Text>
          </View>
        </View>

        {!!cleanMessage && <Text style={s.syncHeroMessage} numberOfLines={3} ellipsizeMode="tail">{cleanMessage}</Text>}
      </View>

      <TouchableOpacity style={[s.uploadButton, syncingNow && { opacity: 0.7 }]} onPress={onSyncNow} disabled={syncingNow} activeOpacity={0.85}>
        {syncingNow ? <ActivityIndicator color="#fff" /> : <Text style={s.uploadText}>Sync All Schedules</Text>}
      </TouchableOpacity>

      <TouchableOpacity style={s.secondarySyncButton} onPress={() => setShowSelectedSync((prev) => !prev)} activeOpacity={0.85}>
        <Text style={s.secondarySyncButtonText}>{showSelectedSync ? 'Hide Selected Sync' : 'Sync Selected Area'}</Text>
      </TouchableOpacity>

      {showSelectedSync && (
        <View style={s.rosterSyncGridClean}>
          {UPLOAD_STATUS_TYPES.map((type) => {
            const busy = !!syncingByRoster[type];
            return (
              <TouchableOpacity
                key={type}
                style={[s.rosterSyncBtnClean, busy && { opacity: 0.65 }]}
                onPress={() => onSyncRoster(type)}
                disabled={busy || syncingNow}
                activeOpacity={0.85}
              >
                {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'text')} /> : <Text style={s.rosterSyncBtnText}>{getShortRosterTypeLabel(type)}</Text>}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={s.simpleSectionCard}>
        <View style={s.simpleSectionHeader}>
          <View>
            <Text style={s.simpleSectionTitle}>Schedules and Directories</Text>
            <Text style={s.simpleSectionCaption}>Latest imported files and counted records.</Text>
          </View>
          <Text style={s.simpleSectionPill}>{orderedStatuses.filter((item) => item.status === 'Uploaded').length}/{UPLOAD_STATUS_TYPES.length} ready</Text>
        </View>

        {orderedStatuses.map((item) => (
          <View key={item.rosterType} style={s.cleanRosterCard}>
            <View style={s.cleanRosterTopRow}>
              <View style={s.cleanRosterNameWrap}>
                <Text style={s.cleanRosterTitle}>{getShortRosterTypeLabel(item.rosterType)}</Text>
                <Text style={s.cleanRosterMeta}>{item.uploadedAtText}</Text>
              </View>
              <Text style={[s.cleanRosterBadge, item.status === 'Uploaded' ? s.statusUploaded : s.statusMissing]}>{item.status === 'Uploaded' ? 'Imported' : 'Missing'}</Text>
            </View>
            <Text style={s.cleanRosterFile} numberOfLines={2}>{item.sourceFile || 'No file imported yet'}</Text>
            <View style={s.cleanRosterStatsRow}>
              <Text style={s.cleanRosterStat}>{Number(item.employeesCount || 0)} unique employees</Text>
              <Text style={s.cleanRosterStat}>{Number(item.rowsCount || 0)} records</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={s.simpleSectionCard}>
        <View style={s.simpleSectionHeader}>
          <View>
            <Text style={s.simpleSectionTitle}>Last result</Text>
            <Text style={s.simpleSectionCaption}>{importSummary}</Text>
          </View>
          <Text style={s.simpleSectionPill}>{formatSyncStatusForUser(settings.lastStatus)}</Text>
        </View>
      </View>

      <TouchableOpacity style={s.advancedToggle} onPress={() => setShowTimeline((prev) => !prev)} activeOpacity={0.8}>
        <Text style={s.advancedToggleText}>{showTimeline ? 'Hide recent activity' : 'Show recent activity'}</Text>
      </TouchableOpacity>

      {showTimeline && (
        <View style={s.timelineCard}>
          <Text style={s.timelineTitle}>Recent activity</Text>
          <View style={s.timelineList}>
            {recentSyncEvents.length ? recentSyncEvents.map((event) => (
              <View key={event.id} style={s.timelineItem}>
                <View style={s.timelineItemTop}>
                  <Text style={s.timelineFileName}>{event.fileName}</Text>
                  <Text style={[s.timelineBadge, getTimelineBadgeStyle(event.status, s)]}>{formatSyncEventStatus(event.status)}</Text>
                </View>
                <Text style={s.timelineItemMeta}>{event.rosterType ? `${event.rosterType} • ` : ''}{event.createdAtText}</Text>
                {!!event.message && <Text style={s.timelineMessage} numberOfLines={3} ellipsizeMode="tail">{sanitizeSyncMessage(event.message)}</Text>}
              </View>
            )) : (
              <Text style={s.timelineEmpty}>No recent sync activity yet.</Text>
            )}
          </View>
        </View>
      )}

      <TouchableOpacity style={s.advancedToggle} onPress={() => setShowAdvanced((prev) => !prev)} activeOpacity={0.8}>
        <Text style={s.advancedToggleText}>{showAdvanced ? 'Hide connection settings' : 'Connection settings'}</Text>
      </TouchableOpacity>

      {showAdvanced && (
        <View style={s.advancedCard}>
          <View style={s.connectionToggleRow}>
            <View>
              <Text style={s.syncLabel}>OneDrive connection</Text>
              <Text style={s.infoText}>{settings.enabled ? 'Enabled and waiting for schedule files.' : 'Paused. Files will not be imported automatically.'}</Text>
            </View>
            <TouchableOpacity style={[s.statusBadge, settings.enabled ? s.statusUploaded : s.statusMissing]} onPress={() => setSettings((prev) => ({ ...prev, enabled: !prev.enabled }))}>
              <Text style={[s.syncToggleText, { color: settings.enabled ? colors.sage : colors.coral }]}>{settings.enabled ? 'Enabled' : 'Paused'}</Text>
            </TouchableOpacity>
          </View>

          <SyncInput label="Folder Name" value={settings.folderName} onChangeText={(v: string) => setSettings((prev) => ({ ...prev, folderName: v }))} placeholder="RCA Schedules" />
          <SyncInput label="OneDrive Folder Link" value={settings.folderUrl} onChangeText={(v: string) => setSettings((prev) => ({ ...prev, folderUrl: v }))} placeholder="Paste folder sharing link" multiline />
          <SyncInput label="Webhook Secret" value={settings.webhookSecret} onChangeText={(v: string) => setSettings((prev) => ({ ...prev, webhookSecret: v }))} placeholder="Auto generated if empty" />

          <View style={s.advancedMetaBox}>
            <Text style={s.syncLabel}>Webhook URL</Text>
            <Text selectable style={s.advancedMetaText}>{webhookUrl}</Text>
          </View>

          <TouchableOpacity style={[s.saveBtn, (saving || syncingNow) && { opacity: 0.6 }]} onPress={onSave} disabled={saving || syncingNow}>
            {saving ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Text style={s.saveText}>Save connection</Text>}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function getShortRosterTypeLabel(rosterType: UploadStatusKind) {
  if (rosterType === 'cc') return 'CC';
  if (rosterType === 'gc') return 'GC';
  if (rosterType === 'ambulatory') return 'Ambulatory / ED / Tech';
  if (rosterType === 'admin') return 'Admin On Call';
  if (rosterType === 'personnel_file') return 'Personnel File';
  if (rosterType === 'staff_data') return 'Staff Data';
  if (rosterType === 'orientee_data') return 'Orientee Data';
  return String(rosterType).toUpperCase();
}

function getSimpleSyncOverview(settings: OneDriveSyncSettings) {
  const status = normalizeSyncStatus(settings.lastStatus);
  const message = sanitizeSyncMessage(settings.lastMessage);

  if (!settings.enabled) {
    return {
      kind: 'off' as const,
      badge: 'Paused',
      title: 'Sync is paused',
      text: 'Automatic schedule import is currently turned off.',
    };
  }

  if (status.includes('failed')) {
    return {
      kind: 'bad' as const,
      badge: 'Needs attention',
      title: 'Sync failed',
      text: message || 'The last import did not finish. Retry the affected schedule.',
    };
  }

  if (status.includes('importing') || status.includes('queued') || status.includes('sync requested') || status.includes('retry queued') || status.includes('received')) {
    return {
      kind: 'busy' as const,
      badge: 'Working',
      title: 'Sync in progress',
      text: 'DutySync is receiving or importing a schedule file.',
    };
  }

  if (status.includes('imported') || status.includes('no changes') || status.includes('cooldown')) {
    return {
      kind: 'good' as const,
      badge: 'Up to date',
      title: 'All schedules are up to date',
      text: 'The latest schedule import completed successfully.',
    };
  }

  return {
    kind: 'good' as const,
    badge: 'Ready',
    title: 'Ready to sync',
    text: 'Use Sync All Schedules or let OneDrive send the next file automatically.',
  };
}

function getFriendlyImportSummary(result: any) {
  if (!result) return 'Waiting for the first completed import.';
  const rows = Number(result.rowsCount || result.parseStats?.generatedRows || 0);
  const employeeRows = Number(result.parseStats?.employeeRows || 0);
  const uniqueEmployees = Number(result.employeesCount || result.employeeResult?.total || 0);
  const days = employeeRows ? Math.round(rows / employeeRows) : 0;
  const errors = Number(result.errorsCount || 0);
  const warnings = Number(result.warningsCount || 0);
  const parts = [];
  if (uniqueEmployees) parts.push(`${uniqueEmployees} unique employees`);
  if (employeeRows) parts.push(`${employeeRows} staff rows`);
  if (days) parts.push(`${days} days`);
  if (rows) parts.push(`${rows} records`);
  parts.push(`${errors} errors`);
  parts.push(`${warnings} notes`);
  return parts.join(' • ');
}

function SyncInput({ label, value, onChangeText, placeholder, multiline = false }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  return (
    <View style={s.syncField}>
      <Text style={s.syncLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder || label}
        placeholderTextColor={appearanceColor(colors.mutedText, 'placeholder')}
        multiline={multiline}
        autoCapitalize="none"
        style={[s.syncInput, multiline && s.syncInputMulti]}
      />
    </View>
  );
}

function SyncStatus({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  return (
    <View style={s.syncStatusItem}>
      <Text style={s.syncStatusLabel}>{label}</Text>
      <Text style={s.syncStatusValue}>{value}</Text>
    </View>
  );
}

function SyncLiveBanner({ settings }: { settings: OneDriveSyncSettings }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  const state = getSyncHealthState(settings);

  return (
    <View style={[s.liveBanner, state.kind === 'live' && s.liveBannerLive, state.kind === 'stuck' && s.liveBannerStuck, state.kind === 'done' && s.liveBannerDone]}>
      <View style={s.liveBannerRow}>
        <Text style={s.liveBannerTitle}>{state.label}</Text>
        <Text style={s.liveBannerPill}>{state.pill}</Text>
      </View>
      <Text style={s.liveBannerText}>{state.text}</Text>
    </View>
  );
}

function emptySyncSettings(): OneDriveSyncSettings {
  return {
    enabled: false,
    folderUrl: '',
    folderName: '',
    webhookSecret: '',
    lastStatus: 'Not configured',
    lastMessage: '',
    lastSyncAt: null,
    lastRequestedAt: null,
    lastFileName: '',
    lastImportResult: null,
    lastIssueErrors: [],
    lastIssueWarnings: [],
  };
}

function getSyncProgressPercent(status: string) {
  const value = String(status || '').toLowerCase();
  if (!value || value.includes('not configured') || value.includes('paused')) return 0;
  if (value.includes('retry queued')) return 25;
  if (value.includes('queued')) return 20;
  if (value.includes('sync requested')) return 15;
  if (value.includes('webhook received')) return 35;
  if (value.includes('received')) return 45;
  if (value.includes('importing')) return 65;
  if (value.includes('imported with issues')) return 100;
  if (value.includes('imported')) return 100;
  if (value.includes('schedule issues found')) return 100;
  if (value.includes('failed')) return 100;
  return 55;
}

function getSyncProgressLabel(status: string) {
  const percent = getSyncProgressPercent(status);
  if (percent === 0) return 'Idle';
  if (percent < 50) return 'In queue';
  if (percent < 100) return 'Processing';
  return 'Done';
}

function getImportSummary(result: any) {
  if (!result) return 'Waiting for the first completed import.';
  const employeeResult = result.employeeResult || {};
  const coverageResult = result.coverageResult || {};
  const swapIndexResult = result.swapIndexResult || {};
  const onCallResult = result.onCallResult || {};
  const parts = [
    `${Number(employeeResult.written || 0)} updated`,
    `${Number(employeeResult.skipped || 0)} unchanged`,
    `${Number(coverageResult.written || 0)} coverage`,
    `${Number(swapIndexResult.written || 0)} swaps`,
  ];
  if (Number(onCallResult.written || 0) > 0) parts.push(`${Number(onCallResult.written || 0)} on-call`);
  if (Number(result.errorsCount || 0) > 0 || Number(result.warningsCount || 0) > 0) {
    parts.push(`${Number(result.errorsCount || 0)} errors`);
    parts.push(`${Number(result.warningsCount || 0)} warnings`);
  }
  return parts.join(' • ');
}

function getSyncHealthState(settings: OneDriveSyncSettings) {
  const status = normalizeSyncStatus(settings.lastStatus);
  const now = Date.now();
  const requestedAt = toMillis(settings.lastRequestedAt);
  const syncAt = toMillis(settings.lastSyncAt);
  const requestedAgo = requestedAt ? now - requestedAt : null;
  const syncAgo = syncAt ? now - syncAt : null;
  const fiveMinutes = 5 * 60 * 1000;
  const fifteenMinutes = 15 * 60 * 1000;

  if (status.includes('imported')) {
    return {
      kind: 'done' as const,
      label: 'Sync completed',
      pill: 'Done',
      text: syncAgo !== null ? `Last completed ${formatRelativeMinutes(syncAgo)}.` : 'Last sync completed.',
    };
  }

  if (status.includes('failed')) {
    return {
      kind: 'stuck' as const,
      label: 'Sync failed',
      pill: 'Failed',
      text: sanitizeSyncMessage(settings.lastMessage) || 'The last sync attempt failed.',
    };
  }

  if (status.includes('importing')) {
    const stale = syncAgo !== null && syncAgo > fifteenMinutes;
    return {
      kind: stale ? 'stuck' as const : 'live' as const,
      label: stale ? 'Sync is taking longer than usual' : 'Sync is live',
      pill: stale ? 'Stuck?' : 'Live',
      text: stale
        ? `It has been ${formatRelativeMinutes(syncAgo)} since the last activity. Power Automate or the function may be stuck.`
        : `Processing now. Started ${syncAgo !== null ? formatRelativeMinutes(syncAgo) : 'recently'}.`,
    };
  }

  if (status.includes('queued') || status.includes('retry queued') || status.includes('sync requested')) {
    const stale = requestedAgo !== null && requestedAgo > fiveMinutes;
    return {
      kind: stale ? 'stuck' as const : 'live' as const,
      label: stale ? 'Queued too long' : 'Waiting in queue',
      pill: stale ? 'Stalled' : 'Queued',
      text: stale
        ? `The request has been waiting for ${formatRelativeMinutes(requestedAgo)}. Power Automate may not have picked it up.`
        : `The request was sent ${requestedAgo !== null ? formatRelativeMinutes(requestedAgo) : 'recently'}.`,
    };
  }

  if (status.includes('schedule issues found')) {
    return {
      kind: 'done' as const,
      label: 'Sync finished with issues',
      pill: 'Issues',
      text: sanitizeSyncMessage(settings.lastMessage) || 'The file was processed, but issues were found.',
    };
  }

  return {
    kind: 'live' as const,
    label: settings.enabled ? 'Ready' : 'Paused',
    pill: settings.enabled ? 'Ready' : 'Off',
    text: settings.enabled ? 'The connection is ready and waiting for the next file.' : 'Sync is currently paused.',
  };
}

function formatSyncEventStatus(status: string) {
  const value = normalizeSyncStatus(status);
  if (value === 'done') return 'Done';
  if (value.includes('imported')) return 'Done';
  if (value.includes('issues')) return 'Issues';
  if (value.includes('queued')) return 'Queued';
  if (value.includes('importing')) return 'Importing';
  if (value.includes('received_without_content')) return 'No content';
  if (value.includes('received')) return 'Received';
  if (value.includes('cooldown')) return 'Skipped';
  if (value.includes('failed')) return 'Failed';
  return value ? value.replace(/_/g, ' ') : 'Unknown';
}

function getTimelineBadgeStyle(status: string, s: typeof baseReviewedStyles) {
  const value = normalizeSyncStatus(status);
  if (value === 'done') return s.timelineBadgeDone;
  if (value.includes('imported')) return s.timelineBadgeDone;
  if (value.includes('issues')) return s.timelineBadgeIssues;
  if (value.includes('failed')) return s.timelineBadgeFailed;
  if (value.includes('cooldown')) return s.timelineBadgeMuted;
  if (value.includes('queued')) return s.timelineBadgeMuted;
  return s.timelineBadgeLive;
}

function normalizeSyncStatus(status: string) {
  return String(status || '').toLowerCase().trim();
}

function formatSyncStatusForUser(status: string) {
  const value = normalizeSyncStatus(status);
  if (!value || value.includes('not configured')) return 'Not configured';
  if (value === 'done') return 'Imported';
  if (value.includes('retry queued')) return 'Retry queued';
  if (value.includes('queued')) return 'Queued';
  if (value.includes('sync requested') || value.includes('force sync requested')) return 'Queued';
  if (value.includes('importing')) return 'Importing';
  if (value.includes('imported with issues')) return 'Imported (with issues)';
  if (value === 'imported' || value.includes('imported')) return 'Imported';
  if (value.includes('no changes')) return 'No changes';
  if (value.includes('cooldown')) return 'Skipped (cooldown)';
  if (value.includes('failed')) return 'Failed';
  if (value.includes('paused')) return 'Paused';
  return status || 'Ready';
}

function sanitizeSyncMessage(message: string) {
  const text = String(message || '').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (
    lower.includes('invalid-personnel-file') ||
    lower.includes('personnel file import failed') ||
    lower.includes('diagnostics:') ||
    lower.includes('normalizedheaders') ||
    lower.includes('first5rowspreview') ||
    lower.includes('detectedcolumns') ||
    lower.includes('could not find kfmc id') ||
    lower.includes('expiry date headers')
  ) {
    return 'Invalid Personnel Files.xlsx. Please upload the official Personnel file.';
  }
  if (lower.includes('deadline_exceeded') || lower.includes('deadline exceeded')) {
    return 'Timed out while importing a large file. DutySync will retry automatically. If this repeats, run a per-roster sync.';
  }
  return text.length > 220 ? `${text.slice(0, 217).trim()}...` : text;
}

function shouldHideSyncEvent(event: RecentSyncEvent) {
  const status = normalizeSyncStatus(event.status);
  const name = String(event.fileName || '').toLowerCase();
  if (status === 'received_without_content') return true;
  if (name.includes('health') || name.includes('heartbeat') || name.includes('ping')) return true;
  if (name === 'not available' && status.includes('received')) return true;
  return false;
}

function toMillis(value: any) {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

function formatRelativeMinutes(ms: number) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return 'less than a minute ago';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours === 1) return '1 hour ago';
  return `${hours} hours ago`;
}

function generateWebhookSecret() {
  return `ds_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function makeMissingStatus(rosterType: UploadStatusKind): RosterUploadStatus {
  return {
    rosterType,
    label: getRosterTypeLabel(rosterType),
    sourceFile: '',
    uploadedBy: 'Not available',
    uploadedByEmployeeId: '',
    uploadedAtText: 'Not uploaded',
    periodText: 'Period not available',
    rowsCount: 0,
    employeesCount: 0,
    status: 'Missing',
  };
}

function getEmptyUploadStatuses() {
  return UPLOAD_STATUS_TYPES.map(makeMissingStatus);
}

function formatUploadDate(value: any) {
  if (!value) return 'Not available';

  const date =
    typeof value?.toDate === 'function'
      ? value.toDate()
      : typeof value?.seconds === 'number'
        ? new Date(value.seconds * 1000)
        : new Date(value);

  if (Number.isNaN(date.getTime())) return 'Not available';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function findDuplicateRosterTypes(types: UploadStatusKind[]) {
  const counts: Record<string, number> = {};
  types.forEach((type) => {
    counts[type] = (counts[type] || 0) + 1;
  });
  return Object.keys(counts).filter((type) => counts[type] > 1) as UploadStatusKind[];
}

function canOverrideRosterIssues(user: any) {
  const role = String(user?.role || '').toLowerCase().replace(/[\s-]+/g, '_');
  return role === 'owner' || role === 'operation';
}

function isScheduleIssueOverrideError(error: any): error is ScheduleIssueOverrideError {
  return error?.name === 'ScheduleIssueOverrideError' && Array.isArray(error?.issues);
}

function confirmIssueOverride(error: ScheduleIssueOverrideError) {
  const errors = error.issues.filter((issue) => issue.severity === 'error');
  const warnings = error.issues.filter((issue) => issue.severity === 'warning');
  const preview = errors.slice(0, 3).map(formatRosterIssue).join('\n');

  return new Promise<boolean>((resolve) => {
    Alert.alert(
      'Schedule issues found',
      `${error.fileName}\n\nErrors: ${errors.length}\nWarnings: ${warnings.length}\n\n${preview}${errors.length > 3 ? '\n...' : ''}\n\nOwner/Operation can upload anyway. This approval will be saved in the upload log.`,
      [
        { text: 'Cancel Upload', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Upload Anyway', style: 'destructive', onPress: () => resolve(true) },
      ]
    );
  });
}


function todayIso() {
  return toIsoDate(new Date());
}





function detectRosterType(fileName: string): RosterType | null {
  const name = String(fileName || '').toLowerCase();

  if (name.includes('ambulatory') || /(^|[^a-z])amb([^a-z]|$)/.test(name)) return 'ambulatory';
  if (name.includes('admin')) return 'admin';
  if (name.includes('cc')) return 'cc';
  if (name.includes('gc')) return 'gc';

  return null;
}

function detectManualUploadKind(fileName: string): ManualUploadKind | null {
  const name = String(fileName || '').toLowerCase();
  if (name.includes('staff data') || name.includes('staff directory') || name.includes('staff-data')) {
    return 'staff_data';
  }
  if (name.includes('personnel file') || name.includes('personal file') || name.includes('personnel files') || name.includes('personal files') || /(^|[^a-z])pf([^a-z]|$)/.test(name) || /(^|[^a-z])files([^a-z]|$)/.test(name)) {
    return 'personnel_file';
  }
  return detectRosterType(fileName);
}

function normalizeText(value: any) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeShiftCode(value: any) {
  return normalizeScheduleCode(value);
}

function startsWithLetterCode(value: any) {
  return /^[A-Z]/.test(normalizeShiftCode(value));
}

function isValidationEligibleCode(value: any) {
  const code = normalizeShiftCode(value);
  return /^[A-Z]/.test(code) && !/^\d/.test(code);
}

function isSupervisorShiftCode(value: any) {
  return classifyScheduleCode(value).classification === 'supervisor';
}

type CoverageAnalysis = {
  shift: 'day' | 'night' | null;
  area: 'cc' | 'gc' | 'er' | null;
  clinic: 'pft' | 'pr' | 'bronchoscopy' | 'racd' | 'ambulatory' | null;
  effectiveRosterType: RosterType;
  isOff: boolean;
  isLeave: boolean;
};

function analyzeCoverageCode(rawCode: any, sourceRosterType: RosterType): CoverageAnalysis {
  const result = classifyScheduleCode(rawCode, { rosterType: sourceRosterType });
  const effectiveRosterType = result.area === 'cc' || result.area === 'gc'
    ? result.area
    : sourceRosterType;
  const clinic = ['pft', 'pr', 'bronchoscopy', 'racd', 'ambulatory'].includes(String(result.category || ''))
    ? result.category as CoverageAnalysis['clinic']
    : null;
  return {
    shift: result.shift,
    area: result.area as CoverageAnalysis['area'],
    clinic,
    effectiveRosterType,
    isOff: !result.normalizedCode || result.classification === 'off' || result.isOutOfService || result.isOrientee,
    isLeave: result.isLeave || result.classification === 'overtime',
  };
}

function stableStringify(value: any): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function makeRosterHash(docData: Omit<EmployeeRosterDoc, 'rosterHash'>) {
  const compactShifts: Record<string, any> = {};

  Object.keys(docData.shifts).sort().forEach((date) => {
    const s = docData.shifts[date];
    compactShifts[date] = {
      codeKey: s.codeKey,
      type: s.type,
      label: s.label || '',
      rosterType: s.rosterType || '',
      startTime: s.startTime || '',
      endTime: s.endTime || '',
    };
  });

  return stableStringify({
    rosterType: docData.rosterType,
    employeeIdNormalized: docData.employeeIdNormalized,
    employeeNameKey: docData.employeeNameKey,
    period: docData.period,
    year: docData.year,
    startDate: docData.startDate,
    endDate: docData.endDate,
    shifts: compactShifts,
  });
}

function makeSummaryHash(summary: Omit<CoverageSummary, 'summaryHash'>) {
  return stableStringify({
    date: summary.date,
    rosterType: summary.rosterType,
    ccDay: summary.ccDay,
    ccNight: summary.ccNight,
    gcDay: summary.gcDay,
    gcNight: summary.gcNight,
    erDay: summary.erDay,
    erNight: summary.erNight,
    activePftClinic: summary.activePftClinic,
    activePrClinic: summary.activePrClinic,
    activeBronchoscopyClinic: summary.activeBronchoscopyClinic,
    activeAmbulatoryClinic: summary.activeAmbulatoryClinic,
    racdCoordinator: summary.racdCoordinator,
    educator9D: summary.educator9D,
    supervisorDay: summary.supervisorDay,
    supervisorNight: summary.supervisorNight,
    adminDay: summary.adminDay,
    shortDay: summary.shortDay,
    educationShift: summary.educationShift,
    other: summary.other,
    vacation: summary.vacation,
    off: summary.off,
    totalRows: summary.totalRows,
  });
}

function makeSwapAvailabilityHash(summary: Omit<SwapAvailabilitySummary, 'hash'>) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    shift: summary.shift,
    candidates: summary.candidates.map((candidate) => ({
      employeeIdNormalized: candidate.employeeIdNormalized,
      shiftCode: candidate.shiftCode,
      area: candidate.area,
      workRunLength: candidate.workRunLength,
      workRunPosition: candidate.workRunPosition,
      isMiddleOfWorkRun: candidate.isMiddleOfWorkRun,
      hasSupervisorShift: candidate.hasSupervisorShift,
    })),
  });
}

function makeSwapDailyContextHash(summary: Omit<SwapDailyContextSummary, 'hash'>) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    employees: summary.employees.map((employee) => ({
      employeeIdNormalized: employee.employeeIdNormalized,
      shiftCode: employee.shiftCode,
      isWorking: employee.isWorking,
      prevWork: employee.prevWork,
      nextWork: employee.nextWork,
      workRunLength: employee.workRunLength,
      workRunPosition: employee.workRunPosition,
      hasSupervisorShift: employee.hasSupervisorShift,
    })),
  });
}

async function loadExistingDocsByIds(collectionName: string, ids: string[]) {
  const result = new Map<string, any>();
  const unique = Array.from(new Set(ids.filter(Boolean)));

  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30);
    const snap = await getDocs(query(collection(db, collectionName), where(documentId(), 'in', chunk)));
    snap.docs.forEach((docSnap) => {
      result.set(docSnap.id, docSnap.data());
    });
  }

  return result;
}

function parseWorkbook(
  workbook: XLSX.WorkBook,
  rosterType: RosterType,
  sourceFile: string
): ParsedRosterRow[] {
  const rows: ParsedRosterRow[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: true,
    });

    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, 'WEEKDAYS');
    const hijriRowIndex = findRowIndex(matrix, 'HIJRAH');
    const gregorianRowIndex = findRowIndex(matrix, 'GREGORIAN');

    if (!periodStartDate || weekdayRowIndex < 0 || gregorianRowIndex < 0) return;

    const dateColumns = ensureSixWeekDateColumns(matrix, getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex));
    if (dateColumns.length === 0) return;

    for (let r = gregorianRowIndex + 1; r < matrix.length; r++) {
      const firstCell = String(matrix[r]?.[0] || '').trim();
      const employee = parseEmployeeCell(firstCell);

      if (!employee.employeeIdNormalized) continue;

      dateColumns.forEach((col, index) => {
        const currentDate = new Date(periodStartDate);
        currentDate.setDate(periodStartDate.getDate() + index);

        const date = toIsoDate(currentDate);
        const shiftCode = normalizeShiftCode(matrix[r]?.[col] || '');
        const analysis = analyzeCoverageCode(shiftCode, rosterType);
        const effectiveRosterType = analysis.effectiveRosterType || rosterType;
        const shiftType = classifyShift(shiftCode);
        const time = getShiftTime(shiftCode);
        const periodInfo = getPeriodForDate(date);

        rows.push({
          rosterType,
          effectiveRosterType,
          employeeId: employee.employeeId,
          employeeIdNormalized: employee.employeeIdNormalized,
          employeeName: employee.employeeName,
          date,
          weekday: String(matrix[weekdayRowIndex]?.[col] || '').trim(),
          hijriDay: hijriRowIndex >= 0 ? String(matrix[hijriRowIndex]?.[col] || '').trim() : '',
          shiftCode,
          shiftType,
          shiftLabel: getShiftLabel(shiftCode, effectiveRosterType),
          startTime: time.startTime,
          endTime: time.endTime,
          period: periodInfo.period,
          year: periodInfo.year,
          sourceFile,
        });
      });
    }
  });

  return rows;
}

function analyzeRosterIssues(rows: ParsedRosterRow[], rosterType: RosterType): RosterIssue[] {
  const issues: RosterIssue[] = [];
  const employeeRows = new Map<string, ParsedRosterRow[]>();

  rows.forEach((row) => {
    if (!isValidationEligibleCode(row.shiftCode)) return;
    if (!employeeRows.has(row.employeeIdNormalized)) employeeRows.set(row.employeeIdNormalized, []);
    employeeRows.get(row.employeeIdNormalized)?.push(row);
  });

  employeeRows.forEach((employeeRoster) => {
    const sorted = [...employeeRoster].sort((a, b) => a.date.localeCompare(b.date));
    analyzeShiftRuns(sorted, rosterType).forEach((issue) => issues.push(issue));
  });

  return issues.slice(0, 100);
}

function buildCoverageReconciliationWarnings(rows: ParsedRosterRow[], rosterType: RosterType): RosterIssue[] {
  const grouped: Record<string, { totalRows: number; other: number; samples: string[] }> = {};

  rows.forEach((row) => {
    if (!grouped[row.date]) {
      grouped[row.date] = {
        totalRows: 0,
        other: 0,
        samples: [],
      };
    }

    grouped[row.date].totalRows++;

    const code = normalizeShiftCode(row.shiftCode);
    if (!code) return;

    const analysis = analyzeCoverageCode(code, rosterType);
    if (analysis.isLeave || analysis.isOff) return;
    if (isSupervisorShiftCode(code)) return;
    if (isEducation9DCode(code)) return;
    if (code.startsWith('9') || code.startsWith('6')) return;
    if (code === 'ED') return;
    if (analysis.shift || analysis.area || analysis.clinic) return;

    grouped[row.date].other++;
    if (grouped[row.date].samples.length < 5) {
      grouped[row.date].samples.push(code);
    }
  });

  return Object.entries(grouped)
    .filter(([, summary]) => summary.other > 0)
    .map(([date, summary]) => ({
      severity: 'warning',
      date,
      employeeName: '',
      message: `${date}: Excel total ${summary.totalRows} rows, ${summary.totalRows - summary.other} categorized rows, ${summary.other} uncategorized row(s).${summary.samples.length ? ` Sample codes: ${summary.samples.join(', ')}.` : ''}`,
    }));
}

function analyzeShiftRuns(sortedRows: ParsedRosterRow[], rosterType: RosterType): RosterIssue[] {
  const issues: RosterIssue[] = [];
  if (!sortedRows.length) return issues;
  const byDate = new Map<string, ParsedRosterRow[]>();
  sortedRows.forEach((row) => {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date)?.push(row);
  });

  const daily = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, dayRows]) => {
      const checkedRows = dayRows.filter((row) => isValidationEligibleCode(row.shiftCode) && !isSupervisorShiftCode(row.shiftCode));
      if (!checkedRows.length) {
        return {
          date,
          row: dayRows[0],
          isWork: false,
          isChecked: false,
        };
      }

      const workRow = checkedRows.find((row) => {
        const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
        return !!analysis.shift && !analysis.isOff && !analysis.isLeave;
      });
      return {
        date,
        row: workRow || checkedRows[0],
        isWork: !!workRow,
        isChecked: true,
      };
    });

  let index = 0;
  while (index < daily.length) {
    if (!daily[index].isChecked) {
      index++;
      continue;
    }

    const start = index;
    const isWork = daily[index].isWork;
    while (index + 1 < daily.length && daily[index + 1].isChecked && daily[index + 1].isWork === isWork) index++;
    const end = index;
    const length = end - start + 1;
    const first = daily[start].row;

    if (isWork && length === 1) {
      issues.push({
        severity: 'error',
        date: first.date,
        employeeId: first.employeeId,
        employeeName: first.employeeName,
        shiftCode: first.shiftCode,
        message: 'Single ON duty found. Both staff must not have a single duty ON.',
      });
    } else if (isWork && length > 4) {
      issues.push({
        severity: 'error',
        date: first.date,
        employeeId: first.employeeId,
        employeeName: first.employeeName,
        shiftCode: first.shiftCode,
        message: `More than 4 ON duties in a row (${length}).`,
      });
    } else if (!isWork && length === 1) {
      issues.push({
        severity: 'error',
        date: first.date,
        employeeId: first.employeeId,
        employeeName: first.employeeName,
        shiftCode: first.shiftCode,
        message: 'Single OFF found. Both staff should not have a single OFF.',
      });
    } else if (!isWork && length > 5) {
      issues.push({
        severity: 'error',
        date: first.date,
        employeeId: first.employeeId,
        employeeName: first.employeeName,
        shiftCode: first.shiftCode,
        message: `More than 5 OFF days/nights in a row (${length}).`,
      });
    }

    index++;
  }

  return issues;
}

function formatRosterIssue(issue: RosterIssue) {
  const parts = [issue.employeeName || issue.employeeId, issue.date, issue.shiftCode ? `Code ${issue.shiftCode}` : '', issue.message].filter(Boolean);
  return parts.join(' - ');
}




function isRosterDayCountCode(code: any) {
  return /^D\d*$/.test(normalizeShiftCode(code));
}

function isRosterNightCountCode(code: any) {
  return /^N\d*$/.test(normalizeShiftCode(code));
}

function getRosterCodeNumber(code: any) {
  const value = normalizeShiftCode(code);
  const match = value.match(/^[DN](\d+)$/);
  if (!match) return value === 'D' || value === 'N' ? 0 : -1;
  return Number(match[1]);
}

function isRosterErCode(code: any) {
  const value = normalizeShiftCode(code);
  if (!/^[DN]\d+$/.test(value)) return false;
  return getRosterCodeNumber(value) >= 40;
}

function getUploadUserName(user: any) {
  return String(user?.fullName || user?.employeeName || user?.name || user?.email || user?.employeeId || 'Operation Team').trim();
}

function getUploadUserId(user: any) {
  return String(user?.employeeId || user?.id || user?.email || '').trim();
}




function buildSwapWorkContext(rows: ParsedRosterRow[], rosterType: RosterType) {
  const byEmployee: Record<string, ParsedRosterRow[]> = {};

  rows.forEach((row) => {
    if (!byEmployee[row.employeeIdNormalized]) byEmployee[row.employeeIdNormalized] = [];
    byEmployee[row.employeeIdNormalized].push(row);
  });

  const result: Record<string, any> = {};

  Object.values(byEmployee).forEach((employeeRows) => {
    const sorted = [...employeeRows].sort((a, b) => a.date.localeCompare(b.date));
    const hasSupervisorShift = sorted.some((row) => isSupervisorShiftCode(row.shiftCode));
    const workFlags = sorted.map((row) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
      return !!analysis.shift && !analysis.isOff && !analysis.isLeave;
    });

    sorted.forEach((row, index) => {
      const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
      const isWorking = workFlags[index];
      let runStart = index;
      let runEnd = index;

      if (isWorking) {
        while (runStart > 0 && workFlags[runStart - 1]) runStart--;
        while (runEnd < workFlags.length - 1 && workFlags[runEnd + 1]) runEnd++;
      }

      const workRunLength = isWorking ? runEnd - runStart + 1 : 0;
      const workRunPosition = isWorking ? index - runStart + 1 : 0;

      result[`${row.employeeIdNormalized}_${row.date}`] = {
        shift: analysis.shift,
        isWorking,
        prevWork: !!workFlags[index - 1],
        nextWork: !!workFlags[index + 1],
        workRunLength,
        workRunPosition,
        isMiddleOfWorkRun: isWorking && workRunLength >= 3 && workRunPosition > 1 && workRunPosition < workRunLength,
        hasSupervisorShift,
      };
    });
  });

  return result;
}

function getSwapWorkContext(workContext: Record<string, any>, row: ParsedRosterRow) {
  return workContext[`${row.employeeIdNormalized}_${row.date}`] || {
    shift: null,
    isWorking: false,
    prevWork: false,
    nextWork: false,
    workRunLength: 0,
    workRunPosition: 0,
    isMiddleOfWorkRun: false,
    hasSupervisorShift: false,
  };
}



type ParsedOnCallDay = {
  date: string;
  onCallName: string;
  period: number;
  year: number;
  sourceFile: string;
  hash: string;
};

function parseOnCallDaily(workbook: XLSX.WorkBook, sourceFile: string): ParsedOnCallDay[] {
  const rows: ParsedOnCallDay[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, 'WEEKDAYS');
    const gregorianRowIndex = findRowIndex(matrix, 'GREGORIAN');
    if (!periodStartDate || weekdayRowIndex < 0 || gregorianRowIndex < 0) return;

    const dateColumns = ensureSixWeekDateColumns(matrix, getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex));
    if (!dateColumns.length) return;

    // On-call is not supervisor shift. It is stored in the Admin-On Call sheet row 11 only.
    // Excel row 11 = zero-based index 10. If the row is shifted in another template,
    // use the row immediately below the "On Call" label row.
    const labelRowIndex = matrix.findIndex((row) =>
      row.some((cell) => String(cell || '').trim().toLowerCase() === 'on call')
    );
    const onCallRowIndex = matrix[10]?.some((cell) => String(cell || '').trim()) ? 10 : labelRowIndex + 1;
    if (onCallRowIndex < 0 || onCallRowIndex >= matrix.length) return;

    let lastName = '';
    dateColumns.forEach((col, index) => {
      const raw = String(matrix[onCallRowIndex]?.[col] || '').trim();
      if (raw) lastName = raw;

      const currentDate = new Date(periodStartDate);
      currentDate.setDate(periodStartDate.getDate() + index);
      const date = toIsoDate(currentDate);
      const periodInfo = getPeriodForDate(date);
      const onCallName = lastName || '';
      const hash = stableStringify({ date, onCallName: normalizeText(onCallName), sourceFile, row: 11 });
      rows.push({ date, onCallName, period: periodInfo.period, year: periodInfo.year, sourceFile, hash });
    });
  });

  return rows;
}



function findRowIndex(matrix: any[][], keyword: string): number {
  return matrix.findIndex((row) =>
    row.some((cell) => String(cell || '').trim().toUpperCase() === keyword)
  );
}

function getDateColumns(matrix: any[][], gregorianRowIndex: number, weekdayRowIndex: number): number[] { const gregorianRow = matrix[gregorianRowIndex] || []; const weekdayRow = matrix[weekdayRowIndex] || []; let startCol = -1; for (let c = 1; c < gregorianRow.length; c++) { const dayNumber = Number(String(gregorianRow[c] || "").trim()); const weekday = String(weekdayRow[c] || "").trim(); if (dayNumber >= 1 && dayNumber <= 31 && weekday.length <= 3) { startCol = c; break; } } if (startCol < 0) return []; return Array.from({ length: 42 }, (_, i) => startCol + i); }

function parseEmployeeCell(cell: string) {
  const text = String(cell || '').trim();
  const match = text.match(/\((\d+)\)/);
  const employeeId = match ? match[1] : '';
  const employeeIdNormalized = normalizeEmployeeId(employeeId);

  const employeeName = text
    .replace(/\(\d+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    employeeName,
    employeeId,
    employeeIdNormalized,
  };
}

function extractPeriodStartDate(matrix: any[][]): Date | null {
  const joined = matrix
    .slice(0, 12)
    .flat()
    .map((x) => String(x || ''))
    .join(' ');

  const yearMatch = joined.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  if (!year) return null;

  const monthMatch = joined.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)/i
  );

  if (!monthMatch) return null;

  const monthText = monthMatch[1].toLowerCase();
  const month = MONTHS[monthText];
  if (month === undefined) return null;

  const afterMonth = joined.slice(joined.toLowerCase().indexOf(monthText));
  const dayMatch = afterMonth.match(/\b(\d{1,2})(st|nd|rd|th)?\b/i);
  const day = dayMatch ? Number(dayMatch[1]) : null;
  if (!day) return null;

  return new Date(year, month, day);
}

const baseReviewedStyles = StyleSheet.create({
  journeyCloseButton: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(6,27,53,0.42)',
    justifyContent: 'center',
    padding: 16,
  },
  modalKeyboardWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  modal: {
    maxHeight: '90%',
    backgroundColor: colors.cream,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.md,
  },
  tabBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  tabBtnOn: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  tabText: {
    ...typography.caption,
    color: colors.mutedText,
    fontWeight: '900',
  },
  tabTextOn: {
    color: '#FFFFFF',
  },
  title: {
    ...typography.h2,
    color: colors.text,
  },
  subTitle: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 4,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 18,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: colors.coral,
    fontSize: 26,
    lineHeight: 28,
    fontWeight: '900',
  },
  infoBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  infoTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: 6,
  },
  infoText: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 19,
  },

  statusBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  refreshButton: {
    backgroundColor: colors.coralSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  refreshText: {
    ...typography.caption,
    color: colors.coral,
    fontWeight: '900',
  },
  statusCard: {
    backgroundColor: colors.cream2,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
    marginTop: 8,
  },
  syncCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  syncField: {
    marginTop: 10,
  },
  syncLabel: {
    ...typography.caption,
    color: colors.mutedText,
    fontWeight: '900',
    marginBottom: 6,
  },
  syncInput: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream2,
    color: colors.text,
    paddingHorizontal: 12,
    fontWeight: '800',
  },
  syncInputMulti: {
    minHeight: 76,
    textAlignVertical: 'top',
    paddingTop: 10,
  },
  syncToggleText: {
    ...typography.caption,
    fontWeight: '900',
  },
  webhookBox: {
    marginTop: 12,
    backgroundColor: colors.cream2,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
  },
  webhookText: {
    ...typography.caption,
    color: colors.text,
    lineHeight: 18,
    fontWeight: '800',
  },
  syncStatusGrid: {
    gap: 8,
    marginTop: 12,
  },
  syncStatusItem: {
    backgroundColor: colors.cream2,
    borderRadius: 14,
    padding: 10,
  },
  syncStatusLabel: {
    ...typography.caption,
    color: colors.mutedText,
    fontWeight: '900',
  },
  syncStatusValue: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
    marginTop: 3,
    lineHeight: 18,
  },
  liveBanner: {
    marginTop: 12,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream2,
  },
  liveBannerLive: {
    backgroundColor: colors.blueSoft,
  },
  liveBannerStuck: {
    backgroundColor: colors.coralSoft,
  },
  liveBannerDone: {
    backgroundColor: colors.sageSoft,
  },
  liveBannerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  liveBannerTitle: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
  },
  liveBannerPill: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
  },
  liveBannerText: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 6,
    lineHeight: 18,
    fontWeight: '800',
  },
  progressWrap: {
    marginTop: 12,
    backgroundColor: colors.cream2,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  progressValue: {
    ...typography.caption,
    color: colors.mutedText,
    fontWeight: '900',
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: '#E8EAF0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.navy,
  },
  progressHint: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 8,
    lineHeight: 18,
    fontWeight: '800',
  },
  timelineCard: {
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  timelineHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  timelineTitle: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
  },
  timelineMeta: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 3,
    lineHeight: 18,
  },
  timelineList: {
    marginTop: 10,
    gap: 8,
  },
  timelineItem: {
    backgroundColor: colors.cream2,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  timelineItemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timelineFileName: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
    flex: 1,
    paddingRight: 8,
  },
  timelineBadge: {
    ...typography.caption,
    fontWeight: '900',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  timelineBadgeDone: {
    backgroundColor: colors.sageSoft,
    color: colors.sage,
  },
  timelineBadgeIssues: {
    backgroundColor: colors.coralSoft,
    color: colors.coral,
  },
  timelineBadgeFailed: {
    backgroundColor: colors.coralSoft,
    color: colors.coral,
  },
  timelineBadgeMuted: {
    backgroundColor: colors.blueSoft,
    color: colors.blue,
  },
  timelineBadgeLive: {
    backgroundColor: colors.blueSoft,
    color: colors.blue,
  },
  timelineItemMeta: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 4,
    lineHeight: 18,
    fontWeight: '800',
  },
  timelineMessage: {
    ...typography.caption,
    color: colors.text,
    marginTop: 6,
    lineHeight: 18,
    fontWeight: '800',
  },
  timelineEmpty: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 18,
    fontWeight: '800',
  },
  issuePreviewBox: {
    marginTop: 12,
    backgroundColor: colors.coralSoft,
    borderRadius: 16,
    padding: 12,
    gap: 4,
  },
  issueHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  issuePreviewTitle: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
  },
  issuePreviewMeta: {
    ...typography.caption,
    color: colors.coral,
    fontWeight: '900',
  },
  issuePreviewLine: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 18,
    fontWeight: '800',
  },
  issueToggleText: {
    ...typography.caption,
    color: colors.coral,
    fontWeight: '900',
  },
  advancedToggle: {
    marginTop: 12,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.blueSoft,
  },
  advancedToggleText: {
    ...typography.caption,
    color: colors.blue,
    fontWeight: '900',
  },
  advancedCard: {
    marginTop: 12,
    backgroundColor: colors.cream2,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  advancedMetaBox: {
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
  },
  advancedMetaText: {
    ...typography.caption,
    color: colors.text,
    lineHeight: 18,
    fontWeight: '800',
  },
  statusTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  statusTitle: {
    ...typography.h4,
    color: colors.text,
    flex: 1,
  },
  statusBadge: {
    ...typography.caption,
    fontWeight: '900',
    overflow: 'hidden',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statusUploaded: {
    color: colors.sage,
    backgroundColor: colors.sageSoft,
  },
  statusMissing: {
    color: colors.coral,
    backgroundColor: colors.coralSoft,
  },
  statusLine: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 18,
  },

  rulesBox: {
    backgroundColor: colors.blueSoft,
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 22,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  rule: {
    ...typography.caption,
    color: colors.text,
    marginBottom: 5,
  },
  successBox: {
    backgroundColor: colors.sageSoft,
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 22,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  successText: {
    ...typography.caption,
    color: colors.sage,
    fontWeight: '800',
  },
  uploadButton: {
    backgroundColor: colors.navy,
    borderRadius: 22,
    padding: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  uploadText: {
    ...typography.h4,
    color: '#FFFFFF',
  },
  rosterSyncGrid: {
    marginTop: 10,
    marginBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rosterSyncBtn: {
    minWidth: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rosterSyncBtnText: {
    ...typography.caption,
    color: colors.navy,
    fontWeight: '900',
    textAlign: 'center',
  },
  multiUploadButton: {
    backgroundColor: colors.coral,
    borderRadius: 22,
    padding: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  multiUploadText: {
    ...typography.h4,
    color: '#FFFFFF',
  },
  cancelButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  cancelText: {
    ...typography.h4,
    color: colors.mutedText,
  },
  syncHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  syncHeroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  syncHeroTitleWrap: {
    flex: 1,
  },
  syncHeroEyebrow: {
    ...typography.caption,
    color: colors.coral,
    fontWeight: '900',
    marginBottom: 4,
  },
  syncHeroTitle: {
    ...typography.h3,
    color: colors.text,
  },
  syncHeroText: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 19,
    marginTop: 6,
    fontWeight: '800',
  },
  syncHeroBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.blueSoft,
  },
  syncHeroBadgeGood: {
    backgroundColor: colors.sageSoft,
  },
  syncHeroBadgeBusy: {
    backgroundColor: colors.blueSoft,
  },
  syncHeroBadgeBad: {
    backgroundColor: colors.coralSoft,
  },
  syncHeroBadgeOff: {
    backgroundColor: colors.cream2,
  },
  syncHeroBadgeText: {
    ...typography.caption,
    color: colors.navy,
    fontWeight: '900',
  },
  syncHeroBadgeTextBad: {
    color: colors.coral,
  },
  syncHeroBadgeTextOff: {
    color: colors.mutedText,
  },
  syncHeroMetaGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  syncHeroMetaItem: {
    flex: 1,
    backgroundColor: colors.cream2,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  syncHeroMetaLabel: {
    ...typography.caption,
    color: colors.mutedText,
    fontWeight: '900',
    marginBottom: 4,
  },
  syncHeroMetaValue: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '900',
    lineHeight: 18,
  },
  syncHeroMessage: {
    ...typography.caption,
    color: colors.text,
    backgroundColor: colors.cream2,
    borderRadius: 14,
    padding: 10,
    marginTop: 10,
    lineHeight: 18,
    fontWeight: '800',
  },
  secondarySyncButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 14,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  secondarySyncButtonText: {
    ...typography.caption,
    color: colors.navy,
    fontWeight: '900',
  },
  rosterSyncGridClean: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.md,
  },
  rosterSyncBtnClean: {
    minWidth: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  simpleSectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  simpleSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
  },
  simpleSectionTitle: {
    ...typography.h4,
    color: colors.text,
  },
  simpleSectionCaption: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 18,
    marginTop: 3,
  },
  simpleSectionPill: {
    ...typography.caption,
    color: colors.navy,
    backgroundColor: colors.blueSoft,
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontWeight: '900',
  },
  cleanRosterCard: {
    backgroundColor: colors.cream2,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
    marginTop: 8,
  },
  cleanRosterTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cleanRosterNameWrap: {
    flex: 1,
  },
  cleanRosterTitle: {
    ...typography.h4,
    color: colors.text,
  },
  cleanRosterMeta: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 3,
    lineHeight: 17,
  },
  cleanRosterBadge: {
    ...typography.caption,
    fontWeight: '900',
    overflow: 'hidden',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  cleanRosterFile: {
    ...typography.caption,
    color: colors.text,
    marginTop: 8,
    lineHeight: 18,
    fontWeight: '800',
  },
  cleanRosterStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  cleanRosterStat: {
    ...typography.caption,
    color: colors.mutedText,
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontWeight: '900',
  },
  connectionToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
    marginBottom: 10,
  },
  ownerActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 10 },
  smallBtn: { flex: 1, minHeight: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { ...typography.caption, color: colors.coral, fontWeight: '900' },
  saveBtn: { flex: 1, minHeight: 48, borderRadius: 18, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  saveText: { ...typography.caption, color: colors.navy, fontWeight: '900' },
});
function ensureSixWeekDateColumns(matrix: any[][], columns: number[]) {
  const clean = [...new Set(columns)].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (clean.length >= 42) return clean.slice(0, 42);
  const result = [...clean];
  while (result.length < 42 && result.length > 0) {
    result.push(result[result.length - 1] + 1);
  }
  return result;
}

type GoogleSyncArea = 'cc' | 'gc' | 'ambulatory' | 'admin' | 'staff_data' | 'personnel_file';
type GoogleSyncRow = { status: string; code: string; fileName: string; updatedAtMs: number; lastAcceptedAtMs: number; errorsCount: number; warningsCount: number; history: { status: string; code: string; fileName: string; atMs: number }[] };
type WorkbookFreshnessStatus = {
  activeSource: 'google_drive' | 'onedrive' | 'manual_upload';
  sourceContentModifiedAt?: string;
  lastSuccessfulImportAt?: string;
  outcome?: 'unchanged' | 'imported' | 'source_unavailable' | 'latest_invalid' | 'freshness_conflict' | 'active_baseline_unverified';
};
type GoogleSyncStatus = {
  configured: boolean;
  autoEnabled: boolean;
  oneDriveEnabled: boolean;
  types: Record<GoogleSyncArea, GoogleSyncRow>;
  arbitration?: { enabled: boolean; rows: Partial<Record<GoogleSyncArea, WorkbookFreshnessStatus>> };
};
const WORKBOOK_SOURCE_LABELS = { google_drive: 'Google Drive', onedrive: 'OneDrive', manual_upload: 'Manual Upload' };
const FRESHNESS_STATUS_LABELS = {
  unchanged: 'Skipped · same content', imported: 'Imported', source_unavailable: 'Source unavailable',
  latest_invalid: 'Latest workbook failed validation', freshness_conflict: 'Conflicting versions',
  active_baseline_unverified: 'Active version needs verification',
};
const GOOGLE_SYNC_AREAS: GoogleSyncArea[] = ['cc', 'gc', 'ambulatory', 'admin', 'staff_data', 'personnel_file'];
const GOOGLE_STATUS_LABELS: Record<string, string> = { imported: 'Imported', unchanged: 'No changes', downloading: 'Downloading', importing: 'Importing', busy: 'Another import is active', failed: 'Failed', review_required: 'Review before retry', disabled: 'Disabled', queued: 'Queued', retry_queued: 'Retry queued', retired: 'Managed in Orientee Directory', paused: 'Import paused', onedrive_auto_active: 'OneDrive automatic sync is active' };

function GoogleDriveSyncPanel({ user, active, onImported, provider, freshProvider }: { user?: any; active: boolean; onImported: () => Promise<void>; provider: ProviderView; freshProvider: (expected: ProviderMode) => Promise<ProviderView> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rosterImport);
  const s = appearance.styles;
  const [settings, setSettings] = useState<GoogleSyncStatus | null>(null);
  const [googleProgress, setGoogleProgress] = useState<Partial<Record<GoogleSyncArea, 'checking' | 'syncing' | 'verified' | 'review'>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const mounted = React.useRef(true);
  const syncing = React.useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const owner = String(user?.role || '').trim().toLowerCase() === 'owner';
  const canSync = provider.mode === 'google' && settings?.configured === true && settings?.autoEnabled === true && settings?.oneDriveEnabled === false;
  async function call(payload: { action: 'status' } | { action: 'sync'; type: GoogleSyncArea; force: false }, timeout = 30000, expectedUid?: string): Promise<any> {
    const authUser = auth.currentUser;
    if (!authUser) throw new Error('Sign in again before using Google Drive sync.');
    const idToken = await authUser.getIdToken();
    if (payload.action === 'sync') await freshProvider('google');
    if (auth.currentUser?.uid !== authUser.uid || (expectedUid && expectedUid !== authUser.uid)) throw new Error('Your account changed. Sync stopped.');
    const callable = httpsCallable(cloudFunctions, 'googleDriveScheduleSyncApi', { timeout });
    return (await callable({ ...payload, idToken })).data;
  }
  async function refresh() {
    if (!owner || syncing.current) return;
    setBusy(true);
    try { setSettings(await call({ action: 'status' })); setNotice(''); }
    catch { setSettings(null); setNotice('Google Drive is not available. Check the server release or Owner access.'); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (active && owner) { void refresh(); } }, [active, owner, provider.mode]);
  const hasSyncInProgress = Object.values(googleProgress).some(phase => phase === 'checking' || phase === 'syncing');
  useEffect(() => {
    if (!active || !owner || !hasSyncInProgress) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let cancelled = false;
    let reading = false;
    const timer = setInterval(async () => {
      if (reading || cancelled || !syncing.current) return;
      reading = true;
      try {
        const result = await call({ action: 'status' }, 20000, uid);
        if (!cancelled && mounted.current && auth.currentUser?.uid === uid && syncing.current) setSettings(result);
      } catch {
        // Keep the last verified server status while the poll is retried.
      } finally {
        reading = false;
      }
    }, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [active, owner, hasSyncInProgress]);
  async function sync(areas: GoogleSyncArea[]) {
    if (!owner || busy || syncing.current || !canSync) return;
    syncing.current = true;
    setBusy(true); setNotice('');
    setGoogleProgress(previous => ({ ...previous, ...Object.fromEntries(areas.map(type => [type, 'checking'])) }));
    const results: string[] = [];
    let confirmed = 0;
    try {
      await freshProvider('google');
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Authentication is required.');
      const status = await call({ action: 'status' }, 30000, uid);
      if (status?.configured !== true || status?.autoEnabled !== true || status?.oneDriveEnabled !== false) throw new Error('Google Drive is not active on the server.');
      for (const type of areas) {
        if (!mounted.current) break;
        setNotice(`Syncing ${getRosterTypeLabel(type)}...`);
        setGoogleProgress(previous => ({ ...previous, [type]: 'syncing' }));
        const r = await call({ action: 'sync', type, force: false }, 540000, uid);
        const summary = summarizeGoogleResult(r, type);
        setGoogleProgress(previous => ({ ...previous, [type]: summary.ok && summary.count > 0 ? 'verified' : 'review' }));
        results.push(`${getRosterTypeLabel(type)}: ${summary.ok ? `Confirmed (${summary.count} scope(s))` : `Needs review (${summary.count} confirmed, ${summary.review} pending)`}`);
        if (!summary.ok) break;
        confirmed++;
      }
      setNotice([...results, ...(confirmed < areas.length ? ['Not all requested imports were confirmed. Review status before retrying.'] : [])].join('\n'));
      await onImported();
      try { setSettings(await call({ action: 'status' }, 30000, uid)); } catch { setSettings(null); }
    } catch { setSettings(null); setNotice([...results, 'Sync did not return a confirmed result. Refresh status before retrying.'].join('\n')); }
    finally {
      syncing.current = false;
      if (mounted.current) {
        setBusy(false);
        setGoogleProgress(previous => Object.fromEntries(Object.entries(previous).map(([type, phase]) => [type, phase === 'checking' || phase === 'syncing' ? 'review' : phase])));
      }
    }
  }
  if (!owner) return <View style={s.infoBox}><Text style={s.infoText}>Only Owner can request immediate Google Drive sync. Approved uploaders can use the upload portal when enabled.</Text></View>;
  return (
    <View style={s.statusBox}>
      <View style={s.statusHeaderRow}>
        <Text style={s.infoTitle}>Google Drive Sync</Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => { void refresh(); }} style={s.refreshButton}><Text style={s.refreshText}>Refresh</Text></TouchableOpacity>
      </View>
      <View style={s.infoBox}><Text style={s.infoText}>Uses one approved Google Drive folder for six workbook types. Automatic checks: 8 AM, 10 AM, 12 PM, 2 PM and 4 PM (Riyadh). Only changed content is imported.</Text></View>
      {!canSync && <View style={s.infoBox}><Text style={s.infoText}>{provider.mode !== 'google' ? 'Google Drive awaits the protected transition. Current import options remain available.' : 'Google Drive activation is not yet verified. Sync is disabled.'}</Text></View>}
      {!!settings && (
        <>
          <View style={s.statusCard}>
            <Text style={s.statusTitle}>Automatic sync: {canSync ? 'Google Drive' : settings.oneDriveEnabled ? 'OneDrive' : 'Pending verification'}</Text>
            <Text style={s.statusLine}>Provider changes are controlled by the protected server release.</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" disabled={busy || !canSync} style={[s.uploadButton, (busy || !canSync) && { opacity: 0.5 }]} onPress={() => { void sync(GOOGLE_SYNC_AREAS); }}><Text style={s.uploadText}>Sync All Files</Text></TouchableOpacity>
          <TouchableOpacity style={s.advancedToggle} onPress={() => setShowHistory(v => !v)}><Text style={s.advancedToggleText}>{showHistory ? 'Hide recent activity' : 'Show recent activity'}</Text></TouchableOpacity>
          {GOOGLE_SYNC_AREAS.map(type => {
            const row = settings.types?.[type];
            const freshness = settings.arbitration?.rows?.[type];
            return (
            <View key={type} style={s.statusCard}>
              <Text style={s.statusTitle}>{getRosterTypeLabel(type)}</Text>
              <Text style={s.statusLine}>{freshness?.outcome ? FRESHNESS_STATUS_LABELS[freshness.outcome] : GOOGLE_STATUS_LABELS[row?.status] || row?.status || 'Not synced'}</Text>
              {freshness && <>
                <Text style={s.statusLine}>Active source · {WORKBOOK_SOURCE_LABELS[freshness.activeSource]}</Text>
                <Text style={s.statusLine}>Source content updated · {formatUploadDate(freshness.sourceContentModifiedAt)}</Text>
                <Text style={s.statusLine}>Last successful import · {formatUploadDate(freshness.lastSuccessfulImportAt)}</Text>
              </>}
              {(googleProgress[type] === 'checking' || googleProgress[type] === 'syncing' || ['downloading', 'importing', 'queued', 'retry_queued', 'busy'].includes(row?.status || '')) && (
                <View style={s.progressWrap} accessibilityRole="progressbar" accessibilityLabel="Google Drive synchronization in progress">
                  <ActivityIndicator color={colors.coral} />
                  <Text style={s.progressHint}>{googleProgress[type] === 'checking' ? 'Checking current source and access…' : 'Synchronization is in progress. Waiting for server verification…'}</Text>
                </View>
              )}
              {googleProgress[type] === 'verified' && <Text accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: 100 }} style={s.statusLine}>100% · Verified by the synchronization service</Text>}
              {googleProgress[type] === 'review' && !busy && <Text style={s.statusLine}>Completion not confirmed. Refresh the server status before retrying.</Text>}
              {!!row?.fileName && <Text style={s.statusLine}>{row.fileName}</Text>}
              {!!row?.code && <Text style={s.statusLine}>Status code: {row.code}</Text>}
              {showHistory && (row?.history || []).map((entry, index) => <View key={`${entry.atMs}-${index}`} style={s.infoBox}><Text style={s.infoText}>{formatUploadDate(new Date(entry.atMs))}: {GOOGLE_STATUS_LABELS[entry.status] || entry.status}{entry.code ? ` (${entry.code})` : ''}</Text></View>)}
              {!!row?.lastAcceptedAtMs && <Text style={s.statusLine}>Last accepted: {formatUploadDate(new Date(row.lastAcceptedAtMs))}</Text>}
              {row && (row.errorsCount > 0 || row.warningsCount > 0) && <Text style={s.statusLine}>Issues: {row.errorsCount} error(s), {row.warningsCount} warning(s)</Text>}
              <TouchableOpacity accessibilityRole="button" disabled={busy || !canSync} style={[s.multiUploadButton, (busy || !canSync) && { opacity: 0.5 }]} onPress={() => { void sync([type]); }}><Text style={s.multiUploadText}>Sync</Text></TouchableOpacity>
            </View>
          ); })}
        </>
      )}
      {busy && <ActivityIndicator color={colors.coral} />}
      {!!notice && <View style={s.infoBox}><Text style={s.infoText}>{notice}</Text></View>}
    </View>
  );
}
