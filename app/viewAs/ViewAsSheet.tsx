import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, onSnapshot, query, where } from 'firebase/firestore';

import Ionicons from '../icons/DutySyncIonicons';
import AdaptiveGrid from '../components/AdaptiveGrid';
import { getInitials } from '../DutySyncUI';
import { evaluateEffectiveEmployeeAccess } from '../employeeAccess';
import { db } from '../firebaseConfig';
import { colors, shadow } from '../theme';
import { useEmployeeSearch, type Employee } from '../useEmployees';
import type { CanonicalRole } from '../roles';
import { useAppSession } from '../session/AppSessionContext';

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
type ViewAsEmployee = Employee & { employeeDocumentId: string };

function useViewAsEmployees() {
  const [employees, setEmployees] = useState<ViewAsEmployee[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const employeeQuery = query(collection(db, 'employees'), where('isActive', '==', true));
    const unsubscribe = onSnapshot(employeeQuery, (snapshot) => {
      const rows = snapshot.docs.map((employeeDoc) => {
        const data = employeeDoc.data() as any;
        return {
          ...data,
          id: String(data?.id || employeeDoc.id),
          employeeDocumentId: employeeDoc.id,
        } as ViewAsEmployee;
      }).sort((a, b) => String(a.fullName || a.employeeName || '').localeCompare(String(b.fullName || b.employeeName || ''), 'en'));
      setEmployees(rows);
      setLoading(false);
    }, () => {
      setEmployees([]);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  return { employees, loading };
}

export default function ViewAsSheet({ visible, onClose }: Props) {
  if (!visible) return null;
  return <ViewAsSheetContent onClose={onClose} />;
}

function ViewAsSheetContent({ onClose }: Omit<Props, 'visible'>) {
  const insets = useSafeAreaInsets();
  const session = useAppSession();
  const { employees, loading } = useViewAsEmployees();
  const [query, setQuery] = useState('');
  const eligibleEmployees = useMemo(() => employees.filter((employee) => evaluateEffectiveEmployeeAccess(employee).allowed), [employees]);
  const matches = useEmployeeSearch(eligibleEmployees, query) as ViewAsEmployee[];
  const visibleMatches = useMemo(() => matches.slice(0, 30), [matches]);

  function activateRole(role: CanonicalRole) {
    session.startViewAsRole(role);
    onClose();
  }

  function activateEmployee(employee: any) {
    session.startViewAsEmployee(employee);
    onClose();
  }

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.modalRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={s.backdrop} onPress={onClose} />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 18) + 8 }]}>
          <View style={s.handle} />
          <View style={s.headerRow}>
            <View style={s.headerIcon}><Ionicons name="eye-outline" size={22} color={colors.coral} /></View>
            <View style={s.headerCopy}>
              <Text style={s.kicker}>OWNER TOOL</Text>
              <Text style={s.title}>View As</Text>
              <Text style={s.subtitle}>Preview DutySync from another role or employee profile.</Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close View As" style={s.closeButton} onPress={onClose}>
              <Ionicons name="close" size={21} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={s.readOnlyNotice}>
            <Ionicons name="lock-closed-outline" size={17} color={colors.navy} />
            <Text style={s.readOnlyText}>Read-only preview. Actions that change DutySync are blocked until you exit.</Text>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scrollContent}>
            <Text style={s.sectionLabel}>PREVIEW BY ROLE</Text>
            <Text style={s.sectionHint}>Keeps your profile data and changes only the role experience.</Text>
            <AdaptiveGrid minItemWidth={132} maxColumns={2} gap={9} style={s.roleGrid}>
              {ROLE_OPTIONS.map((option) => (
                <TouchableOpacity key={option.role} style={s.roleCard} activeOpacity={0.86} onPress={() => activateRole(option.role)} accessibilityRole="button" accessibilityLabel={`View as ${option.label}`}>
                  <View style={s.roleIcon}><Ionicons name={option.icon} size={20} color={colors.coral} /></View>
                  <Text style={s.roleTitle}>{option.label}</Text>
                  <Ionicons name="arrow-forward-circle" size={19} color={colors.mutedText} />
                </TouchableOpacity>
              ))}
            </AdaptiveGrid>

            <View style={s.divider} />
            <Text style={s.sectionLabel}>PREVIEW A SPECIFIC EMPLOYEE</Text>
            <Text style={s.sectionHint}>Uses the selected employee's current DutySync profile and role.</Text>
            <View style={s.searchBox}>
              <Ionicons name="search-outline" size={19} color={colors.mutedText} />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search name, employee ID, email, department" placeholderTextColor={colors.mutedText} style={s.searchInput} autoCapitalize="none" autoCorrect={false} returnKeyType="search" accessibilityLabel="Search employees for View As" />
              {!!query && <TouchableOpacity accessibilityLabel="Clear employee search" onPress={() => setQuery('')}><Ionicons name="close-circle" size={19} color={colors.mutedText} /></TouchableOpacity>}
            </View>

            {loading ? (
              <View style={s.loadingRow}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading employees</Text></View>
            ) : !query.trim() ? (
              <View style={s.emptyState}><Ionicons name="people-outline" size={23} color={colors.mutedText} /><Text style={s.emptyTitle}>Search when you need a real employee view</Text><Text style={s.emptyText}>Type a name or employee ID to keep the list fast and focused.</Text></View>
            ) : visibleMatches.length ? (
              <View style={s.resultsCard}>
                {visibleMatches.map((employee, index) => {
                  const name = employee.fullName || employee.employeeName || 'Employee';
                  const employeeId = String(employee.employeeId || employee.id || '').trim();
                  return (
                    <View key={employee.employeeDocumentId}>
                      <TouchableOpacity style={s.employeeRow} activeOpacity={0.86} onPress={() => activateEmployee(employee)} accessibilityRole="button" accessibilityLabel={`View as ${name}`}>
                        <View style={s.avatar}><Text style={s.avatarText}>{getInitials(name)}</Text></View>
                        <View style={s.employeeCopy}>
                          <Text style={s.employeeName} numberOfLines={1}>{name}</Text>
                          <Text style={s.employeeMeta} numberOfLines={1}>{employeeId || 'No employee ID'} · {roleLabel(employee.role)}{employee.department ? ` · ${employee.department}` : ''}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                      </TouchableOpacity>
                      {index < visibleMatches.length - 1 ? <View style={s.resultDivider} /> : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={s.emptyState}><Ionicons name="search-outline" size={23} color={colors.mutedText} /><Text style={s.emptyTitle}>No matching active employee</Text><Text style={s.emptyText}>Try another name, employee ID, email, or department.</Text></View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(6,27,53,0.52)' },
  sheet: { maxHeight: '92%', backgroundColor: colors.cream, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 18, paddingTop: 10, borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(16,33,61,0.08)', ...shadow.soft },
  handle: { width: 42, height: 5, borderRadius: 999, backgroundColor: 'rgba(16,33,61,0.16)', alignSelf: 'center', marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  headerIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, minWidth: 0 },
  kicker: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: colors.navy, fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 2 },
  subtitle: { color: colors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '600', marginTop: 3 },
  closeButton: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  readOnlyNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.amberSoft, marginTop: 14 },
  readOnlyText: { flex: 1, color: colors.navy, fontSize: 12, lineHeight: 17, fontWeight: '800' },
  scrollContent: { paddingTop: 18, paddingBottom: 12 },
  sectionLabel: { color: colors.navy, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  sectionHint: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '600', marginTop: 4, marginBottom: 10 },
  roleGrid: {},
  roleCard: { width: '100%', minHeight: 66, backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9 },
  roleIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  roleTitle: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  divider: { height: 1, backgroundColor: colors.lightBorder, marginVertical: 20 },
  searchBox: { minHeight: 50, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 9 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 12, color: colors.text, fontSize: 14, fontWeight: '700' },
  loadingRow: { minHeight: 96, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 9 },
  loadingText: { color: colors.mutedText, fontSize: 13, fontWeight: '700' },
  emptyState: { minHeight: 114, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 10, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(16,33,61,0.12)' },
  emptyTitle: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 8, textAlign: 'center' },
  emptyText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  resultsCard: { marginTop: 10, backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, overflow: 'hidden' },
  employeeRow: { minHeight: 66, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  employeeCopy: { flex: 1, minWidth: 0 },
  employeeName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  employeeMeta: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  resultDivider: { height: 1, backgroundColor: colors.lightBorder, marginLeft: 63 },
});
