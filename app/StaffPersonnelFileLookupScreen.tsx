import Ionicons from './icons/DutySyncIonicons';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, formatDateTime, ui } from './DutySyncUI';
import AdaptiveGrid from './components/AdaptiveGrid';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  PersonnelFileRecord,
  canViewStaffPersonnelFiles,
  personnelStatusLabel,
  searchPersonnelFiles,
  buildDemoPersonnelFile,
} from './personnelFileService';
import { getDemoEmployees, isDemoUser } from './demoData';

function num(value: any) {
  return Number(value || 0);
}

function statusLabel(record: PersonnelFileRecord) {
  if (record?.summary?.compliant === true && num(record?.summary?.actionNeeded) === 0 && num(record?.summary?.blockingIssues) === 0) {
    return 'Compliant';
  }
  return 'Action needed';
}

function staffId(record: PersonnelFileRecord) {
  return record.employeeIdRaw || record.employeeId || record.employeeIdNormalized || 'Not available';
}

export default function StaffPersonnelFileLookupScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const allowed = canViewStaffPersonnelFiles(user?.role);
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<PersonnelFileRecord[]>([]);
  const [selected, setSelected] = useState<PersonnelFileRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  async function runSearch() {
    if (!allowed || loading) return;
    try {
      setLoading(true);
      setError('');
      setSearched(true);
      const rows = isDemoUser(user)
        ? getDemoEmployees()
          .filter((employee) => {
            const query = searchText.trim().toLowerCase();
            return !query || `${employee.employeeId} ${employee.fullName}`.toLowerCase().includes(query);
          })
          .map((employee) => buildDemoPersonnelFile(employee))
        : await searchPersonnelFiles(searchText, 500);
      setResults(rows);
      setSelected(null);
    } catch (searchError) {
      console.log('Staff personnel file search error:', searchError);
      setError('Could not load Personnel File records.');
      setResults([]);
      setSelected(null);
    } finally {
      setLoading(false);
    }
  }

  const summary = selected?.summary || {};
  const restrictions = selected?.restrictions || {};
  const items = Array.isArray(selected?.items) ? selected.items : [];

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={ui.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={s.headerRow}>
          <TouchableOpacity
            style={s.backBtn}
            onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            activeOpacity={0.86}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={28} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>DutySync</Text>
            <Text style={s.title}>Staff Personnel Files</Text>
            <Text style={s.subtitle}>Search and view employee Personnel File status.</Text>
          </View>
        </View>

        {!allowed ? (
          <EmptyBox title="Access restricted" subtitle="This page is available to Line Manager, Operation, and Owner roles." />
        ) : (
          <>
            <PremiumCard>
              <Text style={s.cardTitle}>Find Employee</Text>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="Search by name or KFMC ID"
                placeholderTextColor={colors.mutedText}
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

            {!searched && !loading && !error && (
              <EmptyBox title="Ready to search" subtitle="Enter a staff name or KFMC ID to view Personnel File status." />
            )}

            {searched && !loading && !error && results.length === 0 && (
              <EmptyBox title="No matching records" subtitle="Try another staff name or KFMC ID." />
            )}

            {results.length > 0 && (
              <PremiumCard>
                <Text style={s.cardTitle}>Results</Text>
                {results.map((record) => {
                  const active = selected?.employeeIdNormalized === record.employeeIdNormalized;
                  return (
                    <TouchableOpacity
                      key={record.employeeIdNormalized || `${record.staffName}-${staffId(record)}`}
                      style={[s.resultRow, active && s.resultRowActive]}
                      onPress={() => setSelected(record)}
                      activeOpacity={0.86}
                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={s.resultName}>{record.staffName || 'Unnamed staff'}</Text>
                        <Text style={s.resultSub}>KFMC ID: {staffId(record)}</Text>
                      </View>
                      <View style={s.resultStatus}>
                        <Text style={[s.statusText, statusLabel(record) === 'Compliant' && s.statusOk]}>{statusLabel(record)}</Text>
                        <Text style={s.statusSub}>Expired {num(record.summary?.expired)} | Soon {num(record.summary?.nearlyExpired)}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </PremiumCard>
            )}

            {selected && (
              <PremiumCard>
                <Text style={s.cardTitle}>Personnel File Summary</Text>
                <Text style={s.staffName}>{selected.staffName || 'Unnamed staff'}</Text>
                <Text style={s.staffMeta}>KFMC ID: {staffId(selected)}</Text>
                <Text style={s.staffMeta}>Last synced: {formatDateTime(selected.lastSyncedAt || selected.updatedAt || selected.sourceUpdatedAt)}</Text>

                <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={10} style={s.summaryGrid}>
                  <SummaryTile label="Total" value={summary.totalRecords} />
                  <SummaryTile label="Active" value={summary.active} good />
                  <SummaryTile label="Expired" value={summary.expired} alert />
                  <SummaryTile label="Nearly Expired" value={summary.nearlyExpired} />
                  <SummaryTile label="Booked" value={summary.booked} />
                  <SummaryTile label="Action Needed" value={summary.actionNeeded} alert />
                </AdaptiveGrid>

                <View style={s.sectionBlock}>
                  <Text style={s.sectionTitle}>Restrictions</Text>
                  <RestrictionRow label="Swap" allowed={restrictions.canRequestSwap !== false} />
                  <RestrictionRow label="Days Off" allowed={restrictions.canRequestDaysOff !== false} />
                  <RestrictionRow label="Booking" allowed={restrictions.canRequestBooking !== false} />
                  {Array.isArray(restrictions.blockingReasons) && restrictions.blockingReasons.length > 0 && (
                    <Text style={s.reasonText}>{restrictions.blockingReasons.join(', ')}</Text>
                  )}
                </View>

                <View style={s.sectionBlock}>
                  <Text style={s.sectionTitle}>Certificates & Items</Text>
                  {items.length === 0 ? (
                    <Text style={s.emptyLine}>No item details available.</Text>
                  ) : (
                    items.map((item, index) => (
                      <View key={`${item.certificateKey || item.certificateName || index}`} style={s.itemRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.itemTitle}>{item.certificateName || item.displayName || item.certificate || item.certificateKey || 'Personnel item'}</Text>
                          <Text style={s.itemSub}>{item.itemType || 'Record'} | Expires: {formatDateTime(item.expiryDate)}</Text>
                          {!!item.bookingDate && <Text style={s.itemSub}>Booked: {formatDateTime(item.bookingDate)}</Text>}
                        </View>
                        <Text style={[s.itemStatus, normalizeItemAlert(item.status || item.employeeVisibleStatus) && s.itemStatusAlert]}>
                          {personnelStatusLabel(item.status || item.employeeVisibleStatus)}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              </PremiumCard>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function normalizeItemAlert(status: any) {
  const text = String(status || '').toLowerCase();
  return text.includes('expir') || text.includes('miss');
}

function SummaryTile({ label, value, good, alert }: { label: string; value: any; good?: boolean; alert?: boolean }) {
  return (
    <View style={s.summaryTile}>
      <Text style={s.summaryLabel}>{label}</Text>
      <Text style={[s.summaryValue, good && s.goodText, alert && s.alertText]}>{num(value)}</Text>
    </View>
  );
}

function RestrictionRow({ label, allowed }: { label: string; allowed: boolean }) {
  return (
    <View style={s.restrictionRow}>
      <Text style={s.restrictionLabel}>{label}</Text>
      <Text style={[s.restrictionValue, allowed ? s.goodText : s.alertText]}>{allowed ? 'Allowed' : 'Blocked'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  backBtn: { width: 56, height: 56, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  title: { color: colors.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.4 },
  subtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  cardTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginBottom: 12 },
  input: { minHeight: 56, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 16, color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 12 },
  searchBtn: { minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  searchText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  resultRowActive: { backgroundColor: colors.coralSoft, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 18, borderBottomWidth: 0 },
  resultName: { color: colors.text, fontSize: 15, fontWeight: '900' },
  resultSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  resultStatus: { alignItems: 'flex-end', maxWidth: 132 },
  statusText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  statusOk: { color: colors.sage },
  statusSub: { color: colors.mutedText, fontSize: 10, fontWeight: '800', marginTop: 3, textAlign: 'right' },
  staffName: { color: colors.text, fontSize: 22, fontWeight: '900' },
  staffMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 5 },
  summaryGrid: { marginTop: 16 },
  summaryTile: { width: '100%', minWidth: 0, borderRadius: 18, backgroundColor: colors.cream, padding: 12, borderWidth: 1, borderColor: colors.lightBorder },
  summaryLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900' },
  summaryValue: { color: colors.text, fontSize: 21, fontWeight: '900', marginTop: 5 },
  sectionBlock: { marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.08)' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginBottom: 8 },
  restrictionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  restrictionLabel: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  restrictionValue: { fontSize: 13, fontWeight: '900' },
  reasonText: { color: colors.coral, fontSize: 12, fontWeight: '800', lineHeight: 18, marginTop: 6 },
  itemRow: { flexDirection: 'row', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  itemSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 },
  itemStatus: { color: colors.sage, fontSize: 12, fontWeight: '900', textAlign: 'right', maxWidth: 96 },
  itemStatusAlert: { color: colors.coral },
  emptyLine: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  goodText: { color: colors.sage },
  alertText: { color: colors.coral },
});
