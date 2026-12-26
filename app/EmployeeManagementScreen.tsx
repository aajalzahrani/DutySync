import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import DateTimePicker from './components/SemanticDateTimePicker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as MailComposer from 'expo-mail-composer';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import { httpsCallable } from './viewAs/guardedFunctions';
import { auth, cloudFunctions } from './firebaseConfig';
import { colors, shadow } from './theme';
import ManpowerCalendarCard from './manpower/ManpowerCalendarCard';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import { FieldRow, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  loadActiveEmployeeAuthorityExportRecords,
  loadManpowerChairpersons,
  saveManpowerChairperson,
  type ManpowerChairpersonConfiguration,
  type ManpowerChairpersonDepartment,
  lookupEmployeeAuthorityRecords,
  resolveEmployeeAuthorityManagerName,
  releaseEmployeeDeviceBindings,
  searchEmployeeAuthorityRecords,
  setEmployeeShowcaseAuthority,
  upsertEmployeeAuthorityRecords,
} from './employeeAuthorityService';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import {
  canonicalEmployeeId,
  employeeNameKey,
  getEmployeeSourceView,
  INVALID_EMPLOYEE_ID_MESSAGE,
  normalizeEmployeeEmail,
  normalizeEmployeeIsoDate,
  normalizeEmployeeName,
  resolveEffectiveEmployeeFields,
  riyadhTodayIso,
} from './employeeAccess';
import {
  EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE,
  EXECUTIVE_SHOWCASE_DURATION_MINUTES,
  EXECUTIVE_SHOWCASE_FEATURE_META,
  executiveShowcaseAssignmentFromConfig,
  normalizeExecutiveShowcaseConfig,
  type ExecutiveShowcaseConfig,
  type ExecutiveShowcaseEmployeeAssignment,
  type ExecutiveShowcaseFeatureKey,
} from './showcase/executiveShowcaseTypes';
import {
  EXECUTIVE_SHOWCASE_PROTECTED_PRIMARY_OWNER_EMPLOYEE_ID as PRIMARY_OWNER_EMPLOYEE_ID,
  getExecutiveShowcaseConfigFromEmployee,
  isExecutiveShowcaseAccountReady,
  isExecutiveShowcaseProtectedPrimaryOwner,
  isSameExecutiveShowcaseAccount,
} from './showcase/executiveShowcaseAssignment';

const REQUIRED_HEADERS = ['Employee ID', 'Employee Name', 'Line Manager Employee ID', 'Role', 'Email'];
const VALID_ROLES = ['employee', 'orientee', 'supervisor', 'owner', 'line_manager', 'operation'];
const DEFAULT_EMAIL_DOMAIN = 'kfmc.med.sa';
// Disabled until the guarded backend and Firestore rules ship together.
const MANPOWER_CHAIRPERSON_SETTINGS_ENABLED: boolean = true;
const MANPOWER_CHAIRPERSON_DEPARTMENTS: Array<{ key: ManpowerChairpersonDepartment; label: string }> = [
  {key:'critical_care', label:'Critical Care'},
  {key:'general_care', label:'General Care'},
  {key:'ambulatory', label:'Ambulatory'},
];

const ROLE_LABELS: Record<string, string> = {
  employee: 'Employee',
  orientee: 'Orientee',
  supervisor: 'Supervisor',
  owner: 'Owner',
  line_manager: 'Line Manager',
  operation: 'Operation',
};

type ParsedEmployee = {
  employeeId: string;
  fullName: string;
  lineManagerEmployeeId: string;
  role: string;
  email: string;
  _error?: string;
};

type EmployeeRecord = {
  _docId: string;
  employeeId: string;
  employeeIdNormalized?: string;
  employeeIdRaw?: string;
  fullName: string;
  employeeName?: string;
  email: string;
  role: string;
  lineManagerEmployeeId?: string;
  lineManagerId?: string;
  lineManagerName?: string;
  isActive?: boolean;
  accessApproved?: boolean;
  manuallyDisabled?: boolean;
  accountStatus?: string;
  hasAuthUid?: boolean;
  staffActive?: boolean;
  staffSourceActive?: boolean;
  orienteeSourceActive?: boolean;
  effectivePersonType?: string | null;
  effectiveAccessStartDate?: string | null;
  effectiveAccessEndDate?: string | null;
  effectiveAccessActive?: boolean;
  identitySyncVersion?: number;
  staffProfile?: any;
  orienteeProfileSummary?: any;
  manualOverrides?: Record<string, any>;
  accessExperience?: string;
  executiveShowcase?: ExecutiveShowcaseEmployeeAssignment | null;
  executiveShowcaseUpdatedBy?: string;
};

type Summary = {
  total: number;
  added: number;
  updated: number;
  skipped: number;
  roleIgnored: number;
  deleted: number;
};

type EditForm = {
  employeeId: string;
  fullName: string;
  email: string;
  lineManagerEmployeeId: string;
  role: string;
  lastWorkingDate: string;
  startDate: string;
  finishDate: string;
};

type OverrideField = 'fullName' | 'email' | 'lastWorkingDate' | 'startDate' | 'finishDate';
type DateField = 'lastWorkingDate' | 'startDate' | 'finishDate';

export default function EmployeeManagementScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.employeeManagement);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const isOwner = currentRole === 'owner';
  const isPrimaryOwner = normalizeEmployeeIdForSafety(user?.employeeId || user?.id) === PRIMARY_OWNER_EMPLOYEE_ID;
  const manpowerRuntime = useManpowerRuntimeRelease(isPrimaryOwner);
  const canManage = isOwner || currentRole === 'operation';

  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<EmployeeRecord[]>([]);
  const [selected, setSelected] = useState<EmployeeRecord | null>(null);
  const [edit, setEdit] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingShowcase, setSavingShowcase] = useState(false);
  const [releasingDevices, setReleasingDevices] = useState(false);
  const [showcaseEnabled, setShowcaseEnabled] = useState(false);
  const [showcaseConfig, setShowcaseConfig] = useState<ExecutiveShowcaseConfig>(() => normalizeExecutiveShowcaseConfig(null));
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [datePicker, setDatePicker] = useState<{ field: DateField; value: Date } | null>(null);
  const [chairpersonConfig, setChairpersonConfig] = useState<ManpowerChairpersonConfiguration | null>(null);
  const [chairpersonLoading, setChairpersonLoading] = useState(false);
  const [chairpersonSaving, setChairpersonSaving] = useState(false);
  const [chairpersonError, setChairpersonError] = useState('');

  async function refreshChairpersons() {
    if (!isOwner || !manpowerRuntime.configurationAvailable || !MANPOWER_CHAIRPERSON_SETTINGS_ENABLED) return;
    setChairpersonLoading(true);
    setChairpersonError('');
    try { setChairpersonConfig(await loadManpowerChairpersons()); }
    catch { setChairpersonConfig(null); setChairpersonError('Could not load department assignments.'); }
    finally { setChairpersonLoading(false); }
  }

  async function updateChairperson(department: ManpowerChairpersonDepartment) {
    if (!isOwner || !MANPOWER_CHAIRPERSON_SETTINGS_ENABLED || !selected || !chairpersonConfig || chairpersonSaving) return;
    const alreadyAssigned = chairpersonConfig.assignments[department]?.employeeDocumentId === selected._docId;
    const targetDocumentId = alreadyAssigned ? '' : selected._docId;
    const departmentLabel = MANPOWER_CHAIRPERSON_DEPARTMENTS.find((item) => item.key === department)?.label || 'Department';
    Alert.alert(
      alreadyAssigned ? 'Remove Department Chairperson?' : 'Assign Department Chairperson?',
      alreadyAssigned
        ? `Remove the current ${departmentLabel} Chairperson assignment?`
        : `Assign ${selected.fullName || selected.employeeName} as ${departmentLabel} Chairperson?`,
      [{text:'Cancel', style:'cancel'}, {text:alreadyAssigned ? 'Remove' : 'Confirm', onPress:async () => {
        try {
          setChairpersonSaving(true);
          setChairpersonError('');
          const result = await saveManpowerChairperson({department, targetDocumentId, expectedRevision:chairpersonConfig.revision});
          setChairpersonConfig(result);
        } catch {
          await refreshChairpersons();
          setChairpersonError('Assignment changed or could not be saved. Review the current names.');
        } finally { setChairpersonSaving(false); }
      }}],
    );
  }


  React.useEffect(() => { if (isOwner && manpowerRuntime.configurationAvailable && MANPOWER_CHAIRPERSON_SETTINGS_ENABLED) void refreshChairpersons(); }, [isOwner,manpowerRuntime.configurationAvailable]);

  const roleNote = useMemo(() => {
    if (isOwner && !isPrimaryOwner) return 'Only the primary Owner can change Owner or Operation roles.';
    if (isOwner) return '';
    if (currentRole === 'operation') return 'Operation can import and update employee details, but cannot change roles or delete employees.';
    return 'This page is available only to Owner and Operation.';
  }, [currentRole, isOwner, isPrimaryOwner]);

  const selectedSourceView = useMemo(() => selected ? getEmployeeSourceView(selected) : null, [selected]);
  const selectedIsPrimaryOwner = useMemo(() => Boolean(selected && isExecutiveShowcaseProtectedPrimaryOwner(selected)), [selected]);
  const selectedIsCurrentAccount = useMemo(() => Boolean(selected && isSameExecutiveShowcaseAccount(user, selected)), [selected, user]);
  const selectedShowcaseAccountReady = useMemo(() => Boolean(selected && isExecutiveShowcaseAccountReady(selected)), [selected]);
  const canManageSelectedShowcase = Boolean(isPrimaryOwner && selected && !selectedIsPrimaryOwner && !selectedIsCurrentAccount);

  function makeEditForm(record: EmployeeRecord): EditForm {
    const view = getEmployeeSourceView(record);
    return {
      employeeId: record.employeeId || record._docId,
      fullName: view.effectiveFullName || record.fullName || record.employeeName || '',
      email: view.effectiveEmail || String(record.email || '').toLowerCase(),
      lineManagerEmployeeId: record.lineManagerEmployeeId || record.lineManagerId || '',
      role: normalizeRole(record.role || 'employee'),
      lastWorkingDate: view.effectiveStaffEndDate || '',
      startDate: view.effectiveOrienteeStartDate || '',
      finishDate: view.effectiveOrienteeFinishDate || '',
    };
  }

  function openEmployee(record: EmployeeRecord) {
    setSelected(record);
    setEdit(makeEditForm(record));
    setShowcaseEnabled(
      String(record.accessExperience || '').trim().toLowerCase() === EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE
        && record.executiveShowcase?.enabled === true,
    );
    setShowcaseConfig(getExecutiveShowcaseConfigFromEmployee(record));
    setDatePicker(null);
  }

  function startAddEmployee() {
    setSelected(null);
    setEdit({
      employeeId: '',
      fullName: '',
      email: '',
      lineManagerEmployeeId: '',
      role: 'employee',
      lastWorkingDate: '',
      startDate: '',
      finishDate: '',
    });
    setShowcaseEnabled(false);
    setShowcaseConfig(normalizeExecutiveShowcaseConfig(null));
    setDatePicker(null);
  }

  async function downloadTemplate() {
    try {
      setBusy(true);
      // Do not seed an importable employee or Owner-like ID in a template.
      // The existing import guard rejects an unfilled header-only workbook.
      const rows: Record<string, string>[] = [];
      const ws = XLSX.utils.json_to_sheet(rows, { header: REQUIRED_HEADERS });
      ws['!cols'] = REQUIRED_HEADERS.map((header) => ({ wch: Math.max(20, header.length + 4) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Employees');
      const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const filename = 'DutySync_Employee_Template.xlsx';

      if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
        const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (permissions.granted) {
          const uri = await FileSystem.StorageAccessFramework.createFileAsync(
            permissions.directoryUri,
            filename,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
          await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
          Alert.alert('Template saved', `Saved as ${filename} in the selected folder.`);
          return;
        }
      }

      const path = `${FileSystem.documentDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
      Alert.alert('Template created', `Template saved inside app documents as ${filename}.`);
    } catch (error) {
      console.log('Download employee template error:', error);
      Alert.alert('Template failed', 'Could not create the employee template.');
    } finally {
      setBusy(false);
    }
  }

  async function importOrUpdateEmployees() {
    if (!canManage) {
      Alert.alert('Not allowed', '');
      return;
    }

    try {
      setBusy(true);
      setSummary(null);
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const base64 = await FileSystem.readAsStringAsync(result.assets[0].uri, { encoding: FileSystem.EncodingType.Base64 });
      const wb = XLSX.read(base64, { type: 'base64' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
      if (!rawRows.length) {
        Alert.alert('Empty file', 'The selected file has no employee rows.');
        return;
      }
      if (rawRows.length > 250) {
        Alert.alert('Too many employees', 'Employee import/update is limited to 250 employees per file.');
        return;
      }

      const headers = Object.keys(rawRows[0] || {});
      const missing = REQUIRED_HEADERS.filter((header) => !headers.includes(header));
      if (missing.length) {
        Alert.alert('Template error', `Missing columns: ${missing.join(', ')}\n\nPlease use the official DutySync employee template.`);
        return;
      }

      const rows = parseRows(rawRows);
      const errors = rows.filter((row) => row._error);
      if (errors.length) {
        Alert.alert('File has errors', `${errors.length} row(s) have invalid data. Fix the file and upload again.\n\nFirst error: ${errors[0]._error}`);
        return;
      }

      const employeeIds = rows.map((row) => row.employeeId);
      const managerIds = rows.map((row) => row.lineManagerEmployeeId).filter(Boolean);
      const existingByEmployeeId = await loadExistingEmployees([...employeeIds, ...managerIds]);
      const incomingNameById = new Map(rows.map((row) => [row.employeeId, row.fullName]));
      const resultSummary: Summary = { total: rows.length, added: 0, updated: 0, skipped: 0, roleIgnored: 0, deleted: 0 };
      const writes: { documentId: string; data: any; create: boolean }[] = [];

      rows.forEach((row) => {
        const existing = existingByEmployeeId.get(row.employeeId);
        const existingRole = normalizeRole(existing?.role || 'employee');
        let nextRole = normalizeRole(row.role || 'employee');

        if (isProtectedEmployeeId(row.employeeId)) {
          nextRole = existingRole;
          if (!existing || nextRole !== normalizeRole(row.role || 'employee')) resultSummary.roleIgnored += 1;
        } else if (!isPrimaryOwner && isProtectedRole(nextRole)) {
          if (existing && nextRole !== existingRole) resultSummary.roleIgnored += 1;
          if (!existing && nextRole !== 'employee') resultSummary.roleIgnored += 1;
          nextRole = existing ? existingRole : 'employee';
        } else if (!isOwner) {
          if (existing && nextRole !== existingRole) resultSummary.roleIgnored += 1;
          if (!existing && nextRole !== 'employee') resultSummary.roleIgnored += 1;
          nextRole = existing ? existingRole : 'employee';
        }

        const managerName = getManagerName(row.lineManagerEmployeeId, incomingNameById, existingByEmployeeId);
        const sourceBacked = Boolean(existing?.staffProfile || existing?.orienteeProfileSummary);
        const nextData: any = buildEmployeePayload({
          employeeId: row.employeeId,
          fullName: sourceBacked ? String(existing?.fullName || existing?.employeeName || row.fullName) : row.fullName,
          email: sourceBacked ? String(existing?.email || row.email) : row.email,
          lineManagerEmployeeId: row.lineManagerEmployeeId,
          lineManagerName: managerName,
          role: nextRole,
          setInitialActive: !existing,
        });

        if (!existing) {
          writes.push({
            documentId: row.employeeId,
            data: nextData,
            create: true,
          });
          resultSummary.added += 1;
          return;
        }

        const changed = hasEmployeeChanged(existing, nextData, isOwner);
        if (!changed) {
          resultSummary.skipped += 1;
          return;
        }

        writes.push({ documentId: existing._docId || row.employeeId, data: nextData, create: false });
        resultSummary.updated += 1;
      });

      if (writes.length) {
        await upsertEmployeeAuthorityRecords(writes.map((write) => ({
          documentId: write.documentId,
          create: write.create,
          fields: write.data,
        })));
      }

      setSummary(resultSummary);
      Alert.alert('Import / Update complete', `Added: ${resultSummary.added}\nUpdated: ${resultSummary.updated}\nSkipped unchanged: ${resultSummary.skipped}\nRole changes ignored: ${resultSummary.roleIgnored}\nDeleted: 0`);
    } catch (error) {
      console.log('Import/update employee error:', error);
      Alert.alert('Import failed', 'Could not import or update employee list.');
    } finally {
      setBusy(false);
    }
  }

  async function searchEmployees() {
    if (!canManage) return;
    const term = search.trim();
    if (term.length < 2) {
      Alert.alert('Search required', 'Enter at least 2 characters from employee ID, name, or email.');
      return;
    }

    try {
      setSearching(true);
      setSelected(null);
      setEdit(null);
      const rows = (await searchEmployeeAuthorityRecords(term) as EmployeeRecord[])
        .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'en'));
      setResults(rows);
      if (!rows.length) Alert.alert('No employee found', 'No employee matched your search.');
    } catch (error) {
      console.log('Search employee error:', error);
      Alert.alert('Search failed', 'Could not search employees.');
    } finally {
      setSearching(false);
    }
  }

  function updateEmployeeLocal(updated: EmployeeRecord) {
    setSelected(updated);
    setEdit(makeEditForm(updated));
    setResults((prev) => {
      const exists = prev.some((r) => r._docId === updated._docId);
      return exists ? prev.map((r) => (r._docId === updated._docId ? updated : r)) : [updated, ...prev];
    });
  }

  function openDatePicker(field: DateField) {
    if (!edit) return;
    setDatePicker({ field, value: dateFromLocalIso(edit[field]) });
  }

  function handleDateChange(event: any, value?: Date) {
    if (!datePicker) return;
    if (Platform.OS === 'android') setDatePicker(null);
    if (event?.type === 'dismissed' || !value) return;
    const field = datePicker.field;
    const iso = toLocalIsoDate(value);
    setEdit((previous) => previous ? { ...previous, [field]: iso } : previous);
    if (Platform.OS === 'ios') setDatePicker({ field, value });
  }

  async function resetOverrideField(field: OverrideField) {
    if (!canManage || !selected || !selectedSourceView) return;
    if (field === 'email' && isAccountEmailLocked(selected)) {
      Alert.alert('Email is account-linked', 'This sign-in email cannot be changed here.');
      return;
    }
    const nextOverrides = { ...(selected.manualOverrides || {}) };
    delete nextOverrides[field];
    const effective = resolveEffectiveEmployeeFields(selected, nextOverrides, riyadhTodayIso());
    const payload = {
      ...effective,
    };

    try {
      setSaving(true);
      await upsertEmployeeAuthorityRecords([{ documentId: selected._docId, create: false, fields: payload }]);
      const updated = { ...selected, ...effective, manualOverrides: nextOverrides } as EmployeeRecord;
      setSelected(updated);
      setResults((previous) => previous.map((record) => record._docId === updated._docId ? updated : record));
      const restored = makeEditForm(updated);
      setEdit((previous) => previous ? { ...previous, [field]: restored[field] } : restored);
      Alert.alert('Imported value restored', `${overrideFieldLabel(field)} now follows the imported source value.`);
    } catch (error) {
      console.log('Reset employee override error:', error);
      Alert.alert('Reset failed', 'Could not restore the imported value.');
    } finally {
      setSaving(false);
    }
  }

  async function saveEmployeeEdits() {
    if (!canManage || !edit) return;
    let employeeId = '';
    let lineManagerEmployeeId = '';
    try {
      employeeId = canonicalEmployeeId(edit.employeeId);
      lineManagerEmployeeId = edit.lineManagerEmployeeId ? canonicalEmployeeId(edit.lineManagerEmployeeId) : '';
    } catch {
      Alert.alert('Invalid Employee ID', INVALID_EMPLOYEE_ID_MESSAGE);
      return;
    }
    const fullName = normalizeEmployeeName(edit.fullName);
    const email = normalizeWorkEmail(edit.email);
    const requestedRole = normalizeRole(edit.role);
    const existingRole = normalizeRole(selected?.role || 'employee');
    const role = isOwner ? requestedRole : existingRole;

    if (selected && isAccountEmailLocked(selected) && normalizeEmployeeEmail(email) !== normalizeEmployeeEmail(selected.email)) {
      Alert.alert('Email is account-linked', 'This sign-in email cannot be changed here.');
      return;
    }

    if (!employeeId || !fullName || !email.includes('@')) {
      Alert.alert('Missing information', 'Employee name and valid email are required.');
      return;
    }
    if (!VALID_ROLES.includes(role)) {
      Alert.alert('Invalid role', 'Use employee, orientee, supervisor, operation, line_manager, or owner.');
      return;
    }
    if (isProtectedEmployeeId(employeeId) && !isPrimaryOwner) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }
    if (!isPrimaryOwner && (isProtectedRole(requestedRole) || isProtectedRole(existingRole))) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }

    const sourceBacked = Boolean(selected?.staffProfile || selected?.orienteeProfileSummary);
    let nextOverrides = { ...(selected?.manualOverrides || {}) };
    if (selected && sourceBacked) {
      nextOverrides = buildSourceBackedOverrides(selected, edit);
      const preview = getEmployeeSourceView({ ...selected, manualOverrides: nextOverrides });
      if (preview.effectiveOrienteeStartDate && preview.effectiveOrienteeFinishDate && preview.effectiveOrienteeFinishDate < preview.effectiveOrienteeStartDate) {
        Alert.alert('Invalid training dates', 'Orientee Finish Date cannot be earlier than Orientee Start Date.');
        return;
      }
    }

    try {
      setSaving(true);
      const managerName = await resolveManagerName(lineManagerEmployeeId);
      const isNew = !selected;
      let payload: any;

      if (selected && sourceBacked) {
        const effective = resolveEffectiveEmployeeFields(selected, nextOverrides, riyadhTodayIso());
        payload = {
          ...buildEmployeePayload({
            employeeId,
            fullName: effective.fullName,
            email: effective.email,
            lineManagerEmployeeId,
            lineManagerName: managerName,
            role,
            setInitialActive: false,
          }),
          ...effective,
        };
      } else {
        payload = buildEmployeePayload({
          employeeId,
          fullName,
          email,
          lineManagerEmployeeId,
          lineManagerName: managerName,
          role,
          setInitialActive: isNew,
        });
      }

      const docId = selected?._docId || employeeId;
      await upsertEmployeeAuthorityRecords([{ documentId: docId, create: isNew, fields: payload }]);
      const updated = { ...(selected || {}), ...payload, _docId: docId } as EmployeeRecord;
      updateEmployeeLocal(updated);
      Alert.alert('Saved', isNew ? 'Employee was added. They can activate their account from Activate Account.' : sourceBacked ? 'Employee overrides and access data were updated.' : 'Employee data updated.');
    } catch (error) {
      console.log('Save employee error:', error);
      Alert.alert('Save failed', 'Could not update employee.');
    } finally {
      setSaving(false);
    }
  }

  function toggleShowcaseFeature(key: ExecutiveShowcaseFeatureKey, value: boolean) {
    if (key === 'pulse') return;
    setShowcaseConfig((current) => ({
      ...current,
      features: { ...current.features, [key]: value, pulse: false },
    }));
  }

  async function saveExecutiveShowcaseAccess() {
    if (!selected || !isPrimaryOwner) {
      Alert.alert('Not allowed', 'Only the Primary Owner can assign Executive Showcase access.');
      return;
    }
    if (selectedIsPrimaryOwner || selectedIsCurrentAccount) {
      Alert.alert('Protected account', 'Your Owner account cannot be changed to Executive Showcase.');
      return;
    }
    if (showcaseEnabled && !selectedShowcaseAccountReady) {
      Alert.alert('Activate account first', 'This employee needs an activated login account before Executive Showcase can be enabled.');
      return;
    }

    const normalizedConfig = normalizeExecutiveShowcaseConfig(showcaseConfig);
    const assignment = executiveShowcaseAssignmentFromConfig(showcaseEnabled, normalizedConfig);
    const payload = {
      accessExperience: showcaseEnabled ? EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE : 'standard',
      executiveShowcase: assignment,
    };

    try {
      setSavingShowcase(true);
      await setEmployeeShowcaseAuthority({
        targetDocumentId: selected._docId,
        accessExperience: payload.accessExperience,
        executiveShowcase: payload.executiveShowcase,
      });
      const updated = {
        ...selected,
        accessExperience: payload.accessExperience,
        executiveShowcase: assignment,
        executiveShowcaseUpdatedBy: user?.employeeId || user?.id || 'system',
      } as EmployeeRecord;
      updateEmployeeLocal(updated);
      Alert.alert(
        showcaseEnabled ? 'Executive Showcase enabled' : 'Standard access restored',
        showcaseEnabled
          ? `This account will enter a ${EXECUTIVE_SHOWCASE_DURATION_MINUTES}-minute Executive Showcase preview after sign-in. Changes made in the preview do not affect live data.`
          : 'The employee will use the normal DutySync experience on their next session.',
      );
    } catch (error) {
      console.log('Save Executive Showcase access error:', error);
      Alert.alert('Save failed', 'Could not update Executive Showcase access.');
    } finally {
      setSavingShowcase(false);
    }
  }

  async function releaseSelectedEmployeeDevices() {
    if (!isPrimaryOwner || !selected || selectedIsPrimaryOwner || selectedIsCurrentAccount) {
      Alert.alert('Not allowed', 'Only the Primary Owner can release another employee device registration.');
      return;
    }
    Alert.alert(
      'Release registered devices?',
      `Use this only when ${selected.fullName || selected.employeeId || 'this employee'} is handing a device to another person. Their DutySync devices will register again automatically the next time they sign in.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Release',
          style: 'destructive',
          onPress: async () => {
            try {
              setReleasingDevices(true);
              const result = await releaseEmployeeDeviceBindings(selected._docId);
              Alert.alert(
                'Device registration released',
                result.released > 0
                  ? `${result.released} registered device${result.released === 1 ? '' : 's'} released.`
                  : 'No registered devices were found for this employee.',
              );
            } catch (error: any) {
              console.log('Release employee device registration error:', error);
              Alert.alert('Release failed', 'Could not release the registered devices. Please try again.');
            } finally {
              setReleasingDevices(false);
            }
          },
        },
      ],
    );
  }

  async function deleteSelectedEmployee() {
    if (!isOwner || !selected) {
      Alert.alert('Not allowed', 'Only Owner can delete employees.');
      return;
    }
    const employeeId = selected.employeeId || selected._docId;
    if (isProtectedEmployeeId(employeeId) || (!isPrimaryOwner && isProtectedRole(selected.role))) {
      Alert.alert('Not allowed', 'You do not have permission to perform this action.');
      return;
    }
    Alert.alert('Delete Employee', `Delete ${selected.fullName || employeeId}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            setDeleting(true);
            const currentAuthUser = auth.currentUser;
            if (!currentAuthUser) {
              Alert.alert('Sign in required', 'Please sign out and sign in again before deleting employees.');
              return;
            }
            const idToken = await currentAuthUser.getIdToken(true);
            const fn = httpsCallable(cloudFunctions, 'deleteEmployeeAccount');
            await fn({ employeeId, idToken });
            setResults((prev) => prev.filter((r) => r._docId !== selected._docId));
            setSelected(null);
            setEdit(null);
            Alert.alert('Employee deleted', 'Employee was deleted successfully.');
          } catch (error: any) {
            console.log('Delete employee error:', error);
            Alert.alert('Delete failed', 'Could not delete this employee. Please try again.');
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  }

  async function exportActiveEmployees() {
    if (!canManage) {
      Alert.alert('Not allowed', '');
      return;
    }

    try {
      setExporting(true);
      const exportRecords = await loadActiveEmployeeAuthorityExportRecords();
      const employees = exportRecords
        .map((record) => exportEmployeeRow(record._docId || record.employeeDocumentId, record))
        .filter(Boolean)
        .sort((a: any, b: any) => String(a['Full Name'] || '').localeCompare(String(b['Full Name'] || ''), 'en')) as Record<string, any>[];

      if (!employees.length) {
        Alert.alert('No active employees', 'No active employees were found to export.');
        return;
      }

      const generatedAt = new Date();
      const generatedBy = user?.fullName || user?.employeeName || user?.email || user?.employeeId || 'DutySync user';
      const dateKey = toIsoDate(generatedAt);
      const filename = `Active_Employees_${dateKey}.xlsx`;
      const uri = `${FileSystem.documentDirectory}${filename}`;
      const wsData = [
        ['Active Employee List'],
        ['Generated by DutySync'],
        ['Generated At', formatDateTime(generatedAt)],
        ['Generated By', generatedBy],
        [],
        ACTIVE_EMPLOYEE_EXPORT_COLUMNS,
        ...employees.map((row) => ACTIVE_EMPLOYEE_EXPORT_COLUMNS.map((column) => row[column] ?? '')),
      ];
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      ws['!freeze'] = { xSplit: 0, ySplit: 6 };
      ws['!cols'] = ACTIVE_EMPLOYEE_EXPORT_COLUMNS.map((column) => ({
        wch: Math.max(column.length + 4, ...employees.slice(0, 100).map((row) => String(row[column] ?? '').length + 2)),
      }));
      ws['A1'] = { ...(ws['A1'] || {}), s: { font: { bold: true, sz: 16 } } };
      ACTIVE_EMPLOYEE_EXPORT_COLUMNS.forEach((_, index) => {
        const cell = XLSX.utils.encode_cell({ r: 5, c: index });
        ws[cell] = {
          ...(ws[cell] || {}),
          s: {
            font: { bold: true, color: { rgb: 'FFFFFF' } },
            fill: { fgColor: { rgb: '10213D' } },
          },
        };
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Active Employees');
      const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });

      Alert.alert('Export ready', `${employees.length} active employee(s) exported.`, [
        { text: 'OK', style: 'cancel' },
        { text: 'Share', onPress: () => shareEmployeeExport(uri) },
        { text: 'Email', onPress: () => emailEmployeeExport(uri, dateKey, generatedAt, generatedBy) },
      ]);
    } catch (error) {
      console.log('Active employee export error:', error);
      Alert.alert('Export failed', 'Could not export active employees.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll, { paddingBottom: 150 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <ProfileJourneyHero
            title="Employee Management"
            subtitle="Search, edit, import, update, and manage workforce accounts."
            eyebrow="WORKFORCE ADMINISTRATION"
            kind="management"
            tone="blue"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />

          <PremiumCard>
            <Text style={s.cardTitle}>Search Employee</Text>
            <Text style={s.helper}>Search by employee ID.</Text>
            <TouchableOpacity style={s.secondaryButton} onPress={startAddEmployee} disabled={!canManage} activeOpacity={0.86}>
              <Ionicons name="person-add-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
              <Text style={s.secondaryText}>Add Employee Manually</Text>
            </TouchableOpacity>
            <View style={s.searchRow}>
              <TextInput value={search} onChangeText={setSearch} placeholder="Employee ID" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} autoCapitalize="none" returnKeyType="search" onSubmitEditing={searchEmployees} />
              <TouchableOpacity style={s.searchBtn} onPress={searchEmployees} disabled={searching}>
                {searching ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Ionicons name="search" size={20} color={appearanceColor(colors.navy, 'onFilledAction')} />}
              </TouchableOpacity>
            </View>
            {results.map((item) => (
              <TouchableOpacity key={item._docId} style={s.resultCard} onPress={() => openEmployee(item)} activeOpacity={0.86}>
                <View style={{ flex: 1 }}>
                  <Text style={s.resultName}>{item.fullName || item.employeeName || 'Employee'}</Text>
                  <Text style={s.resultSub}>{item.employeeId} | {item.email || 'No email'}</Text>
                  <Text style={s.resultSub}>Manager: {item.lineManagerName || item.lineManagerEmployeeId || item.lineManagerId || 'Not assigned'}</Text>
                  {String(item.accessExperience || '').trim().toLowerCase() === EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE && item.executiveShowcase?.enabled === true && (
                    <Text style={s.showcaseResult}>Executive Showcase · {EXECUTIVE_SHOWCASE_DURATION_MINUTES} min preview</Text>
                  )}
                </View>
                <Text style={s.roleBadge}>{ROLE_LABELS[normalizeRole(item.role)] || 'Employee'}</Text>
              </TouchableOpacity>
            ))}
          </PremiumCard>

          {edit && (
            <PremiumCard>
              <Text style={s.cardTitle}>{selected ? 'Edit Employee' : 'Add Employee'}</Text>
              <Text style={s.helper}>{selected ? 'Employee ID is the primary key and cannot be changed.' : 'New employees can activate their account from Activate Account.'}</Text>

              {selected && selectedSourceView && (selectedSourceView.hasStaffSource || selectedSourceView.hasOrienteeSource) && (
                <View style={s.sourceSection}>
                  <Text style={s.sectionTitle}>Source & Access</Text>
                  <FieldRow label="Source Type" value={selectedSourceView.sourceType} />
                  <FieldRow label="Current Access" value={selectedSourceView.accessStatus} />
                  {selectedSourceView.hasStaffSource && selectedSourceView.hasOrienteeSource && (
                    <>
                      <FieldRow label="Staff Source Name" value={selectedSourceView.staffImportedName || 'Not provided'} />
                      <FieldRow label="Orientee Source Name" value={selectedSourceView.orienteeImportedName || 'Not provided'} />
                    </>
                  )}
                  <SourceValueBlock
                    label="Employee Name"
                    importedValue={selectedSourceView.importedFullName || 'Not provided'}
                    overrideValue={selectedSourceView.overrideFullName || 'None'}
                    effectiveValue={selectedSourceView.effectiveFullName || 'Not provided'}
                    hasOverride={hasOwnValue(selected.manualOverrides, 'fullName')}
                    onReset={() => resetOverrideField('fullName')}
                    disabled={saving}
                  />
                  <SourceValueBlock
                    label="Email"
                    importedValue={selectedSourceView.importedEmail || 'Not provided'}
                    overrideValue={selectedSourceView.overrideEmail || 'None'}
                    effectiveValue={selectedSourceView.effectiveEmail || 'Not provided'}
                    hasOverride={hasOwnValue(selected.manualOverrides, 'email')}
                    onReset={() => resetOverrideField('email')}
                    disabled={saving || isAccountEmailLocked(selected)}
                  />
                  {isAccountEmailLocked(selected) && <Text style={s.accountEmailNote}>Activated account email is locked to protect login. Change it only through a future Auth-synchronized admin action.</Text>}
                </View>
              )}

              <LabelInput label="Employee ID" value={edit.employeeId} onChangeText={(v: string) => setEdit((p) => p ? { ...p, employeeId: v.trim().toUpperCase() } : p)} editable={!selected} autoCapitalize="characters" />
              <LabelInput label={selectedSourceView && (selectedSourceView.hasStaffSource || selectedSourceView.hasOrienteeSource) ? 'Employee Name (Override)' : 'Employee Name'} value={edit.fullName} onChangeText={(v: string) => setEdit((p) => p ? { ...p, fullName: v } : p)} />
              <LabelInput label={isAccountEmailLocked(selected) ? 'Email (Account-linked)' : selectedSourceView && (selectedSourceView.hasStaffSource || selectedSourceView.hasOrienteeSource) ? 'Email (Override)' : 'Username or Email'} value={edit.email} onChangeText={(v: string) => setEdit((p) => p ? { ...p, email: v } : p)} editable={!isAccountEmailLocked(selected)} keyboardType="email-address" autoCapitalize="none" />

              {selected && selectedSourceView?.hasStaffSource && (
                <DateOverrideControl
                  label="Last Working Date"
                  importedValue={selectedSourceView.importedLastWorkingDate}
                  overrideValue={selectedSourceView.overrideLastWorkingDate}
                  effectiveValue={selectedSourceView.effectiveStaffEndDate}
                  value={edit.lastWorkingDate}
                  hasOverride={hasOwnValue(selected.manualOverrides, 'lastWorkingDate')}
                  onEdit={() => openDatePicker('lastWorkingDate')}
                  onClear={() => setEdit((p) => p ? { ...p, lastWorkingDate: '' } : p)}
                  onReset={() => resetOverrideField('lastWorkingDate')}
                  disabled={saving}
                />
              )}

              {selected && selectedSourceView?.hasOrienteeSource && (
                <>
                  <DateOverrideControl
                    label="Orientee Start Date"
                    importedValue={selectedSourceView.importedStartDate}
                    overrideValue={selectedSourceView.overrideStartDate}
                    effectiveValue={selectedSourceView.effectiveOrienteeStartDate}
                    value={edit.startDate}
                    hasOverride={hasOwnValue(selected.manualOverrides, 'startDate')}
                    onEdit={() => openDatePicker('startDate')}
                    onClear={() => setEdit((p) => p ? { ...p, startDate: '' } : p)}
                    onReset={() => resetOverrideField('startDate')}
                    disabled={saving}
                  />
                  <DateOverrideControl
                    label="Orientee Finish Date"
                    importedValue={selectedSourceView.importedFinishDate}
                    overrideValue={selectedSourceView.overrideFinishDate}
                    effectiveValue={selectedSourceView.effectiveOrienteeFinishDate}
                    value={edit.finishDate}
                    hasOverride={hasOwnValue(selected.manualOverrides, 'finishDate')}
                    onEdit={() => openDatePicker('finishDate')}
                    onClear={() => setEdit((p) => p ? { ...p, finishDate: '' } : p)}
                    onReset={() => resetOverrideField('finishDate')}
                    disabled={saving}
                  />
                </>
              )}

              {datePicker && (
                <View style={s.datePickerWrap}>
                  <DateTimePicker
                    value={datePicker.value}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handleDateChange}
                  />
                  {Platform.OS === 'ios' && (
                    <TouchableOpacity style={s.smallButton} onPress={() => setDatePicker(null)}>
                      <Text style={s.smallButtonText}>Done</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              <LabelInput label="Line Manager Employee ID" value={edit.lineManagerEmployeeId} onChangeText={(v: string) => setEdit((p) => p ? { ...p, lineManagerEmployeeId: v } : p)} autoCapitalize="none" />

              <Text style={s.fieldLabel}>Role</Text>
              <View style={s.roleGrid}>
                {VALID_ROLES.map((role) => {
                  const disabled = !isOwner || (!isPrimaryOwner && isProtectedRole(role));
                  const active = edit.role === role;
                  return (
                    <TouchableOpacity key={role} style={[s.roleChip, active && s.roleChipOn, disabled && { opacity: 0.55 }]} disabled={disabled} onPress={() => setEdit((p) => p ? { ...p, role } : p)}>
                      <Text style={[s.roleChipText, active && s.roleChipTextOn]}>{ROLE_LABELS[role]}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {!isOwner && <Text style={s.helper}></Text>}

              <TouchableOpacity style={[s.button, saving && { opacity: 0.6 }]} onPress={saveEmployeeEdits} disabled={saving} activeOpacity={0.88}>
                {saving ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Text style={s.buttonText}>{selectedSourceView && (selectedSourceView.hasStaffSource || selectedSourceView.hasOrienteeSource) ? 'Save Overrides & Access' : 'Save Employee Changes'}</Text>}
              </TouchableOpacity>

              {isPrimaryOwner && selected && selected.hasAuthUid && !selectedIsPrimaryOwner && !selectedIsCurrentAccount && (
                <TouchableOpacity style={[s.secondaryButton, releasingDevices && { opacity: 0.6 }]} onPress={releaseSelectedEmployeeDevices} disabled={releasingDevices} activeOpacity={0.88}>
                  {releasingDevices ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : <Ionicons name="phone-portrait-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />}
                  <Text style={s.secondaryText}>Release Registered Devices</Text>
                </TouchableOpacity>
              )}

              {isOwner && selected && (
                <TouchableOpacity style={[s.deleteButton, deleting && { opacity: 0.6 }]} onPress={deleteSelectedEmployee} disabled={deleting} activeOpacity={0.88}>
                  {deleting ? <ActivityIndicator color="#fff" /> : <Text style={s.deleteText}>Delete This Employee</Text>}
                </TouchableOpacity>
              )}
            </PremiumCard>
          )}

          {isPrimaryOwner && manpowerRuntime.configurationAvailable && MANPOWER_CHAIRPERSON_SETTINGS_ENABLED && (
            <ManpowerCalendarCard enabled />
          )}

          {selected && isOwner && manpowerRuntime.configurationAvailable && MANPOWER_CHAIRPERSON_SETTINGS_ENABLED && (
            <PremiumCard>
              <View style={s.showcaseHeader}>
                <View style={s.showcaseIcon}><Ionicons name="people-outline" size={21} color={appearanceColor(colors.coral, 'accent')} /></View>
                <View style={{flex:1}}>
                  <Text style={s.cardTitle}>Department Chairperson</Text>
                  <Text style={s.helper}>Assign the department responsibility to this employee.</Text>
                </View>
              </View>
              {chairpersonLoading ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : null}
              {!!chairpersonError && <Text style={s.accountEmailNote}>{chairpersonError}</Text>}
              {chairpersonConfig && !chairpersonLoading ? MANPOWER_CHAIRPERSON_DEPARTMENTS.map(({key,label}) => {
                const current = chairpersonConfig.assignments[key];
                const isSelected = current?.employeeDocumentId === selected._docId;
                return (
                  <View key={key} style={s.chairpersonRow}>
                    <View style={{flex:1, minWidth:0}}>
                      <Text style={s.showcaseFeatureTitle}>{label}</Text>
                      <Text numberOfLines={1} style={s.showcaseFeatureSub}>{current?.fullName || 'Not assigned'}</Text>
                    </View>
                    <TouchableOpacity
                      style={[s.roleChip, isSelected && s.roleChipOn, chairpersonSaving && {opacity:0.6}]}
                      disabled={chairpersonSaving}
                      activeOpacity={0.85}
                      onPress={() => void updateChairperson(key)}
                      accessibilityLabel={isSelected ? `Remove ${label} Chairperson` : `Assign ${label} Chairperson`}
                    >
                      <Text style={[s.roleChipText, isSelected && s.roleChipTextOn]}>{isSelected ? 'Assigned' : 'Assign'}</Text>
                    </TouchableOpacity>
                  </View>
                );
              }) : null}
              {!chairpersonConfig && !chairpersonLoading ? (
                <TouchableOpacity style={s.secondaryButton} onPress={() => void refreshChairpersons()}>
                  <Text style={s.secondaryText}>Try Again</Text>
                </TouchableOpacity>
              ) : null}
            </PremiumCard>
          )}

          {selected && isOwner && (
            <PremiumCard>
              <View style={s.showcaseHeader}>
                <View style={s.showcaseIcon}>
                  <Ionicons name="sparkles-outline" size={21} color={appearanceColor(colors.coral, 'accent')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>Executive Showcase</Text>
                  <Text style={s.helper}>Assign this account an interactive preview. The preview refreshes automatically every 30 minutes.</Text>
                </View>
              </View>

              {selectedIsPrimaryOwner || selectedIsCurrentAccount ? (
                <View style={s.showcaseProtected}>
                  <Ionicons name="shield-checkmark-outline" size={22} color={appearanceColor(colors.sage, 'success')} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.showcaseProtectedTitle}>Owner account protected</Text>
                    <Text style={s.showcaseProtectedBody}>This account cannot be assigned Executive Showcase access. Its role, sign-in, and employee details stay unchanged.</Text>
                  </View>
                </View>
              ) : !isPrimaryOwner ? (
                <View style={s.showcaseProtected}>
                  <Ionicons name="lock-closed-outline" size={22} color={appearanceColor(colors.mutedText, 'secondary')} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.showcaseProtectedTitle}>Primary Owner only</Text>
                    <Text style={s.showcaseProtectedBody}>Only the Primary Owner can enable, disable, or customize Executive Showcase access.</Text>
                  </View>
                </View>
              ) : (
                <>
                  <View style={s.showcaseModeRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={s.showcaseModeTitle}>{showcaseEnabled ? 'Executive Showcase' : 'Standard DutySync'}</Text>
                      <Text style={s.showcaseModeSub}>{showcaseEnabled ? 'The employee signs in normally, then DutySync opens the Executive Showcase preview.' : 'Standard DutySync access for this employee.'}</Text>
                    </View>
                    <Switch
                      value={showcaseEnabled}
                      onValueChange={setShowcaseEnabled}
                      trackColor={{ false: '#D7DCE5', true: colors.sage }}
                      thumbColor="#fff"
                      disabled={savingShowcase}
                    />
                  </View>

                  {showcaseEnabled && !selectedShowcaseAccountReady && (
                    <View style={s.showcaseWarning}>
                      <Ionicons name="alert-circle-outline" size={19} color={appearanceColor(colors.coral, 'accent')} />
                      <Text style={s.showcaseWarningText}>Activate this employee account first. Showcase access cannot be saved until the account has a usable login.</Text>
                    </View>
                  )}

                  {showcaseEnabled && (
                    <>
                      <Text style={s.showcaseSectionLabel}>FEATURE ACCESS</Text>
                      <View style={s.showcaseFeatureCard}>
                        {EXECUTIVE_SHOWCASE_FEATURE_META.map((item, index) => (
                          <View key={item.key} style={[s.showcaseFeatureRow, index > 0 && s.showcaseFeatureBorder]}>
                            <View style={s.showcaseFeatureIcon}>
                              <Ionicons name={item.icon as any} size={19} color={appearanceColor(colors.coral, 'accent')} />
                            </View>
                            <View style={{ flex: 1, paddingRight: 8 }}>
                              <Text style={s.showcaseFeatureTitle}>{item.title}</Text>
                              <Text style={s.showcaseFeatureSub}>{item.subtitle}</Text>
                            </View>
                            <Switch
                              value={showcaseConfig.features[item.key] === true}
                              onValueChange={(value) => toggleShowcaseFeature(item.key, value)}
                              trackColor={{ false: '#D7DCE5', true: colors.sage }}
                              thumbColor="#fff"
                              disabled={savingShowcase}
                            />
                          </View>
                        ))}
                      </View>
                      <View style={s.showcaseSafety}>
                        <Ionicons name="shield-checkmark-outline" size={20} color={appearanceColor(colors.sage, 'success')} />
                        <Text style={s.showcaseSafetyText}>30-minute preview · changes stay in the preview and do not affect live data.</Text>
                      </View>
                    </>
                  )}

                  <TouchableOpacity
                    style={[s.showcaseSaveButton, (savingShowcase || (showcaseEnabled && !selectedShowcaseAccountReady)) && { opacity: 0.55 }]}
                    onPress={saveExecutiveShowcaseAccess}
                    disabled={savingShowcase || (showcaseEnabled && !selectedShowcaseAccountReady)}
                    activeOpacity={0.88}
                  >
                    {savingShowcase ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Text style={s.buttonText}>Save Access Experience</Text>}
                  </TouchableOpacity>
                </>
              )}
            </PremiumCard>
          )}

          <PremiumCard>
            <Text style={s.cardTitle}>Official Excel Template</Text>
            <Text style={s.helper}>Columns: Employee ID, Employee Name, Line Manager Employee ID, Role, Email.</Text>
            <TouchableOpacity style={s.secondaryButton} onPress={downloadTemplate} disabled={busy}>
              <Ionicons name="download-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />
              <Text style={s.secondaryText}>Download Employee Template</Text>
            </TouchableOpacity>
          </PremiumCard>

          {canManage && (
            <PremiumCard>
              <Text style={s.cardTitle}>Export Active Employees</Text>
              <Text style={s.helper}>Create a clean Excel list for active employees only. Sensitive account fields are excluded.</Text>
              <TouchableOpacity style={[s.secondaryButton, exporting && { opacity: 0.65 }]} onPress={exportActiveEmployees} disabled={exporting} activeOpacity={0.86}>
                {exporting ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : <Ionicons name="document-attach-outline" size={18} color={appearanceColor(colors.coral, 'accent')} />}
                <Text style={s.secondaryText}>Export Active Employees</Text>
              </TouchableOpacity>
            </PremiumCard>
          )}

          <PremiumCard>
            <Text style={s.cardTitle}>Import / Update Employee List</Text>
            <Text style={s.helper}>Role text accepts close formats like Employee, Supervisor, Line Manager, line_manager, Operation, operations.</Text>
            <Text style={s.helper}>The app compares by Employee ID, updates only changed records, skips unchanged records, and never deletes employees from file upload.</Text>
            <TouchableOpacity style={s.button} onPress={importOrUpdateEmployees} disabled={busy || !canManage} activeOpacity={0.88}>
              {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Text style={s.buttonText}>Import / Update Employee List</Text>}
            </TouchableOpacity>
          </PremiumCard>

          {summary && (
            <PremiumCard>
              <Text style={s.cardTitle}>Import / Update Summary</Text>
              <FieldRow label="Total rows checked" value={summary.total} />
              <FieldRow label="Added" value={summary.added} />
              <FieldRow label="Updated" value={summary.updated} />
              <FieldRow label="Skipped unchanged" value={summary.skipped} />
              <FieldRow label="Role changes ignored" value={summary.roleIgnored} />
              <FieldRow label="Deleted" value={summary.deleted} />
            </PremiumCard>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function LabelInput({ label, value, onChangeText, editable = true, keyboardType, autoCapitalize }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.employeeManagement);
  const s = appearance.styles;
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} editable={editable} placeholder={label} placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={[s.input, !editable && s.inputDisabled]} keyboardType={keyboardType} autoCapitalize={autoCapitalize || 'words'} />
    </View>
  );
}


function SourceValueBlock({ label, importedValue, overrideValue, effectiveValue, hasOverride, onReset, disabled }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.employeeManagement);
  const s = appearance.styles;
  return (
    <View style={s.sourceValueBlock}>
      <View style={s.sourceValueHeader}>
        <Text style={s.sourceValueTitle}>{label}</Text>
        {hasOverride && (
          <TouchableOpacity style={s.inlineResetButton} onPress={onReset} disabled={disabled}>
            <Text style={s.inlineResetText}>Use Imported Value</Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={s.sourceValueLine}>Imported: {importedValue}</Text>
      <Text style={s.sourceValueLine}>Override: {overrideValue}</Text>
      <Text style={s.sourceValueEffective}>Effective: {effectiveValue}</Text>
    </View>
  );
}

function DateOverrideControl({ label, importedValue, overrideValue, effectiveValue, value, hasOverride, onEdit, onClear, onReset, disabled }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.employeeManagement);
  const s = appearance.styles;
  return (
    <View style={s.dateControl}>
      <View style={s.sourceValueHeader}>
        <Text style={s.sourceValueTitle}>{label}</Text>
        {hasOverride && (
          <TouchableOpacity style={s.inlineResetButton} onPress={onReset} disabled={disabled}>
            <Text style={s.inlineResetText}>Use Imported Value</Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={s.sourceValueLine}>Imported: {importedValue || 'No date'}</Text>
      <Text style={s.sourceValueLine}>Override: {hasOverride ? (overrideValue || 'No end date') : 'None'}</Text>
      <Text style={s.sourceValueEffective}>Effective: {effectiveValue || 'No date limit'}</Text>
      <View style={s.dateButtonRow}>
        <TouchableOpacity style={s.dateValueButton} onPress={onEdit} disabled={disabled}>
          <Ionicons name="calendar-outline" size={17} color={appearanceColor(colors.coral, 'accent')} />
          <Text style={s.dateValueText}>{value || 'Select date'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.clearDateButton} onPress={onClear} disabled={disabled}>
          <Text style={s.clearDateText}>Clear</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function parseRows(rawRows: any[]): ParsedEmployee[] {
  const seen = new Set<string>();
  return rawRows.map((raw, index) => {
    const employeeIdRaw = String(raw['Employee ID'] || '').trim();
    const managerIdRaw = String(raw['Line Manager Employee ID'] || '').trim();
    let employeeId = '';
    let lineManagerEmployeeId = '';
    let invalidId = false;
    try {
      employeeId = canonicalEmployeeId(employeeIdRaw);
      lineManagerEmployeeId = managerIdRaw ? canonicalEmployeeId(managerIdRaw) : '';
    } catch {
      invalidId = true;
    }
    const fullName = String(raw['Employee Name'] || '').trim();
    const role = normalizeRole(raw.Role || 'employee');
    const email = String(raw.Email || '').trim().toLowerCase();
    let _error = '';
    if (invalidId) _error = `Row ${index + 2}: ${INVALID_EMPLOYEE_ID_MESSAGE}`;
    else if (!employeeId) _error = `Row ${index + 2}: Employee ID is required`;
    else if (!fullName) _error = `Row ${index + 2}: Employee Name is required`;
    else if (!role || !VALID_ROLES.includes(role)) _error = `Row ${index + 2}: Invalid Role`;
    else if (!email || !email.includes('@')) _error = `Row ${index + 2}: Valid Email is required`;
    else if (seen.has(employeeId)) _error = `Row ${index + 2}: Duplicate Employee ID in file`;
    seen.add(employeeId);
    return { employeeId, fullName, lineManagerEmployeeId, role, email, _error: _error || undefined };
  }).filter((row) => row.employeeId || row.fullName || row.email);
}

async function loadExistingEmployees(employeeIds: string[]) {
  const map = new Map<string, any>();
  const clean = Array.from(new Set(employeeIds.filter(Boolean)));
  if (!clean.length) return map;
  const records = await lookupEmployeeAuthorityRecords(clean);
  records.forEach((record) => {
    map.set(String(record.employeeId || record._docId), record);
  });
  return map;
}

function normalizeRole(value: any) {
  const raw = String(value || 'employee').trim().toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_+|_+$/g, '');
  if (['line_manager', 'linemanager', 'line_manger', 'lm', 'manager'].includes(raw)) return 'line_manager';
  if (['operation', 'operations', 'ops', 'operator'].includes(raw)) return 'operation';
  if (['owner', 'own'].includes(raw)) return 'owner';
  if (['supervisor', 'sup', 'shift_supervisor'].includes(raw)) return 'supervisor';
  if (['orientee', 'orientees', 'trainee', 'trainees', 'student'].includes(raw)) return 'orientee';
  if (['employee', 'emp', 'staff', 'user'].includes(raw)) return 'employee';
  return raw || 'employee';
}

function normalizeEmployeeIdForSafety(value: any) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return '';
  }
}

function isProtectedEmployeeId(value: any) {
  return normalizeEmployeeIdForSafety(value) === PRIMARY_OWNER_EMPLOYEE_ID;
}

function isProtectedRole(value: any) {
  const role = normalizeRole(value);
  return role === 'owner' || role === 'operation';
}

function normalizeWorkEmail(value: any) {
  const trimmed = String(value || '').trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.includes('@') ? trimmed : `${trimmed}@${DEFAULT_EMAIL_DOMAIN}`;
}

function nameKey(value: any) {
  return employeeNameKey(value);
}

function getManagerName(managerId: string, incomingNameById: Map<string, string>, existingByEmployeeId: Map<string, any>) {
  if (!managerId) return '';
  return incomingNameById.get(managerId) || existingByEmployeeId.get(managerId)?.fullName || existingByEmployeeId.get(managerId)?.employeeName || '';
}

function buildEmployeePayload(input: { employeeId: string; fullName: string; email: string; lineManagerEmployeeId: string; lineManagerName: string; role: string; setInitialActive?: boolean }) {
  const fullName = normalizeEmployeeName(input.fullName);
  const fullNameKey = nameKey(fullName);
  return {
    employeeId: input.employeeId,
    employeeIdNormalized: input.employeeId,
    fullName,
    employeeName: fullName,
    fullNameKey,
    employeeNameKey: fullNameKey,
    lineManagerEmployeeId: input.lineManagerEmployeeId || '',
    lineManagerId: input.lineManagerEmployeeId || '',
    lineManagerName: input.lineManagerName || '',
    role: input.role,
    email: normalizeEmployeeEmail(input.email),
    ...(input.setInitialActive ? { isActive: true } : {}),
  };
}


function hasOwnValue(object: any, key: string) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

function isAccountEmailLocked(record: EmployeeRecord | null | undefined) {
  return Boolean(record && (record.hasAuthUid || String(record.accountStatus || '').toLowerCase() === 'activated'));
}

function overrideFieldLabel(field: OverrideField) {
  const labels: Record<OverrideField, string> = {
    fullName: 'Employee Name',
    email: 'Email',
    lastWorkingDate: 'Last Working Date',
    startDate: 'Orientee Start Date',
    finishDate: 'Orientee Finish Date',
  };
  return labels[field];
}

function setTextOverride(overrides: Record<string, any>, field: 'fullName' | 'email', desired: string, imported: string) {
  const normalize = field === 'email' ? normalizeEmployeeEmail : normalizeEmployeeName;
  if (normalize(desired) === normalize(imported)) delete overrides[field];
  else overrides[field] = field === 'email' ? normalizeEmployeeEmail(desired) : normalizeEmployeeName(desired);
}

function setDateOverride(overrides: Record<string, any>, field: DateField, desired: string, imported: string | null) {
  const desiredDate = normalizeEmployeeIsoDate(desired);
  const importedDate = normalizeEmployeeIsoDate(imported);
  if (desiredDate === importedDate) delete overrides[field];
  else overrides[field] = desiredDate || null;
}

function buildSourceBackedOverrides(record: EmployeeRecord, form: EditForm) {
  const view = getEmployeeSourceView(record);
  const overrides = { ...(record.manualOverrides || {}) };
  setTextOverride(overrides, 'fullName', form.fullName, view.importedFullName || '');
  setTextOverride(overrides, 'email', form.email, view.importedEmail || '');
  if (view.hasStaffSource) setDateOverride(overrides, 'lastWorkingDate', form.lastWorkingDate, view.importedLastWorkingDate);
  if (view.hasOrienteeSource) {
    setDateOverride(overrides, 'startDate', form.startDate, view.importedStartDate);
    setDateOverride(overrides, 'finishDate', form.finishDate, view.importedFinishDate);
  }
  return overrides;
}

function dateFromLocalIso(value: string) {
  const iso = normalizeEmployeeIsoDate(value);
  if (!iso) return new Date();
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function toLocalIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function resolveManagerName(managerId: string) {
  const id = managerId.trim();
  if (!id) return '';
  return resolveEmployeeAuthorityManagerName(id);
}

const ACTIVE_EMPLOYEE_EXPORT_COLUMNS = [
  'Employee ID',
  'Full Name',
  'Display Name',
  'Role',
  'Type',
  'Area / Unit',
  'Line Manager',
  'Email',
  'Phone',
  'Status',
  'Active',
  'Created At',
  'Updated At',
];

function exportEmployeeRow(docId: string, data: any) {
  const employeeId = String(data.employeeId || docId || '').trim();
  if (!employeeId) return null;
  return {
    'Employee ID': employeeId,
    'Full Name': String(data.fullName || data.employeeName || '').trim(),
    'Display Name': String(data.employeeName || data.displayName || data.fullName || '').trim(),
    Role: ROLE_LABELS[normalizeRole(data.role)] || 'Employee',
    Type: String(data.type || data.employeeType || data.staffType || '').trim(),
    'Area / Unit': String(data.area || data.unit || data.department || '').trim(),
    'Line Manager': String(data.lineManagerName || data.lineManagerEmployeeId || data.lineManagerId || '').trim(),
    Email: String(data.email || '').trim().toLowerCase(),
    Phone: String(data.phone || data.mobile || data.mobileNumber || '').trim(),
    Status: String(data.accountStatus || '').trim(),
    Active: data.isActive === false ? 'No' : 'Yes',
    'Created At': formatFirestoreDate(data.createdAt),
    'Updated At': formatFirestoreDate(data.updatedAt),
  };
}

async function shareEmployeeExport(uri: string) {
  try {
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      Alert.alert('Share unavailable', 'Sharing is not available on this device.');
      return;
    }
    await Sharing.shareAsync(uri);
  } catch (error) {
    console.log('Share employee export error:', error);
    Alert.alert('Share failed', 'Could not share the export file.');
  }
}

async function emailEmployeeExport(uri: string, dateKey: string, generatedAt: Date, generatedBy: string) {
  try {
    const available = await MailComposer.isAvailableAsync();
    if (!available) {
      await shareEmployeeExport(uri);
      return;
    }
    await MailComposer.composeAsync({
      recipients: [],
      subject: `Active Employee List - ${dateKey}`,
      body: [
        'Dear Team,',
        '',
        'Please find attached the active employee list generated from DutySync.',
        '',
        `Generated at: ${formatDateTime(generatedAt)}`,
        `Generated by: ${generatedBy}`,
        '',
        'Regards,',
      ].join('\n'),
      attachments: [uri],
    });
  } catch (error) {
    console.log('Email employee export error:', error);
    Alert.alert('Email failed', 'Could not open the email composer.');
  }
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateTime(date: Date) {
  return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatFirestoreDate(value: any) {
  const date = value?.toDate
    ? value.toDate()
    : value instanceof Date
      ? value
      : Number.isFinite(Number(value)) && Number(value) > 0
        ? new Date(Number(value))
        : null;
  return date && !Number.isNaN(date.getTime()) ? formatDateTime(date) : '';
}

function hasEmployeeChanged(existing: any, next: any, includeRole: boolean) {
  const checks = [
    ['fullName', next.fullName],
    ['employeeName', next.employeeName],
    ['fullNameKey', next.fullNameKey],
    ['employeeNameKey', next.employeeNameKey],
    ['email', next.email],
    ['lineManagerEmployeeId', next.lineManagerEmployeeId],
    ['lineManagerId', next.lineManagerId],
    ['lineManagerName', next.lineManagerName],
  ];
  if (includeRole) checks.push(['role', next.role]);
  return checks.some(([key, value]) => String(existing?.[key] || '') !== String(value || ''));
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 10 },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2, lineHeight: 18 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  sourceSection: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 14, marginBottom: 16 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 8 },
  sourceValueBlock: { borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 12, marginTop: 10 },
  sourceValueHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sourceValueTitle: { color: colors.text, fontSize: 13, fontWeight: '900', flex: 1 },
  sourceValueLine: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 5, lineHeight: 17 },
  sourceValueEffective: { color: colors.navy, fontSize: 12, fontWeight: '900', marginTop: 5, lineHeight: 17 },
  accountEmailNote: { color: colors.red, fontSize: 11, fontWeight: '800', lineHeight: 16, marginTop: 8 },
  inlineResetButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.coralSoft },
  inlineResetText: { color: colors.coral, fontSize: 11, fontWeight: '900' },
  dateControl: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 14, marginBottom: 12 },
  dateButtonRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10 },
  dateValueButton: { flex: 1, minHeight: 46, borderRadius: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', gap: 8, alignItems: 'center' },
  dateValueText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  clearDateButton: { minHeight: 46, borderRadius: 15, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  clearDateText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  datePickerWrap: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 10, marginBottom: 12 },
  smallButton: { minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  smallButtonText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  searchRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  searchInput: { flex: 1, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15 },
  searchBtn: { width: 54, height: 54, borderRadius: 18, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  resultCard: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  resultName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  resultSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 3 },
  showcaseResult: { color: colors.coral, fontSize: 11, fontWeight: '900', marginTop: 5 },
  roleBadge: { backgroundColor: colors.sageSoft, color: colors.sage, overflow: 'hidden', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, fontSize: 11, fontWeight: '900' },
  showcaseHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  showcaseIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  showcaseProtected: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: colors.cream2, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 15 },
  showcaseProtectedTitle: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  showcaseProtectedBody: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  showcaseModeRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.cream2, borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, padding: 15 },
  showcaseModeTitle: { color: colors.navy, fontSize: 15, fontWeight: '900' },
  showcaseModeSub: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  showcaseWarning: { marginTop: 12, flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: colors.coralSoft, borderRadius: 16, padding: 12 },
  showcaseWarningText: { flex: 1, color: colors.coral, fontSize: 12, lineHeight: 18, fontWeight: '800' },
  showcaseSectionLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', letterSpacing: 1.4, marginTop: 18, marginBottom: 8, marginLeft: 3 },
  showcaseFeatureCard: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, backgroundColor: '#fff', overflow: 'hidden', paddingHorizontal: 14 },
  showcaseFeatureRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingVertical: 11 },
  showcaseFeatureBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.lightBorder },
  showcaseFeatureIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  showcaseFeatureTitle: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  showcaseFeatureSub: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  showcaseSafety: { marginTop: 12, flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: colors.sageSoft, borderRadius: 16, padding: 12 },
  showcaseSafetyText: { flex: 1, color: colors.navy, fontSize: 11.5, lineHeight: 17, fontWeight: '800' },
  showcaseSaveButton: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 14, ...shadow.soft },
  fieldLabel: { color: colors.text, fontSize: 13, fontWeight: '900', marginBottom: 7 },
  input: { backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 18, paddingHorizontal: 15, height: 54, color: colors.text, fontWeight: '800', fontSize: 15 },
  inputDisabled: { opacity: 0.65 },
  chairpersonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingVertical: 13 },
  roleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  roleChip: { paddingHorizontal: 13, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  roleChipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  roleChipText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  roleChipTextOn: { color: '#fff' },
  button: { backgroundColor: colors.coral, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 4, ...shadow.soft },
  buttonText: { color: colors.navy, fontWeight: '900', fontSize: 15 },
  secondaryButton: { minHeight: 52, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 4 },
  secondaryText: { color: colors.coral, fontWeight: '900', fontSize: 14 },
  deleteButton: { backgroundColor: colors.red, borderRadius: 18, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 12, ...shadow.soft },
  deleteText: { color: '#FFFFFF', fontWeight: '900', fontSize: 15 },
});
