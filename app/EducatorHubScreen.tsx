import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from './icons/DutySyncIonicons';
import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { EducatorHubHero, SectionHeading, SpotProgressCard, TraineeCard } from './educatorHub/EducatorHubUI';
import { EducatorHubEducationWorkspace } from './educatorHub/EducatorHubEducationWorkspace';
import EducatorHubToolCards from './educatorHub/EducatorHubToolCards';
import TraineeReviewsWorkspace from './educatorHub/TraineeReviewsWorkspace';
import ClinicalProgressWorkspace from './dailyClinicalProgress/ClinicalProgressWorkspace';
import TraineeEventsWorkspace from './educatorHub/TraineeEventsWorkspace';
import EducationQualityReportsWorkspace from './educatorHub/EducationQualityReportsWorkspace';
import DailyPreceptorMonitoringWorkspace from './educatorHub/DailyPreceptorMonitoringWorkspace';
import TraineeAttendanceControlPanelScreen from './TraineeAttendanceControlPanelScreen';
import {
  loadEducatorHubHistory,
  loadEducatorHubHome,
  loadSpotCheckProgress,
  peekEducatorHubHomeCache,
  searchEducatorHubOrientees,
  verifyEducatorHubAccess,
} from './educatorHub/educatorHubService';
import type { EducatorOnDutyTraineeOption, OrienteeHubRecord, SpotCheckHistoryItem, TraineeSpotCheckSummary } from './educatorHub/educatorHubTypes';
import type { SelectedCoverageTile } from './dashboard/coverage/coverageTypes';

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

export default function EducatorHubScreen(props: any) {
  const routeName = String(props?.route?.name || '');
  const routeMode = routeName === 'EducatorAttendanceControl' ? 'attendanceControl' : routeName === 'EducatorTraineeEvents' ? 'traineeEvents' : props?.route?.params?.mode;
  const user = props?.route?.params?.user || {};
  useAndroidNoHistoryBackFallback(
    props?.navigation,
    routeMode === 'spotCheck' || routeMode === 'traineeEvents' || routeMode === 'traineeReviews' || routeMode === 'clinicalProgress' || routeMode === 'qualityReports' || routeMode === 'preceptorMonitoring' || routeMode === 'attendanceControl'
      ? { name: 'EducatorHub', params: { user } }
      : APP_HOME_FALLBACK,
  );
  if (routeMode === 'traineeReviews') return <TraineeReviewsWorkspace {...props} />;
  if (routeMode === 'clinicalProgress') return <ClinicalProgressWorkspace {...props} />;
  if (routeMode === 'preceptorMonitoring') return <DailyPreceptorMonitoringWorkspace navigation={props.navigation} />;
  if (routeMode === 'qualityReports') return <EducationQualityReportsWorkspace {...props} />;
  if (routeMode === 'traineeEvents') return <TraineeEventsWorkspace {...props} />;
  if (routeMode === 'attendanceControl') return <TraineeAttendanceControlPanelScreen {...props} />;
  return <EducatorHubWorkspace {...props} />;
}

function EducatorHubWorkspace({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorHub);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const viewAsPreview = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !viewAsPreview)
    || (session as any).isShowcaseActive === true;
  const homeCacheIdentity = String(
    session.viewAsKey || session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '',
  ).trim();
  const spotCenterRoute = route?.params?.mode === 'spotCheck';
  const [activeTool, setActiveTool] = useState<'landing' | 'spotCheck'>(spotCenterRoute ? 'spotCheck' : 'landing');
  const [operationsOpen, setOperationsOpen] = useState(false);
  const [spotView, setSpotView] = useState<'new' | 'progress'>('new');
  const [progressLoading, setProgressLoading] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [progressTrainees, setProgressTrainees] = useState<TraineeSpotCheckSummary[]>([]);
  const [expandedDirectoryId, setExpandedDirectoryId] = useState('');
  const [historyByDirectory, setHistoryByDirectory] = useState<Record<string, SpotCheckHistoryItem[]>>({});
  const [historyLoadingDirectoryId, setHistoryLoadingDirectoryId] = useState('');
  const [accessLoading, setAccessLoading] = useState(!blocked);
  const [accessError, setAccessError] = useState('');
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [verifiedAccessKey, setVerifiedAccessKey] = useState('');
  const [accessReason, setAccessReason] = useState('');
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
  const [todayCoverageTile, setTodayCoverageTile] = useState<SelectedCoverageTile | null>(null);
  const requestRef = useRef(0);
  const educatorHomeContextKey = `${homeCacheIdentity}:${todayDateKey}`;

  useEffect(() => {
    if (blocked) {
      setAccessLoading(false);
      setAccessError('');
      setVerifiedAccessKey('');
      setAccessReason('');
      setActiveTool(spotCenterRoute ? 'spotCheck' : 'landing');
      return;
    }

    let active = true;
    requestRef.current += 1;
    setAccessLoading(true);
    setAccessError('');
    setVerifiedAccessKey('');
    setAccessReason('');
    setActiveTool(spotCenterRoute ? 'spotCheck' : 'landing');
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
        setAccessReason(String(result?.reason || ''));
        setVerifiedAccessKey(accessIdentityKey);
        setAccessError('');
      })
      .catch((accessFailure: any) => {
        if (!active) return;
        console.log('Educator Hub access verification error:', accessFailure);
        setVerifiedAccessKey('');
        setAccessReason('');
        setAccessError('Could not open Educator Hub. Please try again.');
      })
      .finally(() => {
        if (active) setAccessLoading(false);
      });

    return () => {
      active = false;
      requestRef.current += 1;
    };
  }, [blocked, accessIdentityKey, accessAttempt, spotCenterRoute]);

  useEffect(() => {
    if (
      blocked
      || accessLoading
      || !!accessError
      || verifiedAccessKey !== accessIdentityKey
      || !todayDateKey
      || activeTool !== 'spotCheck'
    ) {
      setLoading(false);
      return;
    }
    let active = true;
    const cached = peekEducatorHubHomeCache(educatorHomeContextKey);
    if (cached) {
      setTodayDateKey(String(cached.value?.todayDateKey || ''));
      setOnDuty(Array.isArray(cached.value?.onDutyTrainees) ? cached.value.onDutyTrainees : []);
      setRecent(Array.isArray(cached.value?.recent) ? cached.value.recent : []);
      setError('');
    }
    setLoading(!cached);
    loadEducatorHubHome(educatorHomeContextKey, cached?.stale === true)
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
        setError('Could not load Educator Hub. Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; requestRef.current += 1; };
  }, [blocked, educatorHomeContextKey, accessLoading, accessError, verifiedAccessKey, accessIdentityKey, activeTool]);

  const summaryByDirectory = useMemo(() => new Map(recent.map((item) => [item.directoryId, item])), [recent]);

  useEffect(() => {
    if (blocked || activeTool !== 'spotCheck' || spotView !== 'progress' || accessLoading || !!accessError || verifiedAccessKey !== accessIdentityKey) return;
    let active = true;
    setProgressLoading(true);
    setProgressError('');
    loadSpotCheckProgress()
      .then((response) => {
        if (!active) return;
        setProgressTrainees(Array.isArray(response?.trainees) ? response.trainees : []);
      })
      .catch((loadError: any) => {
        if (!active) return;
        setProgressError('Could not load Spot Check progress. Please try again.');
      })
      .finally(() => { if (active) setProgressLoading(false); });
    return () => { active = false; };
  }, [blocked, activeTool, spotView, accessLoading, accessError, verifiedAccessKey, accessIdentityKey]);

  async function toggleProgressTrainee(summary: TraineeSpotCheckSummary) {
    const directoryId = String(summary.directoryId || '').trim();
    if (!directoryId) return;
    if (expandedDirectoryId === directoryId) { setExpandedDirectoryId(''); return; }
    setExpandedDirectoryId(directoryId);
    if (historyByDirectory[directoryId]) return;
    setHistoryLoadingDirectoryId(directoryId);
    try {
      const response = await loadEducatorHubHistory(directoryId);
      setHistoryByDirectory((current) => ({ ...current, [directoryId]: Array.isArray(response?.items) ? response.items : [] }));
    } catch (loadError: any) {
      setProgressError('Could not load recent Spot Checks. Please try again.');
    } finally {
      setHistoryLoadingDirectoryId((current) => current === directoryId ? '' : current);
    }
  }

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
      setError('Could not search the Orientee Directory. Please try again.');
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
      console.log('Educator on-duty orientee resolve error:', resolveError);
      setError('Could not open this on-duty orientee. Please try again.');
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
            eyebrow={spotCenterRoute ? 'CLINICAL ASSESSMENTS' : 'CLINICAL DEVELOPMENT'}
            title={spotCenterRoute ? 'Spot Check Center' : 'Educator Hub'}
            subtitle={spotCenterRoute ? 'Create and follow clinical Spot Checks.' : 'Clinical education and orientee development.'}
            onBack={() => goBackOrFallback(navigation, spotCenterRoute ? { name: 'EducatorHub', params: { user } } : APP_HOME_FALLBACK)}
          />

          {blocked ? (
            <EmptyBox title="Unavailable in preview" subtitle="This workspace is unavailable in preview mode." />
          ) : accessError ? (
            <PremiumCard style={s.accessStateCard}>
              <View style={s.accessStateGraphic}>
                <Ionicons name="shield-outline" size={24} color={appearanceColor(colors.coral, 'accent')} />
              </View>
              <Text style={s.accessStateTitle}>Couldn’t open Educator Hub</Text>
              <Text style={s.accessStateText}>We couldn’t confirm access. Try again.</Text>
              <TouchableOpacity
                style={s.accessRetry}
                onPress={() => setAccessAttempt((value) => value + 1)}
                activeOpacity={0.84}
                accessibilityRole="button"
              >
                <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
                <Text style={s.accessRetryText}>Try again</Text>
              </TouchableOpacity>
            </PremiumCard>
          ) : accessLoading || verifiedAccessKey !== accessIdentityKey ? (
            <PremiumCard style={s.accessStateCard}>
              <View style={s.accessStateRow}>
                <ActivityIndicator color={appearanceColor(colors.purple, 'violet')} />
                <View style={s.accessStateCopy}>
                  <Text style={s.accessStateTitle}>Opening Educator Hub</Text>
                  <Text style={s.accessStateText}>Getting things ready...</Text>
                </View>
              </View>
            </PremiumCard>
          ) : activeTool === 'landing' ? (
            <>
              {['owner', 'education_9d', 'employee_8994'].includes(accessReason) && (
                <View style={s.toolSection}>
                  <SectionHeading title="Education Activities" subtitle="Plan and run learning activities" icon="school-outline" />
                  <TouchableOpacity
                    style={s.activityToolCard}
                    onPress={() => navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })}
                    activeOpacity={0.88}
                    accessibilityRole="button"
                    accessibilityLabel={viewAsPreview ? 'Education Activities. View learning activities.' : 'Education Activities. Plan, publish and run learning activities.'}
                    accessibilityHint="Opens Education Activities"
                  >
                    <View pointerEvents="none" style={s.activityToolOrbA} />
                    <View pointerEvents="none" style={s.activityToolOrbB} />
                    <View style={s.activityToolIcon}>
                      <Ionicons name="school-outline" size={25} color="#FFFFFF" />
                    </View>
                    <View style={s.activityToolCopy}>
                      <View style={s.activityToolTopRow}>
                        <Text style={s.activityToolKicker}>EDUCATION</Text>
                        <View style={s.activityToolStatus}>
                          <Ionicons name={viewAsPreview ? 'eye-outline' : 'sparkles-outline'} size={13} color="#DDEEFF" />
                          <Text style={s.activityToolStatusText}>{viewAsPreview ? 'Preview' : 'Manage'}</Text>
                        </View>
                      </View>
                      <Text style={s.activityToolTitle}>Education Activities</Text>
                      <Text style={s.activityToolSub}>
                        {viewAsPreview ? 'Review activities, sessions and attendance.' : 'Plan, publish and run learning activities from one place.'}
                      </Text>
                      <View style={s.activityToolFlow} pointerEvents="none">
                        {['Plan', 'Publish', 'Sessions'].map((label, index) => (
                          <React.Fragment key={label}>
                            {index > 0 && <View style={s.activityToolFlowLine} />}
                            <View style={s.activityToolFlowStep}>
                              <View style={s.activityToolFlowDot} />
                              <Text style={s.activityToolFlowText}>{label}</Text>
                            </View>
                          </React.Fragment>
                        ))}
                      </View>
                    </View>
                    <View style={s.activityToolArrow}>
                      <Ionicons name="arrow-forward" size={19} color={appearanceColor(colors.navy, 'text')} />
                    </View>
                  </TouchableOpacity>
                </View>
              )}

              <View style={s.toolSection}>
                <SectionHeading title="Clinical Assessments" subtitle="Create and follow orientee evaluations" icon="medical-outline" />
                <EducatorHubToolCards
                  onSpotCheck={() => navigation.navigate('EducatorSpotCheckCenter', { user, mode: 'spotCheck' })}
                  onSummative={() => navigation.navigate('EducatorEvaluationCenter', { user, todayCoverageTile })}
                  onClinicalProgress={() => navigation.navigate('EducatorHub', { user, mode: 'clinicalProgress' })}
                  onTraineeEvents={() => navigation.navigate('EducatorTraineeEvents', { user })}
                  onAttendanceControl={['owner', 'education_9d', 'employee_8994'].includes(accessReason) && !viewAsPreview
                    ? () => navigation.navigate('EducatorAttendanceControl', { user })
                    : undefined}
                />
              </View>

              {!viewAsPreview ? <View style={s.toolSection}>
                <SectionHeading title="Education Reports" subtitle="Spot Checks, Daily Statistics and Preceptor quality" icon="bar-chart-outline" />
                <TouchableOpacity style={s.operationsToggle} onPress={() => navigation.navigate('EducatorHub', { user, mode: 'qualityReports' })} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel="Open Education Reports">
                  <View style={s.operationsIcon}><Ionicons name="analytics-outline" size={20} color={appearanceColor("#6651C7", 'violet')} /></View>
                  <View style={s.operationsCopy}><Text style={s.operationsTitle}>Education Reports</Text><Text style={s.operationsMeta}>Preceptor · Orientee · Educator</Text></View>
                  <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />
                </TouchableOpacity>
              </View> : null}

              {!viewAsPreview ? <View style={s.toolSection}>
                <SectionHeading title="Daily Preceptor Monitoring" subtitle="Monthly achievement and monitoring" icon="ribbon-outline" />
                <TouchableOpacity style={s.operationsToggle} onPress={() => navigation.navigate('EducatorHub', { user, mode: 'preceptorMonitoring' })} accessibilityRole="button"><View style={s.operationsIcon}><Ionicons name="ribbon-outline" size={20} color={appearanceColor('#6651C7', 'violet')} /></View><View style={s.operationsCopy}><Text style={s.operationsTitle}>Monthly Monitoring</Text><Text style={s.operationsMeta}>Ranking · Quality · Points log</Text></View><Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>
              </View> : null}
              <View style={s.toolSection}>
                <SectionHeading title="Education Operations" subtitle="9D coverage and preceptor assignment" icon="briefcase-outline" />
                <TouchableOpacity style={s.operationsToggle} onPress={() => setOperationsOpen((value) => !value)} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ expanded: operationsOpen }}>
                  <View style={s.operationsIcon}><Ionicons name="people-outline" size={20} color={appearanceColor("#6651C7", 'violet')} /></View>
                  <View style={s.operationsCopy}><Text style={s.operationsTitle}>Education Operations</Text><Text style={s.operationsMeta}>{'9D coverage \u00B7 Preceptor Assignment'}</Text></View>
                  <Ionicons name={operationsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={appearanceColor(colors.mutedText, 'secondary')} />
                </TouchableOpacity>
                {operationsOpen ? <EducatorHubEducationWorkspace user={user} navigation={navigation} cacheIdentity={`${accessIdentityKey}:${todayDateKey || 'riyadh-today'}`} onTodayCoverageReady={setTodayCoverageTile} /> : null}
              </View>
            </>
          ) : (
            <>
              {spotCenterRoute ? null : <TouchableOpacity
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
                accessibilityLabel="Back to Educator Hub"
              >
                <View style={s.toolBackIcon}><Ionicons name="arrow-back" size={18} color={appearanceColor(colors.navy, 'text')} /></View>
                <View style={s.toolBackCopy}><Text style={s.toolBackKicker}>EDUCATOR HUB</Text><Text style={s.toolBackTitle}>Clinical Assessments</Text></View>
              </TouchableOpacity>}

              <View style={s.spotCenterHead}>
                <View style={s.spotCenterIcon}><Ionicons name="clipboard-outline" size={24} color="#FFFFFF" /></View>
                <View style={{ flex: 1, minWidth: 0 }}><Text style={s.spotCenterKicker}>SPOT CHECK CENTER</Text><Text style={s.spotCenterTitle}>Clinical feedback</Text><Text style={s.spotCenterSub}>Create a Spot Check or follow each orientee's progress.</Text></View>
              </View>
              <View style={s.segment}>
                <TouchableOpacity style={[s.segmentBtn, spotView === 'new' && s.segmentBtnOn]} onPress={() => setSpotView('new')} accessibilityRole="button" accessibilityState={{ selected: spotView === 'new' }}><Ionicons name="add-circle-outline" size={17} color={spotView === 'new' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, spotView === 'new' && s.segmentTextOn]}>New Spot Check</Text></TouchableOpacity>
                {!viewAsPreview && <TouchableOpacity style={[s.segmentBtn, spotView === 'progress' && s.segmentBtnOn]} onPress={() => setSpotView('progress')} accessibilityRole="button" accessibilityState={{ selected: spotView === 'progress' }}><Ionicons name="analytics-outline" size={17} color={spotView === 'progress' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, spotView === 'progress' && s.segmentTextOn]}>Progress</Text></TouchableOpacity>}
              </View>

              {spotView === 'progress' ? <View style={s.section}>
                <SectionHeading title="Spot Check Progress" subtitle="Progress by orientee" icon="analytics-outline" />
                {!!progressError && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color={appearanceColor("#B85247", 'danger')} /><Text style={s.errorText}>{progressError}</Text></View>}
                {progressLoading && !progressTrainees.length ? <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading progress...</Text></View> : progressTrainees.length ? progressTrainees.map((summary) => <SpotProgressCard key={summary.stableKey || summary.directoryId} summary={summary} expanded={expandedDirectoryId === summary.directoryId} history={historyByDirectory[summary.directoryId] || []} loadingHistory={historyLoadingDirectoryId === summary.directoryId} onToggle={() => void toggleProgressTrainee(summary)} onOpenRecord={(item) => navigation.navigate('EducatorSpotCheckDetails', { user, trainee: traineeFromSummary(summary), directoryId: summary.directoryId, spotCheckId: item.id })} />) : <EmptyBox title="No Spot Checks yet" subtitle="New Spot Checks will appear here." />}
              </View> : <>
              <View style={s.section}>
                <SectionHeading
                  title="On Duty Today"
                  subtitle={todayDateKey || 'Today'}
                  icon="today-outline"
                />
                {loading ? (
                  <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading today's orientees...</Text></View>
                ) : onDuty.length ? (
                  onDuty.map((option) => {
                    const resolving = resolvingRosterIdentity === option.rosterIdentity;
                    return (
                      <View key={`${option.rosterIdentity}-${option.shiftCode}`} style={s.onDutyCard}>
                        <TouchableOpacity style={s.onDutyMain} onPress={() => void resolveOnDutyTrainee(option, 'profile')} activeOpacity={0.86} disabled={!!resolvingRosterIdentity} accessibilityRole="button">
                          <View style={s.onDutyIcon}><Ionicons name="person-outline" size={19} color={appearanceColor("#6651C7", 'violet')} /></View>
                          <View style={s.onDutyCopy}>
                            <Text style={s.onDutyName}>{option.displayName || option.rosterIdentity}</Text>
                            <Text style={s.onDutyMeta}>{[option.rosterIdentity, option.activeEvent?.impactKind === 'code_change' ? option.activeEvent.newShiftCode : option.shiftCode, option.dutyContext.shift, option.dutyContext.section || option.dutyContext.unit].filter(Boolean).join(' \u00B7 ')}</Text>
                            {!!option.activeEvent && <View style={[s.traineeEventPill, option.activeEvent.impactKind === 'unavailable' ? s.traineeEventPillDanger : s.traineeEventPillInfo]}><Ionicons name="calendar-outline" size={12} color={option.activeEvent.impactKind === 'unavailable' ? appearanceColor('#B54539', 'danger') : appearanceColor('#6651C7', 'violet')} /><Text style={[s.traineeEventPillText, option.activeEvent.impactKind === 'unavailable' ? s.traineeEventPillTextDanger : s.traineeEventPillTextInfo]}>{option.activeEvent.eventTypeLabel}</Text></View>}
                          </View>
                          {resolving ? <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} /> : <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />}
                        </TouchableOpacity>
                        <TouchableOpacity style={[s.onDutySpot, option.activeEvent?.impactKind === 'unavailable' && s.onDutySpotDisabled]} onPress={() => void resolveOnDutyTrainee(option, 'spot')} activeOpacity={0.86} disabled={!!resolvingRosterIdentity || option.activeEvent?.impactKind === 'unavailable'} accessibilityRole="button" accessibilityLabel={option.activeEvent?.impactKind === 'unavailable' ? `${option.activeEvent.eventTypeLabel} active for ${option.displayName || option.rosterIdentity}` : `Start Spot Check for ${option.displayName || option.rosterIdentity}`}>
                          <Ionicons name={option.activeEvent?.impactKind === 'unavailable' ? 'calendar-outline' : 'clipboard-outline'} size={16} color="#FFFFFF" />
                          <Text style={s.onDutySpotText}>{option.activeEvent?.impactKind === 'unavailable' ? option.activeEvent.eventTypeLabel : 'Spot Check'}</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })
                ) : (
                  <EmptyBox title="No on-duty orientees found" subtitle="Search for an orientee below." />
                )}
              </View>

              <PremiumCard style={s.searchCard}>
                <View style={s.searchHeading}>
                  <View style={s.searchIcon}><Ionicons name="search" size={20} color={appearanceColor("#6651C7", 'violet')} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.searchTitle}>Find orientee</Text>
                    <Text style={s.searchHelper}>Search by orientee name or ID.</Text>
                  </View>
                </View>
                <View style={s.searchRow}>
                  <TextInput
                    value={queryText}
                    onChangeText={setQueryText}
                    placeholder="Name or orientee ID"
                    placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                    style={s.input}
                    autoCapitalize="none"
                    returnKeyType="search"
                    onSubmitEditing={() => void runSearch()}
                    accessibilityLabel="Search orientee"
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

              {!!error && <View style={s.errorCard}><Ionicons name="alert-circle-outline" size={20} color={appearanceColor("#B85247", 'danger')} /><Text style={s.errorText}>{error}</Text></View>}

              {searched && !searching ? (
                <View style={s.section}>
                  <SectionHeading title="Search results" subtitle={results.length ? `${results.length} matching orientee${results.length === 1 ? '' : 's'}` : 'No matching active orientee'} icon="search-outline" />
                  {results.map((trainee) => (
                    <TraineeCard
                      key={trainee.directoryId}
                      trainee={trainee}
                      summary={summaryByDirectory.get(trainee.directoryId) || null}
                      onOpen={() => openTrainee(trainee)}
                      onStart={() => startSpotCheck(trainee)}
                    />
                  ))}
                  {!results.length && <EmptyBox title="No matching orientees" subtitle="Try another name or orientee ID." />}
                </View>
              ) : null}

              <View style={s.section}>
                <SectionHeading title="Recent orientees" subtitle="Previous Spot Checks" icon="people-outline" />
                {loading ? (
                  <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading recent orientee records...</Text></View>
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
                  <EmptyBox title="No Spot Checks yet" subtitle="Search for an active orientee above to create the first Spot Check." />
                )}
              </View>
              </>}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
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
  activityToolCard: { minHeight: 154, borderRadius: 28, backgroundColor: colors.navy, paddingHorizontal: 15, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  activityToolOrbA: { position: 'absolute', width: 178, height: 178, borderRadius: 89, right: -52, top: -82, backgroundColor: 'rgba(115,191,236,0.15)' },
  activityToolOrbB: { position: 'absolute', width: 126, height: 126, borderRadius: 63, left: 72, bottom: -88, backgroundColor: 'rgba(244,116,99,0.12)' },
  activityToolIcon: { width: 58, height: 58, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  activityToolCopy: { flex: 1, minWidth: 0 },
  activityToolTopRow: { minHeight: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  activityToolKicker: { color: '#BFDFF1', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.72 },
  activityToolStatus: { minHeight: 24, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  activityToolStatusText: { color: '#DDEEFF', fontSize: 10.5, lineHeight: 14, fontWeight: '900' },
  activityToolTitle: { color: '#FFFFFF', fontSize: 19, lineHeight: 24, fontWeight: '900', letterSpacing: -0.2, marginTop: 5 },
  activityToolSub: { color: 'rgba(255,255,255,0.72)', fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  activityToolFlow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', rowGap: 5, marginTop: 10 },
  activityToolFlowStep: { minHeight: 22, flexDirection: 'row', alignItems: 'center', gap: 4 },
  activityToolFlowDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7DD3FC' },
  activityToolFlowLine: { width: 13, height: 1, marginHorizontal: 4, backgroundColor: 'rgba(255,255,255,0.22)' },
  activityToolFlowText: { color: 'rgba(255,255,255,0.82)', fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  activityToolArrow: { width: 44, height: 44, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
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
  operationsToggle: { minHeight: 72, borderRadius: 22, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, marginBottom: 11 },
  operationsIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  operationsCopy: { flex: 1, minWidth: 0 }, operationsTitle: { color: colors.text, fontSize: 15, fontWeight: '900' }, operationsMeta: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  spotCenterHead: { minHeight: 116, borderRadius: 26, backgroundColor: colors.navy, padding: 15, marginBottom: 11, flexDirection: 'row', alignItems: 'center', gap: 12 },
  spotCenterIcon: { width: 56, height: 56, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  spotCenterKicker: { color: '#BFDFF1', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }, spotCenterTitle: { color: '#FFFFFF', fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 3 }, spotCenterSub: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  segment: { minHeight: 54, borderRadius: 19, backgroundColor: '#F2EFEA', padding: 5, flexDirection: 'row', gap: 5, marginBottom: 14 }, segmentBtn: { flex: 1, minHeight: 44, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 }, segmentBtnOn: { backgroundColor: colors.navy }, segmentText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, segmentTextOn: { color: '#FFFFFF' },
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
  onDutySpotDisabled: { backgroundColor: '#A85B54' },
  traineeEventPill: { alignSelf: 'flex-start', minHeight: 24, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, marginTop: 5 },
  traineeEventPillDanger: { backgroundColor: '#FFF0EE' }, traineeEventPillInfo: { backgroundColor: '#F0EDFF' },
  traineeEventPillText: { fontSize: 9.5, fontWeight: '900' }, traineeEventPillTextDanger: { color: '#B54539' }, traineeEventPillTextInfo: { color: '#6651C7' },
});
