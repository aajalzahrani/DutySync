import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { resolvePremiumWorkflowTone } from './appearance/premiumWorkflowTones';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import Ionicons from './icons/DutySyncIonicons';
import { collection, getDoc, Timestamp, doc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { getPeriodForDate } from './usePeriodCalculation';
import { makeTimelineEvent } from './requestTimeline';
import { isDemoUser } from './demoData';
import { checkPersonnelFileRequestAllowed } from './personnelFileService';
import DutySyncAdBanner from './DutySyncAdBanner';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { dispatchDemoAction } from './demo/demoStore';
import { addDoc } from './viewAs/guardedFirestore';
import { useAppSession } from './session/AppSessionContext';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';

function daysBetween(start: Date, end: Date) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86400000) + 1);
}
function isoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}
function adjustVacationStartToSunday(date: Date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  return day <= 2 ? addDays(d, -day) : addDays(d, 7 - day);
}
function adjustVacationEndToThursday(date: Date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  return day <= 2 ? addDays(d, -(day + 3)) : addDays(d, 4 - day);
}
function endOfOperationalWeek(start: Date) {
  return addDays(adjustVacationStartToSunday(start), 4);
}
function sameDate(a: Date | null, b: Date | null) {
  if (!a || !b) return false;
  return isoDate(a) === isoDate(b);
}
function isCloseDateReached(value?: string | null) {
  if (!value) return false;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return today.getTime() >= d.getTime();
}

function isRequestTypeOpen(manualClosed: any, closeDate: any, legacyEnabled: boolean) {
  if (manualClosed === true) return false;
  if (isCloseDateReached(closeDate)) return false;
  return legacyEnabled !== false;
}

// Preserve the production document contract exactly. This label is stored in Firestore.
function requestLabel(type: string) { return type === 'days_off' ? 'Days OFF Request' : 'Vacation Request'; }
function displayRequestLabel(type: string) { return type === 'days_off' ? 'Days Off Request' : 'Vacation Request'; }
function displayRequestType(type: string) { return type === 'days_off' ? 'Days Off' : 'Vacation'; }

const DATE_FORMAT_COMPACT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };

export default function NewRequestScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const requestType = route?.params?.requestType === 'days_off' ? 'days_off' : 'vacation';
  const isVacation = requestType === 'vacation';
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [requestedStartDate, setRequestedStartDate] = useState<Date | null>(null);
  const [requestedEndDate, setRequestedEndDate] = useState<Date | null>(null);
  const [activeRangeField, setActiveRangeField] = useState<'start' | 'end' | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<any>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(true);
  const [reviewing, setReviewing] = useState(false);
  const requestIsDirty = !!startDate || !!endDate || !!requestedStartDate || !!requestedEndDate || !!notes.trim();
  const { allowNextExit } = useUnsavedChangesGuard(navigation, requestIsDirty);

  useEffect(() => { loadPolicy(); }, []);

  async function loadPolicy() {
    try {
      setLoadingPolicy(true);
      if (isDemoUser(user)) {
        setPolicy(null);
        return;
      }
      const snap = await getDoc(doc(db, 'settings', 'requestPolicy'));
      setPolicy(snap.exists() ? snap.data() : null);
    } catch (error) {
      console.log('Policy load error:', error);
      setPolicy(null);
    } finally {
      setLoadingPolicy(false);
    }
  }

  const totalDays = useMemo(() => (startDate && endDate ? daysBetween(startDate, endDate) : 0), [startDate, endDate]);
  const periodInfo = useMemo(() => (startDate ? getPeriodForDate(startDate) : null), [startDate]);
  const activePeriodPolicy = useMemo(() => {
    if (!periodInfo) return null;
    const keys = [
      `P${periodInfo.period}_${periodInfo.year}`,
      `${periodInfo.year}_P${periodInfo.period}`,
      `period${periodInfo.period}_${periodInfo.year}`,
      `period${periodInfo.period}`,
      periodInfo.label,
    ];
    for (const key of keys) {
      const value = policy?.periods?.[key] || policy?.periodSettings?.[key];
      if (value) return value;
    }
    return null;
  }, [periodInfo, policy]);

  const enabled = useMemo(() => {
    if (!activePeriodPolicy) return true;
    return requestType === 'days_off'
      ? isRequestTypeOpen(
          activePeriodPolicy.daysOffManualClosed,
          activePeriodPolicy.daysOffCloseDate,
          activePeriodPolicy.daysOffRequestsEnabled !== false && activePeriodPolicy.daysOffEnabled !== false,
        )
      : isRequestTypeOpen(
          activePeriodPolicy.vacationManualClosed,
          activePeriodPolicy.vacationCloseDate,
          activePeriodPolicy.vacationRequestsEnabled !== false && activePeriodPolicy.vacationEnabled !== false,
        );
  }, [activePeriodPolicy, requestType]);
  const daysOffLimit = Number(activePeriodPolicy?.daysOffDurationLimit || activePeriodPolicy?.daysOffLimit || policy?.daysOffDurationLimit || policy?.daysOffLimit || 0);
  const selectedStart = requestedStartDate || startDate;
  const selectedEnd = requestedEndDate || endDate;
  const vacationRangeAdjusted = isVacation && (
    (!!selectedStart && !!startDate && !sameDate(selectedStart, startDate))
    || (!!selectedEnd && !!endDate && !sameDate(selectedEnd, endDate))
  );
  const periodStatus = !periodInfo ? 'Select Dates' : enabled ? 'Open' : 'Closed';

  function applyRequestedRange(fromDate: Date, toDate: Date) {
    const requestedStart = new Date(fromDate);
    const requestedEnd = new Date(toDate);
    requestedStart.setHours(12, 0, 0, 0);
    requestedEnd.setHours(12, 0, 0, 0);

    setRequestedStartDate(requestedStart);
    setRequestedEndDate(requestedEnd);

    if (requestType === 'vacation') {
      const operationalStart = adjustVacationStartToSunday(requestedStart);
      const requestedOperationalEnd = adjustVacationEndToThursday(requestedEnd);
      const operationalEnd = requestedOperationalEnd < operationalStart
        ? endOfOperationalWeek(operationalStart)
        : requestedOperationalEnd;

      setStartDate(operationalStart);
      setEndDate(operationalEnd);
      return;
    }

    setStartDate(requestedStart);
    setEndDate(requestedEnd);
  }

  function validateDraft() {
    if (!startDate || !endDate) {
      Alert.alert('Missing Dates', 'Please select From and To dates.');
      return false;
    }
    if (endDate < startDate) {
      Alert.alert('Invalid Dates', 'To date cannot be before From date.');
      return false;
    }
    if (!enabled) {
      Alert.alert('Requests Closed', `${displayRequestLabel(requestType)} is currently closed for this period.`);
      return false;
    }
    if (requestType === 'days_off' && daysOffLimit > 0 && totalDays > daysOffLimit) {
      Alert.alert('Duration Limit', `Days Off requests are limited to ${daysOffLimit} day${daysOffLimit > 1 ? 's' : ''}.`);
      return false;
    }
    return true;
  }

  function openReview() {
    if (!validateDraft()) return;
    setActiveRangeField(null);
    setReviewing(true);
  }

  async function submit() {
    if (!validateDraft()) return;
    if (isDemoUser(user)) {
      dispatchDemoAction({
        type: 'create_request',
        requestType: requestLabel(requestType),
        startDate: isoDate(startDate!),
        endDate: isoDate(endDate!),
        totalDays,
        notes: notes.trim(),
      });
      Alert.alert('Request Submitted', `${displayRequestLabel(requestType)} was submitted for Operation review.`, [
        {
          text: 'OK',
          onPress: () => {
            allowNextExit();
            goBackOrFallback(navigation, APP_HOME_FALLBACK);
          },
        },
      ]);
      return;
    }
    if (requestType === 'days_off') {
      const personnelAllowed = await checkPersonnelFileRequestAllowed(user, 'days_off');
      if (!personnelAllowed.allowed) {
        Alert.alert('Personnel File', personnelAllowed.message);
        return;
      }
    }

    try {
      setSaving(true);
      const now = Timestamp.now();
      const submittedBy = user?.fullName || user?.name || user?.employeeId || '';
      await addDoc(collection(db, 'requests'), {
        requestType: requestLabel(requestType),
        type: requestType === 'days_off' ? 'Days OFF Request' : 'Vacation Request',
        employeeId: user?.employeeId || '',
        employeeName: user?.fullName || user?.name || '',
        lineManagerId: String(user?.lineManagerId || ''),
        startDate: isoDate(startDate!),
        endDate: isoDate(endDate!),
        requestedStartDate: requestedStartDate ? isoDate(requestedStartDate) : isoDate(startDate!),
        requestedEndDate: requestedEndDate ? isoDate(requestedEndDate) : isoDate(endDate!),
        adjustedToOperationalWeek: requestType === 'vacation',
        from: isoDate(startDate!),
        to: isoDate(endDate!),
        totalDays,
        notes: notes.trim(),
        status: 'Pending',
        period: periodInfo?.period || null,
        periodYear: periodInfo?.year || null,
        periodLabel: periodInfo?.label || null,
        createdAt: now,
        updatedAt: now,
        timeline: [makeTimelineEvent('submitted', 'Submitted', submittedBy)],
      });

      // Vacation Request submission does not trigger push or alert notification.
      // Operation will see it in the Requests list.

      Alert.alert('Request Submitted', `${displayRequestLabel(requestType)} was submitted for Operation review.`, [
        { text: 'OK', onPress: () => {
          allowNextExit();
          goBackOrFallback(navigation, APP_HOME_FALLBACK);
        } },
      ]);
    } catch (error) {
      console.log('Submit request error:', error);
      Alert.alert('Error', 'Could not submit request.');
    } finally {
      setSaving(false);
    }
  }

  function handleBack() {
    if (reviewing) {
      setReviewing(false);
      return;
    }
    goBackOrFallback(navigation, APP_HOME_FALLBACK);
  }

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[ui.scroll, s.scrollContent]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <RequestCreationHero
            requestType={requestType}
            reviewing={reviewing}
            periodStatus={periodStatus}
            onBack={handleBack}
          />

          <View style={s.workspaceCard}>
            <View style={s.stageRail}>
              <StageChip label="Dates" active={!reviewing} done={reviewing} onPress={() => reviewing && setReviewing(false)} />
              <View style={[s.stageConnector, reviewing && s.stageConnectorActive]} />
              <StageChip label="Review" active={reviewing} done={false} />
            </View>

            {!reviewing ? (
              <>
                <View style={s.sectionHead}>
                  <View>
                    <Text style={s.sectionEyebrow}>REQUEST RANGE</Text>
                    <Text style={s.sectionTitle}>{isVacation ? 'Vacation Dates' : 'Days Off Range'}</Text>
                  </View>
                  <View style={[s.statusPill, enabled && periodInfo ? s.statusPillOpen : periodInfo ? s.statusPillClosed : s.statusPillNeutral]}>
                    {loadingPolicy ? (
                      <ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')} />
                    ) : (
                      <>
                        <View style={[s.statusDot, enabled && periodInfo ? { backgroundColor: colors.sage } : periodInfo ? { backgroundColor: colors.red } : { backgroundColor: colors.mutedText }]} />
                        <Text style={s.statusPillText}>{periodStatus}</Text>
                      </>
                    )}
                  </View>
                </View>

                <View style={s.dateRail}>
                  <DateTile
                    label="From"
                    date={selectedStart}
                    tone={isVacation ? 'sage' : 'blue'}
                    onPress={() => setActiveRangeField('start')}
                  />
                  <View style={s.rangeBridge}>
                    <View style={s.rangeBridgeLine} />
                    <View style={s.rangeBridgeNode}><Ionicons name="arrow-forward" size={13} color={colors.white} /></View>
                  </View>
                  <DateTile
                    label="To"
                    date={selectedEnd}
                    tone={isVacation ? 'coral' : 'purple'}
                    onPress={() => setActiveRangeField('end')}
                  />
                </View>

                {activeRangeField && (
                  <DutySyncDateRangeCalendar
                    key={`${requestType}-${activeRangeField}`}
                    title={isVacation ? 'Select Vacation Period' : 'Select Days Off Period'}
                    subtitle={isVacation
                      ? 'Choose your requested dates. DutySync will keep the existing Sun–Thu operational adjustment.'
                      : 'Choose From and To in one calendar.'}
                    startDate={selectedStart}
                    endDate={selectedEnd}
                    fallbackDate={selectedStart || new Date()}
                    initialField={activeRangeField}
                    startLabel="From"
                    endLabel="To"
                    applyLabel={isVacation ? 'Apply Vacation' : 'Apply Days Off'}
                    onApplyRange={(fromDate, toDate) => {
                      applyRequestedRange(fromDate, toDate);
                      setActiveRangeField(null);
                    }}
                    onClose={() => setActiveRangeField(null)}
                  />
                )}

                <View style={s.factRail}>
                  <CompactFact icon="calendar-outline" label="Period" value={periodInfo?.label || '—'} tone="navy" />
                  <CompactFact icon="time-outline" label="Days" value={totalDays ? String(totalDays) : '—'} tone={isVacation ? 'sage' : 'blue'} />
                  <CompactFact
                    icon={isVacation ? 'business-outline' : 'shield-checkmark-outline'}
                    label={isVacation ? 'Duty Week' : 'Limit'}
                    value={isVacation ? 'Sun–Thu' : daysOffLimit ? `${daysOffLimit} Days` : '—'}
                    tone={isVacation ? 'coral' : 'purple'}
                  />
                </View>

                {isVacation && startDate && endDate && (
                  <OperationalRangeStrip
                    adjusted={!!vacationRangeAdjusted}
                    selectedStart={selectedStart}
                    selectedEnd={selectedEnd}
                    operationalStart={startDate}
                    operationalEnd={endDate}
                  />
                )}

                <View style={s.notesSection}>
                  <View style={s.notesTitleRow}>
                    <View style={s.notesIcon}><Ionicons name="document-text-outline" size={16} color={appearanceColor(colors.coral, 'accent')} /></View>
                    <Text style={s.notesTitle}>Notes</Text>
                    <Text style={s.optionalText}>Optional</Text>
                  </View>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Add a short note"
                    placeholderTextColor={appearanceColor(requestExperienceColors.mutedText, 'placeholder')}
                    style={s.notesInput}
                    multiline
                    textAlignVertical="top"
                    returnKeyType="done"
                  />
                </View>

                <TouchableOpacity
                  style={[s.primaryButton, (saving || loadingPolicy) && s.buttonDisabled]}
                  onPress={openReview}
                  disabled={saving || loadingPolicy}
                  activeOpacity={0.88}
                >
                  <Text style={s.primaryButtonText}>Review Request</Text>
                  <View style={s.primaryButtonIcon}><Ionicons name="arrow-forward" size={17} color={appearanceColor(colors.navy, 'onAction')} /></View>
                </TouchableOpacity>
              </>
            ) : (
              <ReviewRequestPanel
                requestType={requestType}
                selectedStart={selectedStart}
                selectedEnd={selectedEnd}
                operationalStart={startDate}
                operationalEnd={endDate}
                adjusted={!!vacationRangeAdjusted}
                totalDays={totalDays}
                periodLabel={periodInfo?.label || '—'}
                notes={notes}
                daysOffLimit={daysOffLimit}
                enabled={enabled}
                saving={saving}
                onEdit={() => setReviewing(false)}
                onSubmit={submit}
              />
            )}
          </View>

          <DutySyncAdBanner placement="requestForm" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function RequestCreationHero({ requestType, reviewing, periodStatus, onBack }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const vacation = requestType === 'vacation';
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, vacation ? '#174A5C' : '#263B70']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.hero}
    >
      <View style={s.heroOrbLarge} />
      <View style={s.heroOrbSmall} />
      <View style={s.heroHalo} />

      <View style={s.heroNav}>
        <TouchableOpacity style={s.heroBack} onPress={onBack} hitSlop={REQUEST_TOUCH_HIT_SLOP} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={19} color={colors.white} />
        </TouchableOpacity>
        <View style={s.heroBrandPill}>
          <View style={s.heroBrandMark}><Text style={s.heroBrandMarkText}>DS</Text></View>
          <Text style={s.heroBrandText}>DutySync</Text>
        </View>
        <View style={s.heroStatePill}>
          <Text style={s.heroStateText}>{reviewing ? 'Review' : periodStatus}</Text>
        </View>
      </View>

      <View style={s.heroContent}>
        <View style={s.heroCopy}>
          <Text style={s.heroKicker}>{vacation ? 'VACATION REQUEST' : 'DAYS OFF REQUEST'}</Text>
          <Text style={s.heroTitle}>{displayRequestType(requestType)}</Text>
        </View>
        <RequestTypeArt vacation={vacation} />
      </View>
    </LinearGradient>
  );
}

function RequestTypeArt({ vacation }: { vacation: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  if (vacation) {
    return (
      <View style={s.heroArt}>
        <View style={s.artOrbitOuter} />
        <View style={s.vacationSun} />
        <View style={[s.artTicket, s.artTicketBack]}>
          <View style={s.ticketLineShort} />
          <View style={s.ticketLine} />
        </View>
        <View style={[s.artTicket, s.artTicketFront]}>
          <View style={s.calendarTop}><View style={s.calendarDot} /><View style={s.calendarDot} /></View>
          <View style={s.calendarGrid}>
            <View style={[s.calendarCell, { backgroundColor: 'rgba(60,155,115,0.45)' }]} />
            <View style={s.calendarCell} />
            <View style={[s.calendarCell, { backgroundColor: 'rgba(255,111,97,0.82)' }]} />
            <View style={s.calendarCell} />
          </View>
        </View>
        <View style={s.artActionNode}><Ionicons name="airplane" size={20} color={colors.white} /></View>
        <View style={s.artTrail} />
      </View>
    );
  }
  return (
    <View style={s.heroArt}>
      <View style={s.artOrbitOuter} />
      <View style={s.daysMoon} />
      <View style={[s.artTicket, s.daysTicketBack]}>
        <Ionicons name="moon-outline" size={17} color="#8CB7E8" />
        <View style={s.ticketLineShort} />
      </View>
      <View style={[s.artTicket, s.daysTicketFront]}>
        <View style={s.daysGround} />
        <Ionicons name="leaf" size={29} color="#9FD1B5" style={s.daysLeaf} />
      </View>
      <View style={[s.artActionNode, { backgroundColor: colors.purple }]}><Ionicons name="checkmark" size={20} color={colors.white} /></View>
      <View style={s.artTrail} />
    </View>
  );
}

function StageChip({ label, active, done, onPress }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const content = (
    <>
      <View style={[s.stageDot, active && s.stageDotActive, done && s.stageDotDone]}>
        {done ? <Ionicons name="checkmark" size={11} color={colors.white} /> : <View style={[s.stageDotCore, active && s.stageDotCoreActive]} />}
      </View>
      <Text style={[s.stageText, active && s.stageTextActive]}>{label}</Text>
    </>
  );
  return onPress ? <TouchableOpacity style={s.stageChip} onPress={onPress} activeOpacity={0.84}>{content}</TouchableOpacity> : <View style={s.stageChip}>{content}</View>;
}

function DateTile({ label, date, tone, onPress }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const toneMap: any = {
    sage: { bg: colors.sageSoft, fg: colors.sage },
    coral: { bg: colors.coralSoft, fg: colors.coral },
    blue: { bg: colors.blueSoft, fg: colors.blue },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
  };
  const t = toneMap[tone] || toneMap.coral;
  return (
    <TouchableOpacity style={s.dateTile} onPress={onPress} activeOpacity={0.86}>
      <View style={[s.dateTileIcon, { backgroundColor: t.bg }]}><Ionicons name="calendar-outline" size={17} color={t.fg} /></View>
      <Text style={s.dateTileLabel}>{label}</Text>
      <Text numberOfLines={2} style={[s.dateTileValue, !date && s.dateTilePlaceholder]}>
        {date ? formatHumanDate(date, DATE_FORMAT_COMPACT) : 'Select Date'}
      </Text>
    </TouchableOpacity>
  );
}

function CompactFact({ icon, label, value, tone }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const toneMap: any = {
    navy: { bg: '#EEF3F8', fg: colors.navy },
    sage: { bg: colors.sageSoft, fg: colors.sage },
    coral: { bg: colors.coralSoft, fg: colors.coral },
    blue: { bg: colors.blueSoft, fg: colors.blue },
    purple: { bg: colors.purpleSoft, fg: colors.purple },
  };
  const t = resolvePremiumWorkflowTone(appearance.resolved,
    tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : tone === 'coral' ? 'danger' : 'info',
    toneMap[tone] || toneMap.navy);
  return (
    <View style={s.factCard}>
      <View style={[s.factIcon, { backgroundColor: t.iconBg }]}><Ionicons name={icon} size={14} color={t.fg} /></View>
      <Text style={s.factLabel}>{label}</Text>
      <Text numberOfLines={1} style={s.factValue}>{value}</Text>
    </View>
  );
}

function OperationalRangeStrip({ adjusted, selectedStart, selectedEnd, operationalStart, operationalEnd }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  return (
    <View style={[s.operationalStrip, adjusted && s.operationalStripAdjusted]}>
      <View style={s.operationalIcon}><Ionicons name="git-compare-outline" size={17} color={adjusted ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.sage, 'success')} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.operationalEyebrow}>OPERATIONAL RANGE</Text>
        <Text numberOfLines={1} style={s.operationalValue}>
          {operationalStart && operationalEnd ? `${formatHumanDate(operationalStart, { month: 'short', day: 'numeric' })} – ${formatHumanDate(operationalEnd, { month: 'short', day: 'numeric' })}` : '—'}
        </Text>
        {adjusted && selectedStart && selectedEnd && (
          <Text numberOfLines={1} style={s.operationalSelected}>
            Selected {formatHumanDate(selectedStart, { month: 'short', day: 'numeric' })} – {formatHumanDate(selectedEnd, { month: 'short', day: 'numeric' })}
          </Text>
        )}
      </View>
      <View style={[s.sunThuPill, adjusted && { backgroundColor: appearance.color(colors.coralSoft, 'accentSoft') }]}><Text style={[s.sunThuText, adjusted && { color: appearance.color(requestExperienceColors.coralText, 'accent') }]}>SUN–THU</Text></View>
    </View>
  );
}

function ReviewRequestPanel({
  requestType,
  selectedStart,
  selectedEnd,
  operationalStart,
  operationalEnd,
  adjusted,
  totalDays,
  periodLabel,
  notes,
  daysOffLimit,
  enabled,
  saving,
  onEdit,
  onSubmit,
}: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  const vacation = requestType === 'vacation';
  return (
    <View>
      <View style={s.reviewHead}>
        <View>
          <Text style={s.sectionEyebrow}>FINAL CHECK</Text>
          <Text style={s.sectionTitle}>Review Request</Text>
        </View>
        <View style={[s.reviewReady, enabled ? s.reviewReadyOpen : s.reviewReadyClosed]}>
          <Ionicons name={enabled ? 'checkmark-circle-outline' : 'close-circle-outline'} size={15} color={enabled ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.red, 'danger')} />
          <Text style={[s.reviewReadyText, { color: enabled ? appearance.color(requestExperienceColors.sageText, 'success') : appearance.color(requestExperienceColors.redText, 'danger') }]}>{enabled ? 'Ready' : 'Closed'}</Text>
        </View>
      </View>

      <LinearGradient
        colors={vacation ? [appearance.color('#F0FAF5', 'successSoft'), appearance.color('#FFF7F3', 'surface')] : [appearance.color('#F1F7FF', 'infoSoft'), appearance.color('#F8F4FF', 'violetSoft')]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={s.reviewRangeCard}
      >
        <View style={s.reviewRangeTop}>
          <View style={[s.reviewTypeIcon, { backgroundColor: vacation ? appearance.color(colors.sageSoft, 'successSoft') : appearance.color(colors.blueSoft, 'infoSoft') }]}>
            <Ionicons name={vacation ? 'airplane-outline' : 'leaf-outline'} size={20} color={vacation ? appearance.color(colors.sage, 'success') : appearance.color(colors.blue, 'info')} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.reviewTypeTitle}>{displayRequestType(requestType)}</Text>
            <Text style={s.reviewPeriod}>{periodLabel}</Text>
          </View>
          <View style={s.reviewDaysPill}><Text style={s.reviewDaysValue}>{totalDays}</Text><Text style={s.reviewDaysLabel}>Days</Text></View>
        </View>

        <View style={s.reviewTimeline}>
          <ReviewDatePoint label="FROM" date={selectedStart || operationalStart} align="left" />
          <View style={s.reviewTimelineCenter}>
            <View style={s.reviewTimelineLine} />
            <View style={s.reviewTimelineNode}><Ionicons name="arrow-forward" size={13} color={colors.white} /></View>
          </View>
          <ReviewDatePoint label="TO" date={selectedEnd || operationalEnd} align="right" />
        </View>

        {vacation && adjusted && operationalStart && operationalEnd && (
          <View style={s.reviewOperationalRow}>
            <Ionicons name="git-compare-outline" size={15} color={appearance.color(colors.coral, 'accent')} />
            <Text style={s.reviewOperationalLabel}>Operational Range</Text>
            <Text style={s.reviewOperationalValue}>{formatHumanDate(operationalStart, { month: 'short', day: 'numeric' })} – {formatHumanDate(operationalEnd, { month: 'short', day: 'numeric' })}</Text>
          </View>
        )}
      </LinearGradient>

      <View style={s.reviewFacts}>
        <ReviewFact label="Status" value={enabled ? 'Open' : 'Closed'} />
        <ReviewFact label={vacation ? 'Duty Week' : 'Limit'} value={vacation ? 'Sun–Thu' : daysOffLimit ? `${daysOffLimit} Days` : '—'} />
      </View>

      {!!notes.trim() && (
        <View style={s.reviewNotes}>
          <View style={s.reviewNotesIcon}><Ionicons name="document-text-outline" size={15} color={appearanceColor(colors.coral, 'accent')} /></View>
          <Text style={s.reviewNotesText}>{notes.trim()}</Text>
        </View>
      )}

      <View style={s.reviewActions}>
        <TouchableOpacity style={s.secondaryButton} onPress={onEdit} disabled={saving} activeOpacity={0.86}>
          <Ionicons name="arrow-back" size={16} color={appearanceColor(colors.navy, 'text')} />
          <Text style={s.secondaryButtonText}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.submitButton, saving && s.buttonDisabled]} onPress={onSubmit} disabled={saving} activeOpacity={0.88}>
          {saving ? <ActivityIndicator color={appearanceColor(colors.navy, 'onAction')} /> : (
            <>
              <Text style={s.submitButtonText}>Submit Request</Text>
              <View style={s.submitButtonIcon}><Ionicons name="checkmark" size={17} color={appearanceColor(colors.navy, 'onAction')} /></View>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function ReviewDatePoint({ label, date, align }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  return (
    <View style={[s.reviewDatePoint, align === 'right' && { alignItems: 'flex-end' }]}>
      <Text style={s.reviewDateLabel}>{label}</Text>
      <Text style={s.reviewDateValue}>{date ? formatHumanDate(date, { month: 'short', day: 'numeric' }) : '—'}</Text>
      <Text style={s.reviewDateYear}>{date ? formatHumanDate(date, { year: 'numeric' }) : ''}</Text>
    </View>
  );
}

function ReviewFact({ label, value }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.newRequest);
  const s = appearance.styles;
  return (
    <View style={s.reviewFact}>
      <Text style={s.reviewFactLabel}>{label}</Text>
      <Text style={s.reviewFactValue}>{value}</Text>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  scrollContent: { paddingTop: 8 },
  hero: { borderRadius: 30, padding: 14, paddingBottom: 16, overflow: 'hidden', marginBottom: 14, ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -92, top: -118, backgroundColor: 'rgba(255,111,97,0.14)' },
  heroOrbSmall: { position: 'absolute', width: 125, height: 125, borderRadius: 63, left: -58, bottom: -82, backgroundColor: 'rgba(102,81,199,0.22)' },
  heroHalo: { position: 'absolute', width: 128, height: 128, borderRadius: 64, right: 16, top: 56, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  heroNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroBack: { width: 42, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroBrandPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroBrandMark: { width: 23, height: 23, borderRadius: 8, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  heroBrandMarkText: { color: colors.white, fontSize: 10.5, fontWeight: '900' },
  heroBrandText: { color: colors.white, fontSize: 12, fontWeight: '900' },
  heroStatePill: { minWidth: 58, height: 32, borderRadius: 12, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  heroStateText: { color: '#E3ECF8', fontSize: 11.5, fontWeight: '900' },
  heroContent: { minHeight: 128, flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  heroCopy: { flex: 1, paddingLeft: 2, paddingRight: 4 },
  heroKicker: { color: '#FFB1A7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  heroTitle: { color: colors.white, fontSize: 31, lineHeight: 36, fontWeight: '900', letterSpacing: -0.9, marginTop: 3 },
  heroArt: { width: 136, height: 122, position: 'relative' },
  artOrbitOuter: { position: 'absolute', width: 111, height: 111, borderRadius: 56, right: 2, top: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  vacationSun: { position: 'absolute', width: 42, height: 42, borderRadius: 21, right: 6, top: 5, backgroundColor: 'rgba(245,166,35,0.24)' },
  daysMoon: { position: 'absolute', width: 44, height: 44, borderRadius: 22, right: 5, top: 5, backgroundColor: 'rgba(169,216,255,0.16)', borderWidth: 1, borderColor: 'rgba(169,216,255,0.16)' },
  artTicket: { position: 'absolute', borderRadius: 16, borderWidth: 1, padding: 9 },
  artTicketBack: { width: 70, height: 75, right: 51, top: 27, backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.13)', transform: [{ rotate: '-8deg' }] },
  artTicketFront: { width: 78, height: 86, right: 15, top: 21, backgroundColor: '#FFF8F0', borderColor: 'rgba(255,255,255,0.45)', transform: [{ rotate: '5deg' }] },
  daysTicketBack: { width: 67, height: 73, right: 53, top: 29, backgroundColor: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.13)', transform: [{ rotate: '-8deg' }] },
  daysTicketFront: { width: 80, height: 84, right: 13, top: 22, backgroundColor: '#F6FAFF', borderColor: 'rgba(255,255,255,0.45)', transform: [{ rotate: '5deg' }], overflow: 'hidden' },
  ticketLine: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', marginTop: 9 },
  ticketLineShort: { width: 30, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.19)' },
  calendarTop: { height: 12, flexDirection: 'row', gap: 5, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.08)' },
  calendarDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.navy },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 9 },
  calendarCell: { width: 23, height: 18, borderRadius: 6, backgroundColor: '#E8DED1' },
  daysGround: { position: 'absolute', left: 12, right: 12, bottom: 15, height: 2, borderRadius: 1, backgroundColor: 'rgba(60,155,115,0.18)' },
  daysLeaf: { position: 'absolute', left: 22, top: 26, transform: [{ rotate: '-22deg' }] },
  artActionNode: { position: 'absolute', width: 39, height: 39, borderRadius: 15, right: 43, bottom: 1, backgroundColor: colors.coral, borderWidth: 3, borderColor: colors.navy2, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  artTrail: { position: 'absolute', width: 49, height: 49, borderRadius: 25, right: 37, bottom: -4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },

  workspaceCard: { backgroundColor: colors.white, borderRadius: 27, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 14, ...shadow.soft },
  stageRail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 17, paddingHorizontal: 20 },
  stageChip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stageDot: { width: 23, height: 23, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(16,33,61,0.12)', backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  stageDotActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  stageDotDone: { backgroundColor: colors.sage, borderColor: colors.sage },
  stageDotCore: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.mutedText },
  stageDotCoreActive: { backgroundColor: colors.white },
  stageText: { color: requestExperienceColors.mutedText, fontSize: 13, fontWeight: '900' },
  stageTextActive: { color: colors.navy },
  stageConnector: { flex: 1, maxWidth: 54, height: 2, marginHorizontal: 8, borderRadius: 1, backgroundColor: 'rgba(16,33,61,0.08)' },
  stageConnectorActive: { backgroundColor: 'rgba(60,155,115,0.3)' },

  sectionHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 11 },
  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  sectionTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  statusPill: { minHeight: 31, minWidth: 74, borderRadius: 12, paddingHorizontal: 9, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  statusPillOpen: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.14)' },
  statusPillClosed: { backgroundColor: colors.redSoft, borderColor: 'rgba(228,82,74,0.14)' },
  statusPillNeutral: { backgroundColor: colors.cream2, borderColor: colors.lightBorder },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusPillText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },

  dateRail: { flexDirection: 'row', alignItems: 'center' },
  dateTile: { flex: 1, minWidth: 0, minHeight: 96, borderRadius: 20, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 10 },
  dateTileIcon: { width: 29, height: 29, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dateTileLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.45, marginTop: 8, textTransform: 'uppercase' },
  dateTileValue: { color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 3 },
  dateTilePlaceholder: { color: requestExperienceColors.mutedText },
  rangeBridge: { width: 34, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  rangeBridgeLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(16,33,61,0.09)' },
  rangeBridgeNode: { width: 26, height: 26, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white },
  factRail: { flexDirection: 'row', gap: 7, marginTop: 11 },
  factCard: { flex: 1, minWidth: 0, minHeight: 69, borderRadius: 16, backgroundColor: '#FBFCFD', borderWidth: 1, borderColor: colors.lightBorder, padding: 8 },
  factIcon: { width: 25, height: 25, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  factLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.3, marginTop: 5 },
  factValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2 },

  operationalStrip: { flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 16, backgroundColor: '#F3FBF7', borderWidth: 1, borderColor: 'rgba(60,155,115,0.11)', padding: 9, marginTop: 10 },
  operationalStripAdjusted: { backgroundColor: '#FFF8F5', borderColor: 'rgba(255,111,97,0.12)' },
  operationalIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.lightBorder },
  operationalEyebrow: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.4 },
  operationalValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 3 },
  operationalSelected: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '700', marginTop: 3 },
  sunThuPill: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 5, backgroundColor: colors.sageSoft },
  sunThuText: { color: requestExperienceColors.sageText, fontSize: 11.5, fontWeight: '900' },

  notesSection: { marginTop: 12 },
  notesTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 },
  notesIcon: { width: 29, height: 29, borderRadius: 10, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  notesTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  optionalText: { marginLeft: 'auto', color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800' },
  notesInput: { minHeight: 82, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '700' },

  primaryButton: { minHeight: 52, borderRadius: 18, backgroundColor: colors.coral, paddingLeft: 17, paddingRight: 8, marginTop: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', ...shadow.soft },
  primaryButtonText: { color: colors.navy, fontSize: 14.5, fontWeight: '900' },
  primaryButtonIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  buttonDisabled: { opacity: 0.58 },

  reviewHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 11 },
  reviewReady: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1 },
  reviewReadyOpen: { backgroundColor: colors.sageSoft, borderColor: 'rgba(60,155,115,0.13)' },
  reviewReadyClosed: { backgroundColor: colors.redSoft, borderColor: 'rgba(228,82,74,0.13)' },
  reviewReadyText: { fontSize: 12.5, fontWeight: '900' },
  reviewRangeCard: { borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, overflow: 'hidden' },
  reviewRangeTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  reviewTypeIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  reviewTypeTitle: { color: colors.text, fontSize: 15.5, fontWeight: '900' },
  reviewPeriod: { color: requestExperienceColors.mutedText, fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  reviewDaysPill: { minWidth: 48, borderRadius: 14, backgroundColor: colors.white, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6, borderWidth: 1, borderColor: colors.lightBorder },
  reviewDaysValue: { color: colors.navy, fontSize: 17, fontWeight: '900' },
  reviewDaysLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase' },
  reviewTimeline: { flexDirection: 'row', alignItems: 'center', marginTop: 15 },
  reviewDatePoint: { flex: 1, minWidth: 0 },
  reviewDateLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.4 },
  reviewDateValue: { color: colors.text, fontSize: 14.5, fontWeight: '900', marginTop: 3 },
  reviewDateYear: { color: requestExperienceColors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 2 },
  reviewTimelineCenter: { width: 48, alignItems: 'center', justifyContent: 'center' },
  reviewTimelineLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(16,33,61,0.1)' },
  reviewTimelineNode: { width: 27, height: 27, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white },
  reviewOperationalRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: 'rgba(255,255,255,0.58)', marginTop: 12 },
  reviewOperationalLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase' },
  reviewOperationalValue: { marginLeft: 'auto', color: colors.text, fontSize: 12.5, fontWeight: '900' },
  reviewFacts: { flexDirection: 'row', gap: 7, marginTop: 9 },
  reviewFact: { flex: 1, minHeight: 53, borderRadius: 15, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 9 },
  reviewFactLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.3 },
  reviewFactValue: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 4 },
  reviewNotes: { flexDirection: 'row', gap: 8, borderRadius: 15, backgroundColor: '#FFF9F5', borderWidth: 1, borderColor: 'rgba(255,111,97,0.1)', padding: 9, marginTop: 9 },
  reviewNotesIcon: { width: 29, height: 29, borderRadius: 10, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  reviewNotesText: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700' },
  reviewActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  secondaryButton: { minHeight: 50, minWidth: 94, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  secondaryButtonText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  submitButton: { flex: 1, minHeight: 50, borderRadius: 17, backgroundColor: colors.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 15, paddingRight: 7, ...shadow.soft },
  submitButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  submitButtonIcon: { width: 35, height: 35, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
});
