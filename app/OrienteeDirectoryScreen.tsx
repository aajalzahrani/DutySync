import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import Ionicons from './icons/DutySyncIonicons';
import React, { useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { EmptyBox, PremiumCard, useDutySyncUI } from './DutySyncUI';
import DateTimePicker from './components/SemanticDateTimePicker';
import {
  OrienteeDirectoryRecord,
  OrienteeProfileInput,
  canViewOrienteeDirectory,
  createOrienteeDirectoryProfile,
  loadOrienteeDirectoryManageAccess,
  orienteeDisplayId,
  orienteeDisplayName,
  searchOrienteeDirectory,
  updateOrienteeDirectoryProfile,
} from './orienteeDirectoryService';
import { setAssignedEducator } from './educatorHub/educatorHubService';
import { loadEmployeesOnce, type Employee } from './useEmployees';
import { colors, shadow } from './theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import { isDemoUser } from './demoData';
import ProfileJourneyHero from './profile/ProfileJourneyChrome';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LEVELS: OrienteeProfileInput['level'][] = ['Beginner', 'Intermediate', 'Advance'];
const GENDERS: OrienteeProfileInput['gender'][] = ['Female', 'Male'];
const KFMC_DOMAIN = '@kfmc.med.sa';

function formatIsoDateForDisplay(value: any) {
  if (!value) return '';
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return text;
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIndex < 0 || monthIndex > 11 || !day) return text;
  return `${MONTHS[monthIndex]} ${day}, ${match[1]}`;
}

function isoFromDate(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateFromIso(value: string, fallback = new Date()) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return fallback;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function normalizeSaudiMobileClient(value: string) {
  const raw = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^\+9665\d{8}$/.test(raw)) return raw;
  if (/^009665\d{8}$/.test(raw)) return `+${raw.slice(2)}`;
  if (/^9665\d{8}$/.test(raw)) return `+${raw}`;
  if (/^05\d{8}$/.test(raw)) return `+966${raw.slice(1)}`;
  if (/^5\d{8}$/.test(raw)) return `+966${raw}`;
  return '';
}

function errorMessage(error: any, fallback: string) {
  const rawMessage = error && typeof error === 'object'
    ? (typeof error.message === 'string' ? error.message : typeof error.details === 'string' ? error.details : '')
    : '';
  const message = rawMessage.replace(/^FirebaseError:\s*/i, '').trim();
  if (/already linked|already exists|already reserved/i.test(message)) return 'That Orientee ID or email is already in use.';
  if (/activated sign-in account|email is locked/i.test(message)) return 'This email cannot be changed on this profile.';
  if (/changed\. refresh|refresh before saving|aborted/i.test(message)) return 'This profile changed while you were editing it. Refresh and try again.';
  if (/permission|authorized|read-only/i.test(message)) return 'You do not have permission to change this Orientee profile.';
  return fallback;
}

export default function OrienteeDirectoryScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const demo = isDemoUser(user);
  const staticAllowed = canViewOrienteeDirectory(user?.role);
  const [manageAccess, setManageAccess] = useState({ loaded: demo || session.isViewAsActive, canManageProfile: false, canAssignEducator: false });
  const allowed = staticAllowed || manageAccess.canManageProfile || demo;
  const canManageProfile = !demo && !session.isViewAsActive && manageAccess.canManageProfile;
  const canAssignEducator = !demo && !session.isViewAsActive && manageAccess.canAssignEducator;
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<OrienteeDirectoryRecord[]>([]);
  const [selected, setSelected] = useState<OrienteeDirectoryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit'; record?: OrienteeDirectoryRecord } | null>(null);

  useEffect(() => {
    if (demo || session.isViewAsActive) return undefined;
    let active = true;
    void loadOrienteeDirectoryManageAccess()
      .then((value) => {
        if (!active) return;
        setManageAccess({
          loaded: true,
          canManageProfile: value?.canManageProfile === true,
          canAssignEducator: value?.canAssignEducator === true,
        });
      })
      .catch(() => {
        if (active) setManageAccess({ loaded: true, canManageProfile: false, canAssignEducator: false });
      });
    return () => { active = false; };
  }, [demo, session.isViewAsActive]);

  async function runSearch() {
    if (!allowed || loading) return;
    if (searchText.trim().length < 2) {
      setSearched(true);
      setError('Enter at least two characters to search.');
      setResults([]);
      setSelected(null);
      return;
    }
    try {
      setLoading(true);
      setError('');
      setSearched(true);
      const rows = demo
        ? demoOrienteeDirectory().filter((record) => {
          const query = searchText.trim().toLowerCase();
          return `${record.id} ${orienteeDisplayName(record)}`.toLowerCase().includes(query);
        })
        : await searchOrienteeDirectory(searchText, 25);
      setResults(rows);
      setSelected(null);
    } catch (searchError) {
      console.log('Orientee directory search error:', searchError);
      setError('Could not load Orientee Directory records.');
      setResults([]);
      setSelected(null);
    } finally {
      setLoading(false);
    }
  }

  function applyUpdatedRecord(next: OrienteeDirectoryRecord) {
    setSelected(next);
    setResults((current) => {
      const exists = current.some((row) => row.id === next.id);
      return exists ? current.map((row) => row.id === next.id ? next : row) : [next, ...current];
    });
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.journeyScroll]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false}>
        <ProfileJourneyHero
          title="Orientee Directory"
          subtitle="Find, add and manage Orientees."
          eyebrow={demo ? 'DEMO TRAINING DIRECTORY' : 'TRAINING DIRECTORY'}
          kind="directory"
          tone="lavender"
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          preview={session.isViewAsActive}
        />

        {!manageAccess.loaded && !staticAllowed ? (
          <View style={s.accessLoading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /><Text style={s.accessLoadingText}>Checking directory access…</Text></View>
        ) : !allowed ? (
          <EmptyBox title="Access restricted" subtitle="You do not have access to this directory." />
        ) : (
          <>
            <PremiumCard>
              <View style={s.searchTitleRow}>
                <View style={{ flex: 1 }}><Text style={s.cardKicker}>ORIENTEE DIRECTORY</Text><Text style={s.cardTitle}>Find an Orientee</Text></View>
                {canManageProfile ? <TouchableOpacity style={s.compactAdd} onPress={() => setEditor({ mode: 'create' })}><Ionicons name="person-add-outline" size={17} color={appearanceColor("#6651C7", 'violet')} /><Text style={s.compactAddText}>ADD NEW</Text></TouchableOpacity> : null}
              </View>
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="Search by name or Orientee ID"
                placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                style={s.input}
                autoCapitalize="none"
                returnKeyType="search"
                onSubmitEditing={runSearch}
              />
              <TouchableOpacity style={[s.searchBtn, loading && { opacity: 0.6 }]} onPress={runSearch} disabled={loading} activeOpacity={0.86}>
                {loading ? <ActivityIndicator color="#fff" /> : <><Ionicons name="search-outline" size={17} color="#FFFFFF" /><Text style={s.searchText}>Search Directory</Text></>}
              </TouchableOpacity>
            </PremiumCard>

            {!!error && <EmptyBox title="Directory message" subtitle={error} />}
            {!searched && !loading && !error && <EmptyBox title="Ready to search" subtitle="Search by name or Orientee ID." />}
            {searched && !loading && !error && results.length === 0 && <EmptyBox title="No matching Orientees" subtitle="Try another name or Orientee ID." />}

            {results.length > 0 && (
              <PremiumCard>
                <Text style={s.cardKicker}>MATCHES</Text><Text style={s.cardTitle}>Results</Text>
                {results.map((record) => (
                  <TouchableOpacity key={record.id} style={[s.resultRow, selected?.id === record.id && s.resultRowActive]} onPress={() => setSelected(record)} activeOpacity={0.84}>
                    <LinearGradient colors={record.orienteeActive ? ['#25385A', '#17677A'] : ['#6D7685', '#4B5360']} style={s.avatar}><Text style={s.avatarText}>{orienteeDisplayName(record).slice(0, 1).toUpperCase()}</Text></LinearGradient>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.resultName} numberOfLines={1}>{orienteeDisplayName(record)}</Text>
                      <Text style={s.resultSub} numberOfLines={1}>Orientee ID · {orienteeDisplayId(record)}</Text>
                      <View style={s.resultMetaRow}>
                        <Text style={[s.statusText, record.orienteeActive ? s.activeText : s.inactiveText]}>{record.orienteeActive ? 'ACTIVE' : 'INACTIVE'}</Text>
                      </View>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={appearanceColor(colors.mutedText, 'secondary')} />
                  </TouchableOpacity>
                ))}
              </PremiumCard>
            )}

            {selected && (
              <OrienteeDetails
                record={selected}
                demo={demo}
                canManage={canManageProfile}
                canAssign={canAssignEducator}
                onEdit={() => setEditor({ mode: 'edit', record: selected })}
                onUpdated={applyUpdatedRecord}
              />
            )}
          </>
        )}
      </ScrollView>

      <OrienteeProfileEditor
        visible={!!editor}
        mode={editor?.mode || 'create'}
        record={editor?.record}
        onClose={() => setEditor(null)}
        onSaved={(next) => {
          applyUpdatedRecord(next);
          setEditor(null);
          setSearched(true);
          setError('');
        }}
      />
    </SafeAreaView>
  );
}

function OrienteeDetails({ record, demo, canManage, canAssign, onEdit, onUpdated }: { record: OrienteeDirectoryRecord; demo: boolean; canManage: boolean; canAssign: boolean; onEdit: () => void; onUpdated: (record: OrienteeDirectoryRecord) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles;
  const profile = record.orienteeProfile || {};
  const phone = String(record.phoneNumber || profile.phoneNumber || '').trim();
  const email = String(record.kfmcEmail || profile.kfmcEmail || profile.email || '').trim();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <>
      <PremiumCard style={s.detailCard}>
        <View style={s.detailTopRow}>
          <View style={{ flex: 1, minWidth: 0 }}><Text style={s.cardKicker}>ORIENTEE PROFILE</Text><Text style={s.detailName}>{orienteeDisplayName(record)}</Text><Text style={s.detailMeta}>Orientee ID · {orienteeDisplayId(record)}</Text></View>
          <View style={[s.statusPill, record.orienteeActive ? s.statusPillActive : s.statusPillInactive]}><Text style={[s.statusPillText, record.orienteeActive ? s.activeText : s.inactiveText]}>{record.orienteeActive ? 'ACTIVE' : 'INACTIVE'}</Text></View>
        </View>

        <View style={s.infoGrid}>
          <Info icon="people-outline" label="Gender" value={record.gender || profile.gender} />
          <Info icon="ribbon-outline" label="Level" value={record.level || profile.level} />
          <Info icon="calendar-outline" label="Start Date" value={formatIsoDateForDisplay(record.startDate || profile.startDate)} />
          <Info icon="flag-outline" label="Finish Date" value={formatIsoDateForDisplay(record.finishDate || profile.finishDate)} />
          <Info icon="call-outline" label="Mobile" value={phone} />
          <Info icon="mail-outline" label="KFMC Email" value={email} wide />
        </View>

        {canManage ? <TouchableOpacity style={s.editButton} onPress={onEdit} activeOpacity={0.86}><Ionicons name="create-outline" size={18} color="#FFFFFF" /><Text style={s.editButtonText}>Edit Profile</Text></TouchableOpacity> : null}

        <View style={s.contactRow}>
          <ContactButton icon="call-outline" label="Call" disabled={!phone} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`tel:${phone}`)} />
          <ContactButton icon="mail-outline" label="Email" disabled={!email} onPress={() => demo ? Alert.alert('Demo contact action') : Linking.openURL(`mailto:${email}`)} />
        </View>
      </PremiumCard>

      <PremiumCard style={s.educatorCard}>
        <View style={s.educatorCardTop}>
          <LinearGradient colors={['#6651C7', '#4B6FA8']} style={s.educatorIcon}><Ionicons name="school-outline" size={22} color="#FFFFFF" /></LinearGradient>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.educatorKicker}>ASSIGNED EDUCATOR</Text>
            <Text style={s.educatorName}>{record.assignedEducatorName || 'Not assigned yet'}</Text>
            <Text style={s.educatorMeta}>{record.assignedEducatorEmployeeId ? `Employee ${record.assignedEducatorEmployeeId}` : 'Not assigned'}</Text>
          </View>
        </View>
        {canAssign ? (
          <TouchableOpacity style={s.assignButton} onPress={() => setPickerOpen(true)} activeOpacity={0.86}>
            <Ionicons name={record.assignedEducatorEmployeeId ? 'swap-horizontal-outline' : 'person-add-outline'} size={18} color="#FFFFFF" />
            <Text style={s.assignButtonText}>{record.assignedEducatorEmployeeId ? 'Change Assigned Educator' : 'Assign Educator'}</Text>
          </TouchableOpacity>
        ) : (
          <View style={s.assignmentReadOnly}><Text style={s.assignmentReadOnlyText}>View only</Text></View>
        )}
      </PremiumCard>

      <EducatorPickerModal visible={pickerOpen} orientee={record} onClose={() => setPickerOpen(false)} onUpdated={(next) => { onUpdated(next); setPickerOpen(false); }} />
    </>
  );
}

type EditorForm = {
  idDigits: string;
  displayName: string;
  kfmcEmail: string;
  level: OrienteeProfileInput['level'] | '';
  gender: OrienteeProfileInput['gender'] | '';
  phoneNumber: string;
  startDate: string;
  finishDate: string;
  assignedEducatorEmployeeId: string;
  assignedEducatorName: string;
};

function makeEditorForm(record?: OrienteeDirectoryRecord): EditorForm {
  const id = orienteeDisplayId(record || ({} as OrienteeDirectoryRecord));
  return {
    idDigits: id.replace(/^A/i, '').replace(/\D/g, ''),
    displayName: String(record?.displayName || record?.orienteeProfile?.displayName || ''),
    kfmcEmail: String(record?.kfmcEmail || record?.orienteeProfile?.kfmcEmail || record?.orienteeProfile?.email || '').toLowerCase(),
    level: (LEVELS.includes(record?.level as any) ? record?.level : '') as EditorForm['level'],
    gender: (GENDERS.includes(record?.gender as any) ? record?.gender : '') as EditorForm['gender'],
    phoneNumber: String(record?.phoneNumber || record?.orienteeProfile?.phoneNumber || ''),
    startDate: String(record?.startDate || record?.orienteeProfile?.startDate || ''),
    finishDate: String(record?.finishDate || record?.orienteeProfile?.finishDate || ''),
    assignedEducatorEmployeeId: String(record?.assignedEducatorEmployeeId || ''),
    assignedEducatorName: String(record?.assignedEducatorName || ''),
  };
}

function OrienteeProfileEditor({ visible, mode, record, onClose, onSaved }: { visible: boolean; mode: 'create' | 'edit'; record?: OrienteeDirectoryRecord; onClose: () => void; onSaved: (record: OrienteeDirectoryRecord) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles;
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width < 520;
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<EditorForm>(() => makeEditorForm(record));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [datePicker, setDatePicker] = useState<'startDate' | 'finishDate' | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [employeeListOpen, setEmployeeListOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStep(0);
    setForm(makeEditorForm(record));
    setSaving(false);
    setError('');
    setDatePicker(null);
    setEmployeeQuery('');
    setEmployeeListOpen(false);
  }, [visible, mode, record?.id]);

  useEffect(() => {
    if (!visible || mode !== 'create' || step !== 2 || employees.length || employeesLoading) return;
    let active = true;
    setEmployeesLoading(true);
    void loadEmployeesOnce(true, 500)
      .then((rows) => {
        if (active) setEmployees(rows.filter((row) => row.isActive !== false && !!String(row.employeeId || '').trim()));
      })
      .catch(() => { if (active) setError('Could not load active employees. You can continue without assigning an Educator.'); })
      .finally(() => { if (active) setEmployeesLoading(false); });
    return () => { active = false; };
  }, [visible, mode, step, employees.length, employeesLoading]);

  const emailIsLegacy = mode === 'edit' && !!form.kfmcEmail && !form.kfmcEmail.endsWith(KFMC_DOMAIN);
  const filteredEmployees = useMemo(() => {
    const q = employeeQuery.trim().toLowerCase();
    const list = q ? employees.filter((row) => `${row.fullName || row.employeeName || ''} ${row.employeeId || ''} ${row.department || ''}`.toLowerCase().includes(q)) : employees;
    return list.slice(0, 30);
  }, [employees, employeeQuery]);

  function patch(next: Partial<EditorForm>) {
    setForm((current) => ({ ...current, ...next }));
    setError('');
  }

  function validate(nextStep = step) {
    if (nextStep === 0) {
      if (mode === 'create' && !/^\d+$/.test(form.idDigits)) return 'Enter the numeric part of the Orientee ID.';
      if (form.displayName.trim().replace(/\s+/g, ' ').length < 2) return 'Enter the Orientee full name.';
      const email = form.kfmcEmail.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Enter a valid email address.';
      if (mode === 'create' && !email.endsWith(KFMC_DOMAIN)) return `New Orientee email must use ${KFMC_DOMAIN}.`;
    }
    if (nextStep === 1) {
      if (!LEVELS.includes(form.level as any)) return 'Choose the training level.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(form.finishDate)) return 'Choose Start Date and Finish Date.';
      if (form.finishDate < form.startDate) return 'Finish Date cannot be before Start Date.';
    }
    if (nextStep === 2) {
      if (!GENDERS.includes(form.gender as any)) return 'Choose Male or Female.';
      if (!normalizeSaudiMobileClient(form.phoneNumber)) return 'Enter a valid Saudi mobile number.';
    }
    return '';
  }

  function next() {
    const issue = validate(step);
    if (issue) { setError(issue); return; }
    setStep((current) => Math.min(3, current + 1));
    setError('');
  }

  function back() {
    if (step === 0) { onClose(); return; }
    setStep((current) => Math.max(0, current - 1));
    setError('');
  }

  function selectDate(field: 'startDate' | 'finishDate', event: any, nextDate?: Date) {
    if (Platform.OS !== 'ios') setDatePicker(null);
    if (event?.type === 'dismissed' || !nextDate) return;
    patch({ [field]: isoFromDate(nextDate) } as Partial<EditorForm>);
  }

  async function save() {
    if (saving) return;
    for (const targetStep of [0, 1, 2]) {
      const issue = validate(targetStep);
      if (issue) { setStep(targetStep); setError(issue); return; }
    }
    const phone = normalizeSaudiMobileClient(form.phoneNumber);
    if (!phone) { setStep(2); setError('Enter a valid Saudi mobile number.'); return; }
    const profile: OrienteeProfileInput = {
      displayName: form.displayName.trim().replace(/\s+/g, ' '),
      gender: form.gender as OrienteeProfileInput['gender'],
      level: form.level as OrienteeProfileInput['level'],
      phoneNumber: phone,
      kfmcEmail: form.kfmcEmail.trim().toLowerCase(),
      startDate: form.startDate,
      finishDate: form.finishDate,
    };
    setSaving(true); setError('');
    try {
      if (mode === 'create') {
        const result = await createOrienteeDirectoryProfile({
          orienteeId: `A${form.idDigits}`,
          ...profile,
          ...(form.assignedEducatorEmployeeId ? { assignedEducatorEmployeeId: form.assignedEducatorEmployeeId } : {}),
        });
        onSaved(result.orientee);
        Alert.alert('Orientee created', `${orienteeDisplayName(result.orientee)} was added successfully.`);
      } else if (record) {
        const result = await updateOrienteeDirectoryProfile({
          directoryId: record.id,
          expectedRevision: Number(record.profileRevision || 0),
          ...profile,
        });
        onSaved(result.orientee);
        Alert.alert('Profile saved', 'The Orientee profile was updated successfully.');
      }
    } catch (saveError: any) {
      console.log('Orientee profile save error:', saveError);
      setError(errorMessage(saveError, mode === 'create' ? 'Could not create this Orientee. No profile was created.' : 'Could not save this profile. No changes were applied.'));
    } finally {
      setSaving(false);
    }
  }

  const steps = ['Identity', 'Training', 'Profile', 'Review'];
  const title = mode === 'create' ? 'Add Orientee' : 'Edit Orientee';
  const orienteeId = mode === 'create' ? `A${form.idDigits}` : orienteeDisplayId(record || ({} as OrienteeDirectoryRecord));

  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" statusBarTranslucent={Platform.OS === 'android'} onRequestClose={onClose}>
    <SafeAreaView style={s.editorSafe} edges={['top']}>
      <LinearGradient colors={[colors.navy, '#3D477D', '#17677A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.editorHeader}>
        <View style={s.editorHeaderTop}><TouchableOpacity style={s.editorClose} onPress={onClose} disabled={saving}><Ionicons name="close" size={20} color="#FFFFFF" /></TouchableOpacity><Text style={s.editorHeaderLabel}>ORIENTEE PROFILE</Text></View>
        <Text style={s.editorTitle}>{title}</Text><Text style={s.editorSubtitle}>{mode === 'create' ? 'Enter the details below.' : 'Update the details below.'}</Text>
        <View style={s.stepTrack}>{steps.map((label, index) => <View key={label} style={s.stepItem}><View style={[s.stepDot, index <= step && s.stepDotOn]}><Text style={[s.stepDotText, index <= step && s.stepDotTextOn]}>{index < step ? '✓' : index + 1}</Text></View><Text numberOfLines={1} style={[s.stepText, index === step && s.stepTextOn]}>{label}</Text></View>)}</View>
      </LinearGradient>

      <KeyboardAvoidingView style={s.editorKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
      <ScrollView contentContainerStyle={[s.editorScroll, { paddingBottom: 28 + Math.max(insets.bottom, 8) }]} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} showsVerticalScrollIndicator={false}>
        {!!error && <View style={s.editorError}><Ionicons name="alert-circle-outline" size={18} color={appearanceColor("#A8473D", 'danger')} /><Text style={s.editorErrorText}>{error}</Text></View>}

        {step === 0 ? <PremiumCard>
          <Text style={s.cardKicker}>STEP 1 · IDENTITY</Text><Text style={s.editorSectionTitle}>Who is this Orientee?</Text><Text style={s.editorSectionCopy}>Enter the Orientee ID, full name and KFMC email.</Text>
          <FieldLabel label="ORIENTEE ID" required />
          {mode === 'create' ? <View style={s.idComposer}><View style={s.idPrefix}><Text style={s.idPrefixText}>A</Text></View><TextInput value={form.idDigits} onChangeText={(value) => patch({ idDigits: value.replace(/\D/g, '').slice(0, 20) })} placeholder="260021" placeholderTextColor={appearanceColor("#97A1AD", 'placeholder')} keyboardType="number-pad" style={s.idInput} /></View> : <View style={s.lockedField}><Ionicons name="lock-closed-outline" size={17} color={appearanceColor("#52647C", 'secondary')} /><Text style={s.lockedFieldValue}>{orienteeId}</Text><Text style={s.lockedTag}>LOCKED</Text></View>}
          <FieldLabel label="FULL NAME" required /><TextInput value={form.displayName} onChangeText={(value) => patch({ displayName: value })} placeholder="Full name" placeholderTextColor={appearanceColor("#97A1AD", 'placeholder')} autoCapitalize="words" style={s.editorInput} />
          <FieldLabel label="KFMC EMAIL" required />
          {mode === 'create' ? <View style={s.emailComposer}><TextInput value={form.kfmcEmail.replace(new RegExp(`${KFMC_DOMAIN.replace(/\./g, '\\.')}$`, 'i'), '')} onChangeText={(value) => patch({ kfmcEmail: `${value.replace(/\s|@/g, '').toLowerCase()}${KFMC_DOMAIN}` })} placeholder="username" placeholderTextColor={appearanceColor("#97A1AD", 'placeholder')} autoCapitalize="none" keyboardType="email-address" style={s.emailLocalInput} /><View style={s.emailDomain}><Text style={s.emailDomainText}>{KFMC_DOMAIN}</Text></View></View> : <><TextInput value={form.kfmcEmail} onChangeText={(value) => patch({ kfmcEmail: value.toLowerCase().replace(/\s/g, '') })} placeholder="name@kfmc.med.sa" placeholderTextColor={appearanceColor("#97A1AD", 'placeholder')} autoCapitalize="none" keyboardType="email-address" style={s.editorInput} />{emailIsLegacy ? <View style={s.legacyEmailCallout}><Ionicons name="information-circle-outline" size={16} color={appearanceColor("#986E3C", 'warning')} /><Text style={s.legacyEmailText}>This email can stay as it is. If you change it, use {KFMC_DOMAIN}.</Text></View> : null}</>}
        </PremiumCard> : null}

        {step === 1 ? <PremiumCard>
          <Text style={s.cardKicker}>STEP 2 · TRAINING</Text><Text style={s.editorSectionTitle}>Training window</Text><Text style={s.editorSectionCopy}>Choose the training level and dates.</Text>
          <FieldLabel label="LEVEL" required /><View style={s.choiceGrid}>{LEVELS.map((level) => <ChoiceChip key={level} label={level} selected={form.level === level} onPress={() => patch({ level })} icon={level === 'Beginner' ? 'leaf-outline' : level === 'Intermediate' ? 'trending-up-outline' : 'diamond-outline'} />)}</View>
          <FieldLabel label="START DATE" required /><DateField value={form.startDate} placeholder="Choose start date" onPress={() => setDatePicker('startDate')} />
          <FieldLabel label="FINISH DATE" required /><DateField value={form.finishDate} placeholder="Choose finish date" onPress={() => setDatePicker('finishDate')} />
          {form.startDate && form.finishDate ? <View style={[s.derivedStatus, form.finishDate >= form.startDate ? s.derivedStatusGood : s.derivedStatusBad]}><Ionicons name={form.finishDate >= form.startDate ? 'checkmark-circle-outline' : 'alert-circle-outline'} size={17} color={form.finishDate >= form.startDate ? appearanceColor('#2F7659', 'success') : appearanceColor('#A8473D', 'danger')} /><Text style={[s.derivedStatusText, { color: form.finishDate >= form.startDate ? appearanceColor('#2F7659', 'success') : appearanceColor('#A8473D', 'danger') }]}>{form.finishDate >= form.startDate ? 'Dates look good.' : 'Finish Date must be on or after Start Date.'}</Text></View> : null}
          {datePicker ? <View style={s.datePickerWrap}><DateTimePicker value={dateFromIso(form[datePicker])} mode="date" display={Platform.OS === 'ios' ? 'spinner' : 'default'} onChange={(event: any, nextDate?: Date) => selectDate(datePicker, event, nextDate)} />{Platform.OS === 'ios' ? <TouchableOpacity style={s.dateDone} onPress={() => setDatePicker(null)}><Text style={s.dateDoneText}>Done</Text></TouchableOpacity> : null}</View> : null}
        </PremiumCard> : null}

        {step === 2 ? <PremiumCard>
          <Text style={s.cardKicker}>STEP 3 · PROFILE</Text><Text style={s.editorSectionTitle}>Contact Details</Text><Text style={s.editorSectionCopy}>Add the mobile number and select gender.</Text>
          <FieldLabel label="GENDER" required /><View style={s.choiceGrid}>{GENDERS.map((gender) => <ChoiceChip key={gender} label={gender} selected={form.gender === gender} onPress={() => patch({ gender })} icon="person-outline" />)}</View>
          <FieldLabel label="MOBILE" required /><View style={s.phoneField}><View style={s.phonePrefix}><Ionicons name="call-outline" size={17} color={appearanceColor("#17677A", 'success')} /></View><TextInput value={form.phoneNumber} onChangeText={(value) => patch({ phoneNumber: value })} placeholder="05XXXXXXXX or +9665XXXXXXXX" placeholderTextColor={appearanceColor("#97A1AD", 'placeholder')} keyboardType="phone-pad" style={s.phoneInput} /></View>
          {normalizeSaudiMobileClient(form.phoneNumber) ? <Text style={s.normalizedHint}>Mobile number looks good.</Text> : <Text style={s.fieldHint}>Accepted: 05XXXXXXXX, 5XXXXXXXX or +9665XXXXXXXX.</Text>}

          {mode === 'create' ? <View style={s.optionalEducatorBox}><View style={s.optionalEducatorHeader}><View style={s.optionalEducatorIcon}><Ionicons name="school-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1 }}><Text style={s.optionalEducatorTitle}>Assigned Educator · Optional</Text><Text style={s.optionalEducatorCopy}>{form.assignedEducatorName || 'No Educator selected. You can assign one later.'}</Text></View>{form.assignedEducatorEmployeeId ? <TouchableOpacity onPress={() => patch({ assignedEducatorEmployeeId: '', assignedEducatorName: '' })}><Ionicons name="close-circle" size={20} color={appearanceColor("#9A6B62", 'warning')} /></TouchableOpacity> : null}</View><TouchableOpacity style={s.educatorSelectButton} onPress={() => setEmployeeListOpen((value) => !value)}><Ionicons name={form.assignedEducatorEmployeeId ? 'swap-horizontal-outline' : 'person-add-outline'} size={17} color={appearanceColor("#6651C7", 'violet')} /><Text style={s.educatorSelectText}>{form.assignedEducatorEmployeeId ? 'Change selection' : 'Choose active employee'}</Text><Ionicons name={employeeListOpen ? 'chevron-up' : 'chevron-down'} size={17} color={appearanceColor("#6651C7", 'violet')} /></TouchableOpacity>{employeeListOpen ? <><View style={s.inlineEmployeeSearch}><Ionicons name="search-outline" size={17} color={appearanceColor(colors.mutedText, 'secondary')} /><TextInput value={employeeQuery} onChangeText={setEmployeeQuery} placeholder="Search employee name or ID" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.inlineEmployeeInput} /></View>{employeesLoading ? <View style={s.employeeInlineLoading}><ActivityIndicator color={appearanceColor("#6651C7", 'violet')} /></View> : <View style={s.inlineEmployeeList}>{filteredEmployees.map((employee) => { const employeeId = String(employee.employeeId || '').trim(); const selected = form.assignedEducatorEmployeeId === employeeId; return <TouchableOpacity key={`${employee.id}:${employeeId}`} style={[s.inlineEmployeeRow, selected && s.inlineEmployeeRowOn]} onPress={() => { patch({ assignedEducatorEmployeeId: employeeId, assignedEducatorName: String(employee.fullName || employee.employeeName || `Employee ${employeeId}`) }); setEmployeeListOpen(false); }}><View style={s.inlineEmployeeAvatar}><Text style={s.inlineEmployeeAvatarText}>{String(employee.fullName || employee.employeeName || employeeId).slice(0, 1).toUpperCase()}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.inlineEmployeeName} numberOfLines={1}>{employee.fullName || employee.employeeName || `Employee ${employeeId}`}</Text><Text style={s.inlineEmployeeMeta} numberOfLines={1}>{[`ID ${employeeId}`, employee.department].filter(Boolean).join(' · ')}</Text></View>{selected ? <Ionicons name="checkmark-circle" size={20} color={appearanceColor("#2F7659", 'success')} /> : <Ionicons name="chevron-forward" size={18} color={appearanceColor("#8C97A5", 'secondary')} />}</TouchableOpacity>; })}</View>}</> : null}</View> : <View style={s.editEducatorNote}><Ionicons name="school-outline" size={17} color={appearanceColor("#6651C7", 'violet')} /><Text style={s.editEducatorNoteText}>Assigned Educator can be changed from the profile after saving.</Text></View>}
        </PremiumCard> : null}

        {step === 3 ? <>
          <LinearGradient colors={[appearance.color('#F4F2FF', 'violetSoft'), appearance.color('#F2F7FA', 'surface')]} style={s.reviewSummary}>
            <View style={s.reviewSummaryIcon}><Ionicons name="checkmark-done-outline" size={22} color={appearance.color('#6651C7', 'violet')} /></View><View style={{ flex: 1 }}><Text style={s.reviewSummaryTitle}>Review details</Text><Text style={s.reviewSummaryCopy}>Check everything before saving.</Text></View>
          </LinearGradient>
          <PremiumCard>
            <Text style={s.cardKicker}>STEP 4 · REVIEW</Text><Text style={s.editorSectionTitle}>{form.displayName.trim() || 'Orientee profile'}</Text>
            <View style={s.reviewGrid}>
              <ReviewItem label="Orientee ID" value={orienteeId} icon="key-outline" />
              <ReviewItem label="Email" value={form.kfmcEmail} icon="mail-outline" />
              <ReviewItem label="Mobile" value={normalizeSaudiMobileClient(form.phoneNumber) || form.phoneNumber} icon="call-outline" />
              <ReviewItem label="Gender" value={form.gender} icon="person-outline" />
              <ReviewItem label="Level" value={form.level} icon="ribbon-outline" />
              <ReviewItem label="Training" value={`${formatIsoDateForDisplay(form.startDate)} → ${formatIsoDateForDisplay(form.finishDate)}`} icon="calendar-outline" wide />
              {mode === 'create' ? <ReviewItem label="Assigned Educator" value={form.assignedEducatorName || 'Not assigned'} icon="school-outline" wide /> : null}
            </View>
          </PremiumCard>
        </> : null}
      </ScrollView>

      <View style={[s.editorFooter, compact && s.editorFooterCompact, { paddingBottom: Math.max(10, insets.bottom) }]}>
        <TouchableOpacity style={s.editorBackButton} onPress={back} disabled={saving}><Ionicons name={step === 0 ? 'close-outline' : 'arrow-back-outline'} size={18} color={appearanceColor("#52647C", 'secondary')} /><Text style={s.editorBackText}>{step === 0 ? 'Cancel' : 'Back'}</Text></TouchableOpacity>
        {step < 3 ? <TouchableOpacity style={s.editorNextButton} onPress={next} disabled={saving}><Text style={s.editorNextText}>Continue</Text><Ionicons name="arrow-forward" size={18} color="#FFFFFF" /></TouchableOpacity> : <TouchableOpacity style={[s.editorSaveButton, saving && { opacity: 0.6 }]} onPress={() => void save()} disabled={saving}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <><Ionicons name={mode === 'create' ? 'person-add-outline' : 'checkmark-circle-outline'} size={18} color="#FFFFFF" /><Text style={s.editorSaveText}>{mode === 'create' ? 'Create Orientee' : 'Save Profile'}</Text></>}</TouchableOpacity>}
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}

function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <View style={s.fieldLabelRow}><Text style={s.fieldLabel}>{label}</Text>{required ? <Text style={s.requiredLabel}>REQUIRED</Text> : null}</View>; }

function ChoiceChip({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon: any }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <TouchableOpacity style={[s.choiceChip, selected && s.choiceChipOn]} onPress={onPress} activeOpacity={0.84}><View style={[s.choiceIcon, selected && s.choiceIconOn]}><Ionicons name={icon} size={17} color={selected ? '#FFFFFF' : appearanceColor('#6651C7', 'violet')} /></View><Text style={[s.choiceText, selected && s.choiceTextOn]}>{label}</Text>{selected ? <Ionicons name="checkmark-circle" size={18} color={appearanceColor("#2F7659", 'success')} /> : null}</TouchableOpacity>; }

function DateField({ value, placeholder, onPress }: { value: string; placeholder: string; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <TouchableOpacity style={s.dateField} onPress={onPress} activeOpacity={0.84}><View style={s.dateIcon}><Ionicons name="calendar-outline" size={18} color={appearanceColor("#6651C7", 'violet')} /></View><Text style={[s.dateValue, !value && { color: appearanceColor('#97A1AD', 'placeholder') }]}>{value ? formatIsoDateForDisplay(value) : placeholder}</Text><Ionicons name="chevron-down" size={17} color={appearanceColor("#8A96A4", 'secondary')} /></TouchableOpacity>; }

function ReviewItem({ label, value, icon, wide }: { label: string; value: any; icon: any; wide?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <View style={[s.reviewItem, wide && s.reviewItemWide]}><View style={s.reviewItemIcon}><Ionicons name={icon} size={16} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.reviewItemLabel}>{label}</Text><Text style={s.reviewItemValue} numberOfLines={2}>{String(value || 'Not set')}</Text></View></View>; }

function EducatorPickerModal({ visible, orientee, onClose, onUpdated }: { visible: boolean; orientee: OrienteeDirectoryRecord; onClose: () => void; onUpdated: (record: OrienteeDirectoryRecord) => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles;
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true); setError(''); setQuery('');
    void loadEmployeesOnce(true, 500)
      .then((rows) => { if (active) setEmployees(rows.filter((row) => row.isActive !== false && !!String(row.employeeId || '').trim())); })
      .catch(() => { if (active) setError('Could not load active employees.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees.slice(0, 80);
    return employees.filter((row) => `${row.fullName || row.employeeName || ''} ${row.employeeId || ''} ${row.department || ''}`.toLowerCase().includes(q)).slice(0, 80);
  }, [employees, query]);

  async function choose(employee: Employee) {
    if (savingId) return;
    const employeeId = String(employee.employeeId || '').trim();
    if (!employeeId) return;
    setSavingId(employeeId); setError('');
    try {
      const result = await setAssignedEducator({ directoryId: orientee.id, employeeId });
      const next = { ...orientee, ...result.orientee, id: orientee.id, assignedEducatorEmployeeId: result.assignedEducator.employeeId, assignedEducatorName: result.assignedEducator.name, assignedEducatorAssignedAtMs: result.assignedEducator.assignedAtMs } as OrienteeDirectoryRecord;
      onUpdated(next);
      Alert.alert('Assigned Educator updated', `${result.assignedEducator.name} is now assigned to ${orienteeDisplayName(orientee)}.`);
    } catch (saveError: any) {
      console.log('Assigned Educator update error:', saveError); setError('Could not update Assigned Educator. Please try again.');
    } finally { setSavingId(''); }
  }

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={s.modalBackdrop}>
      <SafeAreaView style={s.modalSafe} edges={['top','bottom']}>
        <View style={s.modalSheet}>
          <View style={s.modalHandle} />
          <View style={s.modalHeader}>
            <View style={{ flex: 1 }}><Text style={s.modalKicker}>EDUCATOR DIRECTORY</Text><Text style={s.modalTitle}>Assign Educator</Text><Text style={s.modalSubtitle}>{orienteeDisplayName(orientee)}</Text></View>
            <TouchableOpacity style={s.closeButton} onPress={onClose}><Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')} /></TouchableOpacity>
          </View>
          <View style={s.searchField}><Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} /><TextInput value={query} onChangeText={setQuery} placeholder="Search active employees" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchFieldInput} autoCapitalize="none" /></View>
          {!!error && <View style={s.pickerError}><Ionicons name="alert-circle-outline" size={17} color={appearanceColor("#A8473D", 'danger')} /><Text style={s.pickerErrorText}>{error}</Text></View>}
          {loading ? <View style={s.pickerLoading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /><Text style={s.accessLoadingText}>Loading active employees…</Text></View> : (
            <ScrollView style={s.employeeList} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
              {filtered.map((employee) => {
                const employeeId = String(employee.employeeId || '').trim();
                const current = employeeId === String(orientee.assignedEducatorEmployeeId || '').trim();
                const saving = savingId === employeeId;
                return <TouchableOpacity key={`${employee.id}:${employeeId}`} style={[s.employeeRow, current && s.employeeRowCurrent]} onPress={() => void choose(employee)} disabled={!!savingId || current} activeOpacity={0.84}>
                  <View style={s.employeeAvatar}><Text style={s.employeeAvatarText}>{String(employee.fullName || employee.employeeName || employeeId).slice(0,1).toUpperCase()}</Text></View>
                  <View style={{ flex:1,minWidth:0 }}><Text style={s.employeeName} numberOfLines={1}>{employee.fullName || employee.employeeName || `Employee ${employeeId}`}</Text><Text style={s.employeeMeta} numberOfLines={1}>{[`ID ${employeeId}`, employee.department].filter(Boolean).join(' · ')}</Text></View>
                  {saving ? <ActivityIndicator color={appearanceColor(colors.purple, 'violet')} /> : current ? <View style={s.currentPill}><Text style={s.currentPillText}>CURRENT</Text></View> : <Ionicons name="chevron-forward" size={19} color={appearanceColor("#8692A0", 'secondary')} />}
                </TouchableOpacity>;
              })}
              {!filtered.length ? <EmptyBox title="No active employees" subtitle="Try another name or employee ID." /> : null}
            </ScrollView>
          )}
        </View>
      </SafeAreaView>
    </View>
  </Modal>;
}

function demoOrienteeDirectory(): OrienteeDirectoryRecord[] {
  return [
    { id: 'DEMO-ORIENTEE-0001', orienteeId: 'DEMO-ORIENTEE-0001', displayName: 'Demo Orientee 01', orienteeActive: true, phoneNumber: '0000000401', kfmcEmail: 'demo.orientee01@example.invalid', gender: 'Female', level: 'Intern', startDate: '2026-07-01', finishDate: '2026-09-30', assignedEducatorEmployeeId: 'DEMO-EDU-01', assignedEducatorName: 'Demo Educator', orienteeProfile: {} } as OrienteeDirectoryRecord,
    { id: 'DEMO-ORIENTEE-0002', orienteeId: 'DEMO-ORIENTEE-0002', displayName: 'Demo Orientee 02', orienteeActive: true, phoneNumber: '0000000402', kfmcEmail: 'demo.orientee02@example.invalid', gender: 'Male', level: 'Intern', startDate: '2026-07-01', finishDate: '2026-09-30', orienteeProfile: {} } as OrienteeDirectoryRecord,
  ];
}

function Info({ icon, label, value, wide }: { icon: any; label: string; value: any; wide?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <View style={[s.infoItem, wide && s.infoItemWide]}><View style={s.infoIcon}><Ionicons name={icon} size={16} color={appearanceColor("#6651C7", 'violet')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue} numberOfLines={2}>{value ? String(value) : 'Not available'}</Text></View></View>; }
function ContactButton({ icon, label, disabled, onPress }: { icon: any; label: string; disabled?: boolean; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.orienteeDirectory);
  const s = appearance.styles; return <TouchableOpacity style={[s.contactBtn, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.85}><Ionicons name={icon} size={19} color="#fff" /><Text style={s.contactText}>{label}</Text></TouchableOpacity>; }

const baseReviewedStyles = StyleSheet.create({
  journeyScroll: { width: '100%', maxWidth: 980, alignSelf: 'center', paddingTop: 8, paddingBottom: 24 },
  accessLoading: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 9 }, accessLoadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  manageHero: { borderRadius: 30, padding: 18, minHeight: 235, marginBottom: 13, overflow: 'hidden', ...shadow.soft }, manageOrbA: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -80, top: -100, backgroundColor: 'rgba(255,255,255,.08)' }, manageOrbB: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -70, bottom: -80, backgroundColor: 'rgba(123,227,207,.09)' }, manageTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, manageIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: 'rgba(255,255,255,.13)', alignItems: 'center', justifyContent: 'center' }, appOwnedPill: { minHeight: 30, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.12)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }, liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#7CE0C4' }, appOwnedPillText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900', letterSpacing: .6 }, manageTitle: { color: '#FFFFFF', fontSize: 24, lineHeight: 29, fontWeight: '900', marginTop: 18 }, manageCopy: { color: 'rgba(255,255,255,.72)', fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 6, maxWidth: 700 }, addHeroButton: { minHeight: 54, borderRadius: 18, backgroundColor: '#FFFFFF', paddingHorizontal: 12, marginTop: 17, flexDirection: 'row', alignItems: 'center', gap: 9 }, addHeroIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#EAF4F2', alignItems: 'center', justifyContent: 'center' }, addHeroText: { flex: 1, color: '#24304D', fontSize: 12.5, fontWeight: '900' },
  cardKicker: { color: '#6651C7', fontSize: 8.5, fontWeight: '900', letterSpacing: .75 }, cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 3, marginBottom: 10 }, searchTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, compactAdd: { minHeight: 36, borderRadius: 999, backgroundColor: '#F0EDFF', paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 5 }, compactAddText: { color: '#6651C7', fontSize: 8.5, fontWeight: '900', letterSpacing: .5 }, input: { minHeight: 50, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 14, color: colors.text, fontSize: 14, fontWeight: '800', marginBottom: 10 }, searchBtn: { minHeight: 48, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, searchText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 68, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' }, resultRowActive: { backgroundColor: '#F0F5FA', marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 16, borderBottomWidth: 0 }, avatar: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#fff', fontSize: 16, fontWeight: '900' }, resultName: { color: colors.text, fontSize: 15, fontWeight: '900' }, resultSub: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 3 }, resultMetaRow: { flexDirection:'row',alignItems:'center',minWidth:0, marginTop: 4 }, statusText: { fontSize: 9, fontWeight: '900', letterSpacing: .5 }, activeText: { color: '#2F7659' }, inactiveText: { color: '#A8473D' }, managedMini: { color:'#17677A',fontSize:8.5,fontWeight:'900',letterSpacing:.25 }, legacyMini: { color:'#9A7043',fontSize:8.5,fontWeight:'900',letterSpacing:.25 },
  detailCard: { overflow: 'hidden' }, detailTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, detailName: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 3 }, detailMeta: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 4 }, detailTimestamp: { color: '#83909D', fontSize: 9.5, fontWeight: '700', marginTop: 6 }, statusPill: { minHeight: 30, borderRadius: 999, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1 }, statusPillActive: { backgroundColor: '#EFF8F5', borderColor: '#CBE7DE' }, statusPillInactive: { backgroundColor: '#FFF2F0', borderColor: '#F0D5D0' }, statusPillText: { fontSize: 8.5, fontWeight: '900', letterSpacing: .45 }, sourceBadge: { minHeight: 32, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1 }, sourceBadgeManaged: { backgroundColor: '#ECF7F5', borderColor: '#CDE7E2' }, sourceBadgeLegacy: { backgroundColor: '#FFF7EC', borderColor: '#F0DEC2' }, sourceBadgeText: { fontSize: 8.5, fontWeight: '900', letterSpacing: .45 }, sourceBadgeTextManaged: { color: '#17677A' }, sourceBadgeTextLegacy: { color: '#9A7043' }, adoptionCallout: { marginTop: 14, borderRadius: 18, backgroundColor: '#F4F1FF', borderWidth: 1, borderColor: '#E2DBFF', padding: 11, flexDirection: 'row', gap: 9, alignItems: 'flex-start' }, adoptionTitle: { color: '#6651C7', fontSize: 10.5, fontWeight: '900' }, adoptionCopy: { color: '#625B7C', fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, infoGrid: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, infoItem: { width: '48.5%', minHeight: 58, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FAFBFC', padding: 9, flexDirection: 'row', alignItems: 'center', gap: 8 }, infoItemWide: { width: '100%' }, infoIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, infoLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '900', letterSpacing: .35 }, infoValue: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 4 }, editButton: { minHeight: 48, borderRadius: 16, backgroundColor: '#6651C7', marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, editButtonText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' }, contactRow: { flexDirection: 'row', gap: 10, marginTop: 10 }, contactBtn: { flex: 1, minHeight: 46, borderRadius: 16, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, contactText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  educatorCard:{overflow:'hidden'}, educatorCardTop:{flexDirection:'row',gap:12,alignItems:'center'}, educatorIcon:{width:44,height:44,borderRadius:15,alignItems:'center',justifyContent:'center'}, educatorKicker:{color:'#6651C7',fontSize:9.5,fontWeight:'900',letterSpacing:.9}, educatorName:{color:colors.text,fontSize:17,fontWeight:'900',marginTop:3}, educatorMeta:{color:colors.mutedText,fontSize:10.5,fontWeight:'700',marginTop:3}, effectiveCallout:{marginTop:14,borderRadius:16,backgroundColor:'#F2F5FA',padding:11,flexDirection:'row',gap:8,alignItems:'flex-start'}, effectiveText:{flex:1,color:'#516278',fontSize:10.5,lineHeight:15,fontWeight:'700'}, assignButton:{minHeight:47,borderRadius:16,backgroundColor:'#17677A',marginTop:13,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8}, assignButtonText:{color:'#FFFFFF',fontSize:11.5,fontWeight:'900'}, assignmentReadOnly:{marginTop:12,flexDirection:'row',gap:7,alignItems:'flex-start'}, assignmentReadOnlyText:{flex:1,color:'#718097',fontSize:9.8,lineHeight:14,fontWeight:'700'},
  editorSafe: { flex: 1, backgroundColor: '#F7F8FA' }, editorKeyboard: { flex: 1 }, editorHeader: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14, overflow: 'hidden' }, editorHeaderTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, editorClose: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.12)', alignItems: 'center', justifyContent: 'center' }, securePill: { minHeight: 28, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.12)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 }, securePillText: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '900', letterSpacing: .6 }, editorHeaderLabel: { color: 'rgba(255,255,255,.76)', fontSize: 9, fontWeight: '900', letterSpacing: .85 }, editorKicker: { color: '#CFC9FF', fontSize: 9.5, fontWeight: '900', letterSpacing: .9, marginTop: 15 }, editorTitle: { color: '#FFFFFF', fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 3 }, editorSubtitle: { color: 'rgba(255,255,255,.72)', fontSize: 10, lineHeight: 14.5, fontWeight: '700', marginTop: 5, maxWidth: 720 }, stepTrack: { flexDirection: 'row', marginTop: 13, gap: 5 }, stepItem: { flex: 1, minWidth: 0, alignItems: 'center' }, stepDot: { width: 27, height: 27, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.13)', alignItems: 'center', justifyContent: 'center' }, stepDotOn: { backgroundColor: '#FFFFFF' }, stepDotText: { color: 'rgba(255,255,255,.65)', fontSize: 9, fontWeight: '900' }, stepDotTextOn: { color: '#4E4B91' }, stepText: { color: 'rgba(255,255,255,.52)', fontSize: 8, fontWeight: '800', marginTop: 5 }, stepTextOn: { color: '#FFFFFF' }, editorScroll: { width: '100%', maxWidth: 780, alignSelf: 'center', paddingHorizontal: 14, paddingTop: 12 }, editorError: { borderRadius: 17, backgroundColor: '#FFF0EE', padding: 11, flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginBottom: 10 }, editorErrorText: { flex: 1, color: '#A8473D', fontSize: 10.5, lineHeight: 15, fontWeight: '800' }, editorSectionTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 3 }, editorSectionCopy: { color: colors.mutedText, fontSize: 10.2, lineHeight: 14.8, fontWeight: '700', marginTop: 4, marginBottom: 6 }, fieldLabelRow: { marginTop: 12, marginBottom: 5, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, fieldLabel: { color: '#52647C', fontSize: 9, fontWeight: '900', letterSpacing: .65 }, requiredLabel: { color: '#A8473D', fontSize: 7.5, fontWeight: '900', letterSpacing: .5 }, editorInput: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#E0E5EB', backgroundColor: '#F9FAFB', paddingHorizontal: 13, color: colors.text, fontSize: 12.5, fontWeight: '800' }, idComposer: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#D8DDE5', backgroundColor: '#FFFFFF', flexDirection: 'row', overflow: 'hidden' }, idPrefix: { width: 55, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: '#DED9FA' }, idPrefixText: { color: '#6651C7', fontSize: 19, fontWeight: '900' }, idInput: { flex: 1, paddingHorizontal: 13, color: colors.text, fontSize: 15, fontWeight: '900', letterSpacing: .5 }, lockedField: { minHeight: 54, borderRadius: 17, backgroundColor: '#F0F3F7', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }, lockedFieldValue: { flex: 1, color: '#43546B', fontSize: 14, fontWeight: '900' }, lockedTag: { color: '#6F7D8E', fontSize: 7.5, fontWeight: '900', letterSpacing: .5 }, emailComposer: { minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#D8DDE5', backgroundColor: '#FFFFFF', flexDirection: 'row', overflow: 'hidden' }, emailLocalInput: { flex: 1, minWidth: 90, paddingHorizontal: 12, color: colors.text, fontSize: 12, fontWeight: '800' }, emailDomain: { paddingHorizontal: 10, backgroundColor: '#EEF8F7', alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderLeftColor: '#D6E9E6' }, emailDomainText: { color: '#17677A', fontSize: 10, fontWeight: '900' }, legacyEmailCallout: { borderRadius: 14, backgroundColor: '#FFF7EA', padding: 9, marginTop: 7, flexDirection: 'row', gap: 7, alignItems: 'flex-start' }, legacyEmailText: { flex: 1, color: '#8A6337', fontSize: 9.5, lineHeight: 13.5, fontWeight: '700' },
  choiceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, choiceChip: { minHeight: 48, minWidth: 135, flexGrow: 1, borderRadius: 17, borderWidth: 1, borderColor: '#E0E4EA', backgroundColor: '#FFFFFF', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, choiceChipOn: { backgroundColor: '#F1F8F6', borderColor: '#B9DCD5' }, choiceIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, choiceIconOn: { backgroundColor: '#6651C7' }, choiceText: { flex: 1, color: '#52647C', fontSize: 10.5, fontWeight: '900' }, choiceTextOn: { color: '#253B4E' }, dateField: { minHeight: 50, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E0E4EA', paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 9 }, dateIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, dateValue: { flex: 1, color: colors.text, fontSize: 11.5, fontWeight: '900' }, datePickerWrap: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E6EB', marginTop: 9, overflow: 'hidden' }, dateDone: { height: 42, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderTopColor: '#ECEEF1' }, dateDoneText: { color: '#6651C7', fontSize: 10.5, fontWeight: '900' }, derivedStatus: { borderRadius: 15, padding: 9, marginTop: 10, flexDirection: 'row', gap: 7, alignItems: 'flex-start' }, derivedStatusGood: { backgroundColor: '#EFF8F5' }, derivedStatusBad: { backgroundColor: '#FFF0EE' }, derivedStatusText: { flex: 1, fontSize: 9.5, lineHeight: 13.5, fontWeight: '800' },
  phoneField: { minHeight: 50, borderRadius: 17, borderWidth: 1, borderColor: '#E0E4EA', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }, phonePrefix: { width: 50, height: '100%', backgroundColor: '#EEF8F7', alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: '#D6E9E6' }, phoneInput: { flex: 1, paddingHorizontal: 12, color: colors.text, fontSize: 12, fontWeight: '800' }, normalizedHint: { color: '#2F7659', fontSize: 9, fontWeight: '800', marginTop: 5 }, fieldHint: { color: colors.mutedText, fontSize: 9, fontWeight: '700', marginTop: 5 }, optionalEducatorBox: { borderRadius: 17, backgroundColor: '#F8F7FE', borderWidth: 1, borderColor: '#E3DFFE', padding: 11, marginTop: 18 }, optionalEducatorHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 }, optionalEducatorIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#ECE8FF', alignItems: 'center', justifyContent: 'center' }, optionalEducatorTitle: { color: '#4F4783', fontSize: 10.5, fontWeight: '900' }, optionalEducatorCopy: { color: '#716A8E', fontSize: 9.3, lineHeight: 13, fontWeight: '700', marginTop: 2 }, educatorSelectButton: { minHeight: 44, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E3DFFE', marginTop: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, educatorSelectText: { flex: 1, color: '#6651C7', fontSize: 9.5, fontWeight: '900' }, inlineEmployeeSearch: { minHeight: 46, borderRadius: 14, backgroundColor: '#FFFFFF', marginTop: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, inlineEmployeeInput: { flex: 1, color: colors.text, fontSize: 10.5, fontWeight: '800' }, employeeInlineLoading: { minHeight: 70, alignItems: 'center', justifyContent: 'center' }, inlineEmployeeList: { maxHeight: 320, marginTop: 7 }, inlineEmployeeRow: { minHeight: 61, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECEAF8', padding: 8, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8 }, inlineEmployeeRowOn: { backgroundColor: '#F0F8F5', borderColor: '#C8E2DB' }, inlineEmployeeAvatar: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#E9E6FF', alignItems: 'center', justifyContent: 'center' }, inlineEmployeeAvatarText: { color: '#6651C7', fontSize: 12, fontWeight: '900' }, inlineEmployeeName: { color: colors.text, fontSize: 10.5, fontWeight: '900' }, inlineEmployeeMeta: { color: colors.mutedText, fontSize: 8.5, fontWeight: '700', marginTop: 2 }, editEducatorNote: { borderRadius: 15, backgroundColor: '#F6F7FA', padding: 9, marginTop: 14, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }, editEducatorNoteText: { flex: 1, color: '#665E82', fontSize: 9.5, lineHeight: 14, fontWeight: '700' },
  reviewSummary: { borderRadius: 18, padding: 11, marginBottom: 9, flexDirection: 'row', gap: 10, alignItems: 'center' }, reviewSummaryIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }, reviewSummaryTitle: { color: '#423B72', fontSize: 13, fontWeight: '900' }, reviewSummaryCopy: { color: '#68627E', fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, reviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 }, reviewItem: { width: '48.5%', minHeight: 58, borderRadius: 15, backgroundColor: '#F8F9FB', borderWidth: 1, borderColor: '#ECEEF1', padding: 9, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }, reviewItemWide: { width: '100%' }, reviewItemIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, reviewItemLabel: { color: colors.mutedText, fontSize: 8.2, fontWeight: '900', letterSpacing: .35 }, reviewItemValue: { color: colors.text, fontSize: 10.5, fontWeight: '900', marginTop: 3 }, safetyBox: { borderRadius: 17, backgroundColor: '#EFF8F7', borderWidth: 1, borderColor: '#D5ECE7', padding: 10, marginTop: 12, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }, safetyTitle: { color: '#17677A', fontSize: 10, fontWeight: '900' }, safetyCopy: { color: '#4E6D73', fontSize: 9.2, lineHeight: 13.5, fontWeight: '700', marginTop: 2 }, editorFooter: { minHeight: 68, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E8EBEF', paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center' }, editorFooterCompact: { paddingHorizontal: 10 }, editorBackButton: { minHeight: 48, minWidth: 105, borderRadius: 17, backgroundColor: '#F1F3F6', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, editorBackText: { color: '#52647C', fontSize: 10.5, fontWeight: '900' }, editorNextButton: { minHeight: 48, flex: 1, maxWidth: 420, borderRadius: 17, backgroundColor: '#6651C7', paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, editorNextText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' }, editorSaveButton: { minHeight: 48, flex: 1, maxWidth: 420, borderRadius: 17, backgroundColor: '#17677A', paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, editorSaveText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  modalBackdrop:{flex:1,backgroundColor:'rgba(5,16,31,.56)',justifyContent:'flex-end'}, modalSafe:{flex:1,justifyContent:'flex-end'}, modalSheet:{height:'84%',backgroundColor:'#F8FAFC',borderTopLeftRadius:30,borderTopRightRadius:30,paddingHorizontal:16,paddingTop:8,overflow:'hidden'}, modalHandle:{width:44,height:5,borderRadius:99,backgroundColor:'#D5DCE5',alignSelf:'center',marginBottom:12}, modalHeader:{flexDirection:'row',alignItems:'flex-start',gap:10,marginBottom:13}, modalKicker:{color:'#6651C7',fontSize:9,fontWeight:'900',letterSpacing:.9}, modalTitle:{color:colors.text,fontSize:23,fontWeight:'900',marginTop:2}, modalSubtitle:{color:colors.mutedText,fontSize:11,fontWeight:'800',marginTop:2}, closeButton:{width:42,height:42,borderRadius:15,backgroundColor:'#FFFFFF',alignItems:'center',justifyContent:'center',...shadow.soft}, searchField:{height:52,borderRadius:17,backgroundColor:'#FFFFFF',borderWidth:1,borderColor:'#E1E6EC',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:12}, searchFieldInput:{flex:1,color:colors.text,fontSize:13,fontWeight:'800'}, employeeList:{marginTop:10}, employeeRow:{minHeight:70,borderRadius:18,backgroundColor:'#FFFFFF',padding:10,marginBottom:8,flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'#EDF0F3'}, employeeRowCurrent:{borderColor:'#BFD9D4',backgroundColor:'#F0FAF7'}, employeeAvatar:{width:42,height:42,borderRadius:15,backgroundColor:'#E9EFF7',alignItems:'center',justifyContent:'center'}, employeeAvatarText:{color:'#294A67',fontSize:15,fontWeight:'900'}, employeeName:{color:colors.text,fontSize:12.5,fontWeight:'900'}, employeeMeta:{color:colors.mutedText,fontSize:10,fontWeight:'700',marginTop:3}, currentPill:{borderRadius:999,backgroundColor:'#DDEFE8',paddingHorizontal:8,paddingVertical:5}, currentPillText:{color:'#2F7659',fontSize:8.5,fontWeight:'900',letterSpacing:.5}, pickerError:{borderRadius:15,backgroundColor:'#FFF1EF',padding:10,marginTop:9,flexDirection:'row',gap:7,alignItems:'center'}, pickerErrorText:{flex:1,color:'#A8473D',fontSize:10,fontWeight:'800'}, pickerLoading:{minHeight:180,alignItems:'center',justifyContent:'center',gap:8},
});
