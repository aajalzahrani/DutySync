import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { resolvePremiumWorkflowTone } from './appearance/premiumWorkflowTones';
import type { PremiumStatusTone } from './appearance/premiumCardTones';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebaseConfig';
import { useAppSession } from './session/AppSessionContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from './icons/DutySyncIonicons';
import { formatDateTime, formatHumanDate, useDutySyncUI } from './DutySyncUI';
import { colors, shadow } from './theme';
import { getPeriodForDate } from './usePeriodCalculation';
import { RequestTimelineEvent, buildRequestTimeline } from './requestTimeline';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { requestExperienceColors, REQUEST_TOUCH_HIT_SLOP } from './requests/requestExperienceTokens';

type RequestVisualKind = 'vacation' | 'days_off' | 'swap';

type VisualConfig = {
  kind: RequestVisualKind;
  eyebrow: string;
  title: string;
  icon: any;
  accent: string;
  accentSoft: string;
  metaIcon: any;
};

export default function RequestDetailsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const requestId = String(route?.params?.requestId || '').trim();
  const [linkedRequest, setLinkedRequest] = useState<{ authUid: string; record: any } | null>(null);
  const [linkedLoading, setLinkedLoading] = useState(Boolean(requestId));
  const [linkedError, setLinkedError] = useState('');
  useEffect(() => {
    if (!requestId) return undefined;
    let active = true;
    const requestedUid = auth.currentUser?.uid || '';
    setLinkedRequest(null);
    setLinkedLoading(true);
    setLinkedError('');
    getDoc(doc(db, 'requests', requestId)).then((snap) => {
      if (!active || auth.currentUser?.uid !== requestedUid) return;
      if (!snap.exists()) {
        setLinkedError('This request is no longer available.');
        return;
      }
      setLinkedRequest({ authUid: requestedUid, record: { id: snap.id, ...snap.data() } });
    }).catch(() => {
      if (active && auth.currentUser?.uid === requestedUid) {
        setLinkedError('This request is unavailable. Please try again.');
      }
    }).finally(() => { if (active) setLinkedLoading(false); });
    return () => { active = false; };
  }, [requestId, session.authUid]);
  const currentLinkedRequest = linkedRequest?.authUid === session.authUid ? linkedRequest.record : null;
  const request = requestId ? (currentLinkedRequest || {}) : (route?.params?.request || {});
  const start = normalizeDate(request.startDate || request.from);
  const end = normalizeDate(request.endDate || request.to || start);
  const requestedStart = normalizeDate(request.requestedStartDate);
  const requestedEnd = normalizeDate(request.requestedEndDate);
  const visual = resolveVisual(request.requestType || request.type);
  const status = displayStatus(request.status || 'Pending');
  const totalDays = Number(request.totalDays || calculateDays(start, end));
  const period = String(
    request.periodLabel
      || (start ? getPeriodForDate(new Date(`${start}T00:00:00`)).label : '')
      || 'Not available',
  );
  const timeline = buildRequestTimeline(request);
  const showRangeComparison = visual.kind === 'vacation'
    && !!requestedStart
    && !!requestedEnd
    && (requestedStart !== start || requestedEnd !== end);
  const notes = cleanText(request.notes);
  const decisionBy = cleanText(request.decisionBy);
  const rejectionReason = cleanText(request.rejectionReason);
  const hasDecision = !!decisionBy || !!request.decisionDate || !!rejectionReason;

  if (requestId && (linkedLoading || !currentLinkedRequest)) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          {linkedLoading ? <ActivityIndicator color={appearanceColor(colors.navy, 'text')} />
            : <Text style={{ color: appearanceColor(colors.text, 'text'), textAlign: 'center' }}>{linkedError || 'This request is no longer available.'}</Text>}
          <TouchableOpacity onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} style={{ padding: 16 }} accessibilityRole="button">
            <Text style={{ color: appearanceColor(colors.navy, 'text') }}>Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backBtn}
            hitSlop={REQUEST_TOUCH_HIT_SLOP}
            onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={21} color={appearanceColor(colors.text, 'text')} />
          </TouchableOpacity>
          <View style={styles.topBarCopy}>
            <Text style={styles.topKicker}>REQUEST</Text>
            <Text style={styles.topTitle}>Details</Text>
          </View>
          <View style={styles.topMark}>
            <Text style={styles.topMarkText}>DS</Text>
          </View>
        </View>

        <RequestHero
          visual={visual}
          status={status}
          employeeName={cleanText(request.employeeName) || 'Employee'}
          employeeId={cleanText(request.employeeId)}
          start={start}
          end={end}
          totalDays={totalDays}
        />

        <View style={styles.metricsRow}>
          <MetricTile icon="layers-outline" label="Period" value={period} tone="purple" />
          <MetricTile icon="time-outline" label="Days" value={String(totalDays || 0)} tone="sage" />
          <MetricTile
            icon="paper-plane-outline"
            label="Submitted"
            value={compactDate(request.createdAt || request.submittedOn)}
            tone="coral"
          />
        </View>

        {showRangeComparison && (
          <View style={styles.rangeCard}>
            <View style={styles.sectionHeadingRow}>
              <View>
                <Text style={styles.sectionEyebrow}>VACATION RANGE</Text>
                <Text style={styles.sectionTitle}>Selected & Operational</Text>
              </View>
              <View style={[styles.sectionIcon, { backgroundColor: resolvePremiumWorkflowTone(appearance.resolved, 'success', { bg: colors.sageSoft, fg: colors.sage }).iconBg }]}>
                <Ionicons name="calendar-outline" size={19} color={appearanceColor(colors.sage, 'success')} />
              </View>
            </View>
            <RangeStrip
              label="Selected Range"
              start={requestedStart}
              end={requestedEnd}
              icon="finger-print-outline"
              tone={colors.purple}
              soft={colors.purpleSoft}
              toneRole="violet"
            />
            <View style={styles.rangeConnector}>
              <View style={styles.rangeConnectorLine} />
              <View style={styles.rangeConnectorNode}>
                <Ionicons name="arrow-down" size={12} color={colors.white} />
              </View>
              <View style={styles.rangeConnectorLine} />
            </View>
            <RangeStrip
              label="Operational Range"
              start={start}
              end={end}
              icon="calendar-outline"
              tone={colors.sage}
              soft={colors.sageSoft}
              toneRole="success"
            />
          </View>
        )}

        {!!notes && (
          <View style={styles.notesCard}>
            <View style={styles.notesGlyph}>
              <Ionicons name="document-text-outline" size={19} color={appearanceColor(colors.coral, 'accent')} />
            </View>
            <View style={styles.notesCopy}>
              <Text style={styles.sectionEyebrow}>NOTES</Text>
              <Text style={styles.notesText}>{notes}</Text>
            </View>
          </View>
        )}

        {hasDecision && (
          <View style={styles.decisionCard}>
            <View style={styles.sectionHeadingRow}>
              <View>
                <Text style={styles.sectionEyebrow}>DECISION</Text>
                <Text style={styles.sectionTitle}>{status}</Text>
              </View>
              <DecisionGlyph status={status} />
            </View>
            <View style={styles.decisionMetaRow}>
              {!!decisionBy && <DecisionMeta label="By" value={decisionBy} icon="person-outline" />}
              {!!request.decisionDate && <DecisionMeta label="Date" value={formatHumanDate(request.decisionDate)} icon="calendar-outline" />}
            </View>
            {!!rejectionReason && (
              <View style={styles.reasonBox}>
                <Ionicons name="alert-circle-outline" size={17} color={appearanceColor(colors.red, 'danger')} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.reasonLabel}>Reason</Text>
                  <Text style={styles.reasonText}>{rejectionReason}</Text>
                </View>
              </View>
            )}
          </View>
        )}

        <View style={styles.journeyCard}>
          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionEyebrow}>JOURNEY</Text>
              <Text style={styles.sectionTitle}>Request Timeline</Text>
            </View>
            <View style={styles.journeyCount}>
              <Text style={styles.journeyCountText}>{timeline.length}</Text>
            </View>
          </View>

          <View style={styles.timelineList}>
            {timeline.map((item, index) => (
              <TimelineRow
                key={`${item.step}_${index}`}
                item={item}
                last={index === timeline.length - 1}
                active={isTimelineActive(item, request.status)}
              />
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function RequestHero({
  visual,
  status,
  employeeName,
  employeeId,
  start,
  end,
  totalDays,
}: {
  visual: VisualConfig;
  status: string;
  employeeName: string;
  employeeId: string;
  start: string;
  end: string;
  totalDays: number;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const statusTone = statusPalette(status);
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.hero}
    >
      <View style={[styles.heroOrbLarge, { backgroundColor: alphaColor(visual.accent, 0.18) }]} />
      <View style={styles.heroOrbSmall} />
      <View style={styles.heroOrbitOuter} />
      <View style={styles.heroOrbitInner} />
      <View style={[styles.heroSpark, styles.heroSparkOne, { backgroundColor: visual.accentSoft }]} />
      <View style={[styles.heroSpark, styles.heroSparkTwo, { backgroundColor: visual.accent }]} />

      <View style={styles.heroTopRow}>
        <View style={styles.heroTypeRow}>
          <View style={[styles.heroIcon, { backgroundColor: alphaColor(visual.accent, 0.18), borderColor: alphaColor(visual.accent, 0.36) }]}>
            <Ionicons name={visual.icon} size={22} color={colors.white} />
          </View>
          <View>
            <Text style={styles.heroEyebrow}>{visual.eyebrow}</Text>
            <Text style={styles.heroType}>{visual.title}</Text>
          </View>
        </View>
        <View style={[styles.heroStatus, { backgroundColor: statusTone.heroBg, borderColor: statusTone.heroBorder }]}>
          <View style={[styles.heroStatusDot, { backgroundColor: statusTone.fg }]} />
          <Text numberOfLines={1} style={[styles.heroStatusText, { color: statusTone.heroText }]}>{status}</Text>
        </View>
      </View>

      <View style={styles.heroIdentityRow}>
        <View style={styles.heroIdentityCopy}>
          <Text numberOfLines={1} style={styles.heroEmployee}>{employeeName}</Text>
          {!!employeeId && (
            <View style={styles.heroEmployeeIdRow}>
              <Ionicons name="card-outline" size={13} color="rgba(255,255,255,0.58)" />
              <Text style={styles.heroEmployeeId}>{employeeId}</Text>
            </View>
          )}
        </View>
        <HeroGraphic visual={visual} />
      </View>

      <View style={styles.heroRange}>
        <HeroDate label="FROM" value={start} />
        <View style={styles.heroRangeBridge}>
          <View style={styles.heroRangeLine} />
          <View style={[styles.heroRangeNode, { backgroundColor: visual.accent }]}>
            <Ionicons name={visual.metaIcon} size={15} color={colors.white} />
          </View>
          <View style={styles.heroRangeLine} />
          <Text style={styles.heroDuration}>{totalDays || 0} day{totalDays === 1 ? '' : 's'}</Text>
        </View>
        <HeroDate label="TO" value={end} align="right" />
      </View>
    </LinearGradient>
  );
}

function HeroGraphic({ visual }: { visual: VisualConfig }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  return (
    <View style={styles.heroGraphic} pointerEvents="none">
      <View style={[styles.heroPaper, styles.heroPaperBack, { backgroundColor: visual.accentSoft }]} />
      <View style={[styles.heroPaper, styles.heroPaperMid]} />
      <View style={styles.heroPaperFront}>
        <View style={[styles.heroMiniIcon, { backgroundColor: visual.accentSoft }]}>
          <Ionicons name={visual.icon} size={17} color={visual.accent} />
        </View>
        <View style={styles.heroMiniLine} />
        <View style={[styles.heroMiniLine, styles.heroMiniLineShort]} />
        <View style={styles.heroMiniDots}>
          <View style={[styles.heroMiniDot, { backgroundColor: visual.accent }]} />
          <View style={styles.heroMiniDot} />
          <View style={styles.heroMiniDot} />
        </View>
      </View>
      <View style={[styles.heroGraphicNode, { backgroundColor: visual.accent }]}>
        <Ionicons name="checkmark" size={16} color={colors.white} />
      </View>
    </View>
  );
}

function HeroDate({ label, value, align = 'left' }: { label: string; value: string; align?: 'left' | 'right' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const parts = dateParts(value);
  return (
    <View style={[styles.heroDate, align === 'right' && styles.heroDateRight]}>
      <Text style={styles.heroDateLabel}>{label}</Text>
      <Text style={styles.heroDateDay}>{parts.day}</Text>
      <Text style={styles.heroDateMonth}>{parts.monthYear}</Text>
    </View>
  );
}

function MetricTile({ icon, label, value, tone }: { icon: any; label: string; value: string; tone: 'purple' | 'sage' | 'coral' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const light = tone === 'sage'
    ? { bg: colors.sageSoft, fg: colors.sage }
    : tone === 'purple'
      ? { bg: colors.purpleSoft, fg: colors.purple }
      : { bg: colors.coralSoft, fg: colors.coral };
  const palette = resolvePremiumWorkflowTone(appearance.resolved,
    tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : 'danger', light);
  return (
    <View style={styles.metricTile}>
      <View style={[styles.metricIcon, { backgroundColor: palette.iconBg }]}>
        <Ionicons name={icon} size={16} color={palette.fg} />
      </View>
      <Text numberOfLines={1} style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function RangeStrip({
  label,
  start,
  end,
  icon,
  tone,
  soft,
  toneRole,
}: {
  label: string;
  start: string;
  end: string;
  icon: any;
  tone: string;
  soft: string;
  toneRole: PremiumStatusTone;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const visual = resolvePremiumWorkflowTone(appearance.resolved, toneRole, { bg: soft, fg: tone });
  return (
    <View style={styles.rangeStrip}>
      <View style={[styles.rangeStripIcon, { backgroundColor: visual.iconBg }]}>
        <Ionicons name={icon} size={17} color={visual.fg} />
      </View>
      <View style={styles.rangeStripCopy}>
        <Text style={styles.rangeStripLabel}>{label}</Text>
        <Text style={styles.rangeStripValue}>{formatRange(start, end)}</Text>
      </View>
    </View>
  );
}

function DecisionGlyph({ status }: { status: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const lower = status.toLowerCase();
  if (lower.includes('reject')) {
    return (
      <View style={[styles.sectionIcon, { backgroundColor: resolvePremiumWorkflowTone(appearance.resolved, 'danger', { bg: colors.redSoft, fg: colors.red }).iconBg }]}>
        <Ionicons name="close" size={20} color={appearanceColor(colors.red, 'danger')} />
      </View>
    );
  }
  if (lower.includes('approv')) {
    return (
      <View style={[styles.sectionIcon, { backgroundColor: resolvePremiumWorkflowTone(appearance.resolved, 'success', { bg: colors.sageSoft, fg: colors.sage }).iconBg }]}>
        <Ionicons name="checkmark" size={20} color={appearanceColor(colors.sage, 'success')} />
      </View>
    );
  }
  return (
    <View style={[styles.sectionIcon, { backgroundColor: resolvePremiumWorkflowTone(appearance.resolved, 'warning', { bg: colors.amberSoft, fg: colors.amber }).iconBg }]}>
      <Ionicons name="time-outline" size={19} color={appearanceColor(colors.amber, 'warning')} />
    </View>
  );
}

function DecisionMeta({ label, value, icon }: { label: string; value: string; icon: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  return (
    <View style={styles.decisionMeta}>
      <View style={styles.decisionMetaIcon}>
        <Ionicons name={icon} size={15} color={appearanceColor(colors.mutedText, 'secondary')} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.decisionMetaLabel}>{label}</Text>
        <Text numberOfLines={2} style={styles.decisionMetaValue}>{value}</Text>
      </View>
    </View>
  );
}

function TimelineRow({ item, last, active }: { item: RequestTimelineEvent; last: boolean; active: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.requestDetails);
  const styles = appearance.styles;
  const occurred = !!item.at;
  const negative = String(item.step || '').toLowerCase().includes('reject');
  const nodeTone = negative ? colors.red : occurred ? colors.sage : active ? colors.coral : colors.lightBorder;
  const nodeSoft = negative ? colors.redSoft : occurred ? colors.sageSoft : active ? colors.coralSoft : colors.cream2;
  return (
    <View style={styles.timelineRow}>
      <View style={styles.timelineMarkWrap}>
        <View style={[styles.timelineNodeHalo, { backgroundColor: nodeSoft }]}>
          <View style={[styles.timelineDot, { backgroundColor: nodeTone }]}>
            <Ionicons
              name={negative ? 'close' : occurred ? 'checkmark' : active ? 'ellipse' : 'ellipse-outline'}
              size={occurred || negative ? 12 : 9}
              color={occurred || negative || active ? colors.white : appearanceColor(colors.mutedText, 'secondary')}
            />
          </View>
        </View>
        {!last && <View style={[styles.timelineLine, occurred && styles.timelineLineDone]} />}
      </View>
      <View style={[styles.timelineContent, last && styles.timelineContentLast]}>
        <View style={styles.timelineTitleRow}>
          <Text numberOfLines={1} style={[styles.timelineTitle, (occurred || active) && styles.timelineTitleActive]}>{displayTimelineLabel(item.label)}</Text>
          <Text style={styles.timelineState}>{occurred ? 'Done' : active ? 'Current' : 'Next'}</Text>
        </View>
        <Text style={styles.timelineSub}>{formatTimelineMeta(item)}</Text>
        {!!item.note && (
          <View style={styles.timelineNoteBox}>
            <Text style={styles.timelineNote}>{item.note}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function formatTimelineMeta(item: RequestTimelineEvent) {
  if (!item.at && !item.by) return 'Pending';
  const parts = [
    item.at ? formatDateTime(item.at) : '',
    item.by ? `By ${item.by}` : '',
  ].filter(Boolean);
  return parts.join('  •  ');
}

function isTimelineActive(item: RequestTimelineEvent, status: any) {
  const lower = String(status || '').toLowerCase();
  if (item.step === 'submitted') return true;
  if (item.step === 'operation_review') return lower.includes('pending');
  if (item.step === 'approved') return lower.includes('approved');
  if (item.step === 'rejected') return lower.includes('rejected');
  return !!item.at;
}

function resolveVisual(type: any): VisualConfig {
  const value = String(type || '').toLowerCase();
  if (value.includes('swap')) {
    return {
      kind: 'swap',
      eyebrow: 'SHIFT SWAP',
      title: 'Shift Swap',
      icon: 'swap-horizontal-outline',
      accent: colors.purple,
      accentSoft: colors.purpleSoft,
      metaIcon: 'swap-horizontal',
    };
  }
  if (value.includes('off')) {
    return {
      kind: 'days_off',
      eyebrow: 'DAYS OFF',
      title: 'Days Off',
      icon: 'sunny-outline',
      accent: colors.blue,
      accentSoft: colors.blueSoft,
      metaIcon: 'sunny-outline',
    };
  }
  return {
    kind: 'vacation',
    eyebrow: 'VACATION',
    title: 'Vacation',
    icon: 'airplane-outline',
    accent: colors.sage,
    accentSoft: colors.sageSoft,
    metaIcon: 'airplane-outline',
  };
}

function statusPalette(status: string) {
  const lower = status.toLowerCase();
  if (lower.includes('approved') || lower.includes('confirmed')) {
    return {
      fg: '#83E1B5',
      heroBg: 'rgba(60,155,115,0.16)',
      heroBorder: 'rgba(131,225,181,0.26)',
      heroText: '#D9F8E8',
    };
  }
  if (lower.includes('rejected') || lower.includes('cancelled')) {
    return {
      fg: '#FF8D86',
      heroBg: 'rgba(228,82,74,0.17)',
      heroBorder: 'rgba(255,141,134,0.28)',
      heroText: '#FFE2E0',
    };
  }
  return {
    fg: '#FFC66D',
    heroBg: 'rgba(245,166,35,0.14)',
    heroBorder: 'rgba(255,198,109,0.24)',
    heroText: '#FFE6BC',
  };
}

function displayStatus(status: any) {
  const value = String(status || 'Pending').trim();
  const lower = value.toLowerCase();
  if (lower === 'pending_b') return 'Pending Employee Response';
  if (lower === 'pending_operation' || lower === 'pending_supervisor' || lower === 'accepted_by_b') return 'Pending Operation Approval';
  if (lower === 'rejected_by_b') return 'Rejected by Employee';
  if (lower === 'approved') return 'Approved';
  if (lower === 'rejected') return 'Rejected';
  if (!value.includes('_')) return value;
  return value
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function displayTimelineLabel(label: any) {
  const value = String(label || '').trim();
  if (!value.includes('_')) return value || 'Update';
  return value
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function normalizeDate(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value.includes('T') ? value.slice(0, 10) : value;
  if (value?.toDate) return value.toDate().toISOString().slice(0, 10);
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString().slice(0, 10);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function calculateDays(from: string, to: string) {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 86400000) + 1);
}

function cleanText(value: any) {
  return String(value || '').trim();
}

function dateParts(value: string) {
  if (!value) return { day: '--', monthYear: 'Not available' };
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return { day: '--', monthYear: String(value) };
  return {
    day: date.toLocaleDateString('en-US', { day: '2-digit' }),
    monthYear: date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  };
}

function compactDate(value: any) {
  if (!value) return '—';
  return formatHumanDate(value, { month: 'short', day: 'numeric' });
}

function formatRange(start: string, end: string) {
  if (!start && !end) return 'Not available';
  if (start === end || !end) return formatHumanDate(start);
  return `${formatHumanDate(start)} – ${formatHumanDate(end)}`;
}

function alphaColor(hex: string, opacity: number) {
  const normalized = String(hex || '').replace('#', '');
  if (normalized.length !== 6) return `rgba(255,255,255,${opacity})`;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${opacity})`;
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 120 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 13 },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    ...shadow.soft,
  },
  topBarCopy: { flex: 1 },
  topKicker: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 1.0 },
  topTitle: { color: colors.text, fontSize: 23, lineHeight: 26, fontWeight: '900', letterSpacing: -0.5, marginTop: 1 },
  topMark: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topMarkText: { color: colors.white, fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },

  hero: {
    minHeight: 258,
    borderRadius: 29,
    padding: 16,
    marginBottom: 11,
    overflow: 'hidden',
    ...shadow.soft,
  },
  heroOrbLarge: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -93, top: -103 },
  heroOrbSmall: { position: 'absolute', width: 142, height: 142, borderRadius: 71, left: -82, bottom: -84, backgroundColor: 'rgba(102,81,199,0.15)' },
  heroOrbitOuter: { position: 'absolute', width: 128, height: 128, borderRadius: 64, right: 5, top: 48, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  heroOrbitInner: { position: 'absolute', width: 94, height: 94, borderRadius: 47, right: 22, top: 65, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  heroSpark: { position: 'absolute', borderRadius: 999 },
  heroSparkOne: { width: 6, height: 6, right: 121, top: 64 },
  heroSparkTwo: { width: 5, height: 5, right: 8, top: 111 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroTypeRow: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  heroIcon: { width: 41, height: 41, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  heroEyebrow: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '900', letterSpacing: 0.95 },
  heroType: { color: colors.white, fontSize: 16, fontWeight: '900', marginTop: 2 },
  heroStatus: { maxWidth: '48%', minHeight: 30, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroStatusDot: { width: 6, height: 6, borderRadius: 3 },
  heroStatusText: { flexShrink: 1, fontSize: 12.5, fontWeight: '900' },
  heroIdentityRow: { minHeight: 104, flexDirection: 'row', alignItems: 'center' },
  heroIdentityCopy: { flex: 1, paddingRight: 8 },
  heroEmployee: { color: colors.white, fontSize: 27, lineHeight: 31, fontWeight: '900', letterSpacing: -0.75 },
  heroEmployeeIdRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  heroEmployeeId: { color: 'rgba(255,255,255,0.78)', fontSize: 13, fontWeight: '800' },
  heroGraphic: { width: 108, height: 94, marginRight: -3 },
  heroPaper: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.42)', ...shadow.soft },
  heroPaperBack: { width: 53, height: 64, borderRadius: 14, right: 47, top: 18, transform: [{ rotate: '-11deg' }] },
  heroPaperMid: { width: 55, height: 66, borderRadius: 14, right: 25, top: 10, backgroundColor: '#E7F6FD', transform: [{ rotate: '7deg' }] },
  heroPaperFront: { position: 'absolute', width: 62, height: 74, borderRadius: 16, right: 4, top: 13, backgroundColor: '#FFF9F2', borderWidth: 1, borderColor: 'rgba(255,255,255,0.54)', padding: 8, ...shadow.soft },
  heroMiniIcon: { width: 26, height: 26, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  heroMiniLine: { height: 4, width: 33, borderRadius: 2, backgroundColor: 'rgba(16,33,61,0.12)', marginTop: 7 },
  heroMiniLineShort: { width: 22, marginTop: 5 },
  heroMiniDots: { flexDirection: 'row', gap: 4, marginTop: 8 },
  heroMiniDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(16,33,61,0.12)' },
  heroGraphicNode: { position: 'absolute', width: 32, height: 32, borderRadius: 12, right: 0, bottom: -2, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#173E74', ...shadow.soft },
  heroRange: { minHeight: 80, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.075)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  heroDate: { width: 69 },
  heroDateRight: { alignItems: 'flex-end' },
  heroDateLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.85 },
  heroDateDay: { color: colors.white, fontSize: 25, lineHeight: 27, fontWeight: '900', marginTop: 1 },
  heroDateMonth: { color: 'rgba(255,255,255,0.84)', fontSize: 12.5, fontWeight: '800', marginTop: 2 },
  heroRangeBridge: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  heroRangeLine: { height: 1, width: '100%', backgroundColor: 'rgba(255,255,255,0.13)' },
  heroRangeNode: { width: 31, height: 31, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginVertical: -1, borderWidth: 3, borderColor: '#173E74' },
  heroDuration: { color: 'rgba(255,255,255,0.78)', fontSize: 11.5, fontWeight: '900', marginTop: 4 },

  metricsRow: { flexDirection: 'row', gap: 7, marginBottom: 12 },
  metricTile: { flex: 1, minWidth: 0, backgroundColor: colors.white, borderRadius: 19, borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, paddingVertical: 10, alignItems: 'flex-start', ...shadow.soft },
  metricIcon: { width: 29, height: 29, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  metricValue: { width: '100%', color: colors.text, fontSize: 13, fontWeight: '900' },
  metricLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 },

  rangeCard: { backgroundColor: colors.white, borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 15, marginBottom: 12, ...shadow.soft },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  sectionEyebrow: { color: requestExperienceColors.coralText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.95 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  sectionIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rangeStrip: { minHeight: 61, borderRadius: 18, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', padding: 10, gap: 10 },
  rangeStripIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rangeStripCopy: { flex: 1 },
  rangeStripLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  rangeStripValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 3 },
  rangeConnector: { height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  rangeConnectorLine: { width: 22, height: 1, backgroundColor: 'rgba(16,33,61,0.09)' },
  rangeConnectorNode: { width: 22, height: 22, borderRadius: 8, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginHorizontal: 5 },

  notesCard: { backgroundColor: '#FFFDFC', borderRadius: 23, borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 12, flexDirection: 'row', gap: 11, ...shadow.soft },
  notesGlyph: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  notesCopy: { flex: 1, paddingTop: 1 },
  notesText: { color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '700', marginTop: 4 },

  decisionCard: { backgroundColor: colors.white, borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 15, marginBottom: 12, ...shadow.soft },
  decisionMetaRow: { flexDirection: 'row', gap: 8 },
  decisionMeta: { flex: 1, minWidth: 0, minHeight: 58, borderRadius: 17, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.lightBorder, padding: 9, flexDirection: 'row', alignItems: 'center', gap: 8 },
  decisionMetaIcon: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  decisionMetaLabel: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '800' },
  decisionMetaValue: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  reasonBox: { marginTop: 9, borderRadius: 17, backgroundColor: colors.redSoft, padding: 11, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  reasonLabel: { color: requestExperienceColors.redText, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.3 },
  reasonText: { color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 3 },

  journeyCard: { backgroundColor: colors.white, borderRadius: 25, borderWidth: 1, borderColor: colors.lightBorder, padding: 15, marginBottom: 14, ...shadow.soft },
  journeyCount: { minWidth: 34, height: 34, borderRadius: 12, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  journeyCountText: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  timelineList: { paddingTop: 1 },
  timelineRow: { flexDirection: 'row', gap: 11 },
  timelineMarkWrap: { width: 34, alignItems: 'center' },
  timelineNodeHalo: { width: 34, height: 34, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  timelineDot: { width: 19, height: 19, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { width: 2, flex: 1, minHeight: 30, backgroundColor: 'rgba(16,33,61,0.07)' },
  timelineLineDone: { backgroundColor: 'rgba(60,155,115,0.18)' },
  timelineContent: { flex: 1, paddingTop: 3, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.055)', marginBottom: 5 },
  timelineContentLast: { borderBottomWidth: 0, paddingBottom: 1, marginBottom: 0 },
  timelineTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  timelineTitle: { flex: 1, color: requestExperienceColors.mutedText, fontSize: 13.5, fontWeight: '900' },
  timelineTitleActive: { color: colors.text },
  timelineState: { color: requestExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.4 },
  timelineSub: { color: requestExperienceColors.mutedText, fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  timelineNoteBox: { marginTop: 7, borderRadius: 12, backgroundColor: colors.redSoft, paddingHorizontal: 9, paddingVertical: 7 },
  timelineNote: { color: requestExperienceColors.redText, fontSize: 13, lineHeight: 18, fontWeight: '800' },
});
