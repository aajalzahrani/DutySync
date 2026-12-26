import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { cloudFunctions } from '../firebaseConfig';
import { colors, shadow } from '../theme';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { roleKey } from '../DutySyncUI';
import { riyadhOperationalContext } from '../events/eventDateRange';

const AREAS = ['cc', 'gc', 'er'] as const;
const SOURCE_TYPES = ['cc', 'gc', 'ambulatory', 'admin'] as const;
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

type AreaKey = typeof AREAS[number];
type CapacityGroup = { key: 'A' | 'B'; staffCount: number; shiftsPerEmployee: number };
type CapacityArea = { dayNeed: number; nightNeed: number; groups: CapacityGroup[] };
type CapacityConfig = {
  scheduleDays: number;
  areas: Record<AreaKey, CapacityArea>;
};

type ControlState = any;

function numberValue(value: unknown, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function emptyArea(): CapacityArea {
  return {
    dayNeed: 0,
    nightNeed: 0,
    groups: [
      { key: 'A', staffCount: 0, shiftsPerEmployee: 0 },
      { key: 'B', staffCount: 0, shiftsPerEmployee: 0 },
    ],
  };
}

function normalizeConfig(value: any): CapacityConfig {
  return {
    scheduleDays: Math.max(1, Math.round(numberValue(value?.scheduleDays, 42))),
    areas: {
      cc: normalizeArea(value?.areas?.cc),
      gc: normalizeArea(value?.areas?.gc),
      er: normalizeArea(value?.areas?.er),
    },
  };
}

function normalizeArea(value: any): CapacityArea {
  const groups = Array.isArray(value?.groups) ? value.groups : [];
  return {
    dayNeed: Math.max(0, numberValue(value?.dayNeed)),
    nightNeed: Math.max(0, numberValue(value?.nightNeed)),
    groups: [
      { key: 'A', staffCount: Math.max(0, Math.round(numberValue(groups[0]?.staffCount))), shiftsPerEmployee: Math.max(0, numberValue(groups[0]?.shiftsPerEmployee)) },
      { key: 'B', staffCount: Math.max(0, Math.round(numberValue(groups[1]?.staffCount))), shiftsPerEmployee: Math.max(0, numberValue(groups[1]?.shiftsPerEmployee)) },
    ],
  };
}

function calculate(config: CapacityConfig) {
  const areas = {} as Record<AreaKey, any>;
  let required = 0;
  let available = 0;
  let staff = 0;

  AREAS.forEach((area) => {
    const value = config.areas[area];
    const dayRequired = value.dayNeed * config.scheduleDays;
    const nightRequired = value.nightNeed * config.scheduleDays;
    const areaRequired = dayRequired + nightRequired;
    const groupCapacity = value.groups.map((group) => ({
      ...group,
      capacity: group.staffCount * group.shiftsPerEmployee,
    }));
    const areaAvailable = groupCapacity.reduce((sum, group) => sum + group.capacity, 0);
    const areaStaff = groupCapacity.reduce((sum, group) => sum + group.staffCount, 0);
    const shiftContributions = [...new Set(groupCapacity.filter((group) => group.staffCount > 0 && group.shiftsPerEmployee > 0).map((group) => group.shiftsPerEmployee))];
    const normalShiftsPerEmployee = shiftContributions.length === 1 ? shiftContributions[0] : null;
    areas[area] = {
      dayRequired,
      nightRequired,
      required: areaRequired,
      available: areaAvailable,
      staff: areaStaff,
      groups: groupCapacity,
      balance: areaAvailable - areaRequired,
      coveragePct: areaRequired > 0 ? (areaAvailable / areaRequired) * 100 : 0,
      normalShiftsPerEmployee,
      requiredStaffEquivalent: normalShiftsPerEmployee ? areaRequired / normalShiftsPerEmployee : null,
    };
    required += areaRequired;
    available += areaAvailable;
    staff += areaStaff;
  });

  const shiftContributions = [...new Set(Object.values(areas).map((area) => area.normalShiftsPerEmployee).filter((value) => value > 0))];
  const normalShiftsPerEmployee = shiftContributions.length === 1 ? shiftContributions[0] : null;
  return {
    areas,
    required,
    available,
    staff,
    balance: available - required,
    coveragePct: required > 0 ? (available / required) * 100 : 0,
    normalShiftsPerEmployee,
    requiredStaffEquivalent: normalShiftsPerEmployee ? required / normalShiftsPerEmployee : null,
  };
}

function setNumeric(value: string, setter: (value: number) => void) {
  const normalized = value.replace(/[^0-9.]/g, '');
  if (!normalized) {
    setter(0);
    return;
  }
  const next = Number(normalized);
  if (Number.isFinite(next)) setter(next);
}

export default function PlanCapacityManager({
  visible,
  onClose,
  user,
  anchorDate,
  onUpdated,
}: {
  visible: boolean;
  onClose: () => void;
  user: any;
  anchorDate?: string;
  onUpdated?: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  const owner = roleKey(user?.role) === 'owner';
  const requestedAnchor = anchorDate || riyadhOperationalContext(new Date()).serviceDate;
  const [controlAnchor, setControlAnchor] = useState(requestedAnchor);
  const [control, setControl] = useState<ControlState | null>(null);
  const [config, setConfig] = useState<CapacityConfig>(() => normalizeConfig(null));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [confirmActivation, setConfirmActivation] = useState(false);

  const calculated = useMemo(() => calculate(config), [config]);

  useEffect(() => {
    if (visible) setControlAnchor(requestedAnchor);
  }, [requestedAnchor, visible]);

  const load = useCallback(async () => {
    if (!visible || !owner) return;
    setLoading(true);
    setError('');
    try {
      const callable = httpsCallable(cloudFunctions, 'loadPlanBaselineControl');
      const response: any = await callable({ anchorDate: controlAnchor });
      const next = response?.data || {};
      setControl(next);
      setConfig(normalizeConfig(next?.capacity?.config));
    } catch (loadError: any) {
      console.log('Plan Baseline control load error:', loadError);
      setError('DutySync could not load Plan Baseline settings. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [controlAnchor, owner, visible]);

  useEffect(() => {
    if (visible) void load();
  }, [load, visible]);

  const updateArea = useCallback((area: AreaKey, patch: Partial<CapacityArea>) => {
    setConfig((current) => ({
      ...current,
      areas: {
        ...current.areas,
        [area]: { ...current.areas[area], ...patch },
      },
    }));
  }, []);

  const updateGroup = useCallback((area: AreaKey, index: number, patch: Partial<CapacityGroup>) => {
    setConfig((current) => {
      const groups = current.areas[area].groups.map((group, groupIndex) => groupIndex === index ? { ...group, ...patch } : group);
      return {
        ...current,
        areas: {
          ...current.areas,
          [area]: { ...current.areas[area], groups },
        },
      };
    });
  }, []);

  const saveCapacity = useCallback(async () => {
    if (!owner || saving) return;
    setSaving(true);
    setError('');
    setNotice(null);
    try {
      const callable = httpsCallable(cloudFunctions, 'saveOperationsCapacityPeriod');
      const response: any = await callable({
        anchorDate: controlAnchor,
        sourcePeriodKey: control?.capacity?.sourcePeriodKey || '',
        config,
      });
      const saved = response?.data || {};
      setControl((current: any) => current ? { ...current, capacity: { ...saved, saved: true } } : current);
      onUpdated?.();
      setNotice({ tone: 'success', text: 'Operational capacity has been confirmed for this period.' });
      await load();
    } catch (saveError: any) {
      console.log('Capacity save error:', saveError);
      setError('DutySync could not save operational capacity. No existing capacity was changed.');
    } finally {
      setSaving(false);
    }
  }, [config, control?.capacity?.sourcePeriodKey, controlAnchor, load, onUpdated, owner, saving]);

  const stageBaseline = useCallback(async () => {
    if (!owner || uploading) return;
    try {
      const result: any = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result?.canceled) return;
      const file = result?.assets?.[0];
      if (!file?.uri) return;

      setUploading(true);
      setError('');
      setNotice(null);
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const callable = httpsCallable(cloudFunctions, 'stagePlanBaselineOverride');
      const response: any = await callable({
        fileName: file.name || 'Plan Baseline.xlsx',
        fileContentBase64: base64,
      });
      const staged = response?.data || {};
      setNotice({
        tone: 'success',
        text: `${String(staged?.rosterType || 'Schedule').toUpperCase()} was validated for ${staged?.period?.label || 'the detected period'} and staged as a new Plan Baseline version. The active baseline has not changed.`,
      });
      const stagedAnchor = String(staged?.period?.start || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(stagedAnchor) && stagedAnchor !== controlAnchor) setControlAnchor(stagedAnchor);
      else await load();
    } catch (uploadError: any) {
      console.log('Plan Baseline stage error:', uploadError);
      setError('The Plan Baseline file could not be staged. The active baseline and operational schedule were not changed.');
    } finally {
      setUploading(false);
    }
  }, [load, owner, uploading]);

  const activateDraft = useCallback(() => {
    if (!owner || activating) return;
    const draft = control?.baseline?.draftVersion;
    if (!draft || String(draft?.status || '').toLowerCase() !== 'ready') {
      setNotice({ tone: 'warning', text: 'CC, GC, Ambulatory, and Admin must be ready before a draft can be activated.' });
      return;
    }
    setNotice(null);
    setConfirmActivation(true);
  }, [activating, control?.baseline?.draftVersion, owner]);

  const confirmActivateDraft = useCallback(async () => {
    if (!owner || activating || !confirmActivation) return;
    setActivating(true);
    setError('');
    setNotice(null);
    try {
      const callable = httpsCallable(cloudFunctions, 'activatePlanBaselineDraft');
      await callable({ anchorDate: controlAnchor });
      onUpdated?.();
      setConfirmActivation(false);
      setNotice({ tone: 'success', text: 'The new Plan Baseline version is now active for reporting.' });
      await load();
    } catch (activateError: any) {
      console.log('Plan Baseline activate error:', activateError);
      setError('DutySync could not activate the draft. The current active baseline was preserved.');
    } finally {
      setActivating(false);
    }
  }, [activating, confirmActivation, controlAnchor, load, onUpdated, owner]);

  if (!owner || !visible) return null;

  const period = control?.period;
  const baseline = control?.baseline;
  const capacityStatus = String(control?.capacity?.status || 'missing').toLowerCase();
  const baselineEligible = numberValue(baseline?.eligibleOperationalStaffCount ?? baseline?.activeVersion?.eligibleOperationalStaffCount, 0);
  const staffDelta = baselineEligible > 0 ? calculated.staff - baselineEligible : null;

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <View style={s.headerIcon}>
            <Ionicons name="layers-outline" size={22} color={appearanceColor(colors.coral, 'accent')} />
          </View>
          <View style={s.headerCopy}>
            <Text style={s.eyebrow}>OPERATIONS INTELLIGENCE</Text>
            <Text style={s.title}>Plan Baseline & Capacity</Text>
            <Text style={s.subtitle}>Separate reporting plan, staffing requirement and available shift capacity.</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={s.closeButton} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close Plan Baseline settings">
            <Ionicons name="close" size={23} color={appearanceColor(colors.text, 'text')} />
          </TouchableOpacity>
        </View>

        {loading && !control ? (
          <View style={s.centerState}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.stateText}>Loading period controls…</Text></View>
        ) : (
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {!!error && <View style={s.errorBox}><Ionicons name="warning-outline" size={18} color={appearanceColor(colors.red, 'danger')} /><Text style={s.errorText}>{error}</Text></View>}
            {!!notice && (
              <View style={[s.noticeBox, notice.tone === 'success' ? s.noticeSuccess : s.noticeWarning]}>
                <Ionicons name={notice.tone === 'success' ? 'checkmark-circle-outline' : 'information-circle-outline'} size={18} color={notice.tone === 'success' ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.amber, 'warning')} />
                <Text style={[s.noticeText, { color: notice.tone === 'success' ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.amber, 'warning') }]}>{notice.text}</Text>
              </View>
            )}

            <View style={s.periodHero}>
              <View style={{ flex: 1 }}>
                <Text style={s.eyebrow}>CURRENT PERIOD</Text>
                <Text style={s.periodTitle}>{period?.label || 'Reporting period'}</Text>
                <Text style={s.periodDates}>{period?.start || ''}{period?.end ? `  →  ${period.end}` : ''}</Text>
              </View>
              <StatusPill label={baseline?.status || 'Missing'} tone={baseline?.status === 'ready' ? 'good' : 'warn'} />
            </View>

            <SectionTitle icon="shield-checkmark-outline" title="Plan Baseline" subtitle="Original roster used only for reporting Plan. Operational uploads remain untouched." />
            <View style={s.card}>
              <View style={s.baselineTop}>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardLabel}>ACTIVE VERSION</Text>
                  <Text style={s.cardValue}>{baseline?.activeVersionId || 'Not available yet'}</Text>
                  <Text style={s.cardMeta}>{baseline?.activeVersion?.source === 'manual_override' ? 'Manual override' : baseline?.activeVersionId ? 'Automatic first-import capture' : 'Waiting for a clean baseline'}</Text>
                </View>
                <View style={s.versionOrb}><Ionicons name="git-branch-outline" size={23} color={appearanceColor(colors.purple, 'violet')} /></View>
              </View>

              <View style={s.sourceGrid}>
                {SOURCE_TYPES.map((type) => {
                  const source = baseline?.sources?.[type] || {};
                  const ready = source?.status === 'ready';
                  return (
                    <View key={type} style={[s.sourceCell, ready && s.sourceCellReady]}>
                      <Text style={s.sourceName}>{type === 'ambulatory' ? 'AMB' : type.toUpperCase()}</Text>
                      <Text style={[s.sourceStatus, ready && s.sourceStatusReady]}>{ready ? 'READY' : String(source?.status || 'MISSING').toUpperCase()}</Text>
                    </View>
                  );
                })}
              </View>

              {!!baseline?.draftVersionId && (
                <View style={s.draftBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardLabel}>DRAFT VERSION</Text>
                    <Text style={s.draftTitle}>{baseline.draftVersionId}</Text>
                    <Text style={s.cardMeta}>{String(baseline?.draftVersion?.status || 'draft').toUpperCase()} · active baseline remains unchanged until activation</Text>
                  </View>
                  <StatusPill label={baseline?.draftVersion?.status || 'Draft'} tone={baseline?.draftVersion?.status === 'ready' ? 'good' : 'warn'} />
                </View>
              )}

              {confirmActivation && (
                <View style={s.confirmBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.confirmTitle}>Activate this Plan Baseline?</Text>
                    <Text style={s.confirmText}>Only reporting Plan changes. The operational roster, OneDrive sync, Power Automate, and Upload Schedule stay unchanged.</Text>
                  </View>
                  <View style={s.confirmActions}>
                    <TouchableOpacity style={s.confirmCancel} onPress={() => setConfirmActivation(false)} disabled={activating} accessibilityRole="button">
                      <Text style={s.confirmCancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.confirmActivate} onPress={() => void confirmActivateDraft()} disabled={activating} accessibilityRole="button">
                      {activating ? <ActivityIndicator color="#fff" /> : <Text style={s.confirmActivateText}>Activate</Text>}
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <View style={s.actionRow}>
                <TouchableOpacity style={s.secondaryButton} onPress={() => void stageBaseline()} disabled={uploading || activating} accessibilityRole="button">
                  {uploading ? <ActivityIndicator color={appearanceColor(colors.navy, 'text')} /> : <Ionicons name="document-attach-outline" size={19} color={appearanceColor(colors.navy, 'text')} />}
                  <Text style={s.secondaryButtonText}>{uploading ? 'Validating…' : 'Stage baseline file'}</Text>
                </TouchableOpacity>
                {!!baseline?.draftVersionId && (
                  <TouchableOpacity style={[s.primaryButton, baseline?.draftVersion?.status !== 'ready' && s.disabledButton]} onPress={activateDraft} disabled={activating || baseline?.draftVersion?.status !== 'ready'} accessibilityRole="button">
                    {activating ? <ActivityIndicator color="#fff" /> : <Ionicons name="checkmark-circle-outline" size={19} color="#fff" />}
                    <Text style={s.primaryButtonText}>{activating ? 'Activating…' : 'Activate draft'}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <SectionTitle icon="analytics-outline" title="Operational Capacity" subtitle="Daily requirement × schedule days, compared with Group A/B staff shift capacity." />
            {capacityStatus === 'inherited' && (
              <View style={s.inheritedBox}>
                <Ionicons name="copy-outline" size={19} color={appearanceColor(colors.amber, 'warning')} />
                <View style={{ flex: 1 }}>
                  <Text style={s.inheritedTitle}>Previous period defaults loaded</Text>
                  <Text style={s.inheritedText}>Review and confirm these values before DutySync treats them as this period’s official capacity.</Text>
                </View>
              </View>
            )}

            <View style={s.scheduleDaysCard}>
              <View style={{ flex: 1 }}>
                <Text style={s.cardLabel}>SCHEDULE DAYS</Text>
                <Text style={s.cardMeta}>Used for Day and Night required operational shifts.</Text>
              </View>
              <NumericInput value={config.scheduleDays} onChange={(value) => setConfig((current) => ({ ...current, scheduleDays: Math.max(1, Math.round(value)) }))} width={86} integer />
            </View>

            {AREAS.map((area) => {
              const input = config.areas[area];
              const areaCalc = calculated.areas[area];
              return (
                <View key={area} style={s.areaCard}>
                  <View style={s.areaHeader}>
                    <View style={s.areaBadge}><Text style={s.areaBadgeText}>{area.toUpperCase()}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.areaTitle}>{area.toUpperCase()} Capacity</Text>
                      <Text style={s.areaSubtitle}>Required {formatNumber(areaCalc.required)} · Available {formatNumber(areaCalc.available)}</Text>
                    </View>
                    <BalancePill value={areaCalc.balance} />
                  </View>

                  <View style={s.needGrid}>
                    <Field label="Day need / day" value={input.dayNeed} onChange={(value) => updateArea(area, { dayNeed: value })} />
                    <Field label="Night need / day" value={input.nightNeed} onChange={(value) => updateArea(area, { nightNeed: value })} />
                  </View>

                  <View style={s.requirementRibbon}>
                    <Metric label="DAY REQUIRED" value={formatNumber(areaCalc.dayRequired)} />
                    <Metric label="NIGHT REQUIRED" value={formatNumber(areaCalc.nightRequired)} />
                    <Metric label="TOTAL REQUIRED" value={formatNumber(areaCalc.required)} strong />
                    {areaCalc.requiredStaffEquivalent != null && <Metric label="STAFF EQUIVALENT" value={formatNumber(areaCalc.requiredStaffEquivalent)} />}
                  </View>

                  {input.groups.map((group, index) => (
                    <View key={group.key} style={s.groupRow}>
                      <View style={s.groupIdentity}>
                        <Text style={s.groupLetter}>{group.key}</Text>
                        <View>
                          <Text style={s.groupTitle}>Group {group.key}</Text>
                          <Text style={s.groupMeta}>{formatNumber(areaCalc.groups[index].capacity)} staff shifts</Text>
                        </View>
                      </View>
                      <View style={s.groupInputs}>
                        <Field compact label="Staff" value={group.staffCount} onChange={(value) => updateGroup(area, index, { staffCount: Math.round(value) })} />
                        <Field compact label="Shifts / employee" value={group.shiftsPerEmployee} onChange={(value) => updateGroup(area, index, { shiftsPerEmployee: value })} />
                      </View>
                    </View>
                  ))}
                </View>
              );
            })}

            <View style={s.totalCard}>
              <View style={s.totalGlow} />
              <Text style={s.totalEyebrow}>PERIOD CAPACITY MODEL</Text>
              <Text style={s.totalNumber}>{formatNumber(calculated.available)}</Text>
              <Text style={s.totalLabel}>Available staff shifts</Text>
              <View style={s.totalMetricRow}>
                <Metric label="REQUIRED" value={formatNumber(calculated.required)} light />
                <Metric label="BALANCE" value={`${calculated.balance > 0 ? '+' : ''}${formatNumber(calculated.balance)}`} light />
                <Metric label="COVERAGE" value={`${calculated.coveragePct.toFixed(1)}%`} light />
                {calculated.requiredStaffEquivalent != null && <Metric label="STAFF EQUIVALENT" value={formatNumber(calculated.requiredStaffEquivalent)} light />}
              </View>
              {staffDelta !== null && (
                <Text style={s.staffCheck}>
                  Baseline eligible staff {formatNumber(baselineEligible)} · entered groups {formatNumber(calculated.staff)} · difference {staffDelta > 0 ? '+' : ''}{formatNumber(staffDelta)}
                </Text>
              )}
            </View>

            <TouchableOpacity style={s.saveButton} onPress={() => void saveCapacity()} disabled={saving} accessibilityRole="button">
              {saving ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <Ionicons name="save-outline" size={20} color={appearanceColor(colors.navy, 'onFilledAction')} />}
              <Text style={s.saveButtonText}>{saving ? 'Saving…' : capacityStatus === 'inherited' ? 'Confirm period capacity' : 'Save capacity'}</Text>
            </TouchableOpacity>
            <Text style={s.safetyNote}>This screen never changes the operational roster, OneDrive sync, Power Automate, or Upload Schedule.</Text>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SectionTitle({ icon, title, subtitle }: { icon: any; title: string; subtitle: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  return (
    <View style={s.sectionTitleRow}>
      <View style={s.sectionIcon}><Ionicons name={icon} size={20} color={appearanceColor(colors.coral, 'accent')} /></View>
      <View style={{ flex: 1 }}><Text style={s.sectionTitle}>{title}</Text><Text style={s.sectionSubtitle}>{subtitle}</Text></View>
    </View>
  );
}

function NumericInput({ value, onChange, width, integer = false }: { value: number; onChange: (value: number) => void; width?: number; integer?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  return (
    <TextInput
      value={String(Number.isFinite(value) ? value : 0)}
      onChangeText={(text) => setNumeric(text, (next) => onChange(integer ? Math.round(next) : next))}
      keyboardType="decimal-pad"
      selectTextOnFocus
      style={[s.numericInput, width ? { width } : null]}
      accessibilityLabel="Numeric value"
    />
  );
}

function Field({ label, value, onChange, compact = false }: { label: string; value: number; onChange: (value: number) => void; compact?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  return (
    <View style={[s.field, compact && s.fieldCompact]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <NumericInput value={value} onChange={onChange} />
    </View>
  );
}

function Metric({ label, value, strong = false, light = false }: { label: string; value: string; strong?: boolean; light?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  return (
    <View style={s.metric}>
      <Text style={[s.metricLabel, light && s.metricLabelLight]}>{label}</Text>
      <Text style={[s.metricValue, strong && s.metricValueStrong, light && s.metricValueLight]}>{value}</Text>
    </View>
  );
}

function BalancePill({ value }: { value: number }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  const positive = value >= 0;
  return (
    <View style={[s.balancePill, positive ? s.balancePositive : s.balanceNegative]}>
      <Ionicons name={positive ? 'trending-up-outline' : 'trending-down-outline'} size={14} color={positive ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.red, 'danger')} />
      <Text style={[s.balanceText, { color: positive ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.red, 'danger') }]}>{value > 0 ? '+' : ''}{formatNumber(value)}</Text>
    </View>
  );
}

function StatusPill({ label, tone }: { label: string; tone: 'good' | 'warn' }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.planCapacity);
  const s = appearance.styles;
  return <View style={[s.statusPill, tone === 'good' ? s.statusGood : s.statusWarn]}><Text style={[s.statusText, { color: tone === 'good' ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.amber, 'warning') }]}>{String(label || '').toUpperCase()}</Text></View>;
}

function formatNumber(value: number) {
  return Math.round(numberValue(value)).toLocaleString('en-US');
}

const baseReviewedStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: colors.lightBorder, backgroundColor: '#FFFDF9' },
  headerIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.coral, fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 3 },
  subtitle: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 4 },
  closeButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },
  content: { padding: 16, paddingBottom: 42, gap: 16 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  stateText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  errorBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 16, padding: 13, backgroundColor: colors.redSoft },
  errorText: { flex: 1, color: colors.red, fontSize: 12, fontWeight: '800', lineHeight: 17 },
  noticeBox: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 16, padding: 13, borderWidth: 1 },
  noticeSuccess: { backgroundColor: colors.sageSoft, borderColor: 'rgba(75, 151, 124, 0.18)' },
  noticeWarning: { backgroundColor: colors.amberSoft, borderColor: 'rgba(194, 132, 42, 0.18)' },
  noticeText: { flex: 1, fontSize: 12, fontWeight: '800', lineHeight: 17 },
  confirmBox: { marginTop: 14, borderRadius: 18, padding: 14, gap: 12, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: colors.lightBorder },
  confirmTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  confirmText: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 3 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  confirmCancel: { minHeight: 42, borderRadius: 14, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder },
  confirmCancelText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  confirmActivate: { minHeight: 42, minWidth: 92, borderRadius: 14, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  confirmActivateText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  periodHero: { minHeight: 100, borderRadius: 26, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.navy, ...shadow.soft },
  periodTitle: { color: '#fff', fontSize: 22, fontWeight: '900', marginTop: 4 },
  periodDates: { color: '#CBD5E1', fontSize: 12, fontWeight: '800', marginTop: 5 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginTop: 6 },
  sectionIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  sectionSubtitle: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 },
  card: { borderRadius: 24, padding: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  baselineTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  cardValue: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 5 },
  cardMeta: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 4 },
  versionOrb: { width: 46, height: 46, borderRadius: 17, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  sourceGrid: { flexDirection: 'row', gap: 7, marginTop: 16 },
  sourceCell: { flex: 1, minWidth: 0, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 6, backgroundColor: colors.cream2, alignItems: 'center' },
  sourceCellReady: { backgroundColor: colors.sageSoft },
  sourceName: { color: colors.text, fontSize: 10, fontWeight: '900' },
  sourceStatus: { color: colors.amber, fontSize: 8, fontWeight: '900', marginTop: 3 },
  sourceStatusReady: { color: colors.sage },
  draftBox: { marginTop: 14, borderRadius: 16, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.purpleSoft },
  draftTitle: { color: colors.text, fontSize: 12, fontWeight: '900', marginTop: 4 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 16 },
  secondaryButton: { minHeight: 48, flex: 1, minWidth: 160, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  primaryButton: { minHeight: 48, flex: 1, minWidth: 150, paddingHorizontal: 14, borderRadius: 17, backgroundColor: colors.navy, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  disabledButton: { opacity: 0.45 },
  inheritedBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 17, padding: 14, backgroundColor: colors.amberSoft },
  inheritedTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  inheritedText: { color: colors.mutedText, fontSize: 11, fontWeight: '700', lineHeight: 16, marginTop: 3 },
  scheduleDaysCard: { borderRadius: 20, padding: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 12 },
  numericInput: { minHeight: 44, minWidth: 74, borderRadius: 14, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 10, textAlign: 'center', color: colors.text, fontSize: 14, fontWeight: '900' },
  areaCard: { borderRadius: 24, padding: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, gap: 13 },
  areaHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  areaBadge: { width: 43, height: 43, borderRadius: 15, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' },
  areaBadgeText: { color: colors.blue, fontSize: 12, fontWeight: '900' },
  areaTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  areaSubtitle: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 2 },
  balancePill: { minHeight: 34, borderRadius: 13, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  balancePositive: { backgroundColor: colors.sageSoft },
  balanceNegative: { backgroundColor: colors.redSoft },
  balanceText: { fontSize: 11, fontWeight: '900' },
  needGrid: { flexDirection: 'row', gap: 10 },
  field: { flex: 1, minWidth: 0 },
  fieldCompact: { minWidth: 100 },
  fieldLabel: { color: colors.mutedText, fontSize: 10, fontWeight: '900', marginBottom: 6 },
  requirementRibbon: { flexDirection: 'row', borderRadius: 17, padding: 12, backgroundColor: colors.cream, gap: 6 },
  metric: { flex: 1, minWidth: 0 },
  metricLabel: { color: colors.mutedText, fontSize: 8, fontWeight: '900', letterSpacing: 0.6 },
  metricValue: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 4 },
  metricValueStrong: { color: colors.navy, fontSize: 16, fontWeight: '900' },
  metricLabelLight: { color: '#9FB0C5' },
  metricValueLight: { color: '#fff' },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingTop: 12 },
  groupIdentity: { flex: 1, minWidth: 116, flexDirection: 'row', alignItems: 'center', gap: 9 },
  groupLetter: { width: 34, height: 34, borderRadius: 12, textAlign: 'center', textAlignVertical: 'center', lineHeight: Platform.OS === 'ios' ? 34 : undefined, backgroundColor: colors.purpleSoft, color: colors.purple, fontSize: 14, fontWeight: '900' },
  groupTitle: { color: colors.text, fontSize: 12, fontWeight: '900' },
  groupMeta: { color: colors.mutedText, fontSize: 10, fontWeight: '700', marginTop: 2 },
  groupInputs: { flex: 1.4, flexDirection: 'row', gap: 8 },
  totalCard: { overflow: 'hidden', borderRadius: 26, padding: 19, backgroundColor: colors.navy, ...shadow.soft },
  totalGlow: { position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,111,97,0.16)', right: -40, top: -55 },
  totalEyebrow: { color: '#9FB0C5', fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
  totalNumber: { color: '#fff', fontSize: 34, fontWeight: '900', marginTop: 7 },
  totalLabel: { color: '#CBD5E1', fontSize: 12, fontWeight: '800', marginTop: 2 },
  totalMetricRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  staffCheck: { color: '#CBD5E1', fontSize: 10, fontWeight: '700', lineHeight: 15, marginTop: 15 },
  saveButton: { minHeight: 56, borderRadius: 20, backgroundColor: colors.coral, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  saveButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' },
  safetyNote: { color: colors.mutedText, textAlign: 'center', fontSize: 10, fontWeight: '700', lineHeight: 15, paddingHorizontal: 18 },
  statusPill: { borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7 },
  statusGood: { backgroundColor: colors.sageSoft },
  statusWarn: { backgroundColor: colors.amberSoft },
  statusText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
});
