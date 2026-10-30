import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  Alert,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from './components/SemanticDateTimePicker';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import SemanticTextInput from './components/SemanticTextInput';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, FieldRow } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { useUnsavedChangesGuard } from './navigation/navigationBackPolicy';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import {
  EDUCATIONAL_AUDIENCE_OPTIONS,
  EDUCATIONAL_ACTIVITY_MAX_CAPACITY,
  EDUCATIONAL_INSTRUCTION_OPTIONS,
  PRESET_EDUCATIONAL_TIME_SLOTS,
  generateEducationalSessions,
  normalizeEducationalCapacity,
  normalizeAudienceKeys,
  sanitizeEducationalCapacityInput,
  validateCustomEducationalTimeSlot,
  validateEducationalActivityDraft,
} from './educationalActivities/educationalActivityDomain';
import { normalizeEducationalRole } from './educationalActivities/educationalActivityGovernance';
import {
  formatEducationalDateTime,
  loadEducationalActivityBundle,
  publishEducationalActivity,
  saveEducationalActivityDraft,
  updatePublishedEducationalActivity,
} from './educationalActivities/educationalActivityService';
import {
  EMPTY_EDUCATIONAL_ACTIVITY_DRAFT,
  EducationalActivity,
  EducationalActivityDraft,
  EducationalExternalSpeaker,
  EducationalPerson,
  EducationalTimeSlot,
} from './educationalActivities/educationalActivityTypes';
import {
  EducationalActivityEditorMode,
  educationalActivityEditorMode,
  publishedEducationalActivityChanges,
  publishedEducationalActivityDraft,
  publishedEducationalActivityHasChanges,
} from './educationalActivities/educationalActivityPublishedEdit';
import EducationalPeoplePicker from './educationalActivities/EducationalPeoplePicker';
import {
  EducationalButton,
  EducationalAlertModal,
  EducationalErrorState,
  EducationalLoading,
  useEducationalStyles,
} from './educationalActivities/EducationalActivitiesUI';
import EducationalActivityPolicyEditor, {
  EducationalActivityPolicySummary,
} from './educationalActivities/EducationalActivityPolicyEditor';
import {
  EducationalEditorJourney,
  EducationalFormSectionHeader,
} from './educationalActivities/EducationalManagementUI';
import {
  EDUCATIONAL_CREATE_REVIEW_STEP,
  educationalDraftStepErrors,
  educationalDraftValidationStep,
} from './educationalActivities/educationalActivityWizard';
import EducationTimeBalancePanel from './timeBalance/EducationTimeBalancePanel';
import {
  loadEducationTimeBalanceSettings,
  saveEducationTimeBalanceSettings,
} from './timeBalance/timeBalanceService';

const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

function asDate(dateKey: string) {
  const parsed = Date.parse(`${dateKey || new Date().toISOString().slice(0, 10)}T00:00:00`);
  return new Date(Number.isFinite(parsed) ? parsed : Date.now());
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function bookingDeadlineParts(value: string, fallbackDateKey: string) {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return { dateKey: fallbackDateKey || dateKey(new Date()), timeKey: '23:59' };
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(parsed));
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
  return {
    dateKey: `${part('year')}-${part('month')}-${part('day')}`,
    timeKey: `${part('hour')}:${part('minute')}`,
  };
}

function bookingDeadlinePickerValue(value: string, fallbackDateKey: string) {
  const parts = bookingDeadlineParts(value, fallbackDateKey);
  return new Date(`${parts.dateKey}T${parts.timeKey}:00`);
}

function bookingDeadlineIso(deadlineDateKey: string, deadlineTimeKey: string) {
  return `${deadlineDateKey}T${deadlineTimeKey}:00+03:00`;
}

function timePickerValue(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  const selected = new Date();
  selected.setHours(
    Number.isInteger(hours) ? hours : 9,
    Number.isInteger(minutes) ? minutes : 0,
    0,
    0,
  );
  return selected;
}

function timeKey(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export default function EducationalActivityEditorScreen({ navigation, route }: any) {
  const educationalStyles = useEducationalStyles();
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const activityId = String(route?.params?.activityId || '');
  const entrySource = String(route?.params?.entrySource || '');
  const viewAsReadOnly = appSession.isViewAsActive;
  const managementAccessVerified = route?.params?.managementAccessVerified === true
    || (normalizeEducationalRole(user?.role) === 'owner' && !viewAsReadOnly);
  const allowed = appSession.verificationStatus === 'verified'
    && !viewAsReadOnly
    && managementAccessVerified;
  const canCreate = allowed;
  const [draft, setDraft] = useState<EducationalActivityDraft>({ ...EMPTY_EDUCATIONAL_ACTIVITY_DRAFT });
  const [loading, setLoading] = useState(!!activityId);
  const [loadError, setLoadError] = useState('');
  const [sourceActivity, setSourceActivity] = useState<EducationalActivity | null>(null);
  const [editorMode, setEditorMode] = useState<EducationalActivityEditorMode>(
    activityId ? 'edit_draft' : 'create',
  );
  const [publishedEditing, setPublishedEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<'saving' | 'publishing' | 'updating' | ''>('');
  const [review, setReview] = useState(false);
  const [editorStep, setEditorStep] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [picker, setPicker] = useState<'speakers' | 'organizer' | 'audience' | ''>('');
  const [externalSpeakerName, setExternalSpeakerName] = useState('');
  const [externalSpeakerTitle, setExternalSpeakerTitle] = useState('');
  const [externalSpeakerOrganization, setExternalSpeakerOrganization] = useState('');
  const [datePicker, setDatePicker] = useState<'start' | 'end' | 'specific' | 'deadline_date' | 'deadline_time' | 'custom_start' | 'custom_end' | ''>('');
  const [creationRangeField, setCreationRangeField] = useState<'start' | 'end' | ''>('');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [capacityInput, setCapacityInput] = useState(String(EMPTY_EDUCATIONAL_ACTIVITY_DRAFT.capacity));
  const [notice, setNotice] = useState<{ title: string; message?: string; afterClose?: () => void } | null>(null);
  const [timeBalanceCreditEnabled, setTimeBalanceCreditEnabled] = useState(false);
  const [timeBalanceMaxCreditHours, setTimeBalanceMaxCreditHours] = useState('');
  const [timeBalanceOwnerMarginMinutes, setTimeBalanceOwnerMarginMinutes] = useState(0);
  const [timeBalanceSettingsLocked, setTimeBalanceSettingsLocked] = useState(false);
  const [timeBalanceSettingsLoaded, setTimeBalanceSettingsLoaded] = useState(false);
  const [timeBalanceSettingsUnavailable, setTimeBalanceSettingsUnavailable] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const initialDraftRef = useRef<EducationalActivityDraft>({ ...EMPTY_EDUCATIONAL_ACTIVITY_DRAFT });
  const initialTimeBalanceSettingsRef = useRef({ enabled: false, maxCreditHours: '' });
  const timeBalanceSettingsDirty = timeBalanceSettingsLoaded && !timeBalanceSettingsUnavailable && !timeBalanceSettingsLocked
    && (timeBalanceCreditEnabled !== initialTimeBalanceSettingsRef.current.enabled
      || timeBalanceMaxCreditHours !== initialTimeBalanceSettingsRef.current.maxCreditHours);
  const draftIsDirty = (editorMode === 'edit_published'
    ? !!sourceActivity && publishedEditing && publishedEducationalActivityHasChanges(sourceActivity, draft)
    : JSON.stringify(draft) !== JSON.stringify(initialDraftRef.current))
    || timeBalanceSettingsDirty;
  const generatedSessionCount = useMemo(
    () => generateEducationalSessions(draft).length,
    [draft],
  );
  const publishedAudienceEditable = editorMode === 'edit_published'
    && publishedEditing
    && sourceActivity?.status === 'published'
    && draft.audiencePolicy === 'live_until_registration_close';
  const { allowNextExit } = useUnsavedChangesGuard(navigation, draftIsDirty);

  useEffect(() => {
    if (activityId || draft.organizer) return;
    const employeeId = String(user?.employeeIdExact || user?.employeeIdNormalized || user?.employeeId || '').trim();
    const fullName = String(user?.fullName || user?.employeeName || '').trim();
    if (!employeeId || !fullName) return;
    const organizer = {
      employeeDocumentId: String(user?.employeeDocumentId || user?.documentId || '').trim(),
      authUid: String(user?.authUid || '').trim(),
      employeeId,
      employeeIdExact: employeeId,
      employeeIdNormalized: employeeId,
      fullName,
      role: String(user?.role || ''),
    };
    setDraft((current) => ({ ...current, organizer }));
    initialDraftRef.current = { ...initialDraftRef.current, organizer };
  }, [activityId, user?.employeeId, user?.employeeIdNormalized, user?.fullName]);

  useEffect(() => {
    let cancelled = false;
    setTimeBalanceSettingsUnavailable(false);
    setTimeBalanceSettingsLoaded(false);
    loadEducationTimeBalanceSettings(activityId)
      .then((snapshot) => {
        if (cancelled) return;
        const enabled = snapshot.settings?.enabled === true;
        const maxHours = snapshot.settings?.maxCreditMinutes
          ? String(Number((snapshot.settings.maxCreditMinutes / 60).toFixed(2)))
          : '';
        setTimeBalanceCreditEnabled(enabled);
        setTimeBalanceMaxCreditHours(maxHours);
        setTimeBalanceOwnerMarginMinutes(Number(snapshot.educationMarginMinutes || 0));
        setTimeBalanceSettingsLocked(snapshot.locked === true);
        initialTimeBalanceSettingsRef.current = { enabled, maxCreditHours: maxHours };
        setTimeBalanceSettingsLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setTimeBalanceSettingsUnavailable(true);
        setTimeBalanceSettingsLoaded(true);
      });
    return () => { cancelled = true; };
  }, [activityId]);

  useEffect(() => {
    if (!activityId) return;
    setLoadError('');
    setLoading(true);
    loadEducationalActivityBundle(activityId, user)
      .then(({ activity }) => {
        const mode = educationalActivityEditorMode(activity);
        const loadedDraft = publishedEducationalActivityDraft(activity);
        initialDraftRef.current = loadedDraft;
        setSourceActivity(activity);
        setEditorMode(mode);
        setPublishedEditing(
          mode === 'edit_published'
            && ['published', 'booking_closed', 'in_progress'].includes(activity.status),
        );
        setDraft(loadedDraft);
        setCapacityInput(String(loadedDraft.capacity));
      })
      .catch((error) => {
        console.log('Educational Activity editor load error:', error);
        setLoadError('Could not load this activity. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [activityId]);

  const sessions = useMemo(() => generateEducationalSessions({
    ...draft,
    audienceKeys: normalizeAudienceKeys(draft.audienceKeys, draft.specificEmployees),
  }), [draft]);
  const customTimeErrors = useMemo(
    () => customStart && customEnd
      ? validateCustomEducationalTimeSlot(customStart, customEnd, draft.timeSlots)
      : [],
    [customEnd, customStart, draft.timeSlots],
  );

  function patch(value: Partial<EducationalActivityDraft>) {
    setDraft((current) => ({ ...current, ...value }));
  }

  function toggleArray<T>(values: T[], value: T) {
    return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
  }

  function toggleAudience(key: string) {
    if (key === 'all') {
      patch({ audienceKeys: ['all'], specificEmployees: [] });
      return;
    }
    const withoutAll = draft.audienceKeys.filter((item) => item !== 'all');
    patch({ audienceKeys: toggleArray(withoutAll, key) });
    if (key === 'specific' && !withoutAll.includes('specific')) setPicker('audience');
  }

  function togglePreset(slot: EducationalTimeSlot) {
    const exists = draft.timeSlots.some((item) => item.key === slot.key);
    patch({ timeSlots: exists ? draft.timeSlots.filter((item) => item.key !== slot.key) : [...draft.timeSlots, slot] });
  }

  function addCustomTime() {
    if (!customStart || !customEnd || customTimeErrors.length) return;
    const slot = { key: `custom_${customStart.replace(':', '')}_${customEnd.replace(':', '')}`, startTime: customStart, endTime: customEnd };
    patch({ timeSlots: [...draft.timeSlots, slot] });
    setCustomStart('');
    setCustomEnd('');
  }

  function changeSpeakerType(nextType: 'internal' | 'external') {
    if (draft.speakerType === nextType) return;
    const hasCurrent = draft.speakers.length > 0 || draft.externalSpeakers.length > 0;
    const apply = () => patch({
      speakerType: nextType,
      speakers: [],
      externalSpeakers: [],
    });
    if (!hasCurrent) {
      apply();
      return;
    }
    Alert.alert(
      'Change Speaker Type?',
      'Current Speaker selections will be cleared.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', style: 'destructive', onPress: apply },
      ],
    );
  }

  function addExternalSpeaker() {
    const name = externalSpeakerName.trim().replace(/\s+/g, ' ');
    if (!name) return;
    patch({
      externalSpeakers: [
        ...draft.externalSpeakers,
        {
          name,
          title: externalSpeakerTitle.trim().replace(/\s+/g, ' '),
          organization: externalSpeakerOrganization.trim().replace(/\s+/g, ' '),
        },
      ],
    });
    setExternalSpeakerName('');
    setExternalSpeakerTitle('');
    setExternalSpeakerOrganization('');
  }

  function commitCapacity(value: unknown) {
    const capacity = normalizeEducationalCapacity(value, draft.capacity || 1);
    setCapacityInput(String(capacity));
    patch({ capacity });
  }

  function changeCapacity(value: string) {
    const sanitized = sanitizeEducationalCapacityInput(value);
    setCapacityInput(sanitized);
    if (sanitized) patch({ capacity: normalizeEducationalCapacity(sanitized, draft.capacity || 1) });
  }

  function scrollBuilderToTop() {
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: true }));
  }

  function openReview() {
    const normalized = { ...draft, audienceKeys: normalizeAudienceKeys(draft.audienceKeys, draft.specificEmployees) };
    const validation = validateEducationalActivityDraft(normalized);
    setErrors(validation);
    if (validation.length) {
      const firstStep = Math.min(
        ...validation.map(educationalDraftValidationStep),
        EDUCATIONAL_CREATE_REVIEW_STEP,
      );
      setReview(false);
      setEditorStep(firstStep);
      scrollBuilderToTop();
      return;
    }
    setDraft(normalized);
    setEditorStep(EDUCATIONAL_CREATE_REVIEW_STEP);
    setReview(true);
    scrollBuilderToTop();
  }

  function nextEditorStep() {
    const normalized = { ...draft, audienceKeys: normalizeAudienceKeys(draft.audienceKeys, draft.specificEmployees) };
    if (editorStep >= EDUCATIONAL_CREATE_REVIEW_STEP - 1) {
      openReview();
      return;
    }
    const validation = educationalDraftStepErrors(normalized, editorStep);
    setErrors(validation);
    if (validation.length) {
      scrollBuilderToTop();
      return;
    }
    setDraft(normalized);
    setEditorStep((current) => Math.min(current + 1, EDUCATIONAL_CREATE_REVIEW_STEP));
    scrollBuilderToTop();
  }

  function previousEditorStep() {
    setErrors([]);
    if (review) {
      setReview(false);
      setEditorStep(EDUCATIONAL_CREATE_REVIEW_STEP - 1);
    } else {
      setEditorStep((current) => Math.max(current - 1, 0));
    }
    scrollBuilderToTop();
  }

  function timeBalanceSettingsError() {
    if (!timeBalanceSettingsLoaded || timeBalanceSettingsUnavailable || timeBalanceSettingsLocked || !timeBalanceCreditEnabled) return '';
    const value = Number(timeBalanceMaxCreditHours);
    if (!Number.isFinite(value) || value <= 0 || value > 24) {
      return 'Maximum Time Balance credit must be greater than 0 and no more than 24 hours.';
    }
    return '';
  }

  async function persistTimeBalanceSettings(targetActivityId: string) {
    if (!timeBalanceSettingsLoaded || timeBalanceSettingsUnavailable || timeBalanceSettingsLocked) return;
    const result = await saveEducationTimeBalanceSettings(
      targetActivityId,
      timeBalanceCreditEnabled,
      timeBalanceCreditEnabled ? Number(timeBalanceMaxCreditHours) : 0,
    );
    const enabled = result.settings?.enabled === true;
    const maxHours = result.settings?.maxCreditMinutes
      ? String(Number((result.settings.maxCreditMinutes / 60).toFixed(2)))
      : '';
    setTimeBalanceCreditEnabled(enabled);
    setTimeBalanceMaxCreditHours(maxHours);
    setTimeBalanceOwnerMarginMinutes(Number(result.educationMarginMinutes || 0));
    setTimeBalanceSettingsLocked(result.locked === true);
    initialTimeBalanceSettingsRef.current = { enabled, maxCreditHours: maxHours };
  }

  async function save(publish: boolean) {
    const normalizedDraft = {
      ...draft,
      audienceKeys: normalizeAudienceKeys(draft.audienceKeys, draft.specificEmployees),
    };
    const timeBalanceValidation = timeBalanceSettingsError();
    if (timeBalanceValidation) {
      setNotice({ title: 'Review Time Balance credit', message: timeBalanceValidation });
      setReview(false);
      setEditorStep(4);
      scrollBuilderToTop();
      return;
    }
    const validation = validateEducationalActivityDraft(normalizedDraft);
    if (validation.length) {
      const firstStep = Math.min(
        ...validation.map(educationalDraftValidationStep),
        EDUCATIONAL_CREATE_REVIEW_STEP,
      );
      setDraft(normalizedDraft);
      setErrors(validation.filter((message) => educationalDraftValidationStep(message) === firstStep));
      setReview(false);
      setEditorStep(firstStep);
      setNotice({ title: 'Review required fields', message: validation[0] });
      scrollBuilderToTop();
      return;
    }
    setDraft(normalizedDraft);
    setBusy(true);
    setBusyAction(publish ? 'publishing' : 'saving');
    let savedActivityId = '';
    try {
      const result = await saveEducationalActivityDraft(normalizedDraft, activityId, user);
      savedActivityId = result.activityId;
      await persistTimeBalanceSettings(result.activityId);
      initialDraftRef.current = normalizedDraft;
      if (publish) {
        try {
          await publishEducationalActivity(result.activityId, user);
        } catch (publishError: any) {
          allowNextExit();
          setNotice({
            title: 'Draft saved, publishing failed',
            message: 'The Activity remains saved as a Draft. Please try again.',
            afterClose: () => navigation.replace(
              'EducationalActivityManagementDetails',
              { user, activityId: result.activityId, entrySource },
            ),
          });
          return;
        }
      }
      allowNextExit();
      setNotice({
        title: publish ? 'Activity published' : 'Draft saved',
        afterClose: () => navigation.replace(
          'EducationalActivityManagementDetails',
          { user, activityId: result.activityId, entrySource },
        ),
      });
    } catch (error: any) {
      setNotice({
        title: savedActivityId ? 'Publishing failed' : 'Could not save activity',
        message: 'The action could not be completed. Please try again.',
      });
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  async function savePublishedChanges() {
    if (!sourceActivity) return;
    const normalizedDraft = {
      ...draft,
      audienceKeys: normalizeAudienceKeys(draft.audienceKeys, draft.specificEmployees),
    };
    const timeBalanceValidation = timeBalanceSettingsError();
    if (timeBalanceValidation) {
      setNotice({ title: 'Could not save Time Balance settings', message: timeBalanceValidation });
      return;
    }
    const validation = validateEducationalActivityDraft(normalizedDraft);
    if (validation.length) {
      setNotice({ title: 'Could not save changes', message: validation[0] });
      return;
    }
    const changes = publishedEducationalActivityChanges(draft);
    if (!changes.title) {
      setNotice({ title: 'Could not save changes', message: 'Activity Title is required.' });
      return;
    }
    if (draft.speakerType === 'internal' && !changes.speakers.length) {
      setNotice({ title: 'Could not save changes', message: 'Select at least one Speaker.' });
      return;
    }
    if (draft.speakerType === 'external' && !changes.externalSpeakers.length) {
      setNotice({ title: 'Could not save changes', message: 'Add at least one External Speaker.' });
      return;
    }
    if (!changes.organizer) {
      setNotice({ title: 'Could not save changes', message: 'Select an Organizer.' });
      return;
    }
    setBusy(true);
    setBusyAction('updating');
    try {
      await updatePublishedEducationalActivity(activityId, changes, user);
      await persistTimeBalanceSettings(activityId);
      initialDraftRef.current = draft;
      allowNextExit();
      setNotice({
        title: 'Activity updated',
        afterClose: () => navigation.replace('EducationalActivityManagementDetails', { user, activityId, entrySource }),
      });
    } catch (error: any) {
      setNotice({ title: 'Could not save changes', message: 'Please try again.' });
    } finally {
      setBusy(false);
      setBusyAction('');
    }
  }

  function cancelPublishedEdit() {
    setDraft(initialDraftRef.current);
    setTimeBalanceCreditEnabled(initialTimeBalanceSettingsRef.current.enabled);
    setTimeBalanceMaxCreditHours(initialTimeBalanceSettingsRef.current.maxCreditHours);
    setPublishedEditing(false);
  }

  const draftRestricted = !!sourceActivity && sourceActivity.status === 'draft' && !canCreate;
  if (!allowed || draftRestricted) return (
    <SafeAreaView style={educationalStyles.screen}>
      <ScrollView contentContainerStyle={educationalStyles.scroll}>
        <AppHeader
          title="Educational Activity"
          user={user}
          navigation={navigation}
          backFallback={{ name: 'EducationalActivityManagement', params: { user, entrySource } }}
          showBack
        />
        <Text style={educationalStyles.error}>Access restricted</Text>
      </ScrollView>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView ref={scrollRef} {...keyboardAwareScrollProps} contentContainerStyle={educationalStyles.scroll}>
        <AppHeader
          title={activityId ? 'Edit Activity' : 'Create Activity'}
          subtitle={editorMode === 'edit_published'
            ? (publishedEditing ? 'Edit published activity' : 'Published activity')
            : review ? 'Review' : ['Activity', 'People', 'Schedule', 'Audience', 'Policies'][editorStep] || 'Activity details'}
          user={user}
          navigation={navigation}
          backFallback={{ name: 'EducationalActivityManagement', params: { user, entrySource } }}
          showBack
        />
        {!loading && !loadError && (
          <EducationalEditorJourney
            mode={editorMode === 'edit_published' ? 'published' : review ? 'review' : 'build'}
            generatedSessionCount={generatedSessionCount}
            activeStep={review ? EDUCATIONAL_CREATE_REVIEW_STEP : editorStep}
          />
        )}
        {loading ? <EducationalLoading /> : loadError ? (
          <EducationalErrorState
            message={loadError}
            onRetry={() => navigation.replace('EducationalActivityEditor', { user, activityId, managementAccessVerified: true, entrySource })}
          />
        ) : editorMode === 'edit_published' && sourceActivity ? (
          publishedEditing ? (
            <>
              <EducationalActivityPolicySummary draft={draft} />
              <EducationTimeBalancePanel
                enabled={timeBalanceCreditEnabled}
                maxCreditHours={timeBalanceMaxCreditHours}
                ownerMarginMinutes={timeBalanceOwnerMarginMinutes}
                locked={timeBalanceSettingsLocked}
                unavailable={timeBalanceSettingsUnavailable}
                onToggle={setTimeBalanceCreditEnabled}
                onMaxCreditHoursChange={setTimeBalanceMaxCreditHours}
              />
              <Text style={educationalStyles.muted}>
                Core activity details can't be changed after publication. You can update the available settings below.
              </Text>
              <EducationalFormSectionHeader
                icon="document-text-outline"
                kicker="LIVE ACTIVITY"
                title="Activity essentials"
                detail="Update the participant-facing information that remains editable after publication."
              />
              <Text style={educationalStyles.label}>Activity Title</Text>
              <TextInput
                style={educationalStyles.input}
                value={draft.title}
                onChangeText={(title) => patch({ title })}
                maxLength={120}
                placeholder="Activity Title"
                placeholderTextColor={colors.mutedText}
              />
              <Text style={educationalStyles.label}>Activity Description</Text>
              <TextInput
                style={[educationalStyles.input, educationalStyles.multiline]}
                value={draft.description}
                onChangeText={(description) => patch({ description })}
                maxLength={1200}
                multiline
                placeholder="Activity Description"
                placeholderTextColor={colors.mutedText}
              />
              <Text style={educationalStyles.label}>Classification</Text>
              <TextInput
                style={educationalStyles.input}
                value={draft.classification}
                onChangeText={(classification) => patch({ classification })}
                maxLength={120}
                placeholder="Classification"
                placeholderTextColor={colors.mutedText}
              />
              <Text style={educationalStyles.label}>Activity Type</Text>
              <View style={educationalStyles.chipRow}>
                {(['mandatory', 'optional'] as const).map((value) => (
                  <Chip key={value} label={value === 'mandatory' ? 'Mandatory' : 'Optional'} active={draft.activityType === value} onPress={() => patch({ activityType: value })} />
                ))}
              </View>
              <Text style={educationalStyles.label}>Session Delivery</Text>
              <View style={educationalStyles.chipRow}>
                {(['online', 'physical', 'blended'] as const).map((value) => (
                  <Chip key={value} label={value === 'blended' ? 'Blended' : value === 'physical' ? 'Physical' : 'Online'} active={draft.deliveryMode === value} onPress={() => patch({ deliveryMode: value })} />
                ))}
              </View>
              <EducationalFormSectionHeader
                icon="people-outline"
                kicker="PEOPLE"
                title="Speakers & organizer"
                detail="Maintain the people responsible for delivery and operation."
              />
              <Text style={educationalStyles.label}>Speaker Type</Text>
              <FieldRow label="Speaker Type" value={draft.speakerType === 'external' ? 'External' : 'Internal'} />
              {draft.speakerType === 'internal' ? (
                <>
                  <EducationalButton title="Select Speakers" icon="people-outline" onPress={() => setPicker('speakers')} secondary />
                  {draft.speakers.map((person) => (
                    <SelectedPerson
                      key={person.employeeDocumentId || person.employeeIdExact || person.employeeIdNormalized}
                      person={person}
                      onRemove={() => patch({
                        speakers: draft.speakers.filter((item) => item !== person),
                      })}
                    />
                  ))}
                </>
              ) : (
                <ExternalSpeakersEditor
                  speakers={draft.externalSpeakers}
                  name={externalSpeakerName}
                  title={externalSpeakerTitle}
                  organization={externalSpeakerOrganization}
                  onName={setExternalSpeakerName}
                  onTitle={setExternalSpeakerTitle}
                  onOrganization={setExternalSpeakerOrganization}
                  onAdd={addExternalSpeaker}
                  onRemove={(index) => patch({ externalSpeakers: draft.externalSpeakers.filter((_, itemIndex) => itemIndex !== index) })}
                />
              )}
              <Text style={educationalStyles.label}>Organizer</Text>
              <EducationalButton title="Select Organizer" icon="person-outline" onPress={() => setPicker('organizer')} secondary />
              {!!draft.organizer && <SelectedPerson person={draft.organizer} onRemove={() => patch({ organizer: null })} />}
              <EducationalFormSectionHeader
                icon="calendar-outline"
                kicker="SCHEDULE"
                title="Sessions & capacity"
                detail="Adjust the activity window, session pattern and participant capacity."
              />
              <Text style={[educationalStyles.label, { marginTop: 14 }]}>Date Range</Text>
              <View style={educationalStyles.fieldPair}>
                <EducationalButton title={draft.startDateKey || 'Start Date'} onPress={() => setDatePicker('start')} secondary style={educationalStyles.fieldHalf} />
                <EducationalButton title={draft.endDateKey || 'End Date'} onPress={() => setDatePicker('end')} secondary style={educationalStyles.fieldHalf} />
              </View>
              <Text style={[educationalStyles.label, { marginTop: 14 }]}>Session Date Generation</Text>
              <View style={educationalStyles.chipRow}>
                <Chip label="Available Weekdays" active={draft.dateMode === 'weekdays'} onPress={() => patch({ dateMode: 'weekdays', specificDateKeys: [] })} />
                <Chip label="Specific Dates" active={draft.dateMode === 'specific_dates'} onPress={() => patch({ dateMode: 'specific_dates', weekdays: [] })} />
              </View>
              {draft.dateMode === 'weekdays' ? (
                <View style={educationalStyles.chipRow}>
                  {WEEKDAYS.map((day) => (
                    <Chip
                      key={day.value}
                      label={day.label}
                      active={draft.weekdays.includes(day.value)}
                      onPress={() => patch({ weekdays: toggleArray(draft.weekdays, day.value) })}
                    />
                  ))}
                </View>
              ) : (
                <>
                  <EducationalButton title="Add Session Date" icon="calendar-outline" onPress={() => setDatePicker('specific')} secondary />
                  <View style={educationalStyles.chipRow}>
                    {[...draft.specificDateKeys].sort().map((value) => (
                      <Chip
                        key={value}
                        label={value}
                        active
                        onPress={() => patch({ specificDateKeys: draft.specificDateKeys.filter((item) => item !== value) })}
                      />
                    ))}
                  </View>
                </>
              )}
              <Text style={educationalStyles.label}>Session Times</Text>
              <View style={educationalStyles.chipRow}>
                {PRESET_EDUCATIONAL_TIME_SLOTS.map((slot) => (
                  <Chip
                    key={slot.key}
                    label={`${slot.startTime}-${slot.endTime}`}
                    active={draft.timeSlots.some((item) => item.key === slot.key)}
                    onPress={() => togglePreset(slot)}
                  />
                ))}
                {draft.timeSlots.filter((slot) => slot.key.startsWith('custom_')).map((slot) => (
                  <Chip
                    key={slot.key}
                    label={`${slot.startTime}-${slot.endTime}`}
                    active
                    onPress={() => patch({ timeSlots: draft.timeSlots.filter((item) => item.key !== slot.key) })}
                  />
                ))}
              </View>
              <View style={educationalStyles.fieldPair}>
                <View style={educationalStyles.fieldHalf}>
                  <Text style={educationalStyles.label}>Start Time</Text>
                  <EducationalButton title={customStart || 'Start Time'} icon="time-outline" onPress={() => setDatePicker('custom_start')} secondary />
                </View>
                <View style={educationalStyles.fieldHalf}>
                  <Text style={educationalStyles.label}>End Time</Text>
                  <EducationalButton title={customEnd || 'End Time'} icon="time-outline" onPress={() => setDatePicker('custom_end')} secondary />
                </View>
              </View>
              {!!customTimeErrors[0] && <Text style={educationalStyles.error}>{customTimeErrors[0]}</Text>}
              <EducationalButton title="Add Custom Time" onPress={addCustomTime} secondary disabled={!customStart || !customEnd || !!customTimeErrors.length} />
              <Text style={[educationalStyles.label, { marginTop: 14 }]}>Attendees per Session</Text>
              <View style={educationalStyles.stepper}>
                <TouchableOpacity
                  style={[
                    educationalStyles.stepperButton,
                    draft.capacity <= 1 && educationalStyles.stepperButtonDisabled,
                  ]}
                  onPress={() => commitCapacity(draft.capacity - 1)}
                  disabled={draft.capacity <= 1}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease attendees"
                >
                  <Ionicons name="remove" size={22} color={colors.white} />
                </TouchableOpacity>
                <SemanticTextInput
                  semanticType="number"
                  minimum={1}
                  maximum={EDUCATIONAL_ACTIVITY_MAX_CAPACITY}
                  step={1}
                  style={[educationalStyles.input, educationalStyles.stepperInput]}
                  value={capacityInput}
                  onChangeText={changeCapacity}
                  onBlur={() => commitCapacity(capacityInput)}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  maxLength={String(EDUCATIONAL_ACTIVITY_MAX_CAPACITY).length}
                  accessibilityLabel="Attendees per Session"
                  placeholder="1"
                  placeholderTextColor={colors.mutedText}
                />
                <TouchableOpacity
                  style={[
                    educationalStyles.stepperButton,
                    draft.capacity >= EDUCATIONAL_ACTIVITY_MAX_CAPACITY && educationalStyles.stepperButtonDisabled,
                  ]}
                  onPress={() => commitCapacity(draft.capacity + 1)}
                  disabled={draft.capacity >= EDUCATIONAL_ACTIVITY_MAX_CAPACITY}
                  accessibilityRole="button"
                  accessibilityLabel="Increase attendees"
                >
                  <Ionicons name="add" size={22} color={colors.white} />
                </TouchableOpacity>
              </View>
              <EducationalFormSectionHeader
                icon="person-add-outline"
                kicker="AUDIENCE"
                title="Audience & participant access"
                detail="Review audience coverage and the delivery details participants need."
              />
              <Text style={educationalStyles.label}>Target Audience</Text>
              {publishedAudienceEditable ? (
                <>
                  <View style={educationalStyles.chipRow}>
                    {EDUCATIONAL_AUDIENCE_OPTIONS.map((option) => (
                      <Chip
                        key={option.key}
                        label={option.label}
                        active={draft.audienceKeys.includes(option.key)}
                        onPress={() => toggleAudience(option.key)}
                      />
                    ))}
                  </View>
                  {draft.specificEmployees.map((person) => (
                    <SelectedPerson
                      key={person.employeeDocumentId || person.employeeIdExact || person.employeeIdNormalized}
                      person={person}
                      onRemove={() => patch({
                        specificEmployees: draft.specificEmployees.filter((item) => (
                          (item.employeeDocumentId || item.employeeIdExact || item.employeeIdNormalized)
                            !== (person.employeeDocumentId || person.employeeIdExact || person.employeeIdNormalized)
                        )),
                      })}
                    />
                  ))}
                  <Text style={educationalStyles.muted}>
                    If you update the target audience, only newly added employees receive the required alerts or automatic registration. Target audience changes stop when registration closes.
                  </Text>
                </>
              ) : (
                <View style={educationalStyles.panel}>
                  <Text style={educationalStyles.value}>{publishedAudienceLabel(draft)}</Text>
                  <Text style={educationalStyles.muted}>
                    Target Audience can no longer be changed because registration is closed or the selected access settings are fixed.
                  </Text>
                </View>
              )}
              {draft.deliveryMode !== 'online' && (
                <>
                  <Text style={[educationalStyles.label, { marginTop: 14 }]}>Activity Location</Text>
                  <TextInput
                    style={educationalStyles.input}
                    value={draft.location}
                    onChangeText={(location) => patch({ location })}
                    placeholder="Activity Location"
                    placeholderTextColor={colors.mutedText}
                  />
                </>
              )}
              {draft.deliveryMode !== 'physical' && (
                <>
                  <Text style={educationalStyles.label}>Online Meeting Link</Text>
                  <SemanticTextInput
                    semanticType="url"
                    style={educationalStyles.input}
                    value={draft.meetingLink}
                    onChangeText={(meetingLink) => patch({ meetingLink })}
                    autoCapitalize="none"
                    keyboardType="url"
                    placeholder="https://"
                    placeholderTextColor={colors.mutedText}
                  />
                </>
              )}
              <EducationalFormSectionHeader
                icon="clipboard-outline"
                kicker="GUIDANCE"
                title="Instructions & registration"
                detail="Keep participant instructions and booking timing clear."
              />
              <Text style={educationalStyles.label}>Specific Instructions</Text>
              <View style={educationalStyles.chipRow}>
                {EDUCATIONAL_INSTRUCTION_OPTIONS.map((option) => (
                  <Chip
                    key={option.key}
                    label={option.label}
                    active={draft.instructionKeys.includes(option.key)}
                    onPress={() => patch({
                      instructionKeys: toggleArray(draft.instructionKeys, option.key),
                    })}
                  />
                ))}
              </View>
              <TextInput
                style={[educationalStyles.input, educationalStyles.multiline]}
                value={draft.instructionNotes}
                onChangeText={(instructionNotes) => patch({ instructionNotes })}
                multiline
                placeholder="Additional instructions"
                placeholderTextColor={colors.mutedText}
              />
              <Text style={educationalStyles.label}>Booking Deadline</Text>
              <View style={educationalStyles.fieldPair}>
                <EducationalButton
                  title={draft.bookingDeadline ? bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey).dateKey : 'Deadline Date'}
                  icon="calendar-outline"
                  onPress={() => setDatePicker('deadline_date')}
                  secondary
                  style={educationalStyles.fieldHalf}
                />
                <EducationalButton
                  title={draft.bookingDeadline ? bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey).timeKey : 'Deadline Time'}
                  icon="time-outline"
                  onPress={() => setDatePicker('deadline_time')}
                  secondary
                  style={educationalStyles.fieldHalf}
                />
              </View>
              {!!draft.bookingDeadline && (
                <View style={{ marginBottom: 14 }}>
                  <Text style={educationalStyles.muted}>{formatEducationalDateTime(draft.bookingDeadline)}</Text>
                  <EducationalButton title="Clear Deadline" onPress={() => patch({ bookingDeadline: '' })} secondary />
                </View>
              )}
              <View style={educationalStyles.panel}>
                <Text style={educationalStyles.sectionTitle}>Published settings</Text>
                <FieldRow label="Activity Type" value={draft.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} />
                <FieldRow label="Delivery" value={draft.deliveryMode === 'blended' ? 'Blended' : draft.deliveryMode === 'online' ? 'Online' : 'Physical'} />
                <FieldRow label="Date Range" value={`${draft.startDateKey} to ${draft.endDateKey}`} />
                <FieldRow label="Sessions" value={generatedSessionCount} />
                <FieldRow label="Attendees per Session" value={draft.capacity} />
                <FieldRow label="Target Audience" value={publishedAudienceLabel(draft)} />
                <FieldRow label="Booking Deadline" value={draft.bookingDeadline ? formatEducationalDateTime(draft.bookingDeadline) : 'None'} />
              </View>
              <View style={educationalStyles.actionRow}>
                <EducationalButton title="Cancel" onPress={cancelPublishedEdit} secondary style={{ flex: 1 }} />
                <EducationalButton title={busyAction === 'updating' ? 'Saving Changes...' : 'Save Changes'} onPress={() => void savePublishedChanges()} disabled={busy} loading={busyAction === 'updating'} style={{ flex: 1 }} />
              </View>
            </>
          ) : (
            <>
              <EducationalActivityPolicySummary draft={draft} />
              <EducationTimeBalancePanel
                enabled={timeBalanceCreditEnabled}
                maxCreditHours={timeBalanceMaxCreditHours}
                ownerMarginMinutes={timeBalanceOwnerMarginMinutes}
                locked={timeBalanceSettingsLocked}
                readOnly
                unavailable={timeBalanceSettingsUnavailable}
                onToggle={() => undefined}
                onMaxCreditHoursChange={() => undefined}
              />
              <View style={educationalStyles.panel}>
                <FieldRow label="Status" value={sourceActivity.status.replace(/_/g, ' ')} />
                <FieldRow label="Activity Title" value={draft.title} />
                {!!draft.description && <FieldRow label="Description" value={draft.description} />}
                <FieldRow label="Activity Type" value={draft.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} />
                <FieldRow label="Delivery" value={draft.deliveryMode === 'blended' ? 'Blended' : draft.deliveryMode === 'online' ? 'Online' : 'Physical'} />
                <FieldRow label="Speaker Type" value={draft.speakerType === 'external' ? 'External' : 'Internal'} />
                <FieldRow label="Speakers" value={draft.speakerType === 'external'
                  ? draft.externalSpeakers.map((person) => person.name).join(', ')
                  : draft.speakers.map((person) => person.fullName).join(', ')} />
                <FieldRow label="Organizer" value={draft.organizer?.fullName || 'Not assigned'} />
                <FieldRow label="Date Range" value={`${draft.startDateKey} to ${draft.endDateKey}`} />
                <FieldRow label="Sessions" value={generatedSessionCount} />
                <FieldRow label="Attendees per Session" value={draft.capacity} />
                <FieldRow label="Target Audience" value={publishedAudienceLabel(draft)} />
                <FieldRow label="Booking Deadline" value={draft.bookingDeadline ? formatEducationalDateTime(draft.bookingDeadline) : 'None'} />
                {!!draft.location && <FieldRow label="Location" value={draft.location} />}
                {!!draft.meetingLink && <FieldRow label="Meeting Link" value={draft.meetingLink} />}
                {!!draft.instructionNotes && <FieldRow label="Instructions" value={draft.instructionNotes} />}
              </View>
              {['published', 'booking_closed', 'in_progress'].includes(sourceActivity.status) && (
                <EducationalButton title="Edit" icon="create-outline" onPress={() => setPublishedEditing(true)} />
              )}
            </>
          )
        ) : review ? (
          <>
            <EducationalActivityPolicySummary draft={draft} />
            <EducationTimeBalancePanel
              enabled={timeBalanceCreditEnabled}
              maxCreditHours={timeBalanceMaxCreditHours}
              ownerMarginMinutes={timeBalanceOwnerMarginMinutes}
              locked={timeBalanceSettingsLocked}
              readOnly
              unavailable={timeBalanceSettingsUnavailable}
              onToggle={() => undefined}
              onMaxCreditHoursChange={() => undefined}
            />
            <View style={educationalStyles.panel}>
              <FieldRow label="Activity Title" value={draft.title.trim()} />
              {!!draft.description && <FieldRow label="Description" value={draft.description.trim()} />}
              <FieldRow label="Activity Type" value={draft.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} />
              <FieldRow label="Delivery" value={draft.deliveryMode === 'blended' ? 'Blended' : draft.deliveryMode === 'online' ? 'Online' : 'Physical'} />
              <FieldRow label="Speaker Type" value={draft.speakerType === 'external' ? 'External' : 'Internal'} />
              <FieldRow label="Speakers" value={draft.speakerType === 'external'
                ? draft.externalSpeakers.map((item) => item.name).join(', ')
                : draft.speakers.map((item) => item.fullName).join(', ')} />
              <FieldRow label="Organizer" value={draft.organizer?.fullName || 'Not assigned'} />
              <FieldRow label="Date Range" value={`${draft.startDateKey} to ${draft.endDateKey}`} />
              <FieldRow label="Sessions" value={sessions.length} />
              <FieldRow label="Capacity" value={draft.capacity} />
              {!!draft.location && <FieldRow label="Location" value={draft.location} />}
              {!!draft.meetingLink && <FieldRow label="Meeting Link" value={draft.meetingLink} />}
              {!!draft.instructionNotes && <FieldRow label="Instructions" value={draft.instructionNotes} />}
            </View>
            <Text style={educationalStyles.sectionTitle}>Generated Sessions</Text>
            {sessions.map((session) => (
              <View key={session.key} style={educationalStyles.selectedRow}>
                <View style={{ flex: 1 }}>
                  <Text style={educationalStyles.selectedName}>{session.sessionDateKey}</Text>
                  <Text style={educationalStyles.selectedId}>{session.startTime} - {session.endTime}</Text>
                </View>
                <TouchableOpacity onPress={() => patch({ excludedSessionKeys: Array.from(new Set([...(draft.excludedSessionKeys || []), session.key])) })}>
                  <Ionicons name="trash-outline" size={20} color={colors.red} />
                </TouchableOpacity>
              </View>
            ))}
            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Previous" icon="arrow-back" onPress={previousEditorStep} secondary style={{ flex: 1 }} />
              <EducationalButton title={busyAction === 'saving' ? 'Saving Draft...' : 'Save Draft'} onPress={() => void save(false)} disabled={busy} loading={busyAction === 'saving'} style={{ flex: 1 }} />
            </View>
            <EducationalButton title={busyAction === 'publishing' ? 'Publishing Activity...' : 'Publish Activity'} onPress={() => void save(true)} disabled={busy} loading={busyAction === 'publishing'} />
          </>
        ) : (
          <>
            {errors.map((error) => <Text key={error} style={educationalStyles.error}>{error}</Text>)}
            {editorStep === 0 && (
              <>
            <EducationalFormSectionHeader
              icon="document-text-outline"
              kicker="STEP 1 OF 5"
              title="Activity essentials"
              detail="Define what the learning activity is and how it will be delivered."
            />
            <Text style={educationalStyles.label}>Activity Title</Text>
            <TextInput style={educationalStyles.input} value={draft.title} onChangeText={(title) => patch({ title })} maxLength={120} placeholder="Activity Title" placeholderTextColor={colors.mutedText} />
            <Text style={educationalStyles.label}>Activity Description</Text>
            <TextInput style={[educationalStyles.input, educationalStyles.multiline]} value={draft.description} onChangeText={(description) => patch({ description })} maxLength={1200} multiline placeholder="Activity Description" placeholderTextColor={colors.mutedText} />
            <Text style={educationalStyles.label}>Classification</Text>
            <TextInput style={educationalStyles.input} value={draft.classification} onChangeText={(classification) => patch({ classification })} maxLength={120} placeholder="Classification" placeholderTextColor={colors.mutedText} />

            <Text style={educationalStyles.label}>Activity Type</Text>
            <View style={educationalStyles.chipRow}>
              {(['mandatory', 'optional'] as const).map((value) => <Chip key={value} label={value === 'mandatory' ? 'Mandatory' : 'Optional'} active={draft.activityType === value} onPress={() => patch({ activityType: value })} />)}
            </View>
            <Text style={educationalStyles.label}>Session Delivery</Text>
            <View style={educationalStyles.chipRow}>
              {(['online', 'physical', 'blended'] as const).map((value) => <Chip key={value} label={value === 'blended' ? 'Blended / Combined' : value === 'physical' ? 'Physical Attendance' : 'Online'} active={draft.deliveryMode === value} onPress={() => patch({ deliveryMode: value })} />)}
            </View>

            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Next: People" icon="arrow-forward" onPress={nextEditorStep} style={{ flex: 1 }} />
            </View>
              </>
            )}
            {editorStep === 1 && (
              <>
            <EducationalFormSectionHeader
              icon="people-outline"
              kicker="STEP 2 OF 5"
              title="People"
              detail="Choose the speakers, organizer and learning ownership."
            />
            <Text style={educationalStyles.label}>Speaker Type</Text>
            <View style={educationalStyles.chipRow}>
              <Chip label="Internal" active={draft.speakerType === 'internal'} onPress={() => changeSpeakerType('internal')} />
              <Chip label="External" active={draft.speakerType === 'external'} onPress={() => changeSpeakerType('external')} />
            </View>
            {draft.speakerType === 'internal' ? (
              <>
                <EducationalButton title="Select Speakers" icon="people-outline" onPress={() => setPicker('speakers')} secondary />
                {draft.speakers.map((person) => <SelectedPerson key={person.employeeDocumentId || person.employeeIdExact || person.employeeIdNormalized} person={person} onRemove={() => patch({ speakers: draft.speakers.filter((item) => item !== person) })} />)}
              </>
            ) : (
              <ExternalSpeakersEditor
                speakers={draft.externalSpeakers}
                name={externalSpeakerName}
                title={externalSpeakerTitle}
                organization={externalSpeakerOrganization}
                onName={setExternalSpeakerName}
                onTitle={setExternalSpeakerTitle}
                onOrganization={setExternalSpeakerOrganization}
                onAdd={addExternalSpeaker}
                onRemove={(index) => patch({ externalSpeakers: draft.externalSpeakers.filter((_, itemIndex) => itemIndex !== index) })}
              />
            )}
            <Text style={educationalStyles.label}>Organizer</Text>
            <EducationalButton title="Select Organizer" icon="person-outline" onPress={() => setPicker('organizer')} secondary />
            {!!draft.organizer && <SelectedPerson person={draft.organizer} onRemove={() => patch({ organizer: null })} />}

            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Previous" icon="arrow-back" onPress={previousEditorStep} secondary style={{ flex: 1 }} />
              <EducationalButton title="Next: Schedule" icon="arrow-forward" onPress={nextEditorStep} style={{ flex: 1 }} />
            </View>
              </>
            )}
            {editorStep === 2 && (
              <>
            <EducationalFormSectionHeader
              icon="calendar-outline"
              kicker="STEP 3 OF 5"
              title="Schedule"
              detail="Build the activity window, generated sessions and capacity."
            />
            <Text style={[educationalStyles.label, { marginTop: 14 }]}>Date Range</Text>
            <View style={educationalStyles.fieldPair}>
              <EducationalButton title={draft.startDateKey || 'Start Date'} onPress={() => setCreationRangeField('start')} secondary style={educationalStyles.fieldHalf} />
              <EducationalButton title={draft.endDateKey || 'End Date'} onPress={() => setCreationRangeField('end')} secondary style={educationalStyles.fieldHalf} />
            </View>
            {!!creationRangeField && (
              <DutySyncDateRangeCalendar
                key={`educational-create-range:${creationRangeField}:${draft.startDateKey}:${draft.endDateKey}`}
                mode="range"
                title="Activity Date Range"
                subtitle="Choose the full activity window before generating sessions."
                startDate={draft.startDateKey ? asDate(draft.startDateKey) : null}
                endDate={draft.endDateKey ? asDate(draft.endDateKey) : null}
                fallbackDate={draft.startDateKey ? asDate(draft.startDateKey) : new Date()}
                initialField={creationRangeField}
                startLabel="Start"
                endLabel="End"
                applyLabel="Apply Activity Range"
                onApplyRange={(startDate, endDate) => {
                  patch({ startDateKey: dateKey(startDate), endDateKey: dateKey(endDate) });
                  setCreationRangeField('');
                }}
                onClose={() => setCreationRangeField('')}
              />
            )}
            <Text style={[educationalStyles.label, { marginTop: 14 }]}>Session Date Generation</Text>
            <View style={educationalStyles.chipRow}>
              <Chip label="Available Weekdays" active={draft.dateMode === 'weekdays'} onPress={() => patch({ dateMode: 'weekdays', specificDateKeys: [] })} />
              <Chip label="Specific Dates" active={draft.dateMode === 'specific_dates'} onPress={() => patch({ dateMode: 'specific_dates', weekdays: [] })} />
            </View>
            {draft.dateMode === 'weekdays' ? (
              <View style={educationalStyles.chipRow}>
                {WEEKDAYS.map((day) => <Chip key={day.value} label={day.label} active={draft.weekdays.includes(day.value)} onPress={() => patch({ weekdays: toggleArray(draft.weekdays, day.value) })} />)}
              </View>
            ) : (
              <>
                <EducationalButton title="Add Session Date" icon="calendar-outline" onPress={() => setDatePicker('specific')} secondary />
                <View style={educationalStyles.chipRow}>
                  {draft.specificDateKeys.sort().map((value) => <Chip key={value} label={value} active onPress={() => patch({ specificDateKeys: draft.specificDateKeys.filter((item) => item !== value) })} />)}
                </View>
              </>
            )}

            <Text style={educationalStyles.label}>Session Times</Text>
            <View style={educationalStyles.chipRow}>
              {PRESET_EDUCATIONAL_TIME_SLOTS.map((slot) => <Chip key={slot.key} label={`${slot.startTime}-${slot.endTime}`} active={draft.timeSlots.some((item) => item.key === slot.key)} onPress={() => togglePreset(slot)} />)}
              {draft.timeSlots.filter((slot) => slot.key.startsWith('custom_')).map((slot) => (
                <Chip
                  key={slot.key}
                  label={`${slot.startTime}-${slot.endTime}`}
                  active
                  onPress={() => patch({ timeSlots: draft.timeSlots.filter((item) => item.key !== slot.key) })}
                />
              ))}
            </View>
            <View style={educationalStyles.fieldPair}>
              <View style={educationalStyles.fieldHalf}>
                <Text style={educationalStyles.label}>Start Time</Text>
                <EducationalButton title={customStart || 'Start Time'} icon="time-outline" onPress={() => setDatePicker('custom_start')} secondary />
              </View>
              <View style={educationalStyles.fieldHalf}>
                <Text style={educationalStyles.label}>End Time</Text>
                <EducationalButton title={customEnd || 'End Time'} icon="time-outline" onPress={() => setDatePicker('custom_end')} secondary />
              </View>
            </View>
            {!!customTimeErrors[0] && <Text style={educationalStyles.error}>{customTimeErrors[0]}</Text>}
            <EducationalButton title="Add Custom Time" onPress={addCustomTime} secondary disabled={!customStart || !customEnd || !!customTimeErrors.length} />

            <Text style={[educationalStyles.label, { marginTop: 14 }]}>Attendees per Session</Text>
            <View style={educationalStyles.stepper}>
              <TouchableOpacity
                style={[
                  educationalStyles.stepperButton,
                  draft.capacity <= 1 && educationalStyles.stepperButtonDisabled,
                ]}
                onPress={() => commitCapacity(draft.capacity - 1)}
                disabled={draft.capacity <= 1}
                accessibilityRole="button"
                accessibilityLabel="Decrease attendees"
              >
                <Ionicons name="remove" size={22} color={colors.white} />
              </TouchableOpacity>
              <SemanticTextInput
                semanticType="number"
                minimum={1}
                maximum={EDUCATIONAL_ACTIVITY_MAX_CAPACITY}
                step={1}
                style={[educationalStyles.input, educationalStyles.stepperInput]}
                value={capacityInput}
                onChangeText={changeCapacity}
                onBlur={() => commitCapacity(capacityInput)}
                keyboardType="number-pad"
                selectTextOnFocus
                maxLength={String(EDUCATIONAL_ACTIVITY_MAX_CAPACITY).length}
                accessibilityLabel="Attendees per Session"
                placeholder="1"
                placeholderTextColor={colors.mutedText}
              />
              <TouchableOpacity
                style={[
                  educationalStyles.stepperButton,
                  draft.capacity >= EDUCATIONAL_ACTIVITY_MAX_CAPACITY && educationalStyles.stepperButtonDisabled,
                ]}
                onPress={() => commitCapacity(draft.capacity + 1)}
                disabled={draft.capacity >= EDUCATIONAL_ACTIVITY_MAX_CAPACITY}
                accessibilityRole="button"
                accessibilityLabel="Increase attendees"
              >
                <Ionicons name="add" size={22} color={colors.white} />
              </TouchableOpacity>
            </View>

            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Previous" icon="arrow-back" onPress={previousEditorStep} secondary style={{ flex: 1 }} />
              <EducationalButton title="Next: Audience" icon="arrow-forward" onPress={nextEditorStep} style={{ flex: 1 }} />
            </View>
              </>
            )}
            {editorStep === 3 && (
              <>
            <EducationalFormSectionHeader
              icon="person-add-outline"
              kicker="STEP 4 OF 5"
              title="Audience & access"
              detail="Define who the activity is for and where participants will attend."
            />
            <Text style={educationalStyles.label}>Target Audience</Text>
            <View style={educationalStyles.chipRow}>
              {EDUCATIONAL_AUDIENCE_OPTIONS.map((option) => <Chip key={option.key} label={option.label} active={draft.audienceKeys.includes(option.key)} onPress={() => toggleAudience(option.key)} />)}
            </View>
            {draft.specificEmployees.map((person) => <SelectedPerson key={person.employeeIdNormalized} person={person} onRemove={() => patch({ specificEmployees: draft.specificEmployees.filter((item) => item.employeeIdNormalized !== person.employeeIdNormalized) })} />)}

            {draft.deliveryMode !== 'online' && (
              <>
                <Text style={[educationalStyles.label, { marginTop: 14 }]}>Activity Location</Text>
                <TextInput style={educationalStyles.input} value={draft.location} onChangeText={(location) => patch({ location })} placeholder="Activity Location" placeholderTextColor={colors.mutedText} />
              </>
            )}
            {draft.deliveryMode !== 'physical' && (
              <>
                <Text style={educationalStyles.label}>Online Meeting Link</Text>
                <SemanticTextInput semanticType="url" style={educationalStyles.input} value={draft.meetingLink} onChangeText={(meetingLink) => patch({ meetingLink })} autoCapitalize="none" keyboardType="url" placeholder="https://" placeholderTextColor={colors.mutedText} />
              </>
            )}

            <EducationalFormSectionHeader
              icon="clipboard-outline"
              kicker="PARTICIPANT GUIDANCE"
              title="Instructions & registration"
              detail="Set participant guidance and the booking deadline."
            />
            <Text style={educationalStyles.label}>Specific Instructions</Text>
            <View style={educationalStyles.chipRow}>
              {EDUCATIONAL_INSTRUCTION_OPTIONS.map((option) => <Chip key={option.key} label={option.label} active={draft.instructionKeys.includes(option.key)} onPress={() => patch({ instructionKeys: toggleArray(draft.instructionKeys, option.key) })} />)}
            </View>
            <TextInput style={[educationalStyles.input, educationalStyles.multiline]} value={draft.instructionNotes} onChangeText={(instructionNotes) => patch({ instructionNotes })} multiline placeholder="Additional instructions" placeholderTextColor={colors.mutedText} />

            <Text style={educationalStyles.label}>Booking Deadline</Text>
            <View style={educationalStyles.fieldPair}>
              <EducationalButton
                title={draft.bookingDeadline ? bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey).dateKey : 'Deadline Date'}
                icon="calendar-outline"
                onPress={() => setDatePicker('deadline_date')}
                secondary
                style={educationalStyles.fieldHalf}
              />
              <EducationalButton
                title={draft.bookingDeadline ? bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey).timeKey : 'Deadline Time'}
                icon="time-outline"
                onPress={() => setDatePicker('deadline_time')}
                secondary
                style={educationalStyles.fieldHalf}
              />
            </View>
            {!!draft.bookingDeadline && (
              <View style={{ marginBottom: 14 }}>
                <Text style={educationalStyles.muted}>{formatEducationalDateTime(draft.bookingDeadline)}</Text>
                <EducationalButton title="Clear Deadline" onPress={() => patch({ bookingDeadline: '' })} secondary />
              </View>
            )}
            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Previous" icon="arrow-back" onPress={previousEditorStep} secondary style={{ flex: 1 }} />
              <EducationalButton title="Next: Policies" icon="arrow-forward" onPress={nextEditorStep} style={{ flex: 1 }} />
            </View>
              </>
            )}
            {editorStep === 4 && (
              <>
            <EducationalFormSectionHeader
              icon="options-outline"
              kicker="STEP 5 OF 5"
              title="Learning policies"
              detail="Confirm registration, attendance, capacity, audience and completion rules."
            />
            <EducationalActivityPolicyEditor draft={draft} onChange={patch} />
            <EducationTimeBalancePanel
              enabled={timeBalanceCreditEnabled}
              maxCreditHours={timeBalanceMaxCreditHours}
              ownerMarginMinutes={timeBalanceOwnerMarginMinutes}
              locked={timeBalanceSettingsLocked}
              unavailable={timeBalanceSettingsUnavailable}
              onToggle={setTimeBalanceCreditEnabled}
              onMaxCreditHoursChange={setTimeBalanceMaxCreditHours}
            />
            <View style={educationalStyles.actionRow}>
              <EducationalButton title="Previous" icon="arrow-back" onPress={previousEditorStep} secondary style={{ flex: 1 }} />
              <EducationalButton title="Review Activity" icon="eye-outline" onPress={nextEditorStep} style={{ flex: 1 }} />
            </View>
              </>
            )}
          </>
        )}
      </ScrollView>
      <EducationalPeoplePicker
        user={user}
        visible={!!picker}
        title={picker === 'speakers' ? 'Select Speakers' : picker === 'organizer' ? 'Select Organizer' : 'Specific Employees'}
        selected={picker === 'speakers' ? draft.speakers : picker === 'organizer' && draft.organizer ? [draft.organizer] : draft.specificEmployees}
        single={picker === 'organizer'}
        onClose={() => setPicker('')}
        onChange={(people) => patch(
          picker === 'speakers'
            ? { speakers: people }
            : picker === 'organizer'
              ? { organizer: people[0] || null }
              : { specificEmployees: people },
        )}
      />
      {!!datePicker && (
        <DateTimePicker
          value={datePicker === 'custom_start'
            ? timePickerValue(customStart)
            : datePicker === 'custom_end'
              ? timePickerValue(customEnd || customStart)
              : datePicker.startsWith('deadline')
            ? bookingDeadlinePickerValue(draft.bookingDeadline, draft.startDateKey)
            : asDate(datePicker === 'end' ? draft.endDateKey : draft.startDateKey)}
          mode={datePicker === 'deadline_time' || datePicker.startsWith('custom_') ? 'time' : 'date'}
          display={Platform.OS === 'ios'
            ? (datePicker === 'deadline_time' || datePicker.startsWith('custom_') ? 'compact' : 'inline')
            : 'default'}
          is24Hour
          onChange={(_, value) => {
            if (!value) {
              setDatePicker('');
              return;
            }
            const selected = dateKey(value);
            if (datePicker === 'start') patch({ startDateKey: selected });
            if (datePicker === 'end') patch({ endDateKey: selected });
            if (datePicker === 'specific') patch({ specificDateKeys: Array.from(new Set([...draft.specificDateKeys, selected])) });
            if (datePicker === 'deadline_date') {
              const current = bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey);
              patch({ bookingDeadline: bookingDeadlineIso(selected, current.timeKey) });
            }
            if (datePicker === 'deadline_time') {
              const current = bookingDeadlineParts(draft.bookingDeadline, draft.startDateKey);
              const selectedTime = timeKey(value);
              patch({ bookingDeadline: bookingDeadlineIso(current.dateKey, selectedTime) });
            }
            if (datePicker === 'custom_start') setCustomStart(timeKey(value));
            if (datePicker === 'custom_end') setCustomEnd(timeKey(value));
            setDatePicker('');
          }}
        />
      )}
      <EducationalAlertModal
        visible={!!notice}
        title={notice?.title || ''}
        message={notice?.message}
        onPrimary={() => {
          const afterClose = notice?.afterClose;
          setNotice(null);
          afterClose?.();
        }}
      />
    </SafeAreaView>
  );
}

function publishedAudienceLabel(draft: EducationalActivityDraft): string {
  if (draft.audienceKeys.includes('all')) return 'All Staff';
  const labels: string[] = EDUCATIONAL_AUDIENCE_OPTIONS
    .filter((option) => draft.audienceKeys.includes(option.key))
    .map((option) => option.label);
  if (draft.specificEmployees.length || draft.audienceKeys.some((key) => key.startsWith('employee:'))) {
    labels.push(`${draft.specificEmployees.length} Specific Employee${draft.specificEmployees.length === 1 ? '' : 's'}`);
  }
  return labels.join(', ') || 'Not available';
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const educationalStyles = useEducationalStyles();
  return (
    <TouchableOpacity
      style={[educationalStyles.chip, active && educationalStyles.chipActive]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Text style={[educationalStyles.chipText, active && educationalStyles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function SelectedPerson({ person, onRemove }: { person: EducationalPerson; onRemove: () => void }) {
  const educationalStyles = useEducationalStyles();
  return (
    <View style={educationalStyles.selectedRow}>
      <View style={{ flex: 1 }}>
        <Text style={educationalStyles.selectedName}>{person.fullName}</Text>
        <Text style={educationalStyles.selectedId}>{person.employeeId}</Text>
      </View>
      <TouchableOpacity onPress={onRemove} accessibilityLabel={`Remove ${person.fullName}`}>
        <Ionicons name="close-circle" size={22} color={colors.red} />
      </TouchableOpacity>
    </View>
  );
}

function ExternalSpeakersEditor({
  speakers,
  name,
  title,
  organization,
  onName,
  onTitle,
  onOrganization,
  onAdd,
  onRemove,
}: {
  speakers: EducationalExternalSpeaker[];
  name: string;
  title: string;
  organization: string;
  onName: (value: string) => void;
  onTitle: (value: string) => void;
  onOrganization: (value: string) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  const educationalStyles = useEducationalStyles();
  return (
    <>
      <TextInput style={educationalStyles.input} value={name} onChangeText={onName} placeholder="Speaker Name" placeholderTextColor={colors.mutedText} />
      <TextInput style={educationalStyles.input} value={title} onChangeText={onTitle} placeholder="Title (optional)" placeholderTextColor={colors.mutedText} />
      <TextInput style={educationalStyles.input} value={organization} onChangeText={onOrganization} placeholder="Organization (optional)" placeholderTextColor={colors.mutedText} />
      <EducationalButton title="Add Speaker" icon="add" onPress={onAdd} secondary disabled={!name.trim()} />
      {speakers.map((speaker, index) => (
        <View key={`${speaker.name}_${index}`} style={educationalStyles.selectedRow}>
          <View style={{ flex: 1 }}>
            <Text style={educationalStyles.selectedName}>{speaker.name}</Text>
            {!!(speaker.title || speaker.organization) && (
              <Text style={educationalStyles.selectedId}>
                {[speaker.title, speaker.organization].filter(Boolean).join(' · ')}
              </Text>
            )}
          </View>
          <TouchableOpacity onPress={() => onRemove(index)}>
            <Ionicons name="close-circle" size={22} color={colors.red} />
          </TouchableOpacity>
        </View>
      ))}
    </>
  );
}
