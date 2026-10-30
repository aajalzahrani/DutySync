import React, { useEffect, useMemo, useState } from 'react';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { Employee, loadScheduleLookupEmployeesOnce, useEmployeeSearch } from './useEmployees';
import { RosterItem, normalizeEmployeeId, useRoster } from './useRoster';
import { EmptyBox, SectionTitle, formatHumanDate, roleKey, useDutySyncUI } from './DutySyncUI';
import AdaptiveGrid from './components/AdaptiveGrid';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { getDemoEmployees, isDemoUser } from './demoData';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

type Props = {
  navigation: any;
  route: any;
};

const ALLOWED_ROLES = new Set(['line_manager', 'operation', 'owner']);

export default function StaffScheduleLookupScreen({ navigation, route }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffScheduleLookup);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = (route?.params as any)?.presentation === 'web';
  const currentRole = roleKey(user?.role);
  const demo = isDemoUser(user);
  const allowed = ALLOWED_ROLES.has(currentRole);
  const [search, setSearch] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [searchError, setSearchError] = useState('');
  const rosterEmployeeId = selectedEmployee?.employeeId || '';
  const { loading: loadingRoster, items } = useRoster(rosterEmployeeId);

  const trimmedSearch = search.trim();
  const shouldSearch = trimmedSearch.length >= 2 || normalizeEmployeeId(trimmedSearch).length >= 1;
  const matchingEmployees = useEmployeeSearch(employees, trimmedSearch)
    .filter((employee) => !selectedEmployee || employee.employeeId !== selectedEmployee.employeeId)
    .slice(0, shouldSearch ? 25 : 0);

  useEffect(() => {
    if (!allowed) return;

    if (!shouldSearch) {
      setEmployees([]);
      setSearchError('');
      setLoadingEmployees(false);
      return;
    }

    let mounted = true;
    const timer = setTimeout(() => {
      setLoadingEmployees(true);
      setSearchError('');
      if (demo) {
        setEmployees(getDemoEmployees() as Employee[]);
        setLoadingEmployees(false);
        return;
      }

      // Search only after the user types. Keep reads bounded.
      loadScheduleLookupEmployeesOnce(250, 500)
        .then((rows) => {
          if (mounted) setEmployees(rows);
        })
        .catch((error) => {
          console.log('Staff schedule employee lookup search error:', error);
          if (mounted) {
            setEmployees([]);
            setSearchError('Unable to search right now. Please try again.');
          }
        })
        .finally(() => {
          if (mounted) setLoadingEmployees(false);
        });
    }, 350);

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [allowed, demo, shouldSearch, trimmedSearch]);

  const groupedSchedule = useMemo(() => groupRosterItemsByDate(items), [items]);
  const workingCount = useMemo(() => items.filter(isWorkingShift).length, [items]);
  const offCount = useMemo(() => items.filter((item) => item.shiftType === 'OFF').length, [items]);
  const leaveCount = useMemo(() => items.filter((item) => item.shiftType === 'VACATION').length, [items]);

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
        <View style={s.blockedWrap}>
          <View style={s.blockedIcon}>
            <Ionicons name="lock-closed-outline" size={28} color={appearance.color(colors.coral, 'accent')} />
          </View>
          <Text style={s.blockedTitle}>Access restricted</Text>
          <Text style={s.blockedText}>You do not have permission to view staff schedules.</Text>
          <TouchableOpacity activeOpacity={0.85} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} style={s.backButton} accessibilityRole="button" accessibilityLabel="Go back">
            <Text style={s.backButtonText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ["top", "bottom"]}>
      <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll]} showsVerticalScrollIndicator={false}>
        {!isPortalPresentation && (
          <ProfileJourneyHero
            title="Staff Schedule Lookup"
            subtitle="Search and view any employee's official schedule."
            eyebrow="WORKFORCE SCHEDULE"
            kind="management"
            tone="blue"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />
        )}

        <View style={s.searchCard}>
          <Text style={s.searchLabel}>Search employee</Text>
          <View style={s.searchBox}>
            <Ionicons name="search-outline" size={19} color={appearance.color(colors.mutedText, 'secondary')} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name or KFMC ID"
              placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
              style={s.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {!!search.trim() && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}>
                <Ionicons name="close-circle" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
              </TouchableOpacity>
            )}
          </View>

          {loadingEmployees ? (
            <View style={s.inlineLoader}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /></View>
          ) : searchError ? (
            <EmptyBox title="Search unavailable" subtitle={searchError} />
          ) : shouldSearch && matchingEmployees.length ? (
            <View style={s.resultsList}>
              {matchingEmployees.map((employee) => (
                <TouchableOpacity key={`${employee.id || employee.employeeId}`} activeOpacity={0.86} onPress={() => setSelectedEmployee(employee)} style={s.employeeRow}>
                  <View style={s.employeeAvatar}>
                    <Text style={s.employeeInitial}>{initials(employee)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.employeeName}>{employee.fullName || employee.employeeName || 'Employee'}</Text>
                    <Text style={s.employeeMeta}>KFMC ID: {employee.employeeId || '-'}</Text>
                    {!!employee.department && <Text style={s.employeeMeta}>Department: {employee.department}</Text>}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
                </TouchableOpacity>
              ))}
            </View>
          ) : shouldSearch ? (
            <EmptyBox title="No employees found" subtitle="Try a different name or KFMC ID." />
          ) : (
            <Text style={s.helper}>Type at least 2 letters, or enter a KFMC ID, to search employees.</Text>
          )}
        </View>

        {selectedEmployee && (
          <>
            <View style={s.selectedCard}>
              <View style={{ flex: 1 }}>
                <Text style={s.selectedKicker}>Selected Employee</Text>
                <Text style={s.selectedName}>{selectedEmployee.fullName || selectedEmployee.employeeName || 'Employee'}</Text>
                <Text style={s.selectedMeta}>KFMC ID: {selectedEmployee.employeeId || '-'}</Text>
              </View>
              <TouchableOpacity activeOpacity={0.84} onPress={() => setSelectedEmployee(null)} style={s.changeButton}>
                <Text style={s.changeButtonText}>Clear</Text>
              </TouchableOpacity>
            </View>

            <AdaptiveGrid minItemWidth={128} maxColumns={2} gap={10} style={s.statsGrid}>
              <StatBox label="Schedule Rows" value={String(items.length)} icon="calendar-outline" />
              <StatBox label="Working" value={String(workingCount)} icon="briefcase-outline" />
              <StatBox label="Off" value={String(offCount)} icon="home-outline" />
              <StatBox label="Leave" value={String(leaveCount)} icon="leaf-outline" />
            </AdaptiveGrid>

            <SectionTitle title="Official Schedule" />
            {loadingRoster ? (
              <View style={s.scheduleCard}><ActivityIndicator color={appearance.color(colors.coral, 'accent')} /></View>
            ) : groupedSchedule.length ? (
              <View style={s.scheduleCard}>
                {groupedSchedule.map((group) => (
                  <View key={group.date} style={s.dayGroup}>
                    <Text style={s.dayDate}>{formatHumanDate(group.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
                    {group.rows.map((item) => <ScheduleRow key={item.id || `${item.date}_${item.shiftCode}_${item.rosterType}`} item={item} />)}
                  </View>
                ))}
              </View>
            ) : (
              <EmptyBox title="No schedule found" subtitle="No official schedule was found for this employee in the current period." />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function groupRosterItemsByDate(items: RosterItem[]) {
  const map = new Map<string, RosterItem[]>();
  [...items]
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((item) => {
      if (!map.has(item.date)) map.set(item.date, []);
      map.get(item.date)?.push(item);
    });
  return Array.from(map.entries()).map(([date, rows]) => ({ date, rows }));
}

function isWorkingShift(item: RosterItem) {
  return ['DAY_SHIFT', 'NIGHT_SHIFT', 'ADMIN_DAY', 'SHORT_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(String(item.shiftType || ''));
}

function toneForShift(item: RosterItem) {
  if (item.shiftType === 'OFF') return { bg: '#EEF6F2', fg: colors.sage, label: 'OFF' };
  if (item.shiftType === 'VACATION') return { bg: '#FFF3DF', fg: colors.coral, label: 'LEAVE' };
  if (String(item.shiftType || '').includes('NIGHT')) return { bg: colors.purpleSoft, fg: colors.purple, label: 'NIGHT' };
  return { bg: colors.blueSoft, fg: colors.blue, label: 'DAY' };
}

function ScheduleRow({ item }: { item: RosterItem }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffScheduleLookup);
  const s = appearance.styles;
  const tone = toneForShift(item);
  const time = item.startTime && item.endTime ? `${item.startTime} - ${item.endTime}` : '';
  return (
    <View style={s.scheduleRow}>
      <View style={[s.shiftBadge, { backgroundColor: tone.bg }]}>
        <Text style={[s.shiftBadgeText, { color: tone.fg }]}>{tone.label}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.shiftTitle}>{item.shiftCode || 'OFF'}  {item.shiftLabel || ''}</Text>
        <Text style={s.shiftSub}>{item.rosterSource || item.rosterType || 'Schedule'}{time ? ` • ${time}` : ''}</Text>
      </View>
      {item.isSwapped ? <Ionicons name="swap-horizontal-outline" size={18} color={appearance.color(colors.coral, 'accent')} /> : null}
    </View>
  );
}

function StatBox({ label, value, icon }: { label: string; value: string; icon: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffScheduleLookup);
  const s = appearance.styles;
  return (
    <View style={s.statBox}>
      <Ionicons name={icon} size={18} color={appearance.color(colors.coral, 'accent')} />
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

function initials(employee: Employee) {
  const name = String(employee.fullName || employee.employeeName || employee.email || 'E').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'E';
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  headerCard: {
    backgroundColor: colors.card,
    borderRadius: 22,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...shadow,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
  },
  headerBackButton: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  title: { fontSize: 20, fontWeight: '900', color: colors.text },
  subtitle: { marginTop: 4, color: colors.mutedText, lineHeight: 19 },
  searchCard: { marginTop: 14, backgroundColor: colors.card, borderRadius: 22, padding: 16, ...shadow },
  searchLabel: { fontWeight: '900', color: colors.text, marginBottom: 10 },
  searchBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 12,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FBFCFE',
  },
  searchInput: { flex: 1, color: colors.text, fontWeight: '700' },
  inlineLoader: { padding: 18, alignItems: 'center' },
  helper: { color: colors.mutedText, marginTop: 12, lineHeight: 19 },
  resultsList: { marginTop: 12, gap: 8 },
  employeeRow: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
  },
  employeeAvatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  employeeInitial: { color: '#fff', fontWeight: '900' },
  employeeName: { color: colors.text, fontWeight: '900' },
  employeeMeta: { color: colors.mutedText, marginTop: 2, fontSize: 12 },
  selectedCard: { marginTop: 14, backgroundColor: colors.card, borderRadius: 22, padding: 16, flexDirection: 'row', alignItems: 'center', ...shadow },
  selectedKicker: { color: colors.coral, fontWeight: '900', fontSize: 12, textTransform: 'uppercase' },
  selectedName: { color: colors.text, fontWeight: '900', fontSize: 18, marginTop: 4 },
  selectedMeta: { color: colors.mutedText, marginTop: 3 },
  changeButton: { backgroundColor: colors.coralSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  changeButtonText: { color: colors.coral, fontWeight: '900' },
  statsGrid: { marginTop: 14 },
  statBox: { width: '100%', backgroundColor: colors.card, borderRadius: 18, padding: 13, ...shadow },
  statValue: { color: colors.text, fontWeight: '900', fontSize: 20, marginTop: 8 },
  statLabel: { color: colors.mutedText, marginTop: 2, fontSize: 12, fontWeight: '700' },
  scheduleCard: { backgroundColor: colors.card, borderRadius: 22, padding: 14, ...shadow },
  dayGroup: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  dayDate: { color: colors.text, fontWeight: '900', marginBottom: 8 },
  scheduleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  shiftBadge: { minWidth: 58, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, alignItems: 'center' },
  shiftBadgeText: { fontWeight: '900', fontSize: 11 },
  shiftTitle: { color: colors.text, fontWeight: '800' },
  shiftSub: { color: colors.mutedText, marginTop: 2, fontSize: 12 },
  blockedWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  blockedIcon: { width: 62, height: 62, borderRadius: 22, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  blockedTitle: { color: colors.text, fontWeight: '900', fontSize: 21, marginTop: 16 },
  blockedText: { color: colors.mutedText, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  backButton: { backgroundColor: colors.navy, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 12, marginTop: 18 },
  backButtonText: { color: '#fff', fontWeight: '900' },
});
