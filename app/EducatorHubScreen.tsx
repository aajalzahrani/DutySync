import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, ui } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { EducatorHubHero, SectionHeading, TraineeCard } from './educatorHub/EducatorHubUI';
import { EducatorHubEducationWorkspace } from './OperationsDashboardScreen';
import {
  loadEducatorHubHome,
  searchEducatorHubOrientees,
  verifyEducatorHubAccess,
} from './educatorHub/educatorHubService';
import type { EducatorOnDutyTraineeOption, OrienteeHubRecord, TraineeSpotCheckSummary } from './educatorHub/educatorHubTypes';

function traineeFromSummary(summary: TraineeSpotCheckSummary): OrienteeHubRecord {
  return {
    directoryId: summary.directoryId,
    displayName: summary.displayName,
    orienteeId: summary.orienteeId,
    kfmcEmail: summary.kfmcEmail,
    level: summary.level,
    startDate: summary.startDate,
    finishDate: summary.finishDate,
    orienteeActive: true,
  };
}

export default function EducatorHubScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const homeCacheIdentity = String(
    session.viewAsKey || session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '',
  ).trim();
  const [activeTool, setActiveTool] = useState<'landing' | 'spotCheck'>('landing');
  const [accessLoading, setAccessLoading] = useState(!blocked);
  const [accessError, setAccessError] = useState('');
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [verifiedAccessKey, setVerifiedAccessKey] = useState('');
  const accessIdentityKey = homeCacheIdentity || 'authenticated-viewer';
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [todayDateKey, setTodayDateKey] = useState('');
  const [onDuty, setOnDuty] = useState<EducatorOnDutyTraineeOption[]>([]);
  const [recent, setRecent] = useState<TraineeSpotCheckSummary[]>([]);
  const [resolvingRosterIdentity, setResolvingRosterIdentity] = useState('');
  const [queryText, setQueryText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<OrienteeHubRecord[]>([]);
  const requestRef = useRef(0);

  useEffect(() => {
    if (blocked) {
      setAccessLoading(false);
      setAccessError('');
      setVerifiedAccessKey('');
      setActiveTool('landing');
      return;
    }

    let active = true;
    requestRef.current += 1;
    setAccessLoading(true);
    setAccessError('');
    setVerifiedAccessKey('');
    setActiveTool('landing');
    setOnDuty([]);
    setRecent([]);
    setResults([]);
    setSearched(false);
    setSearching(false);
    setResolvingRosterIdentity('');
    setError('');

    verifyEducatorHubAccess()
      .then((result) => {
        if (!active) return;
        setTodayDateKey(String(result?.todayDateKey || ''));
        setVerifiedAccessKey(accessIdentityKey);
        setAccessError('');
      })
      .catch((accessFailure: any) => {
        if (!active) return;
        console.log('Educator Hub access verification error:', accessFailure);
        setVerifiedAccessKey('');
        setAccessError(accessFailure?.message || 'Could not verify Educator Hub access.');
      })
      .finally(() => {
        if (active) setAccessLoading(false);
      });

    return () => {
      active = false;
      requestRef.current += 1;
    };
  }, [blocked, accessIdentityKey, accessAttempt]);

  useEffect(() => {
    if (
      blocked
      || accessLoading
      || !!accessError
      || verifiedAccessKey !== accessIdentityKey
      || activeTool !== 'spotCheck'
    ) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    loadEducatorHubHome(homeCacheIdentity)
      .then((result) => {
        if (!active) return;
        setTodayDateKey(String(result?.todayDateKey || ''));
        setOnDuty(Array.isArray(result?.onDutyTrainees) ? result.onDutyTrainees : []);
        setRecent(Array.isArray(result?.recent) ? result.recent : []);
        setError('');
      })
      .catch((loadError: any) => {
        if (!active) return;
        console.log('Educator Hub recent load error:', loadError);
        setError(loadError?.message || 'Could not load Educator Hub.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; requestRef.current += 1; };
  }, [blocked, homeCacheIdentity, accessLoading, accessError, verifiedAccessKey, accessIdentityKey, activeTool]);

  const summaryByDirectory = useMemo(() => new Map(recent.map((item) => [item.directoryId, item])), [recent]);

  async function runSearch() {
    const search = queryText.trim();
    if (search.length < 2 || searching || blocked || activeTool !== 'spotCheck') return;
    const requestId = ++requestRef.current;
    Keyboard.dismiss();
    try {
      setSearching(true);
      setSearched(true);
      const response = await searchEducatorHubOrientees(search);
      if (requestId !== requestRef.current) return;
      setResults(Array.isArray(response?.items) ? response.items : []);
      setError('');
    } catch (searchError: any) {
      if (requestId !== requestRef.current) return;
      console.log('Educator Hub search error:', searchError);
      setResults([]);
      setError(searchError?.message || 'Could not search the Orientee Directory.');
    } finally {
      if (requestId === requestRef.current) setSearching(false);
    }
  }

  function openTrainee(trainee: OrienteeHubRecord) {
    navigation.navigate('EducatorTraineeProfile', { user, trainee });
  }

  async function resolveOnDutyTrainee(option: EducatorOnDutyTraineeOption, destination: 'profile' | 'spot') {
    if (resolvingRosterIdentity) return;
    const rosterIdentity = String(option.rosterIdentity || '').trim();
    if (!rosterIdentity) return;
    try {
      setResolvingRosterIdentity(rosterIdentity);
      const response = await searchEducatorHubOrientees(rosterIdentity);
      const items = Array.isArray(response?.items) ? response.items : [];
      const normalized = rosterIdentity.toLowerCase();
      const exact = items.find((item) =>
        String(item.orienteeId || '').trim().toLowerCase() === normalized
        || String(item.directoryId || '').trim().toLowerCase() === normalized,
      ) || (items.length === 1 ? items[0] : null);
      if (!exact) {
        setError(`Could not match ${option.displayName || rosterIdentity} to the Orientee Directory. Use search below.`);
        return;
      }
      const trainee: OrienteeHubRecord = { ...exact, dutyContext: option.dutyContext };
      setError('');
      if (destination === 'spot') navigation.navigate('EducatorSpotCheck', { user, trainee, dutyContext: option.dutyContext });
      else openTrainee(trainee);
    } catch (resolveError: any) {
      console.log('Educator on-duty trainee resolve error:', resolveError);
      setError(resolveError?.message || 'Could not open this on-duty trainee.');
    } finally {
      setResolvingRosterIdentity('');
    }
  }

  function startSpotCheck(trainee: OrienteeHubRecord) {
    navigation.navigate('EducatorSpotCheck', { user, trainee, dutyContext: trainee.dutyContext });
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        {...keyboardAwareScrollProps}
        contentContainerStyle={[s.scroll, { paddingBottom: 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.shell}>
          <EducatorHubHero
            eyebrow="CLINICAL DEVELOPMENT"
            title="Educator Hub"
            subtitle="Operational education, trainer alignment and clinical development tools in one focused workspace."
            onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          />

          {blocked ? (
            <EmptyBox title="Unavailable in preview" subtitle="Exit View As or Executive Showcase before opening clinical Spot Check records." />
          ) : accessError ? (
            <PremiumCard style={s.accessStateCard}>
              <View style={s.accessStateGraphic}>
                <Ionicons name="shield-outline" size={24} color={colors.coral} />
              </View>
              <Text style={s.accessStateTitle}>Access verification failed</Text>
              <Text style={s.accessStateText}>Educator Hub could not verify this session. No Education workspace data was opened.</Text>
              <TouchableOpacity
                style={s.accessRetry}
                onPress={() => setAccessAttempt((value) => value + 1)}
                activeOpacity={0.84}
                accessibilityRole="button"
              >
                <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
                <Text style={s.accessRetryText}>Retry verification</Text>
              </TouchableOpacity>
            </PremiumCard>
          ) : accessLoading || verifiedAccessKey !== accessIdentityKey ? (
            <PremiumCard style={s.accessStateCard}>
              <View style={s.accessStateRow}>
                <ActivityIndicator color={colors.purple} />
                <View style={s.accessStateCopy}>
                  <Text style={s.accessStateTitle}>Verifying Educator access</Text>
                  <Text style={s.accessStateText}>Securing the operational Education workspace...</Text>
                </View>
              </View>
            </PremiumCard>
          ) : activeTool === 'landing' ? (
            <>
              <EducatorHubEducationWorkspace
                user={user}
                navigation={navigation}
                cacheIdentity={`${accessIdentityKey}:${todayDateKey || 'riyadh-today'}`}
              />

              <View style={s.toolSection}>
                <SectionHeading
                  title="Clinical tools"
                  subtitle="Focused trainee observation workflows"
                  icon="medical-outline"
                />
                <TouchableOpacity
                  testID="educator-hub-spot-check-tool"
                  style={s.spotToolCard}
                  onPress={() => setActiveTool('spotCheck')}
                  activeOpacity={0.88}
                  accessibilityRole="button"
                  accessibilityLabel="Open Spot Check tool"
                >
                  <View pointerEvents="none" style={s.spotToolOrbA} />
                  <View pointerEvents="none" style={s.spotToolOrbB} />
                  <View style={s.spotToolIcon}>
                    <Ionicons name="clipboard-outline" size={27} color="#FFFFFF" />
                  </View>
                  <View style={s.spotToolCopy}>
                    <View style={s.spotToolBadge}>
                      <Text style={s.spotToolBadgeText}>CLINICAL OBSERVATION</Text>
                    </View>
                    <Text style={s.spotToolTitle}>Spot Check</Text>
                    <Text style={s.spotToolSub}>Open the focused trainee workflow for observations, review, history, and immutable records.</Text>
                  </View>
                  <View style={s.spotToolArrow}>
                    <Ionicons name="arrow-forward" size={20} color={colors.navy} />
                  </View>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <TouchableOpacity
                style={s.toolBack}
                onPress={() => {
                  requestRef.current += 1;
                  setSearching(false);
                  setResolvingRosterIdentity('');
                  setError('');
                  setActiveTool('landing');
                }}
                activeOpacity={0.84}
                accessibilityRole="button"
                accessibilityLabel="Back to Education workspace"
              >
                <View style={s.toolBackIcon}>
                  <Ionicons name="arrow-back" size={18} color={colors.navy} />
                </View>
                <View style={s.toolBackCopy}>
                  <Text style={s.toolBackKicker}>EDUCATOR HUB</Text>
                  <Text style={s.toolBackTitle}>Education workspace</Text>
                </View>
              </TouchableOpacity>

              <View style={s.section}>
                <SectionHeading
                  title="On Duty Today"
                  subtitle={todayDateKey ? `${todayDateKey} · roster-based suggestions` : 'Roster-based suggestions'}
                  icon="today-outline"
                />
                {loading ? (
                  <View style={s.loading}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading today's trainees...</Text></View>
                ) : onDuty.length ? (
                  onDuty.map((option) => {
                    const resolving = resolvingRosterIdentity === option.rosterIdentity;
                    return (
                      <View key={`${option.rosterIdentity}-${option.shiftCode}`} style={s.onDutyCard}>
                        <TouchableOpacity style={s.onDutyMain} onPress={() => void resolveOnDutyTrainee(option, 'profile')} activeOpacity={0.86} disabled={!!resolvingRosterIdentity} accessibilityRole="button">
                          <View style={s.onDutyIcon}><Ionicons name="person-outline" size={19} color="#6651C7" /></View>
                          <View style={s.onDutyCopy}>
                            <Text style={s.onDutyName}>{option.displayName || option.rosterIdentity}</Text>
                            <Text style={s.onDutyMeta}>{[option.rosterIdentity, option.dutyContext.shift, option.dutyContext.section || option.dutyContext.unit].filter(Boolean).join(' · ')}</Text>
                          </View>
                          {resolving ? <ActivityIndicator size="small" color={colors.coral} /> : <Ionicons name="chevron-forward" size={18} color={colors.mutedText} />}
                        </TouchableOpacity>
                        <TouchableOpacity style={s.onDutySpot} onPress={() => void resolveOnDutyTrainee(option, 'spot')} activeOpacity={0.86} disabled={!!resolvingRosterIdentity} accessibilityRole="button" accessibilityLabel={`Start Spot Check for ${option.displayName || option.rosterIdentity}`}>
                          <Ionicons name="clipboard-outline" size={16} color="#FFFFFF" />
                          <Text style={s.onDutySpotText}>Spot Check</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })
                ) : (
                  <EmptyBox title="No on-duty trainees found" subtitle="Use the bounded Orientee Directory search below when the roster does not identify the trainee." />
                )}
              </View>

              <PremiumCard style={s.searchCard}>
                <View style={s.searchHeading}>
                  <View style={s.searchIcon}><Ionicons name="search" size={20} color="#6651C7" /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.searchTitle}>Find trainee</Text>
                    <Text style={s.searchHelper}>Search by orientee name or ID.</Text>
                  </View>
                </View>
                <View style={s.searchRow}>
                  <TextInput
                    value={queryText}
                    onChangeText={setQueryText}
                    placeholder="Name or orientee ID"
                    placeholderTextColor={colors.mutedText}
                    style={s.input}
                    autoCapitalize="none"
                    returnKeyType="search"
                    onSubmitEditing={() => void runSearch()}
                    accessibilityLabel="Search trainee"
                  />
                  <TouchableOpacity
                    style={[s.searchBtn, (queryText.trim().length < 2 || searching) && s.disabledBtn]}
                    onPress={() => void runSearch()}
                    disabled={queryText.trim().length < 2 || searching}
                    activeOpacity={0.86}
                    accessibilityRole="button"
                  >
                    {searching ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="arrow-forward" size={19} color="#FFFFFF" />}
                  </TouchableOpacity>
                </View>
              </PremiumCard>

              {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color="#B85247" /><Text style={s.errorText}>{error}</Text></View>}

              {searched && !searching ? (
                <View style={s.section}>
                  <SectionHeading title="Search results" subtitle={results.length ? `${results.length} matching trainee${results.length === 1 ? '' : 's'}` : 'No matching active trainee'} icon="search-outline" />
                  {results.map((trainee) => (
                    <TraineeCard
                      key={trainee.directoryId}
                      trainee={trainee}
                      summary={summaryByDirectory.get(trainee.directoryId) || null}
                      onOpen={() => openTrainee(trainee)}
                      onStart={() => startSpotCheck(trainee)}
                    />
                  ))}
                  {!results.length && <EmptyBox title="No matching trainees" subtitle="Try another name or orientee ID." />}
                </View>
              ) : null}

              <View style={s.section}>
                <SectionHeading title="Recent trainees" subtitle="Trainees with previous Spot Check records" icon="people-outline" />
                {loading ? (
                  <View style={s.loading}><ActivityIndicator color={colors.coral} /><Text style={s.loadingText}>Loading recent trainee records...</Text></View>
                ) : recent.length ? (
                  recent.map((summary) => {
                    const trainee = traineeFromSummary(summary);
                    return (
                      <TraineeCard
                        key={summary.stableKey || summary.directoryId}
                        trainee={trainee}
                        summary={summary}
                        onOpen={() => openTrainee(trainee)}
                        onStart={() => startSpotCheck(trainee)}
                      />
                    );
                  })
                ) : (
                  <EmptyBox title="No Spot Checks yet" subtitle="Search for an active trainee above to create the first Spot Check." />
                )}
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8 },
  shell: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  accessStateCard: { minHeight: 142, marginBottom: 14, alignItems: 'center', justifyContent: 'center', paddingVertical: 18 },
  accessStateRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 },
  accessStateCopy: { flex: 1, minWidth: 0 },
  accessStateGraphic: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#FFF2EE', alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  accessStateTitle: { color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900', textAlign: 'center' },
  accessStateText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  accessRetry: { minHeight: 44, borderRadius: 15, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 16, marginTop: 13 },
  accessRetryText: { color: '#FFFFFF', fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  toolSection: { marginTop: 2, marginBottom: 12 },
  spotToolCard: { minHeight: 126, borderRadius: 26, backgroundColor: colors.navy, paddingHorizontal: 15, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  spotToolOrbA: { position: 'absolute', width: 148, height: 148, borderRadius: 74, right: -45, top: -66, backgroundColor: 'rgba(115,191,236,0.12)' },
  spotToolOrbB: { position: 'absolute', width: 104, height: 104, borderRadius: 52, left: 68, bottom: -76, backgroundColor: 'rgba(244,116,99,0.10)' },
  spotToolIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  spotToolCopy: { flex: 1, minWidth: 0 },
  spotToolBadge: { alignSelf: 'flex-start', minHeight: 22, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', justifyContent: 'center', paddingHorizontal: 7 },
  spotToolBadgeText: { color: '#BFDFF1', fontSize: 9, lineHeight: 11, fontWeight: '900', letterSpacing: 0.65 },
  spotToolTitle: { color: '#FFFFFF', fontSize: 18.5, lineHeight: 23, fontWeight: '900', marginTop: 6 },
  spotToolSub: { color: 'rgba(255,255,255,0.68)', fontSize: 11.8, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  spotToolArrow: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  toolBack: { minHeight: 52, borderRadius: 18, backgroundColor: '#F7F5FF', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, marginBottom: 13, borderWidth: 1, borderColor: '#E8E2FF' },
  toolBackIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  toolBackCopy: { flex: 1, minWidth: 0 },
  toolBackKicker: { color: colors.purple, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.75 },
  toolBackTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 1 },
  searchCard: { marginBottom: 12 },
  searchHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  searchIcon: { width: 43, height: 43, borderRadius: 16, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  searchTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  searchHelper: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  input: { flex: 1, minHeight: 48, borderRadius: 17, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '700' },
  searchBtn: { width: 50, height: 48, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  disabledBtn: { opacity: 0.45 },
  errorCard: { minHeight: 48, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#FFD7D2', flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 13 },
  errorText: { flex: 1, color: '#A8433B', fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  section: { marginTop: 8, marginBottom: 10 },
  loading: { minHeight: 100, borderRadius: 22, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 9 },
  loadingText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '700' },
  onDutyCard: { marginBottom: 9, borderRadius: 20, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, overflow: 'hidden' },
  onDutyMain: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  onDutyIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  onDutyCopy: { flex: 1, minWidth: 0 },
  onDutyName: { color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  onDutyMeta: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  onDutySpot: { minHeight: 44, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  onDutySpotText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
});
