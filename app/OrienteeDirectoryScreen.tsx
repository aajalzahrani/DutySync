import Ionicons from './icons/DutySyncIonicons';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyBox, PremiumCard, formatDateTime, ui } from './DutySyncUI';
import {
  OrienteeDirectoryRecord,
  canViewOrienteeDirectory,
  orienteeDisplayId,
  orienteeDisplayName,
  searchOrienteeDirectory,
} from './orienteeDirectoryService';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { isDemoUser } from './demoData';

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

export default function OrienteeDirectoryScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const allowed = canViewOrienteeDirectory(user?.role);
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<OrienteeDirectoryRecord[]>([]);
  const [selected, setSelected] = useState<OrienteeDirectoryRecord | null>(null);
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
        ? demoOrienteeDirectory().filter((record) => {
          const query = searchText.trim().toLowerCase();
          return !query || `${record.id} ${orienteeDisplayName(record)}`.toLowerCase().includes(query);
        })
        : await searchOrienteeDirectory(searchText, 25);
      setResults(rows);
      setSelected(null);
    } catch (searchError) {
      console.log('Orientee directory search error:', searchError);
      setError('Could not load Orientee Directory records.');
      setResults([]);
      setSelected(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={ui.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
        <View style={s.headerRow}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} activeOpacity={0.85} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={25} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>DutySync</Text>
            <Text style={s.title}>Orientee Directory</Text>
            <Text style={s.subtitle}>Search orientee contact and training profile details.</Text>
          </View>
        </View>

        {!allowed ? (
          <EmptyBox title="Access restricted" subtitle="This directory is available to authorized management roles." />
        ) : (
          <>
            <PremiumCard>
              <Text style={s.cardTitle}>Find Orientee</Text>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="Search by name or orientee ID"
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
            {!searched && !loading && !error && <EmptyBox title="Ready to search" subtitle="Enter an orientee name or ID." />}
            {searched && !loading && !error && results.length === 0 && <EmptyBox title="No matching orientees" subtitle="Try another name or orientee ID." />}

            {results.length > 0 && (
              <PremiumCard>
                <Text style={s.cardTitle}>Results</Text>
                {results.map((record) => (
                  <TouchableOpacity key={record.id} style={[s.resultRow, selected?.id === record.id && s.resultRowActive]} onPress={() => setSelected(record)} activeOpacity={0.84}>
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>{orienteeDisplayName(record).slice(0, 1).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.resultName} numberOfLines={1}>{orienteeDisplayName(record)}</Text>
                      <Text style={s.resultSub} numberOfLines={1}>Orientee ID: {orienteeDisplayId(record)}</Text>
                      <Text style={[s.statusText, record.orienteeActive ? s.activeText : s.inactiveText]}>{record.orienteeActive ? 'Active' : 'Inactive'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                  </TouchableOpacity>
                ))}
              </PremiumCard>
            )}

            {selected && <OrienteeDetails record={selected} demo={isDemoUser(user)} />}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrienteeDetails({ record, demo }: { record: OrienteeDirectoryRecord; demo: boolean }) {
  const profile = record.orienteeProfile || {};
  const phone = String(record.phoneNumber || profile.phoneNumber || '').trim();
  const email = String(record.kfmcEmail || profile.kfmcEmail || profile.email || '').trim();

  return (
    <PremiumCard>
      <Text style={s.cardTitle}>Orientee Details</Text>
      <Text style={s.detailName}>{orienteeDisplayName(record)}</Text>
      <Text style={s.detailMeta}>Orientee ID: {orienteeDisplayId(record)}</Text>
      <Text style={s.detailMeta}>Last synced: {formatDateTime(record.syncedAt || record.updatedAt)}</Text>

      <View style={s.infoGrid}>
        <Info label="Gender" value={record.gender || profile.gender} />
        <Info label="Level" value={record.level || profile.level} />
        <Info label="Start Date" value={formatIsoDateForDisplay(record.startDate || profile.startDate)} />
        <Info label="Finish Date" value={formatIsoDateForDisplay(record.finishDate || profile.finishDate)} />
        <Info label="KFMC Email" value={record.kfmcEmail || profile.kfmcEmail || profile.email} />
      </View>

      <View style={s.contactRow}>
        <ContactButton icon="call-outline" label="Call" disabled={!phone} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`tel:${phone}`)} />
        <ContactButton icon="mail-outline" label="Email" disabled={!email} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`mailto:${email}`)} />
      </View>
    </PremiumCard>
  );
}

function demoOrienteeDirectory(): OrienteeDirectoryRecord[] {
  return [
    {
      id: 'DEMO-ORIENTEE-0001',
      orienteeId: 'DEMO-ORIENTEE-0001',
      displayName: 'Demo Orientee 01',
      orienteeActive: true,
      phoneNumber: '0000000401',
      kfmcEmail: 'demo.orientee01@example.invalid',
      gender: 'Female',
      level: 'Intern',
      startDate: '2026-07-01',
      finishDate: '2026-09-30',
      orienteeProfile: {},
    } as OrienteeDirectoryRecord,
    {
      id: 'DEMO-ORIENTEE-0002',
      orienteeId: 'DEMO-ORIENTEE-0002',
      displayName: 'Demo Orientee 02',
      orienteeActive: true,
      phoneNumber: '0000000402',
      kfmcEmail: 'demo.orientee02@example.invalid',
      gender: 'Male',
      level: 'Intern',
      startDate: '2026-07-01',
      finishDate: '2026-09-30',
      orienteeProfile: {},
    } as OrienteeDirectoryRecord,
  ];
}

function Info({ label, value }: { label: string; value: any }) {
  return (
    <View style={s.infoItem}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue} numberOfLines={2}>{value ? String(value) : 'Not available'}</Text>
    </View>
  );
}

function ContactButton({ icon, label, disabled, onPress }: { icon: any; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.contactBtn, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.85}>
      <Ionicons name={icon} size={20} color="#fff" />
      <Text style={s.contactText}>{label}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  backBtn: { width: 54, height: 54, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' },
  title: { color: colors.text, fontSize: 34, fontWeight: '900' },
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
});
