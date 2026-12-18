import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '../icons/DutySyncIonicons';
import AdaptiveGrid from '../components/AdaptiveGrid';
import { getInitials } from '../DutySyncUI';
import { evaluateEffectiveEmployeeAccess, getEmployeeSourceView } from '../employeeAccess';
import { loadViewAsEmployeeDirectory } from '../employeeAuthorityService';
import { colors, shadow } from '../theme';
import type { Employee } from '../useEmployees';
import type { CanonicalRole } from '../roles';
import { useAppSession, type ViewAsStartResult } from '../session/AppSessionContext';
import { resolveViewAsEmployeeSelection } from './viewAsSelectionPolicy';

const ROLE_OPTIONS: Array<{ role: CanonicalRole; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { role: 'employee', label: 'Employee', icon: 'person-outline' },
  { role: 'orientee', label: 'Orientee', icon: 'school-outline' },
  { role: 'supervisor', label: 'Supervisor', icon: 'people-outline' },
  { role: 'line_manager', label: 'Line Manager', icon: 'git-network-outline' },
  { role: 'operation', label: 'Operation', icon: 'layers-outline' },
  { role: 'owner', label: 'Owner', icon: 'shield-checkmark-outline' },
];

function roleLabel(value: unknown) {
  const role = String(value || 'employee').trim().toLowerCase();
  return ROLE_OPTIONS.find((item) => item.role === role)?.label || 'Employee';
}

type Props = { visible: boolean; onClose: () => void };
type ViewAsEmployee = Employee & {
  employeeDocumentId: string;
  employeeIdNormalized?: string;
  staffProfile?: Record<string, any> | null;
  orienteeProfileSummary?: Record<string, any> | null;
  manualOverrides?: Record<string, any>;
  accessApproved?: boolean;
  manuallyDisabled?: boolean;
  identitySyncVersion?: number;
  staffSourceActive?: boolean;
  orienteeSourceActive?: boolean;
  effectivePersonType?: string | null;
};

function normalizeSearchText(value: unknown) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeSearchId(value: unknown) {
  const text = String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const digits = text.replace(/\D/g, '').replace(/^0+/, '');
  return { text, digits };
}

function employeeSearchValues(employee: ViewAsEmployee) {
  const sourceView = getEmployeeSourceView(employee);
  return [
    sourceView.effectiveFullName,
    sourceView.effectiveEmail,
    sourceView.staffImportedName,
    sourceView.staffImportedEmail,
    sourceView.orienteeImportedName,
    sourceView.orienteeImportedEmail,
    employee.fullName,
    employee.employeeName,
    employee.email,
    employee.employeeId,
    employee.employeeIdNormalized,
    employee.employeeDocumentId,
    employee.department,
    employee.role,
    employee.lineManagerName,
    employee.staffProfile?.displayName,
    employee.staffProfile?.staffName,
    employee.staffProfile?.emailDisplayName,
    employee.staffProfile?.email,
    employee.staffProfile?.employeeId,
    employee.orienteeProfileSummary?.displayName,
    employee.orienteeProfileSummary?.fullName,
    employee.orienteeProfileSummary?.emailDisplayName,
    employee.orienteeProfileSummary?.kfmcEmail,
    employee.orienteeProfileSummary?.email,
    employee.orienteeProfileSummary?.employeeId,
    employee.orienteeProfileSummary?.orienteeId,
    employee.orienteeProfileSummary?.department,
    employee.orienteeProfileSummary?.area,
    employee.staffProfile?.department,
    employee.staffProfile?.area,
    employee.staffProfile?.homeGroup,
  ].filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
}

function employeeMatches(employee: ViewAsEmployee, rawQuery: string) {
  const queryText = normalizeSearchText(rawQuery);
  if (!queryText) return true;
  const queryId = normalizeSearchId(rawQuery);
  const values = employeeSearchValues(employee);
  return values.some((value) => {
    const text = normalizeSearchText(value);
    if (text.includes(queryText)) return true;
    if (!queryId.digits) return false;
    const id = normalizeSearchId(value);
    return !!id.digits && id.digits.includes(queryId.digits);
  });
}

function resolveEmployeeId(employee: ViewAsEmployee) {
  return String(
    employee.employeeId
    || employee.employeeIdNormalized
    || employee.staffProfile?.employeeId
    || employee.orienteeProfileSummary?.employeeId
    || employee.orienteeProfileSummary?.orienteeId
    || employee.id
    || employee.employeeDocumentId
    || '',
  ).trim();
}

function sourceBadgeLabel(employee: ViewAsEmployee) {
  const view = getEmployeeSourceView(employee);
  if (view.staffSourceActive) return 'STAFF';
  if (view.orienteeSourceActive || view.orienteeSourceNotStarted) return 'ORIENTEE';
  if (view.hasStaffSource && view.hasOrienteeSource) return 'STAFF + ORIENTEE';
  if (view.hasStaffSource) return 'STAFF';
  if (view.hasOrienteeSource) return 'ORIENTEE';
  return 'MANUAL';
}

function accessPresentation(employee: ViewAsEmployee) {
  const access = evaluateEffectiveEmployeeAccess(employee);
  const view = getEmployeeSourceView(employee);
  if (access.allowed) return { label: view.accessStatus || 'Active', fg: '#2B7655', bg: '#E8F6EE', icon: 'checkmark-circle-outline' as const };
  if (access.reason === 'source_not_started') return { label: view.accessStatus || 'Starts soon', fg: '#8B650E', bg: '#FFF3D9', icon: 'time-outline' as const };
  if (access.reason === 'source_expired') return { label: view.accessStatus || 'Expired', fg: '#8A5A58', bg: '#F7ECEA', icon: 'calendar-outline' as const };
  return { label: view.accessStatus || 'Unavailable', fg: '#8B4B48', bg: '#FFEAE7', icon: 'lock-closed-outline' as const };
}

function useViewAsEmployees() {
  const [employees, setEmployees] = useState<ViewAsEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void loadViewAsEmployeeDirectory()
      .then((records) => {
        if (!active) return;
        const rows = (records as ViewAsEmployee[]).sort((a, b) => {
          const aName = getEmployeeSourceView(a).effectiveFullName || a.fullName || a.employeeName || '';
          const bName = getEmployeeSourceView(b).effectiveFullName || b.fullName || b.employeeName || '';
          return String(aName).localeCompare(String(bName), 'en');
        });
        setEmployees(rows);
        setLoading(false);
        setError('');
      })
      .catch((loadError) => {
        console.log('View As employee directory load error:', loadError);
        if (!active) return;
        setEmployees([]);
        setLoading(false);
        setError('Employee search is unavailable right now. Please try again.');
      });
    return () => { active = false; };
  }, []);

  return { employees, loading, error };
}

type StartPreview = () => ViewAsStartResult;

/** Keep the native Modal mounted until its dismissal completes. Resetting the
 * navigation stack while the native picker is still open can strand the sheet.
 * No preview identity or mutation guard changes until that dismissal finishes.
 */
export default function ViewAsSheet({ visible, onClose }: Props) {
  const pendingStartRef = useRef<StartPreview | null>(null);
  const [closingForPreview, setClosingForPreview] = useState(false);

  const finishDismissal = useCallback(() => {
    const start = pendingStartRef.current;
    if (!start) return;
    pendingStartRef.current = null; // At most one activation per dismissal.
    setClosingForPreview(false);
    try {
      const result = start();
      if (result.ok === false) Alert.alert('View As unavailable', result.message);
    } catch {
      Alert.alert('View As unavailable', 'Please reopen View As and try again.');
    }
  }, []);

  const requestPreview = useCallback((start: StartPreview) => {
    if (pendingStartRef.current || !visible) return;
    pendingStartRef.current = start;
    setClosingForPreview(true);
    Keyboard.dismiss();
    onClose();
  }, [onClose, visible]);

  useEffect(() => {
    if (visible || !closingForPreview || Platform.OS === 'ios') return;
    // React Native's Modal.onDismiss is iOS-only. Android must finish the
    // close interaction before activating the viewer and resetting navigation.
    let cancelled = false;
    let frameOne = 0;
    let frameTwo = 0;
    let closeDelay: ReturnType<typeof setTimeout> | null = null;
    const task = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      // Android has no onDismiss callback. Allow the native fade-out to
      // complete before navigating; unlike the Owner selector, this only
      // delays the preview transition, never changes its authorization.
      closeDelay = setTimeout(() => {
        if (cancelled) return;
        frameOne = requestAnimationFrame(() => {
          frameTwo = requestAnimationFrame(() => {
            if (!cancelled) finishDismissal();
          });
        });
      }, 350);
    });
    return () => {
      cancelled = true;
      task.cancel();
      if (closeDelay !== null) clearTimeout(closeDelay);
      if (frameOne) cancelAnimationFrame(frameOne);
      if (frameTwo) cancelAnimationFrame(frameTwo);
    };
  }, [closingForPreview, finishDismissal, visible]);

  // On iOS this must remain mounted with visible=false for onDismiss to fire.
  if (!visible && !closingForPreview) return null;
  return (
    <ViewAsSheetContent
      visible={visible}
      onClose={onClose}
      onModalDismissed={finishDismissal}
      requestPreview={requestPreview}
    />
  );
}

type ContentProps = Props & {
  onModalDismissed: () => void;
  requestPreview: (start: StartPreview) => void;
};

function ViewAsSheetContent({ visible, onClose, onModalDismissed, requestPreview }: ContentProps) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.viewAs);
  const s = appearance.styles;
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const { employees, loading, error } = useViewAsEmployees();
  const [searchQuery, setSearchQuery] = useState('');
  const [activationError, setActivationError] = useState('');

  const matches = useMemo(() => {
    if (!searchQuery.trim()) return [] as ViewAsEmployee[];
    return employees.filter((employee) => employeeMatches(employee, searchQuery));
  }, [employees, searchQuery]);

  function activateRole(role: CanonicalRole) {
    setActivationError('');
    requestPreview(() => session.startViewAsRole(role));
  }

  function activateEmployee(employee: ViewAsEmployee) {
    const access = evaluateEffectiveEmployeeAccess(employee);
    if (!access.allowed) {
      const status = accessPresentation(employee);
      setActivationError(`Cannot preview this employee: ${status.label}.`);
      return;
    }
    if (!resolveViewAsEmployeeSelection(employee)) {
      setActivationError('This employee record has a missing or conflicting employee ID and cannot be previewed.');
      return;
    }
    const sourceView = getEmployeeSourceView(employee);
    const previewTarget = {
      ...employee,
      fullName: sourceView.effectiveFullName || employee.fullName || employee.employeeName,
      employeeName: sourceView.effectiveFullName || employee.employeeName || employee.fullName,
      email: sourceView.effectiveEmail || employee.email,
    };
    setActivationError('');
    requestPreview(() => session.startViewAsEmployee(previewTarget));
  }

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose} onDismiss={onModalDismissed}>
      <KeyboardAvoidingView style={s.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close View As preview" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 18) + 8 }]}>
          <View style={s.handle} />
          <View style={s.headerRow}>
            <View style={s.headerGraphic} pointerEvents="none">
              <View style={s.eyeOrbitOuter} />
              <View style={s.eyeOrbitInner} />
              <View style={s.headerIcon}><Ionicons name="eye-outline" size={23} color={appearance.color("#6651C7", 'info')} /></View>
              <View style={s.headerLock}><Ionicons name="lock-closed" size={10} color={appearance.color("#6651C7", 'info')} /></View>
            </View>
            <View style={s.headerCopy}>
              <Text style={s.kicker}>OWNER PREVIEW CONSOLE</Text>
              <Text style={s.title}>View As</Text>
              <Text style={s.subtitle}>Preview DutySync as another role or employee.</Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close View As" style={s.closeButton} onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={appearance.color(colors.text, 'text')} />
            </TouchableOpacity>
          </View>

          <View style={s.readOnlyNotice}>
            <View style={s.readOnlyIcon}><Ionicons name="lock-closed-outline" size={17} color={appearance.color("#6651C7", 'info')} /></View>
            <View style={s.readOnlyCopy}>
              <Text style={s.readOnlyTitle}>Preview only</Text>
              <Text style={s.readOnlyText}>Changes are unavailable until you exit View As.</Text>
            </View>
          </View>

          {!!activationError && (
            <View accessibilityLiveRegion="polite" style={{
              marginTop: 10, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 10,
              borderWidth: 1, borderColor: appearance.resolved === 'dark' ? '#7D424A' : '#EFC6C1',
              backgroundColor: appearance.resolved === 'dark' ? '#482D36' : '#FFF4F2',
            }}>
              <Text style={[s.emptyText, { marginTop: 0, color: appearance.resolved === 'dark' ? '#FFD8D3' : '#8B3B37' }]}>{activationError}</Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scrollContent}>
            <View style={s.sectionHeader}>
              <View>
                <Text style={s.sectionLabel}>PREVIEW BY ROLE</Text>
                <Text style={s.sectionTitle}>Choose an experience</Text>
              </View>
              <Ionicons name="git-branch-outline" size={20} color={appearance.color("#6651C7", 'info')} />
            </View>
            <Text style={s.sectionHint}>Keeps your real Owner identity and changes only the visible role experience.</Text>
            <AdaptiveGrid minItemWidth={132} maxColumns={2} gap={9} style={s.roleGrid}>
              {ROLE_OPTIONS.map((option) => (
                <TouchableOpacity key={option.role} style={s.roleCard} activeOpacity={0.86} onPress={() => activateRole(option.role)} accessibilityRole="button" accessibilityLabel={`View as ${option.label}`}>
                  <View style={s.roleIcon}><Ionicons name={option.icon} size={20} color={appearance.color("#6651C7", 'info')} /></View>
                  <View style={s.roleCopy}>
                    <Text style={s.roleTitle}>{option.label}</Text>
                    <Text style={s.roleHint}>Role preview</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={17} color={appearance.color("#6651C7", 'info')} />
                </TouchableOpacity>
              ))}
            </AdaptiveGrid>

            <View style={s.divider} />

            <View style={s.sectionHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.sectionLabel}>PREVIEW A SPECIFIC EMPLOYEE</Text>
                <Text style={s.sectionTitle}>Search employee records</Text>
              </View>
              {!loading && !error ? <View style={s.recordCount}><Text style={s.recordCountText}>{employees.length}</Text></View> : null}
            </View>
            <Text style={s.sectionHint}>Search by name, employee ID, email, department, area or group.</Text>

            <View style={s.searchBox}>
              <Ionicons name="search-outline" size={20} color={appearance.color(colors.mutedText, 'secondary')} />
              <TextInput
                value={searchQuery}
                onChangeText={(text) => { setSearchQuery(text); setActivationError(''); }}
                placeholder="Search name, employee ID, email, area or group"
                placeholderTextColor={appearance.color(colors.mutedText, 'secondary')}
                style={s.searchInput}
                keyboardAppearance={appearance.resolved === 'dark' ? 'dark' : undefined}
                selectionColor={appearance.resolved === 'dark' ? appearance.palette.focus : undefined}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Search all employee records for View As"
              />
              {!!searchQuery && (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear employee search" onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close-circle" size={20} color={appearance.color(colors.mutedText, 'secondary')} />
                </TouchableOpacity>
              )}
            </View>

            {loading ? (
              <View style={s.loadingRow}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading employee records</Text></View>
            ) : error ? (
              <View style={s.errorState}>
                <View style={s.errorIcon}><Ionicons name="alert-circle-outline" size={24} color={appearance.color(colors.red, 'danger')} /></View>
                <Text style={s.emptyTitle}>Could not load employees</Text>
                <Text style={s.emptyText}>{error}</Text>
              </View>
            ) : !searchQuery.trim() ? (
              <View style={s.emptyState}>
                <View style={s.emptyIcon}><Ionicons name="people-outline" size={25} color={appearance.color("#4E79BD", 'info')} /></View>
                <Text style={s.emptyTitle}>Search across {employees.length} employee record{employees.length === 1 ? '' : 's'}</Text>
                <Text style={s.emptyText}>Type a name, employee ID, email, department, area or group.</Text>
              </View>
            ) : matches.length ? (
              <View style={s.resultsWrap}>
                <View style={s.resultsHeader}>
                  <Text style={s.resultsTitle}>{matches.length} match{matches.length === 1 ? '' : 'es'}</Text>
                  <Text style={s.resultsHint}>All matching records shown</Text>
                </View>
                <View style={s.resultsCard}>
                  {matches.map((employee, index) => {
                    const sourceView = getEmployeeSourceView(employee);
                    const access = evaluateEffectiveEmployeeAccess(employee);
                    const status = accessPresentation(employee);
                    const name = sourceView.effectiveFullName || employee.fullName || employee.employeeName || 'Employee';
                    const employeeId = resolveEmployeeId(employee);
                    const sourceLabel = sourceBadgeLabel(employee);
                    return (
                      <View key={employee.employeeDocumentId}>
                        <TouchableOpacity
                          style={[s.employeeRow, !access.allowed && s.employeeRowDisabled]}
                          activeOpacity={0.86}
                          onPress={() => activateEmployee(employee)}
                          accessibilityRole="button"
                          accessibilityLabel={`${access.allowed ? 'View as' : 'Why preview is unavailable for'} ${name}. ${status.label}`}
                          accessibilityHint={access.allowed ? 'Opens a read-only employee preview' : 'Shows why preview is unavailable'}
                        >
                          <View style={[s.avatar, sourceLabel.includes('ORIENTEE') && s.avatarOrientee]}><Text style={s.avatarText}>{getInitials(name)}</Text></View>
                          <View style={s.employeeCopy}>
                            <View style={s.employeeNameRow}>
                              <Text style={s.employeeName} numberOfLines={1}>{name}</Text>
                              <View style={s.sourceBadge}><Text style={s.sourceBadgeText}>{sourceLabel}</Text></View>
                            </View>
                            <Text style={s.employeeMeta} numberOfLines={2}>{employeeId ? `ID ${employeeId}` : 'No employee ID'} · {roleLabel(employee.role)}{employee.department ? ` · ${employee.department}` : ''}</Text>
                            <View style={[s.statusBadge, { backgroundColor: status.bg }]}>
                              <Ionicons name={status.icon} size={14} color={status.fg} />
                              <Text style={[s.statusText, { color: status.fg }]}>{status.label}</Text>
                            </View>
                          </View>
                          <View style={[s.rowAction, !access.allowed && s.rowActionDisabled]}>
                            <Ionicons name={access.allowed ? 'arrow-forward' : 'lock-closed'} size={17} color={access.allowed ? appearance.color(colors.navy, 'text') : appearance.color(colors.mutedText, 'secondary')} />
                          </View>
                        </TouchableOpacity>
                        {index < matches.length - 1 ? <View style={s.resultDivider} /> : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : (
              <View style={s.emptyState}>
                <View style={s.emptyIcon}><Ionicons name="search-outline" size={25} color={appearance.color("#4E79BD", 'info')} /></View>
                <Text style={s.emptyTitle}>No matching employee record</Text>
                <Text style={s.emptyText}>Try another name, employee ID, email, department, area or group.</Text>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const baseReviewedStyles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,27,53,0.58)' },
  sheet: { maxHeight: '93%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 18, paddingTop: 10, borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(16,33,61,0.08)', ...shadow.soft },
  handle: { width: 42, height: 5, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.16)', alignSelf: 'center', marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headerGraphic: { width: 62, height: 62, alignItems: 'center', justifyContent: 'center' },
  eyeOrbitOuter: { position: 'absolute', width: 60, height: 38, borderRadius: 30, borderWidth: 1, borderColor: 'rgba(102,81,199,0.24)', transform: [{ rotate: '-8deg' }] },
  eyeOrbitInner: { position: 'absolute', width: 47, height: 31, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(102,81,199,0.30)', transform: [{ rotate: '7deg' }] },
  headerIcon: { width: 42, height: 42, borderRadius: 16, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#DDD6FB' },
  headerLock: { position: 'absolute', right: 0, bottom: 4, width: 22, height: 22, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8F5FF', borderWidth: 1, borderColor: '#DDD6FB' },
  headerCopy: { flex: 1, minWidth: 0 },
  kicker: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.navy, fontSize: 26, lineHeight: 31, fontWeight: '900', marginTop: 2, letterSpacing: -0.4 },
  subtitle: { color: colors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '600', marginTop: 3 },
  closeButton: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  readOnlyNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 17, backgroundColor: '#F4F0FF', borderWidth: 1, borderColor: '#E2DBFA', marginTop: 14 },
  readOnlyIcon: { width: 32, height: 32, borderRadius: 12, backgroundColor: '#E9E3FF', alignItems: 'center', justifyContent: 'center' },
  readOnlyCopy: { flex: 1, minWidth: 0 },
  readOnlyTitle: { color: '#42368D', fontSize: 12.5, fontWeight: '900' },
  readOnlyText: { color: '#665F83', fontSize: 11.8, lineHeight: 17, fontWeight: '600', marginTop: 2 },
  scrollContent: { paddingTop: 18, paddingBottom: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionLabel: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.75 },
  sectionTitle: { color: colors.navy, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  sectionHint: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 5, marginBottom: 11 },
  roleGrid: {},
  roleCard: { width: '100%', minHeight: 72, backgroundColor: '#fff', borderRadius: 19, borderWidth: 1, borderColor: '#E4E0F3', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  roleIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#F0ECFF', alignItems: 'center', justifyContent: 'center' },
  roleCopy: { flex: 1, minWidth: 0 },
  roleTitle: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  roleHint: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.lightBorder, marginVertical: 20 },
  recordCount: { minWidth: 36, height: 30, borderRadius: 15, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF3FF' },
  recordCountText: { color: '#345EA8', fontSize: 12, fontWeight: '900' },
  searchBox: { minHeight: 54, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE3EA', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 9 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 13, color: colors.text, fontSize: 14, fontWeight: '700' },
  loadingRow: { minHeight: 116, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 9 },
  loadingText: { color: colors.mutedText, fontSize: 13, fontWeight: '700' },
  errorState: { minHeight: 142, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 10, borderRadius: 20, backgroundColor: '#FFF4F2', borderWidth: 1, borderColor: '#F2D2CE' },
  errorIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
  emptyState: { minHeight: 142, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 10, borderRadius: 20, borderWidth: 1, borderColor: '#E1E6EC', backgroundColor: '#FFFDFC' },
  emptyIcon: { width: 50, height: 50, borderRadius: 18, backgroundColor: '#EDF5FF', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 9, textAlign: 'center' },
  emptyText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  resultsWrap: { marginTop: 12 },
  resultsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingHorizontal: 2 },
  resultsTitle: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  resultsHint: { color: colors.mutedText, fontSize: 11, fontWeight: '700' },
  resultsCard: { backgroundColor: '#fff', borderRadius: 22, borderWidth: 1, borderColor: '#E1E6EC', overflow: 'hidden' },
  employeeRow: { minHeight: 90, paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 11 },
  employeeRowDisabled: { backgroundColor: '#FAFAFB' },
  avatar: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  avatarOrientee: { backgroundColor: '#6651C7' },
  avatarText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  employeeCopy: { flex: 1, minWidth: 0 },
  employeeNameRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  employeeName: { flexShrink: 1, color: colors.text, fontSize: 14.5, fontWeight: '900' },
  sourceBadge: { minHeight: 22, borderRadius: 11, paddingHorizontal: 7, justifyContent: 'center', backgroundColor: '#F1EEFB' },
  sourceBadgeText: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.25 },
  employeeMeta: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  statusBadge: { alignSelf: 'flex-start', minHeight: 28, borderRadius: 14, paddingHorizontal: 8, marginTop: 7, flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { fontSize: 10.5, fontWeight: '900' },
  rowAction: { width: 36, height: 36, borderRadius: 14, backgroundColor: '#EDF3F8', alignItems: 'center', justifyContent: 'center' },
  rowActionDisabled: { backgroundColor: '#EFF0F2' },
  resultDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#E5E9EF', marginLeft: 69 },
});
