import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from './firebaseConfig';
import { signOut } from 'firebase/auth';
import * as Application from 'expo-application';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as XLSX from 'xlsx';
import { collection, doc, getDoc, getDocs, limit, query, setDoc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors, shadow, getRoleConfig } from './theme';
import { AppHeader, FieldRow, PremiumCard, getInitials, isManagementRole, roleKey, ui } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import RosterImport from './components/RosterImport';

type ExportType = 'vacation' | 'days_off' | 'all';

export default function ProfileScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const management = isManagementRole(user?.role);
  const roleCfg = getRoleConfig(user?.role || 'employee');
  const isOwner = roleKey(user?.role) === 'owner';
  const profileRoleKey = String(user?.role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const ownerOrOperationTools = ['owner', 'operation', 'operations', 'ops'].includes(profileRoleKey);  const [exportModal, setExportModal] = useState(false);
  const exportRoleKey = String(user?.role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const canExportRequests = ['owner', 'operation', 'operations', 'ops', 'line_manager', 'linemanager', 'lm', 'manager'].includes(exportRoleKey);  const [rosterModal, setRosterModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingCoverage, setSavingCoverage] = useState(false);
  const [coverageSettings, setCoverageSettings] = useState({ ccIdealCount: '21', gcIdealCount: '14', erIdealCount: '3' });

  useEffect(() => {
    if (management) loadCoverageSettings();
  }, [management]);

  async function loadCoverageSettings() {
    try {
      const snap = await getDoc(doc(db, 'settings', 'coverage'));
      if (snap.exists()) {
        const data: any = snap.data();
        setCoverageSettings({
          ccIdealCount: String(data.ccIdealCount ?? 21),
          gcIdealCount: String(data.gcIdealCount ?? 14),
          erIdealCount: String(data.erIdealCount ?? 3),
        });
      }
    } catch (error) {
      console.log('Coverage settings load error:', error);
    }
  }

  async function saveCoverageSettings() {
    const cc = Number(coverageSettings.ccIdealCount);
    const gc = Number(coverageSettings.gcIdealCount);
    const er = Number(coverageSettings.erIdealCount);
    if (![cc, gc, er].every((n) => Number.isFinite(n) && n >= 0)) {
      Alert.alert('Invalid value', 'Ideal counts must be valid numbers.');
      return;
    }
    try {
      setSavingCoverage(true);
      await setDoc(doc(db, 'settings', 'coverage'), {
        ccIdealCount: cc,
        gcIdealCount: gc,
        erIdealCount: er,
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
      }, { merge: true });
      Alert.alert('Saved', 'Coverage ideal coverage updated.');
    } catch (error) {
      console.log('Coverage settings save error:', error);
      Alert.alert('Error', 'Could not save coverage settings.');
    } finally {
      setSavingCoverage(false);
    }
  }

  async function exportRequests(type: ExportType) {
    try {
      setExporting(true);
      const snap = await getDocs(query(collection(db, 'requests'), limit(500)));
      const rows = snap.docs.map((d) => normalizeExportRow(d.data())).filter((row) => {
        if (type === 'all') return true;
        if (type === 'vacation') return row.requestType === 'Vacation Request';
        return row.requestType === 'Days OFF Request';
      });
      if (!rows.length) {
        Alert.alert('No data', 'No matching requests found for export.');
        return;
      }

      const data = rows.map((row) => {
        if (type === 'vacation') return {
          Period: row.period,
          'Request Type': 'Vacation Request',
          'Employee ID': row.employeeId,
          'Employee Name': row.employeeName,
          'Submitted On': row.submittedOn,
          From: row.from,
          To: row.to,
          'Total Days': row.totalDays,
          Status: row.status,
          'Notes / Reason': row.notes,
        };
        if (type === 'days_off') return {
          Period: row.period,
          'Request Type': 'Days OFF Request',
          'Employee ID': row.employeeId,
          'Employee Name': row.employeeName,
          'Submitted On': row.submittedOn,
          From: row.from,
          To: row.to,
          'Total Days': row.totalDays,
          Status: row.status,
          'Notes / Reason': row.notes,
        };
        return {
          Period: row.period,
          'Request Type': row.requestType,
          'Employee ID': row.employeeId,
          'Employee Name': row.employeeName,
          'Submitted On': row.submittedOn,
          'Start Date': row.from,
          'End Date': row.to,
          'Total Days': row.totalDays,
          Status: row.status,
          'Notes / Reason': row.notes,
          'Decision By': row.decisionBy,
          'Decision Date': row.decisionDate,
          'Rejection Reason': row.rejectionReason,
        };
      });

      const ws = XLSX.utils.json_to_sheet(data);
      ws['!cols'] = Object.keys(data[0]).map((key) => ({ wch: Math.max(14, key.length + 4) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Requests');
      const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const currentPeriod = getPeriodForDate(new Date());
      const label = type === 'vacation' ? 'Vacation_Requests' : type === 'days_off' ? 'Days_OFF_Requests' : 'All_Requests';
      const filename = `DutySync_${label}_Period_${currentPeriod.period}_${currentPeriod.year}.xlsx`;

      let savedMessage = '';
      if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
        const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (permissions.granted) {
          const uri = await FileSystem.StorageAccessFramework.createFileAsync(
            permissions.directoryUri,
            filename,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
          await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
          savedMessage = `Saved as ${filename} in the folder you selected.`;
        } else {
          const path = `${FileSystem.documentDirectory}${filename}`;
          await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
          savedMessage = `Saved inside app documents as ${filename}. Choose a folder next time to save it directly to Downloads.`;
        }
      } else {
        const path = `${FileSystem.documentDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
        savedMessage = `Saved inside app documents as ${filename}.`;
      }

      setExportModal(false);
      Alert.alert('Excel file is ready', savedMessage);
    } catch (error) {
      console.log('Export error:', error);
      Alert.alert('Export failed', 'Could not create the Excel file.');
    } finally {
      setExporting(false);
    }
  }

  const handleLogout = async () => {
    try {
      await signOut(auth);
      await AsyncStorage.removeItem('currentUser');
    } catch (error) {
      console.log('Logout error:', error);
    }

    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };


  const appVersionText = `${Application.nativeApplicationVersion || '1.0.0'} (${Application.nativeBuildVersion || '1'})`;

  const handleOpenPrivacyPolicy = () => {
    Alert.alert(
      'Privacy Policy',
      'DutySync is an internal workforce coordination application for authorized staff only. The app may store and process employee ID, name, work email, role, line manager relationship, roster and shift data, request records, booking confirmations, approval status, device push notification token, and basic audit information. This data is used only to operate staff scheduling visibility, vacation and days off requests, shift swap workflow, booking confirmations, dashboards, reports, and operational notifications. DutySync does not sell personal data and does not use employee data for advertising. Access to information is controlled by role permissions such as Employee, Line Manager, Operation, and Owner. Users must not share screenshots, exports, employee lists, roster information, or request details outside approved work purposes. Data accuracy depends on authorized roster and employee list uploads by permitted users.'
    );
  };

  const handleOpenUserPolicy = () => {
    Alert.alert(
      'User Policy',
      'DutySync is provided for official staff request and roster coordination only. Each user is responsible for keeping login credentials confidential and using the app only under their authorized role. Employees must submit accurate requests and review their roster information responsibly. Line Managers may review bookings and confirm only after the required HR/RMS/Mawared approval is completed. Operation and Owner users are responsible for maintaining employee records, roster uploads, coverage settings, request settings, and exports accurately. Any unauthorized access, sharing, editing, exporting, or misuse of employee data, schedules, requests, bookings, or reports is not allowed. If incorrect data is found, users should report it to the authorized Operation or Owner user for correction.'
    );
  };

  return (
    <SafeAreaView style={ui.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader title="Profile" user={user} />

        <View style={s.hero}>
          <View style={s.avatar}><Text style={s.avatarText}>{getInitials(user?.fullName || user?.name || 'DutySync')}</Text></View>
          <Text style={s.name}>{user?.fullName || user?.name || 'DutySync User'}</Text>
          <View style={s.rolePill}><Text style={s.roleText}>{roleCfg.label}</Text></View>
        </View>

        <PremiumCard>
          <Text style={s.cardTitle}>Employee Record</Text>
          <FieldRow label="Employee ID" value={user?.employeeId || 'Not available'} />
          <FieldRow label="Email" value={user?.email || 'Not available'} />
          <FieldRow label="Line Manager" value={user?.lineManagerName || user?.lineManagerEmployeeId || user?.lineManagerId || user?.lineManager || 'Not available'} />
          <FieldRow label="Role" value={roleCfg.label} />
          <FieldRow label="App Version" value={appVersionText} />
        </PremiumCard>

        <PremiumCard>
          <Text style={s.cardTitle}>Privacy & User Policy</Text>
          <ToolRow icon="shield-checkmark-outline" title="Privacy Policy" subtitle="How DutySync uses and protects app data" onPress={handleOpenPrivacyPolicy} />
          <ToolRow icon="document-text-outline" title="User Policy" subtitle="Authorized use and staff responsibilities" onPress={handleOpenUserPolicy} />
        </PremiumCard>

        {ownerOrOperationTools && (
          <>
            <PremiumCard>
              <Text style={s.cardTitle}>Management Tools</Text>
              <ToolRow icon="people-outline" title="Employee Management" onPress={() => navigation.navigate('EmployeeManagement', { user })} />
              {isOwner && (
                <ToolRow icon="key-outline" title="Reset Employee Password" onPress={() => navigation.navigate('OwnerPasswordReset', { user })} />
              )}
              {roleCfg.canUploadRosters && (
                <ToolRow icon="cloud-upload-outline" title="Upload Roster"  onPress={() => setRosterModal(true)} />
              )}
              <ToolRow icon="settings-outline" title="Request Settings"  onPress={() => navigation.navigate('RequestSettings', { user })} />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Coverage Settings</Text>
              <CoverageInput label="CC Staff Ideal Coverage" value={coverageSettings.ccIdealCount} onChangeText={(v: string) => setCoverageSettings((p) => ({ ...p, ccIdealCount: v.replace(/[^0-9]/g, '') }))} />
              <CoverageInput label="GC Staff Ideal Coverage" value={coverageSettings.gcIdealCount} onChangeText={(v: string) => setCoverageSettings((p) => ({ ...p, gcIdealCount: v.replace(/[^0-9]/g, '') }))} />
              <CoverageInput label="ER Staff Ideal Coverage" value={coverageSettings.erIdealCount} onChangeText={(v: string) => setCoverageSettings((p) => ({ ...p, erIdealCount: v.replace(/[^0-9]/g, '') }))} />
              <TouchableOpacity style={[s.saveBtn, savingCoverage && { opacity: 0.6 }]} onPress={saveCoverageSettings} disabled={savingCoverage}>
                {savingCoverage ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save Ideal Counts</Text>}
              </TouchableOpacity>
            </PremiumCard>
          </>
        )}

        {canExportRequests && (
          <PremiumCard>
            <Text style={s.cardTitle}>Reports & Export</Text>
            <ToolRow icon="download-outline" title="Export Requests to Excel" subtitle="Vacation, Days OFF, or all requests" onPress={() => setExportModal(true)} />
          </PremiumCard>
        )}

        <DutySyncAdBanner placement="profile" />

        <TouchableOpacity style={s.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={20} color={colors.red} />
          <Text style={s.logoutText}>Logout</Text>
        </TouchableOpacity>
      </ScrollView>

      <RosterImport visible={rosterModal} onClose={() => setRosterModal(false)} user={user} />

      <Modal visible={exportModal} transparent animationType="fade" onRequestClose={() => setExportModal(false)}>
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Export Requests to Excel</Text>
            <Text style={s.modalSub}>Choose what you want to export. The file will include period, submitted date, From, To, total days, status, and notes.</Text>
            <ExportButton title="Vacation Requests" disabled={exporting} onPress={() => exportRequests('vacation')} />
            <ExportButton title="Days OFF Requests" disabled={exporting} onPress={() => exportRequests('days_off')} />
            <ExportButton title="All Requests" disabled={exporting} onPress={() => exportRequests('all')} />
            {exporting && <ActivityIndicator color={colors.coral} style={{ marginTop: 12 }} />}
            <TouchableOpacity style={s.cancelBtn} onPress={() => setExportModal(false)} disabled={exporting}><Text style={s.cancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}


function CoverageInput({ label, value, onChangeText }: any) {
  return (
    <View style={s.coverageInputRow}>
      <Text style={s.coverageLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={colors.mutedText}
        style={s.coverageInput}
      />
    </View>
  );
}

function ToolRow({ icon, title, subtitle, onPress }: any) {
  return (
    <TouchableOpacity style={s.toolRow} onPress={onPress} activeOpacity={0.85}>
      <View style={s.toolIcon}><Ionicons name={icon} size={20} color={colors.coral} /></View>
      <View style={{ flex: 1 }}><Text style={s.toolTitle}>{title}</Text><Text style={s.toolSub}>{subtitle}</Text></View>
      <Ionicons name="chevron-forward" size={19} color={colors.mutedText} />
    </TouchableOpacity>
  );
}
function ExportButton({ title, onPress, disabled }: any) { return <TouchableOpacity style={[s.exportBtn, disabled && { opacity: 0.55 }]} onPress={onPress} disabled={disabled}><Text style={s.exportText}>{title}</Text></TouchableOpacity>; }
function normalizeExportRow(raw: any) {
  const from = normalizeDate(raw?.from || raw?.startDate || '');
  const to = normalizeDate(raw?.to || raw?.endDate || '');
  const period = raw?.periodLabel || (from ? getPeriodForDate(new Date(`${from}T00:00:00`)).label : 'Not available');
  return {
    period,
    requestType: displayType(raw?.requestType || raw?.type),
    employeeId: String(raw?.employeeId || ''),
    employeeName: String(raw?.employeeName || raw?.fullName || raw?.name || ''),
    submittedOn: normalizeDate(raw?.createdAt || raw?.submittedOn || raw?.submittedAt),
    from,
    to,
    totalDays: Number(raw?.totalDays || calculateDays(from, to)),
    status: String(raw?.status || 'Pending'),
    notes: String(raw?.notes || raw?.reason || ''),
    decisionBy: String(raw?.decisionBy || ''),
    decisionDate: normalizeDate(raw?.decisionDate || raw?.decidedAt),
    rejectionReason: String(raw?.rejectionReason || ''),
  };
}
function normalizeDate(value: any) { if (!value) return ''; if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value; if (value?.toDate) return value.toDate().toISOString().slice(0, 10); if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10); const d = new Date(value); return Number.isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10); }
function displayType(type: any) { const value = String(type || '').toLowerCase(); if (value.includes('swap')) return 'Shift Swap Request'; if (value.includes('off')) return 'Days OFF Request'; return 'Vacation Request'; }
function calculateDays(from: string, to: string) { const a = new Date(`${from}T00:00:00`); const b = new Date(`${to}T00:00:00`); if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0; return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1); }

const s = StyleSheet.create({
  hero: { backgroundColor: colors.navy, borderRadius: 28, alignItems: 'center', padding: 22, marginBottom: 14, ...shadow.soft },
  avatar: { width: 76, height: 76, borderRadius: 26, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  avatarText: { color: '#fff', fontSize: 24, fontWeight: '900' },
  name: { color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'center' },
  rolePill: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 8 },
  roleText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 8 },
  sectionHint: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 18, marginBottom: 10 },
  coverageInputRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  coverageLabel: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  coverageInput: { width: 88, minHeight: 42, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center' },
  saveBtn: { minHeight: 48, borderRadius: 18, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  saveText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  toolIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  toolTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  toolSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  logoutBtn: { minHeight: 54, borderRadius: 20, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 28 },
  logoutText: { color: colors.red, fontSize: 15, fontWeight: '900' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(6,27,53,0.35)', justifyContent: 'center', padding: 22 },
  modalCard: { backgroundColor: colors.cream, borderRadius: 28, padding: 20, ...shadow.soft },
  modalTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  modalSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 6, marginBottom: 14 },
  exportBtn: { minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  exportText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  cancelBtn: { alignItems: 'center', marginTop: 14 },
  cancelText: { color: colors.mutedText, fontSize: 14, fontWeight: '900' },
});
