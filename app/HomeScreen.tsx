import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { usePremiumAppearance } from './appearance/PremiumAppearanceContext';
import { resolvePremiumCardTone, resolvePremiumStatusTone } from './appearance/premiumCardTones';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { httpsCallable } from './viewAs/guardedFunctions';

import { db, cloudFunctions } from './firebaseConfig';
import { buildEmployeeScheduleTimeline, RosterItem, toIsoDate, useRoster } from './useRoster';
import {
  getMillisecondsUntilNextHomeBoundary,
  resolveHomeRosterSlot,
  resolveHomeTodaySnapshot,
} from './home/homeTodayClock';
import { useNotificationCenter } from './notifications/NotificationProvider';
import NotificationPermissionRecoveryCard from './notifications/NotificationPermissionRecoveryCard';
import { useAppSession } from './session/AppSessionContext';
import { colors, shadow } from './theme';
import {
  EmptyBox,
  getInitials,
  roleKey,
  formatHumanDate,
  useDutySyncUI,
} from './DutySyncUI';
import { getDemoRecentRequests, getDemoRequests, isDemoUser } from './demoData';
import { PersonnelFileRecord, loadPersonnelFileForUser } from './personnelFileService';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import {
  resolveHomeRosterLink,
  normalizeHomeRosterEmployeeId,
  type HomeOrienteeTrainerSummary,
  type HomeRosterLinkResult,
} from './homeRosterLink';
import { buildOrienteeScheduleTrainerRequest } from './orienteeScheduleTrainer';
import { linkedOrienteeDisplayCode } from './orienteeUtils';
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
import { EducationalHomeSummary, EducationalSession } from './educationalActivities/educationalActivityTypes';
import {
  getSwapAutoApprovalSettings,
  type SwapAutoApprovalSettings,
} from './swapDecisionService';
import AdaptiveGrid from './components/AdaptiveGrid';
import { getTabScreenContentBottomPadding } from './layout/responsiveLayout';
import ActingSupervisorHomeCard from './actingSupervisor/ActingSupervisorHomeCard';
import { useActingSupervisorAccess } from './actingSupervisor/useActingSupervisorAccess';
import { HomeEducationLearningGraphic, HomeInstrumentGraphic, HomeShiftRhythmGraphic } from './home/HomePremiumVisuals';
import TimeBalanceEntryCard from './timeBalance/TimeBalanceEntryCard';
import { EducatorHubHomeCard, canUseEducatorHubFromHomeContext } from './educatorHub/EducatorHubHomeCard';
import {
  loadTraineeEventHome,
  isRiyadhWeekendDateKey,
  resolveVerifiedEducatorWeekendAccess,
  verifyEducatorHubAccess,
} from './educatorHub/educatorHubService';
import type { TraineeEventHomeData } from './educatorHub/educatorHubTypes';
import MyEvaluationsHomeCard from './educatorHub/MyEvaluationsHomeCard';
import DailyClinicalProgressHomeCard from './dailyClinicalProgress/DailyClinicalProgressHomeCard';
import TraineeReviewsHomeCard from './educatorHub/TraineeReviewsHomeCard';
import TraineeAttendanceHomeCard from './traineeAttendance/TraineeAttendanceHomeCard';
import { getViewAsRuntimeState, isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { scheduleChangeAffectsEmployee, subscribeToScheduleChanges } from './scheduleChangeSignal';
import OwnerExcellenceEntry from './excellence/OwnerExcellenceEntry';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import {readManpowerDirectChoices} from './manpower/manpowerOperationalService';

const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS = 15 * 1000;
const EDUCATOR_WEEKEND_PROOF_TTL_MS = 60 * 1000;

const loadBoundedHomeRosterUploadId = createBoundedHomeRosterUploadLookup({
  readTopLevel: async (rosterType) => {
    const reads = await openScheduleReadForCurrentMode(db);
    const snap = await reads.readDocument('rosterUploads', rosterType);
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
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const tabContentBottom = getTabScreenContentBottomPadding({ bottomInset: insets.bottom, includesBottomSafeArea: true });
  const employeeId = session.viewerEmployeeId || user?.employeeId || user?.employeeIdNormalized || user?.id || '';
  const { loading, items: rosterItems, todayShift, nextShift } = useRoster(employeeId, { includePreviousOperationalDay: true });
  const [homeClockNow, setHomeClockNow] = useState(() => new Date());
  const homeTimeline = useMemo(() => buildEmployeeScheduleTimeline(rosterItems), [rosterItems]);
  const homeTodaySnapshot = useMemo(
    () => resolveHomeTodaySnapshot(homeTimeline, homeClockNow),
    [homeTimeline, homeClockNow],
  );
  const homeTodayShift = homeTodaySnapshot.todayShift;
  const currentRole = roleKey(user?.role);
  const actingSupervisorAccess = useActingSupervisorAccess(
    rosterItems,
    currentRole === 'employee' && !session.isShowcaseActive,
  );
  const showcase = session.isShowcaseActive;
  const showcaseFeatures = session.showcaseConfig?.features;
  const isOrientee = currentRole === 'orientee';
  const homeRosterOrienteeMode = isOrientee || !!homeTodayShift?.isOrientee;
  const isOwner = currentRole === 'owner' && !isDemoUser(user);
  const { unreadCount } = useNotificationCenter();
  const rosterEducatorHubAccess = useMemo(
    () => canUseEducatorHubFromHomeContext({
      user,
      employeeId,
      role: currentRole,
      rosterItems,
      now: homeClockNow,
    }),
    [currentRole, employeeId, homeClockNow, rosterItems],
  );
  const educatorDateKey = buildDashboardTimeContext(homeClockNow).riyadhCalendarDateKey;
  const weekendVerificationKey = [session.authUid, employeeId, session.viewAsKey, educatorDateKey].join('|');
  const [weekend9DProof, setWeekend9DProof] = useState<{
    key: string;
    allowed: boolean;
    education9DDays: number;
    expiresAt: number;
  } | null>(null);
  const recentWeekendProofRef = useRef<{
    key: string;
    checkedAt: number;
    proof: { allowed: boolean; education9DDays: number };
  } | null>(null);
  const shouldVerifyWeekend9D = !loading && !rosterEducatorHubAccess.allowed
    && !showcase && !session.isViewAsActive && !isDemoUser(user)
    && session.verificationStatus === 'verified' && !!session.authUid && !!employeeId
    && isRiyadhWeekendDateKey(educatorDateKey);

  useEffect(() => {
    let active = true;
    // This request runs only for a real, verified account on Friday/Saturday.
    // Home already refreshes homeClockNow on focus, foreground and day rollover.
    if (!shouldVerifyWeekend9D) {
      setWeekend9DProof(null);
      return undefined;
    }
    const cachedProof = recentWeekendProofRef.current;
    if (cachedProof?.key === weekendVerificationKey && Date.now() - cachedProof.checkedAt < EDUCATOR_WEEKEND_PROOF_TTL_MS) {
      setWeekend9DProof({ key: weekendVerificationKey, ...cachedProof.proof, expiresAt: cachedProof.checkedAt + EDUCATOR_WEEKEND_PROOF_TTL_MS });
      return undefined;
    }
    setWeekend9DProof(null);
    verifyEducatorHubAccess()
      .then((response) => {
        if (!active) return;
        const proof = resolveVerifiedEducatorWeekendAccess(response, educatorDateKey);
        recentWeekendProofRef.current = { key: weekendVerificationKey, checkedAt: Date.now(), proof };
        setWeekend9DProof({ key: weekendVerificationKey, ...proof, expiresAt: Date.now() + EDUCATOR_WEEKEND_PROOF_TTL_MS });
      })
      .catch((error: any) => {
        // Cache definitive permission denials briefly; retry transient outages
        // on the next focus instead of exposing restricted content.
        if (!active) return;
        const proof = { allowed: false, education9DDays: 0 };
        if (String(error?.code || '').toLowerCase().includes('permission-denied')) {
          recentWeekendProofRef.current = { key: weekendVerificationKey, checkedAt: Date.now(), proof };
        }
        setWeekend9DProof({ key: weekendVerificationKey, ...proof, expiresAt: Date.now() + EDUCATOR_WEEKEND_PROOF_TTL_MS });
      });
    return () => { active = false; };
  }, [shouldVerifyWeekend9D, weekendVerificationKey, homeClockNow]);

  useEffect(() => {
    if (!weekend9DProof) return undefined;
    const expiry = setTimeout(() => setWeekend9DProof((current) => current === weekend9DProof ? null : current),
      Math.max(0, weekend9DProof.expiresAt - Date.now()));
    return () => clearTimeout(expiry);
  }, [weekend9DProof]);

  const educatorHubHomeAccess = useMemo(() => {
    if (rosterEducatorHubAccess.allowed) return rosterEducatorHubAccess;
    if (shouldVerifyWeekend9D && weekend9DProof?.key === weekendVerificationKey && weekend9DProof.allowed
      && weekend9DProof.expiresAt > Date.now()) {
      return {
        allowed: true,
        reason: 'education_9d' as const,
        weekendCoverage: true,
        education9DDays: weekend9DProof.education9DDays,
      };
    }
    return rosterEducatorHubAccess;
  }, [rosterEducatorHubAccess, shouldVerifyWeekend9D, weekend9DProof, weekendVerificationKey]);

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
  // This is only an entry-point hint. A live server transaction rechecks Chair
  // and Acting authority at every actual save. Never grant Load Stats edits.
  const directWindow = (() => {
    try {
      const hour=Number(new Intl.DateTimeFormat('en-GB',{
        timeZone:'Asia/Riyadh',hour:'2-digit',hourCycle:'h23',
      }).format(homeClockNow));
      return hour>=13 && hour<16;
    } catch {return false;}
  })();
  const directAccessLookup= !showcase && !session.isViewAsActive && !isDemoUser(user)
    && session.verificationStatus==='verified' && !!session.authUid && directWindow;
  const manpowerRelease=useManpowerRuntimeRelease(directAccessLookup);
  const [hasDirectNeed,setHasDirectNeed]=useState(false);
  const directClockBucket=Math.floor(homeClockNow.getTime()/3600000);
  useEffect(()=>{
    let live=true;
    setHasDirectNeed(false);
    if (!directAccessLookup || !manpowerRelease.operational) return ()=>{live=false;};
    void readManpowerDirectChoices().then(rows=>{
      if (live) setHasDirectNeed(rows.length>0);
    }).catch(()=>{if(live)setHasDirectNeed(false);});
    return ()=>{live=false;};
  },[session.authUid,manpowerRelease.operational,directAccessLookup,directClockBucket]);

  useEffect(() => {
    let boundaryTimer: ReturnType<typeof setTimeout> | null = null;

    const syncHomeClock = () => {
      if (boundaryTimer) clearTimeout(boundaryTimer);
      const now = new Date();
      setHomeClockNow(now);
      boundaryTimer = setTimeout(syncHomeClock, getMillisecondsUntilNextHomeBoundary(now));
    };

    syncHomeClock();
    const unsubscribe = navigation?.addListener?.('focus', syncHomeClock);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncHomeClock();
    });

    return () => {
      if (boundaryTimer) clearTimeout(boundaryTimer);
      unsubscribe?.();
      appSub.remove();
    };
  }, [navigation]);

  useEffect(() => {
    const refreshKey = [
      employeeId,
      homeRosterOrienteeMode ? 'orientee-duty' : 'staff',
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
  }, [employeeId, homeRosterOrienteeMode, homeTodaySnapshot.rosterSlot.date, homeTodaySnapshot.rosterSlot.shift, homeTodayShift?.date, homeTodayShift?.shiftCode, homeTodayShift?.rosterType, homeTodayShift?.uploadKey, homeTodayShift?.scheduleSortTime]);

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
  }, [employeeId, homeRosterOrienteeMode, navigation, homeTodaySnapshot.rosterSlot.date, homeTodaySnapshot.rosterSlot.shift, homeTodayShift?.date, homeTodayShift?.shiftCode, homeTodayShift?.rosterType, homeTodayShift?.uploadKey, homeTodayShift?.scheduleSortTime]);

  useEffect(() => {
    if (!employeeId || isDemoUser(user)) return undefined;
    const activeDate = homeTodaySnapshot.rosterSlot.date;
    return subscribeToScheduleChanges(
      (signal) => {
        if (!scheduleChangeAffectsEmployee(signal, employeeId, {
          date: activeDate,
          includeOrienteeReviewFallback: homeRosterOrienteeMode,
        })) return;
        homeRosterLinkLoadRef.current = null;
        void loadHomeRosterLink(true);
      },
      (error) => console.log('Home schedule change listener error:', error),
    );
  }, [employeeId, homeRosterOrienteeMode, homeTodaySnapshot.rosterSlot.date, homeTodaySnapshot.rosterSlot.shift, homeTodayShift?.date, homeTodayShift?.shiftCode, homeTodayShift?.rosterType, homeTodayShift?.uploadKey, homeTodayShift?.scheduleSortTime]);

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

  function loadHomeRosterLink(force = false) {
    if (!employeeId || (!homeRosterOrienteeMode && (!homeTodayShift?.shiftCode || !homeTodayShift?.rosterType))) {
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

    const shiftInfo = homeTodaySnapshot.rosterSlot;
    const requestKey = [
      employeeId,
      session.viewAsKey || '',
      homeRosterOrienteeMode ? 'orientee' : 'staff',
      shiftInfo.date,
      shiftInfo.shift,
      homeTodayShift?.shiftCode || '',
      homeTodayShift?.rosterType || '',
      homeTodayShift?.uploadKey || '',
      homeTodayShift?.scheduleSortTime || 0,
    ].join('|');
    const now = Date.now();
    const current = homeRosterLinkLoadRef.current;
    if (!force && current?.key === requestKey && current.promise) return current.promise;
    if (!force && current?.key === requestKey && now - current.startedAt < HOME_LIFECYCLE_REFRESH_COOLDOWN_MS) {
      return Promise.resolve();
    }

    const requestId = ++homeRosterLinkRequestRef.current;
    const operation = (async () => {
      if (homeRosterOrienteeMode) setLoadingHomeRosterLink(true);
      const rosterTypes = ['cc', 'gc', 'admin', 'ambulatory'];
      const reads = await openScheduleReadForCurrentMode(db);
      const snaps = await Promise.all(
        rosterTypes.map((rosterType) =>
          reads.readDocument('rosterDailyCoverage', `${shiftInfo.date}_${rosterType}`)),
      );
      if (requestId !== homeRosterLinkRequestRef.current) return;

      const coverageDocuments = snaps
        .filter((snap) => snap.exists())
        .map((snap) => ({ id: snap.id, ...(snap.data() as any) }));
      const baseInput = {
        employeeId,
        employeeName: user?.fullName || user?.employeeName || user?.name,
        isOrientee: homeRosterOrienteeMode,
        todayShift: homeTodayShift,
        date: shiftInfo.date,
        selectedShift: shiftInfo.shift,
        coverageDocuments,
      };
      const preliminary = resolveHomeRosterLink(baseInput);
      let manualAssignments: any[] = [];
      if (homeRosterOrienteeMode && preliminary.displayShift && preliminary.orienteeEntry) {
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
      let resolved = manualAssignments.length
        ? resolveHomeRosterLink({ ...baseInput, manualAssignments })
        : preliminary;
      // The attendance authority already applies Event coverage. Roster and
      // manual assignments alone cannot represent an Event replacement.
      if (!session.isViewAsActive || isViewAsEmployeePreview()) {
        const preview = getViewAsRuntimeState();
        const callable = httpsCallable(cloudFunctions, 'traineeAttendanceApi');
        const response = await callable({
          action: 'home_coverage',
          dateKey: shiftInfo.date,
          ...(session.isViewAsActive && preview.mode === 'employee'
            ? { viewAsPreview: { mode: 'employee', employeeDocumentId: preview.employeeDocumentId } }
            : {}),
        });
        if (requestId !== homeRosterLinkRequestRef.current) return;
        const authority: any = response.data || {};
        if (authority.contractVersion !== 1 || authority.dateKey !== shiftInfo.date) {
          throw new Error('home_coverage_contract_mismatch');
        }
        if (homeRosterOrienteeMode) {
          const own = authority.trainee;
          const correctEmployee = own
            && normalizeHomeRosterEmployeeId(own.traineeEmployeeId) === normalizeHomeRosterEmployeeId(employeeId);
          if (correctEmployee && own.shift === shiftInfo.shift.toLowerCase() && own.trainer?.employeeId) {
            resolved = {
              ...resolved,
              trainer: {
                status: own.eventCoverageApplied ? 'manual' : 'matched',
                name: String(own.trainer.name || ''),
                code: String(own.trainer.code || ''),
                expectedCode: String(own.trainer.code || ''),
              },
            };
          } else if (resolved.displayShift?.isOrientee) {
            // Fail closed when the authoritative preceptor relationship is unresolved.
            resolved = { ...resolved, trainer: { status: 'not_found', name: '', code: '', expectedCode: '' } };
          }
        } else {
          resolved = {
            ...resolved,
            trainees: (Array.isArray(authority.trainees) ? authority.trainees : [])
              .filter((item: any) => item.shift === shiftInfo.shift.toLowerCase())
              .map((item: any) => ({
                employeeId: String(item.employeeId || ''),
                name: String(item.name || ''),
                code: String(item.code || 'O'),
              })).filter((item: any) => item.employeeId && item.name),
          };
        }
      }
      setHomeRosterLink(resolved);
      if (homeRosterOrienteeMode && resolved.displayShift && resolved.trainer) {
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
        console.log('Home hero orientee load error:', error);
        if (requestId === homeRosterLinkRequestRef.current) {
          setHeroTrainees([]);
          setHomeRosterLink(homeRosterOrienteeMode && homeTodayShift ? {
            displayShift: homeTodayShift, trainees: [], orienteeEntry: null,
            orienteeArea: '', orienteeShift: '',
            trainer: { status: 'not_found', name: '', code: '', expectedCode: '' },
          } : null);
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

  const nearestOffLeave = useMemo(
    () => chooseNearestOffLeave(homeTodaySnapshot.nextVacation, homeTodaySnapshot.nextOff),
    [homeTodaySnapshot.nextVacation, homeTodaySnapshot.nextOff],
  );
  const linkedDisplaySlot = homeRosterLink?.displayShift
    ? resolveHomeRosterSlot(homeRosterLink.displayShift, homeTodaySnapshot.rosterSlot)
    : null;
  const activeHomeRosterLink = linkedDisplaySlot
    && linkedDisplaySlot.date === homeTodaySnapshot.rosterSlot.date
    && linkedDisplaySlot.shift === homeTodaySnapshot.rosterSlot.shift
    ? homeRosterLink
    : null;
  const displayedTodayShift = activeHomeRosterLink?.displayShift || homeTodayShift;

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={[ui.scroll, s.homeScrollContent, { paddingBottom: tabContentBottom }]} showsVerticalScrollIndicator={false}>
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
              <Ionicons name="flash-outline" size={20} color={appearanceColor(colors.coral, 'accent')} />
            </View>
            <View style={s.ownerControlCopy}>
              <Text style={s.ownerControlKicker}>OWNER CONTROL</Text>
              <Text style={s.ownerControlTitle}>Swap Auto Approval</Text>
              <Text style={s.ownerControlSub} numberOfLines={1}>
                {ownerAutoApprovalError
                  ? 'Status unavailable - open the control to retry'
                  : 'Smart Swaps only - 1-hour cutoff'}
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
                  <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} />
                ) : (
                  <Text style={[
                    s.ownerControlStatusText,
                    ownerAutoApproval?.autoApprovalEnabled === true && s.ownerControlStatusTextOn,
                  ]}>
                    {ownerAutoApproval?.autoApprovalEnabled === true ? 'ON' : 'OFF'}
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-forward" size={20} color={appearanceColor(colors.mutedText, 'secondary')} />
            </View>
          </TouchableOpacity>
        )}

        {loading || (homeRosterOrienteeMode && loadingHomeRosterLink) ? (
          <View style={s.loader}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /></View>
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
              displayName={user?.fullName || user?.employeeName || user?.name || 'Employee'}
              trainees={activeHomeRosterLink ? activeHomeRosterLink.trainees : []}
              employeeId={String(employeeId || '')}
              eventHomeEnabled={homeRosterOrienteeMode || !!activeHomeRosterLink?.trainees?.length}
              eventRefreshKey={homeClockNow.getTime()}
              orienteeArea={activeHomeRosterLink?.orienteeArea}
              orienteeTrainer={activeHomeRosterLink?.trainer}
              orienteeLinkedDisplayCode={homeRosterOrienteeMode && displayedTodayShift && activeHomeRosterLink?.trainer
                ? linkedOrienteeDisplayCode(
                    displayedTodayShift.shiftCode,
                    activeHomeRosterLink.trainer.code,
                    (activeHomeRosterLink.trainer.status === 'matched' || activeHomeRosterLink.trainer.status === 'manual')
                      && !!activeHomeRosterLink.trainer.name,
                  )
                : ''}
              unreadCount={unreadCount}
              calendarDateLabel={homeTodaySnapshot.calendarDateLabel}
              greeting={homeTodaySnapshot.greetingPeriod}
              overnightCarry={homeTodaySnapshot.isOvernightCarry}
              onAlerts={() => navigation.navigate('Alerts', { user })}
            />

            <AdaptiveGrid
              minItemWidth={164}
              maxColumns={2}
              gap={10}
              style={s.homeEngagementGrid}
              testID="home-engagement-grid"
            >
              {(!showcase || showcaseFeatures?.education === true) && (
                <EducationalHomeCard
                  paired={(
                    !showcase || showcaseFeatures?.education === true
                  ) && (
                    (isOwner && !showcase && !session.isViewAsActive && session.verificationStatus === 'verified')
                    || (showcase && showcaseFeatures?.rcaChallenges === true)
                  )}
                  loading={loadingEducationalActivities}
                  summary={educationalSummary}
                  onOpen={() => navigation.navigate('EducationalActivities', {
                    user,
                    initialTab: educationalSummary?.recommendedTab || 'available',
                    fromHome: true,
                    prefetchBookings: true,
                    availablePreview: educationalHomePreview,
                    bookingPreview: educationalSummary?.nextBooking || null,
                  })}
                />
              )}
              {((isOwner && !showcase && !session.isViewAsActive && session.verificationStatus === 'verified')
                || (showcase && showcaseFeatures?.rcaChallenges === true)) && (
                <OwnerExcellenceEntry
                  user={user}
                  homeCardVariant={(!showcase || showcaseFeatures?.education === true) ? 'paired' : 'default'}
                />
              )}
            </AdaptiveGrid>

            {!showcase && (!session.isViewAsActive || isViewAsEmployeePreview()) && !isDemoUser(user) && (
              <TraineeAttendanceHomeCard user={user} navigation={navigation} />
            )}

            {!showcase && !isOrientee && (!session.isViewAsActive || isViewAsEmployeePreview()) && !isDemoUser(user) && session.verificationStatus === 'verified' && (
              <TraineeReviewsHomeCard
                cacheIdentity={String(employeeId || '')}
                activeTrainer={heroTrainees.length > 0}
                onPress={() => {
                  const rootNavigation = navigation.getParent?.();
                  if (rootNavigation?.navigate) {
                    rootNavigation.navigate('EducatorHub', { user, mode: 'traineeReviews' });
                    return;
                  }
                  navigation.navigate('EducatorHub', { user, mode: 'traineeReviews' });
                }}
              />
            )}

            {!showcase && !isDemoUser(user) && isOrientee && (
              <DailyClinicalProgressHomeCard
                cacheIdentity={String(employeeId || '')}
                onPress={() => navigation.navigate('DailyClinicalProgress', { user })}
              />
            )}

            {!showcase && !isDemoUser(user) && isOrientee && (
              <MyEvaluationsHomeCard
                cacheIdentity={String(employeeId || '')}
                onPress={() => navigation.navigate('MyEvaluations')}
              />
            )}

            {!showcase && !isOrientee && (
              <TimeBalanceEntryCard
                variant="home"
                onPress={() => navigation.navigate('TimeBalance', { user })}
              />
            )}

            {!showcase && (!session.isViewAsActive || isViewAsEmployeePreview()) && !isDemoUser(user) && educatorHubHomeAccess.allowed && (
              <EducatorHubHomeCard
                weekendCoverage={educatorHubHomeAccess.weekendCoverage === true}
                education9DDays={educatorHubHomeAccess.education9DDays || 0}
                onPress={() => {
                  const rootNavigation = navigation.getParent?.();
                  if (rootNavigation?.navigate) {
                    rootNavigation.navigate('EducatorHub', { user });
                    return;
                  }
                  navigation.navigate('EducatorHub', { user });
                }}
              />
            )}


            <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={10} style={s.homeInstrumentGrid} testID="home-shift-grid">
              <MiniShiftCard title="Next Duty" item={homeTodaySnapshot.nextShift} empty="No upcoming shift" tone="purple" graphic="next" />
              <MiniShiftCard title="Off / Leave" item={nearestOffLeave} empty="No upcoming off or leave" tone="sage" graphic="off" />
              {(!showcase || showcaseFeatures?.schedule === true) && (
                <HomeInstrumentTile
                  icon="calendar-outline"
                  title="Schedule"
                  value="Calendar"
                  subtitle="Monthly shift view"
                  tone="blue"
                  graphic="schedule"
                  onPress={() => navigation.navigate('Calendar', { user })}
                />
              )}
            </AdaptiveGrid>

            {!showcase && (
              <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={10} style={s.homeInstrumentGrid} testID="home-action-grid">
                {!isOrientee && personnelFileCardEnabled && (
                  <PersonnelFileHomeCard
                    loading={loadingPersonnelFile}
                    file={personnelFile}
                    onPress={() => navigation.navigate('PersonnelFile', { user })}
                  />
                )}

                {!showLoadStatsCard && hasDirectNeed && (
                  <HomeInstrumentTile
                    icon="people-outline"
                    title="Manpower Needed"
                    value="Enter staffing"
                    subtitle="My department"
                    tone="amber"
                    graphic="load"
                    onPress={() => navigation.navigate('LoadStats', { user, directManpower: true })}
                  />
                )}

                {showLoadStatsCard && (
                  <HomeInstrumentTile
                    icon="stats-chart-outline"
                    title="Load Stats"
                    value="Working Hours"
                    subtitle={loadStatsContext?.isTransferred ? 'Transferred area' : 'Record shift load'}
                    tone="amber"
                    graphic="load"
                    onPress={() => navigation.navigate('LoadStats', {
                      user,
                      group: loadStatsContext?.group,
                      initialGroup: loadStatsContext?.group,
                      rosterUploadId: loadStatsContext?.rosterUploadId,
                      date: loadStatsContext?.date,
                      shift: loadStatsContext?.shift,
                      displayLabel: loadStatsContext ? `${String(loadStatsContext.group || '').toUpperCase()} ${loadStatsContext.shift === 'NIGHT' ? 'Night' : 'Day'} Shift` : '',
                    })}
                  />
                )}

                <HomeInstrumentTile
                  icon="barcode-outline"
                  title="Equipment"
                  value="Find & scan"
                  subtitle="Status & location"
                  tone="teal"
                  graphic="equipment"
                  onPress={() => navigation.navigate('RespiratoryEquipment', { user })}
                />
              </AdaptiveGrid>
            )}

            {unreadCount > 0 && (
              <>
                <HomeSectionHeader
                  icon="notifications-outline"
                  title="Alerts"
                  action="View all"
                  onPress={() => navigation.navigate('Alerts', { user })}
                />
                <TouchableOpacity
                  activeOpacity={0.86}
                  onPress={() => navigation.navigate('Alerts', { user })}
                  style={s.attentionCard}
                  accessibilityRole="button"
                  accessibilityLabel={`Open alerts. ${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`}
                >
                  <View style={s.attentionIcon}>
                    <Ionicons name="notifications-outline" size={21} color="#A56B13" />
                  </View>
                  <View style={s.attentionCopy}>
                    <Text style={s.attentionTitle}>You have important updates</Text>
                    <Text style={s.attentionSub}>{unreadCount} unread alert{unreadCount > 1 ? 's' : ''}</Text>
                  </View>
                  <View style={s.attentionCount}>
                    <Text style={s.attentionCountText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.navy, 'text')} />
                </TouchableOpacity>
              </>
            )}

            {!isOrientee && (!showcase || showcaseFeatures?.requests === true) && (
              <>
                <HomeSectionHeader
                  icon="document-text-outline"
                  title="Recent Requests"
                  action="View all"
                  onPress={() => navigation.navigate('RequestsTab', { user })}
                />
                {loadingRequests ? (
                  <View style={s.loaderSmall}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /></View>
                ) : recentRequests.length ? (
                  <View style={s.requestListCard}>
                    {recentRequests.map((item, index) => (
                      <RequestRow key={item.id} item={item} isLast={index === recentRequests.length - 1} />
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


function HomeInstrumentTile({
  icon,
  title,
  value,
  subtitle,
  tone,
  graphic,
  graphicStatus = 'ok',
  onPress,
}: {
  icon: any;
  title: string;
  value: string;
  subtitle: string;
  tone: 'blue' | 'lavender' | 'sage' | 'amber' | 'teal' | 'coral';
  graphic: 'schedule' | 'personnel' | 'load' | 'equipment';
  graphicStatus?: 'ok' | 'warning' | 'neutral';
  onPress: () => void;
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const toneMap = {
    blue: { bg: '#F2F7FF', border: '#D7E4F8', iconBg: '#E4EEFF', fg: '#345EA8' },
    lavender: { bg: '#F7F5FF', border: '#E2DDF9', iconBg: '#ECE8FF', fg: '#6651C7' },
    sage: { bg: '#F2F9F4', border: '#D9EBDD', iconBg: '#E4F3E7', fg: '#3C835D' },
    amber: { bg: '#FFF8EA', border: '#F4E0B8', iconBg: '#FFF0CD', fg: '#B87516' },
    teal: { bg: '#EFF9F9', border: '#D5ECEC', iconBg: '#DFF2F1', fg: '#278783' },
    coral: { bg: '#FFF4F0', border: '#F3D7CF', iconBg: '#FFE5DD', fg: '#C55B4F' },
  } as const;
  const t = resolvePremiumCardTone(resolved, tone, toneMap[tone]);
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={onPress}
      style={[s.instrumentCard, { backgroundColor: t.bg, borderColor: t.border }]}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${value}. ${subtitle}`}
    >
      <View style={s.instrumentTopRow}>
        <View style={[s.instrumentIcon, { backgroundColor: t.iconBg }]}>
          <Ionicons name={icon} size={19} color={t.fg} />
        </View>
        <Text
          style={[s.instrumentTitle, title === 'Equipment' && s.instrumentTitleSingle]}
          numberOfLines={title === 'Equipment' ? 1 : 2}
          adjustsFontSizeToFit
          minimumFontScale={title === 'Equipment' ? 0.92 : 0.78}
          maxFontSizeMultiplier={1.12}
        >{title}</Text>
      </View>
      <Text style={s.instrumentValue} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>{value}</Text>
      <Text style={s.instrumentSub} numberOfLines={2} maxFontSizeMultiplier={1.15}>{subtitle}</Text>
      <View style={s.instrumentGraphicWrap}>
        <HomeInstrumentGraphic kind={graphic} tone={tone} status={graphicStatus} />
      </View>
    </TouchableOpacity>
  );
}

function PersonnelFileHomeCard({ loading, file, onPress }: { loading: boolean; file: PersonnelFileRecord | null; onPress: () => void }) {
  const summary = file?.summary || {};
  const actionNeeded = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0 || Number(summary.blockingIssues || 0) > 0;
  const value = loading
    ? 'Checking...'
    : actionNeeded
      ? 'Action needed'
      : file
        ? 'Up to date'
        : 'Not available yet';
  const subtitle = file
    ? `${Number(summary.active || 0)} active · ${Number(summary.expired || 0)} expired`
    : 'Personnel file not available yet';
  return (
    <HomeInstrumentTile
      icon="folder-open-outline"
      title="Personnel File"
      value={value}
      subtitle={subtitle}
      tone={actionNeeded ? 'coral' : 'lavender'}
      graphic="personnel"
      graphicStatus={loading || !file ? 'neutral' : actionNeeded ? 'warning' : 'ok'}
      onPress={onPress}
    />
  );
}

function EducationalHomeCard({
  paired = false,
  loading,
  summary,
  onOpen,
}: {
  paired?: boolean;
  loading: boolean;
  summary: EducationalHomeSummary | null;
  onOpen: () => void;
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const onDark = resolved === 'dark';
  const { width, fontScale } = useWindowDimensions();
  const compact = paired || width < 380 || fontScale > 1.12;
  const pairedLargeText = paired && fontScale > 1.08;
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
    detail = 'Loading upcoming activities and registrations.';
    badge = 'LOADING';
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

  const accent = onDark ? (hasMandatoryAction ? '#FFC0B6' : '#DCCFFF') : (hasMandatoryAction ? '#B9443A' : '#6651C7');
  const badgeBackground = onDark ? (hasMandatoryAction ? '#4B2B31' : '#383054') : (hasMandatoryAction ? '#FFF0EE' : '#EEEAFE');

  return (
    <View style={[
      s.educationCardShell,
      hasMandatoryAction && s.educationCardShellUrgent,
      paired && s.educationCardShellPaired,
      pairedLargeText && s.educationCardShellPairedLargeText,
    ]}>
      <LinearGradient
        colors={onDark
          ? (hasMandatoryAction ? ['#372730', '#30263C', '#252C42'] : ['#23283E', '#242941', '#173648'])
          : (hasMandatoryAction ? ['#FFF8F4', '#FFF0EE', '#F8EEFF'] : ['#FCFBFF', '#F1F2FF', '#EAF6FC'])}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View pointerEvents="none" style={s.educationTintOrb} />
      <View style={[
        s.educationCardBody,
        compact && s.educationCardBodyCompact,
        paired && s.educationCardBodyPaired,
      ]}>
        <TouchableOpacity
          style={[s.educationCardMain, paired && s.educationCardMainPaired]}
          onPress={onOpen}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel={`Education. ${headline}. ${detail}`}
        >
          <View style={s.educationCardTitleRow}>
            <View style={[s.educationCardIcon, paired && s.educationCardIconPaired, { backgroundColor: badgeBackground }]}>
              {loading && !summary
                ? <ActivityIndicator size="small" color={accent} />
                : <Ionicons name={icon} size={paired ? 19 : 21} color={accent} />}
            </View>
            <Text style={[s.educationCardSectionTitle, paired && s.educationCardSectionTitlePaired]}>Education</Text>
            {!paired && (
              <View style={[s.educationCardBadge, { backgroundColor: badgeBackground }]}>
                <Text style={[s.educationCardBadgeText, { color: accent }]}>{badge}</Text>
              </View>
            )}
          </View>
          {paired ? (
            <View style={s.educationCardPairedMetaRow}>
              <Text style={[s.educationCardKicker, s.educationCardKickerPaired, { color: accent }]} numberOfLines={1}>{kicker}</Text>
              <View style={[s.educationCardBadge, s.educationCardBadgePaired, { backgroundColor: badgeBackground }]}>
                <Text style={[s.educationCardBadgeText, s.educationCardBadgeTextPaired, { color: accent }]} numberOfLines={1}>{badge}</Text>
              </View>
            </View>
          ) : (
            <Text style={[s.educationCardKicker, { color: accent }]}>{kicker}</Text>
          )}
          <Text
            style={[s.educationCardHeadline, paired && s.educationCardHeadlinePaired]}
            numberOfLines={paired ? (pairedLargeText ? 3 : 2) : (compact ? 3 : 2)}
          >
            {headline}
          </Text>
          <Text
            style={[s.educationCardDetail, paired && s.educationCardDetailPaired]}
            numberOfLines={paired ? (pairedLargeText ? 3 : 2) : (compact ? 3 : 2)}
          >
            {detail}
          </Text>
        </TouchableOpacity>
        {(!compact || paired) && (
          <View style={[s.educationGraphicWrap, paired && s.educationGraphicWrapPaired]}>
            <HomeEducationLearningGraphic />
          </View>
        )}
      </View>
      <View style={[s.educationCardFooter, paired && s.educationCardFooterPaired]}>
        <TouchableOpacity
          style={[s.educationCardPrimaryAction, paired && s.educationCardPrimaryActionPaired]}
          onPress={onOpen}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Open Education learning hub"
        >
          <Text style={s.educationCardPrimaryText}>Open Learning</Text>
          <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
        </TouchableOpacity>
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
  displayName,
  trainees,
  employeeId,
  eventHomeEnabled,
  eventRefreshKey,
  orienteeArea,
  orienteeTrainer,
  orienteeLinkedDisplayCode,
  unreadCount,
  calendarDateLabel,
  greeting,
  overnightCarry,
  onAlerts,
}: {
  item: RosterItem | null;
  displayName: string;
  trainees?: Array<{ name: string; code: string; employeeId: string }>;
  employeeId: string;
  eventHomeEnabled: boolean;
  eventRefreshKey: number;
  orienteeArea?: string;
  orienteeTrainer?: HomeOrienteeTrainerSummary | null;
  orienteeLinkedDisplayCode?: string;
  unreadCount: number;
  calendarDateLabel: string;
  greeting: 'morning' | 'afternoon' | 'evening';
  overnightCarry: boolean;
  onAlerts: () => void;
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { width, fontScale } = useWindowDimensions();
  const compactHero = width < 390 || fontScale > 1.15;
  const tightHero = width < 350 || fontScale > 1.3;
  const [eventHome, setEventHome] = useState<TraineeEventHomeData | null>(null);

  useEffect(() => {
    let active = true;
    if (!eventHomeEnabled || !employeeId) {
      setEventHome(null);
      return () => { active = false; };
    }
    loadTraineeEventHome(employeeId, true)
      .then((result) => { if (active) setEventHome(result); })
      .catch((error) => {
        console.log('Home orientee event load error:', error);
        if (active) setEventHome(null);
      });
    return () => { active = false; };
  }, [employeeId, eventHomeEnabled, eventRefreshKey]);

  const traineeEvent = eventHome?.selfEvent || null;
  const eventByOrienteeId = new Map(
    (eventHome?.traineeEvents || []).map((entry) => [String(entry.orienteeId || '').trim(), entry.event] as const),
  );
  const eventUnavailable = traineeEvent?.impactKind === 'unavailable';
  const eventCodeChange = traineeEvent?.impactKind === 'code_change' && !!traineeEvent?.newShiftCode;
  const code = eventCodeChange ? String(traineeEvent?.newShiftCode || '').trim() : eventUnavailable ? String(traineeEvent?.eventTypeLabel || 'EVENT').toUpperCase() : orienteeLinkedDisplayCode || item?.shiftCode?.trim() || 'OFF';
  const label = traineeEvent ? `${traineeEvent.eventTypeLabel}${eventCodeChange ? ' · Schedule updated' : eventUnavailable ? ' · Not on duty' : ''}` : item?.shiftLabel || 'Off Duty';
  const time = traineeEvent?.hours ? `${traineeEvent.hours}h event impact` : !traineeEvent && code.toUpperCase() === 'MS' ? 'Timing unverified' : !traineeEvent && code.toUpperCase() === 'GOODLUCK' ? 'Last Working Day' : item?.startTime && item?.endTime ? `${item.startTime} - ${item.endTime}` : item?.shiftType === 'VACATION' ? 'Approved leave' : 'No shift today';
  const source = traineeEvent ? 'Orientee Events' : item?.rosterSource || (item?.sourceFile ? item.sourceFile.replace(/\.xlsx?$/i, '') : 'Schedule');
  const status = traineeEvent ? traineeEvent.eventTypeLabel : code.toUpperCase() === 'MS' ? 'MidShift' : code.toUpperCase() === 'GOODLUCK' ? 'Last Working Day' : item?.shiftType === 'OFF' || !item ? 'Rest day' : item?.shiftType === 'VACATION' ? 'Leave day' : 'Working day';
  const isNight = item?.shiftType === 'NIGHT_SHIFT';
  const dayKind = traineeEvent ? (eventUnavailable ? 'Orientee event' : eventCodeChange ? 'Code change' : 'Schedule event') : code.toUpperCase() === 'MS' ? 'MidShift' : code.toUpperCase() === 'GOODLUCK' ? 'Last Working Day' : overnightCarry ? 'Overnight shift' : isNight ? 'Night shift' : item?.shiftType === 'VACATION' ? 'Leave' : item?.shiftType === 'OFF' || !item ? 'Off duty' : 'Day shift';
  const trainerNames = (Array.isArray(trainees) ? trainees : []).map((entry) => ({
    ...entry,
    code: linkedOrienteeDisplayCode(entry.code, item?.shiftCode, !!item?.shiftCode),
    event: eventByOrienteeId.get(String(entry.employeeId || '').trim()) || null,
  }));
  const firstName = String(displayName || 'Employee').trim().split(/\s+/)[0] || 'Employee';

  return (
    <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} style={[s.heroCard, compactHero && s.heroCardCompact]}>
      <View pointerEvents="none" style={s.heroOrbLarge} />
      <View pointerEvents="none" style={s.heroOrbSmall} />

      <View style={s.heroTopRow}>
        <View style={s.heroGreetingRow}>
          <Ionicons name={isNight ? 'moon' : 'sunny'} size={19} color={isNight ? '#B5A9FF' : '#FFD45D'} />
          <Text style={s.heroGreeting} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>Good {greeting}, <Text style={s.heroGreetingName}>{firstName}</Text></Text>
        </View>
        <View style={s.heroTopActions}>
          <View style={[s.heroPulsePill, compactHero && s.heroPulsePillCompact]}>
            <Ionicons name="pulse-outline" size={17} color="#70D59B" />
            <View style={s.heroPulseCopy}>
              <Text style={s.heroPulseKicker}>MY DAY</Text>
              <Text style={s.heroPulseText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.1}>{status}</Text>
            </View>
            <View style={s.heroPulseDot} />
          </View>
          <TouchableOpacity
            style={s.heroAlertButton}
            onPress={onAlerts}
            activeOpacity={0.82}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={unreadCount > 0 ? `Open alerts, ${unreadCount} unread` : 'Open alerts'}
          >
            <Ionicons name="notifications-outline" size={19} color="#D9E8FA" />
            {unreadCount > 0 && (
              <View style={s.heroAlertBadge}>
                <Text style={s.heroAlertBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <View style={[s.heroMainRow, compactHero && s.heroMainRowCompact]}>
        <View style={[s.heroIdentityBlock, tightHero && s.heroIdentityBlockTight]}>
          <Text style={s.heroKicker}>Today's Shift</Text>
          <Text style={s.heroCode} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.62} maxFontSizeMultiplier={1.08}>{code}</Text>
          <Text style={s.heroShiftLabel} numberOfLines={2} maxFontSizeMultiplier={1.15}>{label}</Text>
          <View style={s.heroTimeRow}>
            <Ionicons name="time-outline" size={15} color="rgba(255,255,255,0.72)" />
            <Text style={s.heroTime} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>{time}</Text>
          </View>
        </View>
        {!tightHero && (
          <View style={[s.heroGraphicWrap, compactHero && s.heroGraphicWrapCompact]}>
            <HomeShiftRhythmGraphic
              night={isNight}
              startTime={item?.startTime}
              endTime={item?.endTime}
            />
          </View>
        )}
      </View>

      <View style={s.heroChipRow}>
        <View style={s.heroChipCoral}>
          <Ionicons name={isNight ? 'moon-outline' : item?.shiftType === 'VACATION' ? 'leaf-outline' : item?.shiftType === 'OFF' || !item ? 'home-outline' : 'sunny-outline'} size={14} color="#FFFFFF" />
          <Text style={s.heroChipCoralText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.1}>{dayKind}</Text>
        </View>
        {!!orienteeArea && (
          <View style={s.heroChipLavender}>
            <Text style={s.heroChipLavenderText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.1}>{formatHomeRosterArea(orienteeArea)}</Text>
          </View>
        )}
        <View style={s.heroChipNeutral}>
          <Ionicons name="layers-outline" size={13} color="#D9E8FA" />
          <Text style={s.heroChipNeutralText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.1}>{source}</Text>
        </View>
      </View>

      {item?.isOrientee ? (
        <View style={s.heroTraineeBox}>
          <Ionicons name="person-outline" size={16} color="#C6E6FF" />
          <View style={s.heroRosterDetails}>
            {!!orienteeArea && (
              <Text style={s.heroTraineeText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>Area: {formatHomeRosterArea(orienteeArea)}</Text>
            )}
            <Text style={s.heroTraineeText}>
              {orienteeTrainer?.name
                ? `Preceptor: ${orienteeTrainer.name} (${orienteeTrainer.code || orienteeTrainer.expectedCode})`
                : orienteeTrainer?.status === 'not_found'
                  ? `Preceptor: Not found${orienteeTrainer.expectedCode ? ` (${orienteeTrainer.expectedCode})` : ''}`
                  : 'Preceptor: Not assigned'}
            </Text>
          </View>
        </View>
      ) : null}
      {trainerNames.length ? (
        <View style={s.heroTraineeBox}>
          <Ionicons name="school-outline" size={16} color="#C6E6FF" />
          <Text style={s.heroTraineeText} numberOfLines={2}>
            {trainerNames.length === 1
              ? `Orientee: ${trainerNames[0].name} (${trainerNames[0].event?.impactKind === 'code_change' && trainerNames[0].event?.newShiftCode ? trainerNames[0].event.newShiftCode : trainerNames[0].code})${trainerNames[0].event ? ` · ${trainerNames[0].event.eventTypeLabel}` : ''}`
              : `Orientees: ${trainerNames.map((entry) => `${entry.name} (${entry.event?.impactKind === 'code_change' && entry.event?.newShiftCode ? entry.event.newShiftCode : entry.code})${entry.event ? ` · ${entry.event.eventTypeLabel}` : ''}`).join(', ')}`}
          </Text>
        </View>
      ) : null}

      <View style={s.heroFooterMeta}>
        <Text style={s.heroDate} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15}>{calendarDateLabel}</Text>
        <View style={s.heroStatus}><View style={s.heroStatusDot} /><Text style={s.heroStatusText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.1}>{status}</Text></View>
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

function MiniShiftCard({
  title,
  item,
  empty,
  tone,
  graphic,
}: {
  title: string;
  item: RosterItem | null;
  empty: string;
  tone: 'purple' | 'sage';
  graphic: 'next' | 'off';
}) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const isSage = tone === 'sage';
  const cardTone = resolvePremiumCardTone(resolved, isSage ? 'sage' : 'coral', {
    bg: isSage ? '#F2F9F1' : '#FFF3EE',
    border: isSage ? '#D9E9D7' : '#F2D5CC',
    fg: isSage ? '#4A8056' : '#D76757',
    iconBg: isSage ? '#E2F0DF' : '#FFE0D7',
  });
  const { bg: backgroundColor, border: borderColor, fg: accent, iconBg: iconBackground } = cardTone;
  const value = item?.shiftCode || (item ? 'OFF' : '—');
  const date = item?.date ? formatHumanDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' }) : empty;
  const time = item?.startTime && item?.endTime ? `${item.startTime} – ${item.endTime}` : item?.shiftLabel || '';
  return (
    <View
      style={[s.instrumentCard, { backgroundColor, borderColor }]}
      accessible
      accessibilityLabel={`${title}. ${item ? `${value}. ${date}. ${time}` : empty}`}
    >
      <View style={s.instrumentTopRow}>
        <View style={[s.instrumentIcon, { backgroundColor: iconBackground }]}>
          <Ionicons name={isSage ? 'sunny-outline' : 'calendar-outline'} size={19} color={accent} />
        </View>
        <Text style={s.instrumentTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.12}>{title}</Text>
      </View>
      <Text style={s.instrumentValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.12}>{value}</Text>
      <Text style={s.instrumentSub} numberOfLines={2} maxFontSizeMultiplier={1.15}>{date}</Text>
      {!!time && <Text style={s.instrumentMeta} numberOfLines={1}>{time}</Text>}
      <View style={s.instrumentGraphicWrap}>
        <HomeInstrumentGraphic kind={graphic} tone={isSage ? 'sage' : 'coral'} />
      </View>
    </View>
  );
}

function HomeSectionHeader({
  icon,
  title,
  action,
  onPress,
}: {
  icon: any;
  title: string;
  action: string;
  onPress: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  return (
    <View style={s.homeSectionHeader}>
      <View style={s.homeSectionTitleRow}>
        <Ionicons name={icon} size={19} color={appearanceColor(colors.navy, 'text')} />
        <Text style={s.homeSectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15}>{title}</Text>
      </View>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={onPress}
        style={s.homeSectionAction}
        accessibilityRole="button"
        accessibilityLabel={`${action} ${title}`}
      >
        <Text style={s.homeSectionActionText} numberOfLines={1} maxFontSizeMultiplier={1.15}>{action}</Text>
      </TouchableOpacity>
    </View>
  );
}

function RequestRow({ item, isLast }: { item: RecentRequest; isLast: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const type = normalizeRequestType(item.type);
  const period = [item.from, item.to].filter(Boolean).join('  ');
  const icon = type.includes('Swap') ? 'swap-horizontal-outline' : type.includes('OFF') ? 'leaf-outline' : 'airplane-outline';
  const originalTone = type.includes('Swap') ? colors.purpleSoft : type.includes('OFF') ? colors.blueSoft : colors.sageSoft;
  const originalFg = type.includes('Swap') ? colors.purple : type.includes('OFF') ? colors.blue : colors.sage;
  const resolvedTone = resolvePremiumCardTone(resolved, type.includes('Swap') ? 'lavender' : type.includes('OFF') ? 'blue' : 'sage', {
    bg: originalTone, border: 'transparent', iconBg: originalTone, fg: originalFg,
  });
  const tone = resolvedTone.iconBg;
  const fg = resolvedTone.fg;
  return (
    <View style={[s.requestRow, isLast && s.requestRowLast]}>
      <View style={[s.requestIcon, { backgroundColor: tone }]}>
        <Ionicons name={icon as any} size={20} color={fg} />
      </View>
      <View style={s.requestCopy}>
        <Text style={s.requestTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} maxFontSizeMultiplier={1.15}>{type}</Text>
        <Text style={s.requestSub} numberOfLines={2} maxFontSizeMultiplier={1.15}>{period || formatHumanDate(item.createdAt)}</Text>
      </View>
      <RequestStatusPill status={item.status} />
    </View>
  );
}

function RequestStatusPill({ status }: { status: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  const { resolved } = usePremiumAppearance();
  const value = String(status || 'Pending');
  const lower = value.toLowerCase();
  const approved = lower.includes('approved') || lower.includes('confirmed');
  const rejected = lower.includes('rejected') || lower.includes('cancelled');
  const sent = lower.includes('sent');
  const statusTone = resolvePremiumStatusTone(resolved,
    approved ? 'success' : rejected ? 'danger' : sent ? 'violet' : 'warning', {
      backgroundColor: approved ? '#E6F3E8' : rejected ? '#FDE8E4' : sent ? '#EEEAFE' : '#FFF0E4',
      color: approved ? '#2B7655' : rejected ? '#B9443A' : sent ? '#6651C7' : '#A85A21',
    });
  const { backgroundColor, color } = statusTone;
  const icon = approved ? 'checkmark-circle-outline' : rejected ? 'close-circle-outline' : sent ? 'paper-plane-outline' : 'time-outline';
  return (
    <View style={[s.requestStatusPill, { backgroundColor }]}>
      <Ionicons name={icon as any} size={14} color={color} />
      <Text style={[s.requestStatusText, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} maxFontSizeMultiplier={1.1}>{value}</Text>
    </View>
  );
}

function SummaryItem({ value, label }: { value: number; label: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/HomeScreen.tsx']);
  return (
    <View style={s.summaryItem}>
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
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

const baseScreenStyles = StyleSheet.create({
  homeScrollContent: { width: '100%', maxWidth: 960, alignSelf: 'center' },
  ownerControlCard: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: '#FFD8D2', paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, ...shadow.soft },
  ownerControlCardOn: { borderColor: '#A6DEC2', backgroundColor: '#F7FCF9' },
  ownerControlIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  ownerControlCopy: { flex: 1, minWidth: 0 },
  ownerControlKicker: { color: colors.coral, fontSize: 9, lineHeight: 11, fontWeight: '900', letterSpacing: 1.05 },
  ownerControlTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', marginTop: 1 },
  ownerControlSub: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 14, marginTop: 1 },
  ownerControlTrailing: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  ownerControlStatus: { minWidth: 44, height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  ownerControlStatusOff: { backgroundColor: colors.redSoft },
  ownerControlStatusOn: { backgroundColor: colors.sageSoft },
  ownerControlStatusText: { color: colors.red, fontSize: 12, fontWeight: '900' },
  ownerControlStatusTextOn: { color: colors.sage },
  loader: { paddingVertical: 80 },
  loaderSmall: { paddingVertical: 22 },
  homeInstrumentGrid: { marginBottom: 10 },
  homeEngagementGrid: { marginBottom: 0 },
  educationCardShell: { minHeight: 174, borderRadius: 25, overflow: 'hidden', borderWidth: 1, borderColor: '#DDE2FA', marginBottom: 12 },
  educationCardShellPaired: { minHeight: 232, marginBottom: 12, borderRadius: 23 },
  educationCardShellPairedLargeText: { minHeight: 246 },
  educationCardShellUrgent: { borderColor: '#F0CEC8' },
  educationTintOrb: { position: 'absolute', width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(102,81,199,0.055)', right: -48, top: -70 },
  educationCardBody: { minHeight: 120, flexDirection: 'row', alignItems: 'center', paddingLeft: 15, paddingRight: 7, paddingTop: 12 },
  educationCardBodyCompact: { paddingRight: 16 },
  educationCardBodyPaired: { minHeight: 168, paddingLeft: 12, paddingRight: 12, paddingTop: 12, alignItems: 'stretch' },
  educationCardMain: { flex: 1, minWidth: 0, paddingBottom: 8 },
  educationCardMainPaired: { zIndex: 2, paddingBottom: 6 },
  educationGraphicWrap: { width: 134, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  educationGraphicWrapPaired: { position: 'absolute', right: -38, top: 53, width: 132, height: 108, marginLeft: 0, opacity: 0.18, transform: [{ scale: 0.72 }] },
  educationCardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  educationCardIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  educationCardIconPaired: { width: 34, height: 34, borderRadius: 12 },
  educationCardSectionTitle: { color: colors.navy, fontSize: 17, lineHeight: 21, fontWeight: '900', letterSpacing: -0.25 },
  educationCardSectionTitlePaired: { fontSize: 15.5, lineHeight: 19, flexShrink: 1 },
  educationCardBadge: { marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 999 },
  educationCardBadgePaired: { marginLeft: 6, paddingHorizontal: 7, paddingVertical: 4, maxWidth: 72 },
  educationCardBadgeText: { fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.5 },
  educationCardBadgeTextPaired: { fontSize: 8.5, lineHeight: 11, letterSpacing: 0.35 },
  educationCardPairedMetaRow: { minHeight: 26, marginTop: 8, flexDirection: 'row', alignItems: 'center' },
  educationCardKicker: { fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.9, marginTop: 9 },
  educationCardKickerPaired: { flex: 1, minWidth: 0, marginTop: 0, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.65 },
  educationCardHeadline: { color: colors.navy, fontSize: 17.5, lineHeight: 22, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  educationCardHeadlinePaired: { fontSize: 15.5, lineHeight: 19.5, marginTop: 3, maxWidth: '94%' },
  educationCardDetail: { color: '#5F6F87', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 3 },
  educationCardDetailPaired: { fontSize: 11.5, lineHeight: 15.5, maxWidth: '92%' },
  educationCardFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 13, paddingBottom: 12 },
  educationCardFooterPaired: { paddingHorizontal: 11, paddingBottom: 11 },
  educationCardPrimaryAction: { flex: 1, minHeight: 44, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.navy },
  educationCardPrimaryActionPaired: { borderRadius: 14, gap: 6 },
  educationCardPrimaryText: { color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '900' },
  educationCardManageAction: { minHeight: 44, borderRadius: 15, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: 1, borderColor: '#DEE3F4' },
  educationCardManageText: { color: colors.navy, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },

  actionsRow: { flexDirection: 'row', gap: 14, marginBottom: 10 },
  heroCard: { borderRadius: 28, padding: 15, marginBottom: 12, overflow: 'hidden', ...shadow.soft },
  heroCardCompact: { padding: 13, borderRadius: 25 },
  heroOrbLarge: { position: 'absolute', width: 245, height: 245, borderRadius: 123, right: -124, top: -105, backgroundColor: 'rgba(58,93,145,0.24)' },
  heroOrbSmall: { position: 'absolute', width: 130, height: 130, borderRadius: 65, left: -68, bottom: -70, backgroundColor: 'rgba(102,81,199,0.14)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heroGreetingRow: { minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroGreeting: { color: '#FFFFFF', fontSize: 13, lineHeight: 17, fontWeight: '800', flexShrink: 1 },
  heroGreetingName: { color: '#FF8A78', fontWeight: '900' },
  heroTopActions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  heroPulsePill: { minHeight: 40, maxWidth: 118, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 16, backgroundColor: 'rgba(4,20,42,0.34)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  heroPulsePillCompact: { maxWidth: 98, paddingHorizontal: 7 },
  heroPulseCopy: { minWidth: 0, flexShrink: 1 },
  heroPulseKicker: { color: 'rgba(255,255,255,0.60)', fontSize: 8, lineHeight: 10, fontWeight: '900', letterSpacing: 0.65 },
  heroPulseText: { color: '#A8E9C4', fontSize: 10, lineHeight: 13, fontWeight: '900' },
  heroPulseDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70D59B', marginLeft: 'auto' },
  heroAlertButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  heroAlertBadge: { position: 'absolute', right: -2, top: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 2, borderColor: '#0B2347' },
  heroAlertBadgeText: { color: '#FFFFFF', fontSize: 8.5, lineHeight: 10, fontWeight: '900' },
  heroMainRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 8 },
  heroMainRowCompact: { gap: 5, marginTop: 7 },
  heroIdentityBlock: { width: 120, minWidth: 0, paddingTop: 2 },
  heroIdentityBlockTight: { width: '100%', flex: 1 },
  heroGraphicWrap: { flex: 1, minWidth: 0, justifyContent: 'center' },
  heroGraphicWrapCompact: { opacity: 0.92, transform: [{ scale: 0.92 }] },
  heroKicker: { color: 'rgba(255,255,255,0.76)', fontWeight: '900', fontSize: 12, lineHeight: 16 },
  heroCode: { color: '#FFFFFF', fontSize: 44, lineHeight: 47, fontWeight: '900', letterSpacing: -1.8, marginTop: 1 },
  heroShiftLabel: { color: '#FFFFFF', fontSize: 13.5, lineHeight: 17, fontWeight: '900', marginTop: 1 },
  heroTimeRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  heroTime: { color: 'rgba(255,255,255,0.86)', fontSize: 11.5, lineHeight: 15, fontWeight: '800', flexShrink: 1 },
  heroChipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 },
  heroChipCoral: { minHeight: 30, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.coral },
  heroChipCoralText: { color: '#FFFFFF', fontSize: 10.5, lineHeight: 13, fontWeight: '900' },
  heroChipLavender: { minHeight: 30, borderRadius: 999, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#6E65D4' },
  heroChipLavenderText: { color: '#FFFFFF', fontSize: 10.5, lineHeight: 14, fontWeight: '900', maxWidth: 115 },
  heroChipNeutral: { maxWidth: '48%', minHeight: 30, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  heroChipNeutralText: { color: '#D9E8FA', fontSize: 10.5, lineHeight: 14, fontWeight: '800', flexShrink: 1 },
  heroTraineeBox: { marginTop: 7, alignSelf: 'stretch', minHeight: 36, flexDirection: 'row', alignItems: 'flex-start', gap: 7, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: 'rgba(78,139,197,0.16)', borderWidth: 1, borderColor: 'rgba(191,228,255,0.16)' },
  heroTraineeText: { color: '#D8EEFF', fontSize: 11.5, lineHeight: 16, fontWeight: '800', flexShrink: 1 },
  heroRosterDetails: { flexShrink: 1, gap: 2 },
  heroFooterMeta: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  heroDate: { color: 'rgba(255,255,255,0.66)', fontSize: 11.5, lineHeight: 15, fontWeight: '800', flexShrink: 1 },
  heroStatus: { minHeight: 27, paddingHorizontal: 9, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(60,155,115,0.16)' },
  heroStatusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70D59B' },
  heroStatusText: { color: '#BFF2D7', fontSize: 10.5, lineHeight: 14, fontWeight: '900' },
  instrumentCard: { width: '100%', minHeight: 154, borderRadius: 22, borderWidth: 1, padding: 10, overflow: 'hidden' },
  instrumentTopRow: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 5 },
  instrumentIcon: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  instrumentTitle: { color: colors.navy, fontSize: 13, lineHeight: 16, fontWeight: '900', flex: 1, minWidth: 0, letterSpacing: -0.2 },
  instrumentTitleSingle: { fontSize: 12, lineHeight: 15, letterSpacing: -0.35 },
  instrumentValue: { color: colors.navy, fontSize: 18, lineHeight: 22, fontWeight: '900', letterSpacing: -0.35, marginTop: 6 },
  instrumentSub: { color: '#53657B', fontSize: 11.5, lineHeight: 15, fontWeight: '800', marginTop: 3 },
  instrumentMeta: { color: '#6C7B8D', fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  instrumentGraphicWrap: { minHeight: 48, marginTop: 'auto', paddingTop: 7 },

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
  homeSectionHeader: { minHeight: 48, marginTop: 5, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  homeSectionTitleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  homeSectionTitle: { color: colors.navy, fontSize: 17, lineHeight: 21, fontWeight: '900', letterSpacing: -0.2 },
  homeSectionAction: { minHeight: 44, minWidth: 62, paddingHorizontal: 4, alignItems: 'flex-end', justifyContent: 'center' },
  homeSectionActionText: { color: colors.coral, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  attentionCard: { minHeight: 74, flexDirection: 'row', gap: 11, alignItems: 'center', backgroundColor: '#FFF9EC', borderRadius: 20, borderWidth: 1, borderColor: '#F1DCB0', paddingHorizontal: 13, paddingVertical: 11, marginBottom: 8 },
  attentionIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0C9' },
  attentionCopy: { flex: 1, minWidth: 0 },
  attentionTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  attentionSub: { color: '#6C6F72', fontSize: 12, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  attentionCount: { minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7E4B8' },
  attentionCountText: { color: '#8D5A15', fontSize: 11.5, lineHeight: 14, fontWeight: '900' },
  requestListCard: { backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 20, paddingHorizontal: 11, marginBottom: 14, overflow: 'hidden' },
  requestRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  requestRowLast: { borderBottomWidth: 0 },
  requestIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  requestCopy: { flex: 1, minWidth: 0 },
  requestTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  requestSub: { color: '#667386', fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 3 },
  requestStatusPill: { maxWidth: 108, minHeight: 28, borderRadius: 999, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, flexShrink: 1 },
  requestStatusText: { fontSize: 11.5, lineHeight: 14, fontWeight: '900', flexShrink: 1 },
  summaryCard: { borderRadius: 24, backgroundColor: colors.navy, paddingVertical: 18, paddingHorizontal: 10, flexDirection: 'row', marginBottom: 10, ...shadow.soft },
  summaryItem: { flex: 1, alignItems: 'center', borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.10)' },
  summaryValue: { color: '#fff', fontSize: 24, fontWeight: '900' },
  summaryLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '800', marginTop: 4 },
});
const s = baseScreenStyles;
