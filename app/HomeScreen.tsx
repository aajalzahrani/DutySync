import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { RosterItem, toIsoDate, useRoster } from './useRoster';
import { useNotificationCenter } from './notifications/NotificationProvider';
import NotificationPermissionRecoveryCard from './notifications/NotificationPermissionRecoveryCard';
import { useAppSession } from './session/AppSessionContext';
import { colors, shadow } from './theme';
import {
  ActionTile,
  AppHeader,
  EmptyBox,
  SectionTitle,
  StatusBadge,
  roleKey,
  formatHumanDate,
  ui,
} from './DutySyncUI';
import { getDemoRecentRequests, getDemoRequests, isDemoUser } from './demoData';
import { PersonnelFileRecord, loadPersonnelFileForUser } from './personnelFileService';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import {
  resolveHomeRosterLink,
  type HomeOrienteeTrainerSummary,
  type HomeRosterLinkResult,
} from './homeRosterLink';
import { buildOrienteeScheduleTrainerRequest } from './orienteeScheduleTrainer';
import {
  primeOrienteeScheduleTrainer,
  readOrienteeManualAssignmentDocument,
} from './orienteeScheduleTrainerFirestore';
import {
  createBoundedHomeRosterUploadLookup,
  selectTrustedHomeRosterUploadId,
} from './homeRosterUploadPolicy';
import {
  formatEducationalDateTime,
  loadAvailableEducationalSessions,
} from './educationalActivities/educationalActivityService';
import { canSeeEducationalManagementEntry } from './educationalActivities/educationalActivityGovernance';
import { EducationalHomeSummary, EducationalSession } from './educationalActivities/educationalActivityTypes';
import {
  getSwapAutoApprovalSettings,
  type SwapAutoApprovalSettings,
} from './swapDecisionService';
import AdaptiveGrid from './components/AdaptiveGrid';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import ActingSupervisorHomeCard from './actingSupervisor/ActingSupervisorHomeCard';
import { useActingSupervisorAccess } from './actingSupervisor/useActingSupervisorAccess';

const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS = 15 * 1000;

const loadBoundedHomeRosterUploadId = createBoundedHomeRosterUploadLookup({
  readTopLevel: async (rosterType) => {
    const snap = await getDoc(doc(db, 'rosterUploads', rosterType));
    if (!snap.exists()) return null;
    const data: any = snap.data() || {};
    return {
      id: snap.id,
      latestUploadKey: String(data.latestUploadKey || '').trim(),
      uploadKey: String(data.uploadKey || '').trim(),
      uploadedAtMs: Number(data.uploadedAt?.toMillis?.() || Date.parse(data.uploadedAt || '') || 0),
      updatedAtMs: Number(data.updatedAt?.toMillis?.() || Date.parse(data.updatedAt || '') || 0),
    };
  },
});

type RecentRequest = {
  id: string;
  type: string;
  status: string;
  from?: string;
  to?: string;
  createdAt?: any;
};

export default function HomeScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const tabContentBottom = getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true });
  const employeeId = session.viewerEmployeeId || user?.employeeId || user?.employeeIdNormalized || user?.id || '';
  const { loading, items: rosterItems, todayShift, nextShift, nextOff, nextVacation } = useRoster(employeeId, { includePreviousOperationalDay: true });
  const currentRole = roleKey(user?.role);
  const actingSupervisorAccess = useActingSupervisorAccess(
    rosterItems,
    currentRole === 'employee' && !session.isShowcaseActive,
  );
  const showcase = session.isShowcaseActive;
  const showcaseFeatures = session.showcaseConfig?.features;
  const isOrientee = currentRole === 'orientee';
  const isOwner = currentRole === 'owner' && !isDemoUser(user);
  const { unreadCount } = useNotificationCenter();

  const [recentRequests, setRecentRequests] = useState<RecentRequest[]>([]);
  const [requestStats, setRequestStats] = useState({ total: 0, approved: 0, pending: 0, rejected: 0 });
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [loadStatsContext, setLoadStatsContext] = useState<any>(null);
  const [heroTrainees, setHeroTrainees] = useState<Array<{ name: string; code: string }>>([]);
  const [homeRosterLink, setHomeRosterLink] = useState<HomeRosterLinkResult | null>(null);
  const [loadingHomeRosterLink, setLoadingHomeRosterLink] = useState(isOrientee);
  const [personnelFile, setPersonnelFile] = useState<PersonnelFileRecord | null>(null);
  const [personnelFileCardEnabled, setPersonnelFileCardEnabled] = useState(false);
  const [loadingPersonnelFile, setLoadingPersonnelFile] = useState(false);
  const [educationalSummary, setEducationalSummary] = useState<EducationalHomeSummary | null>(null);
  const [educationalHomePreview, setEducationalHomePreview] = useState<EducationalSession[]>([]);
  const [loadingEducationalActivities, setLoadingEducationalActivities] = useState(false);
  const [ownerAutoApproval, setOwnerAutoApproval] = useState<SwapAutoApprovalSettings | null>(null);
  const [loadingOwnerAutoApproval, setLoadingOwnerAutoApproval] = useState(isOwner);
  const [ownerAutoApprovalError, setOwnerAutoApprovalError] = useState('');
  const homeRefreshRef = useRef<{ key: string; startedAt: number; promise: Promise<void> | null } | null>(null);
  const homeRosterLinkRequestRef = useRef(0);
  const homeRosterLinkLoadRef = useRef<{ key: string; startedAt: number; promise: Promise<void> | null } | null>(null);
  const showLoadStatsCard = !showcase && ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const canManageEducation = (!showcase || showcaseFeatures?.education === true) && canSeeEducationalManagementEntry(user?.role);

  useEffect(() => {
    const refreshKey = [
      employeeId,
      isOrientee ? 'orientee' : 'staff',
      showLoadStatsCard ? 'load-stats' : 'basic',
      loading ? 'roster-loading' : 'roster-ready',
      todayShift?.date || '',
      todayShift?.rosterType || '',
      todayShift?.shiftCode || '',
      todayShift?.uploadKey || '',
      nextShift?.uploadKey || '',
    ].join('|');
    const refreshHome = async () => {
      const now = Date.now();
      const current = homeRefreshRef.current;
      if (current?.key === refreshKey && current.promise) return current.promise;
      if (current?.key === refreshKey && now - current.startedAt < HOME_LIFECYCLE_REFRESH_COOLDOWN_MS) return;

      const promise = Promise.all([
        isOrientee || (showcase && showcaseFeatures?.requests !== true) ? Promise.resolve() : loadRecentRequests(false),
        showLoadStatsCard && !loading ? loadLoadStatsContext() : Promise.resolve(),
        showcase ? Promise.resolve() : loadPersonnelFileCard(),
        showcase && showcaseFeatures?.education !== true ? Promise.resolve() : loadEducationalActivitiesCount(false),
        isOwner && session.verificationStatus === 'verified'
          ? loadOwnerAutoApprovalStatus()
          : Promise.resolve(),
      ]).then(() => undefined);
      homeRefreshRef.current = { key: refreshKey, startedAt: now, promise };
      try {
        await promise;
      } finally {
        if (homeRefreshRef.current?.promise === promise) {
          homeRefreshRef.current = { key: refreshKey, startedAt: now, promise: null };
        }
      }
    };
    void refreshHome();
    const unsubscribe = navigation?.addListener?.('focus', () => { void refreshHome(); });
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshHome();
    });
    return () => {
      unsubscribe?.();
      appSub.remove();
    };
  }, [employeeId, navigation, showLoadStatsCard, isOrientee, isOwner, session.verificationStatus, loading, showcase, showcaseFeatures?.education, showcaseFeatures?.requests, todayShift?.date, todayShift?.rosterType, todayShift?.shiftCode, todayShift?.uploadKey, nextShift?.uploadKey]);

  useEffect(() => {
    void loadHomeRosterLink();
  }, [employeeId, isOrientee, todayShift?.date, todayShift?.shiftCode, todayShift?.rosterType, todayShift?.uploadKey, todayShift?.scheduleSortTime]);

  useEffect(() => {
    const refresh = () => { void loadHomeRosterLink(); };
    const unsubscribe = navigation?.addListener?.('focus', refresh);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      homeRosterLinkRequestRef.current += 1;
      unsubscribe?.();
      appSub.remove();
    };
  }, [employeeId, isOrientee, navigation, todayShift?.date, todayShift?.shiftCode, todayShift?.rosterType, todayShift?.uploadKey, todayShift?.scheduleSortTime]);

  async function loadOwnerAutoApprovalStatus() {
    if (!isOwner || session.verificationStatus !== 'verified') {
      setLoadingOwnerAutoApproval(false);
      return;
    }
    try {
      setLoadingOwnerAutoApproval(true);
      setOwnerAutoApprovalError('');
      const settings = await getSwapAutoApprovalSettings();
      setOwnerAutoApproval(settings);
    } catch (error: any) {
      console.log('Home Owner Auto Approval status error:', error);
      setOwnerAutoApprovalError(error?.message || 'Status unavailable');
    } finally {
      setLoadingOwnerAutoApproval(false);
    }
  }

  async function loadLoadStatsContext() {
    const baseGroup = inferHomeLoadGroup(user, todayShift, nextShift);
    const shiftInfo = getHomeShiftInfo('this');
    if (isDemoUser(user)) {
      setLoadStatsContext({
        group: baseGroup,
        isTransferred: false,
        rosterUploadId: 'DEMO-ROSTER-LOCAL',
        date: shiftInfo.date,
        shift: shiftInfo.shift,
      });
      return;
    }
    try {
      const rosterUploadId = selectTrustedHomeRosterUploadId(todayShift, nextShift)
        || await loadBoundedHomeRosterUploadId();
      const snap = await getDoc(doc(db, 'shiftStaffAdjustments', `${shiftInfo.date}_${shiftInfo.shift}`));
      const data: any = snap.exists() ? snap.data() : null;
      const transferredGroup = resolveTransferredLoadGroupForUser(user, data, rosterUploadId);
      setLoadStatsContext({
        group: transferredGroup || baseGroup,
        isTransferred: !!transferredGroup && transferredGroup !== baseGroup,
        rosterUploadId,
        date: shiftInfo.date,
        shift: shiftInfo.shift,
      });
    } catch (error) {
      console.log('Home load stats context error:', error);
      setLoadStatsContext({ group: baseGroup, isTransferred: false, rosterUploadId: '', date: shiftInfo.date, shift: shiftInfo.shift });
    }
  }

  async function loadRecentRequests(force = false) {
    if (!employeeId || isOrientee) return;
    if (isDemoUser(user)) {
      const demoRows = getDemoRecentRequests();
      const allDemoRows = getDemoRequests();
      setRecentRequests(demoRows);
      setRequestStats({
        total: allDemoRows.length,
        approved: allDemoRows.filter((item) => item.status === 'Approved').length,
        pending: allDemoRows.filter((item) => item.status === 'Pending').length,
        rejected: allDemoRows.filter((item) => item.status === 'Rejected').length,
      });
      setLoadingRequests(false);
      return;
    }
    const cacheKey = `dutysync:home-requests:v1:${employeeId}`;
    try {
      const cached = await AsyncStorage.getItem(cacheKey);
      if (cached && !force) {
        const parsed = JSON.parse(cached);
        setRecentRequests(parsed.recentRequests || []);
        setRequestStats(parsed.requestStats || { total: 0, approved: 0, pending: 0, rejected: 0 });
        if (Date.now() - Number(parsed.cachedAt || 0) < 60000) return;
      }

      setLoadingRequests(!cached);
      // Intentionally limited to avoid unnecessary Firebase reads.
      const q = query(collection(db, 'requests'), where('employeeId', '==', employeeId), orderBy('createdAt', 'desc'), limit(12));
      const snap = await getDocs(q);
      const rows = snap.docs.map((docSnap) => {
        const raw = docSnap.data() as any;
        return {
          id: docSnap.id,
          type: String(raw.requestType || raw.type || 'Request'),
          status: String(raw.status || 'Pending'),
          from: String(raw.from || raw.startDate || ''),
          to: String(raw.to || raw.endDate || ''),
          createdAt: raw.createdAt || raw.submittedOn || null,
        };
      });

      const approved = rows.filter((r) => r.status.toLowerCase().includes('approved')).length;
      const pending = rows.filter((r) => r.status.toLowerCase().includes('pending')).length;
      const rejected = rows.filter((r) => r.status.toLowerCase().includes('rejected')).length;
      setRecentRequests(rows.slice(0, 3));
      const nextStats = { total: rows.length, approved, pending, rejected };
      const nextRecent = rows.slice(0, 3);
      setRequestStats(nextStats);
      setRecentRequests(nextRecent);
      await AsyncStorage.setItem(cacheKey, JSON.stringify({ recentRequests: nextRecent, requestStats: nextStats, cachedAt: Date.now() }));
    } catch (error) {
      console.log('Home recent requests error:', error);
      setRecentRequests([]);
      setRequestStats({ total: 0, approved: 0, pending: 0, rejected: 0 });
    } finally {
      setLoadingRequests(false);
    }
  }


  async function loadPersonnelFileCard() {
    if (isOrientee) {
      setPersonnelFileCardEnabled(false);
      setPersonnelFile(null);
      setLoadingPersonnelFile(false);
      return;
    }
    if (!employeeId) return;
    try {
      setLoadingPersonnelFile(true);
      const result = await loadPersonnelFileForUser(user);
      setPersonnelFileCardEnabled(result.settings.enabled || result.settings.employeeHomeCardEnabled);
      setPersonnelFile(result.file);
    } catch (error) {
      console.log('Home personnel file error:', error);
      setPersonnelFileCardEnabled(false);
      setPersonnelFile(null);
    } finally {
      setLoadingPersonnelFile(false);
    }
  }

  async function loadEducationalActivitiesCount(force = false) {
    if (!employeeId) {
      setEducationalSummary(null);
      setEducationalHomePreview([]);
      return;
    }
    try {
      setLoadingEducationalActivities(true);
      const page = await loadAvailableEducationalSessions(user, { home: true, force });
      setEducationalHomePreview(page.sessions);
      setEducationalSummary(page.summary || {
        visibleActivityCount: page.sessions.length,
        hasMoreAvailable: !!page.nextCursor,
        mandatoryActionCount: page.sessions.filter((item) => (
          item.activityType === 'mandatory' && item.registrationMode === 'self_booking'
        )).length,
        selfBookableCount: page.sessions.filter((item) => item.registrationMode === 'self_booking').length,
        managedActivityCount: page.sessions.filter((item) => item.registrationMode !== 'self_booking').length,
        nextBooking: null,
        recommendedTab: 'available',
      });
    } catch (error) {
      console.log('Home educational activities error:', error);
      setEducationalSummary(null);
      setEducationalHomePreview([]);
    } finally {
      setLoadingEducationalActivities(false);
    }
  }

  function loadHomeRosterLink() {
    if (!employeeId || (!isOrientee && (!todayShift?.shiftCode || !todayShift?.rosterType))) {
      homeRosterLinkRequestRef.current += 1;
      setHeroTrainees([]);
      setHomeRosterLink(null);
      setLoadingHomeRosterLink(false);
      return Promise.resolve();
    }
    if (isDemoUser(user)) {
      homeRosterLinkRequestRef.current += 1;
      setHeroTrainees([]);
      setHomeRosterLink(null);
      setLoadingHomeRosterLink(false);
      return Promise.resolve();
    }

    const shiftInfo = getHomeShiftInfo('this');
    const requestKey = [
      employeeId,
      isOrientee ? 'orientee' : 'staff',
      shiftInfo.date,
      shiftInfo.shift,
      todayShift?.shiftCode || '',
      todayShift?.rosterType || '',
      todayShift?.uploadKey || '',
      todayShift?.scheduleSortTime || 0,
    ].join('|');
    const now = Date.now();
    const current = homeRosterLinkLoadRef.current;
    if (current?.key === requestKey && current.promise) return current.promise;
    if (current?.key === requestKey && now - current.startedAt < HOME_LIFECYCLE_REFRESH_COOLDOWN_MS) {
      return Promise.resolve();
    }

    const requestId = ++homeRosterLinkRequestRef.current;
    const operation = (async () => {
      if (isOrientee) setLoadingHomeRosterLink(true);
      const rosterTypes = ['cc', 'gc', 'admin', 'ambulatory'];
      const snaps = await Promise.all(
        rosterTypes.map((rosterType) =>
          getDoc(doc(db, 'rosterDailyCoverage', `${shiftInfo.date}_${rosterType}`))),
      );
      if (requestId !== homeRosterLinkRequestRef.current) return;

      const coverageDocuments = snaps
        .filter((snap) => snap.exists())
        .map((snap) => ({ id: snap.id, ...(snap.data() as any) }));
      const baseInput = {
        employeeId,
        employeeName: user?.fullName || user?.employeeName || user?.name,
        isOrientee,
        todayShift,
        date: shiftInfo.date,
        selectedShift: shiftInfo.shift,
        coverageDocuments,
      };
      const preliminary = resolveHomeRosterLink(baseInput);
      let manualAssignments: any[] = [];
      if (isOrientee && preliminary.displayShift && preliminary.orienteeEntry) {
        const manualRequest = buildOrienteeScheduleTrainerRequest({
          employeeId,
          isOrientee: true,
          item: preliminary.displayShift,
        });
        if (manualRequest) {
          const manualAssignment = await readOrienteeManualAssignmentDocument(
            manualRequest.manualDocumentId,
          ).catch(() => null);
          if (requestId !== homeRosterLinkRequestRef.current) return;
          if (manualAssignment) manualAssignments = [manualAssignment];
        }
      }
      const resolved = manualAssignments.length
        ? resolveHomeRosterLink({ ...baseInput, manualAssignments })
        : preliminary;
      setHomeRosterLink(resolved);
      if (isOrientee && resolved.displayShift && resolved.trainer) {
        primeOrienteeScheduleTrainer({
          employeeId,
          isOrientee: true,
          item: resolved.displayShift,
        }, resolved.trainer);
      }
      setHeroTrainees(
        resolved.trainees
          .slice()
          .sort((left, right) => left.name.localeCompare(right.name, 'en')),
      );
    })();
    const promise = operation
      .catch((error) => {
        console.log('Home hero trainee load error:', error);
        if (requestId === homeRosterLinkRequestRef.current) {
          setHeroTrainees([]);
          setHomeRosterLink(null);
        }
      })
      .finally(() => {
        if (requestId === homeRosterLinkRequestRef.current) setLoadingHomeRosterLink(false);
        if (homeRosterLinkLoadRef.current?.promise === promise) {
          homeRosterLinkLoadRef.current = { key: requestKey, startedAt: now, promise: null };
        }
      });
    homeRosterLinkLoadRef.current = { key: requestKey, startedAt: now, promise };
    return promise;
  }

  const nearestOffLeave = useMemo(() => chooseNearestOffLeave(nextVacation, nextOff), [nextVacation, nextOff]);
  const displayedTodayShift = homeRosterLink?.displayShift || todayShift;

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={[ui.scroll, { paddingBottom: tabContentBottom }]} showsVerticalScrollIndicator={false}>
        <AppHeader
          title={greeting()}
          subtitle={`${user?.fullName || 'Employee'}  ${formatRole(user?.role)}`}
          user={user}
          unreadCount={unreadCount}
          onBell={() => navigation.navigate('Alerts', { user })}
        />

        {!showcase && <NotificationPermissionRecoveryCard shiftCode={displayedTodayShift?.shiftCode || ''} />}

        {isOwner && (
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => navigation.navigate('SwapApprovals', { user })}
            style={[
              s.ownerControlCard,
              ownerAutoApproval?.autoApprovalEnabled === true && s.ownerControlCardOn,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Open Swap Auto Approval owner control"
          >
            <View style={s.ownerControlIcon}>
              <Ionicons name="flash-outline" size={24} color={colors.coral} />
            </View>
            <View style={s.ownerControlCopy}>
              <Text style={s.ownerControlKicker}>OWNER CONTROL</Text>
              <Text style={s.ownerControlTitle}>Swap Auto Approval</Text>
              <Text style={s.ownerControlSub}>
                {ownerAutoApprovalError
                  ? 'Status unavailable - open the control to retry'
                  : 'Smart Swaps only - 12-hour cutoff'}
              </Text>
            </View>
            <View style={s.ownerControlTrailing}>
              <View style={[
                s.ownerControlStatus,
                ownerAutoApproval?.autoApprovalEnabled === true
                  ? s.ownerControlStatusOn
                  : s.ownerControlStatusOff,
              ]}>
                {loadingOwnerAutoApproval ? (
                  <ActivityIndicator size="small" color={colors.coral} />
                ) : (
                  <Text style={[
                    s.ownerControlStatusText,
                    ownerAutoApproval?.autoApprovalEnabled === true && s.ownerControlStatusTextOn,
                  ]}>
                    {ownerAutoApproval?.autoApprovalEnabled === true ? 'ON' : 'OFF'}
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
            </View>
          </TouchableOpacity>
        )}

        {loading || (isOrientee && loadingHomeRosterLink) ? (
          <View style={s.loader}><ActivityIndicator color={colors.coral} /></View>
        ) : (
          <>
            {!!actingSupervisorAccess && (
              <ActingSupervisorHomeCard
                access={actingSupervisorAccess}
                onPress={() => navigation.navigate('Dashboard', { user, actingSupervisor: true })}
              />
            )}

            <TodayShiftCard
              item={displayedTodayShift}
              trainees={heroTrainees}
              orienteeArea={homeRosterLink?.orienteeArea}
              orienteeTrainer={homeRosterLink?.trainer}
            />

            <AdaptiveGrid minItemWidth={146} maxColumns={2} gap={12} style={s.grid2} testID="home-shift-grid">
              <MiniShiftCard title="Next Duty" item={nextShift} empty="No upcoming shift" tone="purple" />
              <MiniShiftCard title="Nearest Off/Leave" item={nearestOffLeave} empty="No upcoming off or leave" tone="sage" />
            </AdaptiveGrid>

            <AdaptiveGrid minItemWidth={150} maxColumns={2} gap={12} style={s.homeCardGrid} testID="home-action-grid">
              {!showcase && !isOrientee && personnelFileCardEnabled && (
                <PersonnelFileHomeCard
                  loading={loadingPersonnelFile}
                  file={personnelFile}
                  onPress={() => navigation.navigate('PersonnelFile', { user })}
                />
              )}

              {(!showcase || showcaseFeatures?.schedule === true) && (
                <ActionTile
                  icon="calendar-outline"
                  title="Schedule Calendar"
                  subtitle="Monthly shift view"
                  tone="blue"
                  onPress={() => navigation.navigate('Calendar', { user })}
                />
              )}

              {showLoadStatsCard && (
                <TouchableOpacity activeOpacity={0.88} onPress={() => navigation.navigate('LoadStats', {
                    user,
                    group: loadStatsContext?.group,
                    initialGroup: loadStatsContext?.group,
                    rosterUploadId: loadStatsContext?.rosterUploadId,
                    date: loadStatsContext?.date,
                    shift: loadStatsContext?.shift,
                    displayLabel: loadStatsContext ? `${String(loadStatsContext.group || '').toUpperCase()} ${loadStatsContext.shift === 'NIGHT' ? 'Night' : 'Day'} Shift` : '',
                  })} style={s.managementTile}>
                    <View style={s.loadStatsIcon}><Ionicons name="stats-chart-outline" size={22} color={colors.coral} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.loadStatsTitle}>Load Stats</Text>
                      <Text style={s.loadStatsSub}>{!loadStatsContext ? 'Loading schedule details...' : loadStatsContext?.isTransferred ? 'Loading schedule details...' : 'Record hours · No patients · Closed'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.mutedText} />
                </TouchableOpacity>
              )}
              {!showcase && (
                <ActionTile
                  icon="barcode-outline"
                  title="Respiratory Equipment"
                  subtitle="Scan, search and update device location"
                  tone="sage"
                  onPress={() => navigation.navigate('RespiratoryEquipment', { user })}
                />
              )}

              {(!showcase || showcaseFeatures?.education === true) && (
                <EducationalHomeCard
                  loading={loadingEducationalActivities}
                  summary={educationalSummary}
                  canManage={canManageEducation}
                  onOpen={() => navigation.navigate('EducationalActivities', {
                    user,
                    initialTab: educationalSummary?.recommendedTab || 'available',
                    fromHome: true,
                    prefetchBookings: true,
                    availablePreview: educationalHomePreview,
                    bookingPreview: educationalSummary?.nextBooking || null,
                  })}
                  onManage={() => navigation.navigate('EducationalActivityManagement', { user })}
                />
              )}

            </AdaptiveGrid>
            {unreadCount > 0 && (
              <>
                <SectionTitle title="Important Alerts" action="View All" onPress={() => navigation.navigate('Alerts', { user })} />
                <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate('Alerts', { user })}>
                  <View style={s.alertCard}>
                    <View style={s.alertIcon}><Ionicons name="notifications-outline" size={22} color={colors.purple} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.alertTitle}>You have important updates</Text>
                      <Text style={s.alertSub}>{unreadCount} unread alert{unreadCount > 1 ? 's' : ''}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                  </View>
                </TouchableOpacity>
              </>
            )}

            {!isOrientee && (!showcase || showcaseFeatures?.requests === true) && (
              <>
                <SectionTitle title="Recent Requests" action="View All" onPress={() => navigation.navigate('RequestsTab', { user })} />
                {loadingRequests ? (
                  <View style={s.loaderSmall}><ActivityIndicator color={colors.coral} /></View>
                ) : recentRequests.length ? (
                  <View style={s.listCard}>
                    {recentRequests.map((item) => (
                      <RequestRow key={item.id} item={item} />
                    ))}
                  </View>
                ) : (
                  <EmptyBox title="No recent requests" subtitle="Your latest requests will appear here." />
                )}
              </>
            )}

            
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}


function PersonnelFileHomeCard({ loading, file, onPress }: { loading: boolean; file: PersonnelFileRecord | null; onPress: () => void }) {
  const summary = file?.summary || {};
  const actionNeeded = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0 || Number(summary.blockingIssues || 0) > 0;
  const title = actionNeeded ? 'Action needed' : file ? 'File looks good' : 'Pending sync';
  const subtitle = file
    ? `${Number(summary.active || 0)} Active • ${Number(summary.nearlyExpired || 0)} Expiring • ${Number(summary.expired || 0)} Expired`
    : 'Your file will appear after sync';
  return (
    <TouchableOpacity activeOpacity={0.88} onPress={onPress}>
      <View style={[s.personnelCard, actionNeeded && s.personnelCardAlert]}>
        <View style={[s.personnelIcon, actionNeeded && s.personnelIconAlert]}>
          <Ionicons name="folder-open-outline" size={23} color={actionNeeded ? colors.red : colors.sage} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.personnelTitle}>Personnel File</Text>
          <Text style={s.personnelSub}>{loading ? 'Checking personnel file...' : subtitle}</Text>
          <Text style={[s.personnelState, actionNeeded && { color: colors.red }]}>{title}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
      </View>
    </TouchableOpacity>
  );
}

function EducationalHomeCard({
  loading,
  summary,
  canManage,
  onOpen,
  onManage,
}: {
  loading: boolean;
  summary: EducationalHomeSummary | null;
  canManage: boolean;
  onOpen: () => void;
  onManage: () => void;
}) {
  const hasMandatoryAction = Number(summary?.mandatoryActionCount || 0) > 0;
  const hasSelfBookable = Number(summary?.selfBookableCount || 0) > 0;
  const hasManaged = Number(summary?.managedActivityCount || 0) > 0;
  const nextBooking = summary?.nextBooking || null;
  const moreAvailableDetail = summary?.hasMoreAvailable ? ' More activities are available in the hub.' : '';
  let kicker = 'LEARNING HUB';
  let headline = 'No upcoming activities';
  let detail = 'New learning opportunities will appear here.';
  let icon: any = 'school-outline';
  let badge = 'ALL CLEAR';
  if (loading && !summary) {
    kicker = 'LEARNING HUB';
    headline = 'Checking your learning plan';
    detail = 'Syncing upcoming activities and registrations.';
    badge = 'SYNCING';
  } else if (!summary) {
    headline = 'Activities temporarily unavailable';
    detail = 'Open the hub to retry without losing your place.';
    icon = 'cloud-offline-outline';
    badge = 'RETRY';
  } else if (hasMandatoryAction) {
    kicker = 'ACTION REQUIRED';
    headline = `${summary.mandatoryActionCount} mandatory ${summary.mandatoryActionCount === 1 ? 'activity' : 'activities'}`;
    detail = `Choose a session and complete your registration.${moreAvailableDetail}`;
    icon = 'alert-circle-outline';
    badge = 'REGISTER';
  } else if (hasSelfBookable) {
    kicker = 'AVAILABLE NOW';
    headline = `${summary.selfBookableCount} learning ${summary.selfBookableCount === 1 ? 'opportunity' : 'opportunities'}`;
    detail = `Explore sessions selected for your target group.${moreAvailableDetail}`;
    icon = 'sparkles-outline';
    badge = 'EXPLORE';
  } else if (nextBooking) {
    kicker = 'UP NEXT';
    headline = nextBooking.activityTitle || 'Upcoming educational session';
    detail = formatEducationalDateTime(nextBooking.startsAt);
    icon = 'time-outline';
    badge = 'BOOKED';
  } else if (hasManaged) {
    kicker = 'MANAGED ENROLLMENT';
    headline = `${summary.managedActivityCount} managed ${summary.managedActivityCount === 1 ? 'activity' : 'activities'}`;
    detail = 'Enrollment is handled automatically or by the organizer.';
    icon = 'shield-checkmark-outline';
    badge = 'MANAGED';
  }

  return (
    <View style={s.educationCardShell}>
      <LinearGradient
        colors={hasMandatoryAction
          ? ['#281454', '#5C2BA8', '#8B3E8C']
          : ['#071B38', '#173E74', '#5A4FC4']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View style={s.educationOrbLarge} />
      <View style={s.educationOrbSmall} />
      <TouchableOpacity style={s.educationCardMain} onPress={onOpen} activeOpacity={0.88}>
        <View style={s.educationCardTopRow}>
          <View style={s.educationCardIcon}>
            {loading && !summary
              ? <ActivityIndicator size="small" color="#FFFFFF" />
              : <Ionicons name={icon} size={21} color="#FFFFFF" />}
          </View>
          <View style={s.educationCardBadge}>
            <Text style={s.educationCardBadgeText}>{badge}</Text>
          </View>
        </View>
        <Text style={s.educationCardKicker}>{kicker}</Text>
        <Text style={s.educationCardHeadline} numberOfLines={2}>{headline}</Text>
        <Text style={s.educationCardDetail} numberOfLines={2}>{detail}</Text>
      </TouchableOpacity>
      <View style={s.educationCardFooter}>
        <TouchableOpacity style={s.educationCardPrimaryAction} onPress={onOpen} activeOpacity={0.85}>
          <Text style={s.educationCardPrimaryText}>Open Hub</Text>
          <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
        </TouchableOpacity>
        {canManage && (
          <TouchableOpacity style={s.educationCardManageAction} onPress={onManage} activeOpacity={0.85}>
            <Ionicons name="construct-outline" size={15} color="#FFFFFF" />
            <Text style={s.educationCardManageText}>Manage</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function inferHomeLoadGroup(user: any, todayShift?: RosterItem | null, nextShift?: RosterItem | null) {
  const raw = [todayShift?.rosterType, nextShift?.rosterType, user?.loadStatsArea, user?.coverageArea, user?.area, user?.rosterType, user?.department, user?.unit, user?.roleScope]
    .map((v) => String(v || '').toLowerCase())
    .join(' ');
  if (/\bgc\b|general/.test(raw)) return 'gc';
  return 'cc';
}

function getHomeShiftInfo(period: 'this' | 'next') {
  const context = buildDashboardTimeContext(new Date());
  const slot = period === 'next' ? context.nextSlot : context.currentSlot;
  return {
    date: slot.dateKey,
    shift: slot.shift.toUpperCase() as 'DAY' | 'NIGHT',
  };
}

function resolveTransferredLoadGroupForUser(user: any, adjustment: any, rosterUploadId: string) {
  if (!adjustment) return null;
  if (rosterUploadId && String(adjustment?.rosterUploadId || '') !== String(rosterUploadId)) return null;
  const userKeys = buildUserAdjustmentKeys(user);
  const transfers = adjustment?.transfers || {};
  for (const [key, value] of Object.entries(transfers) as any) {
    const transferKeys = buildUserAdjustmentKeys({ ...value, key });
    const matches = userKeys.some((item) => item && (transferKeys.includes(item) || String(key) === item));
    if (!matches) continue;
    const toGroup = String(value?.toGroup || '').toLowerCase();
    if (toGroup === 'cc' || toGroup === 'gc') return toGroup;
  }
  return null;
}

function buildUserAdjustmentKeys(value: any) {
  const id = String(value?.employeeIdNormalized || value?.employeeId || value?.id || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
  const email = String(value?.email || '').trim().toLowerCase();
  const name = String(value?.employeeName || value?.fullName || value?.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const rawKey = String(value?.key || '').trim().toLowerCase();
  return [id, email, name, rawKey].filter(Boolean);
}

function TodayShiftCard({
  item,
  trainees,
  orienteeArea,
  orienteeTrainer,
}: {
  item: RosterItem | null;
  trainees?: Array<{ name: string; code: string }>;
  orienteeArea?: string;
  orienteeTrainer?: HomeOrienteeTrainerSummary | null;
}) {
  const code = item?.shiftCode?.trim() || 'OFF';
  const label = item?.shiftLabel || 'Off Duty';
  const time = item?.startTime && item?.endTime ? `${item.startTime} - ${item.endTime}` : item?.shiftType === 'VACATION' ? 'Approved leave' : 'No shift today';
  const source = item?.rosterSource || (item?.sourceFile ? item.sourceFile.replace(/\.xlsx?$/i, '') : 'Schedule');
  const status = item?.shiftType === 'OFF' || !item ? 'Rest day' : item?.shiftType === 'VACATION' ? 'Leave day' : 'Working day';
  const icon = item?.shiftType === 'NIGHT_SHIFT' ? 'moon' : item?.shiftType === 'VACATION' ? 'leaf' : item?.shiftType === 'OFF' || !item ? 'home' : 'sunny';
  const trainerNames = Array.isArray(trainees) ? trainees : [];

  return (
    <LinearGradient colors={[colors.navy, colors.navy2, '#06172D']} style={s.heroCard}>
      <View style={s.heroPattern} />
      <View style={s.heroRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.heroKicker}>Today's Shift</Text>
          <Text style={s.heroTitle}>{label}</Text>
          <View style={s.codePill}><Text style={s.codeText}>Code: {code}</Text></View>
          <Text style={s.sourceText}>Source: {source}</Text>
          {item?.isOrientee ? (
            <View style={s.heroTraineeBox}>
              <Ionicons name="person-outline" size={15} color="#BFE4FF" />
              <View style={s.heroRosterDetails}>
                {!!orienteeArea && (
                  <Text style={s.heroTraineeText}>Area: {formatHomeRosterArea(orienteeArea)}</Text>
                )}
                <Text style={s.heroTraineeText}>
                  {orienteeTrainer?.name
                    ? `Trainer: ${orienteeTrainer.name} (${orienteeTrainer.code || orienteeTrainer.expectedCode})`
                    : orienteeTrainer?.status === 'not_found'
                      ? `Trainer: Not found${orienteeTrainer.expectedCode ? ` (${orienteeTrainer.expectedCode})` : ''}`
                      : 'Trainer: Not assigned'}
                </Text>
              </View>
            </View>
          ) : null}
          {trainerNames.length ? (
            <View style={s.heroTraineeBox}>
              <Ionicons name="school-outline" size={15} color="#BFE4FF" />
              <Text style={s.heroTraineeText} numberOfLines={2}>
                {trainerNames.length === 1
                  ? `Trainee: ${trainerNames[0].name} (${trainerNames[0].code})`
                  : `Trainees: ${trainerNames.map((entry) => `${entry.name} (${entry.code})`).join(', ')}`}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={s.shiftIcon}><Ionicons name={icon as any} size={34} color="#FFD577" /></View>
      </View>
      <View style={s.heroBottom}>
        <View>
          <Text style={s.heroTime}>{time}</Text>
          <Text style={s.heroDate}>{item?.date ? formatHumanDate(item.date, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }) : formatHumanDate(new Date(), { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
        </View>
        <View style={s.heroStatus}><Text style={s.heroStatusText}>{status}</Text></View>
      </View>
    </LinearGradient>
  );
}

function formatHomeRosterArea(value: string) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'cc') return 'Critical Care';
  if (area === 'gc') return 'General Care';
  if (area === 'er') return 'Emergency';
  if (area === 'education') return 'Education';
  if (area === 'ambulatory') return 'Ambulatory';
  if (area === 'admin') return 'Admin';
  return area ? area.toUpperCase() : '';
}

function MiniShiftCard({ title, item, empty, tone }: { title: string; item: RosterItem | null; empty: string; tone: 'purple' | 'sage' }) {
  const isSage = tone === 'sage';
  return (
    <View style={s.miniCard}>
      <View style={s.miniHead}>
        <Text style={[s.miniTitle, { color: isSage ? colors.sage : colors.purple }]}>{title}</Text>
        <View style={[s.miniIcon, { backgroundColor: isSage ? colors.sageSoft : colors.purpleSoft }]}>
          <Ionicons name={isSage ? 'leaf-outline' : 'calendar-outline'} size={20} color={isSage ? colors.sage : colors.purple} />
        </View>
      </View>
      {item ? (
        <>
          <Text style={s.miniCode}>{item.shiftCode || 'OFF'}</Text>
          <Text numberOfLines={2} style={s.miniLabel}>{item.shiftLabel}</Text>
          <Text style={s.miniSub}>{formatHumanDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
          {!!item.startTime && !!item.endTime && <Text style={s.miniSub}>{item.startTime} - {item.endTime}</Text>}
        </>
      ) : (
        <Text style={s.miniEmpty}>{empty}</Text>
      )}
    </View>
  );
}

function RequestRow({ item }: { item: RecentRequest }) {
  const type = normalizeRequestType(item.type);
  const period = [item.from, item.to].filter(Boolean).join('  ');
  const icon = type.includes('Swap') ? 'swap-horizontal-outline' : type.includes('OFF') ? 'leaf-outline' : 'airplane-outline';
  const tone = type.includes('Swap') ? colors.purpleSoft : type.includes('OFF') ? colors.blueSoft : colors.sageSoft;
  const fg = type.includes('Swap') ? colors.purple : type.includes('OFF') ? colors.blue : colors.sage;
  return (
    <View style={s.requestRow}>
      <View style={[s.requestIcon, { backgroundColor: tone }]}><Ionicons name={icon as any} size={20} color={fg} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.requestTitle}>{type}</Text>
        <Text style={s.requestSub}>{period || formatHumanDate(item.createdAt)}</Text>
      </View>
      <StatusBadge status={item.status} />
    </View>
  );
}

function SummaryItem({ value, label }: { value: number; label: string }) {
  return (
    <View style={s.summaryItem}>
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatRole(role?: string) {
  const value = String(role || 'employee').replace(/[_-]+/g, ' ');
  return value.replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeRequestType(type: string) {
  const value = String(type || '').toLowerCase();
  if (value.includes('swap')) return 'Shift Swap Request';
  if (value.includes('off')) return 'Days OFF Request';
  if (value.includes('vacation') || value.includes('annual') || value.includes('eid')) return 'Vacation Request';
  return 'Request';
}

function chooseNearestOffLeave(nextVacation?: RosterItem | null, nextOff?: RosterItem | null) {
  if (!nextVacation) return nextOff || null;
  if (!nextOff) return nextVacation;
  const vacationDate = String(nextVacation.date || '');
  const offDate = String(nextOff.date || '');
  if (!vacationDate) return nextOff;
  if (!offDate) return nextVacation;
  if (vacationDate === offDate) return nextVacation;
  return vacationDate < offDate ? nextVacation : nextOff;
}

const s = StyleSheet.create({
  ownerControlCard: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: '#FFD8D2', padding: 16, marginBottom: 14, ...shadow.soft },
  ownerControlCardOn: { borderColor: '#A6DEC2', backgroundColor: '#F7FCF9' },
  ownerControlIcon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  ownerControlCopy: { flex: 1, minWidth: 0 },
  ownerControlKicker: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 1.1 },
  ownerControlTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 2 },
  ownerControlSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 },
  ownerControlTrailing: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  ownerControlStatus: { minWidth: 46, height: 30, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  ownerControlStatusOff: { backgroundColor: colors.redSoft },
  ownerControlStatusOn: { backgroundColor: colors.sageSoft },
  ownerControlStatusText: { color: colors.red, fontSize: 12, fontWeight: '900' },
  ownerControlStatusTextOn: { color: colors.sage },
  loader: { paddingVertical: 80 },
  loaderSmall: { paddingVertical: 22 },
  grid2: { marginBottom: 2 },
  homeCardGrid: { marginBottom: 10 },
  educationCardShell: { minHeight: 210, borderRadius: 26, overflow: 'hidden', ...shadow.soft },
  educationCardMain: { flex: 1, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, minHeight: 160 },
  educationCardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  educationCardIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  educationCardBadge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)' },
  educationCardBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  educationCardKicker: { color: 'rgba(255,255,255,0.68)', fontSize: 10, fontWeight: '900', letterSpacing: 1.05, marginTop: 14 },
  educationCardHeadline: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: -0.35, lineHeight: 22, marginTop: 4 },
  educationCardDetail: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 6 },
  educationCardFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  educationCardPrimaryAction: { flex: 1, minHeight: 36, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  educationCardPrimaryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  educationCardManageAction: { minHeight: 36, borderRadius: 13, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  educationCardManageText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  educationOrbLarge: { position: 'absolute', width: 150, height: 150, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', right: -52, top: -48 },
  educationOrbSmall: { position: 'absolute', width: 74, height: 74, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.05)', left: -18, bottom: 18 },
  actionsRow: { flexDirection: 'row', gap: 14, marginBottom: 10 },
  heroCard: { borderRadius: 28, padding: 22, marginBottom: 15, overflow: 'hidden', ...shadow.soft },
  heroPattern: { ...StyleSheet.absoluteFillObject, opacity: 0.12, backgroundColor: 'transparent' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroKicker: { color: 'rgba(255,255,255,0.66)', fontWeight: '900', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8 },
  heroTitle: { color: '#fff', fontSize: 29, fontWeight: '900', letterSpacing: -1, marginTop: 5, lineHeight: 34, flexShrink: 1 },
  shiftIcon: { width: 72, height: 72, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  codePill: { alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,111,97,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  codeText: { color: '#FFD2C9', fontWeight: '900', fontSize: 12 },
  sourceText: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '800', marginTop: 7, lineHeight: 17, flexShrink: 1 },
  heroTraineeBox: {
    marginTop: 10,
    alignSelf: 'flex-start',
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: 'rgba(84,145,214,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(191,228,255,0.18)',
  },
  heroTraineeText: { color: '#D8EEFF', fontSize: 11, fontWeight: '800', lineHeight: 15, flexShrink: 1 },
  heroRosterDetails: { flexShrink: 1, gap: 2 },
  heroBottom: { marginTop: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  heroTime: { color: '#fff', fontSize: 24, fontWeight: '900' },
  heroDate: { color: 'rgba(255,255,255,0.68)', fontSize: 13, fontWeight: '700', marginTop: 5 },
  heroStatus: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(60,155,115,0.20)', borderWidth: 1, borderColor: 'rgba(191,242,215,0.18)' },
  heroStatusText: { color: '#BFF2D7', fontSize: 12, fontWeight: '900' },
  miniCard: { flex: 1, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 15, marginBottom: 10, minHeight: 132, ...shadow.soft },
  miniHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  miniTitle: { fontSize: 15, fontWeight: '900', flex: 1 },
  miniIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  miniCode: { color: colors.text, fontSize: 27, fontWeight: '900', marginTop: 12 },
  miniLabel: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2 },
  miniSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  miniEmpty: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 14, lineHeight: 18 },

  personnelCard: { flex: 1, minHeight: 136, backgroundColor: '#fff', borderRadius: 24, padding: 15, marginBottom: 0, borderWidth: 1, borderColor: colors.border, gap: 10, ...shadow.soft },
  personnelCardAlert: { borderColor: '#FFD4D1' },
  personnelIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.sageSoft, alignItems: 'center', justifyContent: 'center' },
  personnelIconAlert: { backgroundColor: colors.redSoft },
  personnelTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  personnelSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  personnelState: { color: colors.sage, fontSize: 12, fontWeight: '900', marginTop: 4 },
  loadStatsCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 16, marginBottom: 12, ...shadow.soft },
  managementTile: { flex: 1, minHeight: 136, gap: 10, backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 15, ...shadow.soft },
  loadStatsIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  loadStatsTitle: { color: colors.text, fontSize: 15, fontWeight: '900', lineHeight: 19 },
  loadStatsSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3, lineHeight: 16 },
  alertCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 16, marginBottom: 10, ...shadow.soft },
  alertIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  alertTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  alertSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 3 },
  listCard: { backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 26, paddingHorizontal: 16, marginBottom: 16, ...shadow.soft },
  requestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  requestIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  requestTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  requestSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  summaryCard: { borderRadius: 24, backgroundColor: colors.navy, paddingVertical: 18, paddingHorizontal: 10, flexDirection: 'row', marginBottom: 10, ...shadow.soft },
  summaryItem: { flex: 1, alignItems: 'center', borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.10)' },
  summaryValue: { color: '#fff', fontSize: 24, fontWeight: '900' },
  summaryLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '800', marginTop: 4 },
});
