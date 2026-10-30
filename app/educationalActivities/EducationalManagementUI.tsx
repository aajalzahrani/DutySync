import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import {
  EducationalActivity,
  EducationalActivityStatus,
  EducationalSession,
} from './educationalActivityTypes';

const READABLE_MUTED = '#5F6C80';
const READABLE_SAGE = '#2B7655';
const READABLE_AMBER = '#8A5A00';
const READABLE_PURPLE = '#5542B4';
const READABLE_BLUE = '#245FA8';
const READABLE_RED = '#B9443A';

export type EducationalManagementFilter = 'all' | 'drafts' | 'active' | 'completed';

const STATUS_PRESENTATION: Record<EducationalActivityStatus, {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  foreground: string;
  background: string;
  stage: number;
}> = {
  draft: {
    label: 'Draft',
    icon: 'create-outline',
    foreground: READABLE_PURPLE,
    background: '#F1EEFF',
    stage: 0,
  },
  published: {
    label: 'Open',
    icon: 'radio-button-on',
    foreground: READABLE_BLUE,
    background: '#EAF3FF',
    stage: 1,
  },
  booking_closed: {
    label: 'Booking Closed',
    icon: 'lock-closed-outline',
    foreground: READABLE_AMBER,
    background: '#FFF3D9',
    stage: 1,
  },
  in_progress: {
    label: 'Live',
    icon: 'pulse-outline',
    foreground: READABLE_SAGE,
    background: '#E7F7EE',
    stage: 2,
  },
  completing: {
    label: 'Finalizing',
    icon: 'sync-outline',
    foreground: READABLE_PURPLE,
    background: '#F1EEFF',
    stage: 3,
  },
  completed: {
    label: 'Completed',
    icon: 'checkmark-circle-outline',
    foreground: READABLE_SAGE,
    background: '#E7F7EE',
    stage: 3,
  },
  cancelled: {
    label: 'Cancelled',
    icon: 'close-circle-outline',
    foreground: READABLE_RED,
    background: '#FFE9E7',
    stage: 3,
  },
};

export function educationalActivityStatusPresentation(status: EducationalActivityStatus) {
  return STATUS_PRESENTATION[status] || STATUS_PRESENTATION.draft;
}

export function educationalManagementFilterMatches(
  filter: EducationalManagementFilter,
  status: EducationalActivityStatus,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'drafts') return status === 'draft';
  if (filter === 'completed') return status === 'completed' || status === 'cancelled';
  return ['published', 'booking_closed', 'in_progress', 'completing'].includes(status);
}

export function EducationalManagementHero({
  canCreate,
  onCreate,
}: {
  canCreate: boolean;
  onCreate: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <LinearGradient
      colors={['#071C38', '#0B2C58', '#4C46A9']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={managementStyles.hero}
    >
      <View pointerEvents="none" style={managementStyles.heroOrbLarge} />
      <View pointerEvents="none" style={managementStyles.heroOrbSmall} />
      <View style={managementStyles.heroHeaderRow}>
        <View style={managementStyles.heroCopy}>
          <Text style={managementStyles.heroKicker}>LEARNING OPERATIONS</Text>
          <Text style={managementStyles.heroTitle}>Educational Activities</Text>
          <Text style={managementStyles.heroSubtitle}>
            Create, run and monitor learning experiences from planning through completion.
          </Text>
        </View>
        <View style={managementStyles.heroMark}>
          <Ionicons name="school-outline" size={26} color={colors.white} />
        </View>
      </View>

      <EducationalWorkflowGraphic stage={-1} />

      {canCreate && (
        <TouchableOpacity
          style={managementStyles.heroCreate}
          onPress={onCreate}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel="Create educational activity"
        >
          <View style={managementStyles.heroCreateIcon}>
            <Ionicons name="add" size={20} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={managementStyles.heroCreateTitle}>Create Activity</Text>
            <Text style={managementStyles.heroCreateSubtitle}>Plan a new learning activity</Text>
          </View>
          <Ionicons name="arrow-forward" size={18} color={colors.white} />
        </TouchableOpacity>
      )}
    </LinearGradient>
  );
}

export function EducationalWorkflowGraphic({ stage }: { stage: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const nodes: Array<{ label: string; icon: keyof typeof Ionicons.glyphMap }> = [
    { label: 'Plan', icon: 'document-text-outline' },
    { label: 'Sessions', icon: 'calendar-outline' },
    { label: 'Attendance', icon: 'scan-outline' },
    { label: 'Report', icon: 'ribbon-outline' },
  ];

  return (
    <View style={managementStyles.workflow} accessibilityLabel="Activity progress">
      {nodes.map((node, index) => {
        const reached = stage < 0 || index <= stage;
        const current = stage >= 0 && index === stage;
        return (
          <React.Fragment key={node.label}>
            <View style={managementStyles.workflowNodeWrap}>
              <View style={[
                managementStyles.workflowNode,
                reached && managementStyles.workflowNodeReached,
                current && managementStyles.workflowNodeCurrent,
              ]}>
                <Ionicons
                  name={node.icon}
                  size={17}
                  color={reached ? colors.white : 'rgba(255,255,255,0.55)'}
                />
              </View>
              <Text style={[
                managementStyles.workflowLabel,
                reached && managementStyles.workflowLabelReached,
              ]}>
                {node.label}
              </Text>
            </View>
            {index < nodes.length - 1 && (
              <View style={[managementStyles.workflowConnector, reached && managementStyles.workflowConnectorReached]} />
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

export function EducationalManagementFilters({
  active,
  onChange,
}: {
  active: EducationalManagementFilter;
  onChange: (filter: EducationalManagementFilter) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const filters: Array<{ key: EducationalManagementFilter; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'drafts', label: 'Drafts' },
    { key: 'active', label: 'Active' },
    { key: 'completed', label: 'Closed' },
  ];

  return (
    <View style={managementStyles.filters} accessibilityRole="tablist">
      {filters.map((filter) => {
        const selected = active === filter.key;
        return (
          <TouchableOpacity
            key={filter.key}
            style={[managementStyles.filter, selected && managementStyles.filterSelected]}
            onPress={() => onChange(filter.key)}
            activeOpacity={0.86}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${filter.label} educational activities`}
          >
            <Text style={[managementStyles.filterText, selected && managementStyles.filterTextSelected]}>
              {filter.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function EducationalManagementActivityCard({
  activity,
  onPress,
  onEditDraft,
  onDeleteDraft,
  draftActionsEnabled = true,
  style,
}: {
  activity: EducationalActivity;
  onPress: () => void;
  onEditDraft?: () => void;
  onDeleteDraft?: () => void;
  draftActionsEnabled?: boolean;
  style?: ViewStyle;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const status = educationalActivityStatusPresentation(activity.status);
  const typeLabel = activity.activityType === 'mandatory' ? 'Mandatory' : 'Optional';
  const deliveryLabel = activity.deliveryMode === 'online'
    ? 'Online'
    : activity.deliveryMode === 'blended'
      ? 'Blended'
      : 'Physical';
  const period = activity.startDateKey === activity.endDateKey
    ? formatDateKey(activity.startDateKey)
    : `${formatDateKey(activity.startDateKey)} – ${formatDateKey(activity.endDateKey)}`;
  const primaryCount = activity.registeredEmployeeCount != null
    ? Math.max(Number(activity.registeredEmployeeCount || 0), 0)
    : activity.audienceSnapshotCount != null
      ? Math.max(Number(activity.audienceSnapshotCount || 0), 0)
      : null;
  const primaryCountLabel = activity.registeredEmployeeCount != null ? 'Registered' : 'Audience';
  const capacity = activity.capacity != null ? Math.max(Number(activity.capacity || 0), 0) : null;
  const showDraftMenu = activity.status === 'draft' && !!onEditDraft && !!onDeleteDraft;

  return (
    <TouchableOpacity
      style={[managementStyles.activityCard, style]}
      onPress={() => {
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        onPress();
      }}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${activity.title}. ${status.label}. Manage activity.`}
    >
      <View style={managementStyles.activityTopRow}>
        <View style={[
          managementStyles.typeBadge,
          activity.activityType === 'mandatory' ? managementStyles.typeBadgeMandatory : managementStyles.typeBadgeOptional,
        ]}>
          <Ionicons
            name={activity.activityType === 'mandatory' ? 'alert-circle-outline' : 'sparkles-outline'}
            size={13}
            color={activity.activityType === 'mandatory' ? appearanceColor('#B94E43', 'danger') : appearanceColor(READABLE_SAGE, 'success')}
          />
          <Text style={[
            managementStyles.typeBadgeText,
            { color: activity.activityType === 'mandatory' ? appearanceColor('#B94E43', 'danger') : appearanceColor(READABLE_SAGE, 'success') },
          ]}>
            {typeLabel}
          </Text>
        </View>
        <View style={managementStyles.activityTopActions}>
          <EducationalStatusPill status={activity.status} />
          {showDraftMenu && (
            <TouchableOpacity
              style={managementStyles.activityMenuButton}
              onPress={(event) => {
                event.stopPropagation?.();
                if (draftActionsEnabled) setMenuOpen((current) => !current);
              }}
              activeOpacity={0.82}
              disabled={!draftActionsEnabled}
              hitSlop={{ top: 4, right: 4, bottom: 4, left: 4 }}
              accessibilityRole="button"
              accessibilityLabel={`More actions for ${activity.title}`}
              accessibilityState={{ disabled: !draftActionsEnabled, expanded: menuOpen }}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={appearanceColor(READABLE_PURPLE, 'violet')} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {menuOpen && showDraftMenu && (
        <View style={managementStyles.activityMenu}>
          <TouchableOpacity
            style={managementStyles.activityMenuItem}
            onPress={(event) => {
              event.stopPropagation?.();
              setMenuOpen(false);
              onEditDraft?.();
            }}
            activeOpacity={0.82}
            accessibilityRole="button"
          >
            <Ionicons name="create-outline" size={18} color={appearanceColor(colors.text, 'text')} />
            <Text style={managementStyles.activityMenuItemText}>Edit Draft</Text>
          </TouchableOpacity>
          <View style={managementStyles.activityMenuDivider} />
          <TouchableOpacity
            style={managementStyles.activityMenuItem}
            onPress={(event) => {
              event.stopPropagation?.();
              setMenuOpen(false);
              onDeleteDraft?.();
            }}
            activeOpacity={0.82}
            accessibilityRole="button"
          >
            <Ionicons name="trash-outline" size={18} color={appearanceColor(READABLE_RED, 'danger')} />
            <Text style={[managementStyles.activityMenuItemText, managementStyles.activityMenuDeleteText]}>Delete Draft</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={managementStyles.activityTitle} numberOfLines={3}>{activity.title}</Text>
      {!!activity.classification && (
        <Text style={managementStyles.activityClassification} numberOfLines={1}>{activity.classification}</Text>
      )}

      <View style={managementStyles.activityMetaStack}>
        <ManagementMeta icon="calendar-outline" text={period || 'Schedule pending'} />
        <ManagementMeta
          icon={activity.deliveryMode === 'online' ? 'videocam-outline' : 'location-outline'}
          text={activity.deliveryMode === 'online' ? 'Online' : activity.location || deliveryLabel}
        />
      </View>

      <View style={managementStyles.activityStats}>
        <ManagementStat value={activity.sessionCount || 0} label="Sessions" />
        {primaryCount != null && <ManagementStat value={primaryCount} label={primaryCountLabel} />}
        {capacity != null && <ManagementStat value={capacity} label="Per Session" />}
      </View>

      <View style={managementStyles.activityActionRow}>
        <Text style={managementStyles.activityAction}>Manage Activity</Text>
        <View style={managementStyles.activityActionIcon}>
          <Ionicons name="arrow-forward" size={17} color={appearanceColor(colors.purple, 'violet')} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function EducationalStatusPill({ status }: { status: EducationalActivityStatus }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const presentation = educationalActivityStatusPresentation(status);
  return (
    <View style={[managementStyles.statusPill, { backgroundColor: presentation.background }]}>
      <Ionicons name={presentation.icon} size={13} color={presentation.foreground} />
      <Text style={[managementStyles.statusPillText, { color: presentation.foreground }]}>
        {presentation.label}
      </Text>
    </View>
  );
}

export function EducationalManagementEmpty({
  title,
  detail,
  action,
  onAction,
}: {
  title: string;
  detail: string;
  action?: string;
  onAction?: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={managementStyles.emptyCard}>
      <View style={managementStyles.emptyGraphic}>
        <View style={managementStyles.emptyDocument}>
          <Ionicons name="school-outline" size={27} color={appearanceColor(colors.purple, 'violet')} />
        </View>
        <View style={managementStyles.emptyLine} />
        <View style={managementStyles.emptyNode}>
          <Ionicons name="checkmark" size={15} color={colors.white} />
        </View>
      </View>
      <Text style={managementStyles.emptyTitle}>{title}</Text>
      <Text style={managementStyles.emptyDetail}>{detail}</Text>
      {!!action && !!onAction && (
        <TouchableOpacity
          style={managementStyles.emptyAction}
          onPress={onAction}
          activeOpacity={0.88}
          accessibilityRole="button"
        >
          <Ionicons name="add" size={18} color={colors.white} />
          <Text style={managementStyles.emptyActionText}>{action}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EducationalActivityCommandHero({
  activity,
  sessions,
  audienceCount,
  registeredCount,
}: {
  activity: EducationalActivity;
  sessions: EducationalSession[];
  audienceCount?: number;
  registeredCount?: number;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const status = educationalActivityStatusPresentation(activity.status);
  const period = activity.startDateKey === activity.endDateKey
    ? formatDateKey(activity.startDateKey)
    : `${formatDateKey(activity.startDateKey)} – ${formatDateKey(activity.endDateKey)}`;
  const nextSession = sessions.find((session) => !['completed', 'cancelled'].includes(session.status)) || sessions[0];

  return (
    <LinearGradient
      colors={['#071C38', '#0B2C58', '#383C91']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={managementStyles.commandHero}
    >
      <View pointerEvents="none" style={managementStyles.commandOrb} />
      <View style={managementStyles.commandHeader}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={managementStyles.commandBadgeRow}>
            <View style={managementStyles.commandTypeBadge}>
              <Text style={managementStyles.commandTypeText}>
                {activity.activityType === 'mandatory' ? 'MANDATORY' : 'OPTIONAL'}
              </Text>
            </View>
            <View style={[managementStyles.commandStatus, { backgroundColor: status.background }]}>
              <Ionicons name={status.icon} size={13} color={status.foreground} />
              <Text style={[managementStyles.commandStatusText, { color: status.foreground }]}>{status.label}</Text>
            </View>
          </View>
          <Text style={managementStyles.commandTitle}>{activity.title}</Text>
          <View style={managementStyles.commandMetaRow}>
            <ManagementMeta light icon="calendar-outline" text={period || 'Schedule pending'} />
            <ManagementMeta
              light
              icon={activity.deliveryMode === 'online' ? 'videocam-outline' : 'location-outline'}
              text={activity.deliveryMode === 'online' ? 'Online' : activity.location || 'Location pending'}
            />
          </View>
        </View>
        <View style={managementStyles.commandMark}>
          <Ionicons name="school-outline" size={25} color={colors.white} />
        </View>
      </View>

      <EducationalWorkflowGraphic stage={status.stage} />

      <View style={managementStyles.commandStats}>
        <CommandStat value={sessions.length || activity.sessionCount || 0} label="Sessions" />
        {registeredCount != null && <CommandStat value={Math.max(registeredCount, 0)} label="Registered" />}
        {audienceCount != null && audienceCount > 0 && <CommandStat value={Math.max(audienceCount, 0)} label="Audience" />}
        {!!nextSession && (
          <CommandStat
            value={nextSession.attendanceCount || 0}
            label="Attendance"
          />
        )}
      </View>
    </LinearGradient>
  );
}

export function EducationalEditorJourney({
  mode,
  generatedSessionCount,
  activeStep = 0,
}: {
  mode: 'build' | 'review' | 'published';
  generatedSessionCount: number;
  activeStep?: number;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  const steps = ['Activity', 'People', 'Schedule', 'Audience', 'Policies', 'Review'];
  const activeIndex = mode === 'published'
    ? steps.length - 1
    : Math.min(Math.max(activeStep, 0), steps.length - 1);

  return (
    <View style={managementStyles.editorJourneyCard}>
      <View style={managementStyles.editorJourneyHeader}>
        <View style={managementStyles.editorJourneyIcon}>
          <Ionicons name={mode === 'published' ? 'shield-checkmark-outline' : 'create-outline'} size={22} color={appearanceColor(colors.purple, 'violet')} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={managementStyles.editorJourneyKicker}>
            {mode === 'published' ? 'PUBLISHED ACTIVITY' : mode === 'review' ? 'FINAL REVIEW' : `STEP ${activeIndex + 1} OF ${steps.length}`}
          </Text>
          <Text style={managementStyles.editorJourneyTitle}>
            {mode === 'published' ? 'Activity settings' : mode === 'review' ? 'Ready to review' : steps[activeIndex]}
          </Text>
          <Text style={managementStyles.editorJourneySubtitle}>
            {generatedSessionCount > 0
              ? `${generatedSessionCount} session${generatedSessionCount === 1 ? '' : 's'} generated from the current schedule.`
              : 'Move through each step and validate it before continuing.'}
          </Text>
        </View>
      </View>
      <View style={managementStyles.editorSteps}>
        {steps.map((step, index) => {
          const done = mode === 'published' || index < activeIndex;
          const current = index === activeIndex;
          return (
            <React.Fragment key={step}>
              <View style={managementStyles.editorStep}>
                <View style={[
                  managementStyles.editorStepDot,
                  current && managementStyles.editorStepDotActive,
                  done && managementStyles.editorStepDotDone,
                ]}>
                  {done
                    ? <Ionicons name="checkmark" size={13} color={colors.white} />
                    : <Text style={[
                      managementStyles.editorStepNumber,
                      current && managementStyles.editorStepNumberActive,
                    ]}>{index + 1}</Text>}
                </View>
                <Text style={[
                  managementStyles.editorStepLabel,
                  current && managementStyles.editorStepLabelActive,
                ]}>{step}</Text>
              </View>
              {index < steps.length - 1 && <View style={[managementStyles.editorStepLine, done && managementStyles.editorStepLineDone]} />}
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );
}

export function EducationalFormSectionHeader({
  icon,
  kicker,
  title,
  detail,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  kicker: string;
  title: string;
  detail?: string;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={managementStyles.formSectionHeader}>
      <View style={managementStyles.formSectionIcon}>
        <Ionicons name={icon} size={20} color={appearanceColor(colors.purple, 'violet')} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={managementStyles.formSectionKicker}>{kicker}</Text>
        <Text style={managementStyles.formSectionTitle}>{title}</Text>
        {!!detail && <Text style={managementStyles.formSectionDetail}>{detail}</Text>}
      </View>
    </View>
  );
}

export function EducationalOverviewPanel({
  title,
  subtitle,
  icon,
  children,
  style,
}: {
  title: string;
  subtitle?: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={[managementStyles.overviewPanel, style]}>
      <View style={managementStyles.overviewPanelHeader}>
        <View style={managementStyles.overviewPanelIcon}>
          <Ionicons name={icon} size={19} color={appearanceColor(colors.purple, 'violet')} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={managementStyles.overviewPanelTitle}>{title}</Text>
          {!!subtitle && <Text style={managementStyles.overviewPanelSubtitle}>{subtitle}</Text>}
        </View>
      </View>
      {children}
    </View>
  );
}

function ManagementMeta({
  icon,
  text,
  light = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  light?: boolean;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={managementStyles.metaItem}>
      <Ionicons name={icon} size={15} color={light ? 'rgba(255,255,255,0.78)' : appearanceColor(READABLE_MUTED, 'secondary')} />
      <Text style={[managementStyles.metaText, light && managementStyles.metaTextLight]} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

function ManagementStat({ value, label }: { value: number | string; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={managementStyles.statCell}>
      <Text style={managementStyles.statValue}>{value}</Text>
      <Text style={managementStyles.statLabel}>{label}</Text>
    </View>
  );
}

function CommandStat({ value, label }: { value: number | string; label: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationManagement);
  const managementStyles = appearance.styles;
  return (
    <View style={managementStyles.commandStat}>
      <Text style={managementStyles.commandStatValue}>{value}</Text>
      <Text style={managementStyles.commandStatLabel}>{label}</Text>
    </View>
  );
}

function formatDateKey(value: string): string {
  const clean = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const parsed = new Date(`${clean}T12:00:00`);
  if (!Number.isFinite(parsed.getTime())) return clean;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

export const baseReviewedStyles = StyleSheet.create({
  hero: {
    borderRadius: 28,
    overflow: 'hidden',
    padding: 20,
    marginBottom: 16,
    ...shadow.soft,
  },
  heroOrbLarge: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 999,
    right: -100,
    top: -145,
    backgroundColor: 'rgba(255,255,255,0.055)',
  },
  heroOrbSmall: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 999,
    left: -50,
    bottom: -60,
    backgroundColor: 'rgba(244,116,99,0.10)',
  },
  heroHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  heroCopy: { flex: 1, minWidth: 0 },
  heroKicker: { color: '#B9C9E1', fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  heroTitle: { color: colors.white, fontSize: 30, fontWeight: '900', lineHeight: 34, letterSpacing: -0.8, marginTop: 5 },
  heroSubtitle: { color: '#D8E2F0', fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 7, maxWidth: 620 },
  heroMark: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  heroCreate: { minHeight: 58, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 10, backgroundColor: 'rgba(244,116,99,0.98)', marginTop: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroCreateIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  heroCreateTitle: { color: colors.white, fontSize: 15, fontWeight: '900' },
  heroCreateSubtitle: { color: 'rgba(255,255,255,0.82)', fontSize: 12.5, fontWeight: '700', marginTop: 2 },

  workflow: { minHeight: 64, flexDirection: 'row', alignItems: 'flex-start', marginTop: 18 },
  workflowNodeWrap: { width: 62, alignItems: 'center' },
  workflowNode: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  workflowNodeReached: { backgroundColor: 'rgba(255,255,255,0.15)', borderColor: 'rgba(255,255,255,0.22)' },
  workflowNodeCurrent: { backgroundColor: 'rgba(244,116,99,0.88)', borderColor: 'rgba(255,255,255,0.30)' },
  workflowLabel: { color: 'rgba(255,255,255,0.53)', fontSize: 10.5, fontWeight: '800', marginTop: 6, textAlign: 'center' },
  workflowLabelReached: { color: 'rgba(255,255,255,0.86)' },
  workflowConnector: { flex: 1, height: 1.5, marginTop: 19, backgroundColor: 'rgba(255,255,255,0.11)' },
  workflowConnectorReached: { backgroundColor: 'rgba(255,255,255,0.33)' },

  filters: { flexDirection: 'row', gap: 5, padding: 5, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 18, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 14 },
  filter: { flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  filterSelected: { backgroundColor: colors.navy },
  filterText: { color: READABLE_MUTED, fontSize: 12.5, fontWeight: '900' },
  filterTextSelected: { color: colors.white },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'stretch' },
  activityCard: { position: 'relative', overflow: 'hidden', backgroundColor: colors.white, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(16,33,61,0.09)', padding: 15, ...shadow.soft },
  activityTopRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9 },
  activityTopActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  typeBadge: { minHeight: 28, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderWidth: 1 },
  typeBadgeMandatory: { backgroundColor: '#FFF1EE', borderColor: '#FFDAD4' },
  typeBadgeOptional: { backgroundColor: '#EDF8F2', borderColor: '#D5EEDF' },
  typeBadgeText: { fontSize: 10.5, fontWeight: '900' },
  statusPill: { minHeight: 28, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9 },
  statusPillText: { fontSize: 10.5, fontWeight: '900' },
  activityMenuButton: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F0FF', borderWidth: 1, borderColor: '#E4DEFF' },
  activityMenu: { position: 'absolute', zIndex: 20, elevation: 12, right: 15, top: 58, width: 174, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.white, borderWidth: 1, borderColor: 'rgba(16,33,61,0.10)', ...shadow.soft },
  activityMenuItem: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13 },
  activityMenuItemText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  activityMenuDeleteText: { color: READABLE_RED },
  activityMenuDivider: { height: 1, backgroundColor: 'rgba(16,33,61,0.07)' },
  activityTitle: { color: colors.text, fontSize: 18, fontWeight: '900', lineHeight: 23, letterSpacing: -0.35, marginTop: 10 },
  activityClassification: { color: READABLE_MUTED, fontSize: 12.5, fontWeight: '800', marginTop: 3 },
  activityMetaStack: { gap: 6, marginTop: 10 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 },
  metaText: { flexShrink: 1, color: READABLE_MUTED, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  metaTextLight: { color: 'rgba(255,255,255,0.82)' },
  activityStats: { flexDirection: 'row', borderRadius: 16, overflow: 'hidden', backgroundColor: '#F8F9FC', marginTop: 11, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' },
  statCell: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '900' },
  statLabel: { color: READABLE_MUTED, fontSize: 10.5, fontWeight: '800', marginTop: 2, textAlign: 'center' },
  activityActionRow: { minHeight: 46, marginTop: 10, paddingTop: 9, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  activityAction: { color: colors.purple, fontSize: 13.5, fontWeight: '900' },
  activityActionIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF' },

  emptyCard: { minHeight: 260, borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', padding: 24, ...shadow.soft },
  emptyGraphic: { width: 150, height: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyDocument: { width: 56, height: 56, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF', borderWidth: 1, borderColor: '#DDD6FF' },
  emptyLine: { width: 42, height: 2, backgroundColor: '#C9CDE0' },
  emptyNode: { width: 34, height: 34, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: READABLE_SAGE },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  emptyDetail: { color: READABLE_MUTED, fontSize: 13.5, fontWeight: '700', lineHeight: 19, textAlign: 'center', marginTop: 6, maxWidth: 460 },
  emptyAction: { minHeight: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 17, backgroundColor: colors.coral, marginTop: 16 },
  emptyActionText: { color: colors.navy, fontSize: 14, fontWeight: '900' },

  commandHero: { borderRadius: 28, padding: 19, overflow: 'hidden', marginBottom: 14, ...shadow.soft },
  commandOrb: { position: 'absolute', width: 210, height: 210, borderRadius: 999, right: -85, top: -120, backgroundColor: 'rgba(255,255,255,0.06)' },
  commandHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 13 },
  commandBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, alignItems: 'center' },
  commandTypeBadge: { minHeight: 26, borderRadius: 999, justifyContent: 'center', paddingHorizontal: 9, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  commandTypeText: { color: '#E7EDF7', fontSize: 10, fontWeight: '900', letterSpacing: 0.65 },
  commandStatus: { minHeight: 26, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9 },
  commandStatusText: { fontSize: 10.5, fontWeight: '900' },
  commandTitle: { color: colors.white, fontSize: 26, fontWeight: '900', lineHeight: 31, letterSpacing: -0.7, marginTop: 10 },
  commandMetaRow: { gap: 7, marginTop: 11 },
  commandMark: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  commandStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  commandStat: { minWidth: 78, flexGrow: 1, minHeight: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  commandStatValue: { color: colors.white, fontSize: 20, fontWeight: '900' },
  commandStatLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 10.5, fontWeight: '800', marginTop: 3 },

  editorJourneyCard: { borderRadius: 26, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.lightBorder, padding: 16, marginBottom: 16, ...shadow.soft },
  editorJourneyHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  editorJourneyIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF' },
  editorJourneyKicker: { color: READABLE_PURPLE, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
  editorJourneyTitle: { color: colors.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.35, marginTop: 2 },
  editorJourneySubtitle: { color: READABLE_MUTED, fontSize: 12.5, fontWeight: '700', lineHeight: 17, marginTop: 3 },
  editorSteps: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 17 },
  editorStep: { width: 52, alignItems: 'center' },
  editorStepDot: { width: 30, height: 30, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F8', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  editorStepDotActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  editorStepDotDone: { backgroundColor: READABLE_SAGE, borderColor: READABLE_SAGE },
  editorStepNumber: { color: READABLE_MUTED, fontSize: 11, fontWeight: '900' },
  editorStepNumberActive: { color: colors.white },
  editorStepLabel: { color: READABLE_MUTED, fontSize: 9.5, fontWeight: '800', marginTop: 5, textAlign: 'center' },
  editorStepLabelActive: { color: colors.text },
  editorStepLine: { flex: 1, height: 1, marginTop: 15, backgroundColor: 'rgba(16,33,61,0.10)' },
  editorStepLineDone: { backgroundColor: '#B9D8C7' },

  formSectionHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 19, marginBottom: 12, paddingHorizontal: 2 },
  formSectionIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF' },
  formSectionKicker: { color: READABLE_PURPLE, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  formSectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', letterSpacing: -0.3, marginTop: 2 },
  formSectionDetail: { color: READABLE_MUTED, fontSize: 12.5, fontWeight: '700', lineHeight: 17, marginTop: 3 },

  overviewPanel: { backgroundColor: colors.white, borderRadius: 22, borderWidth: 1, borderColor: colors.lightBorder, padding: 16, marginBottom: 14, ...shadow.soft },
  overviewPanelHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 12 },
  overviewPanelIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0EDFF' },
  overviewPanelTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  overviewPanelSubtitle: { color: READABLE_MUTED, fontSize: 12, fontWeight: '700', marginTop: 2, lineHeight: 16 },
});

// Retain the existing external grid-layout API. Components above use their
// own reactive sheet; the only external consumer uses managementStyles.grid.
export const managementStyles = baseReviewedStyles;
