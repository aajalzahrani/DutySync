import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import Ionicons from './icons/DutySyncIonicons';
import React, { useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyBox, PremiumCard, formatDateTime, useDutySyncUI } from './DutySyncUI';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { canUseMobileSchedulingOperations } from './mobileSchedulingOperations';
import { isDemoUser } from './demoData';
import { useDemoMode } from './demo/DemoModeContext';
import { resolveStaffDirectoryRows } from './demo/demoDirectoryBoundary';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';
import {
  StaffDirectoryRecord,
  canViewStaffDirectory,
  searchStaffDirectory,
  staffDisplayId,
  staffDisplayName,
} from './staffDirectoryService';

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatIsoDateForDisplay(value: any) {
  if (!value) return '';
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return text;
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIndex < 0 || monthIndex > 11 || !day) return text;
  return `${MONTHS[monthIndex]} ${day}, ${match[1]}`;
}

export default function StaffDirectoryScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffDirectory);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const demoMode = useDemoMode();
  const demo = isDemoUser(user);
  const allowed = demo || canViewStaffDirectory(user?.role);
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<StaffDirectoryRecord[]>([]);
  const [selected, setSelected] = useState<StaffDirectoryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  async function runSearch() {
    if (!allowed || loading) return;
    try {
      setLoading(true);
      setError('');
      setSearched(true);
      const rows = await resolveStaffDirectoryRows<StaffDirectoryRecord>({
        isDemoMode: demo,
        input: searchText,
        maxResults: 25,
        searchDemo: (input, maxResults) => demoMode.searchDirectory(input, maxResults).map((record) => ({
          id: record.id,
          employeeId: record.employeeId,
          employeeName: record.fullName,
          fullName: record.fullName,
          employeeIdNormalized: record.employeeIdNormalized,
          employeeIdRaw: record.employeeId,
          staffActive: record.staffActive,
          staffProfile: {
            employeeId: record.employeeId,
            displayName: record.fullName,
            mobile: record.phone,
            email: record.email,
            position: record.position,
            department: record.department,
            section: record.section,
            workingAreas: record.workingAreas,
            status: record.accountStatus,
          },
        })),
        searchProduction: searchStaffDirectory,
      });
      setResults(rows);
      setSelected(null);
    } catch (searchError) {
      console.log('Staff directory search error:', searchError);
      setError('Could not load Staff Directory records.');
      setResults([]);
      setSelected(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
        {!isPortalPresentation && (
          <ProfileJourneyHero
            title="Staff Directory"
            subtitle="Search staff contact and work profile details."
            eyebrow={demo ? 'DEMO DIRECTORY' : 'PEOPLE DIRECTORY'}
            kind="directory"
            tone="blue"
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            preview={session.isViewAsActive}
          />
        )}

        {!allowed ? (
          <EmptyBox title="Access restricted" subtitle="This directory is available to authorized management roles." />
        ) : (
          <>
            <PremiumCard>
              <Text style={s.cardTitle}>Find Staff</Text>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="Search by name or employee ID"
                placeholderTextColor={appearance.color(colors.mutedText, 'secondary')}
                style={s.input}
                autoCapitalize="none"
                returnKeyType="search"
                onSubmitEditing={runSearch}
              />
              <TouchableOpacity style={[s.searchBtn, loading && { opacity: 0.6 }]} onPress={runSearch} disabled={loading} activeOpacity={0.86}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.searchText}>Search</Text>}
              </TouchableOpacity>
            </PremiumCard>

            {!!error && <EmptyBox title="Could not load" subtitle={error} />}
            {!searched && !loading && !error && <EmptyBox title="Ready to search" subtitle="Enter a staff name or employee ID." />}
            {searched && !loading && !error && results.length === 0 && <EmptyBox title="No matching staff" subtitle="Try another name or employee ID." />}

            {results.length > 0 && (
              <PremiumCard>
                <Text style={s.cardTitle}>Results</Text>
                {results.map((record) => (
                  <TouchableOpacity key={record.id} style={[s.resultRow, selected?.id === record.id && s.resultRowActive]} onPress={() => setSelected(record)} activeOpacity={0.84}>
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>{staffDisplayName(record).slice(0, 1).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.resultName} numberOfLines={1}>{staffDisplayName(record)}</Text>
                      <Text style={s.resultSub} numberOfLines={1}>Employee ID: {staffDisplayId(record)}</Text>
                      <Text style={[s.statusText, record.staffActive ? s.activeText : s.inactiveText]}>{record.staffActive ? 'Active' : 'Inactive'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={appearance.color(colors.mutedText, 'secondary')} />
                  </TouchableOpacity>
                ))}
              </PremiumCard>
            )}

            {selected && <StaffDetails record={selected} navigation={navigation} user={user} demo={demo} />}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StaffDetails({ record, navigation, user, demo }: { record: StaffDirectoryRecord; navigation: any; user: any; demo: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffDirectory);
  const s = appearance.styles;
  const profile = record.staffProfile || {};
  const phone = String(profile.mobile || '').trim();
  const email = String(profile.email || '').trim();

  return (
    <PremiumCard>
      <Text style={s.cardTitle}>Staff Details</Text>
      <Text style={s.detailName}>{staffDisplayName(record)}</Text>
      <Text style={s.detailMeta}>Employee ID: {staffDisplayId(record)}</Text>
      <Text style={s.detailMeta}>HHC Employee ID: {profile.hhcEmployeeId || 'Not available'}</Text>
      <Text style={s.detailMeta}>Last synced: {formatDateTime(record.staffDataSyncedAt || record.updatedAt)}</Text>

      <View style={s.infoGrid}>
        <Info label="Position" value={profile.position} />
        <Info label="Job Category" value={profile.jobCategory || profile.leadershipPosition} />
        <Info label="Department" value={profile.department} />
        <Info label="Section" value={profile.section} />
        <Info label="Line Manager" value={profile.lineManager1} />
        <Info label="Second Line Manager" value={profile.lineManager2} />
        <Info label="Working Areas" value={profile.workingAreas} />
        <Info label="Religion" value={profile.religion} />
        <Info label="Hiring Date" value={formatIsoDateForDisplay(profile.hiringDate)} />
        <Info label="Last Working Date" value={formatIsoDateForDisplay(profile.lastWorkingDate)} />
        <Info label="Status" value={profile.status} />
      </View>

      <View style={s.contactRow}>
        <ContactButton icon="call-outline" label="Call" disabled={!phone} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`tel:${phone}`)} />
        <ContactButton icon="mail-outline" label="Email" disabled={!email} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`mailto:${email}`)} />
      </View>
      {canUseMobileSchedulingOperations(['owner', 'operation'].includes(String(user?.role || '').trim().toLowerCase())) ? <TouchableOpacity style={s.scheduleProfileButton} onPress={() => navigation.navigate('SchedulingEmployeeProfileEditor', { user, employeeId: staffDisplayId(record) })}><Ionicons name="calendar-outline" size={19} color={appearance.color(colors.navy, 'text')} /><Text style={s.scheduleProfileText}>Review Scheduling Eligibility</Text></TouchableOpacity> : null}
    </PremiumCard>
  );
}

function Info({ label, value }: { label: string; value: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffDirectory);
  const s = appearance.styles;
  return (
    <View style={s.infoItem}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue} numberOfLines={2}>{value ? String(value) : 'Not available'}</Text>
    </View>
  );
}

function ContactButton({ icon, label, disabled, onPress }: { icon: any; label: string; disabled?: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.staffDirectory);
  const s = appearance.styles;
  return (
    <TouchableOpacity style={[s.contactBtn, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.85}>
      <Ionicons name={icon} size={20} color="#fff" />
      <Text style={s.contactText}>{label}</Text>
    </TouchableOpacity>
  );
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 54, height: 54, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  title: { color: colors.text, fontSize: 34, fontWeight: '900' },
  titleLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  demoBadge: { borderRadius: 6, backgroundColor: colors.coralSoft, paddingHorizontal: 8, paddingVertical: 4 },
  demoBadgeText: { color: colors.coral, fontSize: 11, fontWeight: '900' },
  subtitle: { color: colors.mutedText, fontSize: 14, fontWeight: '800', marginTop: 2 },
  cardTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginBottom: 12 },
  input: { minHeight: 56, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 16, color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 12 },
  searchBtn: { minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  searchText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 74, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  resultRowActive: { backgroundColor: colors.coralSoft, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 18, borderBottomWidth: 0 },
  avatar: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontWeight: '900' },
  resultName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  resultSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  statusText: { fontSize: 12, fontWeight: '900', marginTop: 4 },
  activeText: { color: colors.sage },
  inactiveText: { color: colors.coral },
  detailName: { color: colors.text, fontSize: 22, fontWeight: '900' },
  detailMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 6 },
  infoGrid: { marginTop: 14, gap: 10 },
  infoItem: { borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, padding: 12 },
  infoLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  infoValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 4 },
  contactRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  contactBtn: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  contactText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  scheduleProfileButton: { minHeight: 50, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  scheduleProfileText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
});
