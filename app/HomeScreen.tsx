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
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { RosterItem, toIsoDate, useRoster } from './useRoster';
import { useNotificationCenter } from './notifications/NotificationProvider';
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
import { getDemoRecentRequests, isDemoUser } from './demoData';
import { PersonnelFileRecord, loadPersonnelFileForUser } from './personnelFileService';
import { orienteeMatchesTrainer } from './orienteeUtils';
import { getShiftInfoForPeriod } from './shiftTiming';
import {
  createBoundedHomeRosterUploadLookup,
  selectTrustedHomeRosterUploadId,
} from './homeRosterUploadPolicy';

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
  const user = session.currentUser || route?.params?.user || {};
  const { width } = useWindowDimensions();
  const homeCardColumns = width >= 360 ? 2 : 1;
  const homeCardCellStyle = [s.homeCardCell, homeCardColumns === 1 && s.homeCardCellFull];
  const employeeId = user?.employeeId || user?.id || '';
  const { loading, todayShift, nextShift, nextOff, nextVacation } = useRoster(employeeId);
  const currentRole = roleKey(user?.role);
  const isOrientee = currentRole === 'orientee';
  const { unreadCount } = useNotificationCenter();

  const [recentRequests, setRecentRequests] = useState<RecentRequest[]>([]);
  const [requestStats, setRequestStats] = useState({ total: 0, approved: 0, pending: 0, rejected: 0 });
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [loadStatsContext, setLoadStatsContext] = useState<any>(null);
  const [heroTrainees, setHeroTrainees] = useState<Array<{ name: string; code: string }>>([]);
  const [personnelFile, setPersonnelFile] = useState<PersonnelFileRecord | null>(null);
  const [personnelFileCardEnabled, setPersonnelFileCardEnabled] = useState(false);
  const [loadingPersonnelFile, setLoadingPersonnelFile] = useState(false);
  const homeRefreshRef = useRef<{ key: string; startedAt: number; promise: Promise<void> | null } | null>(null);
  const showLoadStatsCard = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);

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
        isOrientee ? Promise.resolve() : loadRecentRequests(false),
        showLoadStatsCard && !loading ? loadLoadStatsContext() : Promise.resolve(),
        loadPersonnelFileCard(),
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
  }, [employeeId, navigation, showLoadStatsCard, isOrientee, loading, todayShift?.date, todayShift?.rosterType, todayShift?.shiftCode, todayShift?.uploadKey, nextShift?.uploadKey]);

  useEffect(() => {
    void loadHeroTrainees();
  }, [employeeId, todayShift?.date, todayShift?.shiftCode, todayShift?.rosterType]);

  async function loadLoadStatsContext() {
    const baseGroup = inferHomeLoadGroup(user, todayShift, nextShift);
    const shiftInfo = getHomeShiftInfo('this');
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
      setRecentRequests(demoRows);
      setRequestStats({ total: demoRows.length, approved: 1, pending: 1, rejected: 0 });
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

  async function loadHeroTrainees() {
    if (!employeeId || !todayShift?.shiftCode || !todayShift?.rosterType) {
      setHeroTrainees([]);
      return;
    }

    try {
      const shiftInfo = getHomeShiftInfo('this');
      const rosterTypes = ['cc', 'gc', 'admin', 'ambulatory'];
      const snaps = await Promise.all(
        rosterTypes.map((rosterType) => getDoc(doc(db, 'rosterDailyCoverage', `${shiftInfo.date}_${rosterType}`)))
      );

      const orienteeStaff = snaps.flatMap((snap) => {
        if (!snap.exists()) return [];
        const data: any = snap.data();
        return Array.isArray(data?.orienteeStaff) ? data.orienteeStaff : [];
      });

      const trainer = {
        employeeId: todayShift.employeeId,
        employeeIdNormalized: todayShift.employeeIdNormalized,
        employeeName: todayShift.employeeName,
        shiftCode: todayShift.shiftCode,
        shift: todayShift.shiftType === 'NIGHT_SHIFT' || todayShift.shiftType === 'SUPERVISOR_NIGHT' ? 'night' : 'day',
        rosterType: todayShift.rosterType,
        area: todayShift.rosterType,
      };

      const matches = orienteeStaff
        .filter((entry) => orienteeMatchesTrainer(trainer, entry, todayShift.rosterType, trainer.shift))
        .map((entry: any) => ({
          name: String(entry?.employeeName || '').trim(),
          code: String(entry?.orienteeCode || entry?.shiftCode || 'O').trim(),
        }))
        .filter((entry) => entry.name)
        .sort((a, b) => a.name.localeCompare(b.name, 'en'));

      setHeroTrainees(matches);
    } catch (error) {
      console.log('Home hero trainee load error:', error);
      setHeroTrainees([]);
    }
  }

  const nearestOffLeave = useMemo(() => chooseNearestOffLeave(nextVacation, nextOff), [nextVacation, nextOff]);

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        <AppHeader
          title={greeting()}
          subtitle={`${user?.fullName || 'Employee'}  ${formatRole(user?.role)}`}
          user={user}
          unreadCount={unreadCount}
          onBell={() => navigation.navigate('Alerts', { user })}
        />

        {loading ? (
          <View style={s.loader}><ActivityIndicator color={colors.coral} /></View>
        ) : (
          <>
            <TodayShiftCard item={todayShift} trainees={heroTrainees} />

            <View style={s.grid2}>
              <MiniShiftCard title="Next Duty" item={nextShift} empty="No upcoming shift" tone="purple" />
              <MiniShiftCard title="Nearest Off/Leave" item={nearestOffLeave} empty="No upcoming off or leave" tone="sage" />
            </View>

            <View style={s.homeCardGrid}>
              {personnelFileCardEnabled && (
                <View style={homeCardCellStyle}>
                  <PersonnelFileHomeCard
                    loading={loadingPersonnelFile}
                    file={personnelFile}
                    onPress={() => navigation.navigate('PersonnelFile', { user })}
                  />
                </View>
              )}

              {!isOrientee && (
                <>
                  <View style={homeCardCellStyle}>
                    <ActionTile
                      icon="calendar-outline"
                      title="Schedule Calendar"
                      subtitle="Monthly shift view"
                      tone="blue"
                      onPress={() => navigation.navigate('Calendar', { user })}
                    />
                  </View>
                  <View style={homeCardCellStyle}>
                    <ActionTile
                      icon="swap-horizontal-outline"
                      title="Shift Swap"
                      subtitle="Track & request"
                      tone="purple"
                      onPress={() => navigation.navigate('SwapInbox', { user })}
                    />
                  </View>
                </>
              )}

              <View style={homeCardCellStyle}>
                <ActionTile
                  icon="barcode-outline"
                  title="Respiratory Equipment"
                  subtitle="Scan, search and update device location"
                  tone="sage"
                  onPress={() => navigation.navigate('RespiratoryEquipment', { user })}
                />
              </View>

              {showLoadStatsCard && (
                <View style={homeCardCellStyle}>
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
                    <View style={{ flex: 1 }}>
                      <Text style={s.loadStatsTitle}>Load Status</Text>
                      <Text style={s.loadStatsSub}>{!loadStatsContext ? 'Loading schedule details...' : loadStatsContext?.isTransferred ? 'Loading schedule details...' : 'Enter schedule working hours'}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.mutedText} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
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

            {!isOrientee && (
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

function inferHomeLoadGroup(user: any, todayShift?: RosterItem | null, nextShift?: RosterItem | null) {
  const raw = [todayShift?.rosterType, nextShift?.rosterType, user?.loadStatsArea, user?.coverageArea, user?.area, user?.rosterType, user?.department, user?.unit, user?.roleScope]
    .map((v) => String(v || '').toLowerCase())
    .join(' ');
  if (/\bgc\b|general/.test(raw)) return 'gc';
  return 'cc';
}

function getHomeShiftInfo(period: 'this' | 'next') {
  return getShiftInfoForPeriod(period);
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

function TodayShiftCard({ item, trainees }: { item: RosterItem | null; trainees?: Array<{ name: string; code: string }> }) {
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
  scrollContent: { paddingBottom: 138 },
  loader: { paddingVertical: 80 },
  loaderSmall: { paddingVertical: 22 },
  grid2: { flexDirection: 'row', gap: 12, marginBottom: 2 },
  homeCardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 10 },
  homeCardCell: { width: '48.2%', minWidth: 0 },
  homeCardCellFull: { width: '100%' },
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
