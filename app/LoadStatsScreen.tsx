import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import SemanticTextInput from './components/SemanticTextInput';
import AdaptiveGrid from './components/AdaptiveGrid';
import { LoadSignalTile, LoadStatsHero } from './components/OperationalPremiumVisuals';
import { doc, getDoc } from 'firebase/firestore';
import ManpowerDirectEntryCard from './manpower/ManpowerDirectEntryCard';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { getOperationalShiftSlots } from './shiftTiming';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { useAppSession } from './session/AppSessionContext';
import { useDemoMode } from './demo/DemoModeContext';
import { useRoster } from './useRoster';
import {
  actingSupervisorAreaLabel,
  actingSupervisorPhaseLabel,
  actingSupervisorShiftLabel,
  formatActingSupervisorExpiry,
  isActingSupervisorSlotAllowed,
} from './actingSupervisor/actingSupervisorAccess';
import { useActingSupervisorAccess } from './actingSupervisor/useActingSupervisorAccess';
import { validateActingSupervisorWrite } from './actingSupervisor/actingSupervisorServer';
import {
  CC_AREA_ORDER,
  DEFAULT_IDEAL_HOURS,
  GC_AREA_ORDER,
  defaultCoverageSettings,
  normalizeCoverageSettings,
} from './coverageSettings';
import {
  buildLoadStatsDocumentId,
  createLoadStatsRequestTracker,
  createLoadStatsSelection,
  isSameLoadStatsSelection,
} from './loadStats/loadStatsIdentity';
import { readLoadStatsSelectionFromRouteParams } from './loadStats/loadStatsDashboardBinding';
import { notifyDashboardLoadStatsSaved } from './loadStats/loadStatsDashboardFreshness';
import { readLoadStats, saveLoadStats } from './loadStats/loadStatsFirestoreService';
import { loadStatsSaveFeedback } from './loadStats/loadStatsSaveFeedback';
import { normalizeLoadStatsNumberEntry } from './loadStats/loadStatsNumberInput';
import { buildDemoLoadStatsSaveRecord, readDemoLoadStats } from './loadStats/loadStatsDemoService';
import {
  canEditLoadStats,
  findIncompleteLoadStatsAreas,
  projectLoadStatsFormValues,
  projectLoadStatsOperationalStates,
} from './loadStats/loadStatsSelectors';
import type {
  LoadStatsOperationalStatus,
  LoadStatsReadResult,
  LoadStatsReadStatus,
  LoadStatsSelection,
  LoadStatsShift,
} from './loadStats/loadStatsTypes';

const ACTIVE_SHIFT_SWITCH_HOUR = 19;
const ER_LOAD_AREAS = ['ER'];
const CC_LOAD_AREAS = CC_AREA_ORDER;
const GC_LOAD_AREAS = GC_AREA_ORDER;
const CLINIC_LOAD_AREAS = ['PFT', 'BRONCH', 'PR'];

type LoadGroup = 'cc' | 'gc' | 'er' | 'clinics';
type ShiftCode = 'DAY' | 'NIGHT';
type ShiftPeriod = 'this' | 'next';

export default function LoadStatsScreen({ route, navigation }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/LoadStatsScreen.tsx']);
  const ui = useDutySyncUI();
  const session = useAppSession();
  const demoMode = useDemoMode();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const managementCanEdit = canEditLoadStats(currentRole);
  const actingSupervisorRequested = currentRole === 'employee' && route?.params?.actingSupervisor === true;
  const employeeId = session.viewerEmployeeId || user?.employeeIdNormalized || user?.employeeId || user?.id || '';
  const { loading: actingRosterLoading, items: actingRosterItems } = useRoster(actingSupervisorRequested ? employeeId : '', { includePreviousOperationalDay: true });
  const actingSupervisorAccess = useActingSupervisorAccess(actingRosterItems, actingSupervisorRequested);
  const canPickGroup = managementCanEdit;
  const routeSelection = readLoadStatsSelectionFromRouteParams(route?.params);
  const routeInitialGroup = normalizeLoadGroup(routeSelection?.group || route?.params?.group || route?.params?.initialGroup);
  const routeInitialDate = normalizeLoadDate(routeSelection?.dateKey || route?.params?.date);
  const routeInitialShift = normalizeLoadShift(routeSelection?.shift || route?.params?.shift);
  const routeDisplayLabel = String(route?.params?.displayLabel || '').trim();
  const allowedGroup = routeInitialGroup || inferUserLoadGroup(user);
  const [group, setGroup] = useState<LoadGroup>(canPickGroup ? (routeInitialGroup || 'cc') : allowedGroup);
  const [period, setPeriod] = useState<ShiftPeriod>('this');
  const [shiftOverride, setShiftOverride] = useState<ShiftCode | null>(null);
  const [routeContextActive, setRouteContextActive] = useState(!!routeInitialDate && !!routeInitialShift);
  const [clockAnchor, setClockAnchor] = useState(() => new Date());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState<Record<string, string>>({});
  const [operationalStates, setOperationalStates] = useState<Record<string, LoadStatsOperationalStatus | ''>>({});
  const [validationMessage, setValidationMessage] = useState('');
  const [ideals, setIdeals] = useState<{
    cc: Record<string, number>;
    gc: Record<string, number>;
    er: Record<string, number>;
    clinics: Record<string, number>;
  }>({ cc: {}, gc: {}, er: {}, clinics: {} });
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('');
  const [readStatus, setReadStatus] = useState<LoadStatsReadStatus>('not_submitted');
  const readTrackerRef = useRef(createLoadStatsRequestTracker());
  const activeSelectionRef = useRef<LoadStatsSelection | null>(null);
  const saveSequenceRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const revisionsRef = useRef(new Map<string, number>());

  const shiftInfo = useMemo(
    () => {
      if (actingSupervisorRequested && actingSupervisorAccess) {
        const slot = period === 'next' ? actingSupervisorAccess.nextSlot : actingSupervisorAccess.assignment;
        return { date: slot.dateKey, shift: slot.shift };
      }
      if (routeContextActive && routeInitialDate && routeInitialShift) {
        return { date: routeInitialDate, shift: routeInitialShift };
      }
      return group === 'clinics'
        ? getClinicShiftInfo(period, clockAnchor)
        : getShiftInfo(period, shiftOverride, clockAnchor);
    },
    [
      actingSupervisorAccess?.assignment.dateKey,
      actingSupervisorAccess?.assignment.shift,
      actingSupervisorAccess?.nextSlot.dateKey,
      actingSupervisorAccess?.nextSlot.shift,
      actingSupervisorRequested,
      clockAnchor,
      group,
      period,
      routeContextActive,
      routeInitialDate,
      routeInitialShift,
      shiftOverride,
    ],
  );
  const areas = group === 'cc' ? CC_LOAD_AREAS : group === 'gc' ? GC_LOAD_AREAS : group === 'clinics' ? CLINIC_LOAD_AREAS : ER_LOAD_AREAS;
  const loadStatsSelection = useMemo(
    () => createLoadStatsSelection({ dateKey: shiftInfo.date, shift: shiftInfo.shift, group }),
    [group, shiftInfo.date, shiftInfo.shift],
  );
  const loadStatsSelectionKey = buildLoadStatsDocumentId(loadStatsSelection);
  const routeSelectionKey = routeSelection ? buildLoadStatsDocumentId(routeSelection) : '';
  const actingSelectionAllowed = !!actingSupervisorAccess && group !== 'clinics' && isActingSupervisorSlotAllowed(
    actingSupervisorAccess,
    {
      dateKey: loadStatsSelection.dateKey,
      shift: loadStatsSelection.shift,
      area: loadStatsSelection.group,
    },
  );
  const canEdit = managementCanEdit || (actingSupervisorRequested && actingSelectionAllowed);
  activeSelectionRef.current = loadStatsSelection;

  useEffect(() => {
    if (!routeSelection) return;
    const nextGroup = normalizeLoadGroup(routeSelection.group);
    if (canPickGroup && nextGroup) setGroup(nextGroup);
    if (!actingSupervisorRequested) {
      setRouteContextActive(true);
      setPeriod('this');
    }
    setShiftOverride(null);
  }, [actingSupervisorRequested, routeSelectionKey]);

  useEffect(() => {
    if (!actingSupervisorRequested || !actingSupervisorAccess) return;
    setGroup(actingSupervisorAccess.area);
    setRouteContextActive(false);
    setShiftOverride(null);

    if (
      routeInitialDate
      && routeInitialShift
      && routeInitialDate === actingSupervisorAccess.nextSlot.dateKey
      && routeInitialShift === actingSupervisorAccess.nextSlot.shift
    ) {
      setPeriod('next');
      return;
    }

    setPeriod('this');
  }, [
    actingSupervisorAccess?.area,
    actingSupervisorAccess?.assignment.dateKey,
    actingSupervisorAccess?.assignment.shift,
    actingSupervisorAccess?.nextSlot.dateKey,
    actingSupervisorAccess?.nextSlot.shift,
    actingSupervisorRequested,
    routeSelectionKey,
  ]);

  useEffect(() => {
    setHours(Object.fromEntries(areas.map((area) => [area, ''])));
    setOperationalStates(Object.fromEntries(areas.map((area) => [area, ''])));
    setValidationMessage('');
  }, [group]);

  useEffect(() => {
    if (actingSupervisorRequested && (!actingSupervisorAccess || !actingSelectionAllowed)) return;
    void loadForSelection(loadStatsSelection, areas);
  }, [
    loadStatsSelectionKey,
    actingSupervisorRequested,
    actingSelectionAllowed,
    actingSupervisorAccess?.expiresAtIso,
    demoMode.isDemoMode,
    demoMode.state.loadStatsShifts,
  ]);

  useEffect(() => () => {
    readTrackerRef.current.clear();
  }, []);

  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => {
      if (!routeContextActive) setClockAnchor(new Date());
    });
    return unsubscribe;
  }, [navigation, routeContextActive]);

  // Chair access is a separate server-authorized action, not generic Load Stats
  // editing. The Home entry routes here without revealing the manager form.
  if (route?.params?.directManpower === true && !managementCanEdit && !actingSupervisorRequested) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={[ui.scroll, s.scrollContent]}>
          <AppHeader title="Manpower Needed" user={user} navigation={navigation} showBack />
          <ManpowerDirectEntryCard isDemo={demoMode.isDemoMode} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (actingSupervisorRequested && (actingRosterLoading || !actingSupervisorAccess || !actingSelectionAllowed)) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
          <AppHeader
            title="Load Stats"
            subtitle="Acting Supervisor access"
            user={user}
            navigation={navigation}
            backFallback={APP_HOME_FALLBACK}
            showBack
          />
          <PremiumCard style={s.actingAccessGate}>
            <View style={s.actingAccessGateIcon}>
              {actingRosterLoading
                ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
                : <Ionicons name="lock-closed-outline" size={25} color={appearanceColor(colors.coral, 'accent')} />}
            </View>
            <Text style={s.actingAccessGateTitle}>
              {actingRosterLoading ? 'Verifying supervisor assignment' : 'Shift access unavailable'}
            </Text>
            <Text style={s.actingAccessGateText}>
              {actingRosterLoading
                ? 'Checking your current roster assignment and handover window.'
                : 'This Load Stats context is outside your assigned or immediate next supervisor shift, or the access window has ended.'}
            </Text>
          </PremiumCard>
        </ScrollView>
      </SafeAreaView>
    );
  }

  function selectPeriod(nextPeriod: ShiftPeriod) {
    setClockAnchor(new Date());
    setRouteContextActive(false);
    setPeriod(nextPeriod);
    setShiftOverride(null);
  }

  function selectShift(nextShift: ShiftCode) {
    setClockAnchor(new Date());
    setRouteContextActive(false);
    setShiftOverride(nextShift);
  }

  async function loadForSelection(selection: LoadStatsSelection, selectedAreas: readonly string[]) {
    const request = readTrackerRef.current.start(selection);
    try {
      setLoading(true);
      setReadStatus('loading');
      setLastUpdatedLabel('');

      let coverageData: any = null;
      let statsResult: LoadStatsReadResult;
      if (demoMode.isDemoMode) {
        coverageData = defaultCoverageSettings();
        statsResult = readDemoLoadStats(demoMode.state.loadStatsShifts, selection);
      } else {
        const [coverageSnap, liveStatsResult] = await Promise.all([
          getDoc(doc(db, 'settings', 'coverage')),
          readLoadStats(selection),
        ]);
        coverageData = coverageSnap.exists() ? coverageSnap.data() : null;
        statsResult = liveStatsResult;
      }

      if (!readTrackerRef.current.isCurrent(request)) return;
      if (statsResult.status === 'error') throw statsResult.error;

      const nextIdeals = normalizeIdealData(coverageData);
      setIdeals(nextIdeals);
      setHours(projectLoadStatsFormValues(statsResult.documentData, selection, selectedAreas));
      setOperationalStates(projectLoadStatsOperationalStates(statsResult.documentData, selection, selectedAreas));
      setValidationMessage('');
      setReadStatus(statsResult.status);
      revisionsRef.current.set(buildLoadStatsDocumentId(selection), Number(statsResult.documentData?.revision || 0));
      if (statsResult.status === 'submitted') {
        const data = statsResult.documentData;
        setLastUpdatedLabel(formatUpdatedLine(data.updatedAt, data.updatedByName || data.updatedBy));
      } else {
        setLastUpdatedLabel('No shift stats submitted yet.');
      }
    } catch (error) {
      console.log('Load stats load error:', error);
      if (readTrackerRef.current.isCurrent(request)) {
        setReadStatus('error');
        setHours(Object.fromEntries(selectedAreas.map((area) => [area, ''])));
        setOperationalStates(Object.fromEntries(selectedAreas.map((area) => [area, ''])));
        setValidationMessage('');
        setLastUpdatedLabel('Load stats unavailable.');
        Alert.alert('Error', 'Could not load shift stats.');
      }
    } finally {
      if (readTrackerRef.current.isCurrent(request)) setLoading(false);
    }
  }

  function updateHour(area: string, value: string) {
    const clean = normalizeLoadStatsNumberEntry(value);
    setHours((prev) => ({ ...prev, [area]: clean }));
    if (group !== 'clinics' && Number(clean) > 0) {
      setOperationalStates((prev) => ({ ...prev, [area]: 'active' }));
    }
    setValidationMessage('');
  }

  function selectOperationalStatus(area: string, status: LoadStatsOperationalStatus) {
    setOperationalStates((prev) => ({ ...prev, [area]: status }));
    setHours((prev) => {
      if (status === 'no_patients' || status === 'closed') return { ...prev, [area]: '0' };
      return Number(prev[area]) > 0 ? prev : { ...prev, [area]: '' };
    });
    setValidationMessage('');
  }

  function calculateRequired(area: string) {
    if (group === 'clinics') return 0;
    const actual = Number(hours[area] || 0);
    const ideal = Number(ideals[group]?.[area] || 0);
    if (!Number.isFinite(actual) || !Number.isFinite(ideal) || ideal <= 0) return 0;
    return actual / ideal;
  }

  async function save() {
    if (!canEdit || saveInFlightRef.current) return;
    if (group !== 'clinics') {
      const incompleteAreas = findIncompleteLoadStatsAreas({
        areas,
        values: hours,
        operationalStates,
      });
      const completedAreaCount = Math.max(0, areas.length - incompleteAreas.length);
      if (completedAreaCount === 0) {
        setValidationMessage('Enter at least one area before saving progress.');
        Alert.alert(
          'Nothing to save yet',
          'Enter working hours or choose No patients / Closed for at least one area, then save your progress.',
        );
        return;
      }
    }
    const selectionAtSave = loadStatsSelection;
    const groupAtSave = group;
    const areasAtSave = [...areas];
    const valuesAtSave = Object.freeze({ ...hours });
    const operationalStatesAtSave = Object.freeze({ ...operationalStates });
    const idealsAtSave = Object.freeze({ ...ideals[group] });
    const saveSequence = ++saveSequenceRef.current;

    try {
      saveInFlightRef.current = true;
      setSaving(true);
      if (actingSupervisorRequested) {
        if (!actingSupervisorAccess || !actingSelectionAllowed || selectionAtSave.shift === 'CLINIC') {
          throw new Error('ACTING_SUPERVISOR_ACCESS_DENIED');
        }
        await validateActingSupervisorWrite({
          targetDate: selectionAtSave.dateKey,
          targetShift: selectionAtSave.shift,
          targetArea: actingSupervisorAccess.area,
          affectedDates: [selectionAtSave.dateKey],
          purpose: 'load_stats',
        });
      }
      const saveInput = {
        expectedRevision: revisionsRef.current.get(buildLoadStatsDocumentId(selectionAtSave)) ?? 0,
        selection: selectionAtSave,
        areas: areasAtSave,
        values: valuesAtSave,
        operationalStates: operationalStatesAtSave,
        ideals: idealsAtSave,
        actor: {
          employeeId: user?.employeeId,
          email: user?.email,
          fullName: user?.fullName,
          name: user?.name,
        },
      };

      if (demoMode.isDemoMode) {
        const demoRecord = buildDemoLoadStatsSaveRecord(saveInput);
        demoMode.dispatch({ type: 'save_load_stats', documentId: demoRecord.documentId, data: demoRecord.data });
        if (activeSelectionRef.current && isSameLoadStatsSelection(activeSelectionRef.current, selectionAtSave)) {
          setHours(projectLoadStatsFormValues(demoRecord.data, selectionAtSave, areasAtSave));
          setOperationalStates(projectLoadStatsOperationalStates(demoRecord.data, selectionAtSave, areasAtSave));
          setReadStatus('submitted');
          setLastUpdatedLabel(formatUpdatedLine(demoRecord.data.updatedAt, demoRecord.data.updatedByName || demoRecord.data.updatedBy));
        }
        const remaining = groupAtSave === 'clinics'
          ? areasAtSave.filter((area) => !String(valuesAtSave[area] ?? '').trim()).length
          : findIncompleteLoadStatsAreas({ areas: areasAtSave, values: valuesAtSave, operationalStates: operationalStatesAtSave }).length;
        Alert.alert('Saved', groupAtSave === 'clinics'
          ? (remaining > 0
            ? `Clinic progress saved locally · ${areasAtSave.length - remaining}/${areasAtSave.length} services ready.`
            : 'Demo clinic staffing needs completed locally.')
          : remaining > 0
            ? `Progress saved locally · ${areasAtSave.length - remaining}/${areasAtSave.length} areas complete.`
            : 'Demo shift load stats completed locally.');
        return;
      }

      await saveLoadStats(saveInput);
      notifyDashboardLoadStatsSaved(selectionAtSave);
      if (activeSelectionRef.current && isSameLoadStatsSelection(activeSelectionRef.current, selectionAtSave)) {
        const remaining = groupAtSave === 'clinics'
          ? areasAtSave.filter((area) => !String(valuesAtSave[area] ?? '').trim()).length
          : findIncompleteLoadStatsAreas({ areas: areasAtSave, values: valuesAtSave, operationalStates: operationalStatesAtSave }).length;
        Alert.alert('Saved', groupAtSave === 'clinics'
          ? (remaining > 0
            ? `Clinic progress saved · ${areasAtSave.length - remaining}/${areasAtSave.length} services ready.`
            : 'Clinic staffing needs completed.')
          : remaining > 0
            ? `Progress saved · ${areasAtSave.length - remaining}/${areasAtSave.length} areas complete.`
            : 'Shift load stats completed.');
        await loadForSelection(selectionAtSave, areasAtSave);
      } else {
        const savedContext = `${selectionAtSave.dateKey} ${selectionAtSave.shift} ${selectionAtSave.group.toUpperCase()}`;
        Alert.alert('Saved', groupAtSave === 'clinics'
          ? `Clinic staffing progress saved for ${savedContext}.`
          : `Load Stats progress saved for ${savedContext}.`);
      }
    } catch (error) {
      // Never print raw server error payloads or actor fields in client logs.
      if (error instanceof Error && (error.message === 'INVALID_LOAD_STATS_VALUE' || error.message.startsWith('INVALID_CLINIC_STAFF_COUNT:'))) {
        Alert.alert('Invalid value', groupAtSave === 'clinics' ? 'Enter a whole number of staff for each clinic service.' : 'Working hours must be valid numbers.');
      } else if (error instanceof Error && (error.message.startsWith('INCOMPLETE_LOAD_STATS_AREA_STATE:') || error.message.startsWith('ACTIVE_LOAD_STATS_REQUIRES_POSITIVE_HOURS:'))) {
        Alert.alert('Complete area status', 'Active areas need working hours above zero. Otherwise choose No patients or Closed.');
      } else if (error instanceof Error && error.message === 'ACTING_SUPERVISOR_ACCESS_DENIED') {
        Alert.alert('Supervisor access ended', 'This shift is no longer inside your Acting Supervisor access window.');
      } else {
        const feedback = loadStatsSaveFeedback(error);
        Alert.alert(feedback.title, feedback.message);
      }
    } finally {
      if (saveSequenceRef.current === saveSequence) {
        saveInFlightRef.current = false;
        setSaving(false);
      }
    }
  }

  const incompletePresentationAreas = group === 'clinics'
    ? areas.filter((area) => !String(hours[area] || '').trim())
    : findIncompleteLoadStatsAreas({ areas, values: hours, operationalStates });
  const readyAreaCount = Math.max(0, areas.length - incompletePresentationAreas.length);
  const activeAreaCount = group === 'clinics'
    ? areas.filter((area) => Number(hours[area] || 0) > 0).length
    : areas.filter((area) => operationalStates[area] === 'active').length;
  const inactiveAreaCount = group === 'clinics'
    ? incompletePresentationAreas.length
    : areas.filter((area) => operationalStates[area] === 'no_patients' || operationalStates[area] === 'closed').length;
  const groupLabel = group === 'clinics' ? 'CLINICS' : group.toUpperCase();
  const shiftLabel = group === 'clinics' ? 'Clinic Period' : shiftInfo.shift === 'DAY' ? 'Day Shift' : 'Night Shift';

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        <LoadStatsHero
          navigation={navigation}
          groupLabel={groupLabel}
          dateLabel={formatShortDate(shiftInfo.date)}
          shiftLabel={shiftLabel}
          contextLabel={routeContextActive && routeDisplayLabel ? routeDisplayLabel : group === 'clinics' ? 'Clinic staffing needs' : 'Enter shift working hours'}
          readyCount={readyAreaCount}
          totalCount={areas.length}
          loading={loading}
          error={readStatus === 'error'}
        />

        <ManpowerDirectEntryCard isDemo={demoMode.isDemoMode} />

        <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={10} style={s.signalGrid} testID="load-stats-signal-grid">
          <LoadSignalTile label={group === 'clinics' ? 'Entered' : 'Ready'} value={readyAreaCount} icon="checkmark-circle-outline" tone="sage" />
          <LoadSignalTile label={group === 'clinics' ? 'With need' : 'Active'} value={activeAreaCount} icon={group === 'clinics' ? 'people-outline' : 'pulse-outline'} tone="blue" />
          <LoadSignalTile label={group === 'clinics' ? 'Remaining' : 'Inactive'} value={inactiveAreaCount} icon="time-outline" tone={inactiveAreaCount > 0 ? 'coral' : 'purple'} />
        </AdaptiveGrid>

        {actingSupervisorRequested && actingSupervisorAccess && (
          <View style={s.actingScopeCard}>
            <View style={s.actingScopeHeader}>
              <View style={s.actingScopeIcon}>
                <Ionicons name="shield-checkmark-outline" size={22} color="#FFFFFF" />
              </View>
              <View style={s.actingScopeCopy}>
                <Text style={s.actingScopeKicker}>ACTING SUPERVISOR · {actingSupervisorAccess.code}</Text>
                <Text style={s.actingScopeTitle}>{actingSupervisorAreaLabel(actingSupervisorAccess.area)} · {actingSupervisorPhaseLabel(actingSupervisorAccess.phase)}</Text>
                <Text style={s.actingScopeMeta}>My shift + next shift · Access until {formatActingSupervisorExpiry(actingSupervisorAccess)}</Text>
              </View>
            </View>

            <View style={s.actingPeriodSwitch}>
              <TouchableOpacity
                style={[s.actingPeriodButton, period === 'this' && s.actingPeriodButtonActive]}
                onPress={() => selectPeriod('this')}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityState={{ selected: period === 'this' }}
              >
                <View style={s.actingPeriodTopRow}>
                  <Text style={[s.actingPeriodEyebrow, period === 'this' && s.actingPeriodEyebrowActive]}>MY SHIFT</Text>
                  {period === 'this' && <Ionicons name="checkmark-circle" size={15} color="#FFFFFF" />}
                </View>
                <Text style={[s.actingPeriodTitle, period === 'this' && s.actingPeriodTitleActive]}>
                  {actingSupervisorShiftLabel(actingSupervisorAccess.assignment.shift)} · {formatShortDate(actingSupervisorAccess.assignment.dateKey)}
                </Text>
              </TouchableOpacity>

              <View style={s.actingPeriodArrow}>
                <Ionicons name="arrow-forward" size={15} color="rgba(255,255,255,0.54)" />
              </View>

              <TouchableOpacity
                style={[s.actingPeriodButton, period === 'next' && s.actingPeriodButtonActive]}
                onPress={() => selectPeriod('next')}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityState={{ selected: period === 'next' }}
              >
                <View style={s.actingPeriodTopRow}>
                  <Text style={[s.actingPeriodEyebrow, period === 'next' && s.actingPeriodEyebrowActive]}>NEXT SHIFT</Text>
                  {period === 'next' && <Ionicons name="checkmark-circle" size={15} color="#FFFFFF" />}
                </View>
                <Text style={[s.actingPeriodTitle, period === 'next' && s.actingPeriodTitleActive]}>
                  {actingSupervisorShiftLabel(actingSupervisorAccess.nextSlot.shift)} · {formatShortDate(actingSupervisorAccess.nextSlot.dateKey)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <PremiumCard style={{ ...s.card, ...s.contextCard }}>
          {!actingSupervisorRequested && (
            <>
              <View style={s.sectionHeadingRow}><View style={s.sectionHeadingIcon}><Ionicons name="calendar-outline" size={17} color={appearanceColor(colors.coral, 'accent')} /></View><Text style={s.sectionTitle}>{group === 'clinics' ? 'Clinic Period' : 'Shift Period'}</Text></View>
              <View style={s.chipRow}>
                <ChoiceChip label="This Shift" active={period === 'this' && !routeContextActive} onPress={() => selectPeriod('this')} />
                <ChoiceChip label="Next Shift" active={period === 'next' && !routeContextActive} onPress={() => selectPeriod('next')} />
              </View>
              {group !== 'clinics' && (
                <>
                  <View style={s.sectionHeadingRow}><View style={s.sectionHeadingIcon}><Ionicons name="pulse-outline" size={17} color={colors.blue} /></View><Text style={s.sectionTitle}>Shift</Text></View>
                  <View style={s.chipRow}>
                    <ChoiceChip label="Day" active={shiftInfo.shift === 'DAY'} onPress={() => selectShift('DAY')} />
                    <ChoiceChip label="Night" active={shiftInfo.shift === 'NIGHT'} onPress={() => selectShift('NIGHT')} />
                  </View>
                </>
              )}
            </>
          )}
          <View style={s.shiftSummary}>
            <Ionicons name="calendar-outline" size={16} color={appearanceColor(colors.coral, 'accent')} />
            <Text style={s.shiftSummaryText}>
              {formatShortDate(shiftInfo.date)} · {group === 'clinics' ? 'Clinic Period' : shiftInfo.shift === 'DAY' ? 'Day Shift' : 'Night Shift'}
            </Text>
          </View>
          {!!lastUpdatedLabel && <Text style={s.lastUpdated}>{lastUpdatedLabel}</Text>}
          {readStatus === 'error' && <Text style={s.loadErrorText}>Could not load this exact selection.</Text>}
        </PremiumCard>

        {canPickGroup && (
          <PremiumCard style={{ ...s.card, ...s.contextCard }}>
            <View style={s.sectionHeadingRow}><View style={s.sectionHeadingIcon}><Ionicons name="medical-outline" size={17} color={appearanceColor(colors.purple, 'info')} /></View><Text style={s.sectionTitle}>Area</Text></View>
            <View style={s.chipRow}>
              <ChoiceChip label="CC" active={group === 'cc'} onPress={() => setGroup('cc')} />
              <ChoiceChip label="GC" active={group === 'gc'} onPress={() => setGroup('gc')} />
              <ChoiceChip label="ER" active={group === 'er'} onPress={() => setGroup('er')} />
              <ChoiceChip label="Clinics" active={group === 'clinics'} onPress={() => setGroup('clinics')} />
            </View>
          </PremiumCard>
        )}

        <PremiumCard style={s.card}>
          <View style={s.entryHeader}>
            <View style={s.entryHeaderIcon}>
              <Ionicons name={group === 'clinics' ? 'people-outline' : 'pulse-outline'} size={20} color={appearanceColor(colors.coral, 'accent')} />
            </View>
            <View style={s.entryHeaderText}>
              <Text style={s.sectionTitle}>{group === 'clinics' ? 'Clinic Staffing Needs' : 'Area Load & Status'}</Text>
              <Text style={s.entryGuideText}>
                {group === 'clinics'
                  ? 'Enter the staffing need for each clinic service.'
                  : 'Enter any areas you know now and save progress. Active areas need hours; No patients / Closed count as complete with 0. Reminders continue until every area is complete.'}
              </Text>
            </View>
            {group !== 'clinics' && (
              <View style={s.progressPill}>
                <Text style={s.progressValue}>
                  {readyAreaCount}/{areas.length}
                </Text>
                <Text style={s.progressLabel}>ready</Text>
              </View>
            )}
          </View>
          {!!validationMessage && group !== 'clinics' && (
            <View style={s.validationBanner}>
              <Ionicons name="alert-circle-outline" size={17} color={appearanceColor(colors.coral, 'accent')} />
              <Text style={s.validationText}>{validationMessage}</Text>
            </View>
          )}
          {loading ? (
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} style={{ marginVertical: 24 }} />
          ) : (
            <AdaptiveGrid minItemWidth={134} maxColumns={2} gap={10} style={s.areaInputGrid}>
              {areas.map((area) => {
                const status = operationalStates[area] || '';
                const inactive = status === 'no_patients' || status === 'closed';
                const unresolved = group !== 'clinics' && !status;
                return (
                  <View key={area} style={[s.inputTile, unresolved && s.inputTileUnresolved, status === 'no_patients' && s.inputTileNoPatients, status === 'closed' && s.inputTileClosed]}>
                    <View style={s.areaHeaderRow}>
                      <View style={s.areaNameWrap}>
                        <View style={[s.areaDot, status === 'active' && s.areaDotActive, status === 'no_patients' && s.areaDotNoPatients, status === 'closed' && s.areaDotClosed]} />
                        <Text style={s.areaName}>{group === 'clinics' ? clinicAreaLabel(area) : area}</Text>
                      </View>
                      {group !== 'clinics' && (
                        <Text style={[s.areaStateLabel, unresolved && s.areaStateLabelUnresolved]}>
                          {status === 'active' ? 'ACTIVE' : status === 'no_patients' ? 'NO PATIENTS' : status === 'closed' ? 'CLOSED' : 'CHOOSE STATUS'}
                        </Text>
                      )}
                    </View>

                    {group !== 'clinics' && (
                      <View style={s.stateChoiceRow}>
                        <AreaStateChip label="Active" icon="pulse-outline" active={status === 'active'} tone="navy" onPress={() => selectOperationalStatus(area, 'active')} disabled={!canEdit} />
                        <AreaStateChip label="No patients" icon="bed-outline" active={status === 'no_patients'} tone="sage" onPress={() => selectOperationalStatus(area, 'no_patients')} disabled={!canEdit} />
                        <AreaStateChip label="Closed" icon="lock-closed-outline" active={status === 'closed'} tone="purple" onPress={() => selectOperationalStatus(area, 'closed')} disabled={!canEdit} />
                      </View>
                    )}

                    <SemanticTextInput
                      semanticType="number"
                      minimum={0}
                      step={group === 'clinics' ? 1 : '0.25'}
                      value={hours[area] || ''}
                      onChangeText={(v) => updateHour(area, v)}
                      editable={canEdit && !inactive}
                      keyboardType="decimal-pad"
                      placeholder={group === 'clinics' ? 'Needed' : inactive ? '0' : 'Working hours'}
                      placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                      style={[s.input, inactive && s.inputInactive]}
                    />
                    <Text style={[s.requiredText, inactive && s.inactiveDetail]}>
                      {group === 'clinics'
                        ? `Needed: ${Number(hours[area] || 0).toFixed(0)}`
                        : status === 'no_patients'
                          ? 'No active patient load · 0 hours'
                          : status === 'closed'
                            ? 'Area closed for this shift · 0 hours'
                            : status === 'active'
                              ? `Required: ${calculateRequired(area).toFixed(2)} staff`
                              : 'Choose a status or enter working hours'}
                    </Text>
                  </View>
                );
              })}
            </AdaptiveGrid>
          )}
        </PremiumCard>

        <TouchableOpacity style={[s.saveBtn, (saving || !canEdit) && { opacity: 0.6 }]} onPress={save} disabled={saving || loading || !canEdit} activeOpacity={0.88}>
          {saving ? <ActivityIndicator color="#fff" /> : (
            <>
              <Ionicons name="checkmark-circle-outline" size={19} color="#fff" />
              <Text style={s.saveText}>{group === 'clinics' ? 'Save Clinic Needs' : incompletePresentationAreas.length > 0 ? 'Save Progress' : 'Complete Shift Load Stats'}</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function ChoiceChip({ label, active, onPress }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/LoadStatsScreen.tsx']);
  return (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress} activeOpacity={0.88} accessibilityRole="button" accessibilityState={{ selected: active }}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function AreaStateChip({ label, icon, active, tone, onPress, disabled }: any) {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/LoadStatsScreen.tsx']);
  const activeStyle = tone === 'sage' ? s.stateChipActiveSage : tone === 'purple' ? s.stateChipActivePurple : s.stateChipActiveNavy;
  const iconColor = active ? '#fff' : tone === 'sage' ? colors.sage : tone === 'purple' ? colors.purple : colors.navy;
  return (
    <TouchableOpacity
      style={[s.stateChip, active && activeStyle, disabled && s.stateChipDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.86}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      accessibilityLabel={`${label} area status`}
    >
      <Ionicons name={icon} size={14} color={iconColor} />
      <Text style={[s.stateChipText, active && s.stateChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function normalizeLoadGroup(value: any): LoadGroup | null {
  const text = String(value || '').toLowerCase();
  if (text === 'cc' || text === 'gc' || text === 'er' || text === 'clinics') return text;
  return null;
}

function normalizeLoadDate(value: any) {
  const text = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function normalizeLoadShift(value: any): LoadStatsShift | null {
  const text = String(value || '').trim().toUpperCase();
  return text === 'DAY' || text === 'NIGHT' || text === 'CLINIC' ? text : null;
}

function inferUserLoadGroup(user: any): LoadGroup {
  const raw = [user?.loadStatsArea, user?.coverageArea, user?.area, user?.rosterType, user?.department, user?.unit, user?.roleScope]
    .map((v) => String(v || '').toLowerCase())
    .join(' ');
  if (/\ber\b|emergency/.test(raw)) return 'er';
  if (/\bgc\b|general/.test(raw)) return 'gc';
  return 'cc';
}

function getShiftInfo(period: ShiftPeriod, override: ShiftCode | null, now = new Date()) {
  const slots = getOperationalShiftSlots(now);
  const baseSlot = period === 'next' ? slots.next : slots.current;

  if (!override || override === baseSlot.shift) {
    return { date: baseSlot.date, shift: baseSlot.shift };
  }

  const visibleSlotMatch = [slots.current, slots.next].find((slot) => slot.shift === override);
  if (visibleSlotMatch) {
    return { date: visibleSlotMatch.date, shift: visibleSlotMatch.shift };
  }

  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (override === 'NIGHT' && now.getHours() < 7) {
    date.setDate(date.getDate() - 1);
  }
  if (override === 'DAY' && now.getHours() >= ACTIVE_SHIFT_SWITCH_HOUR) {
    date.setDate(date.getDate() + 1);
  }

  return { date: toIsoDate(date), shift: override };
}

function getClinicShiftInfo(period: ShiftPeriod, now = new Date()) {
  const today = now;
  const thisClinicDate = nextClinicBusinessDate(today);
  const nextClinicDate = nextClinicBusinessDate(addDays(thisClinicDate, 1));
  const target = period === 'next' ? nextClinicDate : thisClinicDate;
  return { date: toIsoDate(target), shift: 'CLINIC' };
}

function normalizeIdealData(rawCoverageDoc: any) {
  const normalized = normalizeCoverageSettings(rawCoverageDoc, null);
  const fallback = defaultCoverageSettings();
  return {
    cc: Object.fromEntries(CC_LOAD_AREAS.map((area) => [area, Number(normalized.ccAreas?.[area]?.idealHours ?? fallback.ccAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    gc: Object.fromEntries(GC_LOAD_AREAS.map((area) => [area, Number(normalized.gcAreas?.[area]?.idealHours ?? fallback.gcAreas[area]?.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    er: Object.fromEntries(ER_LOAD_AREAS.map((area) => [area, Number(normalized.erArea?.idealHours ?? fallback.erArea.idealHours ?? DEFAULT_IDEAL_HOURS)])),
    clinics: Object.fromEntries(CLINIC_LOAD_AREAS.map((area) => [area, 0])),
  };
}

function clinicAreaLabel(area: string) {
  if (area === 'PFT') return 'PFT Clinics Needed';
  if (area === 'BRONCH') return 'Bronch Staff Needed';
  if (area === 'PR') return 'PR Staff Needed';
  return area;
}

function nextClinicBusinessDate(start: Date) {
  const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (date.getDay() === 5 || date.getDay() === 6) {
    date.setDate(date.getDate() + 1);
  }
  return date;
}

function addDays(date: Date, amount: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + amount);
  return next;
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function toDate(value: any) {
  if (!value) return null;
  if (value?.toDate) return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatUpdatedLine(updatedAt: any, by: any) {
  const date = toDate(updatedAt);
  const time = date ? date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const name = String(by || '').trim();
  if (time && name) return `Last updated ${time} by ${name}`;
  if (time) return `Last updated ${time}`;
  return name ? `Last updated by ${name}` : '';
}

const baseScreenStyles = StyleSheet.create({
  actingAccessGate: { marginTop: 28, alignItems: 'center', paddingVertical: 30, borderRadius: 28 },
  actingAccessGateIcon: { width: 56, height: 56, borderRadius: 19, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  actingAccessGateTitle: { color: colors.text, fontSize: 19, fontWeight: '900', textAlign: 'center' },
  actingAccessGateText: { color: colors.mutedText, fontSize: 13, lineHeight: 20, fontWeight: '700', textAlign: 'center', marginTop: 8, maxWidth: 430 },
  actingScopeCard: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.navy,
    borderRadius: 24,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    ...shadow.soft,
  },
  actingScopeHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actingScopeIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  actingScopeCopy: { flex: 1, minWidth: 0 },
  actingScopeKicker: { color: '#FFD8CC', fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  actingScopeTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '900', marginTop: 3 },
  actingScopeMeta: { color: 'rgba(255,255,255,0.64)', fontSize: 10, lineHeight: 15, fontWeight: '800', marginTop: 3 },
  actingPeriodSwitch: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 14,
    padding: 4,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.075)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  actingPeriodButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 62,
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  actingPeriodButtonActive: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  actingPeriodTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  actingPeriodEyebrow: { color: 'rgba(255,255,255,0.50)', fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  actingPeriodEyebrowActive: { color: '#FFD8CC' },
  actingPeriodTitle: { color: 'rgba(255,255,255,0.74)', fontSize: 11, fontWeight: '900', marginTop: 5 },
  actingPeriodTitleActive: { color: '#FFFFFF' },
  actingPeriodArrow: { width: 25, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 34 },
  signalGrid: { marginBottom: 12 },
  card: { marginBottom: 12 },
  contextCard: { backgroundColor: '#FFFCF8' },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  sectionHeadingIcon: { width: 34, height: 34, borderRadius: 13, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '900' },
  chipRow: { flexDirection: 'row', gap: 10, marginBottom: 14, flexWrap: 'wrap' },
  chip: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  shiftSummary: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, paddingHorizontal: 11, borderRadius: 14, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder },
  shiftSummaryText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  lastUpdated: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 8 },
  loadErrorText: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 6 },
  entryHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 14 },
  entryHeaderIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  entryHeaderText: { flex: 1, minWidth: 0 },
  entryGuideText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  progressPill: { minWidth: 62, borderRadius: 17, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: 'rgba(43,118,85,0.14)', alignItems: 'center' },
  progressValue: { color: colors.sage, fontSize: 15, fontWeight: '900' },
  progressLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  validationBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 10, marginBottom: 12, backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: 'rgba(244,116,99,0.26)' },
  validationText: { flex: 1, color: colors.coral, fontSize: 12, lineHeight: 17, fontWeight: '900' },
  areaInputGrid: {},
  inputTile: { width: '100%', borderRadius: 22, backgroundColor: '#FFF9F2', borderWidth: 1, borderColor: colors.lightBorder, padding: 13, minHeight: 188 },
  inputTileUnresolved: { borderColor: 'rgba(244,116,99,0.45)', backgroundColor: '#FFF9F7' },
  inputTileNoPatients: { borderColor: 'rgba(43,118,85,0.24)', backgroundColor: '#F4FAF6' },
  inputTileClosed: { borderColor: 'rgba(104,83,168,0.24)', backgroundColor: '#F8F6FD' },
  areaHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  areaNameWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  areaDot: { width: 9, height: 9, borderRadius: 999, backgroundColor: colors.coral },
  areaDotActive: { backgroundColor: colors.navy },
  areaDotNoPatients: { backgroundColor: colors.sage },
  areaDotClosed: { backgroundColor: colors.purple },
  areaName: { color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900' },
  areaStateLabel: { color: colors.navy, fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.35 },
  areaStateLabelUnresolved: { color: colors.coral },
  stateChoiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  stateChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 9, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  stateChipActiveNavy: { backgroundColor: colors.navy, borderColor: colors.navy },
  stateChipActiveSage: { backgroundColor: colors.sage, borderColor: colors.sage },
  stateChipActivePurple: { backgroundColor: colors.purple, borderColor: colors.purple },
  stateChipDisabled: { opacity: 0.55 },
  stateChipText: { color: colors.text, fontSize: 11, fontWeight: '900' },
  stateChipTextActive: { color: '#fff' },
  requiredText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 6, lineHeight: 17 },
  inactiveDetail: { color: colors.text },
  input: { width: '100%', minHeight: 46, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center', paddingHorizontal: 10, marginTop: 10 },
  inputInactive: { backgroundColor: 'rgba(255,255,255,0.62)', color: colors.mutedText },
  saveBtn: { minHeight: 58, borderRadius: 20, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 24, ...shadow.soft },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
const s = baseScreenStyles;
