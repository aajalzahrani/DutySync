import { useReviewedSurface } from '../../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../../icons/DutySyncIonicons';
import { formatDateTime, formatHumanDate } from '../../DutySyncUI';
import { colors, shadow } from '../../theme';
import { resolveEventDurationDays, resolveEventEndDate } from '../eventDateRange';
import { eventWorkflowStatusLabelForEvent, presentationStatusFor } from '../eventStatus';
import { LEAVE_EVENT_TYPES, iconForEventType, type ShiftEvent } from '../eventTypes';
import { eventExperienceColors, eventShiftIdentityColors } from '../eventExperienceTokens';

function capitalize(value: unknown) {
  const text = String(value || '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function formatArea(value: unknown) {
  const raw = String(value || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    all: 'All Areas',
    cc: 'Critical Care',
    gc: 'General Care',
    er: 'ER',
    cctt_bronch: 'CCTT + Bronch',
    ambulatory: 'Ambulatory / ED / Tech',
    admin: 'Admin / On Call',
    education: 'Education',
    other: 'Other',
  };
  return labels[raw] || capitalize(raw) || 'Not available';
}

type WorkflowStageKey =
  | 'created'
  | 'applied'
  | 'operation_review'
  | 'line_manager'
  | 'schedule_update'
  | 'follow_up'
  | 'operation_closure'
  | 'line_manager_closure'
  | 'closed'
  | 'rejected'
  | 'cancelled';

type WorkflowStage = Readonly<{ key: WorkflowStageKey; label: string }>;

function workflowDefinition(item: ShiftEvent): WorkflowStage[] {
  // An administrative closure never certifies a prior clinical/manager approval.
  if (item.administrativeClosureState === 'closed') return [
    { key: 'created', label: 'Created' },
    { key: 'closed', label: 'Closed' },
  ];
  const type = String(item.eventType || '').trim().toLowerCase();
  const status = String(item.status || '').trim().toLowerCase();
  const presentation = presentationStatusFor(status);

  if (presentation === 'cancelled') {
    return type === 'code_change' && item.requiresOperationApproval === false
      ? [
        { key: 'created', label: 'Created' },
        { key: 'applied', label: 'Applied' },
        { key: 'cancelled', label: 'Cancelled' },
      ]
      : [
        { key: 'created', label: 'Created' },
        { key: 'cancelled', label: 'Cancelled' },
      ];
  }
  if (presentation === 'rejected') {
    if (status === 'line_manager_rejected') {
      return type === 'absence'
        ? [
          { key: 'created', label: 'Created' },
          { key: 'line_manager', label: 'Line Manager' },
          { key: 'rejected', label: 'Rejected' },
        ]
        : [
          { key: 'created', label: 'Created' },
          { key: 'operation_review', label: 'Operation Review' },
          { key: 'line_manager', label: 'Line Manager' },
          { key: 'rejected', label: 'Rejected' },
        ];
    }
    return [
      { key: 'created', label: 'Created' },
      { key: 'operation_review', label: 'Operation Review' },
      { key: 'rejected', label: 'Rejected' },
    ];
  }

  if (
    (type === 'overtime' || type === 'time_owing')
    && String(item.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(item.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event'
  ) {
    return [
      { key: 'created', label: 'Created' },
      { key: 'applied', label: 'Coverage Approved' },
      { key: 'schedule_update', label: 'Schedule Linked' },
      { key: 'operation_closure', label: 'Operation Closure' },
      { key: 'closed', label: 'Closed' },
    ];
  }

  if (type === 'code_change') {
    const usedApprovalWorkflow = item.requiresOperationApproval !== false
      || status === 'pending_operation_review'
      || !!item.approvedAt;
    const approvalStage: WorkflowStage = usedApprovalWorkflow
      ? { key: 'operation_review', label: 'Operation Review' }
      : { key: 'applied', label: 'Applied' };
    return [
      { key: 'created', label: 'Created' },
      approvalStage,
      { key: 'schedule_update', label: 'Schedule Update' },
      { key: 'operation_closure', label: 'Operation Closure' },
      { key: 'closed', label: 'Closed' },
    ];
  }
  if (LEAVE_EVENT_TYPES.has(type)) {
    const usedLineManagerWorkflow = status === 'pending_line_manager_approval'
      || status === 'line_manager_approved'
      || status === 'line_manager_rejected'
      || !!item.lineManagerApprovedAt
      || !!item.lineManagerRejectedAt;
    return [
      { key: 'created', label: 'Created' },
      { key: 'operation_review', label: 'Operation Review' },
      ...(usedLineManagerWorkflow ? [{ key: 'line_manager' as const, label: 'Line Manager' }] : []),
      { key: 'schedule_update', label: 'Schedule Update' },
      { key: 'follow_up', label: 'Follow-up' },
      { key: 'closed', label: 'Closed' },
    ];
  }
  if (type === 'absence') {
    const legacyManagerStage = status === 'pending_line_manager_approval'
      || status === 'line_manager_approved' || !!item.lineManagerApprovedAt;
    return [
      { key: 'created', label: 'Created' },
      legacyManagerStage
        ? { key: 'line_manager', label: 'Line Manager' }
        : { key: 'operation_review', label: 'Operation Review' },
      { key: 'schedule_update', label: 'Schedule Update' },
      { key: 'follow_up', label: 'Follow-up' },
      { key: 'closed', label: 'Closed' },
    ];
  }
  if (type === 'early_leave' || type === 'late_coming') {
    return [
      { key: 'created', label: 'Created' },
      { key: 'operation_review', label: 'Operation Review' },
      { key: 'schedule_update', label: 'Shift End' },
      { key: 'line_manager_closure', label: 'Line Manager Closure' },
      { key: 'closed', label: 'Closed' },
    ];
  }
  return [
    { key: 'created', label: 'Created' },
    { key: 'operation_review', label: 'Operation Review' },
    { key: 'schedule_update', label: 'Schedule Update' },
    { key: 'operation_closure', label: 'Operation Closure' },
    { key: 'closed', label: 'Closed' },
  ];
}

function currentWorkflowStage(item: ShiftEvent, stages: WorkflowStage[]): { index: number; complete: boolean } {
  if (item.administrativeClosureState === 'closed') return { index: stages.length, complete: true };
  const type = String(item.eventType || '').trim().toLowerCase();
  const status = String(item.status || '').trim().toLowerCase();
  const presentation = presentationStatusFor(status);
  if (presentation === 'cancelled' || presentation === 'rejected') return { index: stages.length - 1, complete: false };
  const linkedCoverage = (type === 'overtime' || type === 'time_owing')
    && String(item.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(item.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event';
  if (linkedCoverage && status === 'schedule_updated_pending_operation_closure') {
    return { index: Math.max(0, stages.findIndex((stage) => stage.key === 'operation_closure')), complete: false };
  }
  if (['operation_closed', 'line_manager_closed', 'line_manager_followup_completed', 'completed', 'closed'].includes(status)) {
    return { index: stages.length, complete: true };
  }

  let key: WorkflowStageKey = 'created';
  if (status === 'pending_operation_review') key = 'operation_review';
  else if (status === 'pending_line_manager_approval') key = 'line_manager';
  else if (status === 'approved_schedule_pending_update' || status === 'line_manager_approved') key = 'schedule_update';
  else if (status === 'schedule_updated_pending_line_manager_followup') key = 'follow_up';
  else if (status === 'schedule_updated_pending_operation_closure') key = 'operation_closure';
  else if (status === 'schedule_updated_pending_line_manager_closure') key = 'line_manager_closure';
  else if (status === 'line_manager_followup_completed') key = 'closed';

  const index = stages.findIndex((stage) => stage.key === key);
  return { index: index >= 0 ? index : Math.min(1, stages.length - 1), complete: false };
}

function workflowSteps(item: ShiftEvent) {
  const stages = workflowDefinition(item);
  const progress = currentWorkflowStage(item, stages);
  const negative = presentationStatusFor(item.status) === 'rejected' || presentationStatusFor(item.status) === 'cancelled';
  return stages.map((stage, index) => ({
    label: stage.label,
    done: progress.complete || index < progress.index,
    current: !progress.complete && index === progress.index,
    negative: negative && index === stages.length - 1,
  }));
}

export function EventDetailHero({ item, actionRequired = false }: { item: ShiftEvent; actionRequired?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  const endDate = resolveEventEndDate(item);
  const dateLabel = item.startDate === endDate
    ? formatHumanDate(item.startDate)
    : `${formatHumanDate(item.startDate)} – ${formatHumanDate(endDate)}`;
  const isNight = String(item.shift || '').toLowerCase() === 'night';
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy2]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.hero}
    >
      <View style={[styles.heroOrbLarge, isNight ? styles.heroOrbLargeNight : styles.heroOrbLargeDay]} />
      <View style={[styles.heroOrbSmall, isNight ? styles.heroOrbSmallNight : styles.heroOrbSmallDay]} />
      <View style={styles.heroTopRow}>
        <View style={styles.heroIcon}>
          <Ionicons name={iconForEventType(item.eventType) as any} size={21} color={colors.white} />
        </View>
        <View style={styles.heroStatus}>
          <Text numberOfLines={2} style={styles.heroStatusText}>{eventWorkflowStatusLabelForEvent(item, actionRequired)}</Text>
        </View>
      </View>
      <Text style={styles.heroTitle}>{item.eventTypeLabel || 'Shift Event'}</Text>
      <Text style={styles.heroName}>{item.employeeName}</Text>
      <View style={styles.heroMetaRow}>
        <HeroMeta icon="calendar-outline" text={dateLabel} />
        <HeroMeta
          icon={isNight ? 'moon-outline' : 'sunny-outline'}
          text={item.shift ? capitalize(item.shift) : 'No shift'}
          tone={isNight ? 'night' : 'day'}
        />
        {String(item.eventType || '').toLowerCase() !== 'code_change' && <HeroMeta icon="time-outline" text={`${resolveEventDurationDays(item)} day${resolveEventDurationDays(item) === 1 ? '' : 's'}`} />}
        {(Math.max(0, Number(item.amendmentCount) || 0) > 0 || Math.max(1, Number(item.operationalRevision) || 1) > 1) && (
          <HeroMeta icon="create-outline" text="Updated" tone="revision" />
        )}
      </View>
    </LinearGradient>
  );
}

function HeroMeta({ icon, text, tone }: { icon: any; text: string; tone?: 'day' | 'night' | 'revision' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  const day = tone === 'day';
  const night = tone === 'night';
  const revision = tone === 'revision';
  const iconColor = revision ? '#E8E2FF' : night ? eventShiftIdentityColors.night.heroIcon : day ? eventShiftIdentityColors.day.heroIcon : 'rgba(255,255,255,0.78)';
  return (
    <View style={[styles.heroMeta, day && styles.heroMetaDay, night && styles.heroMetaNight, revision && styles.heroMetaRevision]}>
      <Ionicons name={icon} size={15} color={iconColor} />
      <Text style={[styles.heroMetaText, (day || night || revision) && styles.heroMetaTextStrong]}>{text}</Text>
    </View>
  );
}

export function EventWorkflowJourney({ item, actionRequired = false }: { item: ShiftEvent; actionRequired?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  const steps = workflowSteps(item);
  const currentStep = steps.find(step => step.current);
  const { width } = useWindowDimensions();
  const vertical = width < 520;

  return (
    <View style={styles.journeyCard}>
      <View style={styles.journeyHeading}>
        <Text style={styles.sectionKicker}>EVENT JOURNEY</Text>
        <Text style={styles.journeyNow} numberOfLines={1}>
          {actionRequired ? 'Your next step' : 'Current stage'} · {currentStep?.label || 'Completed'}
        </Text>
      </View>
      {vertical ? (
        <View style={styles.journeyVertical}>
          {steps.map((step, index) => (
            <View key={`${step.label}-${index}`} style={styles.journeyVerticalRow}>
              <View style={styles.journeyVerticalRail}>
                <View style={[
                  styles.journeyDot,
                  styles.journeyDotCompact,
                  step.done && styles.journeyDotDone,
                  step.current && styles.journeyDotCurrent,
                  step.negative && styles.journeyDotNegative,
                ]}>
                  <Ionicons
                    name={step.done ? 'checkmark' : step.negative ? 'close' : step.current ? 'ellipse' : 'ellipse-outline'}
                    size={step.current ? 9 : 13}
                    color={step.done || step.current || step.negative ? colors.white : appearance.color(colors.mutedText, 'secondary')}
                  />
                </View>
                {index < steps.length - 1 && <View style={[styles.journeyVerticalLine, step.done && styles.journeyLineDone]} />}
              </View>
              <Text style={[styles.journeyVerticalLabel, (step.done || step.current) && styles.journeyLabelActive]}>{step.label}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.journeyRow}>
          {steps.map((step, index) => (
            <React.Fragment key={`${step.label}-${index}`}>
              <View style={styles.journeyStep}>
                <View style={[
                  styles.journeyDot,
                  step.done && styles.journeyDotDone,
                  step.current && styles.journeyDotCurrent,
                  step.negative && styles.journeyDotNegative,
                ]}>
                  <Ionicons
                    name={step.done ? 'checkmark' : step.negative ? 'close' : step.current ? 'ellipse' : 'ellipse-outline'}
                    size={step.current ? 11 : 15}
                    color={step.done || step.current || step.negative ? colors.white : appearance.color(colors.mutedText, 'secondary')}
                  />
                </View>
                <Text numberOfLines={2} style={[styles.journeyLabel, (step.done || step.current) && styles.journeyLabelActive]}>{step.label}</Text>
              </View>
              {index < steps.length - 1 && <View style={[styles.journeyLine, step.done && styles.journeyLineDone]} />}
            </React.Fragment>
          ))}
        </View>
      )}
    </View>
  );
}

export function EventDetailSections({ item, summaryShown = false }: { item: ShiftEvent; summaryShown?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  const linkedCoverage = String(item.source || '').trim().toLowerCase() === 'time_balance_coverage'
    && String(item.coverageLinkMode || '').trim().toLowerCase() === 'atomic_event';
  const rows = [
    { icon: 'id-card-outline', label: 'Employee ID', value: item.employeeId || 'Not available' },
    ...(!summaryShown ? [{ icon: 'calendar-outline', label: item.startDate === resolveEventEndDate(item) ? 'Date' : 'Dates', value: item.startDate === resolveEventEndDate(item) ? formatHumanDate(item.startDate) : `${formatHumanDate(item.startDate)} – ${formatHumanDate(resolveEventEndDate(item))}` }] : []),
    ...(summaryShown || String(item.eventType || '').toLowerCase() === 'code_change' ? [] : [{ icon: 'time-outline', label: 'Duration', value: `${resolveEventDurationDays(item)} day${resolveEventDurationDays(item) === 1 ? '' : 's'}` }]),
    ...(!summaryShown ? [{ icon: String(item.shift || '').toLowerCase() === 'night' ? 'moon-outline' : 'sunny-outline', label: 'Shift', value: item.shift ? capitalize(item.shift) : 'Not required' }] : []),
    { icon: 'business-outline', label: 'Area', value: formatArea(item.area) },
    ...(linkedCoverage ? [{ icon: 'link-outline', label: 'Coverage', value: 'Time Balance · Linked' }] : []),
    ...(item.originalShiftCode ? [{ icon: 'return-down-back-outline', label: 'Current Code', value: item.originalShiftCode }] : []),
    ...(item.newShiftCode ? [{ icon: 'arrow-forward-circle-outline', label: 'New Code', value: item.newShiftCode }] : []),
    ...(item.hours ? [{ icon: 'hourglass-outline', label: 'Hours', value: String(item.hours) }] : []),
    ...(item.reason ? [{ icon: 'chatbubble-ellipses-outline', label: 'Reason', value: item.reason }] : []),
    ...(item.notes ? [{ icon: 'document-text-outline', label: 'Notes', value: item.notes }] : []),
  ];

  return (
    <>
      <View style={styles.detailCard}>
        <Text style={styles.sectionTitle}>Event information</Text>
        {rows.map((row, index) => (
          <View key={`${row.label}-${index}`} style={[styles.detailRow, index === rows.length - 1 && styles.detailRowLast]}>
            <View style={styles.detailIcon}>
              <Ionicons name={row.icon as any} size={17} color={appearance.color(colors.navy, 'text')} />
            </View>
            <Text style={styles.detailLabel}>{row.label}</Text>
            <Text style={styles.detailValue}>{row.value}</Text>
          </View>
        ))}
      </View>

      <TraineeCoverageSummary item={item} />

      <View style={styles.detailCard}>
        <Text style={styles.sectionTitle}>Activity</Text>
        <TimelineRow label="Created" value={`${formatDateTime(item.createdAt)}${item.createdByName ? ` by ${item.createdByName}` : ''}`} />
        {!!item.updatedAt && <TimelineRow label="Last updated" value={`${formatDateTime(item.updatedAt)}${item.updatedByName ? ` by ${item.updatedByName}` : ''}`} />}
        {!!item.approvedAt && <TimelineRow label={item.approvalSource === 'coverage_claim' ? 'Coverage approved' : 'Approved'} value={`${formatDateTime(item.approvedAt)}${item.approvedByName ? ` by ${item.approvedByName}` : ''}`} />}
        {!!item.scheduleLinkedAt && <TimelineRow label="Schedule linked" value={`${formatDateTime(item.scheduleLinkedAt)} · ${item.scheduleLinkedByName || 'DutySync'}`} />}
        {!!item.lineManagerApprovedAt && <TimelineRow label="Line Manager approved" value={`${formatDateTime(item.lineManagerApprovedAt)}${item.lineManagerApprovedByName ? ` by ${item.lineManagerApprovedByName}` : ''}`} />}
        {item.lastAutomatedAction === 'follow_up_due' && !!item.lastAutomatedAt && <TimelineRow tone="system" label="Follow-up ready" value={`${formatDateTime(item.lastAutomatedAt)} · ${item.lastAutomatedByName || 'DutySync'}`} />}
        {item.lastAutomatedAction === 'line_manager_closure_due' && !!item.lastAutomatedAt && <TimelineRow tone="system" label="Ready for closure" value={`${formatDateTime(item.lastAutomatedAt)} · ${item.lastAutomatedByName || 'DutySync'}`} />}
        {item.lastAutomatedAction === 'code_change_closed' && !!item.lastAutomatedAt && <TimelineRow tone="system" label="Completed" value={`${formatDateTime(item.lastAutomatedAt)} · ${item.lastAutomatedByName || 'DutySync'}`} />}
        {!!item.followUpCompletedAt && <TimelineRow tone="complete" label="Follow-up complete" value={`${formatDateTime(item.followUpCompletedAt)}${item.followUpCompletedByName ? ` by ${item.followUpCompletedByName}` : ''}`} />}
        {!!item.operationClosedAt && <TimelineRow tone="complete" label="Closed" value={`${formatDateTime(item.operationClosedAt)}${item.operationClosedByName ? ` by ${item.operationClosedByName}` : ''}`} />}
        {!!item.lineManagerClosedAt && <TimelineRow tone="complete" label="Closed" value={`${formatDateTime(item.lineManagerClosedAt)}${item.lineManagerClosedByName ? ` by ${item.lineManagerClosedByName}` : ''}`} />}
        {!!item.rejectedAt && <TimelineRow label="Rejected" value={`${formatDateTime(item.rejectedAt)}${item.rejectedByName ? ` by ${item.rejectedByName}` : ''}`} />}
        {!!item.cancelledAt && <TimelineRow label="Cancelled" value={`${formatDateTime(item.cancelledAt)}${item.cancelledByName ? ` by ${item.cancelledByName}` : ''}`} />}
      </View>
    </>
  );
}

function TraineeCoverageSummary({ item }: { item: ShiftEvent }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  const assignments = Array.isArray(item.traineeCoverageAssignments) ? item.traineeCoverageAssignments : [];
  if (!assignments.length) return null;

  const traineeCount = new Set(assignments.map((assignment) => assignment.traineeEmployeeId || assignment.orienteeKey).filter(Boolean)).size;
  const dayCount = new Set(assignments.map((assignment) => assignment.date).filter(Boolean)).size;

  return (
    <View style={styles.coverageCard}>
      <View pointerEvents="none" style={styles.coverageOrbLarge} />
      <View pointerEvents="none" style={styles.coverageOrbSmall} />
      <View style={styles.coverageHeader}>
        <View style={styles.coverageIcon}>
          <Ionicons name="people" size={20} color={appearance.color(colors.purple, 'info')} />
        </View>
        <View style={styles.coverageHeaderCopy}>
          <Text style={styles.coverageKicker}>ORIENTEE COVERAGE</Text>
          <Text style={styles.coverageTitle}>Training stays covered</Text>
          <Text style={styles.coverageSubtitle}>
            {`${dayCount} training day${dayCount === 1 ? '' : 's'} · ${traineeCount} orientee${traineeCount === 1 ? '' : 's'}`}
          </Text>
        </View>
        <View style={styles.coverageReady}>
          <Ionicons name="checkmark" size={14} color={appearance.color(colors.sage, 'success')} />
          <Text style={styles.coverageReadyText}>Covered</Text>
        </View>
      </View>

      <View style={styles.coverageRows}>
        {assignments.map((assignment, index) => (
          <View
            key={`${assignment.itemKey || assignment.coverageDocumentId || 'coverage'}-${index}`}
            style={[styles.coverageRow, index === assignments.length - 1 && styles.coverageRowLast]}
          >
            <View style={styles.coverageDateBadge}>
              <Ionicons name="calendar-outline" size={14} color={appearance.color(colors.navy, 'text')} />
            </View>
            <View style={styles.coverageRowCopy}>
              <Text style={styles.coverageTrainee} numberOfLines={1}>{assignment.traineeName || 'Orientee'}</Text>
              <Text style={styles.coverageDate}>{formatHumanDate(assignment.date)}</Text>
            </View>
            <View style={styles.coverageTrainer}>
              <Text style={styles.coverageTrainerLabel}>Preceptor</Text>
              <Text style={styles.coverageTrainerName} numberOfLines={1}>{assignment.replacementTrainerName || 'Assigned preceptor'}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function TimelineRow({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'system' | 'complete' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.eventExperience);
  const styles = appearance.styles;
  return (
    <View style={styles.timelineRow}>
      <View style={[styles.timelineDot, tone === 'system' && styles.timelineDotSystem, tone === 'complete' && styles.timelineDotComplete]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.timelineLabel}>{label}</Text>
        <Text style={styles.timelineValue}>{value}</Text>
      </View>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  hero: { borderRadius: 24, padding: 14, overflow: 'hidden', marginBottom: 12, ...shadow.soft },
  heroOrbLarge: { position: 'absolute', width: 140, height: 140, borderRadius: 70, right: -52, top: -70 },
  heroOrbLargeDay: { backgroundColor: 'rgba(245,166,35,0.12)' },
  heroOrbLargeNight: { backgroundColor: 'rgba(102,81,199,0.16)' },
  heroOrbSmall: { position: 'absolute', width: 72, height: 72, borderRadius: 36, right: 28, bottom: -46 },
  heroOrbSmallDay: { backgroundColor: 'rgba(255,111,97,0.10)' },
  heroOrbSmallNight: { backgroundColor: 'rgba(80,130,220,0.11)' },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  heroIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', alignItems: 'center', justifyContent: 'center' },
  heroStatus: { maxWidth: '66%', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.20)', backgroundColor: 'rgba(255,255,255,0.08)' },
  heroStatusText: { color: colors.white, fontSize: 11.5, lineHeight: 15, fontWeight: '900', textAlign: 'center' },
  heroTitle: { color: colors.white, fontSize: 23, lineHeight: 27, fontWeight: '900', letterSpacing: -0.55, marginTop: 12 },
  heroName: { color: 'rgba(255,255,255,0.82)', fontSize: 13.5, lineHeight: 18, fontWeight: '800', marginTop: 2 },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 11 },
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heroMetaDay: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,227,163,0.34)', backgroundColor: 'rgba(245,166,35,0.12)', paddingHorizontal: 8, paddingVertical: 5 },
  heroMetaNight: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(217,210,255,0.3)', backgroundColor: 'rgba(102,81,199,0.16)', paddingHorizontal: 8, paddingVertical: 5 },
  heroMetaRevision: { borderRadius: 999, borderWidth: 1, borderColor: 'rgba(232,226,255,0.34)', backgroundColor: 'rgba(102,81,199,0.22)', paddingHorizontal: 8, paddingVertical: 5 },
  heroMetaText: { color: 'rgba(255,255,255,0.82)', fontSize: 11.5, fontWeight: '800' },
  heroMetaTextStrong: { color: colors.white, fontWeight: '900' },
  journeyCard: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 10, marginBottom: 10, ...shadow.soft },
  journeyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 7 },
  journeyNow: { flexShrink: 1, color: colors.text, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  sectionKicker: { color: eventExperienceColors.coralText, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  journeyRow: { flexDirection: 'row', alignItems: 'flex-start' },
  journeyVertical: { gap: 0 },
  journeyVerticalRow: { minHeight: 29, flexDirection: 'row', alignItems: 'flex-start' },
  journeyVerticalRail: { width: 28, alignSelf: 'stretch', alignItems: 'center' },
  journeyDotCompact: { width: 21, height: 21, borderRadius: 11 },
  journeyVerticalLine: { position: 'absolute', top: 21, bottom: 0, width: 2, backgroundColor: colors.lightBorder },
  journeyVerticalLabel: { flex: 1, color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '800', paddingTop: 2, paddingBottom: 5 },
  journeyStep: { flex: 1, minWidth: 0, alignItems: 'center' },
  journeyDot: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' },
  journeyDotDone: { backgroundColor: colors.sage, borderColor: colors.sage },
  journeyDotCurrent: { backgroundColor: colors.navy, borderColor: colors.navy, shadowColor: colors.navy, shadowOpacity: 0.22, shadowRadius: 8, elevation: 3 },
  journeyDotNegative: { backgroundColor: colors.red, borderColor: colors.red },
  journeyLine: { width: 12, height: 2, backgroundColor: colors.lightBorder, marginTop: 15, marginHorizontal: -2 },
  journeyLineDone: { backgroundColor: 'rgba(60,155,115,0.42)' },
  journeyLabel: { color: eventExperienceColors.mutedText, fontSize: 10.5, lineHeight: 13, fontWeight: '800', textAlign: 'center', marginTop: 6 },
  journeyLabelActive: { color: colors.text, fontWeight: '900' },
  detailCard: { backgroundColor: colors.white, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, padding: 12, marginBottom: 10, ...shadow.soft },
  sectionTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', letterSpacing: -0.2, marginBottom: 8 },
  detailRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: 1, borderBottomColor: colors.lightBorder },
  detailRowLast: { borderBottomWidth: 0 },
  detailIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: '#F0F6F3', alignItems: 'center', justifyContent: 'center' },
  detailLabel: { flex: 0.8, color: eventExperienceColors.mutedText, fontSize: 11.5, fontWeight: '900' },
  detailValue: { flex: 1.2, color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '800', textAlign: 'right' },
  coverageCard: { backgroundColor: '#FBFAFF', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(102,81,199,0.16)', padding: 12, marginBottom: 10, overflow: 'hidden', ...shadow.soft },
  coverageOrbLarge: { position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(102,81,199,0.045)', right: -38, top: -48 },
  coverageOrbSmall: { position: 'absolute', width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(75,164,135,0.05)', left: -22, bottom: -28 },
  coverageHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  coverageIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  coverageHeaderCopy: { flex: 1, minWidth: 0 },
  coverageKicker: { color: colors.purple, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.7 },
  coverageTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', letterSpacing: -0.18, marginTop: 1 },
  coverageSubtitle: { color: eventExperienceColors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 1 },
  coverageReady: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, backgroundColor: 'rgba(75,164,135,0.10)', paddingHorizontal: 8, paddingVertical: 5 },
  coverageReadyText: { color: colors.sage, fontSize: 10.5, lineHeight: 13, fontWeight: '900' },
  coverageRows: { marginTop: 2 },
  coverageRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(20,42,55,0.07)' },
  coverageRowLast: { borderBottomWidth: 0 },
  coverageDateBadge: { width: 30, height: 30, borderRadius: 10, backgroundColor: '#F0F6F3', alignItems: 'center', justifyContent: 'center' },
  coverageRowCopy: { flex: 1, minWidth: 0 },
  coverageTrainee: { color: colors.text, fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  coverageDate: { color: eventExperienceColors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 1 },
  coverageTrainer: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  coverageTrainerLabel: { color: eventExperienceColors.mutedText, fontSize: 9.5, lineHeight: 12, fontWeight: '800' },
  coverageTrainerName: { color: colors.navy, fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 1, textAlign: 'right' },
  timelineRow: { flexDirection: 'row', gap: 10, paddingVertical: 9 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.coral, marginTop: 5 },
  timelineDotSystem: { backgroundColor: colors.purple },
  timelineDotComplete: { backgroundColor: colors.sage },
  timelineLabel: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  timelineValue: { color: eventExperienceColors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 2 },
});
