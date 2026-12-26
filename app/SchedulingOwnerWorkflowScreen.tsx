import Ionicons from './icons/DutySyncIonicons';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import SemanticTextInput from './components/SemanticTextInput';
import { formatLocalIsoDate } from './schedulingEngine/schedulingPeriodUtils';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import {
  addSchedulingAvailabilityBlock,
  addSchedulingException,
  addSchedulingPeriodOverride,
  analyzeSchedulingSnapshot,
  createSingleDayDemandRequirement,
  generateSchedulingDraft,
  hydrateProfilesFromStaffDirectoryIfEmpty,
  loadActiveSchedule,
  loadLatestSchedulingDraft,
  loadSchedulingWorkflowSnapshot,
  publishSchedulingDraft,
  rollbackActiveSchedule,
  saveSchedulingDemandPlan,
  saveSchedulingDraft,
  type SchedulingDraftRecord,
  type SchedulingOwnerActor,
  type SchedulingWorkflowMode,
  type SchedulingWorkflowSnapshot,
} from './schedulingOwnerWorkflowRuntime';
import { colors, shadow } from './theme';

const MODE_TITLES: Record<SchedulingWorkflowMode, { title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap }> = {
  availability: {
    title: 'Availability & Exceptions',
    subtitle: 'Leaves, unavailable dates, employee exceptions, code exceptions, and period rules.',
    icon: 'ticket-outline',
  },
  exceptions: {
    title: 'Employee / Code Exceptions',
    subtitle: 'Restrictions that affect specific staff, codes, or dates before scheduling.',
    icon: 'shield-checkmark-outline',
  },
  periodOverrides: {
    title: 'Period Rules',
    subtitle: 'Ramadan, holiday, and temporary scheduling rules.',
    icon: 'calendar-number-outline',
  },
  demand: {
    title: 'Plan Demand',
    subtitle: 'Coverage Need by date, shift, area, and code.',
    icon: 'bar-chart-outline',
  },
  analyzer: {
    title: 'Capacity & Feasibility Report',
    subtitle: 'Shortages, surplus, unavailable staff, missing data, and coverage risks.',
    icon: 'analytics-outline',
  },
  draftScheduler: {
    title: 'Generate Draft Schedule',
    subtitle: 'Create a deterministic draft from staff, demand, availability, and rules.',
    icon: 'calendar-outline',
  },
  reviewDraft: {
    title: 'Review Draft Schedule',
    subtitle: 'Review generated assignments, missing coverage, and workload.',
    icon: 'clipboard-outline',
  },
  publish: {
    title: 'Publish',
    subtitle: 'Versioned publish with typed confirmation and rollback snapshot.',
    icon: 'cloud-upload-outline',
  },
  activeSchedule: {
    title: 'Active Schedule',
    subtitle: 'Read the active version pointer and official assignments.',
    icon: 'eye-outline',
  },
  rollback: {
    title: 'Rollback',
    subtitle: 'Restore the previous active version with typed confirmation.',
    icon: 'return-up-back-outline',
  },
};

function todayIso() {
  return formatLocalIsoDate(new Date());
}

function actorFromUser(user: any): SchedulingOwnerActor {
  return {
    employeeId: user?.employeeId || user?.id || null,
    email: user?.email || null,
    fullName: user?.fullName || user?.employeeName || null,
  };
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={s.statCard}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

function BulletList({ title, items, tone = 'muted' }: { title: string; items: string[]; tone?: 'muted' | 'red' | 'amber' }) {
  const textStyle = tone === 'red' ? s.redText : tone === 'amber' ? s.amberText : s.mutedText;
  return (
    <PremiumCard style={s.card}>
      <Text style={s.sectionTitle}>{title}</Text>
      {items.length ? items.slice(0, 12).map((item) => (
        <Text key={item} style={textStyle}>- {item}</Text>
      )) : <Text style={s.mutedText}>None.</Text>}
    </PremiumCard>
  );
}

export default function SchedulingOwnerWorkflowScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const user = route?.params?.user || {};
  const mode = (route?.params?.mode || 'analyzer') as SchedulingWorkflowMode;
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');
  const actor = useMemo(() => actorFromUser(user), [user]);
  const meta = MODE_TITLES[mode] || MODE_TITLES.analyzer;

  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<SchedulingWorkflowSnapshot | null>(null);
  const [draft, setDraft] = useState<SchedulingDraftRecord | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const [periodId, setPeriodId] = useState(`period_${todayIso()}`);
  const [periodStart, setPeriodStart] = useState(todayIso());
  const [periodEnd, setPeriodEnd] = useState(todayIso());
  const [demandCode, setDemandCode] = useState('D1');
  const [demandCount, setDemandCount] = useState('1');
  const [employeeId, setEmployeeId] = useState('');
  const [reason, setReason] = useState('');
  const [exceptionCode, setExceptionCode] = useState('');
  const [publishText, setPublishText] = useState('');
  const [activePeriodId, setActivePeriodId] = useState('');
  const [activeResult, setActiveResult] = useState<any>(null);

  const analyzer = useMemo(() => snapshot ? analyzeSchedulingSnapshot(snapshot) : null, [snapshot]);

  async function refresh() {
    setLoading(true);
    setMessage(null);
    try {
      const next = await loadSchedulingWorkflowSnapshot(periodId);
      setSnapshot(next);
      setDraft(await loadLatestSchedulingDraft());
      if (next.demandPlan) {
        setPeriodId(next.demandPlan.periodId);
        setPeriodStart(next.demandPlan.periodStart);
        setPeriodEnd(next.demandPlan.periodEnd);
        setActivePeriodId((current) => current || next.demandPlan?.periodId || '');
      }
    } catch (error: any) {
      setMessage(error?.message || 'Could not load scheduling workflow data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, [mode]);

  async function runAction(action: () => Promise<string | void>, success: string) {
    setWorking(true);
    setMessage(null);
    try {
      const result = await action();
      setMessage(result ? `${success} ${result}` : success);
      await refresh();
    } catch (error: any) {
      Alert.alert('Scheduling', error?.message || 'Action failed.');
    } finally {
      setWorking(false);
    }
  }

  async function saveDemand() {
    const requirement = createSingleDayDemandRequirement(periodStart, demandCode, Number(demandCount));
    return saveSchedulingDemandPlan({
      periodId,
      periodStart,
      periodEnd,
      label: `Coverage Need ${periodStart} to ${periodEnd}`,
      requirements: [requirement],
    }, actor);
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.blockedWrap}>
          <PremiumCard style={s.blockedCard}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.red} />
            <Text style={s.blockedTitle}>Owner access only</Text>
            <Text style={s.blockedText}>Scheduling workflow tools are restricted to the Owner role.</Text>
            <TouchableOpacity style={s.primaryButton} activeOpacity={0.88} onPress={() => navigation.goBack()}>
              <Text style={s.primaryButtonText}>Back</Text>
            </TouchableOpacity>
          </PremiumCard>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        {...keyboardAwareScrollProps}
        contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 128, 160) }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader title={meta.title} subtitle={meta.subtitle} user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIcon}>
            <Ionicons name={meta.icon} size={24} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroTitle}>{meta.title}</Text>
            <Text style={s.heroText}>
              Owner-only production workflow. Drafts stay separate until you explicitly issue the schedule.
            </Text>
          </View>
        </PremiumCard>

        {message ? <Text style={s.messageText}>{message}</Text> : null}

        {loading ? (
          <PremiumCard style={s.loadingCard}>
            <ActivityIndicator color={colors.coral} />
            <Text style={s.mutedText}>Loading scheduling workflow...</Text>
          </PremiumCard>
        ) : (
          <>
            <View style={s.statsGrid}>
              <Stat label="Profiles" value={snapshot?.profiles.length || 0} />
              <Stat label="Coverage needs" value={snapshot?.demandPlan?.requirements.length || 0} />
              <Stat label="Blocks" value={snapshot?.availabilityBlocks.length || 0} />
              <Stat label="Exceptions" value={snapshot?.exceptions.length || 0} />
            </View>

            {mode === 'demand' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Coverage Need</Text>
                <TextInput value={periodId} onChangeText={setPeriodId} style={s.input} placeholder="Schedule period name" />
                <View style={s.row}>
                  <SemanticTextInput semanticType="date" value={periodStart} onChangeText={setPeriodStart} style={[s.input, s.flex]} />
                  <SemanticTextInput semanticType="date" value={periodEnd} onChangeText={setPeriodEnd} style={[s.input, s.flex]} />
                </View>
                <View style={s.row}>
                  <TextInput value={demandCode} onChangeText={setDemandCode} style={[s.input, s.flex]} placeholder="Shift code, e.g. D1" />
                  <SemanticTextInput semanticType="number" minimum={0} step={1} value={demandCount} onChangeText={setDemandCount} keyboardType="numeric" style={[s.input, s.flex]} placeholder="Required staff" />
                </View>
                <TouchableOpacity style={s.primaryButton} disabled={working} onPress={() => runAction(saveDemand, 'Coverage need saved:')}>
                  <Text style={s.primaryButtonText}>Save Coverage Need</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'availability' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Manual Unavailability</Text>
                <TextInput value={employeeId} onChangeText={setEmployeeId} style={s.input} placeholder="Employee ID" />
                <SemanticTextInput semanticType="date" value={periodStart} onChangeText={setPeriodStart} style={s.input} />
                <TextInput value={reason} onChangeText={setReason} style={s.input} placeholder="Reason" />
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working}
                  onPress={() => runAction(() => addSchedulingAvailabilityBlock({
                    employeeId,
                    date: periodStart,
                    status: 'blocked',
                    source: 'ownerManual',
                    reason: reason || 'Owner manual block',
                    severity: 'hardBlock',
                  }, actor), 'Availability block added:')}
                >
                  <Text style={s.primaryButtonText}>Add Hard Block</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'exceptions' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Exception</Text>
                <TextInput value={employeeId} onChangeText={setEmployeeId} style={s.input} placeholder="Employee ID optional" />
                <TextInput value={exceptionCode} onChangeText={setExceptionCode} style={s.input} placeholder="Code optional" />
                <SemanticTextInput semanticType="date" value={periodStart} onChangeText={setPeriodStart} style={s.input} />
                <SemanticTextInput semanticType="date" value={periodEnd} onChangeText={setPeriodEnd} style={s.input} />
                <TextInput value={reason} onChangeText={setReason} style={s.input} placeholder="Reason" />
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working}
                  onPress={() => runAction(() => addSchedulingException({
                    kind: employeeId ? 'employee' : 'code',
                    type: employeeId ? 'employee_code_block' : 'code_block',
                    employeeId: employeeId || null,
                    code: exceptionCode || null,
                    periodStart,
                    periodEnd,
                    severity: 'hardBlock',
                    reason: reason || 'Owner exception',
                  }, actor), 'Exception added:')}
                >
                  <Text style={s.primaryButtonText}>Add Exception</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'periodOverrides' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Ramadan / Period Override</Text>
                <TextInput value={periodId} onChangeText={setPeriodId} style={s.input} placeholder="Schedule period name" />
                <SemanticTextInput semanticType="date" value={periodStart} onChangeText={setPeriodStart} style={s.input} />
                <SemanticTextInput semanticType="date" value={periodEnd} onChangeText={setPeriodEnd} style={s.input} />
                <TextInput value={reason} onChangeText={setReason} style={s.input} placeholder="Notes" />
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working}
                  onPress={() => runAction(() => addSchedulingPeriodOverride({
                    periodId,
                    startDate: periodStart,
                    endDate: periodEnd,
                    type: 'Ramadan',
                    notes: reason || null,
                    rules: { unknownReligionPolicy: 'block' },
                  }, actor), 'Period override added:')}
                >
                  <Text style={s.primaryButtonText}>Add Ramadan Override</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'analyzer' ? (
              <>
                <PremiumCard style={s.card}>
                  <Text style={s.sectionTitle}>Feasibility Report</Text>
                  <Text style={analyzer?.canGenerateDraft ? s.readyText : s.redText}>
                    {analyzer?.canGenerateDraft ? 'Ready to generate draft schedule' : 'Not ready'}
                  </Text>
                  <TouchableOpacity
                    style={s.secondaryButton}
                    disabled={working}
                    onPress={() => runAction(async () => String(await hydrateProfilesFromStaffDirectoryIfEmpty(actor)), 'Staff prepared:')}
                  >
                    <Text style={s.secondaryButtonText}>Prepare Staff From Directory</Text>
                  </TouchableOpacity>
                </PremiumCard>
                <BulletList title="Owner Summary" items={analyzer?.ownerSummary || []} />
                <BulletList title="Blockers" items={analyzer?.blockers || []} tone="red" />
                <BulletList title="Warnings" items={analyzer?.warnings || []} tone="amber" />
                <BulletList title="Recommended Fixes" items={analyzer?.recommendedNextActions || []} />
              </>
            ) : null}

            {mode === 'draftScheduler' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Generate Draft Schedule</Text>
                <Text style={s.mutedText}>Draft generation applies prepared staff, coverage needs, availability, exceptions, period rules, and fairness by current load.</Text>
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working}
                  onPress={() => runAction(async () => {
                    const nextDraft = await generateSchedulingDraft(actor);
                    setDraft(nextDraft);
                    return nextDraft.draftId;
                  }, 'Draft generated:')}
                >
                  <Text style={s.primaryButtonText}>Generate Draft Schedule</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'reviewDraft' && draft ? (
              <>
                <PremiumCard style={s.card}>
                  <Text style={s.sectionTitle}>Review Draft Schedule</Text>
                  <Text style={s.mutedText}>Draft ID: {draft.draftId}</Text>
                  <Text style={s.mutedText}>Assignments: {draft.assignments.length}</Text>
                  <Text style={s.mutedText}>Missing coverage: {draft.missingCoverage.length}</Text>
                  {draft.missingCoverage.length ? (
                    <TouchableOpacity
                      style={s.secondaryButton}
                      onPress={() => setDraft({ ...draft, acknowledgements: Array.from(new Set([...draft.acknowledgements, 'missingCoverage'])) })}
                    >
                      <Text style={s.secondaryButtonText}>Acknowledge Missing Coverage</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={s.primaryButton} disabled={working} onPress={() => runAction(() => saveSchedulingDraft(draft, actor), 'Draft saved:')}>
                    <Text style={s.primaryButtonText}>Save Draft</Text>
                  </TouchableOpacity>
                </PremiumCard>
                <BulletList title="Conflicts" items={draft.conflicts} tone="red" />
                <BulletList title="Missing Coverage" items={draft.missingCoverage.map((item) => `${item.date} ${item.code}: missing ${item.missingCount}`)} tone="amber" />
              </>
            ) : mode === 'reviewDraft' ? (
              <BulletList title="Latest Draft" items={['No draft found. Generate a draft first.']} tone="amber" />
            ) : null}

            {mode === 'publish' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Publish Saved Draft</Text>
                <Text style={s.mutedText}>Latest draft: {draft?.draftId || 'Not available'}</Text>
                <TextInput value={publishText} onChangeText={setPublishText} style={s.input} placeholder="Type ISSUE SCHEDULE" />
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working || !draft}
                  onPress={() => draft && runAction(() => publishSchedulingDraft(draft.draftId, actor, publishText), 'Published version:')}
                >
                  <Text style={s.primaryButtonText}>Publish</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}

            {mode === 'activeSchedule' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Active Schedule</Text>
                <TextInput value={activePeriodId || periodId} onChangeText={setActivePeriodId} style={s.input} placeholder="Schedule period name" />
                <TouchableOpacity
                  style={s.primaryButton}
                  onPress={() => runAction(async () => {
                    const result = await loadActiveSchedule(activePeriodId || periodId);
                    setActiveResult(result);
                    return result.pointer?.activeVersionId || 'No active version';
                  }, 'Loaded active schedule:')}
                >
                  <Text style={s.primaryButtonText}>Load Active Schedule</Text>
                </TouchableOpacity>
                {activeResult?.version ? <Text style={s.mutedText}>Assignments: {activeResult.version.assignments?.length || 0}</Text> : null}
              </PremiumCard>
            ) : null}

            {mode === 'rollback' ? (
              <PremiumCard style={s.card}>
                <Text style={s.sectionTitle}>Rollback Active Schedule</Text>
                <TextInput value={activePeriodId || periodId} onChangeText={setActivePeriodId} style={s.input} placeholder="Schedule period name" />
                <TextInput value={publishText} onChangeText={setPublishText} style={s.input} placeholder="Type ROLLBACK SCHEDULE" />
                <TouchableOpacity
                  style={s.primaryButton}
                  disabled={working}
                  onPress={() => runAction(() => rollbackActiveSchedule(activePeriodId || periodId, actor, publishText), 'Rollback completed.')}
                >
                  <Text style={s.primaryButtonText}>Rollback</Text>
                </TouchableOpacity>
              </PremiumCard>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    padding: 16,
    backgroundColor: colors.navy,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  heroIcon: {
    width: 50,
    height: 50,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '900',
  },
  heroText: {
    color: 'rgba(255,255,255,0.76)',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginTop: 5,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 8,
  },
  statCard: {
    flexGrow: 1,
    minWidth: '45%',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    borderRadius: 18,
    padding: 14,
    ...shadow.soft,
  },
  statValue: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900',
  },
  statLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    marginTop: 4,
  },
  card: {
    padding: 16,
  },
  loadingCard: {
    alignItems: 'center',
    gap: 10,
    padding: 24,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 10,
  },
  input: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream2,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    paddingHorizontal: 13,
    marginBottom: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  flex: {
    flex: 1,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 18,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
  secondaryButton: {
    minHeight: 50,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 12,
  },
  secondaryButtonText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '900',
  },
  mutedText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginBottom: 5,
  },
  redText: {
    color: colors.red,
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 19,
    marginBottom: 5,
  },
  amberText: {
    color: colors.amber,
    fontSize: 13,
    fontWeight: '900',
    lineHeight: 19,
    marginBottom: 5,
  },
  readyText: {
    color: colors.sage,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: 8,
  },
  messageText: {
    color: colors.sage,
    fontSize: 13,
    fontWeight: '900',
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  blockedWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 18,
  },
  blockedCard: {
    alignItems: 'center',
    padding: 22,
  },
  blockedTitle: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '900',
    marginTop: 10,
  },
  blockedText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 16,
  },
});
