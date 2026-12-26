import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import * as DocumentPicker from 'expo-document-picker';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { roleKey } from './DutySyncUI';
import {
  emailOfficialExport,
  generateOfficialScheduleExport,
  previewOfficialPdf,
  shareOfficialExport,
  validateOfficialScheduleExport,
  type OfficialExportArea,
  type OfficialExportFormat,
  type OfficialExportPerson,
  type OfficialExportShift,
  type OfficialScheduleExportResult,
} from './officialScheduleExport';

type Props = {
  visible: boolean;
  onClose: () => void;
  user: any;
  defaultArea?: OfficialExportArea;
  defaultShift?: OfficialExportShift;
};

const DEFAULT_APPROVED_PERSON: OfficialExportPerson = { employeeId: '7838', employeeName: 'Abdulraheem A. AlZahrani' };

type PickerTarget = 'prepared' | 'approved' | null;

const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 };
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };

const AREA_OPTIONS: Array<{ label: string; value: OfficialExportArea }> = [
  { label: 'All', value: 'all' },
  { label: 'Admin', value: 'admin' },
  { label: 'CC', value: 'cc' },
  { label: 'GC', value: 'gc' },
  { label: 'ER', value: 'er' },
  { label: 'AMB', value: 'ambulatory' },
  { label: 'Education', value: 'education' },
];

const SHIFT_OPTIONS: Array<{ label: string; value: OfficialExportShift }> = [
  { label: 'Both', value: 'both' },
  { label: 'Day', value: 'day' },
  { label: 'Night', value: 'night' },
];

const FORMAT_OPTIONS: Array<{ label: string; value: OfficialExportFormat }> = [
  { label: 'PDF', value: 'pdf' },
  { label: 'PDF + Excel', value: 'both' },
  { label: 'Excel', value: 'excel' },
];

export default function OfficialScheduleExportModal({ visible, onClose, user, defaultArea = 'all', defaultShift = 'both' }: Props) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  const canExportOfficialSchedule = ['owner', 'operation'].includes(roleKey(user?.role));
  const today = useMemo(() => toIsoDate(new Date()), []);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(toIsoDate(addDays(new Date(), 6)));
  const [area, setArea] = useState<OfficialExportArea>(defaultArea);
  const [shift, setShift] = useState<OfficialExportShift>(defaultShift);
  const [format, setFormat] = useState<OfficialExportFormat>('pdf');
  const [includeLogo, setIncludeLogo] = useState(true);
  const [organizationLogoUri, setOrganizationLogoUri] = useState('');
  const [organizationLogoName, setOrganizationLogoName] = useState('');
  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeEventAppendix, setIncludeEventAppendix] = useState(true);
  const [preparedBy, setPreparedBy] = useState<OfficialExportPerson>(personFromUser(user));
  const [approvedBy, setApprovedBy] = useState<OfficialExportPerson>(DEFAULT_APPROVED_PERSON);
  const [employees, setEmployees] = useState<OfficialExportPerson[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [dateTarget, setDateTarget] = useState<'start' | 'end' | null>(null);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<OfficialScheduleExportResult | null>(null);

  useEffect(() => {
    if (visible && !canExportOfficialSchedule) onClose();
  }, [canExportOfficialSchedule, onClose, visible]);

  useEffect(() => {
    if (!visible || !canExportOfficialSchedule) return;
    setArea(defaultArea);
    setShift(defaultShift);
    setPreparedBy(personFromUser(user));
    setPickerTarget(null);
    setEmployeeSearch('');
    setDateTarget(null);
    setResult(null);
  }, [visible, canExportOfficialSchedule, defaultArea, defaultShift, user?.employeeId, user?.employeeName, user?.fullName]);

  useEffect(() => {
    setResult(null);
  }, [
    startDate,
    endDate,
    area,
    shift,
    format,
    preparedBy.employeeId,
    approvedBy.employeeId,
    includeLogo,
    organizationLogoUri,
    includeSummary,
    includeEventAppendix,
  ]);

  useEffect(() => {
    if (!visible || !canExportOfficialSchedule || employees.length) return;
    let mounted = true;
    async function loadEmployees() {
      try {
        setLoadingEmployees(true);
        const snap = await getDocs(query(collection(db, 'employeeDirectory'), where('isActive', '==', true), limit(700)));
        if (!mounted) return;
        const rows = snap.docs
          .map((docSnap) => {
            const data: any = docSnap.data() || {};
            return {
              employeeId: String(data.employeeId || docSnap.id || '').trim(),
              employeeName: String(data.employeeName || data.fullName || data.name || '').trim(),
              role: String(data.role || '').trim(),
            };
          })
          .filter((row) => row.employeeId && row.employeeName)
          .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
        setEmployees(rows);
      } catch (error) {
        console.log('Official export employees load error:', error);
      } finally {
        if (mounted) setLoadingEmployees(false);
      }
    }
    void loadEmployees();
    return () => {
      mounted = false;
    };
  }, [visible, canExportOfficialSchedule, employees.length]);

  const filteredEmployees = useMemo(() => {
    const search = normalizeSearch(employeeSearch);
    if (!search) return employees.slice(0, 18);
    return employees
      .filter((employee) => normalizeSearch(`${employee.employeeName} ${employee.employeeId}`).includes(search))
      .slice(0, 40);
  }, [employeeSearch, employees]);

  const options = {
    startDate,
    endDate,
    area,
    shift,
    format,
    preparedBy,
    approvedBy,
    includeEventAppendix,
    includeSummary,
    includeLogo,
    organizationLogoUri,
    requestedBy: personFromUser(user),
  };

  async function pickOrganizationLogo() {
    try {
      const selected = await DocumentPicker.getDocumentAsync({
        type: ['image/png', 'image/jpeg'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (selected.canceled) return;
      const asset = selected.assets?.[0];
      if (!asset?.uri) return;
      setOrganizationLogoUri(asset.uri);
      setOrganizationLogoName(asset.name || 'Organization logo');
      setIncludeLogo(true);
    } catch (error: any) {
      console.log('Official export logo picker error:', error);
      Alert.alert('Logo not selected', error?.message || 'Could not select the organization logo.');
    }
  }

  async function generate() {
    if (!canExportOfficialSchedule) {
      onClose();
      return;
    }
    const validation = validateOfficialScheduleExport(options);
    if (validation) {
      Alert.alert('Review export', validation);
      return;
    }
    try {
      setGenerating(true);
      const nextResult = await generateOfficialScheduleExport(options);
      setResult(nextResult);
      Alert.alert('Export ready', 'Official schedule export is ready.');
    } catch (error: any) {
      console.log('Official schedule export error:', error);
      Alert.alert('Export failed', error?.message || 'Could not create official schedule export.');
    } finally {
      setGenerating(false);
    }
  }

  function selectEmployee(employee: OfficialExportPerson) {
    if (pickerTarget === 'prepared') setPreparedBy(employee);
    if (pickerTarget === 'approved') setApprovedBy(employee);
    setPickerTarget(null);
    setEmployeeSearch('');
  }

  function closeEmployeePicker() {
    setPickerTarget(null);
    setEmployeeSearch('');
  }

  function handleRequestClose() {
    if (pickerTarget) {
      closeEmployeePicker();
      return;
    }
    onClose();
  }

  function applyDateRange(fromDate: Date, toDate: Date) {
    const start = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const end = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
    const dayCount = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (dayCount > 42) {
      Alert.alert('Maximum 42 days', 'Official Schedule export supports up to 42 consecutive days.');
      return;
    }
    setStartDate(toIsoDate(start));
    setEndDate(toIsoDate(end));
    setDateTarget(null);
    setResult(null);
  }

  if (!canExportOfficialSchedule) return null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleRequestClose}>
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.headerWrap}>
            <LinearGradient colors={[colors.navy, colors.navy2]} style={styles.hero}>
              <View style={styles.heroIcon}>
                <Ionicons name="document-text-outline" size={22} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroEyebrow}>OFFICIAL OUTPUT</Text>
                <Text style={styles.title}>Export Schedule</Text>
                <Text style={styles.subtitle}>Print-ready DutySync schedule for up to 42 consecutive days.</Text>
              </View>
              <View style={styles.heroLimit}>
                <Text style={styles.heroLimitValue}>42</Text>
                <Text style={styles.heroLimitLabel}>DAYS MAX</Text>
              </View>
              <TouchableOpacity style={styles.closeButton} onPress={handleRequestClose} activeOpacity={0.82} hitSlop={HIT_SLOP_10}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </LinearGradient>
          </View>

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.card}>
              <View style={styles.sectionHeadingRow}>
                <View style={styles.sectionIcon}><Ionicons name="calendar-outline" size={16} color={appearanceColor(colors.coral, 'accent')} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Schedule Period</Text>
                  <Text style={styles.sectionSub}>Choose the full export window in the DutySync calendar.</Text>
                </View>
              </View>
              <View style={styles.dateRail}>
                <DateButton label="FROM" value={formatDisplayDate(startDate)} onPress={() => setDateTarget('start')} tone="blue" />
                <View style={styles.dateBridge}>
                  <View style={styles.dateBridgeLine} />
                  <View style={styles.dateBridgeNode}><Ionicons name="arrow-forward" size={13} color="#FFFFFF" /></View>
                </View>
                <DateButton label="TO" value={formatDisplayDate(endDate)} onPress={() => setDateTarget('end')} tone="coral" />
              </View>
              <Text style={styles.helper}>{rangeDayCount(startDate, endDate)} selected days - maximum 42.</Text>
            </View>

            <View style={styles.card}>
              <Text style={[styles.sectionTitle, styles.sectionTitleStandalone]}>Scope</Text>
              <SegmentedRow items={AREA_OPTIONS} value={area} onChange={(value) => setArea(value as OfficialExportArea)} />
              <SegmentedRow items={SHIFT_OPTIONS} value={shift} onChange={(value) => setShift(value as OfficialExportShift)} />
              <SegmentedRow items={FORMAT_OPTIONS} value={format} onChange={(value) => setFormat(value as OfficialExportFormat)} />
            </View>

            <View style={styles.card}>
              <Text style={[styles.sectionTitle, styles.sectionTitleStandalone]}>Signatures</Text>
              <PersonButton label="Prepared By" person={preparedBy} onPress={() => setPickerTarget('prepared')} />
              <PersonButton label="Approved By" person={approvedBy} onPress={() => setPickerTarget('approved')} />
            </View>

            <View style={styles.card}>
              <Text style={[styles.sectionTitle, styles.sectionTitleStandalone]}>Package</Text>
              <ToggleRow label="Include Organization Logo" value={includeLogo} onPress={() => setIncludeLogo((value) => !value)} />
              <TouchableOpacity style={styles.logoPicker} onPress={pickOrganizationLogo} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Organization Logo</Text>
                  <Text style={styles.fieldValue} numberOfLines={1}>{organizationLogoName || 'Select PNG or JPG'}</Text>
                </View>
                {!!organizationLogoUri && (
                  <TouchableOpacity
                    style={styles.clearLogo}
                    onPress={() => {
                      setOrganizationLogoUri('');
                      setOrganizationLogoName('');
                    }}
                    activeOpacity={0.82}
                    hitSlop={HIT_SLOP_10}
                  >
                    <Ionicons name="close" size={16} color={appearanceColor(colors.coral, 'accent')} />
                  </TouchableOpacity>
                )}
                <Ionicons name="image-outline" size={20} color={appearanceColor(colors.coral, 'accent')} />
              </TouchableOpacity>
              <ToggleRow label="Include Summary" value={includeSummary} onPress={() => setIncludeSummary((value) => !value)} />
              <ToggleRow label="Include Event Appendix" value={includeEventAppendix} onPress={() => setIncludeEventAppendix((value) => !value)} />
            </View>

            <TouchableOpacity style={[styles.primaryButton, generating && styles.disabledButton]} onPress={generate} disabled={generating} activeOpacity={0.86} hitSlop={HIT_SLOP_8}>
              {generating ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="document-text-outline" size={20} color="#FFFFFF" />}
              <Text style={styles.primaryText}>{generating ? 'Creating Export' : 'Create Export'}</Text>
            </TouchableOpacity>

            {result && (
              <View style={styles.resultCard}>
                <View style={styles.resultTop}>
                  <View style={styles.resultIcon}>
                    <Ionicons name="checkmark-circle-outline" size={26} color={appearanceColor(colors.sage, 'success')} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resultTitle}>Export ready</Text>
                    <Text style={styles.resultSub}>{result.summary.rowCount} staff rows | {result.summary.dateCount} days</Text>
                  </View>
                </View>
                <View style={styles.actionGrid}>
                  {!!result.pdfUri && <ActionButton icon="eye-outline" label="Preview PDF" onPress={() => previewOfficialPdf(result.pdfUri)} />}
                  <ActionButton icon="mail-outline" label="Email Export" onPress={() => emailOfficialExport(result, options)} />
                  <ActionButton icon="share-social-outline" label="Share Export" onPress={() => shareOfficialExport(result)} />
                </View>
              </View>
            )}
          </ScrollView>

          <EmployeePicker
            visible={!!pickerTarget}
            title={pickerTarget === 'prepared' ? 'Select Prepared By' : 'Select Approved By'}
            employees={filteredEmployees}
            search={employeeSearch}
            loading={loadingEmployees}
            onChangeSearch={setEmployeeSearch}
            onSelect={selectEmployee}
            onClose={closeEmployeePicker}
          />

          <Modal transparent animationType="fade" visible={!!dateTarget} onRequestClose={() => setDateTarget(null)}>
            <View style={styles.calendarOverlay}>
              <View style={styles.calendarSheet}>
                <DutySyncDateRangeCalendar
                  key={`official-export-range:${dateTarget}:${startDate}:${endDate}`}
                  mode="range"
                  title="Official Schedule Period"
                  subtitle="Choose From and To in one calendar. Maximum 42 consecutive days."
                  startDate={parseIsoDate(startDate)}
                  endDate={parseIsoDate(endDate)}
                  fallbackDate={parseIsoDate(dateTarget === 'start' ? startDate : endDate)}
                  initialField={dateTarget || 'start'}
                  startLabel="From"
                  endLabel="To"
                  applyLabel="Apply Period"
                  onApplyRange={applyDateRange}
                  onClose={() => setDateTarget(null)}
                />
              </View>
            </View>
          </Modal>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function DateButton({ label, value, onPress, tone }: { label: string; value: string; onPress: () => void; tone: 'blue' | 'coral' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  return (
    <TouchableOpacity style={[styles.dateButton, tone === 'blue' ? styles.dateButtonBlue : styles.dateButtonCoral]} onPress={onPress} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
      <View style={styles.dateButtonTop}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Ionicons name="calendar-outline" size={16} color={appearance.color(tone === 'blue' ? colors.blue : colors.coral, tone === 'blue' ? 'info' : 'accent')} />
      </View>
      <Text style={styles.dateValue}>{value}</Text>
    </TouchableOpacity>
  );
}

function PersonButton({ label, person, onPress }: { label: string; person: OfficialExportPerson; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  return (
    <TouchableOpacity style={styles.personButton} onPress={onPress} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
      <View style={{ flex: 1 }}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.fieldValue} numberOfLines={1}>{person.employeeName || 'Select employee'}</Text>
        {!!person.employeeId && <Text style={styles.personMeta}>{person.employeeId}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={appearanceColor(colors.mutedText, 'secondary')} />
    </TouchableOpacity>
  );
}

function ToggleRow({ label, value, onPress }: { label: string; value: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  return (
    <TouchableOpacity style={styles.toggleRow} onPress={onPress} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <View style={[styles.checkBox, value && styles.checkBoxActive]}>
        {value && <Ionicons name="checkmark" size={17} color="#FFFFFF" />}
      </View>
    </TouchableOpacity>
  );
}

function SegmentedRow({ items, value, onChange }: { items: Array<{ label: string; value: string }>; value: string; onChange: (value: string) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  return (
    <View style={styles.segmentWrap}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <TouchableOpacity key={item.value} style={[styles.segment, selected && styles.segmentActive]} onPress={() => onChange(item.value)} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
            <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function ActionButton({ icon, label, onPress }: { icon: any; label: string; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  return (
    <TouchableOpacity style={styles.actionButton} onPress={onPress} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
      <Ionicons name={icon} size={18} color={appearanceColor(colors.navy, 'text')} />
      <Text style={styles.actionText}>{label}</Text>
    </TouchableOpacity>
  );
}

function EmployeePicker({
  visible,
  title,
  employees,
  search,
  loading,
  onChangeSearch,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  employees: OfficialExportPerson[];
  search: string;
  loading: boolean;
  onChangeSearch: (value: string) => void;
  onSelect: (employee: OfficialExportPerson) => void;
  onClose: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.officialScheduleExport);
  const styles = appearance.styles;
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  return (
    <View style={[StyleSheet.absoluteFillObject, styles.inlinePickerOverlay]} accessibilityViewIsModal>
      <KeyboardAvoidingView style={[styles.pickerOverlay, { paddingTop: insets.top + 8 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.pickerSheet, { paddingBottom: Math.max(16, insets.bottom + 14) }]}>
          <View style={styles.pickerHeader}>
            <Text style={styles.pickerTitle}>{title}</Text>
            <TouchableOpacity style={styles.smallClose} onPress={onClose} activeOpacity={0.82} hitSlop={HIT_SLOP_10}>
              <Ionicons name="close" size={22} color={appearanceColor(colors.text, 'text')} />
            </TouchableOpacity>
          </View>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
            <TextInput
              value={search}
              onChangeText={onChangeSearch}
              placeholder="Search by name or ID"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              style={styles.searchInput}
              autoCapitalize="none"
            />
          </View>
          {loading ? (
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginTop: 24 }} />
          ) : (
            <ScrollView contentContainerStyle={styles.employeeList} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {employees.map((employee) => (
                <TouchableOpacity key={`${employee.employeeId}_${employee.employeeName}`} style={styles.employeeRow} onPress={() => onSelect(employee)} activeOpacity={0.84} hitSlop={HIT_SLOP_8}>
                  <View style={styles.employeeAvatar}>
                    <Text style={styles.employeeAvatarText}>{initials(employee.employeeName)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.employeeName}>{employee.employeeName}</Text>
                    <Text style={styles.employeeMeta}>{employee.employeeId}</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {!employees.length && <Text style={styles.emptyText}>No active employees found.</Text>}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function personFromUser(user: any): OfficialExportPerson {
  return {
    employeeId: String(user?.employeeId || user?.id || '').trim(),
    employeeName: String(user?.employeeName || user?.fullName || user?.name || '').trim(),
    role: String(user?.role || '').trim(),
  };
}

function normalizeSearch(value: string) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseIsoDate(value: string) {
  const [year, month, day] = String(value || '').split('-').map((part) => Number(part));
  return new Date(year || 1970, (month || 1) - 1, day || 1);
}

function formatDisplayDate(value: string) {
  return parseIsoDate(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function rangeDayCount(startDate: string, endDate: string) {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
}

function initials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((part) => part[0]).join('') || '?').toUpperCase();
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  headerWrap: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
  hero: { minHeight: 112, borderRadius: 26, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, ...shadow.soft },
  heroIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  heroEyebrow: { color: 'rgba(255,255,255,0.66)', fontSize: 10, fontWeight: '900', letterSpacing: 1.1, marginBottom: 3 },
  title: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900' },
  subtitle: { color: 'rgba(255,255,255,0.76)', fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  heroLimit: { minWidth: 56, height: 56, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  heroLimitValue: { color: '#FFFFFF', fontSize: 20, lineHeight: 22, fontWeight: '900' },
  heroLimitLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 7, fontWeight: '900', letterSpacing: 0.5, marginTop: 1 },
  closeButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 34, gap: 12 },
  card: { borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, ...shadow.soft },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  sectionIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  sectionTitleStandalone: { marginBottom: 12 },
  sectionSub: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  dateRail: { flexDirection: 'row', alignItems: 'center' },
  dateButton: { flex: 1, minHeight: 72, borderRadius: 19, borderWidth: 1, padding: 12, justifyContent: 'space-between' },
  dateButtonBlue: { backgroundColor: colors.blueSoft, borderColor: '#CFEAF7' },
  dateButtonCoral: { backgroundColor: colors.coralSoft, borderColor: '#F7D6D0' },
  dateButtonTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dateValue: { color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 8 },
  dateBridge: { width: 42, alignItems: 'center', justifyContent: 'center' },
  dateBridgeLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: '#DFE5EC' },
  dateBridgeNode: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  fieldLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  fieldValue: { color: colors.text, fontSize: 14, fontWeight: '900' },
  helper: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 10 },
  noteBox: { borderRadius: 16, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: '#D7ECFA', padding: 11, marginTop: 2 },
  noteText: { color: colors.mutedText, fontSize: 11, lineHeight: 17, fontWeight: '800' },
  segmentWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  segment: { minHeight: 44, borderRadius: 15, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  segmentText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  segmentTextActive: { color: '#FFFFFF' },
  personButton: { minHeight: 68, borderRadius: 18, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  personMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 2 },
  toggleRow: { minHeight: 52, borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, marginBottom: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggleLabel: { color: colors.text, fontSize: 13, fontWeight: '900' },
  checkBox: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  checkBoxActive: { backgroundColor: colors.sage, borderColor: colors.sage },
  logoPicker: { minHeight: 60, borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearLogo: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  primaryButton: { minHeight: 58, borderRadius: 20, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, ...shadow.soft },
  disabledButton: { opacity: 0.72 },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  resultCard: { borderRadius: 22, backgroundColor: '#EEF9F2', borderWidth: 1, borderColor: '#D7EFE1', padding: 14 },
  resultTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  resultIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  resultTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  resultSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 2 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  actionButton: { flexGrow: 1, minHeight: 44, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  actionText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  calendarOverlay: { flex: 1, backgroundColor: 'rgba(14,28,49,0.50)', justifyContent: 'flex-end', paddingHorizontal: 12, paddingTop: 24 },
  calendarSheet: { width: '100%', maxHeight: '92%', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', backgroundColor: colors.cream, ...shadow.soft },
  inlinePickerOverlay: { zIndex: 90, elevation: 50 },
  pickerOverlay: { flex: 1, backgroundColor: 'rgba(14,28,49,0.45)', justifyContent: 'flex-end' },
  pickerSheet: { maxHeight: '82%', borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: colors.cream, padding: 16 },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  pickerTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  smallClose: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  searchBox: { minHeight: 48, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800', padding: 0 },
  employeeList: { paddingTop: 12, paddingBottom: 28, gap: 8 },
  employeeRow: { minHeight: 62, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  employeeAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  employeeAvatarText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  employeeName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  employeeMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 2 },
  emptyText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', textAlign: 'center', paddingVertical: 24 },
});
