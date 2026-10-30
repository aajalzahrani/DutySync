import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';
import DateTimePicker from './components/SemanticDateTimePicker';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { useDutySyncUI } from './DutySyncUI';
import { fmtPeriodDate, getCurrentPeriod, getPeriodsForYear } from './usePeriodCalculation';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { setDoc } from './viewAs/guardedFirestore';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';

type PeriodPolicy = {
  vacationRequestsEnabled?: boolean;
  vacationEnabled?: boolean;
  vacationManualClosed?: boolean;
  vacationCloseDate?: string;
  daysOffRequestsEnabled?: boolean;
  daysOffEnabled?: boolean;
  daysOffManualClosed?: boolean;
  daysOffCloseDate?: string;
  daysOffDurationLimit?: number;
  daysOffLimit?: number;
  period?: number;
  year?: number;
  periodLabel?: string;
  periodStartDate?: string;
  periodEndDate?: string;
  updatedAt?: any;
  updatedBy?: string;
};

function normalizeRole(role: any) {
  return String(role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
}

function currentYear() {
  return new Date().getFullYear();
}

function periodLabel(period: number, year: number) {
  return `Period ${period} ${year}`;
}

function periodKeys(period: number, year: number) {
  const label = periodLabel(period, year);
  return [
    `P${period}_${year}`,
    `${year}_P${period}`,
    `period${period}_${year}`,
    `period${period}`,
    label,
  ];
}

function readPolicyForPeriod(policy: any, period: number, year: number): PeriodPolicy {
  const sources = [policy?.periods, policy?.periodSettings].filter(Boolean);
  for (const source of sources) {
    for (const key of periodKeys(period, year)) {
      if (source?.[key]) return source[key];
    }
  }
  return {};
}

function cleanDateText(value: string) {
  return String(value || '').replace(/[^0-9-]/g, '').slice(0, 10);
}

function isDateReached(value?: string) {
  if (!value) return false;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  const cleanToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return cleanToday.getTime() >= d.getTime();
}

function requestIsOpen(manualClosed: boolean, closeDate: string, legacyEnabled = true) {
  if (manualClosed) return false;
  if (closeDate && isDateReached(closeDate)) return false;
  return legacyEnabled !== false;
}

export default function RequestSettingsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const role = normalizeRole(user?.role);
  const canManage = role === 'owner' || role === 'operation';

  const currentPeriod = getCurrentPeriod();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<any>(null);

  const [selectedYear, setSelectedYear] = useState(String(currentPeriod.year));
  const [selectedPeriod, setSelectedPeriod] = useState(currentPeriod.period);
  const [daysLimit, setDaysLimit] = useState('2');
  const [vacationManualClosed, setVacationManualClosed] = useState(false);
  const [vacationCloseDate, setVacationCloseDate] = useState('');
  const [daysOffManualClosed, setDaysOffManualClosed] = useState(false);
  const [daysOffCloseDate, setDaysOffCloseDate] = useState('');
  const [datePickerTarget, setDatePickerTarget] = useState<null | 'vacation' | 'daysOff'>(null);

  const yearNumber = Number(selectedYear) || currentYear();
  const years = useMemo(() => {
    const y = currentYear();
    return [y - 1, y, y + 1];
  }, []);
  const periods = useMemo(() => getPeriodsForYear(yearNumber), [yearNumber]);
  const selectedInfo = useMemo(
    () => periods.find((p) => p.period === selectedPeriod) || periods[0] || currentPeriod,
    [periods, selectedPeriod],
  );

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!periods.some((p) => p.period === selectedPeriod) && periods[0]) {
      setSelectedPeriod(periods[0].period);
    }
  }, [periods, selectedPeriod]);

  useEffect(() => {
    const p = readPolicyForPeriod(policy, selectedPeriod, yearNumber);
    const vacationLegacyEnabled = p.vacationRequestsEnabled ?? p.vacationEnabled ?? policy?.defaultVacationRequestsEnabled ?? true;
    const daysOffLegacyEnabled = p.daysOffRequestsEnabled ?? p.daysOffEnabled ?? policy?.defaultDaysOffRequestsEnabled ?? true;

    setDaysLimit(String(p.daysOffDurationLimit ?? p.daysOffLimit ?? policy?.daysOffDurationLimit ?? 2));
    setVacationCloseDate(cleanDateText(p.vacationCloseDate || ''));
    setDaysOffCloseDate(cleanDateText(p.daysOffCloseDate || ''));
    setVacationManualClosed(Boolean(p.vacationManualClosed ?? (vacationLegacyEnabled === false && !p.vacationCloseDate)));
    setDaysOffManualClosed(Boolean(p.daysOffManualClosed ?? (daysOffLegacyEnabled === false && !p.daysOffCloseDate)));
  }, [policy, selectedPeriod, yearNumber]);

  async function load() {
    try {
      setLoading(true);
      const snap = await getDoc(doc(db, 'settings', 'requestPolicy'));
      const d = snap.exists() ? snap.data() : null;
      setPolicy(d);
      setDaysLimit(String(d?.daysOffDurationLimit ?? 2));
    } catch (error) {
      console.log('settings load', error);
      Alert.alert('Error', 'Could not load request settings.');
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!canManage) {
      Alert.alert('Not allowed', 'Only Owner and Operation can update request settings.');
      return;
    }

    const cleanLimit = Math.max(0, Number(daysLimit) || 0);
    const period = selectedInfo.period;
    const year = selectedInfo.year;
    const label = periodLabel(period, year);
    const updatedBy = user?.employeeId || user?.id || user?.email || '';
    const cleanVacationDate = cleanDateText(vacationCloseDate);
    const cleanDaysOffDate = cleanDateText(daysOffCloseDate);
    const vacationOpen = requestIsOpen(vacationManualClosed, cleanVacationDate);
    const daysOffOpen = requestIsOpen(daysOffManualClosed, cleanDaysOffDate);

    const periodPolicy: PeriodPolicy = {
      period,
      year,
      periodLabel: label,
      periodStartDate: toIsoDate(selectedInfo.startDate),
      periodEndDate: toIsoDate(selectedInfo.endDate),
      vacationManualClosed,
      vacationCloseDate: cleanVacationDate,
      vacationRequestsEnabled: vacationOpen,
      vacationEnabled: vacationOpen,
      daysOffManualClosed,
      daysOffCloseDate: cleanDaysOffDate,
      daysOffRequestsEnabled: daysOffOpen,
      daysOffEnabled: daysOffOpen,
      daysOffDurationLimit: cleanLimit,
      daysOffLimit: cleanLimit,
      updatedAt: serverTimestamp(),
      updatedBy,
    };

    const aliases: Record<string, PeriodPolicy> = {};
    for (const key of periodKeys(period, year)) aliases[key] = periodPolicy;

    try {
      setSaving(true);
      await setDoc(doc(db, 'settings', 'requestPolicy'), {
        daysOffDurationLimit: cleanLimit,
        defaultVacationRequestsEnabled: policy?.defaultVacationRequestsEnabled ?? true,
        defaultDaysOffRequestsEnabled: policy?.defaultDaysOffRequestsEnabled ?? true,
        periods: aliases,
        periodSettings: aliases,
        updatedAt: serverTimestamp(),
        updatedBy,
      }, { merge: true });

      setPolicy((prev: any) => ({
        ...(prev || {}),
        daysOffDurationLimit: cleanLimit,
        periods: { ...(prev?.periods || {}), ...aliases },
        periodSettings: { ...(prev?.periodSettings || {}), ...aliases },
      }));

      Alert.alert('Saved', `${label} request settings were updated.`);
    } catch (error) {
      console.log('settings save', error);
      Alert.alert('Error', 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  const selectedLabel = periodLabel(selectedInfo.period, selectedInfo.year);
  const vacationOpen = requestIsOpen(vacationManualClosed, vacationCloseDate);
  const daysOffOpen = requestIsOpen(daysOffManualClosed, daysOffCloseDate);
  const pickerDate = parseIsoDate(datePickerTarget === 'daysOff' ? daysOffCloseDate : vacationCloseDate) || new Date();
  const persistedPeriod = readPolicyForPeriod(policy, selectedPeriod, yearNumber);
  const persistedVacationLegacy = persistedPeriod.vacationRequestsEnabled
    ?? persistedPeriod.vacationEnabled
    ?? policy?.defaultVacationRequestsEnabled
    ?? true;
  const persistedDaysOffLegacy = persistedPeriod.daysOffRequestsEnabled
    ?? persistedPeriod.daysOffEnabled
    ?? policy?.defaultDaysOffRequestsEnabled
    ?? true;
  const persistedValues = JSON.stringify([
    Number(persistedPeriod.daysOffDurationLimit ?? persistedPeriod.daysOffLimit ?? policy?.daysOffDurationLimit ?? 2),
    cleanDateText(persistedPeriod.vacationCloseDate || ''),
    Boolean(persistedPeriod.vacationManualClosed ?? (persistedVacationLegacy === false && !persistedPeriod.vacationCloseDate)),
    cleanDateText(persistedPeriod.daysOffCloseDate || ''),
    Boolean(persistedPeriod.daysOffManualClosed ?? (persistedDaysOffLegacy === false && !persistedPeriod.daysOffCloseDate)),
  ]);
  const draftValues = JSON.stringify([
    Math.max(0, Number(daysLimit) || 0),
    cleanDateText(vacationCloseDate),
    vacationManualClosed,
    cleanDateText(daysOffCloseDate),
    daysOffManualClosed,
  ]);
  const hasUnsavedChanges = !loading && canManage && persistedValues !== draftValues;
  useUnsavedChangesGuard(navigation, hasUnsavedChanges);

  function handlePickedDate(_: any, selected?: Date) {
    const target = datePickerTarget;
    setDatePickerTarget(null);
    if (!target || !selected) return;
    const iso = toIsoDate(selected);
    if (target === 'vacation') setVacationCloseDate(iso);
    else setDaysOffCloseDate(iso);
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        <SettingsHero
          selectedPeriod={selectedInfo.period}
          selectedYear={selectedInfo.year}
          vacationOpen={vacationOpen}
          daysOffOpen={daysOffOpen}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
        />

        {loading ? (
          <View style={s.loadingBox}>
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
          </View>
        ) : (
          <>
            <View style={s.workspaceCard}>
              <SectionHeader eyebrow="POLICY PERIOD" title="Choose a Period" icon="calendar-outline" />

              <View style={s.yearRail}>
                {years.map((y) => (
                  <TouchableOpacity
                    key={y}
                    style={[s.yearChip, yearNumber === y && s.yearChipActive]} accessibilityRole="button" accessibilityState={{ selected: yearNumber === y }}
                    onPress={() => setSelectedYear(String(y))}
                    activeOpacity={0.86}
                  >
                    <Text style={[s.yearChipText, yearNumber === y && s.yearChipTextActive]}>{y}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.periodRail}>
                {periods.map((p) => (
                  <TouchableOpacity
                    key={`${p.year}_${p.period}`}
                    style={[s.periodChip, selectedPeriod === p.period && s.periodChipActive]} accessibilityRole="button" accessibilityState={{ selected: selectedPeriod === p.period }}
                    onPress={() => setSelectedPeriod(p.period)}
                    activeOpacity={0.86}
                  >
                    <Text style={[s.periodChipKicker, selectedPeriod === p.period && s.periodChipKickerActive]}>PERIOD</Text>
                    <Text style={[s.periodChipNumber, selectedPeriod === p.period && s.periodChipNumberActive]}>{p.period}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={s.periodSummary}>
                <View style={s.periodSummaryMark}>
                  <Text style={s.periodSummaryMarkText}>P{selectedInfo.period}</Text>
                </View>
                <View style={s.periodSummaryCopy}>
                  <Text style={s.periodSummaryTitle}>{selectedLabel}</Text>
                  <Text style={s.periodSummaryDates}>{fmtPeriodDate(selectedInfo.startDate)}  →  {fmtPeriodDate(selectedInfo.endDate)}</Text>
                </View>
                {selectedInfo.period === currentPeriod.period && selectedInfo.year === currentPeriod.year && (
                  <View style={s.currentPill}><Text style={s.currentPillText}>CURRENT</Text></View>
                )}
              </View>
            </View>

            <View style={s.controlHeading}>
              <View>
                <Text style={s.sectionEyebrow}>REQUEST WINDOWS</Text>
                <Text style={s.controlTitle}>Period Controls</Text>
              </View>
              <View style={[s.changePill, hasUnsavedChanges && s.changePillActive]}>
                <View style={[s.changeDot, hasUnsavedChanges && s.changeDotActive]} />
                <Text style={[s.changeText, hasUnsavedChanges && s.changeTextActive]}>{hasUnsavedChanges ? 'Unsaved' : 'Saved'}</Text>
              </View>
            </View>

            <PolicyCard
              kind="vacation"
              title="Vacation"
              subtitle="Request window"
              isOpen={vacationOpen}
              manualClosed={vacationManualClosed}
              closeDate={vacationCloseDate}
              disabled={!canManage}
              onToggle={() => setVacationManualClosed(!vacationManualClosed)}
              onDate={() => setDatePickerTarget('vacation')}
              onClearDate={() => setVacationCloseDate('')}
            />

            <PolicyCard
              kind="daysOff"
              title="Days Off"
              subtitle="Request window"
              isOpen={daysOffOpen}
              manualClosed={daysOffManualClosed}
              closeDate={daysOffCloseDate}
              disabled={!canManage}
              onToggle={() => setDaysOffManualClosed(!daysOffManualClosed)}
              onDate={() => setDatePickerTarget('daysOff')}
              onClearDate={() => setDaysOffCloseDate('')}
              footer={(
                <View style={s.limitBlock}>
                  <View style={s.limitCopy}>
                    <Text style={s.limitEyebrow}>REQUEST LIMIT</Text>
                    <Text style={s.limitTitle}>Maximum Days</Text>
                  </View>
                  <NumberStepper value={daysLimit} onChange={setDaysLimit} disabled={!canManage} />
                </View>
              )}
            />

            <View style={s.outcomeCard}>
              <View style={s.outcomeTop}>
                <View>
                  <Text style={s.sectionEyebrow}>EFFECTIVE POLICY</Text>
                  <Text style={s.outcomeTitle}>What Staff Can Request</Text>
                </View>
                <View style={s.outcomePeriod}><Text style={s.outcomePeriodText}>P{selectedInfo.period}</Text></View>
              </View>

              <OutcomeRow
                icon="airplane-outline"
                title="Vacation"
                open={vacationOpen}
                detail={vacationCloseDate ? `Closes ${formatPolicyDate(vacationCloseDate)}` : 'No close date'}
                tone="sage"
              />
              <OutcomeRow
                icon="leaf-outline"
                title="Days Off"
                open={daysOffOpen}
                detail={`${Number(daysLimit) || 0} day limit${daysOffCloseDate ? ` · closes ${formatPolicyDate(daysOffCloseDate)}` : ''}`}
                tone="blue"
              />
            </View>

            <TouchableOpacity
              style={[s.saveBtn, (!canManage || saving) && s.disabled]}
              onPress={save}
              disabled={!canManage || saving}
              activeOpacity={0.88}
            >
              <LinearGradient
                colors={[colors.coral, '#FF8577']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.saveGradient}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <View style={s.saveIcon}><Ionicons name="checkmark" size={18} color={colors.coral} /></View>
                    <View style={s.saveCopy}>
                      <Text style={s.saveText}>Save {selectedLabel}</Text>
                      <Text style={s.saveSub}>{hasUnsavedChanges ? 'Apply these period controls' : 'No unsaved changes'}</Text>
                    </View>
                    <Ionicons name="arrow-forward" size={20} color="#fff" />
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>

            {!canManage && (
              <View style={s.permissionCard}>
                <Ionicons name="lock-closed-outline" size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
                <Text style={s.permissionNote}>Only Owner and Operation can update these settings.</Text>
              </View>
            )}

            {datePickerTarget && (
              <DateTimePicker
                value={pickerDate}
                mode="date"
                display="calendar"
                onChange={handlePickedDate}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SettingsHero({ selectedPeriod, selectedYear, vacationOpen, daysOffOpen, onBack }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.hero}
    >
      <View style={s.heroOrbLarge} />
      <View style={s.heroOrbSmall} />
      <View style={s.heroHalo} />

      <View style={s.heroTopRow}>
        <TouchableOpacity style={s.heroBack} onPress={onBack} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroBrandPill}>
          <View style={s.heroBrandMark}><Text style={s.heroBrandMarkText}>DS</Text></View>
          <Text style={s.heroBrandText}>DutySync</Text>
        </View>
        <View style={s.heroAdminPill}>
          <Ionicons name="options-outline" size={13} color="#DDEBFF" />
          <Text style={s.heroAdminText}>Controls</Text>
        </View>
      </View>

      <View style={s.heroContentRow}>
        <View style={s.heroCopy}>
          <Text style={s.heroKicker}>REQUEST CONTROL</Text>
          <Text style={s.heroTitle}>Request Settings</Text>
          <Text style={s.heroSubtitle}>Period policy & request windows</Text>
        </View>
        <SettingsHeroVisual period={selectedPeriod} />
      </View>

      <View style={s.heroStatusRail}>
        <HeroStatus icon="airplane-outline" label="Vacation" open={vacationOpen} />
        <View style={s.heroRailDivider} />
        <HeroStatus icon="leaf-outline" label="Days Off" open={daysOffOpen} />
        <View style={s.heroRailDivider} />
        <View style={s.heroPeriodMini}>
          <Text style={s.heroPeriodMiniKicker}>PERIOD</Text>
          <Text style={s.heroPeriodMiniText}>P{selectedPeriod} · {selectedYear}</Text>
        </View>
      </View>
    </LinearGradient>
  );
}

function SettingsHeroVisual({ period }: { period: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  return (
    <View style={s.heroVisual}>
      <View style={s.heroVisualOrbitOuter} />
      <View style={s.heroVisualOrbitInner} />
      <View style={[s.heroControlSheet, s.heroControlSheetBack]}>
        <View style={s.heroControlLine} />
        <View style={s.heroControlLineShort} />
      </View>
      <View style={[s.heroControlSheet, s.heroControlSheetFront]}>
        <View style={s.heroSheetTop}>
          <View style={s.heroSheetBadge}><Text style={s.heroSheetBadgeText}>P{period}</Text></View>
          <View style={s.heroSheetToggle}><View style={s.heroSheetToggleDot} /></View>
        </View>
        <View style={s.heroMiniRow}>
          <View style={[s.heroMiniIcon, { backgroundColor: 'rgba(60,155,115,0.16)' }]}><Ionicons name="airplane-outline" size={13} color="#63C296" /></View>
          <View style={s.heroMiniLine} />
        </View>
        <View style={s.heroMiniRow}>
          <View style={[s.heroMiniIcon, { backgroundColor: 'rgba(169,216,255,0.15)' }]}><Ionicons name="leaf-outline" size={13} color="#A9D8FF" /></View>
          <View style={[s.heroMiniLine, { width: 27 }]} />
        </View>
      </View>
      <View style={s.heroGearNode}><Ionicons name="options" size={18} color="#fff" /></View>
      <View style={s.heroSparkOne} />
      <View style={s.heroSparkTwo} />
    </View>
  );
}

function HeroStatus({ icon, label, open }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  return (
    <View style={s.heroStatus}>
      <View style={[s.heroStatusIcon, { backgroundColor: open ? 'rgba(60,155,115,0.18)' : 'rgba(228,82,74,0.18)' }]}>
        <Ionicons name={icon} size={13} color={open ? '#B9F0D1' : '#FFB1AA'} />
      </View>
      <View>
        <Text style={s.heroStatusLabel}>{label}</Text>
        <Text style={[s.heroStatusValue, { color: open ? '#B9F0D1' : '#FFB1AA' }]}>{open ? 'Open' : 'Closed'}</Text>
      </View>
    </View>
  );
}

function SectionHeader({ eyebrow, title, icon }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  return (
    <View style={s.sectionHeader}>
      <View>
        <Text style={s.sectionEyebrow}>{eyebrow}</Text>
        <Text style={s.sectionTitle}>{title}</Text>
      </View>
      <View style={s.sectionIcon}><Ionicons name={icon} size={18} color={appearanceColor(colors.coral, 'accent')} /></View>
    </View>
  );
}

function PolicyCard({ kind, title, subtitle, isOpen, manualClosed, closeDate, disabled, onToggle, onDate, onClearDate, footer }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  const isVacation = kind === 'vacation';
  const tone = isVacation ? colors.sage : colors.blue;
  const soft = isVacation ? colors.sageSoft : colors.blueSoft;
  const icon = isVacation ? 'airplane-outline' : 'leaf-outline';

  return (
    <View style={s.policyCard}>
      <View style={[s.policyAccent, { backgroundColor: tone }]} />
      <View style={s.policyHeader}>
        <View style={[s.policyArt, { backgroundColor: soft }]}>
          {isVacation ? (
            <>
              <View style={s.vacationSun} />
              <View style={s.vacationHorizon} />
              <Ionicons name="airplane" size={23} color={tone} style={s.vacationPlane} />
            </>
          ) : (
            <>
              <View style={s.daysOffMoon} />
              <Ionicons name="leaf" size={24} color={tone} style={s.daysOffLeaf} />
              <View style={s.daysOffGround} />
            </>
          )}
        </View>
        <View style={s.policyTitleWrap}>
          <Text style={s.policyEyebrow}>{subtitle.toUpperCase()}</Text>
          <Text style={s.policyTitle}>{title}</Text>
        </View>
        <StatePill open={isOpen} />
      </View>

      <View style={s.policyDivider} />

      <View style={s.manualRow}>
        <View style={s.manualCopy}>
          <Text style={s.controlLabel}>Manual Close</Text>
          <Text style={s.controlHint}>Overrides the close date immediately.</Text>
        </View>
        <TouchableOpacity
          style={[s.manualSwitch, manualClosed && s.manualSwitchClosed, disabled && s.disabled]}
          onPress={onToggle}
          disabled={disabled}
          activeOpacity={0.86}
          accessibilityRole="switch"
          accessibilityState={{ checked: manualClosed, disabled }}
          accessibilityLabel={`${title} manual close`}
        >
          <View style={[s.manualSwitchDot, manualClosed && s.manualSwitchDotClosed]} />
          <Text style={[s.manualSwitchText, manualClosed && s.manualSwitchTextClosed]}>{manualClosed ? 'Closed' : 'Open'}</Text>
        </TouchableOpacity>
      </View>

      <View style={s.closeDateRow}>
        <View style={s.closeDateCopy}>
          <Text style={s.controlLabel}>Close Date</Text>
          <Text style={s.controlHint}>{closeDate ? 'Requests close at the start of this date.' : 'No scheduled close date.'}</Text>
        </View>
        <View style={s.dateActions}>
          {!!closeDate && (
            <TouchableOpacity style={[s.clearDateBtn, disabled && s.disabled]} onPress={onClearDate} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel={`Clear ${title} close date`} disabled={disabled} activeOpacity={0.86}>
              <Ionicons name="close" size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[s.dateBtn, disabled && s.disabled]} onPress={onDate} disabled={disabled} activeOpacity={0.86}>
            <Ionicons name="calendar-outline" size={17} color={appearance.color(tone, isVacation ? 'success' : 'info')} />
            <Text style={s.dateText}>{closeDate ? formatPolicyDate(closeDate) : 'Not set'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {footer}
    </View>
  );
}

function StatePill({ open }: { open: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  return (
    <View style={[s.statePill, open ? s.statePillOpen : s.statePillClosed]}>
      <View style={[s.stateDot, { backgroundColor: appearance.color(open ? requestExperienceColors.sageText : requestExperienceColors.redText, open ? 'success' : 'danger') }]} />
      <Text style={[s.stateText, { color: appearance.color(open ? requestExperienceColors.sageText : requestExperienceColors.redText, open ? 'success' : 'danger') }]}>{open ? 'Open' : 'Closed'}</Text>
    </View>
  );
}

function OutcomeRow({ icon, title, open, detail, tone }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  const fg = tone === 'sage' ? colors.sage : colors.blue;
  const bg = tone === 'sage' ? colors.sageSoft : colors.blueSoft;
  return (
    <View style={s.outcomeRow}>
      <View style={[s.outcomeIcon, { backgroundColor: appearance.color(bg, tone === 'sage' ? 'successSoft' : 'infoSoft') }]}><Ionicons name={icon} size={17} color={appearance.color(fg, tone === 'sage' ? 'success' : 'info')} /></View>
      <View style={s.outcomeCopy}>
        <Text style={s.outcomeName}>{title}</Text>
        <Text numberOfLines={1} style={s.outcomeDetail}>{detail}</Text>
      </View>
      <StatePill open={open} />
    </View>
  );
}

function NumberStepper({ value, onChange, disabled }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestSettings);
  const s = appearance.styles;
  const current = Math.max(0, Number(value) || 0);
  const setNext = (next: number) => onChange(String(Math.max(0, next)));
  return (
    <View style={[s.limitStepper, disabled && s.disabled]}>
      <TouchableOpacity style={s.limitBtn} onPress={() => setNext(current - 1)} disabled={disabled} activeOpacity={0.85} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Decrease maximum days">
        <Ionicons name="remove" size={18} color={appearanceColor(colors.text, 'text')} />
      </TouchableOpacity>
      <View style={s.limitValueBox}>
        <Text style={s.limitValue}>{current}</Text>
        <Text style={s.limitUnit}>days</Text>
      </View>
      <TouchableOpacity style={[s.limitBtn, s.limitBtnOn]} onPress={() => setNext(current + 1)} disabled={disabled} activeOpacity={0.85} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Increase maximum days">
        <Ionicons name="add" size={18} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDate(value: string) {
  if (!value) return null;
  const date = new Date(`${cleanDateText(value)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatPolicyDate(value: string) {
  const date = parseIsoDate(value);
  if (!date) return value || 'Not set';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const baseReviewedStyles = StyleSheet.create({
  scrollContent: { paddingBottom: 132 },
  loadingBox: { minHeight: 300, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },

  hero: { minHeight: 246, borderRadius: 30, padding: 16, marginBottom: 16, overflow: 'hidden', ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 190, height: 190, borderRadius: 95, right: -88, top: -74, backgroundColor: 'rgba(80,142,214,0.16)' },
  heroOrbSmall: { position: 'absolute', width: 110, height: 110, borderRadius: 55, left: -48, bottom: -50, backgroundColor: 'rgba(255,111,97,0.11)' },
  heroHalo: { position: 'absolute', width: 138, height: 138, borderRadius: 69, right: 17, top: 49, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroBack: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroBrandPill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 8 },
  heroBrandMark: { width: 25, height: 25, borderRadius: 9, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  heroBrandMarkText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  heroBrandText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
  heroAdminPill: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(60,155,115,0.12)', borderWidth: 1, borderColor: 'rgba(185,240,209,0.12)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  heroAdminText: { color: '#DDEBFF', fontSize: 11.5, fontWeight: '900' },
  heroContentRow: { minHeight: 112, flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  heroCopy: { flex: 1, minWidth: 0, paddingRight: 6 },
  heroKicker: { color: '#B9D5FA', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: '#fff', fontSize: 28, lineHeight: 31, fontWeight: '900', letterSpacing: -0.9, marginTop: 4 },
  heroSubtitle: { color: '#CFDCF0', fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 5 },
  heroVisual: { width: 130, height: 108, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  heroVisualOrbitOuter: { position: 'absolute', width: 106, height: 106, borderRadius: 53, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  heroVisualOrbitInner: { position: 'absolute', width: 74, height: 74, borderRadius: 37, borderWidth: 1, borderColor: 'rgba(169,216,255,0.11)' },
  heroControlSheet: { position: 'absolute', width: 75, height: 78, borderRadius: 17, borderWidth: 1 },
  heroControlSheetBack: { left: 20, top: 15, backgroundColor: 'rgba(169,216,255,0.12)', borderColor: 'rgba(169,216,255,0.11)', transform: [{ rotate: '-9deg' }] },
  heroControlSheetFront: { right: 14, top: 12, backgroundColor: '#112E54', borderColor: 'rgba(255,255,255,0.11)', padding: 9, transform: [{ rotate: '5deg' }] },
  heroControlLine: { width: 32, height: 5, borderRadius: 3, marginLeft: 9, marginTop: 17, backgroundColor: 'rgba(255,255,255,0.1)' },
  heroControlLineShort: { width: 21, height: 5, borderRadius: 3, marginLeft: 9, marginTop: 7, backgroundColor: 'rgba(255,255,255,0.08)' },
  heroSheetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 },
  heroSheetBadge: { width: 28, height: 22, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,111,97,0.16)' },
  heroSheetBadgeText: { color: '#FF9C8F', fontSize: 10.5, fontWeight: '900' },
  heroSheetToggle: { width: 27, height: 14, borderRadius: 7, padding: 2, alignItems: 'flex-end', backgroundColor: 'rgba(60,155,115,0.25)' },
  heroSheetToggleDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#B9F0D1' },
  heroMiniRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7 },
  heroMiniIcon: { width: 23, height: 23, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  heroMiniLine: { width: 32, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)' },
  heroGearNode: { position: 'absolute', right: 38, bottom: 5, width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral, borderWidth: 3, borderColor: colors.navy },
  heroSparkOne: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#B9F0D1', right: 13, top: 13 },
  heroSparkTwo: { position: 'absolute', width: 5, height: 5, borderRadius: 3, backgroundColor: '#FF9C8F', left: 14, bottom: 12 },
  heroStatusRail: { minHeight: 50, flexDirection: 'row', alignItems: 'center', borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, paddingVertical: 8 },
  heroStatus: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroStatusIcon: { width: 29, height: 29, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  heroStatusLabel: { color: '#E3ECF8', fontSize: 11.5, fontWeight: '800' },
  heroStatusValue: { fontSize: 13, fontWeight: '900', marginTop: 1 },
  heroRailDivider: { width: 1, height: 28, marginHorizontal: 7, backgroundColor: 'rgba(255,255,255,0.09)' },
  heroPeriodMini: { minWidth: 74 },
  heroPeriodMiniKicker: { color: '#B9D5FA', fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  heroPeriodMiniText: { color: '#fff', fontSize: 12.5, fontWeight: '900', marginTop: 2 },

  workspaceCard: { backgroundColor: colors.white, borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, padding: 13, marginBottom: 18, ...shadow.soft },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  sectionTitle: { color: colors.text, fontSize: 19.5, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  sectionIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  yearRail: { flexDirection: 'row', gap: 7, paddingVertical: 5 },
  yearChip: { flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream2 },
  yearChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  yearChipText: { color: requestExperienceColors.mutedText, fontSize: 14, fontWeight: '900' },
  yearChipTextActive: { color: '#fff' },
  periodRail: { gap: 7, paddingVertical: 9, paddingRight: 8 },
  periodChip: { width: 54, height: 54, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder },
  periodChipActive: { backgroundColor: colors.coral, borderColor: colors.coral },
  periodChipKicker: { color: requestExperienceColors.mutedText, fontSize: 11.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.55 },
  periodChipKickerActive: { color: 'rgba(255,255,255,0.76)' },
  periodChipNumber: { color: colors.text, fontSize: 18, lineHeight: 20, fontWeight: '900' },
  periodChipNumberActive: { color: '#fff' },
  periodSummary: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: '#FBFCFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginTop: 3 },
  periodSummaryMark: { width: 45, height: 45, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  periodSummaryMarkText: { color: colors.purple, fontSize: 14.5, fontWeight: '900' },
  periodSummaryCopy: { flex: 1, minWidth: 0 },
  periodSummaryTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  periodSummaryDates: { color: requestExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 2 },
  currentPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: colors.sageSoft },
  currentPillText: { color: requestExperienceColors.sageText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.65 },

  controlHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 2 },
  controlTitle: { color: colors.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 },
  changePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, backgroundColor: colors.cream2, paddingHorizontal: 10, paddingVertical: 7 },
  changePillActive: { backgroundColor: colors.amberSoft },
  changeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.mutedText },
  changeDotActive: { backgroundColor: colors.amber },
  changeText: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '900' },
  changeTextActive: { color: '#A66D0E' },

  policyCard: { position: 'relative', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 13, marginBottom: 10, overflow: 'hidden', ...shadow.soft },
  policyAccent: { position: 'absolute', left: 0, top: 18, bottom: 18, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  policyHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  policyArt: { width: 57, height: 52, borderRadius: 17, overflow: 'hidden', position: 'relative' },
  policyTitleWrap: { flex: 1, minWidth: 0 },
  policyEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.7 },
  policyTitle: { color: colors.text, fontSize: 18, lineHeight: 21, fontWeight: '900', marginTop: 1 },
  vacationSun: { position: 'absolute', width: 29, height: 29, borderRadius: 15, right: -4, top: -5, backgroundColor: 'rgba(245,166,35,0.18)' },
  vacationHorizon: { position: 'absolute', left: 8, right: 8, bottom: 12, height: 1, backgroundColor: 'rgba(60,155,115,0.2)', transform: [{ rotate: '-6deg' }] },
  vacationPlane: { position: 'absolute', left: 16, top: 16, transform: [{ rotate: '-18deg' }] },
  daysOffMoon: { position: 'absolute', width: 33, height: 33, borderRadius: 17, right: 7, top: 6, backgroundColor: 'rgba(26,86,219,0.07)' },
  daysOffLeaf: { position: 'absolute', left: 16, top: 15, transform: [{ rotate: '-18deg' }] },
  daysOffGround: { position: 'absolute', left: 12, right: 12, bottom: 10, height: 2, borderRadius: 1, backgroundColor: 'rgba(26,86,219,0.1)' },
  statePill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 7 },
  statePillOpen: { backgroundColor: colors.sageSoft },
  statePillClosed: { backgroundColor: colors.redSoft },
  stateDot: { width: 6, height: 6, borderRadius: 3 },
  stateText: { fontSize: 12.5, fontWeight: '900' },
  policyDivider: { height: 1, backgroundColor: 'rgba(16,33,61,0.06)', marginVertical: 12 },
  manualRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  manualCopy: { flex: 1, minWidth: 0 },
  controlLabel: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  controlHint: { color: requestExperienceColors.mutedText, fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 2 },
  manualSwitch: { minWidth: 88, minHeight: 44, borderRadius: 15, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.sageSoft, borderWidth: 1, borderColor: 'rgba(60,155,115,0.08)' },
  manualSwitchClosed: { backgroundColor: colors.redSoft, borderColor: 'rgba(228,82,74,0.08)' },
  manualSwitchDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.sage },
  manualSwitchDotClosed: { backgroundColor: colors.red },
  manualSwitchText: { color: requestExperienceColors.sageText, fontSize: 13, fontWeight: '900' },
  manualSwitchTextClosed: { color: requestExperienceColors.redText },
  closeDateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 13 },
  closeDateCopy: { flex: 1, minWidth: 0 },
  dateActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateBtn: { minHeight: 44, minWidth: 104, borderRadius: 15, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  dateText: { color: colors.text, fontSize: 13, fontWeight: '900' },
  clearDateBtn: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },

  limitBlock: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: '#FBFCFF', borderWidth: 1, borderColor: colors.lightBorder, padding: 9, marginTop: 13 },
  limitCopy: { flex: 1, minWidth: 0 },
  limitEyebrow: { color: colors.blue, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.7 },
  limitTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 1 },
  limitStepper: { height: 46, borderRadius: 15, backgroundColor: colors.cream2, borderWidth: 1, borderColor: colors.lightBorder, padding: 4, flexDirection: 'row', alignItems: 'center', gap: 7 },
  limitBtn: { width: 35, height: 35, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  limitBtnOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  limitValueBox: { minWidth: 39, alignItems: 'center', justifyContent: 'center' },
  limitValue: { color: colors.text, fontSize: 17, lineHeight: 19, fontWeight: '900' },
  limitUnit: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', marginTop: 1 },

  outcomeCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 13, marginTop: 5, marginBottom: 12, ...shadow.soft },
  outcomeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  outcomeTitle: { color: colors.text, fontSize: 18.5, fontWeight: '900', letterSpacing: -0.3, marginTop: 2 },
  outcomePeriod: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  outcomePeriodText: { color: colors.purple, fontSize: 12.5, fontWeight: '900' },
  outcomeRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 58, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.06)' },
  outcomeIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outcomeCopy: { flex: 1, minWidth: 0 },
  outcomeName: { color: colors.text, fontSize: 14, fontWeight: '900' },
  outcomeDetail: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 2 },

  saveBtn: { minHeight: 62, borderRadius: 21, overflow: 'hidden', ...shadow.soft },
  saveGradient: { minHeight: 62, borderRadius: 21, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  saveIcon: { width: 35, height: 35, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  saveCopy: { flex: 1, minWidth: 0 },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  saveSub: { color: 'rgba(255,255,255,0.9)', fontSize: 12.5, fontWeight: '800', marginTop: 1 },
  permissionCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 16, backgroundColor: colors.cream2, paddingHorizontal: 12, paddingVertical: 10, marginTop: 9 },
  permissionNote: { color: requestExperienceColors.mutedText, textAlign: 'center', fontWeight: '800', fontSize: 12.5, lineHeight: 18 },
});
