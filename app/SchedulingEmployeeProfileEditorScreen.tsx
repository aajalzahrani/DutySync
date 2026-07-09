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
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import type {
  EmployeeSchedulingProfile,
  EmployeeRole,
  ReligionGroup,
  ScheduleType,
  SchedulingHomeGroupValue,
} from './schedulingEngine/types';
import { validateSchedulingProfile } from './schedulingEngine/profileValidation';
import {
  SCHEDULING_HOME_GROUP_OPTIONS,
  SCHEDULING_RELIGION_OPTIONS,
  SCHEDULING_ROLE_OPTIONS,
  SCHEDULING_TYPE_OPTIONS,
  loadSchedulingProfileForStaff,
  saveSchedulingProfileFromEditor,
  searchStaffForSchedulingProfiles,
  type SchedulingProfileEditorBundle,
} from './schedulingProfileService';
import { staffDisplayId, staffDisplayName, type StaffDirectoryRecord } from './staffDirectoryService';
import { colors, shadow } from './theme';

function optionLabel(value: string) {
  return value.replace(/_/g, ' ');
}

function splitCodes(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
}

function joinCodes(codes: string[] = []) {
  return codes.join(', ');
}

export default function SchedulingEmployeeProfileEditorScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');

  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<StaffDirectoryRecord[]>([]);
  const [bundle, setBundle] = useState<SchedulingProfileEditorBundle | null>(null);
  const [draft, setDraft] = useState<EmployeeSchedulingProfile | null>(null);
  const [saving, setSaving] = useState(false);

  const validation = useMemo(() => {
    if (!bundle || !draft) return bundle?.validation ?? null;
    return validateSchedulingProfile(draft, bundle.employee);
  }, [bundle, draft]);

  async function runSearch() {
    const query = searchText.trim();
    if (query.length < 2) {
      Alert.alert('Search', 'Enter at least 2 characters or an employee ID.');
      return;
    }

    setSearching(true);
    try {
      const rows = await searchStaffForSchedulingProfiles(query);
      setResults(rows);
      if (rows.length === 0) {
        Alert.alert('No results', 'No staff record matched your search.');
      }
    } catch (error: any) {
      Alert.alert('Search failed', error?.message || 'Could not search Staff Directory.');
    } finally {
      setSearching(false);
    }
  }

  async function selectStaff(staff: StaffDirectoryRecord) {
    setSearching(true);
    try {
      const next = await loadSchedulingProfileForStaff(staff);
      setBundle(next);
      setDraft(next.profile);
    } catch (error: any) {
      Alert.alert('Profile load failed', error?.message || 'Could not load scheduling profile.');
    } finally {
      setSearching(false);
    }
  }

  function patchDraft(patch: Partial<EmployeeSchedulingProfile>) {
    setDraft((current) => current ? ({ ...current, ...patch }) : current);
  }

  function patchEligibility(patch: Partial<EmployeeSchedulingProfile['eligibility']>) {
    setDraft((current) => current ? ({
      ...current,
      eligibility: {
        ...current.eligibility,
        ...patch,
      },
      reviewStatus: current.reviewStatus === 'confirmed' ? 'needs_review' : current.reviewStatus,
    }) : current);
  }

  function patchDeployment(patch: Partial<EmployeeSchedulingProfile['deployment']>) {
    setDraft((current) => current ? ({
      ...current,
      deployment: {
        ...current.deployment,
        ...patch,
      },
      reviewStatus: current.reviewStatus === 'confirmed' ? 'needs_review' : current.reviewStatus,
    }) : current);
  }

  async function saveDraft() {
    if (!bundle || !draft) return;

    setSaving(true);
    try {
      await saveSchedulingProfileFromEditor(draft, bundle.staff, {
        employeeId: user?.employeeId,
        email: user?.email,
      });
      Alert.alert('Profile saved', 'Profile saved.');
      const refreshed = await loadSchedulingProfileForStaff(bundle.staff);
      setBundle(refreshed);
      setDraft(refreshed.profile);
    } catch (error: any) {
      Alert.alert('Save failed', error?.message || 'Could not save Scheduling Profile.');
    } finally {
      setSaving(false);
    }
  }

  function renderOption<T extends string>(value: T, selected: boolean, onPress: () => void) {
    return (
      <TouchableOpacity
        key={value}
        activeOpacity={0.86}
        style={[s.optionChip, selected && s.optionChipSelected]}
        onPress={onPress}
      >
        <Text style={[s.optionText, selected && s.optionTextSelected]}>{optionLabel(value)}</Text>
      </TouchableOpacity>
    );
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.blockedWrap}>
          <PremiumCard style={s.blockedCard}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.red} />
            <Text style={s.blockedTitle}>Owner access only</Text>
            <Text style={s.blockedText}>Scheduling Profile editing is restricted to Owner while the workflow is being validated.</Text>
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
        contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 120, 152) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AppHeader title="Profile Editor" subtitle="Staff Directory connected Scheduling Profiles" user={user} />

        <PremiumCard style={s.searchCard}>
          <Text style={s.cardTitle}>Find staff</Text>
          <Text style={s.cardText}>Search the live Staff Directory, then save only scheduling decisions.</Text>
          <View style={s.searchRow}>
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Name or KFMC ID"
              placeholderTextColor={colors.mutedText}
              style={s.searchInput}
              autoCapitalize="none"
              returnKeyType="search"
              onSubmitEditing={runSearch}
            />
            <TouchableOpacity style={s.searchButton} activeOpacity={0.88} disabled={searching} onPress={runSearch}>
              {searching ? <ActivityIndicator color="#fff" /> : <Ionicons name="search-outline" size={20} color="#fff" />}
            </TouchableOpacity>
          </View>
        </PremiumCard>

        {results.length > 0 ? (
          <PremiumCard style={s.resultsCard}>
            <Text style={s.sectionTitle}>Results</Text>
            {results.map((staff) => (
              <TouchableOpacity key={staff.id} activeOpacity={0.86} style={s.resultRow} onPress={() => selectStaff(staff)}>
                <View style={s.resultIcon}>
                  <Ionicons name="person-outline" size={18} color={colors.coral} />
                </View>
                <View style={s.resultCopy}>
                  <Text style={s.resultName}>{staffDisplayName(staff)}</Text>
                  <Text style={s.resultMeta}>KFMC ID {staffDisplayId(staff)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
              </TouchableOpacity>
            ))}
          </PremiumCard>
        ) : null}

        {bundle && draft ? (
          <>
            <PremiumCard style={s.identityCard}>
              <View style={s.identityTop}>
                <View style={s.identityIcon}>
                  <Ionicons name="id-card-outline" size={22} color="#fff" />
                </View>
                <View style={s.identityCopy}>
                  <Text style={s.identityName}>{staffDisplayName(bundle.staff)}</Text>
                  <Text style={s.identityMeta}>KFMC ID {draft.employeeId}</Text>
                </View>
                <View style={[s.statusPill, bundle.exists ? s.statusExisting : s.statusNew]}>
                  <Text style={[s.statusPillText, bundle.exists ? s.statusExistingText : s.statusNewText]}>
                    {bundle.exists ? 'Existing' : 'Initial'}
                  </Text>
                </View>
              </View>
              <Text style={s.identityText}>
                Staff Directory suggests: {draft.canWorkGroupsSuggested.length > 0 ? draft.canWorkGroupsSuggested.map(optionLabel).join(', ') : 'No suggested group'}.
              </Text>
            </PremiumCard>

            <PremiumCard style={s.editorCard}>
              <Text style={s.sectionTitle}>Home Group</Text>
              <View style={s.chipWrap}>
                {SCHEDULING_HOME_GROUP_OPTIONS.map((value) =>
                  renderOption(value, draft.homeGroup === value, () => {
                    patchDraft({
                      homeGroup: value,
                      reviewStatus: draft.reviewStatus === 'confirmed' ? 'needs_review' : draft.reviewStatus,
                    });
                  }),
                )}
              </View>
            </PremiumCard>

            <PremiumCard style={s.editorCard}>
              <Text style={s.sectionTitle}>Role and schedule type</Text>
              <Text style={s.label}>Role</Text>
              <View style={s.chipWrap}>
                {SCHEDULING_ROLE_OPTIONS.map((value) =>
                  renderOption(value, draft.role === value, () => patchDraft({ role: value })),
                )}
              </View>
              <Text style={s.label}>Schedule type</Text>
              <View style={s.chipWrap}>
                {SCHEDULING_TYPE_OPTIONS.map((value) =>
                  renderOption(value, draft.scheduleType === value, () => patchDraft({ scheduleType: value })),
                )}
              </View>
              <Text style={s.label}>Religion</Text>
              <View style={s.chipWrap}>
                {SCHEDULING_RELIGION_OPTIONS.map((value) =>
                  renderOption(value, draft.religionGroup === value, () => patchDraft({
                    religionGroup: value,
                    religion: value,
                  })),
                )}
              </View>
            </PremiumCard>

            <PremiumCard style={s.editorCard}>
              <Text style={s.sectionTitle}>Eligibility</Text>
              <Text style={s.label}>Preferred codes</Text>
              <TextInput
                value={joinCodes(draft.eligibility.preferredCodes)}
                onChangeText={(value) => patchEligibility({ preferredCodes: splitCodes(value) })}
                placeholder="D1, D2, N1"
                placeholderTextColor={colors.mutedText}
                style={s.textInput}
              />
              <Text style={s.label}>Excluded codes</Text>
              <TextInput
                value={joinCodes(draft.eligibility.excludedCodes)}
                onChangeText={(value) => patchEligibility({ excludedCodes: splitCodes(value) })}
                placeholder="9, 6, N"
                placeholderTextColor={colors.mutedText}
                style={s.textInput}
              />
              <View style={s.toggleRow}>
                <TouchableOpacity
                  activeOpacity={0.86}
                  style={[s.toggleButton, draft.deployment.canBedside && s.toggleButtonOn]}
                  onPress={() => patchDeployment({ canBedside: !draft.deployment.canBedside })}
                >
                  <Text style={[s.toggleText, draft.deployment.canBedside && s.toggleTextOn]}>Bedside</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.86}
                  style={[s.toggleButton, draft.deployment.canCrossCover && s.toggleButtonOn]}
                  onPress={() => patchDeployment({ canCrossCover: !draft.deployment.canCrossCover })}
                >
                  <Text style={[s.toggleText, draft.deployment.canCrossCover && s.toggleTextOn]}>Cross cover</Text>
                </TouchableOpacity>
              </View>
            </PremiumCard>

            <PremiumCard style={s.validationCard}>
              <Text style={s.sectionTitle}>Review status</Text>
              <View style={s.chipWrap}>
                {(['needs_review', 'confirmed'] as const).map((value) =>
                  renderOption(value, draft.reviewStatus === value, () => patchDraft({ reviewStatus: value })),
                )}
              </View>
              <Text style={s.validationText}>
                {(validation?.issues.length || 0) === 0
                  ? 'No validation issues in the current profile.'
                  : `${validation?.warnings.length || 0} warning(s), ${validation?.errors.length || 0} error(s).`}
              </Text>
            </PremiumCard>

            <TouchableOpacity
              activeOpacity={0.9}
              style={[s.saveButton, saving && s.saveButtonDisabled]}
              disabled={saving}
              onPress={saveDraft}
            >
              {saving ? <ActivityIndicator color="#fff" /> : <Ionicons name="save-outline" size={19} color="#fff" />}
              <Text style={s.saveButtonText}>Save Scheduling Profile</Text>
            </TouchableOpacity>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  searchCard: {
    padding: 16,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  cardText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginTop: 5,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  searchInput: {
    flex: 1,
    minHeight: 50,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream2,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  searchButton: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.soft,
  },
  resultsCard: {
    padding: 14,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
    marginBottom: 12,
  },
  resultRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(16,33,61,0.07)',
    paddingVertical: 10,
  },
  resultIcon: {
    width: 42,
    height: 42,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
  },
  resultCopy: {
    flex: 1,
    minWidth: 0,
  },
  resultName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
  },
  resultMeta: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  identityCard: {
    backgroundColor: colors.navy,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 16,
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  identityIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
  },
  identityName: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '900',
  },
  identityMeta: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  identityText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginTop: 12,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusExisting: {
    backgroundColor: colors.sageSoft,
  },
  statusNew: {
    backgroundColor: colors.amberSoft,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '900',
  },
  statusExistingText: {
    color: colors.sage,
  },
  statusNewText: {
    color: colors.amber,
  },
  editorCard: {
    padding: 16,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  optionChipSelected: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  optionText: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
  },
  optionTextSelected: {
    color: '#fff',
  },
  label: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    marginTop: 14,
    marginBottom: 8,
  },
  textInput: {
    minHeight: 50,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream2,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  toggleButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cream2,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  toggleButtonOn: {
    backgroundColor: colors.sageSoft,
    borderColor: colors.sage,
  },
  toggleText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '900',
  },
  toggleTextOn: {
    color: colors.sage,
  },
  validationCard: {
    padding: 16,
  },
  validationText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    marginTop: 12,
  },
  saveButton: {
    minHeight: 56,
    borderRadius: 20,
    backgroundColor: colors.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginBottom: 20,
    ...shadow.soft,
  },
  saveButtonDisabled: {
    opacity: 0.72,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '900',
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
  primaryButton: {
    minHeight: 50,
    minWidth: 130,
    borderRadius: 18,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
});
