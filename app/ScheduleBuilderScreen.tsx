import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import {
  buildScheduleBuilderModel,
  generateScheduleBuilderDraft,
  loadScheduleBuilderData,
  publishScheduleBuilderDraft,
  rollbackScheduleBuilderPeriod,
  runScheduleBuilderCapacity,
  saveScheduleBuilderDraft,
  syncScheduleBuilderStaff,
  type ScheduleBuilderData,
} from './scheduleBuilderService';
import {
  formatLocalIsoDate,
  type SchedulingCapacityReport,
  type SchedulingDraftGenerationResult,
  type SchedulingFeasibilityReport,
} from './schedulingEngine';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { colors, shadow } from './theme';

function actorFromUser(user: any) {
  return {
    employeeId: user?.employeeId || user?.id || null,
    email: user?.email || null,
    fullName: user?.fullName || user?.employeeName || null,
  };
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function Metric({ label, value, tone = 'navy' }: { label: string; value: string | number; tone?: 'navy' | 'red' | 'sage' | 'amber' }) {
  const color = tone === 'red' ? colors.red : tone === 'sage' ? colors.sage : tone === 'amber' ? colors.amber : colors.navy;
  return (
    <View style={s.metric}>
      <Text style={[s.metricValue, { color }]}>{value}</Text>
      <Text style={s.metricLabel}>{label}</Text>
    </View>
  );
}

function Section({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
}) {
  return (
    <PremiumCard style={s.sectionCard}>
      <View style={s.sectionHeader}>
        <View style={s.sectionIcon}>
          <Ionicons name={icon} size={19} color={colors.coral} />
        </View>
        <View style={s.sectionCopy}>
          <Text style={s.sectionTitle}>{title}</Text>
          {!!subtitle && <Text style={s.sectionSubtitle}>{subtitle}</Text>}
        </View>
      </View>
      {children}
    </PremiumCard>
  );
}

function ActionButton({ label, onPress, disabled, loading }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean }) {
  return (
    <TouchableOpacity style={[s.primaryButton, disabled && s.disabledButton]} activeOpacity={0.88} disabled={disabled || loading} onPress={onPress}>
      {loading ? <ActivityIndicator size="small" color="#fff" /> : null}
      <Text style={s.primaryButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ScheduleBuilderScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const isOwner = roleKey(user?.role) === 'owner';
  const allowed = canOwnerPreviewSchedulingEngine(isOwner);
  const actor = useMemo(() => actorFromUser(user), [user]);
  const [startDate, setStartDate] = useState(formatLocalIsoDate(new Date()));
  const [endDate, setEndDate] = useState(formatLocalIsoDate(addDays(new Date(), 41)));
  const [data, setData] = useState<ScheduleBuilderData | null>(null);
  const [capacity, setCapacity] = useState<SchedulingCapacityReport | null>(null);
  const [feasibility, setFeasibility] = useState<SchedulingFeasibilityReport | null>(null);
  const [draft, setDraft] = useState<SchedulingDraftGenerationResult | null>(null);
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null);
  const [publishText, setPublishText] = useState('');
  const [rollbackText, setRollbackText] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const model = buildScheduleBuilderModel({
    startDate,
    endDate,
    data,
    capacity,
    feasibility,
    draft,
    draftSaved: Boolean(savedDraftId),
  });

  async function run(label: string, task: () => Promise<void>) {
    setWorking(true);
    setMessage(null);
    try {
      await task();
      setMessage(label);
    } catch (error: any) {
      Alert.alert('Schedule Builder', error?.message || 'Action failed.');
    } finally {
      setWorking(false);
    }
  }

  async function usePeriod() {
    await run('Period loaded.', async () => {
      const next = await loadScheduleBuilderData(startDate, endDate);
      setData(next);
      setCapacity(null);
      setFeasibility(null);
      setDraft(null);
      setSavedDraftId(null);
    });
  }

  async function syncStaff() {
    await run('Staff prepared from Staff Directory.', async () => {
      await syncScheduleBuilderStaff(actor);
      const next = await loadScheduleBuilderData(startDate, endDate);
      setData(next);
    });
  }

  async function runCapacity() {
    if (!data) return usePeriod();
    await run('Capacity report ready.', async () => {
      const result = runScheduleBuilderCapacity(data);
      setCapacity(result.capacity);
      setFeasibility(result.feasibility);
      setDraft(null);
      setSavedDraftId(null);
    });
  }

  async function generateDraft() {
    if (!data || !capacity) return;
    await run('Draft schedule generated.', async () => {
      setDraft(generateScheduleBuilderDraft(data, capacity));
      setSavedDraftId(null);
    });
  }

  async function saveDraft() {
    if (!draft) return;
    await run('Draft saved.', async () => {
      setSavedDraftId(await saveScheduleBuilderDraft({ startDate, endDate, draft, actor }));
    });
  }

  async function publishDraft() {
    if (!savedDraftId) return;
    await run('Schedule published.', async () => {
      await publishScheduleBuilderDraft(savedDraftId, actor, publishText);
    });
  }

  async function rollbackPeriod() {
    await run('Rollback completed.', async () => {
      await rollbackScheduleBuilderPeriod(`period_${startDate}_${endDate}`, actor, rollbackText);
    });
  }

  function executePrimaryAction() {
    if (model.primaryAction === 'use_period') return usePeriod();
    if (model.primaryAction === 'sync_staff') return syncStaff();
    if (model.primaryAction === 'prepare_staff') return navigation.navigate('SchedulingEmployeeProfilesReadiness', { user });
    if (model.primaryAction === 'plan_demand') return navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'demand' });
    if (model.primaryAction === 'review_availability') return navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'availability' });
    if (model.primaryAction === 'run_capacity') return runCapacity();
    if (model.primaryAction === 'fix_blockers') return navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'analyzer' });
    if (model.primaryAction === 'generate_draft') return generateDraft();
    if (model.primaryAction === 'save_draft') return saveDraft();
    if (model.primaryAction === 'publish_schedule') return publishDraft();
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.blockedWrap}>
          <PremiumCard style={s.blockedCard}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.red} />
            <Text style={s.blockedTitle}>Owner access only</Text>
            <Text style={s.blockedText}>Schedule Builder is restricted to the Owner role.</Text>
            <ActionButton label="Back" onPress={() => navigation.goBack()} />
          </PremiumCard>
        </View>
      </SafeAreaView>
    );
  }

  const topIssues = capacity?.slots
    .filter((slot) => slot.status !== 'OK' && slot.status !== 'SURPLUS')
    .slice(0, 10) || [];
  const draftRows = draft?.assignments.slice(0, 12) || [];

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 120, 150) }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <AppHeader title="Schedule Builder" subtitle="Build a real staff schedule from staff, demand, availability, and rules." user={user} />

        <PremiumCard style={s.heroCard}>
          <Text style={s.heroEyebrow}>Next action</Text>
          <Text style={s.heroTitle}>{model.primaryActionLabel}</Text>
          <Text style={s.heroText}>
            {model.periodValid ? `${startDate} to ${endDate}` : model.periodIssues[0] || 'Choose a valid schedule period.'}
          </Text>
          <ActionButton label={model.primaryActionLabel} onPress={executePrimaryAction} loading={working} />
          {!!message && <Text style={s.messageText}>{message}</Text>}
        </PremiumCard>

        <Section title="Schedule Period" subtitle="Choose the dates this draft schedule covers." icon="calendar-outline">
          <View style={s.row}>
            <TextInput value={startDate} onChangeText={setStartDate} style={[s.input, s.flex]} placeholder="Start Date YYYY-MM-DD" />
            <TextInput value={endDate} onChangeText={setEndDate} style={[s.input, s.flex]} placeholder="End Date YYYY-MM-DD" />
          </View>
          {model.periodIssues.map((issue) => <Text key={issue} style={s.redText}>{issue}</Text>)}
          <ActionButton label="Use Period" onPress={usePeriod} loading={working} />
        </Section>

        <Section title="Staff" subtitle="Staff Directory is the identity source. Scheduling Profiles hold scheduling decisions." icon="people-outline">
          <View style={s.metricGrid}>
            <Metric label="Total" value={model.staff.totalProfiles} />
            <Metric label="Ready" value={model.staff.readyProfiles} tone="sage" />
            <Metric label="Missing Team" value={model.staff.missingAssignedTeam} tone={model.staff.missingAssignedTeam ? 'red' : 'sage'} />
            <Metric label="Unknown Ramadan" value={model.staff.unknownRamadanCategory} tone={model.staff.unknownRamadanCategory ? 'amber' : 'sage'} />
          </View>
          <View style={s.actionRow}>
            <TouchableOpacity style={s.smallButton} onPress={syncStaff}><Text style={s.smallButtonText}>Sync Staff from Directory</Text></TouchableOpacity>
            <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingEmployeeProfilesReadiness', { user })}><Text style={s.smallButtonText}>Fix Staff Issues</Text></TouchableOpacity>
          </View>
        </Section>

        <Section title="Coverage Need" subtitle="Needs by area, date, shift, code, and required staff count." icon="bar-chart-outline">
          <View style={s.metricGrid}>
            <Metric label="Demand slots" value={model.demand.demandSlots} />
            <Metric label="Areas" value={model.demand.areasCovered} />
            <Metric label="Shifts" value={model.demand.shiftsCovered} />
            <Metric label="Invalid" value={model.demand.missingOrInvalidCount} tone={model.demand.missingOrInvalidCount ? 'red' : 'sage'} />
          </View>
          <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'demand' })}>
            <Text style={s.smallButtonText}>Add / Review Coverage Need</Text>
          </TouchableOpacity>
        </Section>

        <Section title="Availability & Exceptions" subtitle="Leave, unavailable staff, employee exceptions, code exceptions, and Ramadan rules." icon="shield-checkmark-outline">
          <View style={s.metricGrid}>
            <Metric label="Unavailable" value={model.availability.unavailableStaff} />
            <Metric label="Employee Exceptions" value={model.availability.employeeExceptions} />
            <Metric label="Code Exceptions" value={model.availability.codeExceptions} />
            <Metric label="Period Rules" value={model.availability.periodOverrides} />
          </View>
          <Text style={s.mutedText}>No availability records found is OK if no one is on leave.</Text>
          <View style={s.actionRow}>
            <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'availability' })}><Text style={s.smallButtonText}>Review Availability</Text></TouchableOpacity>
            <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'exceptions' })}><Text style={s.smallButtonText}>Review Exceptions</Text></TouchableOpacity>
            <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingOwnerWorkflow', { user, mode: 'periodOverrides' })}><Text style={s.smallButtonText}>Review Ramadan Rules</Text></TouchableOpacity>
          </View>
        </Section>

        <Section title="Capacity Report" subtitle="Remaining available workforce, shortages, surplus, and blocked demand." icon="analytics-outline">
          <ActionButton label="Run Capacity Report" onPress={runCapacity} disabled={!data} loading={working} />
          {capacity ? (
            <>
              <View style={s.metricGrid}>
                <Metric label="Demand slots" value={capacity.slots.length} />
                <Metric label="OK" value={capacity.okSlots} tone="sage" />
                <Metric label="Short" value={capacity.shortSlots} tone={capacity.shortSlots ? 'red' : 'sage'} />
                <Metric label="Blocked" value={capacity.blockedSlots} tone={capacity.blockedSlots ? 'red' : 'sage'} />
                <Metric label="Shortage" value={capacity.totalShortageCount} tone={capacity.totalShortageCount ? 'red' : 'sage'} />
                <Metric label="Missing data" value={capacity.missingDataSlots} tone={capacity.missingDataSlots ? 'amber' : 'sage'} />
              </View>
              {topIssues.length ? topIssues.map((slot) => (
                <Text key={slot.slotId} style={s.issueText}>{slot.date} · {slot.shift} · {slot.area} · {slot.code}: {slot.reasons[0] || slot.status}</Text>
              )) : <Text style={s.readyText}>No top capacity issues.</Text>}
              {feasibility?.recommendedNextActions.map((item) => <Text key={item} style={s.mutedText}>- {item}</Text>)}
            </>
          ) : <Text style={s.mutedText}>Run the report after period, staff, and coverage need are loaded.</Text>}
        </Section>

        <Section title="Generate Schedule" subtitle="Generate a deterministic draft between the selected dates." icon="calendar-clear-outline">
          <ActionButton label="Generate Draft Schedule" onPress={generateDraft} disabled={!model.canGenerateDraft || !capacity} loading={working} />
          {draft ? (
            <>
              <View style={s.metricGrid}>
                <Metric label="Assignments" value={draft.assignments.length} tone="sage" />
                <Metric label="Unfilled" value={draft.unfilledSlots.length} tone={draft.unfilledSlots.length ? 'red' : 'sage'} />
                <Metric label="Warnings" value={draft.warnings.length} tone={draft.warnings.length ? 'amber' : 'sage'} />
                <Metric label="Violations" value={draft.violations.length} tone={draft.violations.length ? 'red' : 'sage'} />
                <Metric label="Employees used" value={draft.fairnessSummary.assignedEmployees} />
              </View>
              {draftRows.map((row) => (
                <Text key={row.assignmentId} style={s.rowText}>{row.date} · {row.shift} · {row.area} · {row.code} · {row.employeeName}</Text>
              ))}
            </>
          ) : <Text style={s.mutedText}>Sync staff before generating a schedule if no profiles exist.</Text>}
        </Section>

        <Section title="Review Draft" subtitle="Coverage gaps, conflicts, fairness, target hours, and rule violations." icon="clipboard-outline">
          {draft ? (
            <>
              {draft.unfilledSlots.slice(0, 10).map((slot) => <Text key={slot.slotId} style={s.issueText}>{slot.date} {slot.shift} {slot.area} {slot.code}: missing {slot.missingCount}</Text>)}
              {draft.violations.slice(0, 10).map((item) => <Text key={`${item.type}:${item.message}`} style={s.redText}>{item.message}</Text>)}
              {!draft.unfilledSlots.length && !draft.violations.length ? <Text style={s.readyText}>Draft is clean.</Text> : null}
              <ActionButton label="Save Draft" onPress={saveDraft} loading={working} />
              {!!savedDraftId && <Text style={s.readyText}>Saved draft: {savedDraftId}</Text>}
            </>
          ) : <Text style={s.mutedText}>Generate a draft first.</Text>}
        </Section>

        {!!savedDraftId && (
          <Section title="Publish" subtitle="Final Owner approval. This does not write legacy schedule collections." icon="cloud-upload-outline">
            <TextInput value={publishText} onChangeText={setPublishText} style={s.input} placeholder="Type ISSUE SCHEDULE" />
            <ActionButton label="Publish Schedule" onPress={publishDraft} disabled={publishText !== 'ISSUE SCHEDULE'} loading={working} />
          </Section>
        )}

        <Section title="Rollback" subtitle="Safety action. Use only if a published version needs recovery." icon="return-up-back-outline">
          <TextInput value={rollbackText} onChangeText={setRollbackText} style={s.input} placeholder="Type ROLLBACK SCHEDULE" />
          <ActionButton label="Rollback Schedule" onPress={rollbackPeriod} disabled={rollbackText !== 'ROLLBACK SCHEDULE'} loading={working} />
        </Section>

        <PremiumCard style={s.advancedCard}>
          <Text style={s.sectionTitle}>Legacy / Advanced Tools</Text>
          <Text style={s.mutedText}>Older workbench and diagnostics are available only as secondary tools.</Text>
          <TouchableOpacity style={s.smallButton} onPress={() => navigation.navigate('SchedulingEngineWorkbench', { user })}>
            <Text style={s.smallButtonText}>Open Legacy Workbench</Text>
          </TouchableOpacity>
        </PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scrollContent: { paddingHorizontal: 18, paddingTop: 14 },
  heroCard: { padding: 18, backgroundColor: colors.navy, borderColor: 'rgba(255,255,255,0.12)' },
  heroEyebrow: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  heroTitle: { color: '#fff', fontSize: 26, fontWeight: '900', marginTop: 4 },
  heroText: { color: 'rgba(255,255,255,0.78)', fontSize: 14, fontWeight: '800', marginTop: 6, marginBottom: 12 },
  messageText: { color: '#fff', fontSize: 12, fontWeight: '900', marginTop: 10 },
  sectionCard: { padding: 16, marginTop: 14 },
  advancedCard: { padding: 16, marginTop: 14 },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  sectionIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.redSoft, alignItems: 'center', justifyContent: 'center' },
  sectionCopy: { flex: 1, minWidth: 0 },
  sectionTitle: { color: colors.navy, fontSize: 19, fontWeight: '900' },
  sectionSubtitle: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 18, marginTop: 3 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  input: { minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 14, color: colors.navy, fontWeight: '800', marginBottom: 10 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4, marginBottom: 8 },
  metric: { width: '30%', minWidth: 94, flexGrow: 1, borderRadius: 16, backgroundColor: colors.cream2, padding: 12 },
  metricValue: { fontSize: 22, fontWeight: '900' },
  metricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 3 },
  primaryButton: { minHeight: 48, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 16, ...shadow.soft },
  disabledButton: { opacity: 0.5 },
  primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  smallButton: { minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 9, marginTop: 6 },
  smallButtonText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  mutedText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 4 },
  rowText: { color: colors.navy, fontSize: 12, fontWeight: '800', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.lightBorder },
  issueText: { color: colors.red, fontSize: 12, fontWeight: '900', lineHeight: 18, marginTop: 5 },
  redText: { color: colors.red, fontSize: 12, fontWeight: '900', lineHeight: 18, marginTop: 5 },
  readyText: { color: colors.sage, fontSize: 13, fontWeight: '900', marginTop: 6 },
  blockedWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  blockedCard: { alignItems: 'center', padding: 22 },
  blockedTitle: { color: colors.navy, fontSize: 22, fontWeight: '900', marginTop: 12 },
  blockedText: { color: colors.mutedText, fontSize: 14, fontWeight: '800', textAlign: 'center', lineHeight: 20, marginVertical: 12 },
});
