import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useScreenAppearance } from '../appearance/premiumScreenAppearance';
import { premiumScreenSlots } from '../appearance/premiumScreenSlots';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import Ionicons from '../icons/DutySyncIonicons';
import { AppHeader, EmptyBox, PremiumCard, roleKey, ui } from '../DutySyncUI';
import AdaptiveGrid from '../components/AdaptiveGrid';
import DutySyncDateRangeCalendar from '../components/DutySyncDateRangeCalendar';
import { useAppSession } from '../session/AppSessionContext';
import { loadOperationalReportDay } from '../events/eventScheduleContext';
import { loadValidatedManpowerCoverage, type ManpowerDailyCoverage } from '../manpower/manpowerOperationalService';
import { projectOperationalPulse } from './operationalPulseProjection';
import { colors, shadow } from '../theme';
import { eventShiftIdentityColors } from '../events/eventExperienceTokens';
import PlanCapacityManager from './PlanCapacityManager';
import { riyadhOperationalContext } from '../events/eventDateRange';
import {
  addIsoDays,
  average,
  formatMetric,
  latestDataTimestamp,
  isPulseRangeCached,
  loadOperationsPulse,
  parseIsoDate,
  resolvePulseRange,
  selectPulseCoveragePoint,
  selectPulseEventDrivers,
  selectPulseEventReport,
  selectPulseGroupRangePoints,
  toIsoDate,
  type OperationsPulseData,
  type PulseEventDriver,
  type PulseGroup,
  type PulseGroupFilter,
  type PulseRangeMode,
  type PulseShift,
  type PulseShiftFilter,
} from './operationsPulseData';

const RANGE_OPTIONS: readonly { key: PulseRangeMode; label: string }[] = [
  { key: 'period', label: 'Period' },
  { key: 'custom', label: 'Custom Range' },
];
const GROUP_OPTIONS: readonly PulseGroupFilter[] = ['all', 'cc', 'gc', 'er'];
const SHIFT_OPTIONS: readonly PulseShiftFilter[] = ['all', 'day', 'night'];
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function shiftLabel(shift: PulseShiftFilter) {
  if (shift === 'all') return 'All Shifts';
  return shift === 'night' ? 'Night Shift' : 'Day Shift';
}

export default function OperationsPulseContent({
  user,
  navigation,
  embedded = false,
  presentation = 'mobile',
  contentBottomPadding = 32,
}: {
  user: any;
  navigation?: any;
  embedded?: boolean;
  presentation?: 'mobile' | 'web';
  contentBottomPadding?: number;
}) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const session = useAppSession();
  const canView = session.verificationStatus === 'verified'
    && ['owner', 'operation'].includes(roleKey(session.viewerUser?.role || session.currentUser?.role || user?.role));
  const accessKey = `${session.authUid}|${session.verificationStatus}|${session.viewerEmployeeId}|${session.isViewAsActive}|${session.isShowcaseActive}`;
  const { width } = useWindowDimensions();
  const wide = width >= 900 || presentation === 'web';
  const [rangeAnchorDate, setRangeAnchorDate] = useState(() => riyadhOperationalContext(new Date()).serviceDate);
  const [selectedDate, setSelectedDate] = useState(() => riyadhOperationalContext(new Date()).serviceDate);
  const [rangeMode, setRangeMode] = useState<PulseRangeMode>('period');
  const initialPeriod = useMemo(() => resolvePulseRange(riyadhOperationalContext(new Date()).serviceDate, 'period'), []);
  const [customStartDraft, setCustomStartDraft] = useState(initialPeriod.start);
  const [customEndDraft, setCustomEndDraft] = useState(initialPeriod.end);
  const [customStart, setCustomStart] = useState(initialPeriod.start);
  const [customEnd, setCustomEnd] = useState(initialPeriod.end);
  const [planCapacityVisible, setPlanCapacityVisible] = useState(false);
  const [group, setGroup] = useState<PulseGroupFilter>('all');
  const [shift, setShift] = useState<PulseShiftFilter>('all');
  const [loadedData, setData] = useState<OperationsPulseData | null>(null);
  const [loadedAccessKey, setLoadedAccessKey] = useState('');
  const data = loadedAccessKey === accessKey ? loadedData : null;
  const [loading, setLoading] = useState(canView);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const requestSequence = useRef(0);
  const range = useMemo(() => resolvePulseRange(rangeAnchorDate, rangeMode, customStart, customEnd), [customEnd, customStart, rangeAnchorDate, rangeMode]);

  const load = useCallback(async (refresh = false, retrySources = false) => {
    if (!canView) return;
    const requestId = ++requestSequence.current;
    try {
      setError('');
      const cachedRange = !refresh && isPulseRangeCached(range);
      if (refresh) setRefreshing(true);
      else if (!cachedRange) setLoading(true);
      const next = await loadOperationsPulse({ user, range, refresh, retrySources });
      if (requestId !== requestSequence.current) return;
      setData(next);
      setLoadedAccessKey(accessKey);
    } catch (loadError) {
      if (requestId !== requestSequence.current) return;
      console.log('Operations Pulse load error:', loadError);
      setError('DutySync could not load the operational report. Please try again.');
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [canView, range, user, accessKey]);

  useEffect(() => {
    void load(false);
    return () => { requestSequence.current++; };
  }, [load]);

  const operationalEnabled=canView && session.verificationStatus==='verified'
    && !session.isViewAsActive && !session.isShowcaseActive;
  const [operationalState,setOperationalState]=useState<{
    key:string;day:Awaited<ReturnType<typeof loadOperationalReportDay>>|null;
    models:Partial<Record<'DAY'|'NIGHT',ManpowerDailyCoverage>>;
  }>({key:'',day:null,models:{}});
  useEffect(()=>{
    if(!operationalEnabled)return;
    let active=true;
    const key=`${accessKey}:${selectedDate}`;
    void Promise.all([
      loadOperationalReportDay(selectedDate).catch(()=>null),
      loadValidatedManpowerCoverage({dateKey:selectedDate,shift:'DAY'}).catch(()=>null),
      loadValidatedManpowerCoverage({dateKey:selectedDate,shift:'NIGHT'}).catch(()=>null),
    ]).then(([day,dayModel,nightModel])=>{if(active)setOperationalState({key,day,
      models:{...(dayModel?{DAY:dayModel}:{}),...(nightModel?{NIGHT:nightModel}:{})}});});
    return()=>{active=false;};
  },[operationalEnabled,accessKey,selectedDate,data]);

  useEffect(() => {
    if (selectedDate < range.start || selectedDate > range.end) setSelectedDate(range.start);
  }, [range.end, range.start, selectedDate]);

  if (!canView) {
    return (
      <View style={embedded ? s.embeddedState : undefined}>
        <EmptyBox title="Access restricted" subtitle="Operations Pulse is currently available to Owner and Operation roles." />
      </View>
    );
  }

  const operationalCurrent=operationalEnabled && operationalState.key===`${accessKey}:${selectedDate}`;
  const projectedData=data?projectOperationalPulse(data,selectedDate,
    operationalCurrent?operationalState.day:null,operationalCurrent?operationalState.models:{}):null;
  const selected = selectPulseCoveragePoint(projectedData, selectedDate, group, shift);
  const selectedRosterAvailable = !!selected && selected.actual !== null;
  const groupPoints = selectPulseGroupRangePoints(projectedData, group, shift);
  const selectedDrivers = selectPulseEventDrivers(data, group, shift, selectedDate);
  const rangeDrivers = selectPulseEventDrivers(data, group, shift);
  const eventReport = selectPulseEventReport(data, group, shift);
  const clinic = data?.clinicsByDate?.[selectedDate];
  const completeness = buildCompleteness(data);
  const updatedAt = latestDataTimestamp(data);
  const selectedDateLabel = parseIsoDate(selectedDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  const body = (
    <ScrollView
      contentContainerStyle={[s.scrollContent, { paddingBottom: contentBottomPadding }, embedded && s.embeddedScroll, wide && s.wideScroll]}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true, false)} tintColor={appearanceColor(colors.coral, 'accent')} />}
    >
      {!embedded && presentation !== 'web' && (
        <AppHeader title="Operations Pulse" subtitle="Demand, staffing and operational impact" user={user} navigation={navigation} showBack />
      )}

      <ContextRail
        rangeMode={rangeMode}
        setRangeMode={(mode: PulseRangeMode) => {
          setRangeMode(mode);
          if (mode === 'custom') {
            const base = resolvePulseRange(rangeAnchorDate, 'period');
            setCustomStartDraft(base.start);
            setCustomEndDraft(base.end);
            setCustomStart(base.start);
            setCustomEnd(base.end);
          }
        }}
        group={group}
        setGroup={setGroup}
        shift={shift}
        setShift={setShift}
        rangeLabel={range.label}
        selectedDateLabel={selectedDateLabel}
        customStartDraft={customStartDraft}
        customEndDraft={customEndDraft}
        onApplyCustom={(nextStart: string, nextEnd: string) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextStart) || !/^\d{4}-\d{2}-\d{2}$/.test(nextEnd)) return;
          setCustomStartDraft(nextStart);
          setCustomEndDraft(nextEnd);
          setCustomStart(nextStart);
          setCustomEnd(nextEnd);
          setRangeAnchorDate(nextStart <= nextEnd ? nextStart : nextEnd);
          setSelectedDate(nextStart <= nextEnd ? nextStart : nextEnd);
        }}
        onPrevious={() => { const next = stepAnchor(rangeAnchorDate, rangeMode, -1); setRangeAnchorDate(next); setSelectedDate(next); }}
        onNext={() => { const next = stepAnchor(rangeAnchorDate, rangeMode, 1); setRangeAnchorDate(next); setSelectedDate(next); }}
        onToday={() => { const current = riyadhOperationalContext(new Date()); setRangeAnchorDate(current.serviceDate); setSelectedDate(current.serviceDate); setShift(current.shift); }}
        onManagePlan={roleKey(user?.role) === 'owner' ? () => setPlanCapacityVisible(true) : undefined}
        updating={loading && !!data}
      />

      {loading && !data ? <PulseLoading /> : error && !data ? (
        <ErrorState message={error} onRetry={() => void load(true, true)} />
      ) : data ? (
        <>
          {data.plan.source !== 'plan_baseline' && (
            <PlanSourceNotice source={data.plan.source} status={data.plan.baselineStatus} />
          )}

          {data.sourceState.coverage === 'ready' && data.sourceState.events === 'ready' ? (
            <>
              {selectedRosterAvailable ? (
                <>
                  <OperationalHero selected={selected} group={group} shift={shift} drivers={selectedDrivers} dateLabel={selectedDateLabel} />
                  <OperationalMap points={groupPoints} selectedDate={selectedDate} onSelectDate={setSelectedDate} />
                  <StaffingLoadSection data={data} group={group} shift={shift} points={groupPoints} />
                  <View style={[s.twoColumn, wide && s.twoColumnWide]}>
                    <WhyItChanged selected={selected} drivers={selectedDrivers} style={wide ? s.columnCard : undefined} />
                    <EventReportPanel rows={eventReport} group={group} shift={shift} style={wide ? s.columnCard : undefined} />
                  </View>
                </>
              ) : (
                <>
                  <SourceUnavailable
                    title="Staffing unavailable for this date"
                    message="Staffing information is unavailable for this date. Refresh or choose another date."
                    onRetry={() => void load(true, true)}
                  />
                  <OperationalMap points={groupPoints} selectedDate={selectedDate} onSelectDate={setSelectedDate} />
                </>
              )}
            </>
          ) : (
            <SourceUnavailable
              title="Coverage intelligence unavailable"
              message="Plan and Events must load successfully before DutySync can calculate Plan, Actual, and operational impact."
              onRetry={() => void load(true, true)}
            />
          )}

          <PeopleMovementSection data={data} />
          <LearningClinicalSection data={data} clinic={clinic} />
          <SourceHealthStrip data={data} completeness={completeness} />

          <View style={s.footerMeta}>
            <Ionicons name="sync-outline" size={15} color={appearanceColor(colors.mutedText, 'secondary')} />
            <Text style={s.footerMetaText}>
              {updatedAt ? `Latest Load Stats update ${new Date(updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Load Stats update time unavailable'}
            </Text>
          </View>
        </>
      ) : null}
    </ScrollView>
  );

  if (planCapacityVisible) {
    return (
      <PlanCapacityManager
        visible
        onClose={() => setPlanCapacityVisible(false)}
        user={user}
        anchorDate={rangeAnchorDate}
        onUpdated={() => void load(true, true)}
      />
    );
  }

  return body;
}

function ContextRail({
  rangeMode,
  setRangeMode,
  group,
  setGroup,
  shift,
  setShift,
  rangeLabel,
  selectedDateLabel,
  customStartDraft,
  customEndDraft,
  onApplyCustom,
  onPrevious,
  onNext,
  onToday,
  onManagePlan,
  updating,
}: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const [customRangeField, setCustomRangeField] = useState<'start' | 'end' | null>(null);

  return (
    <PremiumCard style={s.contextCard}>
      <View style={s.contextTop}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.contextEyebrow}>REPORTING WINDOW</Text>
          <Text style={s.contextTitle}>{rangeLabel}</Text>
          <View style={s.contextStatusRow}>
            <Text style={s.contextSub}>{selectedDateLabel} · {group.toUpperCase()} · {shiftLabel(shift)}</Text>
            {updating ? (
              <View style={s.contextUpdating}>
                <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.contextUpdatingText}>Updating</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={s.dateActions}>
          {rangeMode === 'period' && <IconButton icon="chevron-back" label="Previous period" onPress={onPrevious} />}
          <TouchableOpacity style={s.todayButton} onPress={onToday} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Text style={s.todayButtonText}>Current</Text>
          </TouchableOpacity>
          {rangeMode === 'period' && <IconButton icon="chevron-forward" label="Next period" onPress={onNext} />}
          {!!onManagePlan && <IconButton icon="options-outline" label="Plan Baseline and Capacity" onPress={onManagePlan} />}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filtersRow}>
        {RANGE_OPTIONS.map((option) => (
          <FilterChip
            key={option.key}
            label={option.label}
            selected={rangeMode === option.key}
            onPress={() => {
              setRangeMode(option.key);
              setCustomRangeField(option.key === 'custom' ? 'start' : null);
            }}
          />
        ))}
        <View style={s.filterDivider} />
        {GROUP_OPTIONS.map((option) => <FilterChip key={option} label={option.toUpperCase()} selected={group === option} onPress={() => setGroup(option)} />)}
        <View style={s.filterDivider} />
        {SHIFT_OPTIONS.map((option) => <ShiftFilterChip key={option} shift={option} selected={shift === option} onPress={() => setShift(option)} />)}
      </ScrollView>
      {rangeMode === 'custom' && (
        <>
          <View style={s.customRangeRow}>
            <View style={s.customDateField}>
              <Text style={s.customDateLabel}>FROM</Text>
              <TouchableOpacity
                style={[s.customDateButton, customRangeField === 'start' && s.customDateButtonActive]}
                onPress={() => setCustomRangeField('start')}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityState={{ selected: customRangeField === 'start' }}
              >
                <Ionicons name="calendar-outline" size={16} color={appearanceColor(colors.navy, 'text')} />
                <Text style={s.customDateButtonText}>{customStartDraft}</Text>
              </TouchableOpacity>
            </View>
            <View style={s.customRangeArrow}>
              <Ionicons name="arrow-forward" size={16} color={appearanceColor(colors.mutedText, 'secondary')} />
            </View>
            <View style={s.customDateField}>
              <Text style={s.customDateLabel}>TO</Text>
              <TouchableOpacity
                style={[s.customDateButton, customRangeField === 'end' && s.customDateButtonActive]}
                onPress={() => setCustomRangeField('end')}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityState={{ selected: customRangeField === 'end' }}
              >
                <Ionicons name="calendar-outline" size={16} color={appearanceColor(colors.navy, 'text')} />
                <Text style={s.customDateButtonText}>{customEndDraft}</Text>
              </TouchableOpacity>
            </View>
          </View>
          {!!customRangeField && (
            <DutySyncDateRangeCalendar
              key={`pulse-custom-range:${customRangeField}:${customStartDraft}:${customEndDraft}`}
              mode="range"
              title="Pulse Custom Range"
              subtitle="Choose the reporting window in one calendar."
              startDate={parseIsoDate(customStartDraft)}
              endDate={parseIsoDate(customEndDraft)}
              fallbackDate={parseIsoDate(customStartDraft)}
              initialField={customRangeField}
              startLabel="From"
              endLabel="To"
              applyLabel="Apply Range"
              onApplyRange={(startDate, endDate) => {
                onApplyCustom(toIsoDate(startDate), toIsoDate(endDate));
                setCustomRangeField(null);
              }}
              onClose={() => setCustomRangeField(null)}
            />
          )}
        </>
      )}
    </PremiumCard>
  );
}

function IconButton({ icon, label, onPress }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <TouchableOpacity style={s.iconButton} onPress={onPress} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={19} color={appearanceColor(colors.navy, 'text')} />
    </TouchableOpacity>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <TouchableOpacity
      style={[s.filterChip, selected && s.filterChipSelected]}
      onPress={onPress}
      activeOpacity={0.86}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[s.filterChipText, selected && s.filterChipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ShiftFilterChip({ shift, selected, onPress }: { shift: PulseShiftFilter; selected: boolean; onPress: () => void }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const identity = shift === 'all'
    ? { activeBorder: colors.navy, border: colors.lightBorder, activeBackground: colors.navy, background: colors.cream, activeText: '#FFFFFF', text: colors.navy, icon: colors.mutedText }
    : eventShiftIdentityColors[shift];
  const icon = shift === 'all' ? 'layers-outline' : shift === 'night' ? 'moon' : 'sunny';
  const label = shift === 'all' ? 'All' : shift === 'night' ? 'Night' : 'Day';
  return (
    <TouchableOpacity
      style={[
        s.filterChip,
        s.shiftFilterChip,
        { borderColor: selected ? identity.activeBorder : identity.border, backgroundColor: selected ? identity.activeBackground : identity.background },
      ]}
      onPress={onPress}
      activeOpacity={0.86}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${label} shift`}
    >
      <Ionicons name={icon} size={15} color={selected ? identity.activeText : identity.icon} />
      <Text style={[s.filterChipText, { color: selected ? identity.activeText : identity.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function OperationalHero({ selected, group, shift, drivers, dateLabel }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const need = selected?.need ?? null;
  const plan = selected?.plan ?? 0;
  const actual = selected?.actual ?? null;
  const gap = selected?.gap ?? null;
  const planImpact = selected?.planImpact ?? 0;
  const shiftIdentity = shift === 'all'
    ? { border: 'rgba(255,255,255,0.30)', background: 'rgba(255,255,255,0.12)', icon: '#FFFFFF', text: '#FFFFFF', heroIcon: '#63A7FF' }
    : eventShiftIdentityColors[shift as PulseShift];
  const heroGradient = shift === 'night'
    ? ['#06172F', '#171E4C', '#0A1533'] as const
    : ['#061B35', '#17304A', '#0B2038'] as const;
  return (
    <Reveal>
      <LinearGradient colors={heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <View style={s.heroOrbOne} />
        <View style={s.heroOrbTwo} />
        <View style={s.heroTop}>
          <View style={{ flex: 1 }}>
            <Text style={s.heroKicker}>OPERATIONS INTELLIGENCE</Text>
            <Text style={s.heroTitle}>Operational Pulse</Text>
            <Text style={s.heroSub}>Need → Plan → Actual → Gap</Text>
          </View>
          <View style={[s.heroContextPill, { borderColor: shiftIdentity.border, backgroundColor: shiftIdentity.background }]}>
            <Ionicons name={shift === 'all' ? 'layers-outline' : shift === 'night' ? 'moon' : 'sunny'} size={16} color={shiftIdentity.icon} />
            <Text style={[s.heroContextText, { color: shiftIdentity.text }]}>{group.toUpperCase()} · {shiftLabel(shift)}</Text>
          </View>
        </View>

        <PulseConstellation need={need} plan={plan} actual={actual} gap={gap} shift={shift} />

        <View style={s.heroMetrics}>
          <HeroMetric label="NEED" value={need} tone="#A78BFA" note="Required staff" />
          <HeroMetric label="PLAN" value={plan} tone="#63A7FF" note="Planning baseline" />
          <HeroMetric label="ACTUAL" value={actual} tone="#6BC795" note="Scheduled staff" />
          <HeroMetric label="GAP" value={gap} tone={gap < 0 ? '#FF7C72' : '#6BC795'} prefix={gap > 0 ? '+' : ''} note="vs Need" />
        </View>

        <View style={s.pulseVisual}>
          <PulseTrack label="Need" value={need} max={Math.max(need??0, plan, actual??0, 1)} tone="#A78BFA" dashed />
          <PulseTrack label="Plan" value={plan} max={Math.max(need??0, plan, actual??0, 1)} tone="#63A7FF" />
          <PulseTrack label="Actual" value={actual} max={Math.max(need??0, plan, actual??0, 1)} tone={gap < 0 ? '#FF7C72' : '#6BC795'} />
          <View style={s.heroImpactRow}>
            <View style={s.heroImpactPill}>
              <Text style={s.heroImpactLabel}>PLAN IMPACT</Text>
              <Text style={[s.heroImpactValue, { color: planImpact < 0 ? '#FF9A91' : '#8FE0B4' }]}>{planImpact > 0 ? '+' : ''}{formatMetric(planImpact)}</Text>
            </View>
            <View style={s.heroDriverPreview}>
              {drivers.slice(0, 3).map((driver: PulseEventDriver) => (
                <View key={driver.key} style={s.heroDriverChip}>
                  <Text style={s.heroDriverChipLabel} numberOfLines={1}>{driver.label}</Text>
                  <Text style={[s.heroDriverChipValue, { color: driver.value < 0 ? '#FF9A91' : '#8FE0B4' }]}>{driver.value > 0 ? '+' : ''}{formatMetric(driver.value)}</Text>
                </View>
              ))}
              {!drivers.length && <Text style={s.heroNoDrivers}>No coverage-changing events on {dateLabel}.</Text>}
            </View>
          </View>
        </View>

        <View style={[s.heroAlert, selected?.rosterStatus === 'complete' && gap >= 0 && s.heroAlertGood]}>
          <Ionicons name={selected?.rosterStatus === 'partial' || gap < 0 ? 'warning-outline' : 'checkmark-circle-outline'} size={18} color={selected?.rosterStatus === 'partial' || gap < 0 ? '#FFC267' : '#8FE0B4'} />
          <Text style={s.heroAlertText}>{gap === null ? 'Staffing need is not available for this selection.' : selected?.rosterStatus === 'partial'
            ? `Roster source is partial (${selected.rosterDocuments}/${4} expected coverage documents). Staffing values may be incomplete.`
            : gap < 0
              ? `Actual coverage is ${Math.abs(gap)} below required need.`
              : `Coverage meets required need with ${formatMetric(gap)} staff to spare.`}</Text>
        </View>
      </LinearGradient>
    </Reveal>
  );
}

function PulseConstellation({ need, plan, actual, gap, shift }: { need: number|null; plan: number; actual: number|null; gap: number|null; shift: PulseShiftFilter }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);
  const identity = shift === 'all' ? { heroIcon: '#63A7FF' } : eventShiftIdentityColors[shift];
  const max = Math.max(1, safeMetric(need), safeMetric(plan), safeMetric(actual));
  useEffect(() => {
    progress.value = reducedMotion ? 1 : withTiming(1, { duration: 680, easing: Easing.out(Easing.cubic) });
  }, [progress, reducedMotion, need, plan, actual, shift]);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.38 + progress.value * 0.62,
    transform: [{ scale: 0.92 + progress.value * 0.08 }],
  }));
  const actualTone = gap !== null && gap < 0 ? '#FF7C72' : '#6BC795';
  return (
    <View style={s.constellationRow} pointerEvents="none">
      <Animated.View style={[s.constellation, animatedStyle]}>
        <View style={[s.constellationRing, s.constellationRingOuter, { borderColor: identity.heroIcon }]} />
        <View style={[s.constellationRing, s.constellationRingMiddle, { borderColor: '#63A7FF' }]} />
        <View style={[s.constellationRing, s.constellationRingInner, { borderColor: actualTone }]} />
        <View style={[s.constellationNode, s.constellationNeedNode, { backgroundColor: '#A78BFA' }]} />
        <View style={[s.constellationNode, s.constellationPlanNode, { backgroundColor: '#63A7FF' }]} />
        <View style={[s.constellationNode, s.constellationActualNode, { backgroundColor: actualTone }]} />
        <View style={s.constellationCore}><Ionicons name="pulse" size={18} color="#FFFFFF" /></View>
      </Animated.View>
      <View style={s.constellationLegend}>
        <ConstellationFact label="Need" value={need} ratio={(need??0) / max} tone="#A78BFA" />
        <ConstellationFact label="Plan" value={plan} ratio={plan / max} tone="#63A7FF" />
        <ConstellationFact label="Actual" value={actual} ratio={(actual??0) / max} tone={actualTone} />
      </View>
    </View>
  );
}

function ConstellationFact({ label, value, ratio, tone }: { label: string; value: number|null; ratio: number; tone: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.constellationFact}>
      <View style={s.constellationFactHead}><View style={[s.constellationFactDot, { backgroundColor: tone }]} /><Text style={s.constellationFactLabel}>{label}</Text></View>
      <View style={s.constellationFactRail}><AnimatedBarFill pct={Math.max(4, Math.min(100, ratio * 100))} tone={tone} style={s.constellationFactFill} minPct={4} /></View>
      <Text style={[s.constellationFactValue, { color: tone }]}>{formatMetric(value, Number.isInteger(value) ? 0 : 1)}</Text>
    </View>
  );
}

function HeroMetric({ label, value, tone, prefix = '', note }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.heroMetric}>
      <Text style={[s.heroMetricLabel, { color: tone }]}>{label}</Text>
      <Text style={[s.heroMetricValue, { color: tone }]}>{prefix}{formatMetric(value, Number.isInteger(value) ? 0 : 1)}</Text>
      <Text style={s.heroMetricNote}>{note}</Text>
    </View>
  );
}

function PulseTrack({ label, value, max, tone, dashed = false }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const width = `${Math.max(3, Math.min(100, (safeMetric(value) / Math.max(1, safeMetric(max))) * 100))}%` as any;
  return (
    <View style={s.trackRow}>
      <Text style={s.trackLabel}>{label}</Text>
      <View style={[s.trackRail, dashed && s.trackRailDashed]}>
        <AnimatedBarFill pct={Number.parseFloat(width)} tone={tone} style={[s.trackFill, { opacity: dashed ? 0.72 : 1 }]} minPct={3} />
      </View>
      <Text style={[s.trackValue, { color: tone }]}>{formatMetric(value, Number.isInteger(value) ? 0 : 1)}</Text>
    </View>
  );
}

function OperationalMap({ points, selectedDate, onSelectDate }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <Reveal delay={70}>
      <PremiumCard style={s.mapCard}>
        <SectionHead icon="calendar-outline" title="Operational Map" subtitle="Actual coverage versus required need" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.mapRail}>
          {points.map((point: any) => {
            const selected = point.date === selectedDate;
            const incompleteRoster = point.rosterStatus !== 'complete' || point.gap === null;
            const status = incompleteRoster ? 'incomplete' : point.gap < 0 ? 'deficit' : point.gap < 1 ? 'tight' : 'adequate';
            return (
              <TouchableOpacity
                key={point.date}
                onPress={() => onSelectDate(point.date)}
                activeOpacity={0.85}
                style={[s.mapDay, selected && s.mapDaySelected]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={incompleteRoster ? `${point.date}, roster data incomplete` : `${point.date}, ${status}, gap ${formatMetric(point.gap, 1)}`}
              >
                <Text style={[s.mapDayText, selected && s.mapDayTextSelected]}>{parseIsoDate(point.date).getDate()}</Text>
                <View style={[s.mapStatus, status === 'adequate' ? s.mapAdequate : status === 'tight' ? s.mapTight : status === 'deficit' ? s.mapDeficit : s.mapIncomplete]} />
                <Text style={[s.mapGap, incompleteRoster ? s.incompleteText : point.gap < 0 ? s.negativeText : s.positiveText]}>{incompleteRoster ? (point.rosterStatus === 'missing' ? '—' : '!') : `${point.gap > 0 ? '+' : ''}${formatMetric(point.gap, 1)}`}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <View style={s.legendRow}>
          <LegendDot color="#6BC795" label="Adequate" />
          <LegendDot color="#F5A623" label="Tight" />
          <LegendDot color="#FF6F61" label="Deficit" />
          <LegendDot color="#B8B5AE" label="Incomplete" />
        </View>
      </PremiumCard>
    </Reveal>
  );
}

function RangeBrief({ points, drivers }: { points: readonly any[]; drivers: readonly PulseEventDriver[] }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const complete = points.filter((point) => point.rosterStatus === 'complete' && point.gap !== null);
  if (!complete.length) return null;
  const metNeed = complete.filter((point) => point.gap >= 0).length;
  const coverageRate = Math.round((metNeed / complete.length) * 100);
  const lowest = complete.reduce((worst, point) => point.gap < worst.gap ? point : worst, complete[0]);
  const strongest = complete.reduce((best, point) => point.gap > best.gap ? point : best, complete[0]);
  const topDriver = drivers.length ? drivers[0] : null;
  return (
    <Reveal delay={95}>
      <PremiumCard style={s.briefCard}>
        <View style={s.briefLead}>
          <View style={s.briefIcon}><Ionicons name="sparkles-outline" size={18} color={appearanceColor(colors.coral, 'accent')} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.briefKicker}>RANGE SIGNAL</Text>
            <Text style={s.briefTitle}>Operational Brief</Text>
          </View>
        </View>
        <View style={s.briefGrid}>
          <View style={s.briefMetric}>
            <Text style={[s.briefValue, { color: coverageRate >= 80 ? appearanceColor(colors.sage, 'success') : coverageRate >= 60 ? '#B8790A' : appearanceColor(colors.red, 'danger') }]}>{coverageRate}%</Text>
            <Text style={s.briefLabel}>Met required need</Text>
            <Text style={s.briefSub}>{metNeed} of {complete.length} selected shifts</Text>
          </View>
          <View style={s.briefMetric}>
            <Text style={[s.briefValue, lowest.gap < 0 ? s.negativeText : s.positiveText]}>{lowest.gap > 0 ? '+' : ''}{formatMetric(lowest.gap, 1)}</Text>
            <Text style={s.briefLabel}>Lowest coverage gap</Text>
            <Text style={s.briefSub}>{parseIsoDate(lowest.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</Text>
          </View>
          <View style={s.briefMetric}>
            <Text style={[s.briefValue, strongest.gap < 0 ? s.negativeText : s.positiveText]}>{strongest.gap > 0 ? '+' : ''}{formatMetric(strongest.gap, 1)}</Text>
            <Text style={s.briefLabel}>Strongest coverage gap</Text>
            <Text style={s.briefSub}>{parseIsoDate(strongest.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</Text>
          </View>
          <View style={s.briefMetric}>
            <Text style={[s.briefValue, topDriver ? (topDriver.value < 0 ? s.negativeText : s.positiveText) : { color: appearanceColor(colors.mutedText, 'secondary') }]}>{topDriver ? `${topDriver.value > 0 ? '+' : ''}${formatMetric(topDriver.value)}` : '—'}</Text>
            <Text style={s.briefLabel}>Top coverage driver</Text>
            <Text style={s.briefSub} numberOfLines={1}>{topDriver?.label || 'No coverage-changing events'}</Text>
          </View>
        </View>
        <RangeSignalStrip points={complete} />
      </PremiumCard>
    </Reveal>
  );
}

function RangeSignalStrip({ points }: { points: readonly any[] }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const maxAbs = Math.max(1, ...points.map((point) => Math.abs(safeMetric(point?.gap))));
  return (
    <View style={s.rangeSignal}>
      <View style={s.rangeSignalHead}>
        <Text style={s.rangeSignalTitle}>COVERAGE SIGNAL</Text>
        <Text style={s.rangeSignalHint}>Surplus ↑ · deficit ↓</Text>
      </View>
      <View style={s.rangeSignalCanvas}>
        <View style={s.rangeSignalBaseline} />
        {points.map((point) => (
          <GapSignalBar key={point.date} value={safeMetric(point.gap)} max={maxAbs} />
        ))}
      </View>
      <View style={s.rangeSignalDates}>
        <Text style={s.rangeSignalDate}>{formatSignalDate(points[0]?.date)}</Text>
        <Text style={s.rangeSignalDate}>{formatSignalDate(points[points.length - 1]?.date)}</Text>
      </View>
    </View>
  );
}

function GapSignalBar({ value, max }: { value: number; max: number }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    const target = Math.max(2, Math.min(22, (Math.abs(value) / Math.max(1, max)) * 22));
    progress.value = reduceMotion ? target : withTiming(target, { duration: 460, easing: Easing.out(Easing.cubic) });
  }, [max, progress, reduceMotion, value]);
  const animatedStyle = useAnimatedStyle(() => ({ height: progress.value }));
  const positive = value >= 0;
  return (
    <View style={s.rangeSignalColumn}>
      <Animated.View
        style={[
          s.rangeSignalBar,
          positive ? s.rangeSignalBarPositive : s.rangeSignalBarNegative,
          positive ? s.rangeSignalBarUp : s.rangeSignalBarDown,
          animatedStyle,
        ]}
      />
    </View>
  );
}

function formatSignalDate(value: string) {
  if (!value) return '';
  return parseIsoDate(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function CoverageStory({ selected, style }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const need = selected?.need ?? null;
  const plan = selected?.plan ?? 0;
  const actual = selected?.actual ?? null;
  const max = Math.max(need??0, plan, actual??0, 1);
  return (
    <Reveal delay={110} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.sectionCard, style])}>
        <SectionHead icon="layers-outline" title="Coverage Story" subtitle="What was needed, planned and available" />
        <MetricBar label="Need" value={need} max={max} tone="#8B6CE7" />
        <MetricBar label="Plan" value={plan} max={max} tone="#4A90E2" />
        <MetricBar label="Actual" value={actual} max={max} tone="#55A976" />
        <View style={s.splitMetrics}>
          <MiniKpi label="Plan Impact" value={(selected?.planImpact ?? 0)} note="vs Plan" />
          <MiniKpi label="Coverage Gap" value={(selected?.gap ?? null)} note="vs Need" />
        </View>
      </PremiumCard>
    </Reveal>
  );
}

function WhyItChanged({ selected, drivers, style }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const { width } = useWindowDimensions();
  const compact = width < 390;
  const start = (
    <View style={[s.waterfallStart, compact && s.waterfallEndpointCompact]}>
      <Text style={s.waterfallStartValue}>{formatMetric(selected?.plan ?? 0)}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={s.waterfallStartLabel}>Planned</Text>
    </View>
  );
  const end = (
    <View style={[s.waterfallEnd, compact && s.waterfallEndpointCompact]}>
      <Text style={s.waterfallEndValue}>{formatMetric(selected?.actual ?? 0)}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={s.waterfallStartLabel}>Actual</Text>
    </View>
  );
  return (
    <Reveal delay={150} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.sectionCard, style])}>
        <SectionHead icon="git-branch-outline" title="Why It Changed" subtitle="Coverage-changing events using the dashboard contract" />
        {drivers.length ? (
          <View style={[s.waterfall, compact && s.waterfallCompact]}>
            {compact ? <View style={s.waterfallEndpoints}>{start}{end}</View> : start}
            <View style={[s.waterfallDrivers, compact && s.waterfallDriversCompact]}>
              {drivers.slice(0, 6).map((driver: PulseEventDriver) => (
                <View key={driver.key} style={[s.waterfallDriver, compact && s.waterfallDriverCompact]}>
                  <View style={[s.waterfallBlock, { backgroundColor: driver.value < 0 ? colors.coralSoft : colors.sageSoft }]}>
                    <Text style={[s.waterfallBlockValue, driver.value < 0 ? s.negativeText : s.positiveText]}>{driver.value > 0 ? '+' : ''}{formatMetric(driver.value)}</Text>
                  </View>
                  <Text numberOfLines={2} style={s.waterfallLabel}>{driver.label}</Text>
                </View>
              ))}
            </View>
            {!compact && end}
          </View>
        ) : (
          <InlineEmpty icon="sparkles-outline" title="No coverage-changing events" subtitle="Plan and Actual are aligned for this selection." />
        )}
      </PremiumCard>
    </Reveal>
  );
}

function LoadIntelligence({ data, date, shift, wide }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const rows = (['cc', 'gc', 'er'] as PulseGroup[]).map((group) => ({ group, point: selectPulseCoveragePoint(data, date, group, shift) }));
  return (
    <Reveal delay={190}>
      <PremiumCard style={s.sectionCard}>
        <SectionHead icon="pulse-outline" title="Load Intelligence" subtitle="Workload → Need → Plan → Actual" />
        <View style={[s.loadGrid, wide && s.loadGridWide]}>
          {rows.map(({ group, point }) => (
            <View key={group} style={s.loadCard}>
              <View style={s.loadCardTop}>
                <View style={[s.areaIcon, { backgroundColor: group === 'cc' ? colors.purpleSoft : group === 'gc' ? colors.sageSoft : colors.coralSoft }]}>
                  <Text style={s.areaIconText}>{group.toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.loadGroup}>{group.toUpperCase()}</Text>
                  <Text style={s.loadHours}>{point?.loadStatus === 'submitted' ? `${formatMetric(point.loadHours ?? 0, 1)} working hrs` : 'Load Stats not submitted'}</Text>
                </View>
              </View>
              <CompactMetricRow label="Need" value={point?.need ?? null} tone="#8B6CE7" />
              <CompactMetricRow label="Plan" value={point?.plan ?? 0} tone="#4A90E2" />
              <CompactMetricRow label="Actual" value={point?.actual ?? null} tone="#55A976" />
              <CompactMetricRow label="Gap" value={point?.gap ?? null} tone={(point?.gap ?? 0) < 0 ? colors.red : colors.sage} signed />
            </View>
          ))}
        </View>
      </PremiumCard>
    </Reveal>
  );
}

function RequestsFlow({ data, style }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const request = data.requests;
  const swap = data.swaps;
  const requestsReady = data.sourceState.requests === 'ready';
  const swapsReady = data.sourceState.swaps === 'ready';
  return (
    <Reveal delay={230} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.sectionCard, style])}>
        <SectionHead icon="document-text-outline" title="Requests Flow" subtitle="Submitted requests and swap activity in this reporting window" />
        {!requestsReady && !swapsReady ? (
          <InlineSourceError message="Requests and Shift Swaps could not be loaded." />
        ) : (
          <>
            <View style={s.requestTiles}>
              {requestsReady && <RequestTile icon="airplane-outline" label="Vacation" value={request.vacation} tone={colors.sage} soft={colors.sageSoft} />}
              {requestsReady && <RequestTile icon="calendar-outline" label="Days OFF" value={request.daysOff} tone={colors.blue} soft={colors.blueSoft} />}
              {swapsReady && <RequestTile icon="swap-horizontal-outline" label="Swaps" value={swap.total} tone={colors.purple} soft={colors.purpleSoft} />}
            </View>
            {requestsReady && swapsReady ? (
              <View style={s.flowLine}>
                <FlowStat label="Pending" value={request.pending + swap.pending} />
                <FlowArrow />
                <FlowStat label="Approved" value={request.approved + swap.approved} />
                <FlowArrow />
                <FlowStat label="Rejected" value={request.rejected + swap.rejected} />
              </View>
            ) : (
              <InlineSourceError message={requestsReady ? 'Shift Swap data is unavailable, so combined workflow totals are hidden.' : 'Request data is unavailable, so combined workflow totals are hidden.'} compact />
            )}
          </>
        )}
      </PremiumCard>
    </Reveal>
  );
}

function EventsImpact({ data, drivers, selectedGroup, style }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const total = drivers.reduce((sum: number, driver: PulseEventDriver) => sum + driver.value, 0);
  return (
    <Reveal delay={270} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.sectionCard, style])}>
        <SectionHead icon="pulse-outline" title="Events Impact" subtitle={`Coverage impact across ${selectedGroup.toUpperCase()} for this range`} />
        {data.sourceState.events === 'error' ? (
          <InlineSourceError message="Event impact data could not be loaded. No zero-impact assumption was made." />
        ) : (<>
        <View style={s.eventDriverList}>
          {drivers.slice(0, 6).map((driver: PulseEventDriver) => (
            <View key={driver.key} style={s.eventDriverRow}>
              <View style={[s.eventDriverIcon, { backgroundColor: driver.value < 0 ? colors.coralSoft : colors.sageSoft }]}>
                <Ionicons name={driver.value < 0 ? 'arrow-down-outline' : 'arrow-up-outline'} size={15} color={driver.value < 0 ? appearanceColor(colors.red, 'danger') : appearanceColor(colors.sage, 'success')} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.eventDriverTitle}>{driver.label}</Text>
                <Text style={s.eventDriverSub}>{driver.count} coverage-changing {driver.count === 1 ? 'instance' : 'instances'}</Text>
              </View>
              <Text style={[s.eventDriverValue, driver.value < 0 ? s.negativeText : s.positiveText]}>{driver.value > 0 ? '+' : ''}{formatMetric(driver.value)}</Text>
            </View>
          ))}
          {!drivers.length && <InlineEmpty icon="checkmark-circle-outline" title="No coverage impact" subtitle="No events changed staffing for this selection." />}
        </View>
        <View style={s.totalImpactBar}>
          <Text style={s.totalImpactLabel}>Total impact vs Plan</Text>
          <Text style={[s.totalImpactValue, total < 0 ? s.negativeText : s.positiveText]}>{total > 0 ? '+' : ''}{formatMetric(total)}</Text>
        </View>
        </>)}
      </PremiumCard>
    </Reveal>
  );
}

function EducationCard({ data, style }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const education = data.education;
  return (
    <Reveal delay={310} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.compactDomainCard, style])}>
        <DomainHeader icon="school-outline" title="Educational Activities" tone={colors.purple} soft={colors.purpleSoft} />
        {data.sourceState.education === 'error' ? (
          <InlineSourceError message="Educational Activity data could not be loaded." compact />
        ) : (<>
        <Text style={s.domainHeroValue}>{education.totalActivities}</Text>
        <Text style={s.domainHeroLabel}>activities in range</Text>
        <DomainFact label="Sessions" value={education.scheduledSessions} />
        <DomainFact label="Capacity" value={education.totalCapacity} />
        <DomainFact label="Registered" value={education.registeredEmployees} />
        <DomainFact label="Completed" value={education.completedActivities} />
        {education.truncated && <Text style={s.partialNote}>Showing up to the first 100 managed activities returned by the current Education contract.</Text>}
        </>)}
      </PremiumCard>
    </Reveal>
  );
}

function LeaveOutlook({ data, style }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const bookings = data.bookings;
  return (
    <Reveal delay={350} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.compactDomainCard, style])}>
        <DomainHeader icon="ticket-outline" title="Leave Outlook" tone={colors.blue} soft={colors.blueSoft} />
        {data.sourceState.bookings === 'error' ? (
          <InlineSourceError message="Booking data could not be loaded." compact />
        ) : (<>
        <Text style={s.domainHeroValue}>{bookings.confirmed}</Text>
        <Text style={s.domainHeroLabel}>confirmed bookings</Text>
        <View style={s.outlookBars}>
          <OutlookBar label="Confirmed" value={bookings.confirmed} max={Math.max(bookings.total, 1)} tone={colors.blue} />
          <OutlookBar label="Pending" value={bookings.pending} max={Math.max(bookings.total, 1)} tone={colors.coral} />
          <OutlookBar label="Cancelled" value={bookings.cancelled} max={Math.max(bookings.total, 1)} tone={colors.mutedText} />
        </View>
        <View style={s.shiftDaysPill}>
          <Ionicons name="calendar-number-outline" size={15} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.shiftDaysText}>{bookings.confirmedShiftDays} confirmed leave-days overlap this range</Text>
        </View>
        </>)}
      </PremiumCard>
    </Reveal>
  );
}

function ClinicalLoad({ data, clinic, style }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const rows = [
    ['PFT', clinic?.pft ?? 0, '#4A90E2'],
    ['PR', clinic?.pr ?? 0, '#8B6CE7'],
    ['Bronchoscopy', clinic?.bronchoscopy ?? 0, '#2CA89B'],
    ['Ambulatory', clinic?.ambulatory ?? 0, '#F28A2E'],
  ] as const;
  return (
    <Reveal delay={390} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.compactDomainCard, style])}>
        <DomainHeader icon="medkit-outline" title="Clinical Load" tone={colors.coral} soft={colors.coralSoft} />
        {data.sourceState.loadStats === 'error' ? (
          <InlineSourceError message="Clinic Load Stats could not be loaded." compact />
        ) : clinic?.submitted ? (
          <>
            <Text style={s.domainHeroValue}>{formatMetric(clinic.total)}</Text>
            <Text style={s.domainHeroLabel}>patients submitted</Text>
            <View style={s.clinicRows}>
              {rows.map(([label, value, tone]) => (
                <View key={label} style={s.clinicRow}>
                  <View style={[s.clinicDot, { backgroundColor: tone }]} />
                  <Text style={s.clinicLabel}>{label}</Text>
                  <Text style={[s.clinicValue, { color: tone }]}>{formatMetric(value)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : <InlineEmpty icon="analytics-outline" title="No Clinic Load Stats" subtitle="Clinic Load Stats were not submitted for this date." />}
      </PremiumCard>
    </Reveal>
  );
}

function PlanSourceNotice({ source, status }: { source: string; status: string }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const fallback = source !== 'plan_baseline';
  return (
    <Reveal delay={35}>
      <View style={[s.planSourceNotice, fallback ? s.planSourceWarn : s.planSourceGood]}>
        <Ionicons name={fallback ? 'information-circle-outline' : 'shield-checkmark-outline'} size={18} color={fallback ? appearanceColor(colors.amber, 'warning') : appearanceColor(colors.sage, 'success')} />
        <View style={{ flex: 1 }}>
          <Text style={s.planSourceTitle}>{fallback ? 'Plan Baseline not active yet' : 'Plan Baseline active'}</Text>
          <Text style={s.planSourceText}>{fallback
            ? `Plan is unavailable for part or all of this selection (${String(status || 'missing')}). Activate the immutable Plan Baseline before using Plan, Actual, or Gap.`
            : 'Reporting Plan is isolated from daily operational roster updates.'}</Text>
        </View>
      </View>
    </Reveal>
  );
}

function StaffingLoadSection({ data, group, shift, points }: { data: OperationsPulseData; group: PulseGroupFilter; shift: PulseShiftFilter; points: readonly any[] }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const valid = points.filter((point) => point.actual !== null);
  const completeRange = points.length > 0 && points.every(point => point.actual !== null && point.need !== null);
  const planShifts = points.reduce((sum, point) => sum + safeMetric(point.plan), 0);
  const planningNeedShifts = points.reduce((sum, point) => sum + safeMetric(point.planningNeed), 0);
  const actualShifts = completeRange ? valid.reduce((sum, point) => sum + point.actual, 0) : null;
  const needShifts = completeRange ? valid.reduce((sum, point) => sum + point.need, 0) : null;
  const loadPoints = valid.filter((point) => point.loadStatus === 'submitted' && Number.isFinite(Number(point.loadHours)));
  const loadHours = loadPoints.map((point) => safeMetric(point.loadHours));
  const loadNeeds = loadPoints.map((point) => safeMetric(point.loadNeed));
  const areaCapacity: any = group === 'all' ? data.capacity?.calculated || null : data.capacity?.calculated?.areas?.[group] || null;
  const rangeImpact = actualShifts === null ? null : actualShifts - planShifts;
  return (
    <Reveal delay={150}>
      <PremiumCard style={s.intelligenceCard}>
        <DomainHeader icon="pulse-outline" title="Staffing & Load" tone={colors.purple} soft={colors.purpleSoft} />
        <Text style={s.sectionLead}>Range totals for {group.toUpperCase()} · {shiftLabel(shift)} — each number answers a different operational question.</Text>
        <View style={s.rangeMetricGrid}>
          <RangeMetric label="REQUIRED" value={formatMetric(needShifts)} note="staff-shifts from Need" tone={colors.purple} />
          <RangeMetric label="PLANNED" value={formatMetric(planShifts)} note={`Planning need ${formatMetric(planningNeedShifts)}`} tone={colors.blue} />
          <RangeMetric label="ACTUAL" value={formatMetric(actualShifts)} note="after qualifying events" tone={rangeImpact < 0 ? colors.red : colors.sage} />
          <RangeMetric label="EVENT IMPACT" value={`${rangeImpact > 0 ? '+' : ''}${formatMetric(rangeImpact)}`} note="Actual − Plan" tone={rangeImpact < 0 ? colors.red : colors.sage} />
        </View>

        <View style={s.loadCapacitySplit}>
          <View style={s.loadPanel}>
            <Text style={s.miniKicker}>LOAD STATS</Text>
            {data.sourceState.loadStats === 'error' ? (
              <InlineSourceError message="Load Stats could not be loaded. Coverage and Plan remain available." compact />
            ) : loadPoints.length ? (
              <>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Submitted slots</Text><Text style={s.loadStatValue}>{loadPoints.length}</Text></View>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Average working hours</Text><Text style={s.loadStatValue}>{formatMetric(average(loadHours), 1)}</Text></View>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Peak Load need</Text><Text style={s.loadStatValue}>{formatMetric(Math.max(...loadNeeds, 0), 1)}</Text></View>
              </>
            ) : <InlineEmpty icon="analytics-outline" title="No Load Stats submitted" subtitle="No submitted Load Stats were found for this range and shift." />}
          </View>

          <View style={s.capacityPanel}>
            <View style={s.capacityPanelTop}>
              <View>
                <Text style={s.miniKicker}>{data.periodLabel.toUpperCase()} CAPACITY · {group.toUpperCase()}</Text>
                <Text style={s.capacityStatusText}>{String(data.capacity?.status || 'missing').toUpperCase()}</Text>
              </View>
              {areaCapacity && <BalanceBadge value={safeMetric(areaCapacity.balance)} />}
            </View>
            {areaCapacity && data.capacity?.saved ? (
              <>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Required operational shifts</Text><Text style={s.loadStatValue}>{formatMetric(areaCapacity.requiredOperationalShifts)}</Text></View>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Available staff shifts</Text><Text style={s.loadStatValue}>{formatMetric(areaCapacity.availableStaffShifts)}</Text></View>
                <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Capacity coverage</Text><Text style={s.loadStatValue}>{formatMetric(areaCapacity.coveragePct, 1)}%</Text></View>
                {areaCapacity.requiredStaffEquivalent != null && <View style={s.loadStatRow}><Text style={s.loadStatLabel}>Required staff equivalent</Text><Text style={s.loadStatValue}>{formatMetric(areaCapacity.requiredStaffEquivalent, 1)}</Text></View>}
                <View style={s.groupCapacityRow}>
                  {(areaCapacity.groups || []).map((item: any) => (
                    <View key={item.key} style={s.groupCapacityPill}>
                      <Text style={s.groupCapacityKey}>GROUP {item.key}</Text>
                      <Text style={s.groupCapacityValue}>{formatMetric(item.staffCount)} × {formatMetric(item.shiftsPerEmployee, 1)} = {formatMetric(item.capacity)}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <InlineEmpty icon="options-outline" title="Capacity not confirmed" subtitle="Owner can confirm Day/Night need and Group A/B staff capacity for this period." />
            )}
          </View>
        </View>
      </PremiumCard>
    </Reveal>
  );
}

function RangeMetric({ label, value, note, tone }: { label: string; value: string; note: string; tone: string }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.rangeMetric}>
      <View style={[s.rangeMetricDot, { backgroundColor: tone }]} />
      <Text style={s.rangeMetricLabel}>{label}</Text>
      <Text style={[s.rangeMetricValue, { color: tone }]}>{value}</Text>
      <Text style={s.rangeMetricNote}>{note}</Text>
    </View>
  );
}

function BalanceBadge({ value }: { value: number }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const good = value >= 0;
  return (
    <View style={[s.balanceBadge, { backgroundColor: good ? colors.sageSoft : colors.redSoft }]}>
      <Text style={[s.balanceBadgeText, { color: good ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.red, 'danger') }]}>{value > 0 ? '+' : ''}{formatMetric(value)}</Text>
    </View>
  );
}

function EventReportPanel({ rows, group, shift, style }: { rows: readonly any[]; group: PulseGroupFilter; shift: PulseShiftFilter; style?: any }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => setShowAll(false), [group, shift, rows.length]);
  const visibleRows = showAll ? rows : rows.slice(0, 14);
  const totalImpact = rows.reduce((sum, row) => sum + safeMetric(row.impact), 0);
  const nonHeadcountEvents = rows.filter((row) => row.affectsActual !== true).length;
  const eventTypes = Array.from(rows.reduce((counts, row) => {
    const label = String(row.eventTypeLabel || row.eventType || 'Event');
    counts.set(label, (counts.get(label) || 0) + 1);
    return counts;
  }, new Map<string, number>()).entries()).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));

  return (
    <Reveal delay={220} style={style}>
      <PremiumCard style={StyleSheet.flatten([s.eventReportCard, style])}>
        <DomainHeader icon="list-outline" title="Event Report" tone={colors.coral} soft={colors.coralSoft} />
        <Text style={s.sectionLead}>{rows.length} filtered events · {group.toUpperCase()} · {shiftLabel(shift)}. Early Leave and Late Coming remain visible with zero headcount impact.</Text>
        {!!rows.length && <>
          <AdaptiveGrid minItemWidth={108} maxColumns={3} gap={7} style={s.eventSummaryRow}>
            <MiniKpi label="EVENTS" value={rows.length} note="filtered" />
            <MiniKpi label="NET IMPACT" value={totalImpact} note="staff shifts" />
            <MiniKpi label="NON-HEADCOUNT" value={nonHeadcountEvents} note="tracked only" />
          </AdaptiveGrid>
          <View style={s.eventTypeBreakdown}>
            {eventTypes.map(([label, count]) => <View key={label} style={s.eventTypePill}><Text style={s.eventTypeLabel}>{label}</Text><Text style={s.eventTypeCount}>{count}</Text></View>)}
          </View>
        </>}
        {rows.length ? (
          <View style={s.eventReportList}>
            {visibleRows.map((row) => (
              <View key={row.id} style={s.eventReportRow}>
                <View style={[s.eventImpactOrb, { backgroundColor: row.impact < 0 ? colors.redSoft : row.impact > 0 ? colors.sageSoft : colors.cream2 }]}>
                  <Text style={[s.eventImpactValue, { color: row.impact < 0 ? appearanceColor(colors.red, 'danger') : row.impact > 0 ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.mutedText, 'secondary') }]}>{row.impact > 0 ? '+' : ''}{formatMetric(row.impact)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.eventReportTitle} numberOfLines={1}>{row.eventTypeLabel || row.eventType}</Text>
                  <Text style={s.eventReportMeta} numberOfLines={1}>{row.employeeName || row.employeeId || 'Employee'} · {row.startDate}{row.endDate && row.endDate !== row.startDate ? ` → ${row.endDate}` : ''}</Text>
                </View>
                <View style={s.eventSlotPill}><Text style={s.eventSlotText}>{row.operationalSlots} slot{row.operationalSlots === 1 ? '' : 's'}</Text></View>
              </View>
            ))}
            {rows.length > 14 && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={showAll ? 'Show fewer events' : `Show all ${rows.length} events`}
                hitSlop={HIT_SLOP}
                onPress={() => setShowAll((value) => !value)}
                style={s.eventReportExpandButton}
              >
                <Ionicons name={showAll ? 'chevron-up' : 'chevron-down'} size={16} color={appearanceColor(colors.coral, 'accent')} />
                <Text style={s.eventReportExpandText}>{showAll ? 'Show fewer events' : `Show all ${rows.length} events`}</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : <InlineEmpty icon="calendar-clear-outline" title="No events in this filter" subtitle="No Events match the selected range, area and shift." />}
      </PremiumCard>
    </Reveal>
  );
}

function PeopleMovementSection({ data }: { data: OperationsPulseData }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const leave = data.leave;
  return (
    <Reveal delay={285}>
      <PremiumCard style={s.peopleCard}>
        <DomainHeader icon="people-outline" title="People Movement" tone={colors.blue} soft={colors.blueSoft} />
        <Text style={s.sectionLead}>Leave is intentionally calculated at full Period level. Multiple leave segments for the same employee are combined before shift conversion.</Text>
        <View style={s.peopleGrid}>
          <RangeMetric label="REQUESTED LEAVE" value={formatMetric(leave.requestedLeaveShifts)} note="eligible operational shifts" tone={colors.coral} />
          <RangeMetric label="BOOKED LEAVE" value={formatMetric(leave.bookedLeaveShifts)} note="confirmed operational shifts" tone={colors.blue} />
          <RangeMetric label="UTILIZATION" value={leave.utilizationPct == null ? '—' : `${formatMetric(leave.utilizationPct, 1)}%`} note="booked ÷ required shifts" tone={colors.purple} />
          <RangeMetric label="BOOKED / REQUESTED" value={leave.bookingVsRequestedPct == null ? '—' : `${formatMetric(leave.bookingVsRequestedPct, 1)}%`} note="conversion of requested shifts" tone={colors.sage} />
        </View>
        <View style={s.peopleFooter}>
          <View style={s.peopleFact}><Text style={s.peopleFactValue}>{formatMetric(data.requests.daysOff)}</Text><Text style={s.peopleFactLabel}>Days Off requests</Text></View>
          <View style={s.peopleFact}><Text style={s.peopleFactValue}>{formatMetric(data.swaps.total)}</Text><Text style={s.peopleFactLabel}>Swap requests</Text></View>
          <View style={s.peopleFact}><Text style={s.peopleFactValue}>{formatMetric(leave.eligibleOperationalStaffCount)}</Text><Text style={s.peopleFactLabel}>{leave.periodCount > 1 ? 'Eligible staff-periods' : 'Eligible operational staff'}</Text></View>
          <View style={s.peopleFact}><Text style={s.peopleFactValue}>{formatMetric(leave.excludedNineCodeEmployeeCount)}</Text><Text style={s.peopleFactLabel}>Excluded 9-code staff</Text></View>
        </View>
        {!leave.baselineReady && <InlineSourceError message="Leave utilization waits for an active Plan Baseline so 9-code staff can be excluded correctly." compact />}
        {leave.baselineReady && !leave.capacityConfirmed && <InlineSourceError message="Leave utilization waits for confirmed period capacity before calculating a percentage." compact />}
      </PremiumCard>
    </Reveal>
  );
}

function LearningClinicalSection({ data, clinic }: { data: OperationsPulseData; clinic: any }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={[s.twoColumn, s.learningClinicalRow]}>
      <EducationCard data={data} style={s.columnCard} />
      <ClinicalLoad data={data} clinic={clinic} style={s.columnCard} />
    </View>
  );
}

function SourceHealthStrip({ data, completeness }: { data: OperationsPulseData; completeness: any }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const items = [
    ['Plan', data.plan.source === 'plan_baseline' ? 'Baseline' : 'Fallback', data.plan.source === 'plan_baseline'],
    ['Roster', `${completeness.roster}%`, data.sourceState.coverage === 'ready'],
    ['Load Stats', `${completeness.loadStats}%`, data.sourceState.loadStats === 'ready'],
    ['Events', data.sourceState.events === 'ready' ? 'Ready' : 'Issue', data.sourceState.events === 'ready'],
    ['Education', data.sourceState.education === 'ready' ? 'Ready' : 'Issue', data.sourceState.education === 'ready'],
  ] as const;
  return (
    <View style={s.sourceHealthStrip}>
      {items.map(([label, value, good]) => (
        <View key={label} style={s.sourceHealthItem}>
          <View style={[s.sourceHealthDot, { backgroundColor: good ? colors.sage : colors.amber }]} />
          <Text style={s.sourceHealthLabel}>{label}</Text>
          <Text style={s.sourceHealthValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function SourceUnavailable({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <Reveal delay={90}>
      <PremiumCard style={s.sourceUnavailableCard}>
        <View style={s.sourceUnavailableIcon}>
          <Ionicons name="cloud-offline-outline" size={23} color="#9A6200" />
        </View>
        <View style={s.sourceUnavailableCopy}>
          <Text style={s.sourceUnavailableTitle}>{title}</Text>
          <Text style={s.sourceUnavailableMessage}>{message}</Text>
        </View>
        <TouchableOpacity style={s.sourceRetryButton} onPress={onRetry} activeOpacity={0.86} hitSlop={HIT_SLOP} accessibilityRole="button">
          <Ionicons name="refresh-outline" size={17} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.sourceRetryText}>Retry</Text>
        </TouchableOpacity>
      </PremiumCard>
    </Reveal>
  );
}

function InlineSourceError({ message, compact = false }: { message: string; compact?: boolean }) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={[s.inlineSourceError, compact && s.inlineSourceErrorCompact]}>
      <Ionicons name="warning-outline" size={17} color="#9A6200" />
      <Text style={s.inlineSourceErrorText}>{message}</Text>
    </View>
  );
}

function DataReliability({ completeness, data }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const sourceErrors = Object.values(data.sourceState).filter((value) => value === 'error').length;
  return (
    <Reveal delay={430}>
      <PremiumCard style={s.reliabilityCard}>
        <SectionHead icon="shield-checkmark-outline" title="Data Completeness" subtitle="Know when a visual is based on complete source data" />
        <View style={s.reliabilityGrid}>
          <ReliabilityMetric label="Roster" value={completeness.roster} />
          <ReliabilityMetric label="Load Stats" value={completeness.loadStats} />
          <ReliabilityMetric label="Sources" value={Math.max(0, Math.round(((7 - sourceErrors) / 7) * 100))} />
        </View>
        {sourceErrors > 0 && (
          <View style={s.sourceWarning}>
            <Ionicons name="warning-outline" size={17} color="#9A6200" />
            <Text style={s.sourceWarningText}>{sourceErrors} report {sourceErrors === 1 ? 'source is' : 'sources are'} unavailable. Missing source data is not treated as zero.</Text>
          </View>
        )}
      </PremiumCard>
    </Reveal>
  );
}

function SectionHead({ icon, title, subtitle }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.sectionHead}>
      <View style={s.sectionIcon}><Ionicons name={icon} size={18} color={appearanceColor(colors.coral, 'accent')} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        <Text style={s.sectionSubtitle}>{subtitle}</Text>
      </View>
    </View>
  );
}

function DomainHeader({ icon, title, tone, soft }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.domainHeader}>
      <View style={[s.domainIcon, { backgroundColor: soft }]}><Ionicons name={icon} size={19} color={tone} /></View>
      <Text style={s.domainTitle}>{title}</Text>
    </View>
  );
}

function MetricBar({ label, value, max, tone }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const pct = Math.max(0, Math.min(100, (safeMetric(value) / Math.max(1, safeMetric(max))) * 100));
  return (
    <View style={s.metricBarRow}>
      <View style={s.metricBarTop}><Text style={s.metricBarLabel}>{label}</Text><Text style={[s.metricBarValue, { color: tone }]}>{formatMetric(value, Number.isInteger(value) ? 0 : 1)}</Text></View>
      <View style={s.metricBarRail}><AnimatedBarFill pct={pct} tone={tone} style={s.metricBarFill} minPct={2} /></View>
    </View>
  );
}

function AnimatedBarFill({ pct, tone, style, minPct = 0 }: { pct: number; tone: string; style?: any; minPct?: number }) {
  const reducedMotion = useReducedMotion();
  const target = Math.max(minPct, Math.min(100, safeMetric(pct)));
  const progress = useSharedValue(reducedMotion ? target : 0);
  useEffect(() => {
    progress.value = reducedMotion
      ? target
      : withTiming(target, { duration: 460, easing: Easing.out(Easing.cubic) });
  }, [progress, reducedMotion, target]);
  const animatedStyle = useAnimatedStyle(() => ({ width: `${progress.value}%` as any }));
  return <Animated.View style={[style, { backgroundColor: tone }, animatedStyle]} />;
}

function MiniKpi({ label, value, note }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const negative = value < 0;
  return (
    <View style={s.miniKpi}>
      <Text numberOfLines={2} style={s.miniKpiLabel}>{label}</Text>
      <Text style={[s.miniKpiValue, negative ? s.negativeText : s.positiveText]}>{value > 0 ? '+' : ''}{formatMetric(value, Number.isInteger(value) ? 0 : 1)}</Text>
      <Text style={s.miniKpiNote}>{note}</Text>
    </View>
  );
}

function CompactMetricRow({ label, value, tone, signed = false }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const available = typeof value === 'number' && Number.isFinite(value);
  const numberValue = available ? value : 0;
  return (
    <View style={s.compactMetricRow}>
      <Text style={s.compactMetricLabel}>{label}</Text>
      <View style={s.compactMetricRail}><AnimatedBarFill pct={Math.min(100, Math.abs(numberValue) * 5)} tone={tone} style={s.compactMetricFill} minPct={4} /></View>
      <Text style={[s.compactMetricValue, { color: tone }]}>{signed && numberValue > 0 ? '+' : ''}{formatMetric(available ? numberValue : null, Number.isInteger(numberValue) ? 0 : 1)}</Text>
    </View>
  );
}

function RequestTile({ icon, label, value, tone, soft }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.requestTile}>
      <View style={[s.requestTileIcon, { backgroundColor: soft }]}><Ionicons name={icon} size={18} color={tone} /></View>
      <Text style={s.requestTileValue}>{value}</Text>
      <Text style={s.requestTileLabel}>{label}</Text>
    </View>
  );
}

function FlowStat({ label, value }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return <View style={s.flowStat}><Text style={s.flowStatValue}>{value}</Text><Text style={s.flowStatLabel}>{label}</Text></View>;
}

function FlowArrow() {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return <View style={s.flowArrow}><Ionicons name="arrow-forward" size={16} color={appearanceColor(colors.mutedText, 'secondary')} /></View>;
}

function DomainFact({ label, value }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return <View style={s.domainFact}><Text style={s.domainFactLabel}>{label}</Text><Text style={s.domainFactValue}>{formatMetric(value)}</Text></View>;
}

function OutlookBar({ label, value, max, tone }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const pct = Math.max(0, Math.min(100, (safeMetric(value) / Math.max(1, safeMetric(max))) * 100));
  return (
    <View style={s.outlookRow}>
      <Text style={s.outlookLabel}>{label}</Text>
      <View style={s.outlookRail}><AnimatedBarFill pct={pct} tone={tone} style={s.outlookFill} minPct={2} /></View>
      <Text style={[s.outlookValue, { color: tone }]}>{value}</Text>
    </View>
  );
}

function ReliabilityMetric({ label, value }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  const tone = value >= 90 ? colors.sage : value >= 70 ? '#B8790A' : colors.red;
  return (
    <View style={s.reliabilityMetric}>
      <Text style={s.reliabilityLabel}>{label}</Text>
      <Text style={[s.reliabilityValue, { color: tone }]}>{value}%</Text>
      <View style={s.reliabilityRail}><AnimatedBarFill pct={value} tone={tone} style={s.reliabilityFill} /></View>
    </View>
  );
}

function LegendDot({ color, label }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return <View style={s.legendItem}><View style={[s.legendDot, { backgroundColor: color }]} /><Text style={s.legendText}>{label}</Text></View>;
}

function InlineEmpty({ icon, title, subtitle }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View style={s.inlineEmpty}>
      <View style={s.inlineEmptyIcon}><Ionicons name={icon} size={19} color={appearanceColor(colors.mutedText, 'secondary')} /></View>
      <View style={{ flex: 1 }}><Text style={s.inlineEmptyTitle}>{title}</Text><Text style={s.inlineEmptySub}>{subtitle}</Text></View>
    </View>
  );
}

function PulseLoading() {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <View>
      <LinearGradient colors={['#061B35', '#0B274A']} style={[s.hero, s.loadingHero]}>
        <ActivityIndicator color="#fff" />
        <Text style={s.loadingTitle}>Preparing your operational view…</Text>
        <Text style={s.loadingSub}>DutySync is preparing coverage, workload and activity insights for this reporting window.</Text>
      </LinearGradient>
      {[0, 1, 2].map((key) => <View key={key} style={s.skeletonCard}><View style={s.skeletonTitle} /><View style={s.skeletonLine} /><View style={[s.skeletonLine, { width: '68%' }]} /></View>)}
    </View>
  );
}

function ErrorState({ message, onRetry }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/operationsPulse/OperationsPulseContent.tsx']);
  return (
    <PremiumCard style={s.errorCard}>
      <View style={s.errorIcon}><Ionicons name="cloud-offline-outline" size={25} color={appearanceColor(colors.red, 'danger')} /></View>
      <Text style={s.errorTitle}>Report unavailable</Text>
      <Text style={s.errorSub}>{message}</Text>
      <TouchableOpacity style={s.retryButton} onPress={onRetry} activeOpacity={0.86} accessibilityRole="button"><Ionicons name="refresh" size={17} color="#fff" /><Text style={s.retryText}>Retry</Text></TouchableOpacity>
    </PremiumCard>
  );
}

function Reveal({ children, delay = 0, style }: { children: React.ReactNode; delay?: number; style?: any }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    progress.value = reducedMotion ? 1 : withTiming(1, { duration: 440 + delay, easing: Easing.out(Easing.cubic) });
  }, [delay, progress, reducedMotion]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * 12 }] }));
  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

function stepAnchor(anchorDate: string, mode: PulseRangeMode, direction: -1 | 1) {
  return mode === 'period' ? addIsoDays(anchorDate, direction * 42) : anchorDate;
}

function buildCompleteness(data: OperationsPulseData | null) {
  if (!data) return { roster: 0, loadStats: 0 };
  const roster = data.completeness.rosterDocumentsExpected > 0
    ? Math.round((data.completeness.rosterDocumentsFound / data.completeness.rosterDocumentsExpected) * 100)
    : 0;
  const loadStats = data.completeness.loadStatsExpected > 0
    ? Math.round((data.completeness.loadStatsSubmitted / data.completeness.loadStatsExpected) * 100)
    : 0;
  return { roster: Math.max(0, Math.min(100, roster)), loadStats: Math.max(0, Math.min(100, loadStats)) };
}

function safeMetric(value: unknown) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

const baseScreenStyles = StyleSheet.create({
  embeddedState: { paddingTop: 8 },
  scrollContent: { paddingHorizontal: 18, paddingTop: Platform.OS === 'ios' ? 8 : 14, paddingBottom: 32 },
  embeddedScroll: { paddingTop: 4 },
  wideScroll: { maxWidth: 1440, width: '100%', alignSelf: 'center', paddingHorizontal: 24 },
  contextCard: { padding: 14, borderRadius: 22, marginBottom: 14 },
  contextTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  contextEyebrow: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  contextTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 2 },
  contextSub: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  contextStatusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 3 },
  contextUpdating: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, backgroundColor: colors.coralSoft, paddingHorizontal: 8, minHeight: 24 },
  contextUpdatingText: { color: colors.coral, fontSize: 10.5, fontWeight: '900' },
  dateActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconButton: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  todayButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  todayButtonText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
  filtersRow: { alignItems: 'center', gap: 7, paddingTop: 12, paddingBottom: 1 },
  filterDivider: { width: 1, height: 26, backgroundColor: colors.lightBorder, marginHorizontal: 3 },
  filterChip: { minHeight: 44, borderRadius: 15, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' },
  shiftFilterChip: { flexDirection: 'row', gap: 6 },
  filterChipSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterChipText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900' },
  filterChipTextSelected: { color: '#fff' },
  hero: { borderRadius: 30, padding: 18, marginBottom: 14, overflow: 'hidden', ...shadow.soft },
  heroOrbOne: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -120, top: -110, backgroundColor: 'rgba(99,167,255,0.10)' },
  heroOrbTwo: { position: 'absolute', width: 180, height: 180, borderRadius: 90, left: -95, bottom: -100, backgroundColor: 'rgba(167,139,250,0.11)' },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  heroKicker: { color: '#FFB0A7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.1 },
  heroTitle: { color: '#fff', fontSize: 29, lineHeight: 34, fontWeight: '900', letterSpacing: -0.7, marginTop: 3 },
  heroSub: { color: 'rgba(255,255,255,0.68)', fontSize: 13.5, fontWeight: '800', marginTop: 4 },
  heroContextPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroContextText: { color: '#EAF4FF', fontSize: 12, fontWeight: '900' },
  constellationRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 12, marginBottom: 4 },
  constellation: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center' },
  constellationRing: { position: 'absolute', borderWidth: 1.5, borderRadius: 999, opacity: 0.72 },
  constellationRingOuter: { width: 86, height: 86 },
  constellationRingMiddle: { width: 62, height: 62, opacity: 0.66 },
  constellationRingInner: { width: 38, height: 38, opacity: 0.72 },
  constellationNode: { position: 'absolute', width: 9, height: 9, borderRadius: 999, borderWidth: 2, borderColor: '#102743' },
  constellationNeedNode: { top: 2, left: 42 },
  constellationPlanNode: { right: 11, top: 42 },
  constellationActualNode: { bottom: 11, left: 42 },
  constellationCore: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  constellationLegend: { flex: 1, minWidth: 0, gap: 7 },
  constellationFact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  constellationFactHead: { width: 66, flexDirection: 'row', alignItems: 'center', gap: 6 },
  constellationFactDot: { width: 7, height: 7, borderRadius: 999 },
  constellationFactLabel: { color: '#DCE6F3', fontSize: 11.5, fontWeight: '800' },
  constellationFactRail: { flex: 1, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  constellationFactFill: { height: '100%', borderRadius: 999 },
  constellationFactValue: { width: 34, textAlign: 'right', fontSize: 12, fontWeight: '900' },
  heroMetrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 17 },
  heroMetric: { flexGrow: 1, flexBasis: 135, minWidth: 120, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', backgroundColor: 'rgba(255,255,255,0.055)', padding: 12 },
  heroMetricLabel: { fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  heroMetricValue: { fontSize: 28, lineHeight: 32, fontWeight: '900', marginTop: 3, letterSpacing: -0.6 },
  heroMetricNote: { color: 'rgba(255,255,255,0.57)', fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  pulseVisual: { marginTop: 15, borderRadius: 21, padding: 12, backgroundColor: 'rgba(4,18,37,0.46)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 30 },
  trackLabel: { width: 46, color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '900' },
  trackRail: { flex: 1, height: 9, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  trackRailDashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(167,139,250,0.45)', backgroundColor: 'transparent' },
  trackFill: { height: '100%', borderRadius: 999 },
  trackValue: { width: 36, textAlign: 'right', fontSize: 13, fontWeight: '900' },
  heroImpactRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 10 },
  heroImpactPill: { width: 92, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.06)', padding: 9, alignItems: 'center', justifyContent: 'center' },
  heroImpactLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 },
  heroImpactValue: { fontSize: 20, fontWeight: '900', marginTop: 3 },
  heroDriverPreview: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignContent: 'center' },
  heroDriverChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 8, paddingVertical: 7, maxWidth: 160 },
  heroDriverChipLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 10.5, fontWeight: '800', flexShrink: 1 },
  heroDriverChipValue: { fontSize: 11.5, fontWeight: '900' },
  heroNoDrivers: { color: 'rgba(255,255,255,0.58)', fontSize: 11.5, fontWeight: '700', paddingVertical: 7 },
  heroAlert: { marginTop: 11, minHeight: 44, borderRadius: 14, backgroundColor: 'rgba(245,166,35,0.12)', borderWidth: 1, borderColor: 'rgba(245,166,35,0.17)', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 },
  heroAlertGood: { backgroundColor: 'rgba(60,155,115,0.12)', borderColor: 'rgba(60,155,115,0.18)' },
  heroAlertText: { flex: 1, color: 'rgba(255,255,255,0.86)', fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  mapCard: { padding: 14, marginBottom: 14 },
  sectionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 13 },
  sectionIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', letterSpacing: -0.3 },
  sectionSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  mapRail: { gap: 7, paddingBottom: 4 },
  mapDay: { width: 52, minHeight: 82, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 5 },
  mapDaySelected: { borderColor: colors.navy, backgroundColor: '#F1F5FA', borderWidth: 2 },
  mapDayText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  mapDayTextSelected: { color: colors.navy },
  mapStatus: { width: 30, height: 22, borderRadius: 8, marginTop: 7 },
  mapAdequate: { backgroundColor: '#79D19D' },
  mapTight: { backgroundColor: '#F6BC4C' },
  mapDeficit: { backgroundColor: '#FF7D70' },
  mapIncomplete: { backgroundColor: '#B8B5AE' },
  mapGap: { fontSize: 10.5, fontWeight: '900', marginTop: 5 },
  incompleteText: { color: '#8B877F' },
  legendRow: { flexDirection: 'row', gap: 14, flexWrap: 'wrap', marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  briefCard: { marginBottom: 14, padding: 14, borderRadius: 22 },
  briefLead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 11 },
  briefIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  briefKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
  briefTitle: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '900', marginTop: 1 },
  briefGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  briefMetric: { flexGrow: 1, flexBasis: 145, minWidth: 132, borderRadius: 17, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  briefValue: { color: colors.text, fontSize: 21, lineHeight: 25, fontWeight: '900', letterSpacing: -0.3 },
  briefLabel: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900', marginTop: 3 },
  briefSub: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  rangeSignal: { marginTop: 12, borderRadius: 18, backgroundColor: '#F8F8F5', borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  rangeSignalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 7 },
  rangeSignalTitle: { color: colors.navy, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  rangeSignalHint: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  rangeSignalCanvas: { height: 52, flexDirection: 'row', alignItems: 'stretch', position: 'relative', gap: 2, overflow: 'hidden' },
  rangeSignalBaseline: { position: 'absolute', left: 0, right: 0, top: 25, height: 1, backgroundColor: '#D8DDE3' },
  rangeSignalColumn: { flex: 1, minWidth: 2, position: 'relative' },
  rangeSignalBar: { position: 'absolute', left: 0, right: 0, minHeight: 2, borderRadius: 4 },
  rangeSignalBarUp: { bottom: 27 },
  rangeSignalBarDown: { top: 27 },
  rangeSignalBarPositive: { backgroundColor: '#62B784' },
  rangeSignalBarNegative: { backgroundColor: '#F47463' },
  rangeSignalDates: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  rangeSignalDate: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  twoColumn: { width: '100%' },
  twoColumnWide: { flexDirection: 'row', gap: 14, alignItems: 'stretch' },
  threeColumn: { width: '100%' },
  threeColumnWide: { flexDirection: 'row', gap: 14, alignItems: 'stretch' },
  columnCard: { flex: 1, minWidth: 0 },
  thirdCard: { flex: 1, minWidth: 0 },
  sectionCard: { padding: 15, marginBottom: 14 },
  metricBarRow: { marginBottom: 13 },
  metricBarTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  metricBarLabel: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900' },
  metricBarValue: { fontSize: 15, fontWeight: '900' },
  metricBarRail: { height: 13, borderRadius: 999, backgroundColor: '#EEF1F4', overflow: 'hidden' },
  metricBarFill: { height: '100%', borderRadius: 999 },
  splitMetrics: { flexDirection: 'row', gap: 8, marginTop: 3 },
  miniKpi: { flex: 1, width: '100%', minWidth: 0, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, padding: 11, alignItems: 'center' },
  miniKpiLabel: { color: colors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '900', textAlign: 'center' },
  miniKpiValue: { fontSize: 22, fontWeight: '900', marginTop: 4 },
  miniKpiNote: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 1 },
  negativeText: { color: '#D9534F' },
  positiveText: { color: '#2B7655' },
  waterfall: { flexDirection: 'row', alignItems: 'stretch', gap: 8, minHeight: 116 },
  waterfallCompact: { flexDirection: 'column', minHeight: 0 },
  waterfallEndpoints: { flexDirection: 'row', gap: 8 },
  waterfallEndpointCompact: { width: undefined, flex: 1, minHeight: 70 },
  waterfallStart: { width: 60, borderRadius: 15, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center', padding: 7 },
  waterfallStartValue: { color: colors.blue, fontSize: 23, fontWeight: '900' },
  waterfallStartLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', marginTop: 3 },
  waterfallDrivers: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  waterfallDriversCompact: { flexDirection: 'row', flexWrap: 'wrap' },
  waterfallDriver: { flex: 1, minWidth: 48, alignItems: 'center' },
  waterfallDriverCompact: { flexBasis: '30%', minWidth: 76 },
  waterfallBlock: { width: '100%', minHeight: 43, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  waterfallBlockValue: { fontSize: 15, fontWeight: '900' },
  waterfallLabel: { color: colors.mutedText, fontSize: 9.5, lineHeight: 12, fontWeight: '800', textAlign: 'center', marginTop: 5 },
  waterfallEnd: { width: 60, borderRadius: 15, backgroundColor: colors.sageSoft, alignItems: 'center', justifyContent: 'center', padding: 7 },
  waterfallEndValue: { color: colors.sage, fontSize: 23, fontWeight: '900' },
  loadGrid: { gap: 9 },
  loadGridWide: { flexDirection: 'row' },
  loadCard: { flex: 1, minWidth: 0, borderRadius: 21, backgroundColor: '#FBFCFD', borderWidth: 1, borderColor: colors.lightBorder, padding: 12 },
  loadCardTop: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  areaIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  areaIconText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  loadGroup: { color: colors.text, fontSize: 15, fontWeight: '900' },
  loadHours: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  compactMetricRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 29 },
  compactMetricLabel: { width: 43, color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  compactMetricRail: { flex: 1, height: 7, borderRadius: 999, backgroundColor: '#EEF1F4', overflow: 'hidden' },
  compactMetricFill: { height: '100%', borderRadius: 999 },
  compactMetricValue: { width: 34, textAlign: 'right', fontSize: 12.5, fontWeight: '900' },
  requestTiles: { flexDirection: 'row', gap: 8 },
  requestTile: { flex: 1, minWidth: 0, borderRadius: 17, backgroundColor: '#FBFCFD', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, alignItems: 'center' },
  requestTileIcon: { width: 35, height: 35, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  requestTileValue: { color: colors.text, fontSize: 21, fontWeight: '900', marginTop: 6 },
  requestTileLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900', marginTop: 1 },
  flowLine: { flexDirection: 'row', alignItems: 'center', marginTop: 12, borderRadius: 17, backgroundColor: colors.cream, padding: 10 },
  flowStat: { flex: 1, alignItems: 'center' },
  flowStatValue: { color: colors.text, fontSize: 17, fontWeight: '900' },
  flowStatLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 2 },
  flowArrow: { width: 28, alignItems: 'center' },
  eventDriverList: { gap: 7 },
  eventDriverRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48 },
  eventDriverIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  eventDriverTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  eventDriverSub: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  eventDriverValue: { minWidth: 38, textAlign: 'right', fontSize: 15, fontWeight: '900' },
  totalImpactBar: { minHeight: 47, borderRadius: 15, backgroundColor: colors.cream, paddingHorizontal: 11, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalImpactLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '900' },
  totalImpactValue: { fontSize: 20, fontWeight: '900' },
  compactDomainCard: { padding: 14, marginBottom: 14 },
  domainHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 11 },
  domainIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  domainTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '900' },
  domainHeroValue: { color: colors.text, fontSize: 31, lineHeight: 35, fontWeight: '900', letterSpacing: -0.6 },
  domainHeroLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 1, marginBottom: 9 },
  domainFact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 31, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.055)' },
  domainFactLabel: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  domainFactValue: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  partialNote: { color: '#8F5A00', fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 8 },
  outlookBars: { gap: 7, marginTop: 4 },
  outlookRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  outlookLabel: { width: 60, color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  outlookRail: { flex: 1, height: 7, borderRadius: 999, backgroundColor: '#EEF1F4', overflow: 'hidden' },
  outlookFill: { height: '100%', borderRadius: 999 },
  outlookValue: { width: 27, textAlign: 'right', fontSize: 11.5, fontWeight: '900' },
  shiftDaysPill: { marginTop: 10, minHeight: 42, borderRadius: 14, backgroundColor: colors.blueSoft, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10 },
  shiftDaysText: { flex: 1, color: colors.navy, fontSize: 10.5, lineHeight: 14, fontWeight: '800' },
  clinicRows: { gap: 2 },
  clinicRow: { minHeight: 31, flexDirection: 'row', alignItems: 'center', gap: 7 },
  clinicDot: { width: 8, height: 8, borderRadius: 4 },
  clinicLabel: { flex: 1, color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  clinicValue: { fontSize: 13, fontWeight: '900' },
  reliabilityCard: { padding: 15, marginBottom: 10 },
  reliabilityGrid: { flexDirection: 'row', gap: 9 },
  reliabilityMetric: { flex: 1, minWidth: 0, borderRadius: 16, backgroundColor: '#FBFCFD', borderWidth: 1, borderColor: colors.lightBorder, padding: 10 },
  reliabilityLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900' },
  reliabilityValue: { fontSize: 20, fontWeight: '900', marginTop: 3 },
  reliabilityRail: { height: 6, borderRadius: 999, backgroundColor: '#E9EDF1', overflow: 'hidden', marginTop: 7 },
  reliabilityFill: { height: '100%', borderRadius: 999 },
  sourceUnavailableCard: { marginTop: 12, minHeight: 104, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  sourceUnavailableIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF2CC' },
  sourceUnavailableCopy: { flex: 1, minWidth: 0 },
  sourceUnavailableTitle: { fontSize: 16.5, fontWeight: '800', color: colors.navy },
  sourceUnavailableMessage: { marginTop: 4, fontSize: 13.5, lineHeight: 19, color: colors.mutedText },
  sourceRetryButton: { minHeight: 44, paddingHorizontal: 13, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.cream, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sourceRetryText: { fontSize: 13.5, fontWeight: '800', color: colors.navy },
  inlineSourceError: { minHeight: 64, marginTop: 12, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF8E8', borderWidth: StyleSheet.hairlineWidth, borderColor: '#E9D39A' },
  inlineSourceErrorCompact: { minHeight: 52 },
  inlineSourceErrorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#704A00' },
  sourceWarning: { minHeight: 46, borderRadius: 14, backgroundColor: colors.amberSoft, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, marginTop: 10 },
  sourceWarningText: { flex: 1, color: '#7A4A00', fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  footerMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  footerMetaText: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  inlineEmpty: { minHeight: 74, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  inlineEmptyIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  inlineEmptyTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  inlineEmptySub: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 },
  loadingHero: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  loadingTitle: { color: '#fff', fontSize: 18, fontWeight: '900', marginTop: 14 },
  loadingSub: { maxWidth: 420, color: 'rgba(255,255,255,0.64)', fontSize: 12.5, lineHeight: 18, textAlign: 'center', fontWeight: '700', marginTop: 5 },
  skeletonCard: { minHeight: 128, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, padding: 18, marginBottom: 14, ...shadow.soft },
  skeletonTitle: { width: '42%', height: 17, borderRadius: 8, backgroundColor: '#E9ECEF' },
  skeletonLine: { width: '92%', height: 12, borderRadius: 6, backgroundColor: '#F0F2F4', marginTop: 16 },
  errorCard: { alignItems: 'center', paddingVertical: 28 },
  errorIcon: { width: 54, height: 54, borderRadius: 20, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
  errorTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 12 },
  errorSub: { maxWidth: 440, color: colors.mutedText, fontSize: 12.5, lineHeight: 18, textAlign: 'center', fontWeight: '700', marginTop: 5 },
  retryButton: { minHeight: 46, borderRadius: 16, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16, marginTop: 14 },
  retryText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  customRangeRow: { marginTop: 12, flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 8, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 12 },
  customDateField: { flex: 1, minWidth: 132 },
  customDateLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8, marginBottom: 5 },
  customDateButton: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 8 },
  customDateButtonActive: { borderColor: 'rgba(233,107,91,0.50)', backgroundColor: colors.coralSoft },
  customDateButtonText: { flex: 1, color: colors.text, fontSize: 12.5, fontWeight: '900' },
  customRangeArrow: { width: 30, height: 46, alignItems: 'center', justifyContent: 'center' },
  planSourceNotice: { minHeight: 64, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginBottom: 12, borderWidth: 1 },
  planSourceWarn: { backgroundColor: colors.amberSoft, borderColor: 'rgba(245,166,35,0.20)' },
  planSourceGood: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.20)' },
  planSourceTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  planSourceText: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 2 },
  intelligenceCard: { padding: 16, marginBottom: 14 },
  sectionLead: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginBottom: 12 },
  rangeMetricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rangeMetric: { flexGrow: 1, flexBasis: 135, minWidth: 128, borderRadius: 17, backgroundColor: '#FBFCFD', borderWidth: 1, borderColor: colors.lightBorder, padding: 11 },
  rangeMetricDot: { width: 7, height: 7, borderRadius: 4, marginBottom: 7 },
  rangeMetricLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  rangeMetricValue: { fontSize: 23, fontWeight: '900', marginTop: 3 },
  rangeMetricNote: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', lineHeight: 13, marginTop: 2 },
  loadCapacitySplit: { marginTop: 10, gap: 9 },
  loadPanel: { borderRadius: 19, padding: 13, backgroundColor: colors.purpleSoft },
  capacityPanel: { borderRadius: 19, padding: 13, backgroundColor: colors.cream },
  miniKicker: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: 0.9, marginBottom: 7 },
  loadStatRow: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(16,33,61,0.06)' },
  loadStatLabel: { flex: 1, color: colors.mutedText, fontSize: 11, fontWeight: '800' },
  loadStatValue: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  capacityPanelTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, marginBottom: 3 },
  capacityStatusText: { color: colors.text, fontSize: 12, fontWeight: '900' },
  balanceBadge: { minHeight: 32, borderRadius: 12, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  balanceBadgeText: { fontSize: 12, fontWeight: '900' },
  groupCapacityRow: { flexDirection: 'row', gap: 7, marginTop: 9 },
  groupCapacityPill: { flex: 1, borderRadius: 14, backgroundColor: '#fff', padding: 9, borderWidth: 1, borderColor: colors.lightBorder },
  groupCapacityKey: { color: colors.purple, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.6 },
  groupCapacityValue: { color: colors.text, fontSize: 10.5, fontWeight: '900', marginTop: 3 },
  eventReportCard: { padding: 15, marginBottom: 14 },
  eventSummaryRow: { marginBottom: 9 },
  eventTypeBreakdown: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 9 },
  eventTypePill: { minHeight: 30, borderRadius: 11, backgroundColor: colors.coralSoft, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  eventTypeLabel: { color: colors.text, fontSize: 9.5, fontWeight: '800' },
  eventTypeCount: { color: colors.coral, fontSize: 10.5, fontWeight: '900' },
  eventReportList: { gap: 2 },
  eventReportRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(16,33,61,0.06)' },
  eventImpactOrb: { width: 39, height: 39, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  eventImpactValue: { fontSize: 11.5, fontWeight: '900' },
  eventReportTitle: { color: colors.text, fontSize: 12, fontWeight: '900' },
  eventReportMeta: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 3 },
  eventSlotPill: { minHeight: 26, borderRadius: 10, backgroundColor: colors.cream, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
  eventSlotText: { color: colors.mutedText, fontSize: 9, fontWeight: '900' },
  eventReportExpandButton: { minHeight: 44, marginTop: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.coralSoft, backgroundColor: 'rgba(255,255,255,0.78)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12 },
  eventReportExpandText: { color: colors.coral, fontSize: 10.5, fontWeight: '900' },
  peopleCard: { padding: 15, marginBottom: 14 },
  peopleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  peopleFooter: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  peopleFact: { flexGrow: 1, flexBasis: 120, minWidth: 110, borderRadius: 14, backgroundColor: colors.cream, padding: 9 },
  peopleFactValue: { color: colors.text, fontSize: 16, fontWeight: '900' },
  peopleFactLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 2 },
  learningClinicalRow: { marginBottom: 0 },
  sourceHealthStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 5, paddingHorizontal: 3 },
  sourceHealthItem: { minHeight: 34, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.68)', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5 },
  sourceHealthDot: { width: 6, height: 6, borderRadius: 3 },
  sourceHealthLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800' },
  sourceHealthValue: { color: colors.text, fontSize: 9.5, fontWeight: '900' },
});
const s = baseScreenStyles;
