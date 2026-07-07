import React, { useEffect, useState } from 'react';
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
  TextInput,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as XLSX from 'xlsx';
import { httpsCallable } from 'firebase/functions';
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
  writeBatch,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

import { auth, cloudFunctions, db } from '../firebaseConfig';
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

type Props = {
  visible: boolean;
  onClose: () => void;
  user?: any;
};

type DirectoryUploadKind = 'personnel_file' | 'staff_data' | 'orientee_data';
type UploadStatusKind = RosterType | DirectoryUploadKind;
type ManualUploadKind = UploadStatusKind;

const SCHEDULE_UPLOAD_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];
const DIRECTORY_UPLOAD_TYPES: DirectoryUploadKind[] = ['personnel_file', 'staff_data', 'orientee_data'];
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

export default function RosterImport({ visible, onClose, user }: Props) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [lastMessage, setLastMessage] = useState('');
  const [uploadStatuses, setUploadStatuses] = useState<RosterUploadStatus[]>(getEmptyUploadStatuses());
  const [activeTab, setActiveTab] = useState<'manual' | 'onedrive'>('manual');
  const [syncSettings, setSyncSettings] = useState<OneDriveSyncSettings>(emptySyncSettings());
  const [recentSyncEvents, setRecentSyncEvents] = useState<RecentSyncEvent[]>([]);
  const [savingSync, setSavingSync] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncingByRoster, setSyncingByRoster] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (visible) {
      loadRosterUploadStatuses();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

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
  }, [visible]);

  useEffect(() => {
    if (!visible || activeTab !== 'onedrive') return;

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
  }, [visible, activeTab]);

  async function loadRosterUploadStatuses() {
    try {
      const rows = await Promise.all(
        SCHEDULE_UPLOAD_TYPES.map(async (rosterType) => {
          const snap = await getDocFromServer(doc(db, 'rosterUploads', rosterType));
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
      setSyncingByRoster((prev) => ({ ...prev, [key]: true }));
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Please sign in again before requesting a sync.');
      const idToken = await currentAuthUser.getIdToken(true);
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

  async function importRosterFile(file: any, uploadKind?: ManualUploadKind | null, options: { acceptScheduleIssues?: boolean } = {}) {
    const rosterType = uploadKind || detectManualUploadKind(file.name);

    if (!rosterType) {
      throw new Error(`${file.name}: file name must contain Personnel File, Staff Data, Orientee Data, Admin, CC, GC, or Ambulatory.`);
    }

    const base64 = await FileSystem.readAsStringAsync(file.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const idToken = await auth.currentUser?.getIdToken?.();
    if (!idToken) {
      throw new Error('Authentication is required. Please sign out and sign in again.');
    }

    const callable = httpsCallable(cloudFunctions, 'importScheduleManually');
    const response: any = await callable({
      fileName: file.name,
      fileContentBase64: base64,
      rosterTypeHint: rosterType,
      idToken,
      requestedByEmployeeId: getUploadUserId(user),
      requestedByName: getUploadUserName(user),
      acceptScheduleIssues: !!options.acceptScheduleIssues,
    });

    const result = response?.data?.result || response?.data || {};
    const effectiveType = String(result.rosterType || rosterType);
    return {
      rosterType: effectiveType,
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
      Alert.alert(`${getRosterTypeLabel(upload.rosterType)} uploaded`, upload.message);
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
      Alert.alert('Personnel File uploaded', upload.message);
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
        Alert.alert('Invalid file name', `These files could not be detected:\n${invalid.join('\n')}\n\nFile names must contain Personnel File, Staff Data, Orientee Data, Admin, CC, GC, or Ambulatory.`);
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
    <Modal visible={visible} animationType="slide" transparent>
      <View style={[s.overlay, { paddingTop: Math.max(16, insets.top + 12), paddingBottom: Math.max(16, insets.bottom + 12) }]}>
        <KeyboardAvoidingView style={s.modalKeyboardWrap} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[s.modal, { maxHeight: Platform.OS === 'ios' ? '86%' : '90%' }]}>
          <View style={s.header}>
            <View>
              <Text style={s.title}>Schedule Uploads</Text>
              <Text style={s.subTitle}>Admin, CC, GC, Ambulatory and Education</Text>
            </View>

            <TouchableOpacity onPress={onClose} style={s.closeButton}>
              <Text style={s.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={s.tabRow}>
              <TabButton label="Manual Upload" active={activeTab === 'manual'} onPress={() => setActiveTab('manual')} />
              <TabButton label="OneDrive Sync" active={activeTab === 'onedrive'} onPress={() => setActiveTab('onedrive')} />
            </View>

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

            {activeTab === 'manual' ? (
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
            ) : (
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
            )}

            <TouchableOpacity style={s.cancelButton} onPress={onClose}>
              <Text style={s.cancelText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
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
                {busy ? <ActivityIndicator color={colors.navy} /> : <Text style={s.rosterSyncBtnText}>{getShortRosterTypeLabel(type)}</Text>}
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
                  <Text style={[s.timelineBadge, getTimelineBadgeStyle(event.status)]}>{formatSyncEventStatus(event.status)}</Text>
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
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save connection</Text>}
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
  return (
    <View style={s.syncField}>
      <Text style={s.syncLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder || label}
        placeholderTextColor={colors.mutedText}
        multiline={multiline}
        autoCapitalize="none"
        style={[s.syncInput, multiline && s.syncInputMulti]}
      />
    </View>
  );
}

function SyncStatus({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.syncStatusItem}>
      <Text style={s.syncStatusLabel}>{label}</Text>
      <Text style={s.syncStatusValue}>{value}</Text>
    </View>
  );
}

function SyncLiveBanner({ settings }: { settings: OneDriveSyncSettings }) {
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

function getTimelineBadgeStyle(status: string) {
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

async function checkDailyUploadLimit(rosterType: RosterType) {
  const id = `${todayIso()}_${rosterType}`;
  const ref = doc(db, 'rosterUploadDailyLimits', id);
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : {};
  const lastUploadAt: any = data?.lastUploadAt || null;

  if (!lastUploadAt) return { allowed: true, count: Number(data?.count || 0) };

  const lastDate =
    typeof lastUploadAt?.toDate === 'function'
      ? lastUploadAt.toDate()
      : typeof lastUploadAt?.seconds === 'number'
        ? new Date(lastUploadAt.seconds * 1000)
        : new Date(lastUploadAt);

  const threeHours = 3 * 60 * 60 * 1000;
  const allowed = Number.isNaN(lastDate.getTime()) ? true : Date.now() - lastDate.getTime() >= threeHours;

  return { allowed, count: Number(data?.count || 0) };
}

async function incrementDailyUploadCount(rosterType: RosterType, sourceFile: string, count: number) {
  const id = `${todayIso()}_${rosterType}`;
  await setDoc(
    doc(db, 'rosterUploadDailyLimits', id),
    {
      date: todayIso(),
      rosterType,
      count,
      sourceFile,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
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
  if (name.includes('orientee data') || name.includes('orientee directory') || name.includes('orientee-data')) {
    return 'orientee_data';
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
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function startsWithLetterCode(value: any) {
  return /^[A-Z]/.test(normalizeShiftCode(value));
}

function isValidationEligibleCode(value: any) {
  const code = normalizeShiftCode(value);
  return /^[A-Z]/.test(code) && !/^\d/.test(code);
}

function isSupervisorShiftCode(value: any) {
  return SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(value));
}



const NON_COVERAGE_CODES = new Set([
  'R', 'EL', 'V', 'EF', 'EA', 'HL', 'ND', 'FD', 'RD', 'PB9', 'PB12', 'SL', 'TO', 'OT',
  'OR', 'PL', 'BL', 'STL', 'EXL', 'UL', 'DL', 'ML', 'PTL', 'MTL', 'MTEL',
  'ACL', 'MX', 'GSO', 'BLS', 'NRP', 'ACLS', 'PALS', 'O', 'OFF'
]);

const SUPERVISOR_SHIFT_CODES = new Set(['NS', 'PN', 'AN', 'DS', 'AD', 'PD']);
const EDUCATOR_9D_CODE = /^9D\d+$/i;

function cleanCodeToken(value: any) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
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
  const code = cleanCodeToken(rawCode);
  const words = String(rawCode || '').toUpperCase();
  const empty = !code;

  const base: CoverageAnalysis = {
    shift: null,
    area: null,
    clinic: null,
    effectiveRosterType: sourceRosterType,
    isOff: empty || code === 'O' || code === 'OFF',
    isLeave: false,
  };

  if (!code) return base;

  if (code === 'ED') {
    return { ...base, shift: 'day' };
  }

  if (NON_COVERAGE_CODES.has(code)) {
    return { ...base, isLeave: !base.isOff };
  }

  if (code.includes('AMBULATORY') || code.includes('AMB')) {
    return { ...base, shift: 'day', clinic: 'ambulatory' };
  }

  if (sourceRosterType === 'ambulatory') {
    if (['P1', 'P7', 'P11', 'P15'].includes(code)) return { ...base, shift: 'day', clinic: 'pft' };
    if (code === 'RH1') return { ...base, shift: 'day', clinic: 'pr' };
    if (code === 'BR1') return { ...base, shift: 'day', clinic: 'bronchoscopy' };
    if (code === 'C1') return { ...base, shift: 'day', clinic: 'racd' };
    if (code === 'CC') return { ...base, shift: 'day', area: 'cc', effectiveRosterType: 'cc' };
    if (code === 'GC') return { ...base, shift: 'day', area: 'gc', effectiveRosterType: 'gc' };
  }

  const compact = code.replace(/[-_/]/g, '');
  const hasAmbulatory = compact.includes('AMBULATORY') || compact.includes('AMB');
  const hasGC = /(^|[^A-Z])GC([^A-Z]|$)/.test(words) || compact.includes('GC');
  const hasCC = /(^|[^A-Z])CC([^A-Z]|$)/.test(words) || compact.includes('CC');
  const defaultArea = sourceRosterType === 'cc' || sourceRosterType === 'gc' ? sourceRosterType : null;

  if (hasAmbulatory) {
    return { ...base, shift: 'day', clinic: 'ambulatory' };
  }

  if (compact === 'CC' || (hasCC && !hasGC)) {
    return { ...base, shift: 'day', area: 'cc', effectiveRosterType: 'cc' };
  }

  if (compact === 'GC' || (hasGC && !hasCC)) {
    return { ...base, shift: 'day', area: 'gc', effectiveRosterType: 'gc' };
  }

  if (['DS', 'AD', 'PD'].includes(compact)) {
    return { ...base, shift: 'day', area: defaultArea };
  }

  if (['NS', 'AN', 'PN'].includes(compact)) {
    return { ...base, shift: 'night', area: defaultArea };
  }

  const erMatch = compact.match(/^([DN])(\d+)$/);
  if (erMatch && Number(erMatch[2]) >= 40) {
    return { ...base, shift: erMatch[1] === 'D' ? 'day' : 'night', area: 'er', effectiveRosterType: sourceRosterType };
  }

  if (/^DG\d*$/.test(compact) || (hasGC && (compact.startsWith('D') || compact.startsWith('GC') && compact.includes('D')))) return { ...base, shift: 'day', area: 'gc', effectiveRosterType: 'gc' };
  if (/^NG\d*$/.test(compact) || (hasGC && (compact.startsWith('N') || compact.startsWith('GC') && compact.includes('N')))) return { ...base, shift: 'night', area: 'gc', effectiveRosterType: 'gc' };
  if (/^DC\d*$/.test(compact) || (hasCC && (compact.startsWith('D') || compact.startsWith('CC') && compact.includes('D')))) return { ...base, shift: 'day', area: 'cc', effectiveRosterType: 'cc' };
  if (/^NC\d*$/.test(compact) || (hasCC && (compact.startsWith('N') || compact.startsWith('CC') && compact.includes('N')))) return { ...base, shift: 'night', area: 'cc', effectiveRosterType: 'cc' };

  if (compact === 'D' || /^D\d+$/.test(compact)) {
    if (sourceRosterType === 'cc') return { ...base, shift: 'day', area: 'cc' };
    if (sourceRosterType === 'gc') return { ...base, shift: 'day', area: 'gc' };
    return { ...base, shift: 'day', area: null };
  }

  if (compact === 'N' || /^N\d+$/.test(compact)) {
    if (sourceRosterType === 'cc') return { ...base, shift: 'night', area: 'cc' };
    if (sourceRosterType === 'gc') return { ...base, shift: 'night', area: 'gc' };
    return { ...base, shift: 'night', area: null };
  }

  if (['DAY', 'DAYS'].includes(compact)) {
    if (sourceRosterType === 'cc') return { ...base, shift: 'day', area: 'cc' };
    if (sourceRosterType === 'gc') return { ...base, shift: 'day', area: 'gc' };
    return { ...base, shift: 'day', area: null };
  }

  if (['NIGHT', 'NIGHTS'].includes(compact)) {
    if (sourceRosterType === 'cc') return { ...base, shift: 'night', area: 'cc' };
    if (sourceRosterType === 'gc') return { ...base, shift: 'night', area: 'gc' };
    return { ...base, shift: 'night', area: null };
  }

  if (compact.startsWith('9') || compact.startsWith('6')) {
    return { ...base, shift: 'day', area: null };
  }

  return base;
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
    if (SUPERVISOR_SHIFT_CODES.has(code)) return;
    if (EDUCATOR_9D_CODE.test(code)) return;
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

async function saveEmployeeRosters(rows: ParsedRosterRow[], uploadKey: string) {
  const grouped: Record<string, Omit<EmployeeRosterDoc, 'rosterHash'>> = {};

  rows.forEach((row) => {
    const docId = `${row.rosterType}_${row.employeeIdNormalized}_${row.year}_p${row.period}`;

    if (!grouped[docId]) {
      grouped[docId] = {
        rosterType: row.rosterType,
        employeeId: row.employeeId,
        employeeIdNormalized: row.employeeIdNormalized,
        employeeName: row.employeeName,
        employeeNameKey: normalizeText(row.employeeName),
        period: row.period,
        year: row.year,
        startDate: row.date,
        endDate: row.date,
        sourceFile: row.sourceFile,
        shifts: {},
      };
    }

    if (row.date < grouped[docId].startDate) grouped[docId].startDate = row.date;
    if (row.date > grouped[docId].endDate) grouped[docId].endDate = row.date;

    const codeKey = normalizeShiftCode(row.shiftCode);

    grouped[docId].shifts[row.date] = {
      code: row.shiftCode,
      codeKey,
      type: row.shiftType,
      label: row.shiftLabel,
      startTime: row.startTime,
      endTime: row.endTime,
      rosterType: row.effectiveRosterType || row.rosterType,
      period: row.period,
      year: row.year,
    };
  });

  const entries = Object.entries(grouped).map(([docId, data]) => {
    const rosterHash = makeRosterHash(data);
    return [docId, { ...data, rosterHash }] as const;
  });

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;
  const existingDocs = await loadExistingDocsByIds('employeeRosters', entries.map(([docId]) => docId));

  for (const [docId, data] of entries) {
    const ref = doc(db, 'employeeRosters', docId);
    const existing = existingDocs.get(docId);
    const oldHash = existing ? String(existing.rosterHash || '') : '';

    if (oldHash === data.rosterHash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...data,
        uploadKey,
        uploadedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  const expectedDocIds = new Set(entries.map(([docId]) => docId));
  const first = rows[0];
  let deleted = 0;

  if (first) {
    const existingSnap = await getDocs(query(
      collection(db, 'employeeRosters'),
      where('rosterType', '==', first.rosterType),
      where('period', '==', first.period),
      where('year', '==', first.year)
    ));

    let deleteBatch = writeBatch(db);
    let deletePending = 0;

    for (const existingDoc of existingSnap.docs) {
      if (expectedDocIds.has(existingDoc.id)) continue;
      deleteBatch.delete(existingDoc.ref);
      deleted++;
      deletePending++;
      if (deletePending >= 400) {
        await deleteBatch.commit();
        deleteBatch = writeBatch(db);
        deletePending = 0;
      }
    }

    if (deletePending > 0) await deleteBatch.commit();
  }

  return { total: entries.length, written, skipped, deleted };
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
async function saveCoverageSummaries(rows: ParsedRosterRow[], rosterType: RosterType, sourceFile: string) {
  const grouped: Record<string, Omit<CoverageSummary, 'summaryHash'>> = {};

  rows.forEach((row) => {
    if (!grouped[row.date]) {
      grouped[row.date] = {
        date: row.date,
        rosterType,
        ccDay: 0,
        ccNight: 0,
        gcDay: 0,
        gcNight: 0,
        erDay: 0,
        erNight: 0,
        activePftClinic: 0,
        activePrClinic: 0,
        activeBronchoscopyClinic: 0,
        activeAmbulatoryClinic: 0,
        racdCoordinator: 0,
        educator9D: 0,
        supervisorDay: 0,
        supervisorNight: 0,
        adminDay: 0,
        shortDay: 0,
        educationShift: 0,
        other: 0,
        vacation: 0,
        off: 0,
        totalRows: 0,
        sourceFile,
      };
    }

    grouped[row.date].totalRows++;

    const code = normalizeShiftCode(row.shiftCode);

    if (!code) {
      grouped[row.date].off++;
      return;
    }

    const analysis = analyzeCoverageCode(code, rosterType);

    if (analysis.isLeave) {
      grouped[row.date].vacation++;
      return;
    }

    if (analysis.isOff) {
      grouped[row.date].off++;
      return;
    }

    if (SUPERVISOR_SHIFT_CODES.has(code)) {
      if (['DS', 'AD', 'PD'].includes(code)) grouped[row.date].supervisorDay++;
      if (['NS', 'AN', 'PN'].includes(code)) grouped[row.date].supervisorNight++;
      return;
    }

    if (code === 'ED') {
      grouped[row.date].educationShift++;
      return;
    }

    if (EDUCATOR_9D_CODE.test(code)) {
      grouped[row.date].educator9D++;
      return;
    }

    if (code.startsWith('9')) {
      grouped[row.date].adminDay++;
      return;
    }

    if (code.startsWith('6')) {
      grouped[row.date].shortDay++;
      return;
    }

    if (analysis.clinic === 'pft') grouped[row.date].activePftClinic++;
    if (analysis.clinic === 'pr') grouped[row.date].activePrClinic++;
    if (analysis.clinic === 'bronchoscopy') grouped[row.date].activeBronchoscopyClinic++;
    if (analysis.clinic === 'ambulatory') grouped[row.date].activeAmbulatoryClinic++;
    if (analysis.clinic === 'racd') grouped[row.date].racdCoordinator++;

    if (analysis.area === 'er' && analysis.shift === 'day') grouped[row.date].erDay++;
    if (analysis.area === 'er' && analysis.shift === 'night') grouped[row.date].erNight++;
    if (analysis.area === 'cc' && analysis.shift === 'day') grouped[row.date].ccDay++;
    if (analysis.area === 'cc' && analysis.shift === 'night') grouped[row.date].ccNight++;
    if (analysis.area === 'gc' && analysis.shift === 'day') grouped[row.date].gcDay++;
    if (analysis.area === 'gc' && analysis.shift === 'night') grouped[row.date].gcNight++;

    if (
      !analysis.shift &&
      !analysis.area &&
      !analysis.clinic &&
      code !== 'ED' &&
      !code.startsWith('9') &&
      !code.startsWith('6') &&
      !SUPERVISOR_SHIFT_CODES.has(code)
    ) {
      grouped[row.date].other++;
    }
  });

  const entries = Object.values(grouped).map((summary) => ({
    ...summary,
    summaryHash: makeSummaryHash(summary),
  }));

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;
  const existingDocs = await loadExistingDocsByIds('rosterDailyCoverage', entries.map((summary) => `${summary.date}_${rosterType}`));

  for (const summary of entries) {
    const ref = doc(db, 'rosterDailyCoverage', `${summary.date}_${rosterType}`);
    const existing = existingDocs.get(`${summary.date}_${rosterType}`);
    const oldHash = existing ? String(existing.summaryHash || '') : '';

    if (oldHash === summary.summaryHash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...summary,
        uploadedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  return { total: entries.length, written, skipped };
}

async function saveSwapAvailabilityIndex(rows: ParsedRosterRow[], rosterType: RosterType, sourceFile: string) {
  const grouped: Record<string, Omit<SwapAvailabilitySummary, 'hash'>> = {};
  const contextGrouped: Record<string, Omit<SwapDailyContextSummary, 'hash'>> = {};
  const seenByGroup: Record<string, Set<string>> = {};
  const workContext = buildSwapWorkContext(rows, rosterType);

  rows.forEach((row) => {
    const analysis = analyzeCoverageCode(row.shiftCode, rosterType);
    const context = getSwapWorkContext(workContext, row);
    const contextId = `${row.date}_${rosterType}_context`;

    if (!contextGrouped[contextId]) {
      contextGrouped[contextId] = {
        id: contextId,
        date: row.date,
        rosterType,
        sourceFile,
        employees: [],
      };
    }

    contextGrouped[contextId].employees.push({
      employeeId: row.employeeId,
      employeeIdNormalized: row.employeeIdNormalized,
      employeeName: row.employeeName,
      rosterType: row.effectiveRosterType || row.rosterType,
      shiftCode: row.shiftCode,
      shiftLabel: row.shiftLabel,
      shift: context.shift,
      isWorking: context.isWorking,
      prevWork: context.prevWork,
      nextWork: context.nextWork,
      workRunLength: context.workRunLength,
      workRunPosition: context.workRunPosition,
      hasSupervisorShift: context.hasSupervisorShift,
    });

    if (!analysis.shift || analysis.isOff || analysis.isLeave) return;

    const id = `${row.date}_${rosterType}_${analysis.shift}`;
    if (!grouped[id]) {
      grouped[id] = {
        id,
        date: row.date,
        rosterType,
        shift: analysis.shift,
        sourceFile,
        candidates: [],
      };
      seenByGroup[id] = new Set<string>();
    }

    if (seenByGroup[id].has(row.employeeIdNormalized)) return;
    seenByGroup[id].add(row.employeeIdNormalized);

    grouped[id].candidates.push({
      employeeId: row.employeeId,
      employeeIdNormalized: row.employeeIdNormalized,
      employeeName: row.employeeName,
      rosterType: row.effectiveRosterType || row.rosterType,
      sourceRosterType: row.rosterType,
      area: analysis.area || analysis.clinic || row.effectiveRosterType || row.rosterType,
      shiftCode: row.shiftCode,
      shiftLabel: row.shiftLabel,
      date: row.date,
      shift: analysis.shift,
      prevWork: context.prevWork,
      nextWork: context.nextWork,
      workRunLength: context.workRunLength,
      workRunPosition: context.workRunPosition,
      isMiddleOfWorkRun: context.isMiddleOfWorkRun,
      hasSupervisorShift: context.hasSupervisorShift,
    });
  });

  const entries = Object.values(grouped).map((summary) => {
    summary.candidates.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
    return {
      ...summary,
      hash: makeSwapAvailabilityHash(summary),
    };
  });

  const contextEntries = Object.values(contextGrouped).map((summary) => {
    summary.employees.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
    return {
      ...summary,
      hash: makeSwapDailyContextHash(summary),
    };
  });

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;
  const existingDocs = await loadExistingDocsByIds('swapAvailabilityIndex', [
    ...entries.map((summary) => summary.id),
    ...contextEntries.map((summary) => summary.id),
  ]);

  for (const summary of entries) {
    const ref = doc(db, 'swapAvailabilityIndex', summary.id);
    const existing = existingDocs.get(summary.id);
    const oldHash = existing ? String(existing.hash || '') : '';

    if (oldHash === summary.hash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...summary,
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  for (const summary of contextEntries) {
    const ref = doc(db, 'swapAvailabilityIndex', summary.id);
    const existing = existingDocs.get(summary.id);
    const oldHash = existing ? String(existing.hash || '') : '';

    if (oldHash === summary.hash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...summary,
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  return { total: entries.length, written, skipped };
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
    const hasSupervisorShift = sorted.some((row) => SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(row.shiftCode)));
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

async function saveOnCallDaily(rows: ParsedOnCallDay[]) {
  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;
  const existingDocs = await loadExistingDocsByIds('onCallDaily', rows.map((row) => row.date));

  for (const row of rows) {
    const ref = doc(db, 'onCallDaily', row.date);
    const existing = existingDocs.get(row.date);
    const oldHash = existing ? String(existing.hash || '') : '';
    if (oldHash === row.hash) { skipped++; continue; }

    batch.set(ref, {
      ...row,
      updatedAt: serverTimestamp(),
    }, { merge: false });
    written++;
    pending++;
    if (pending >= 400) { await batch.commit(); batch = writeBatch(db); pending = 0; }
  }
  if (pending > 0) await batch.commit();
  return { total: rows.length, written, skipped };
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

const s = StyleSheet.create({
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
  saveText: { ...typography.caption, color: '#FFFFFF', fontWeight: '900' },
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
