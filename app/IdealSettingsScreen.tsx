import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import SemanticTextInput from './components/SemanticTextInput';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import {
  CC_AREA_ORDER,
  CLINIC_AREA_ORDER,
  CoverageSettingsDoc,
  GC_AREA_ORDER,
  defaultCoverageSettings,
  coverageSettingsToFirestore,
  coverageSettingsToLegacyLoadStats,
  normalizeCoverageSettings,
} from './coverageSettings';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback, useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { setDoc } from './viewAs/guardedFirestore';
import { useAppSession } from './session/AppSessionContext';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

type CoverageTab = 'cc' | 'gc' | 'er' | 'clinics' | 'education';

const TABS: { key: CoverageTab; label: string }[] = [
  { key: 'cc', label: 'CC' },
  { key: 'gc', label: 'GC' },
  { key: 'er', label: 'ER' },
  { key: 'clinics', label: 'Clinics' },
  { key: 'education', label: 'Education' },
];

const CLINIC_FIELD_MAP = {
  pft: 'PFT Clinic',
  pr: 'PR Clinic',
  bronchoscopy: 'Bronchoscopy',
  ambulatory: 'Ambulatory',
} as const;

export default function IdealSettingsScreen({ navigation, route }: any) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.idealSettings);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const currentRole = roleKey(user?.role);
  const canEdit = ['owner', 'operation'].includes(currentRole);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<CoverageTab>('cc');
  const [settings, setSettings] = useState<CoverageSettingsDoc>(defaultCoverageSettings());
  const [savedSettings, setSavedSettings] = useState<CoverageSettingsDoc | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const hasUnsavedChanges = !!savedSettings && stableCoverageString(settings) !== stableCoverageString(savedSettings);
  useUnsavedChangesGuard(navigation, hasUnsavedChanges);

  useEffect(() => {
    let mounted = true;

    async function load() {
      try {
        setLoading(true);
        const [coverageSnap, loadStatsSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'coverage')),
          getDoc(doc(db, 'settings', 'loadStatsIdealHours')),
        ]);
        if (!mounted) return;
        const normalized = normalizeCoverageSettings(coverageSnap.exists() ? coverageSnap.data() : null, loadStatsSnap.exists() ? loadStatsSnap.data() : null);
        setSettings(normalized);
        setSavedSettings(normalized);
        setDrafts(buildCoverageDrafts(normalized));
      } catch (error) {
        console.log('Coverage settings load error:', error);
        Alert.alert('Error', 'Could not load coverage settings.');
      } finally {
        if (mounted) setLoading(false);
      }
    }

    load();
    return () => {
      mounted = false;
    };
  }, []);

  const currentTabHint = useMemo(() => {
    switch (activeTab) {
      case 'cc':
        return 'Critical Care areas with ideal hours and day/night minimums.';
      case 'gc':
        return 'General Care areas with ideal hours and day/night minimums.';
      case 'er':
        return 'Operational ER coverage, including configurable D50 / N50 CCTT + Bronch targets.';
      case 'clinics':
        return 'Clinic ideal counts used in the dashboard clinic cards.';
      case 'education':
        return 'Education ideal count used for 9D educator coverage.';
      default:
        return '';
    }
  }, [activeTab]);

  function sanitizeNumberInput(value: string, allowDecimal = false) {
    const cleaned = String(value || '').replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, '');
    if (!allowDecimal) return cleaned;
    const [first, ...rest] = cleaned.split('.');
    return rest.length ? `${first}.${rest.join('')}` : first;
  }

  function parseDraftNumber(value: string, allowDecimal = false) {
    if (!value) return 0;
    const parsed = allowDecimal ? parseFloat(value) : Number(value);
    if (!Number.isFinite(parsed)) return 0;
    const normalized = Math.max(0, parsed);
    return allowDecimal ? normalized : Math.round(normalized);
  }

  function updateDraft(key: string, value: string, apply: (nextValue: number) => void, options?: { allowDecimal?: boolean }) {
    const allowDecimal = !!options?.allowDecimal;
    const normalized = sanitizeNumberInput(value, allowDecimal);
    setDrafts((prev) => ({
      ...prev,
      [key]: normalized,
    }));
    if (!normalized) {
      apply(0);
      return;
    }
    apply(parseDraftNumber(normalized, allowDecimal));
  }

  function updateCcArea(area: string, key: 'idealHours' | 'minDay' | 'minNight', value: string) {
    updateDraft(`cc:${area}:${key}`, value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        ccAreas: {
          ...prev.ccAreas,
          [area]: {
            ...prev.ccAreas[area],
            [key]: nextValue,
          },
        },
      }));
    }, { allowDecimal: key === 'idealHours' });
  }

  function updateGcArea(area: string, key: 'idealHours' | 'minDay' | 'minNight', value: string) {
    updateDraft(`gc:${area}:${key}`, value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        gcAreas: {
          ...prev.gcAreas,
          [area]: {
            ...prev.gcAreas[area],
            [key]: nextValue,
          },
        },
      }));
    }, { allowDecimal: key === 'idealHours' });
  }

  function updateErArea(key: 'idealHours' | 'minDay' | 'minNight', value: string) {
    updateDraft(`er:${key}`, value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        erArea: {
          ...prev.erArea,
          [key]: nextValue,
        },
      }));
    }, { allowDecimal: key === 'idealHours' });
  }

  function updateCcttBronchArea(key: 'idealHours' | 'minDay' | 'minNight', value: string) {
    updateDraft(`er:ccttBronch:${key}`, value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        ccttBronchArea: {
          ...prev.ccttBronchArea,
          [key]: nextValue,
        },
      }));
    }, { allowDecimal: key === 'idealHours' });
  }

  function updateClinic(key: keyof typeof settings.clinics, value: string) {
    updateDraft(`clinic:${key}:idealCount`, value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        clinics: {
          ...prev.clinics,
          [key]: {
            ...prev.clinics[key],
            idealCount: nextValue,
          },
        },
      }));
    });
  }

  function updateEducation(value: string) {
    updateDraft('education:educator9DIdealCount', value, (nextValue) => {
      setSettings((prev) => ({
        ...prev,
        education: {
          ...prev.education,
          educator9DIdealCount: nextValue,
        },
      }));
    });
  }

  async function save() {
    if (!canEdit) return;

    try {
      setSaving(true);
      const coveragePayload = {
        ...coverageSettingsToFirestore(settings),
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
      };
      const legacyLoadStatsPayload = {
        ...coverageSettingsToLegacyLoadStats(settings),
        updatedAt: serverTimestamp(),
        updatedBy: user?.employeeId || user?.email || '',
        updatedByName: user?.fullName || user?.name || '',
      };

      if (savedSettings && stableCoverageString(settings) === stableCoverageString(savedSettings)) {
        Alert.alert('No changes', 'Coverage settings are already up to date.');
        return;
      }

      await Promise.all([
        setDoc(doc(db, 'settings', 'coverage'), coveragePayload, { merge: true }),
        setDoc(doc(db, 'settings', 'loadStatsIdealHours'), legacyLoadStatsPayload, { merge: true }),
      ]);

      setSavedSettings(settings);
      setDrafts(buildCoverageDrafts(settings));
      Alert.alert('Saved', 'Coverage settings updated.');
    } catch (error) {
      console.log('Coverage settings save error:', error);
      Alert.alert('Error', 'Could not save coverage settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={[ui.scroll, s.journeyScroll]} showsVerticalScrollIndicator={false}>
        <ProfileJourneyHero
          title="Coverage Settings"
          subtitle="Coverage, clinics, education, and load-stat targets."
          eyebrow="OPERATIONS CONFIGURATION"
          kind="operation"
          tone="coral"
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          preview={session.isViewAsActive}
        />

        {loading ? (
          <ActivityIndicator color={appearance.color(colors.coral, 'accent')} style={{ marginTop: 60 }} />
        ) : (
          <>
            {!canEdit && (
              <View style={s.noteBox}>
                <Ionicons name="lock-closed-outline" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
                <Text style={s.noteText}>Coverage settings are managed by Owner and Operation.</Text>
              </View>
            )}

            <PremiumCard style={s.tabsCard}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
                {TABS.map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <TouchableOpacity key={tab.key} style={[s.tabChip, active && s.tabChipActive]} onPress={() => setActiveTab(tab.key)} activeOpacity={0.88}>
                      <Text style={[s.tabChipText, active && s.tabChipTextActive]}>{tab.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <Text style={s.tabHint}>{currentTabHint}</Text>
            </PremiumCard>

            {activeTab === 'cc' && (
              <PremiumCard style={s.sectionCard}>
                <Text style={s.sectionTitle}>CC Areas</Text>
                {CC_AREA_ORDER.map((area) => (
                  <AreaCard
                    key={area}
                    title={area}
                    values={settings.ccAreas[area]}
                    draftValues={{
                      idealHours: drafts[`cc:${area}:idealHours`] ?? formatDraftValue(settings.ccAreas[area]?.idealHours),
                      minDay: drafts[`cc:${area}:minDay`] ?? formatDraftValue(settings.ccAreas[area]?.minDay),
                      minNight: drafts[`cc:${area}:minNight`] ?? formatDraftValue(settings.ccAreas[area]?.minNight),
                    }}
                    editable={canEdit}
                    onIdealChange={(value: string) => updateCcArea(area, 'idealHours', value)}
                    onMinDayChange={(value: string) => updateCcArea(area, 'minDay', value)}
                    onMinNightChange={(value: string) => updateCcArea(area, 'minNight', value)}
                  />
                ))}
              </PremiumCard>
            )}

            {activeTab === 'gc' && (
              <PremiumCard style={s.sectionCard}>
                <Text style={s.sectionTitle}>GC Areas</Text>
                {GC_AREA_ORDER.map((area) => (
                  <AreaCard
                    key={area}
                    title={area}
                    values={settings.gcAreas[area]}
                    draftValues={{
                      idealHours: drafts[`gc:${area}:idealHours`] ?? formatDraftValue(settings.gcAreas[area]?.idealHours),
                      minDay: drafts[`gc:${area}:minDay`] ?? formatDraftValue(settings.gcAreas[area]?.minDay),
                      minNight: drafts[`gc:${area}:minNight`] ?? formatDraftValue(settings.gcAreas[area]?.minNight),
                    }}
                    editable={canEdit}
                    onIdealChange={(value: string) => updateGcArea(area, 'idealHours', value)}
                    onMinDayChange={(value: string) => updateGcArea(area, 'minDay', value)}
                    onMinNightChange={(value: string) => updateGcArea(area, 'minNight', value)}
                  />
                ))}
              </PremiumCard>
            )}

            {activeTab === 'er' && (
              <PremiumCard style={s.sectionCard}>
                <Text style={s.sectionTitle}>ER Coverage</Text>
                <AreaCard
                  title="ER"
                  values={settings.erArea}
                  draftValues={{
                    idealHours: drafts['er:idealHours'] ?? formatDraftValue(settings.erArea?.idealHours),
                    minDay: drafts['er:minDay'] ?? formatDraftValue(settings.erArea?.minDay),
                    minNight: drafts['er:minNight'] ?? formatDraftValue(settings.erArea?.minNight),
                  }}
                  editable={canEdit}
                  onIdealChange={(value: string) => updateErArea('idealHours', value)}
                  onMinDayChange={(value: string) => updateErArea('minDay', value)}
                  onMinNightChange={(value: string) => updateErArea('minNight', value)}
                />
                <AreaCard
                  title="CCTT + Bronch · D50 / N50"
                  values={settings.ccttBronchArea}
                  draftValues={{
                    idealHours: drafts['er:ccttBronch:idealHours'] ?? formatDraftValue(settings.ccttBronchArea?.idealHours),
                    minDay: drafts['er:ccttBronch:minDay'] ?? formatDraftValue(settings.ccttBronchArea?.minDay),
                    minNight: drafts['er:ccttBronch:minNight'] ?? formatDraftValue(settings.ccttBronchArea?.minNight),
                  }}
                  editable={canEdit}
                  onIdealChange={(value: string) => updateCcttBronchArea('idealHours', value)}
                  onMinDayChange={(value: string) => updateCcttBronchArea('minDay', value)}
                  onMinNightChange={(value: string) => updateCcttBronchArea('minNight', value)}
                />
              </PremiumCard>
            )}

            {activeTab === 'clinics' && (
              <PremiumCard style={s.sectionCard}>
                <Text style={s.sectionTitle}>Clinic Ideal Counts</Text>
                {CLINIC_AREA_ORDER.map((key) => (
                  <CompactCountRow
                    key={key}
                    label={CLINIC_FIELD_MAP[key]}
                    value={drafts[`clinic:${key}:idealCount`] ?? formatDraftValue(settings.clinics[key]?.idealCount)}
                    editable={canEdit}
                    onChangeText={(value: string) => updateClinic(key, value)}
                  />
                ))}
              </PremiumCard>
            )}

            {activeTab === 'education' && (
              <PremiumCard style={s.sectionCard}>
                <Text style={s.sectionTitle}>Education</Text>
                <CompactCountRow
                  label="9D Educator Ideal Count"
                  value={drafts['education:educator9DIdealCount'] ?? formatDraftValue(settings.education.educator9DIdealCount)}
                  editable={canEdit}
                  onChangeText={updateEducation}
                />
              </PremiumCard>
            )}

            <DutySyncAdBanner placement="coverageSettings" />

            {canEdit && (
              <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} activeOpacity={0.88}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Save Coverage Settings</Text>}
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function buildCoverageDrafts(settings: CoverageSettingsDoc) {
  const next: Record<string, string> = {};

  CC_AREA_ORDER.forEach((area) => {
    next[`cc:${area}:idealHours`] = formatDraftValue(settings.ccAreas[area]?.idealHours);
    next[`cc:${area}:minDay`] = formatDraftValue(settings.ccAreas[area]?.minDay);
    next[`cc:${area}:minNight`] = formatDraftValue(settings.ccAreas[area]?.minNight);
  });

  GC_AREA_ORDER.forEach((area) => {
    next[`gc:${area}:idealHours`] = formatDraftValue(settings.gcAreas[area]?.idealHours);
    next[`gc:${area}:minDay`] = formatDraftValue(settings.gcAreas[area]?.minDay);
    next[`gc:${area}:minNight`] = formatDraftValue(settings.gcAreas[area]?.minNight);
  });

  next['er:idealHours'] = formatDraftValue(settings.erArea?.idealHours);
  next['er:minDay'] = formatDraftValue(settings.erArea?.minDay);
  next['er:minNight'] = formatDraftValue(settings.erArea?.minNight);
  next['er:ccttBronch:idealHours'] = formatDraftValue(settings.ccttBronchArea?.idealHours);
  next['er:ccttBronch:minDay'] = formatDraftValue(settings.ccttBronchArea?.minDay);
  next['er:ccttBronch:minNight'] = formatDraftValue(settings.ccttBronchArea?.minNight);

  CLINIC_AREA_ORDER.forEach((key) => {
    next[`clinic:${key}:idealCount`] = formatDraftValue(settings.clinics[key]?.idealCount);
  });

  next['education:educator9DIdealCount'] = formatDraftValue(settings.education?.educator9DIdealCount);
  return next;
}

function formatDraftValue(value: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '0';
  if (Number.isInteger(parsed)) return String(parsed);
  return parsed.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function AreaCard({
  title,
  values,
  draftValues,
  editable,
  onIdealChange,
  onMinDayChange,
  onMinNightChange,
}: {
  title: string;
  values: { idealHours: number; minDay: number; minNight: number };
  draftValues: { idealHours: string; minDay: string; minNight: string };
  editable: boolean;
  onIdealChange: (value: string) => void;
  onMinDayChange: (value: string) => void;
  onMinNightChange: (value: string) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.idealSettings);
  const s = appearance.styles;
  return (
    <View style={s.areaCard}>
      <Text style={s.areaTitle}>{title}</Text>
      <NumberStepperInput label="Ideal Hours / Staff" value={draftValues?.idealHours ?? formatDraftValue(values?.idealHours)} editable={editable} allowDecimal step={0.5} onChangeText={onIdealChange} />
      <NumberStepperInput label="Min Day Coverage" value={draftValues?.minDay ?? formatDraftValue(values?.minDay)} editable={editable} onChangeText={onMinDayChange} />
      <NumberStepperInput label="Min Night Coverage" value={draftValues?.minNight ?? formatDraftValue(values?.minNight)} editable={editable} onChangeText={onMinNightChange} />
    </View>
  );
}

function NumberStepperInput({
  label,
  value,
  editable,
  allowDecimal,
  step,
  onChangeText,
}: {
  label: string;
  value: string;
  editable: boolean;
  allowDecimal?: boolean;
  step?: number;
  onChangeText: (value: string) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.idealSettings);
  const s = appearance.styles;
  const displayValue = String(value ?? '');
  const parsedNumber = Number(displayValue || 0);
  const parsedValue = Math.max(0, Number.isFinite(parsedNumber) ? parsedNumber : 0);
  const stepValue = allowDecimal ? (step || 0.5) : 1;

  function changeBy(delta: number) {
    if (!editable) return;
    const nextValue = Math.max(0, parsedValue + (delta * stepValue));
    onChangeText(formatDraftValue(allowDecimal ? nextValue : Math.round(nextValue)));
  }

  return (
    <View style={s.fieldRow}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={[s.stepperBox, !editable && s.fieldInputDisabled]}>
        <TouchableOpacity style={s.stepperButton} onPress={() => changeBy(-1)} disabled={!editable || parsedValue <= 0} activeOpacity={0.82}>
          <Ionicons name="remove" size={18} color={!editable || parsedValue <= 0 ? appearance.color(colors.mutedText, 'disabledText') : appearance.color(colors.text, 'text')} />
        </TouchableOpacity>
        <SemanticTextInput
          semanticType="number"
          minimum={0}
          step={allowDecimal ? stepValue : 1}
          value={displayValue}
          onChangeText={onChangeText}
          editable={editable}
          keyboardType={allowDecimal ? 'decimal-pad' : 'number-pad'}
          placeholder="0"
          placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
          style={s.stepperInput}
        />
        <TouchableOpacity style={s.stepperButton} onPress={() => changeBy(1)} disabled={!editable} activeOpacity={0.82}>
          <Ionicons name="add" size={18} color={!editable ? appearance.color(colors.mutedText, 'disabledText') : appearance.color(colors.text, 'text')} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function CompactCountRow({
  label,
  value,
  editable,
  decimal,
  onChangeText,
}: {
  label: string;
  value: string;
  editable: boolean;
  decimal?: boolean;
  onChangeText: (value: string) => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.idealSettings);
  const s = appearance.styles;
  return (
    <View style={s.compactRow}>
      <Text style={s.compactLabel}>{label}</Text>
      <NumberStepperInline value={value} editable={editable} onChangeText={onChangeText} />
    </View>
  );
}

function NumberStepperInline({ value, editable, onChangeText }: { value: string; editable: boolean; onChangeText: (value: string) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.idealSettings);
  const s = appearance.styles;
  const displayValue = String(value ?? '');
  const parsedValue = Math.max(0, Math.round(Number(displayValue || 0) || 0));

  function changeBy(delta: number) {
    if (!editable) return;
    onChangeText(String(Math.max(0, parsedValue + delta)));
  }

  return (
    <View style={[s.compactStepperBox, !editable && s.fieldInputDisabled]}>
      <TouchableOpacity style={s.compactStepperButton} onPress={() => changeBy(-1)} disabled={!editable || parsedValue <= 0} activeOpacity={0.82}>
        <Ionicons name="remove" size={16} color={!editable || parsedValue <= 0 ? appearance.color(colors.mutedText, 'disabledText') : appearance.color(colors.text, 'text')} />
      </TouchableOpacity>
      <SemanticTextInput
        semanticType="number"
        minimum={0}
        step={1}
        value={displayValue}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="numeric"
        placeholder="0"
        placeholderTextColor={appearance.color(colors.mutedText, 'placeholder')}
        style={s.compactStepperInput}
      />
      <TouchableOpacity style={s.compactStepperButton} onPress={() => changeBy(1)} disabled={!editable} activeOpacity={0.82}>
        <Ionicons name="add" size={16} color={!editable ? appearance.color(colors.mutedText, 'disabledText') : appearance.color(colors.text, 'text')} />
      </TouchableOpacity>
    </View>
  );
}

function stableCoverageString(settings: CoverageSettingsDoc) {
  return JSON.stringify(coverageSettingsToFirestore(settings));
}

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingTop: 10 },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    marginBottom: 12,
  },
  noteText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', flex: 1 },
  tabsCard: { marginBottom: 12 },
  tabRow: { gap: 10, paddingRight: 4 },
  tabChip: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabChipActive: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  tabChipText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  tabChipTextActive: { color: '#fff' },
  tabHint: { color: colors.mutedText, fontSize: 12, fontWeight: '800', lineHeight: 18, marginTop: 12 },
  sectionCard: { marginBottom: 12 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 10 },
  areaCard: {
    borderRadius: 18,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
    marginBottom: 10,
  },
  areaTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 10 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  fieldLabel: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  fieldInput: {
    width: 108,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  stepperBox: {
    width: 148,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  stepperButton: {
    width: 42,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    flex: 1,
    minHeight: 42,
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  fieldInputDisabled: {
    backgroundColor: '#F4F5F7',
    color: colors.mutedText,
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(16,33,61,0.07)',
  },
  compactLabel: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  compactInput: {
    width: 104,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  compactStepperBox: {
    width: 142,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  compactStepperButton: {
    width: 40,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactStepperInput: {
    flex: 1,
    minHeight: 42,
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  saveBtn: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    marginBottom: 24,
    ...shadow.soft,
  },
  saveText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
