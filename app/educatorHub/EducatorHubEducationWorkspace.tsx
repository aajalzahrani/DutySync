import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import Ionicons from '../icons/DutySyncIonicons';
import AdaptiveGrid from '../components/AdaptiveGrid';
import { PremiumCard } from '../DutySyncUI';
import { colors } from '../theme';
import { useAppSession } from '../session/AppSessionContext';
import { educatorCoverageScope, loadEducatorHubEducationCoverageSnapshot } from './educatorHubService';
import { addIsoDateDays } from '../shiftTiming';
import { getEducationIdealCount, normalizeCoverageSettings } from '../coverageSettings';
import { buildDashboardContext } from '../dashboard/dashboardContext';
import { buildEducationCalendarContext, selectEducationCoverageForDate } from '../dashboard/educationCalendarContext';
import { selectCoverageDayWithEventImpacts } from '../dashboard/coverage/coverageSelectors';
import type { CoverageDay, DashboardEventImpact, OnDutyStaffMember, OrienteeStaffMember, SelectedCoverageTile } from '../dashboard/coverage/coverageTypes';
import {
  selectOperationalRosterCoverage,
} from '../educationOperations/operationalCoverageData';
import EducationTrainerWorkspace from './EducationTrainerWorkspace';
import { scheduleChangeAffectsDates, subscribeToScheduleChanges } from '../scheduleChangeSignal';

const EDUCATOR_HUB_EDUCATION_CACHE_MS = 60 * 1000;
const HIT_SLOP_8 = { top: 8, bottom: 8, left: 8, right: 8 };
type EducationCoverageTile = SelectedCoverageTile & { dataUnavailable: boolean };

type EducatorHubEducationWorkspaceData = Readonly<{
  contextDateKey: string;
  settings: any;
  tiles: readonly EducationCoverageTile[];
}>;

let educatorHubEducationCache: { key: string; cachedAt: number; value: EducatorHubEducationWorkspaceData } | null = null;
let educatorHubEducationInFlight: { key: string; promise: Promise<EducatorHubEducationWorkspaceData> } | null = null;

function safeNumber(value: any) { const n = Number(value); return Number.isFinite(n) ? n : 0; }
function percentOf(value: number, target: number) { return target > 0 ? Math.max(0, Math.min(999, Math.round((value / target) * 100))) : 0; }
function formatDateKey(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return String(value || 'Not available');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return months[Math.max(0, Number(match[2]) - 1)] + ' ' + Number(match[3]);
}
function educationCacheKey(identity: string, dateKey: string) {
  const actor = String(identity || '').trim();
  const date = String(dateKey || '').trim();
  return actor && date ? actor + ':' + date : '';
}
function emptyCoverageDay(date: string): CoverageDay {
  return { date, activeShift: 'day', onDutyStaffDay: [], onDutyStaffNight: [], coverageStaff: [], orienteeStaff: [] } as CoverageDay;
}
function buildEducationTile(
  title: 'Today 9D' | 'Tomorrow 9D' | 'Upcoming 9D',
  icon: string,
  selection: any,
  ideal: number,
  available = true,
): EducationCoverageTile {
  const day = (selection.coverageDay || emptyCoverageDay(selection.dateKey)) as CoverageDay;
  const educationStaff = [...selection.educationStaff] as OnDutyStaffMember[];
  const orientees = [...selection.orientees] as OrienteeStaffMember[];
  const coverageDay = { ...day, date: selection.dateKey, educator9D: educationStaff.length, orienteeStaff: orientees } as CoverageDay;
  return {
    title, area: 'educator9d', shift: 'education', value: educationStaff.length, ideal, icon, dataUnavailable: !available,
    date: selection.dateKey, staff: educationStaff,
    allShiftStaff: [...(day.onDutyStaffDay || []), ...(day.onDutyStaffNight || []), ...(day.coverageStaff || [])],
    coverageDay, orienteeStaff: orientees, rosterCount: educationStaff.length, adjustmentDelta: 0,
  };
}

async function loadEducatorHubEducationWorkspaceData(input: { userRole: any; cacheIdentity: string; force?: boolean }): Promise<EducatorHubEducationWorkspaceData> {
  const dashboardContext = buildDashboardContext({ now: new Date(), userRole: input.userRole });
  const calendar = buildEducationCalendarContext(dashboardContext.educationCalendarDateKey);
  const upcomingDateKey = addIsoDateDays(calendar.todayDateKey, 2);
  const dates = [calendar.todayDateKey, calendar.tomorrowDateKey, upcomingDateKey];
  const key = educationCacheKey(input.cacheIdentity, calendar.todayDateKey);
  const now = Date.now();
  if (!input.force && key && educatorHubEducationCache?.key === key && now - educatorHubEducationCache.cachedAt < EDUCATOR_HUB_EDUCATION_CACHE_MS) return educatorHubEducationCache.value;
  if (!input.force && key && educatorHubEducationInFlight?.key === key) return educatorHubEducationInFlight.promise;

  const promise = (async () => {
    const snapshot = await loadEducatorHubEducationCoverageSnapshot();
    if (snapshot.contextDateKey !== calendar.todayDateKey) throw new Error('Education coverage unavailable');
    const { docsByDate, impactMap, settings: rawSettings, availabilityByDate } = snapshot;
    const coverageDays = selectOperationalRosterCoverage(dashboardContext, docsByDate, dates).weeklyCoverage.map((day) =>
      selectCoverageDayWithEventImpacts(day, (impactMap[day.date] || []) as DashboardEventImpact[])
    );
    const settings = normalizeCoverageSettings(rawSettings);
    const selections = dates.map((date) => selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>(coverageDays, date));
    const ideal = getEducationIdealCount(settings);
    return Object.freeze({
      contextDateKey: calendar.todayDateKey,
      settings,
      tiles: Object.freeze([
        buildEducationTile('Today 9D', 'school-outline', selections[0], ideal, availabilityByDate[dates[0]] === true),
        buildEducationTile('Tomorrow 9D', 'calendar-number-outline', selections[1], ideal, availabilityByDate[dates[1]] === true),
        buildEducationTile('Upcoming 9D', 'calendar-outline', selections[2], ideal, availabilityByDate[dates[2]] === true),
      ]),
    });
  })();
  if (key) educatorHubEducationInFlight = { key, promise };
  try {
    const value = await promise;
    if (key && educatorHubEducationInFlight?.promise === promise) educatorHubEducationCache = { key, cachedAt: Date.now(), value };
    return value;
  } finally {
    if (key && educatorHubEducationInFlight?.promise === promise) educatorHubEducationInFlight = null;
  }
}

type EducationTileTitle = 'Today 9D' | 'Tomorrow 9D' | 'Upcoming 9D';

let educatorHubEducationDateInFlight: { key: string; promise: Promise<SelectedCoverageTile | null> } | null = null;

function isEducationTileTitle(value: any): value is EducationTileTitle {
  return value === 'Today 9D' || value === 'Tomorrow 9D' || value === 'Upcoming 9D';
}

async function loadEducatorHubEducationTileData(input: {
  userRole: any;
  cacheIdentity: string;
  tile: SelectedCoverageTile;
  settings: any;
}): Promise<SelectedCoverageTile | null> {
  const title = input.tile.title;
  if (!isEducationTileTitle(title)) return null;
  const dashboardContext = buildDashboardContext({ now: new Date(), userRole: input.userRole });
  const calendar = buildEducationCalendarContext(dashboardContext.educationCalendarDateKey);
  const expectedDate = title === 'Today 9D'
    ? calendar.todayDateKey
    : title === 'Tomorrow 9D'
      ? calendar.tomorrowDateKey
      : addIsoDateDays(calendar.todayDateKey, 2);
  const date = String(input.tile.date || '').trim();
  if (!date || date !== expectedDate) return null;

  const key = `${educationCacheKey(input.cacheIdentity, calendar.todayDateKey)}:${title}:${date}`;

  const promise: Promise<SelectedCoverageTile | null> = (async () => {
    const snapshot = await loadEducatorHubEducationCoverageSnapshot();
    if (snapshot.contextDateKey !== calendar.todayDateKey || snapshot.availabilityByDate[date] !== true) throw new Error('Education coverage unavailable');
    const { docsByDate, impactMap } = snapshot;
    const baseDay = selectOperationalRosterCoverage(dashboardContext, docsByDate, [date]).weeklyCoverage[0] || emptyCoverageDay(date);
    const adjustedDay = selectCoverageDayWithEventImpacts(baseDay, (impactMap[date] || []) as DashboardEventImpact[]);
    const selection = selectEducationCoverageForDate<OnDutyStaffMember, OrienteeStaffMember, CoverageDay>([adjustedDay], date);
    return buildEducationTile(title, String(input.tile.icon || 'school-outline'), selection, getEducationIdealCount(input.settings));
  })();

  educatorHubEducationDateInFlight = { key, promise };
  try {
    return await promise;
  } finally {
    if (educatorHubEducationDateInFlight?.promise === promise) educatorHubEducationDateInFlight = null;
  }
}

function EducationDayTile({ label, icon, tile, ideal, onPress }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.hubEducation);
  const s = appearance.styles;
  const unavailable = !tile || tile.dataUnavailable === true;
  const staffCount = Math.max(0, safeNumber(tile?.value));
  const target = Math.max(0, safeNumber(ideal));
  const orienteeCount = Array.isArray(tile?.orienteeStaff) ? tile.orienteeStaff.length : 0;
  const good = target > 0 && staffCount >= target;
  const statusColor = target <= 0 ? colors.blue : good ? colors.sage : colors.coral;
  const statusText = unavailable ? 'Not available' : target <= 0 ? 'No target' : good ? 'On target' : 'Short ' + Math.max(0, target - staffCount);
  return (
    <TouchableOpacity style={s.educationDayTile} onPress={onPress} disabled={unavailable} activeOpacity={0.88} hitSlop={HIT_SLOP_8} accessibilityRole="button" accessibilityLabel={unavailable ? label + ' not available' : label + ' education, ' + staffCount + ' of ' + target + ' educators, ' + orienteeCount + ' orientees. View 9D details'}>
      <View style={s.educationDayTop}><View style={s.educationDayIcon}><Ionicons name={icon} size={17} color={appearance.color(colors.purple, 'info')} /></View><View style={s.educationCodePill}><Text style={s.educationCodePillText}>9D</Text></View></View>
      <Text style={s.educationDayTitle}>{label}</Text><Text style={s.educationDayDate}>{formatDateKey(tile?.date || '')}</Text>
      <View style={s.educationMetricLine}><View style={s.educationStaffMetric}><Text style={s.educationStaffValue}>{unavailable ? '—' : staffCount}</Text><Text style={s.educationStaffTarget}>/{target}</Text></View><View style={s.educationOrienteePill}><Ionicons name="people-outline" size={12} color={appearance.color(colors.purple, 'info')} /><Text style={s.educationOrienteePillText}>{unavailable ? '—' : orienteeCount}</Text></View></View>
      <Text style={[s.educationDayStatus, { color: statusColor }]}>{statusText}</Text>
    </TouchableOpacity>
  );
}

export function EducatorHubEducationWorkspace({ user, navigation, cacheIdentity, onTodayCoverageReady }: { user: any; navigation?: any; cacheIdentity: string; onTodayCoverageReady?: (tile: SelectedCoverageTile | null) => void }) {
  const session = useAppSession();
  const [calendarDateKey, setCalendarDateKey] = useState(() => buildDashboardContext({ now: new Date(), userRole: user?.role }).educationCalendarDateKey);
  cacheIdentity = `${session.authUid}:${session.viewAsKey}:${cacheIdentity}:${educatorCoverageScope()}:${calendarDateKey}`;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const watchNextDate = () => {
      const now = new Date();
      const date = buildDashboardContext({ now, userRole: user?.role }).educationCalendarDateKey;
      setCalendarDateKey(date);
      const nextMidnight = Date.parse(`${addIsoDateDays(date, 1)}T00:00:00+03:00`);
      timer = setTimeout(watchNextDate, Math.max(1000, nextMidnight - now.getTime() + 1000));
    };
    watchNextDate();
    return () => clearTimeout(timer);
  }, [user?.role]);
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.hubEducation);
  const s = appearance.styles;
  const [data, setData] = useState<EducatorHubEducationWorkspaceData | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<SelectedCoverageTile | null>(null);
  const requestRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const onTodayCoverageReadyRef = useRef(onTodayCoverageReady);
  const visibleData = loadedIdentity === cacheIdentity && data?.contextDateKey === buildDashboardContext({ now: new Date(), userRole: user?.role }).educationCalendarDateKey ? data : null;
  const settings = visibleData?.settings || normalizeCoverageSettings(null);
  const todayTile = visibleData?.tiles?.[0] || null;

  useEffect(() => { onTodayCoverageReadyRef.current = onTodayCoverageReady; }, [onTodayCoverageReady]);

  function commitWorkspaceData(next: EducatorHubEducationWorkspaceData) {
    setData(next); setLoadedIdentity(cacheIdentity); setError('');
    onTodayCoverageReadyRef.current?.(next.tiles[0]?.dataUnavailable ? null : next.tiles[0] || null);
    setSelected((current) => current ? next.tiles.find((tile) => !tile.dataUnavailable && tile.title === current.title && tile.date === current.date) || null : null);
  }

  async function refreshWorkspace(force = false): Promise<EducatorHubEducationWorkspaceData | null> {
    const requestId = ++requestRef.current;
    if (force) setRefreshing(true); else setLoading(true);
    setError('');
    if (loadedIdentity !== cacheIdentity) setSelected(null);
    try {
      const next = await loadEducatorHubEducationWorkspaceData({ userRole: user?.role, cacheIdentity, force });
      if (requestId !== requestRef.current) return null;
      commitWorkspaceData(next);
      return next;
    } catch (loadError: any) {
      if (requestId !== requestRef.current) return null;
      console.log('Educator Hub Education workspace load error:', loadError);
      setData(null); setSelected(null); educatorHubEducationCache = null;
      onTodayCoverageReadyRef.current?.(null);
      setLoadedIdentity(cacheIdentity); setError('Could not load Education coverage. Please try again.');
      return null;
    } finally {
      if (requestId === requestRef.current) { setLoading(false); setRefreshing(false); hasLoadedRef.current = true; }
    }
  }
  useEffect(() => { hasLoadedRef.current = false; void refreshWorkspace(false); return () => { requestRef.current += 1; }; }, [cacheIdentity, user?.role]);
  useEffect(() => navigation?.addListener?.('focus', () => { if (hasLoadedRef.current) void refreshWorkspace(true); }), [navigation, cacheIdentity, user?.role]);

  useEffect(() => {
    const dashboardContext = buildDashboardContext({ now: new Date(), userRole: user?.role });
    const calendar = buildEducationCalendarContext(dashboardContext.educationCalendarDateKey);
    const watchedDates = [calendar.todayDateKey, calendar.tomorrowDateKey, addIsoDateDays(calendar.todayDateKey, 2)];
    return subscribeToScheduleChanges(
      (signal) => {
        if (!scheduleChangeAffectsDates(signal, watchedDates)) return;
        void refreshWorkspace(true);
      },
      (listenerError) => console.log('Educator Hub Education schedule change listener error:', listenerError),
    );
  }, [cacheIdentity, user?.role]);

  async function refreshEducationTile(tile: SelectedCoverageTile, requirePostMutationFresh = false): Promise<SelectedCoverageTile | null> {
    const currentData = loadedIdentity === cacheIdentity ? data : null;
    if (!currentData) return null;
    const requestId = ++requestRef.current;
    setRefreshing(true);
    setError('');
    try {
      const currentKey = educationCacheKey(cacheIdentity, currentData.contextDateKey);
      const ongoingFull = currentKey && educatorHubEducationInFlight?.key === currentKey
        ? educatorHubEducationInFlight.promise
        : null;
      if (ongoingFull) {
        const next = await ongoingFull;
        if (requestId !== requestRef.current) return null;
        if (!requirePostMutationFresh) {
          commitWorkspaceData(next);
          return next.tiles.find((item) => item.title === tile.title && item.date === tile.date)
            || next.tiles.find((item) => item.title === tile.title)
            || null;
        }
      }

      const freshTile = await loadEducatorHubEducationTileData({ userRole: user?.role, cacheIdentity, tile, settings: currentData.settings });
      if (requestId !== requestRef.current) return null;
      if (!freshTile) {
        const next = await loadEducatorHubEducationWorkspaceData({ userRole: user?.role, cacheIdentity, force: true });
        if (requestId !== requestRef.current) return null;
        commitWorkspaceData(next);
        return next.tiles.find((item) => item.title === tile.title) || null;
      }

      const next = Object.freeze({
        ...currentData,
        tiles: Object.freeze(currentData.tiles.map((item) => item.title === freshTile.title && item.date === freshTile.date ? { ...freshTile, dataUnavailable: false } : item)),
      });
      commitWorkspaceData(next);
      if (currentKey && educatorHubEducationCache?.key === currentKey) {
        educatorHubEducationCache = { ...educatorHubEducationCache, value: next };
      }
      return freshTile;
    } catch (loadError: any) {
      if (requestId !== requestRef.current) return null;
      console.log('Educator Hub selected Education day refresh error:', loadError);
      setSelected(null); setData(null); educatorHubEducationCache = null;
      onTodayCoverageReadyRef.current?.(null);
      setError('Could not refresh this Education day. Please try again.');
      return null;
    } finally {
      if (requestId === requestRef.current) { setRefreshing(false); hasLoadedRef.current = true; }
    }
  }

  async function openEducationTile(tile: SelectedCoverageTile) {
    const freshTile = await refreshEducationTile(tile);
    setSelected(freshTile);
  }

  const todayEducators = todayTile && !todayTile.dataUnavailable ? Math.max(0, safeNumber(todayTile.value)) : '—';
  const todayOrientees = todayTile && !todayTile.dataUnavailable ? (Array.isArray(todayTile.orienteeStaff) ? todayTile.orienteeStaff.length : 0) : '—';
  return (
    <View style={s.educatorHubEducationWrap} testID="educator-hub-education-workspace">
      <View style={s.educatorHubEducationHero}><View pointerEvents="none" style={s.educatorHubEducationOrbA} /><View pointerEvents="none" style={s.educatorHubEducationOrbB} />
        <View style={s.educatorHubEducationHeroTop}><View style={s.educatorHubEducationIdentity}><View style={s.educatorHubEducationHeroIcon}><Ionicons name="school-outline" size={24} color="#FFFFFF" /></View><View style={s.educatorHubEducationHeroCopy}><Text style={s.educatorHubEducationKicker}>EDUCATOR HUB</Text><Text style={s.educatorHubEducationTitle}>9D Education</Text></View></View><View style={s.educatorHubEducationLivePill}><View style={s.educatorHubEducationLiveDot} /><Text style={s.educatorHubEducationLiveText}>CURRENT</Text></View></View>
        <View style={s.educatorHubEducationMetrics}>{[{label:'TODAY 9D',value:todayEducators},{label:'ORIENTEES',value:todayOrientees}].map((metric,index)=><View key={metric.label} style={[s.educatorHubEducationMetric,index>0&&s.educatorHubEducationMetricDivider]}><Text style={s.educatorHubEducationMetricValue}>{metric.value}</Text><Text style={s.educatorHubEducationMetricLabel} numberOfLines={1}>{metric.label}</Text></View>)}</View>
      </View>
      <PremiumCard style={s.educatorHubEducationDaysCard}><View style={s.educatorHubEducationDaysHead}><View style={s.educatorHubEducationDaysCopy}><Text style={s.educatorHubEducationDaysTitle}>9D Coverage</Text></View><TouchableOpacity style={[s.educatorHubEducationRefresh,(refreshing||loading)&&s.educatorHubEducationRefreshDisabled]} onPress={()=>void refreshWorkspace(true)} disabled={refreshing||loading} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel="Refresh Education coverage" hitSlop={HIT_SLOP_8}>{refreshing||loading?<ActivityIndicator size="small" color={appearance.color(colors.navy, 'text')}/>:<Ionicons name="refresh-outline" size={20} color={appearance.color(colors.navy, 'text')}/>}</TouchableOpacity></View>
        {loading&&!visibleData?<View style={s.educatorHubEducationLoading}><ActivityIndicator color={appearance.color(colors.purple, 'info')}/><Text style={s.educatorHubEducationLoadingText}>Loading Education coverage...</Text></View>:visibleData?<AdaptiveGrid minItemWidth={86} maxColumns={3} gap={8} style={s.educatorHubEducationGrid} testID="educator-hub-education-grid">{visibleData.tiles.map((tile,index)=><EducationDayTile key={tile.title} label={index===0?'Today':index===1?'Tomorrow':'Upcoming'} icon={tile.icon} tile={tile} ideal={getEducationIdealCount(settings)} onPress={()=>void openEducationTile(tile)}/>)}</AdaptiveGrid>:<View style={s.educatorHubEducationEmpty}><Ionicons name="cloud-offline-outline" size={23} color={appearance.color(colors.coral, 'accent')}/><Text style={s.educatorHubEducationEmptyTitle}>Education coverage unavailable</Text><Text style={s.educatorHubEducationEmptyText}>Education coverage is unavailable right now.</Text><TouchableOpacity style={s.educatorHubEducationRetry} onPress={()=>void refreshWorkspace(true)} activeOpacity={0.84} accessibilityRole="button"><Text style={s.educatorHubEducationRetryText}>Try again</Text></TouchableOpacity></View>}
        {!!error&&!!visibleData?<View style={s.educatorHubEducationInlineError}><Ionicons name="alert-circle-outline" size={17} color={appearance.color(colors.coral, 'accent')}/><Text style={s.educatorHubEducationInlineErrorText}>Couldn't refresh. Showing the latest available information.</Text></View>:null}
      </PremiumCard>
      <EducationTrainerWorkspace selected={loadedIdentity===cacheIdentity?selected:null} user={user} navigation={navigation} onChanged={()=>{ if (selected) void refreshEducationTile(selected, true); }} onClose={()=>setSelected(null)} />
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  educatorHubEducationWrap:{width:'100%',marginBottom:14}, educatorHubEducationHero:{minHeight:178,borderRadius:28,backgroundColor:colors.navy,paddingHorizontal:16,paddingTop:17,paddingBottom:15,marginBottom:12,overflow:'hidden'}, educatorHubEducationOrbA:{position:'absolute',width:188,height:188,borderRadius:94,right:-54,top:-72,backgroundColor:'rgba(164,147,255,0.13)'}, educatorHubEducationOrbB:{position:'absolute',width:126,height:126,borderRadius:63,left:-42,bottom:-64,backgroundColor:'rgba(244,116,99,0.10)'}, educatorHubEducationHeroTop:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10}, educatorHubEducationIdentity:{flex:1,minWidth:0,flexDirection:'row',alignItems:'flex-start',gap:11}, educatorHubEducationHeroIcon:{width:50,height:50,borderRadius:18,backgroundColor:'rgba(255,255,255,0.12)',alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'rgba(255,255,255,0.12)'}, educatorHubEducationHeroCopy:{flex:1,minWidth:0}, educatorHubEducationKicker:{color:'#CFC6FF',fontSize:10.5,lineHeight:13,fontWeight:'900',letterSpacing:1.05}, educatorHubEducationTitle:{color:'#FFFFFF',fontSize:20.5,lineHeight:25,fontWeight:'900',letterSpacing:-0.35,marginTop:4}, educatorHubEducationSub:{color:'rgba(255,255,255,0.72)',fontSize:12.5,lineHeight:18,fontWeight:'700',marginTop:5}, educatorHubEducationLivePill:{minHeight:30,borderRadius:999,backgroundColor:'rgba(255,255,255,0.10)',flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:9,borderWidth:1,borderColor:'rgba(255,255,255,0.09)'}, educatorHubEducationLiveDot:{width:7,height:7,borderRadius:4,backgroundColor:'#91D3AE'}, educatorHubEducationLiveText:{color:'#FFFFFF',fontSize:9.5,lineHeight:12,fontWeight:'900',letterSpacing:0.65}, educatorHubEducationMetrics:{minHeight:62,marginTop:14,borderRadius:20,backgroundColor:'rgba(255,255,255,0.075)',flexDirection:'row',alignItems:'stretch',overflow:'hidden'}, educatorHubEducationMetric:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center',paddingHorizontal:5,paddingVertical:9}, educatorHubEducationMetricDivider:{borderLeftWidth:1,borderLeftColor:'rgba(255,255,255,0.10)'}, educatorHubEducationMetricValue:{color:'#FFFFFF',fontSize:22,lineHeight:26,fontWeight:'900'}, educatorHubEducationMetricLabel:{color:'rgba(255,255,255,0.62)',fontSize:9.2,lineHeight:12,fontWeight:'900',letterSpacing:0.35,marginTop:2}, educatorHubEducationDaysCard:{padding:12,marginBottom:0}, educatorHubEducationDaysHead:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:9}, educatorHubEducationDaysCopy:{flex:1,minWidth:0}, educatorHubEducationDaysKicker:{color:colors.purple,fontSize:10,lineHeight:12,fontWeight:'900',letterSpacing:0.9}, educatorHubEducationDaysTitle:{color:colors.text,fontSize:18,lineHeight:22,fontWeight:'900',marginTop:2}, educatorHubEducationDaysSub:{color:colors.mutedText,fontSize:11.5,lineHeight:15,fontWeight:'800',marginTop:2}, educatorHubEducationRefresh:{width:44,height:44,borderRadius:16,backgroundColor:colors.cream2,alignItems:'center',justifyContent:'center'}, educatorHubEducationRefreshDisabled:{opacity:0.62}, educatorHubEducationGrid:{}, educatorHubEducationLoading:{minHeight:126,alignItems:'center',justifyContent:'center',gap:9}, educatorHubEducationLoadingText:{color:colors.mutedText,fontSize:12.5,lineHeight:17,fontWeight:'800'}, educatorHubEducationEmpty:{minHeight:154,borderRadius:18,backgroundColor:'#FBFAFF',alignItems:'center',justifyContent:'center',paddingHorizontal:16,paddingVertical:15}, educatorHubEducationEmptyTitle:{color:colors.text,fontSize:14.5,lineHeight:19,fontWeight:'900',marginTop:7,textAlign:'center'}, educatorHubEducationEmptyText:{color:colors.mutedText,fontSize:11.5,lineHeight:16,fontWeight:'700',marginTop:3,textAlign:'center'}, educatorHubEducationRetry:{minHeight:44,borderRadius:14,backgroundColor:colors.navy,alignItems:'center',justifyContent:'center',paddingHorizontal:16,marginTop:11}, educatorHubEducationRetryText:{color:'#FFFFFF',fontSize:12.5,lineHeight:16,fontWeight:'900'}, educatorHubEducationInlineError:{minHeight:44,borderRadius:14,backgroundColor:'#FFF4F1',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10,marginTop:9}, educatorHubEducationInlineErrorText:{flex:1,minWidth:0,color:colors.coral,fontSize:11.5,lineHeight:16,fontWeight:'800'}, educationDayTile:{width:'100%',minWidth:0,minHeight:126,borderRadius:16,backgroundColor:'#FBFAFF',padding:8,borderWidth:0,shadowOpacity:0,elevation:0}, educationDayTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:5}, educationDayIcon:{width:29,height:29,borderRadius:10,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'}, educationCodePill:{minHeight:22,borderRadius:999,backgroundColor:'#EEF3F8',alignItems:'center',justifyContent:'center',paddingHorizontal:6,paddingVertical:3}, educationCodePillText:{color:colors.navy,fontSize:11.5,lineHeight:14,fontWeight:'900'}, educationDayTitle:{color:colors.text,fontSize:12.5,lineHeight:16,fontWeight:'900',marginTop:6}, educationDayDate:{color:colors.mutedText,fontSize:10.5,lineHeight:13,fontWeight:'800',marginTop:1}, educationMetricLine:{flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between',gap:5,marginTop:5}, educationStaffMetric:{flexDirection:'row',alignItems:'flex-end'}, educationStaffValue:{color:colors.text,fontSize:21,lineHeight:24,fontWeight:'900'}, educationStaffTarget:{color:colors.mutedText,fontSize:11.5,lineHeight:14,fontWeight:'800',marginBottom:1}, educationOrienteePill:{minHeight:24,borderRadius:999,backgroundColor:'#F0EDFF',flexDirection:'row',alignItems:'center',gap:3,paddingHorizontal:6,paddingVertical:4}, educationOrienteePillText:{color:colors.purple,fontSize:11.5,lineHeight:14,fontWeight:'900'}, educationDayStatus:{fontSize:12,lineHeight:15,fontWeight:'900',marginTop:4},
});
