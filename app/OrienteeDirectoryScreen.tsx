import Ionicons from './icons/DutySyncIonicons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyBox, PremiumCard, formatDateTime, ui } from './DutySyncUI';
import {
  OrienteeDirectoryRecord,
  canViewOrienteeDirectory,
  orienteeDisplayId,
  orienteeDisplayName,
  searchOrienteeDirectory,
} from './orienteeDirectoryService';
import { loadAssignedEducatorAccess, setAssignedEducator } from './educatorHub/educatorHubService';
import { loadEmployeesOnce, type Employee } from './useEmployees';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { isDemoUser } from './demoData';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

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
  const demo = isDemoUser(user);
  const staticAllowed = canViewOrienteeDirectory(user?.role);
  const [assignmentAccess, setAssignmentAccess] = useState({ loaded: demo, canAssign: false });
  const allowed = staticAllowed || assignmentAccess.canAssign || demo;
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<OrienteeDirectoryRecord[]>([]);
  const [selected, setSelected] = useState<OrienteeDirectoryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (demo) return undefined;
    let active = true;
    void loadAssignedEducatorAccess()
      .then((value) => { if (active) setAssignmentAccess({ loaded: true, canAssign: value?.canAssign === true }); })
      .catch(() => { if (active) setAssignmentAccess({ loaded: true, canAssign: false }); });
    return () => { active = false; };
  }, [demo]);

  async function runSearch() {
    if (!allowed || loading) return;
    try {
      setLoading(true);
      setError('');
      setSearched(true);
      const rows = demo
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

  function applyUpdatedRecord(next: OrienteeDirectoryRecord) {
    setSelected(next);
    setResults((current) => current.map((row) => row.id === next.id ? next : row));
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
        <ProfileJourneyHero
          title="Orientee Directory"
          subtitle="Search orientee contact, training profile and assigned educator."
          eyebrow={demo ? 'DEMO TRAINING DIRECTORY' : 'TRAINING DIRECTORY'}
          kind="directory"
          tone="lavender"
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          preview={session.isViewAsActive}
        />

        {!assignmentAccess.loaded && !staticAllowed ? (
          <View style={s.accessLoading}><ActivityIndicator color={colors.purple} /><Text style={s.accessLoadingText}>Checking directory access…</Text></View>
        ) : !allowed ? (
          <EmptyBox title="Access restricted" subtitle="This directory is available to authorized management roles and the active Education 9D team." />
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
                    <View style={s.avatar}><Text style={s.avatarText}>{orienteeDisplayName(record).slice(0, 1).toUpperCase()}</Text></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.resultName} numberOfLines={1}>{orienteeDisplayName(record)}</Text>
                      <Text style={s.resultSub} numberOfLines={1}>Orientee ID: {orienteeDisplayId(record)}</Text>
                      <View style={s.resultMetaRow}>
                        <Text style={[s.statusText, record.orienteeActive ? s.activeText : s.inactiveText]}>{record.orienteeActive ? 'Active' : 'Inactive'}</Text>
                        {record.assignedEducatorName ? <Text style={s.educatorMini} numberOfLines={1}>· {record.assignedEducatorName}</Text> : null}
                      </View>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                  </TouchableOpacity>
                ))}
              </PremiumCard>
            )}

            {selected && (
              <OrienteeDetails
                record={selected}
                demo={demo}
                canAssign={!session.isViewAsActive && assignmentAccess.canAssign}
                onUpdated={applyUpdatedRecord}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrienteeDetails({ record, demo, canAssign, onUpdated }: { record: OrienteeDirectoryRecord; demo: boolean; canAssign: boolean; onUpdated: (record: OrienteeDirectoryRecord) => void }) {
  const profile = record.orienteeProfile || {};
  const phone = String(record.phoneNumber || profile.phoneNumber || '').trim();
  const email = String(record.kfmcEmail || profile.kfmcEmail || profile.email || '').trim();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <>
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

      <PremiumCard style={s.educatorCard}>
        <View style={s.educatorCardTop}>
          <View style={s.educatorIcon}><Ionicons name="school-outline" size={22} color="#FFFFFF" /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.educatorKicker}>ASSIGNED EDUCATOR</Text>
            <Text style={s.educatorName}>{record.assignedEducatorName || 'Not assigned yet'}</Text>
            <Text style={s.educatorMeta}>{record.assignedEducatorEmployeeId ? `Employee ${record.assignedEducatorEmployeeId}` : 'Choose one active employee for future Daily Progress entries.'}</Text>
          </View>
        </View>
        <View style={s.effectiveCallout}>
          <Ionicons name="time-outline" size={16} color="#4E6784" />
          <Text style={s.effectiveText}>Changes apply from the assignment time forward. Existing Daily Progress records keep their original educator snapshot.</Text>
        </View>
        {canAssign ? (
          <TouchableOpacity style={s.assignButton} onPress={() => setPickerOpen(true)} activeOpacity={0.86}>
            <Ionicons name={record.assignedEducatorEmployeeId ? 'swap-horizontal-outline' : 'person-add-outline'} size={18} color="#FFFFFF" />
            <Text style={s.assignButtonText}>{record.assignedEducatorEmployeeId ? 'Change Assigned Educator' : 'Assign Educator'}</Text>
          </TouchableOpacity>
        ) : (
          <View style={s.assignmentReadOnly}><Ionicons name="lock-closed-outline" size={15} color="#718097" /><Text style={s.assignmentReadOnlyText}>Assignment changes are limited to Owner, employee 8994 and the active Education 9D team.</Text></View>
        )}
      </PremiumCard>

      <EducatorPickerModal visible={pickerOpen} orientee={record} onClose={() => setPickerOpen(false)} onUpdated={(next) => { onUpdated(next); setPickerOpen(false); }} />
    </>
  );
}

function EducatorPickerModal({ visible, orientee, onClose, onUpdated }: { visible: boolean; orientee: OrienteeDirectoryRecord; onClose: () => void; onUpdated: (record: OrienteeDirectoryRecord) => void }) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true); setError(''); setQuery('');
    void loadEmployeesOnce(true, 500)
      .then((rows) => { if (active) setEmployees(rows.filter((row) => row.isActive !== false && !!String(row.employeeId || '').trim())); })
      .catch(() => { if (active) setError('Could not load active employees.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees.slice(0, 80);
    return employees.filter((row) => `${row.fullName || row.employeeName || ''} ${row.employeeId || ''} ${row.department || ''}`.toLowerCase().includes(q)).slice(0, 80);
  }, [employees, query]);

  async function choose(employee: Employee) {
    if (savingId) return;
    const employeeId = String(employee.employeeId || '').trim();
    if (!employeeId) return;
    setSavingId(employeeId); setError('');
    try {
      const result = await setAssignedEducator({ directoryId: orientee.id, employeeId });
      const next = { ...orientee, ...result.orientee, assignedEducatorEmployeeId: result.assignedEducator.employeeId, assignedEducatorName: result.assignedEducator.name, assignedEducatorAssignedAtMs: result.assignedEducator.assignedAtMs } as OrienteeDirectoryRecord;
      onUpdated(next);
      Alert.alert('Assigned Educator updated', `${result.assignedEducator.name} is now assigned to ${orienteeDisplayName(orientee)}. New Daily Progress entries will use this assignment.`);
    } catch (saveError: any) {
      console.log('Assigned Educator update error:', saveError); setError('Could not update Assigned Educator. Please try again.');
    } finally { setSavingId(''); }
  }

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={s.modalBackdrop}>
      <SafeAreaView style={s.modalSafe} edges={['top','bottom']}>
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <View style={s.modalHeader}>
            <View style={{ flex: 1 }}><Text style={s.modalKicker}>ACTIVE EMPLOYEE DIRECTORY</Text><Text style={s.modalTitle}>Assign Educator</Text><Text style={s.modalSubtitle}>{orienteeDisplayName(orientee)}</Text></View>
            <TouchableOpacity style={s.closeButton} onPress={onClose}><Ionicons name="close" size={20} color={colors.text} /></TouchableOpacity>
          </View>
          <View style={s.searchField}><Ionicons name="search-outline" size={18} color={colors.mutedText} /><TextInput value={query} onChangeText={setQuery} placeholder="Search active employees" placeholderTextColor={colors.mutedText} style={s.searchFieldInput} autoCapitalize="none" /></View>
          {!!error && <View style={s.pickerError}><Ionicons name="alert-circle-outline" size={17} color="#A8473D" /><Text style={s.pickerErrorText}>{error}</Text></View>}
          {loading ? <View style={s.pickerLoading}><ActivityIndicator color={colors.purple} /><Text style={s.accessLoadingText}>Loading active employees…</Text></View> : (
            <ScrollView style={s.employeeList} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              {filtered.map((employee) => {
                const employeeId = String(employee.employeeId || '').trim();
                const current = employeeId === String(orientee.assignedEducatorEmployeeId || '').trim();
                const saving = savingId === employeeId;
                return <TouchableOpacity key={`${employee.id}:${employeeId}`} style={[s.employeeRow, current && s.employeeRowCurrent]} onPress={() => void choose(employee)} disabled={!!savingId || current} activeOpacity={0.84}>
                  <View style={s.employeeAvatar}><Text style={s.employeeAvatarText}>{String(employee.fullName || employee.employeeName || employeeId).slice(0,1).toUpperCase()}</Text></View>
                  <View style={{ flex:1,minWidth:0 }}><Text style={s.employeeName} numberOfLines={1}>{employee.fullName || employee.employeeName || `Employee ${employeeId}`}</Text><Text style={s.employeeMeta} numberOfLines={1}>{[`ID ${employeeId}`, employee.department].filter(Boolean).join(' · ')}</Text></View>
                  {saving ? <ActivityIndicator color={colors.purple} /> : current ? <View style={s.currentPill}><Text style={s.currentPillText}>CURRENT</Text></View> : <Ionicons name="chevron-forward" size={19} color="#8692A0" />}
                </TouchableOpacity>;
              })}
              {!filtered.length ? <EmptyBox title="No active employees" subtitle="Try another name or employee ID." /> : null}
            </ScrollView>
          )}
        </View>
      </SafeAreaView>
    </View>
  </Modal>;
}

function demoOrienteeDirectory(): OrienteeDirectoryRecord[] {
  return [
    { id: 'DEMO-ORIENTEE-0001', orienteeId: 'DEMO-ORIENTEE-0001', displayName: 'Demo Orientee 01', orienteeActive: true, phoneNumber: '0000000401', kfmcEmail: 'demo.orientee01@example.invalid', gender: 'Female', level: 'Intern', startDate: '2026-07-01', finishDate: '2026-09-30', assignedEducatorEmployeeId: 'DEMO-EDU-01', assignedEducatorName: 'Demo Educator', orienteeProfile: {} } as OrienteeDirectoryRecord,
    { id: 'DEMO-ORIENTEE-0002', orienteeId: 'DEMO-ORIENTEE-0002', displayName: 'Demo Orientee 02', orienteeActive: true, phoneNumber: '0000000402', kfmcEmail: 'demo.orientee02@example.invalid', gender: 'Male', level: 'Intern', startDate: '2026-07-01', finishDate: '2026-09-30', orienteeProfile: {} } as OrienteeDirectoryRecord,
  ];
}

function Info({ label, value }: { label: string; value: any }) { return <View style={s.infoItem}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue} numberOfLines={2}>{value ? String(value) : 'Not available'}</Text></View>; }
function ContactButton({ icon, label, disabled, onPress }: { icon: any; label: string; disabled?: boolean; onPress: () => void }) { return <TouchableOpacity style={[s.contactBtn, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.85}><Ionicons name={icon} size={20} color="#fff" /><Text style={s.contactText}>{label}</Text></TouchableOpacity>; }

const s = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 }, backBtn: { width: 54, height: 54, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft }, kicker: { color: colors.coral, fontSize: 13, fontWeight: '900' }, title: { color: colors.text, fontSize: 34, fontWeight: '900' }, subtitle: { color: colors.mutedText, fontSize: 14, fontWeight: '800', marginTop: 2 },
  accessLoading: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 9 }, accessLoadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  cardTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginBottom: 12 }, input: { minHeight: 56, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 16, color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 12 }, searchBtn: { minHeight: 54, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, searchText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 74, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' }, resultRowActive: { backgroundColor: colors.coralSoft, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 18, borderBottomWidth: 0 }, avatar: { width: 42, height: 42, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#fff', fontSize: 16, fontWeight: '900' }, resultName: { color: colors.text, fontSize: 15, fontWeight: '900' }, resultSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 }, resultMetaRow: { flexDirection:'row',alignItems:'center',minWidth:0 }, statusText: { fontSize: 12, fontWeight: '900', marginTop: 4 }, activeText: { color: colors.sage }, inactiveText: { color: colors.coral }, educatorMini: { color:'#6E668C',fontSize:11,fontWeight:'800',marginTop:4,flexShrink:1 },
  detailName: { color: colors.text, fontSize: 22, fontWeight: '900' }, detailMeta: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 6 }, infoGrid: { marginTop: 14, gap: 10 }, infoItem: { borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, padding: 12 }, infoLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900' }, infoValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 4 }, contactRow: { flexDirection: 'row', gap: 10, marginTop: 14 }, contactBtn: { flex: 1, minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, contactText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  educatorCard:{overflow:'hidden'}, educatorCardTop:{flexDirection:'row',gap:12,alignItems:'center'}, educatorIcon:{width:50,height:50,borderRadius:18,backgroundColor:'#6651C7',alignItems:'center',justifyContent:'center'}, educatorKicker:{color:'#6651C7',fontSize:9.5,fontWeight:'900',letterSpacing:.9}, educatorName:{color:colors.text,fontSize:18,fontWeight:'900',marginTop:3}, educatorMeta:{color:colors.mutedText,fontSize:11,fontWeight:'700',marginTop:3}, effectiveCallout:{marginTop:14,borderRadius:16,backgroundColor:'#F2F5FA',padding:11,flexDirection:'row',gap:8,alignItems:'flex-start'}, effectiveText:{flex:1,color:'#516278',fontSize:10.5,lineHeight:15,fontWeight:'700'}, assignButton:{minHeight:50,borderRadius:17,backgroundColor:'#17677A',marginTop:13,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8}, assignButtonText:{color:'#FFFFFF',fontSize:11.5,fontWeight:'900'}, assignmentReadOnly:{marginTop:12,flexDirection:'row',gap:7,alignItems:'flex-start'}, assignmentReadOnlyText:{flex:1,color:'#718097',fontSize:9.8,lineHeight:14,fontWeight:'700'},
  modalBackdrop:{flex:1,backgroundColor:'rgba(5,16,31,.56)',justifyContent:'flex-end'}, modalSafe:{flex:1,justifyContent:'flex-end'}, modalSheet:{height:'84%',backgroundColor:'#F8FAFC',borderTopLeftRadius:30,borderTopRightRadius:30,paddingHorizontal:16,paddingTop:8,overflow:'hidden'}, modalHandle:{width:44,height:5,borderRadius:99,backgroundColor:'#D5DCE5',alignSelf:'center',marginBottom:12}, modalHeader:{flexDirection:'row',alignItems:'flex-start',gap:10,marginBottom:13}, modalKicker:{color:'#6651C7',fontSize:9,fontWeight:'900',letterSpacing:.9}, modalTitle:{color:colors.text,fontSize:23,fontWeight:'900',marginTop:2}, modalSubtitle:{color:colors.mutedText,fontSize:11,fontWeight:'800',marginTop:2}, closeButton:{width:42,height:42,borderRadius:15,backgroundColor:'#FFFFFF',alignItems:'center',justifyContent:'center',...shadow.soft}, searchField:{height:52,borderRadius:17,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E1E6EC',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12}, searchFieldInput:{flex:1,color:colors.text,fontSize:13,fontWeight:'800'}, employeeList:{marginTop:10}, employeeRow:{minHeight:70,borderRadius:18,backgroundColor:'#FFFFFF',padding:10,marginBottom:8,flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'#EDF0F3'}, employeeRowCurrent:{borderColor:'#BFD9D4',backgroundColor:'#F0FAF7'}, employeeAvatar:{width:42,height:42,borderRadius:15,backgroundColor:'#E9EFF7',alignItems:'center',justifyContent:'center'}, employeeAvatarText:{color:'#294A67',fontSize:15,fontWeight:'900'}, employeeName:{color:colors.text,fontSize:12.5,fontWeight:'900'}, employeeMeta:{color:colors.mutedText,fontSize:10,fontWeight:'700',marginTop:3}, currentPill:{borderRadius:999,backgroundColor:'#DDEFE8',paddingHorizontal:8,paddingVertical:5}, currentPillText:{color:'#2F7659',fontSize:8.5,fontWeight:'900',letterSpacing:.5}, pickerError:{borderRadius:15,backgroundColor:'#FFF1EF',padding:10,marginTop:9,flexDirection:'row',gap:7,alignItems:'center'}, pickerErrorText:{flex:1,color:'#A8473D',fontSize:10,fontWeight:'800'}, pickerLoading:{minHeight:180,alignItems:'center',justifyContent:'center',gap:8},
});
