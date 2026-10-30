import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useMemo, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { getCurrentPeriod } from '../usePeriodCalculation';
import type {
  ExcellenceAudience,
  ExcellenceCategory,
  ExcellenceRewardKey,
  RcaAudience,
  RcaChallengeDraft,
  RcaChallengeFormat,
  RcaQuestion,
  RcaQuestionType,
  RcaReward,
  RcaRubricCriterion,
  RcaScoringMode,
  RcaWinnerRule,
} from './excellenceTypes';
import { FORMAT_META, SCORING_META } from './rcaChallengeUi';
import { newQuestion, publishRcaChallenge, saveRcaChallengeDraft } from './rcaChallengesService';

const UNIT_AUDIENCES: Array<{ label: ExcellenceAudience; audience: RcaAudience; icon: string }> = [
  { label: 'All RTs', audience: { kind: 'all' }, icon: 'people-outline' },
  { label: 'Critical Care', audience: { kind: 'unit', unit: 'critical_care' }, icon: 'pulse-outline' },
  { label: 'General Care', audience: { kind: 'unit', unit: 'general_care' }, icon: 'bed-outline' },
  { label: 'ER', audience: { kind: 'unit', unit: 'er' }, icon: 'medkit-outline' },
  { label: 'Ambulatory', audience: { kind: 'unit', unit: 'ambulatory' }, icon: 'walk-outline' },
  { label: 'Selected Staff' as ExcellenceAudience, audience: { kind: 'specific', employeeIds: [] }, icon: 'person-add-outline' },
];

const REWARDS: Array<{ key: ExcellenceRewardKey; label: string; icon: string; helper: string }> = [
  { key: 'preferred_area', label: 'Preferred Area Pass', icon: 'location-outline', helper: 'Priority for one eligible preferred area.' },
  { key: 'no_float', label: 'No-Float Pass', icon: 'lock-closed-outline', helper: 'Stay in the assigned area for one eligible shift.' },
  { key: 'preferred_shift', label: 'Preferred Shift Token', icon: 'sunny-outline', helper: 'Priority for one eligible Day or Night preference.' },
  { key: 'recognition_time', label: 'Recognition Time', icon: 'time-outline', helper: 'A limited recognition time award.' },
  { key: 'custom', label: 'Custom Reward', icon: 'sparkles-outline', helper: 'Create a tailored recognition reward.' },
];

const DEFAULT_RUBRIC: RcaRubricCriterion[] = [
  { id: 'impact', label: 'Clinical impact', weight: 35 },
  { id: 'quality', label: 'Quality & safety', weight: 30 },
  { id: 'practical', label: 'Practicality', weight: 20 },
  { id: 'clarity', label: 'Clarity', weight: 15 },
];

function emptyDraft(format: RcaChallengeFormat): RcaChallengeDraft {
  const period = getCurrentPeriod();
  const now = Date.now();
  return {
    title: '',
    description: '',
    format,
    category: FORMAT_META[format].category,
    audience: { kind: 'all' },
    winnerRule: 'top',
    winnerCount: format === 'live_bowl' ? 1 : 3,
    qualifyingScore: 80,
    scoringMode: format === 'mission' || format === 'judged' ? 'accuracy' : 'accuracy_speed',
    attemptLimit: 1,
    timeLimitSeconds: format === 'quiz' ? 300 : 0,
    questionLimit: 0,
    points: 100,
    startAtMs: now,
    endAtMs: period.endDate.getTime(),
    isMystery: false,
    seasonKey: `${period.year}_p${period.period}`,
    seasonLabel: `Period ${period.period}`,
    reward: { kind: 'preferred_area', label: 'Preferred Area Pass' },
    entryPrompt: '',
    rubric: format === 'judged' ? DEFAULT_RUBRIC : [],
    bowlTeams: format === 'live_bowl' ? ['Team A', 'Team B'] : [],
    questions: ['quiz', 'clinical_case', 'team_quiz', 'live_bowl'].includes(format) ? [newQuestion(1)] : [],
  };
}

export default function RcaChallengeBuilder({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 || fontScale > 1.12;
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [draft, setDraft] = useState<RcaChallengeDraft>(emptyDraft('quiz'));
  const [rewardKey, setRewardKey] = useState<ExcellenceRewardKey>('preferred_area');
  const [customReward, setCustomReward] = useState('');
  const [recognitionHours, setRecognitionHours] = useState('2');
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState('');
  const [teamText, setTeamText] = useState('Team A\nTeam B');

  const formatMeta = FORMAT_META[draft.format];
  const ready = useMemo(() => {
    if (!draft.title.trim()) return false;
    if (['quiz', 'clinical_case', 'team_quiz', 'live_bowl'].includes(draft.format)) {
      if (!draft.questions.length) return false;
      if (draft.questions.some((q) => !q.prompt.trim() || !q.correctOptionIds?.length || (q.type !== 'boolean' && q.options.filter((o) => o.text.trim()).length < 2))) return false;
    }
    if (['judged', 'mission'].includes(draft.format) && !draft.entryPrompt.trim()) return false;
    if (draft.format === 'judged' && !draft.rubric.length) return false;
    if (draft.format === 'live_bowl' && draft.bowlTeams.filter(Boolean).length < 2) return false;
    return true;
  }, [draft]);

  function chooseFormat(format: RcaChallengeFormat) {
    setDraft(emptyDraft(format));
    setRewardKey('preferred_area');
    setCustomReward('');
    setRecognitionHours('2');
    setTeamText(format === 'live_bowl' ? 'Team A\nTeam B' : '');
    setSavedId('');
    setStep(2);
  }

  function chooseAudience(audience: RcaAudience) {
    setDraft((current) => ({ ...current, audience }));
  }

  function setWinnerRule(winnerRule: RcaWinnerRule) {
    setDraft((current) => ({ ...current, winnerRule }));
  }

  function setScoring(scoringMode: RcaScoringMode) {
    setDraft((current) => ({ ...current, scoringMode }));
  }

  function setReward(key: ExcellenceRewardKey) {
    setRewardKey(key);
    const selected = REWARDS.find((item) => item.key === key)!;
    const reward: RcaReward = key === 'recognition_time'
      ? { kind: key, label: selected.label, hours: Number(recognitionHours || 2) }
      : key === 'custom'
        ? { kind: key, label: customReward.trim() || 'Recognition Reward' }
        : { kind: key, label: selected.label };
    setDraft((current) => ({ ...current, reward }));
  }

  function updateQuestion(index: number, patch: Partial<RcaQuestion>) {
    setDraft((current) => ({
      ...current,
      questions: current.questions.map((question, qIndex) => qIndex === index ? { ...question, ...patch } : question),
    }));
  }

  function updateQuestionType(index: number, type: RcaQuestionType) {
    const current = draft.questions[index];
    if (!current) return;
    if (type === 'boolean') {
      updateQuestion(index, {
        type,
        options: [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }],
        correctOptionIds: ['true'],
      });
      return;
    }
    const options = current.type === 'boolean'
      ? [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }]
      : current.options;
    updateQuestion(index, { type, options, correctOptionIds: [] });
  }

  function updateOption(questionIndex: number, optionIndex: number, text: string) {
    const question = draft.questions[questionIndex];
    const options = question.options.map((option, index) => index === optionIndex ? { ...option, text } : option);
    updateQuestion(questionIndex, { options });
  }

  function toggleCorrect(questionIndex: number, optionId: string) {
    const question = draft.questions[questionIndex];
    const selected = question.correctOptionIds || [];
    const next = question.type === 'multiple'
      ? (selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId])
      : [optionId];
    updateQuestion(questionIndex, { correctOptionIds: next });
  }

  function addQuestion() {
    setDraft((current) => ({ ...current, questions: [...current.questions, newQuestion(current.questions.length + 1)] }));
  }

  function removeQuestion(index: number) {
    setDraft((current) => ({ ...current, questions: current.questions.filter((_, qIndex) => qIndex !== index) }));
  }

  function updateRubric(index: number, patch: Partial<RcaRubricCriterion>) {
    setDraft((current) => ({ ...current, rubric: current.rubric.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row) }));
  }

  function addRubric() {
    setDraft((current) => ({ ...current, rubric: [...current.rubric, { id: `criterion_${Date.now().toString(36)}`, label: '', weight: 10 }] }));
  }

  function normalizedDraft() {
    const selected = REWARDS.find((item) => item.key === rewardKey)!;
    const reward: RcaReward = rewardKey === 'recognition_time'
      ? { kind: rewardKey, label: selected.label, hours: Math.max(0.5, Math.min(12, Number(recognitionHours || 2))) }
      : rewardKey === 'custom'
        ? { kind: rewardKey, label: customReward.trim() || 'Recognition Reward' }
        : { kind: rewardKey, label: selected.label };
    const teams = draft.format === 'live_bowl' ? teamText.split(/\r?\n|,/).map((value) => value.trim()).filter(Boolean) : draft.bowlTeams;
    return { ...draft, reward, bowlTeams: teams, questionLimit: draft.questions.length };
  }

  async function save(publish: boolean) {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const saved = await saveRcaChallengeDraft(normalizedDraft(), savedId || undefined);
      setSavedId(saved.id);
      if (publish) {
        await publishRcaChallenge(saved.id);
        Alert.alert('Challenge published', 'It is ready for the selected participants.');
        onCreated();
        onClose();
      } else {
        Alert.alert('Draft saved', 'You can publish it when you are ready.');
        onCreated();
      }
    } catch (error: any) {
      Alert.alert('Could not save challenge', error?.message || 'Please review the challenge and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} showsVerticalScrollIndicator={false}>
        <View style={s.topBar}>
          <TouchableOpacity onPress={step === 1 ? onClose : () => setStep((value) => Math.max(1, value - 1) as any)} style={s.roundButton}><Ionicons name="arrow-back" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
          <View style={s.topCopy}><Text style={s.topKicker}>CHALLENGE STUDIO</Text><Text style={s.topTitle}>{step === 1 ? 'Choose a format' : draft.title || formatMeta.label}</Text></View>
          <TouchableOpacity onPress={onClose} style={s.roundButton}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity>
        </View>

        {step === 1 && <FormatStep onChoose={chooseFormat} compact={compact} />}
        {step === 2 && <BasicsStep draft={draft} setDraft={setDraft} chooseAudience={chooseAudience} setWinnerRule={setWinnerRule} />}
        {step === 3 && (
          <ContentStep
            draft={draft}
            setDraft={setDraft}
            updateQuestion={updateQuestion}
            updateQuestionType={updateQuestionType}
            updateOption={updateOption}
            toggleCorrect={toggleCorrect}
            addQuestion={addQuestion}
            removeQuestion={removeQuestion}
            updateRubric={updateRubric}
            addRubric={addRubric}
            teamText={teamText}
            setTeamText={setTeamText}
          />
        )}
        {step === 4 && (
          <RulesStep
            draft={draft}
            setDraft={setDraft}
            rewardKey={rewardKey}
            setReward={setReward}
            customReward={customReward}
            setCustomReward={(value) => { setCustomReward(value); setDraft((current) => ({ ...current, reward: { kind: 'custom', label: value || 'Recognition Reward' } })); }}
            recognitionHours={recognitionHours}
            setRecognitionHours={(value) => { setRecognitionHours(value); setDraft((current) => ({ ...current, reward: { kind: 'recognition_time', label: 'Recognition Time', hours: Number(value || 2) } })); }}
            setScoring={setScoring}
          />
        )}

        {step > 1 && (
          <View style={s.footerActions}>
            {step < 4 ? (
              <TouchableOpacity onPress={() => setStep((value) => Math.min(4, value + 1) as any)} disabled={step === 2 && !draft.title.trim()} style={[s.primaryButton, step === 2 && !draft.title.trim() && s.disabled]}>
                <Text style={s.primaryButtonText}>Continue</Text><Ionicons name="arrow-forward" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} />
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity onPress={() => save(false)} disabled={!ready || busy} style={[s.secondaryButton, (!ready || busy) && s.disabled]}>
                  {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'text')} /> : <><Ionicons name="save-outline" size={17} color={appearanceColor(colors.navy, 'text')} /><Text style={s.secondaryButtonText}>Save Draft</Text></>}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => save(true)} disabled={!ready || busy} style={[s.primaryButton, (!ready || busy) && s.disabled]}>
                  {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Text style={s.primaryButtonText}>Publish Challenge</Text><Ionicons name="rocket-outline" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></>}
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function FormatStep({ onChoose, compact }: { onChoose: (format: RcaChallengeFormat) => void; compact: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return (
    <>
      <LinearGradient colors={['#071C38', '#0B2A52', '#173D68']} style={s.hero}>
        <View style={s.heroGlow} /><View style={s.heroIcon}><Ionicons name="sparkles" size={27} color="#FFD88A" /></View>
        <Text style={s.heroKicker}>BUILD THE EXPERIENCE</Text><Text style={s.heroTitle}>Pick the kind of competition.</Text><Text style={s.heroBody}>DutySync adapts the scoring, content and winner flow to the format you choose.</Text>
      </LinearGradient>
      <View style={s.formatGrid}>
        {(Object.keys(FORMAT_META) as RcaChallengeFormat[]).map((format) => {
          const meta = FORMAT_META[format];
          return <TouchableOpacity key={format} onPress={() => onChoose(format)} activeOpacity={0.84} style={[s.formatCard, compact && s.formatCardCompact]}><View style={s.formatIcon}><Ionicons name={meta.icon as any} size={23} color={appearanceColor(colors.blue, 'info')} /></View><Text style={s.formatTitle}>{meta.label}</Text><Text style={s.formatBody}>{meta.description}</Text><View style={s.formatArrow}><Ionicons name="arrow-forward" size={15} color={appearanceColor(colors.coral, 'accent')} /></View></TouchableOpacity>;
        })}
      </View>
    </>
  );
}

function BasicsStep({ draft, setDraft, chooseAudience, setWinnerRule }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return (
    <View style={s.sheet}>
      <StepHeading number="1" title="Name the challenge" subtitle="Keep it short and memorable." />
      <TextInput value={draft.title} onChangeText={(title) => setDraft((current: any) => ({ ...current, title }))} placeholder="Ventilator Master" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={s.input} />
      <TextInput value={draft.description} onChangeText={(description) => setDraft((current: any) => ({ ...current, description }))} placeholder="What makes this challenge worth joining?" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} multiline textAlignVertical="top" style={[s.input, s.textArea]} />

      <StepHeading number="2" title="Who can join?" subtitle="Choose one group. You can change it before publishing." />
      <View style={s.chipWrap}>{UNIT_AUDIENCES.map((item) => <SelectChip key={item.label} label={item.label} icon={item.icon} selected={draft.audience.kind === item.audience.kind && (item.audience.kind !== 'unit' || draft.audience.unit === item.audience.unit)} onPress={() => chooseAudience(item.audience)} />)}</View>
      {draft.audience.kind === 'specific' && <><Text style={s.fieldLabel}>Selected staff</Text><TextInput value={(draft.audience.employeeIds || []).join(', ')} onChangeText={(value) => setDraft((current: any) => ({ ...current, audience: { kind: 'specific', employeeIds: value.split(/[,\s]+/).map((item: string) => item.trim()).filter(Boolean) } }))} placeholder="Employee numbers, separated by commas" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={s.input} autoCapitalize="characters" /></>}

      <StepHeading number="3" title="How many winners?" subtitle="Pick a fixed top group or let everyone who reaches the target qualify." />
      <View style={s.segmentRow}><SelectChip label="Top finishers" selected={draft.winnerRule === 'top'} onPress={() => setWinnerRule('top')} /><SelectChip label="Everyone who qualifies" selected={draft.winnerRule === 'qualified'} onPress={() => setWinnerRule('qualified')} /></View>
      {draft.winnerRule === 'top' ? <NumberField label="Winner count" value={String(draft.winnerCount)} onChange={(value) => setDraft((current: any) => ({ ...current, winnerCount: Math.max(1, Math.min(50, Number(value || 1))) }))} suffix="winners" /> : <NumberField label="Qualification target" value={String(draft.qualifyingScore)} onChange={(value) => setDraft((current: any) => ({ ...current, qualifyingScore: Math.max(1, Math.min(100, Number(value || 80))) }))} suffix="%" />}
    </View>
  );
}

function ContentStep(props: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  const { draft } = props;
  if (['quiz', 'clinical_case', 'team_quiz', 'live_bowl'].includes(draft.format)) {
    return (
      <View style={s.sheet}>
        <StepHeading number="4" title={draft.format === 'live_bowl' ? 'Build the bowl' : 'Build the questions'} subtitle={draft.format === 'clinical_case' ? 'Use each question as the next decision in the case.' : 'Correct answers stay hidden until the challenge is scored.'} />
        {draft.format === 'live_bowl' && <><Text style={s.fieldLabel}>Teams · one per line</Text><TextInput value={props.teamText} onChangeText={props.setTeamText} multiline style={[s.input, s.textArea]} placeholder={'Team A\nTeam B'} /></>}
        {draft.questions.map((question: RcaQuestion, index: number) => <QuestionEditor key={question.id} question={question} index={index} {...props} />)}
        <TouchableOpacity onPress={props.addQuestion} style={s.addButton}><Ionicons name="add-circle-outline" size={18} color={appearanceColor(colors.blue, 'info')} /><Text style={s.addButtonText}>Add Question</Text></TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={s.sheet}>
      <StepHeading number="4" title={draft.format === 'judged' ? 'Set the showcase brief' : 'Set the mission'} subtitle={draft.format === 'judged' ? 'Participants submit one entry for review.' : 'Describe exactly what counts as completion.'} />
      <TextInput value={draft.entryPrompt} onChangeText={(entryPrompt) => props.setDraft((current: any) => ({ ...current, entryPrompt }))} multiline textAlignVertical="top" placeholder={draft.format === 'judged' ? 'Describe the idea, case, teaching session or improvement to submit.' : 'Describe the mission and what the participant should submit.'} placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={[s.input, s.largeArea]} />
      {draft.format === 'judged' && <><StepHeading number="5" title="Review rubric" subtitle="Each entry is scored against the same criteria." />{draft.rubric.map((row: RcaRubricCriterion, index: number) => <View key={row.id} style={s.rubricRow}><TextInput value={row.label} onChangeText={(label) => props.updateRubric(index, { label })} placeholder="Criterion" style={[s.input, s.rubricLabel]} /><TextInput value={String(row.weight)} onChangeText={(weight) => props.updateRubric(index, { weight: Math.max(1, Math.min(100, Number(weight || 1))) })} keyboardType="number-pad" style={[s.input, s.rubricWeight]} /><Text style={s.percentMark}>%</Text></View>)}<TouchableOpacity onPress={props.addRubric} style={s.addButton}><Ionicons name="add-circle-outline" size={18} color={appearanceColor(colors.blue, 'info')} /><Text style={s.addButtonText}>Add Criterion</Text></TouchableOpacity></>}
    </View>
  );
}

function QuestionEditor({ question, index, updateQuestion, updateQuestionType, updateOption, toggleCorrect, removeQuestion }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return (
    <View style={s.questionCard}>
      <View style={s.questionHeader}><View><Text style={s.questionKicker}>QUESTION {index + 1}</Text><Text style={s.questionHeaderTitle}>{question.type === 'multiple' ? 'Multiple select' : question.type === 'boolean' ? 'True / False' : 'Single answer'}</Text></View><TouchableOpacity onPress={() => removeQuestion(index)} style={s.deleteButton}><Ionicons name="trash-outline" size={17} color={appearanceColor(colors.coral, 'accent')} /></TouchableOpacity></View>
      <View style={s.chipWrap}><SelectChip label="Single" selected={question.type === 'single'} onPress={() => updateQuestionType(index, 'single')} /><SelectChip label="Multiple" selected={question.type === 'multiple'} onPress={() => updateQuestionType(index, 'multiple')} /><SelectChip label="True / False" selected={question.type === 'boolean'} onPress={() => updateQuestionType(index, 'boolean')} /></View>
      <TextInput value={question.prompt} onChangeText={(prompt) => updateQuestion(index, { prompt })} multiline textAlignVertical="top" placeholder="Write the question or clinical decision" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={[s.input, s.textArea]} />
      {question.options.map((option: any, optionIndex: number) => {
        const correct = (question.correctOptionIds || []).includes(option.id);
        return <View key={option.id} style={s.optionEditorRow}><TouchableOpacity onPress={() => toggleCorrect(index, option.id)} style={[s.correctButton, correct && s.correctButtonActive]}><Ionicons name={correct ? 'checkmark' : 'ellipse-outline'} size={15} color={correct ? '#fff' : appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity><TextInput value={option.text} editable={question.type !== 'boolean'} onChangeText={(value) => updateOption(index, optionIndex, value)} placeholder={`Option ${optionIndex + 1}`} placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={[s.input, s.optionInput, question.type === 'boolean' && s.optionInputLocked]} /></View>;
      })}
      <TextInput value={question.explanation || ''} onChangeText={(explanation) => updateQuestion(index, { explanation })} placeholder="Why is this the best answer? (shown after submission)" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} multiline style={[s.input, s.explanationInput]} />
    </View>
  );
}

function RulesStep({ draft, setDraft, rewardKey, setReward, customReward, setCustomReward, recognitionHours, setRecognitionHours, setScoring }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return (
    <View style={s.sheet}>
      {!['judged', 'mission', 'live_bowl'].includes(draft.format) && <><StepHeading number="5" title="Scoring" subtitle="Choose what matters most in the ranking." />{(Object.keys(SCORING_META) as RcaScoringMode[]).map((mode) => <TouchableOpacity key={mode} onPress={() => setScoring(mode)} style={[s.ruleChoice, draft.scoringMode === mode && s.ruleChoiceActive]}><View style={[s.radio, draft.scoringMode === mode && s.radioActive]}>{draft.scoringMode === mode && <View style={s.radioDot} />}</View><View style={s.flex}><Text style={s.ruleChoiceTitle}>{SCORING_META[mode].label}</Text><Text style={s.ruleChoiceBody}>{SCORING_META[mode].description}</Text></View></TouchableOpacity>)}<View style={s.twoCol}><NumberField label="Attempts" value={String(draft.attemptLimit)} onChange={(value) => setDraft((current: any) => ({ ...current, attemptLimit: Math.max(1, Math.min(5, Number(value || 1))) }))} suffix="max" /><NumberField label="Time limit" value={String(draft.timeLimitSeconds ? Math.round(draft.timeLimitSeconds / 60) : 0)} onChange={(value) => setDraft((current: any) => ({ ...current, timeLimitSeconds: Math.max(0, Math.min(60, Number(value || 0))) * 60 }))} suffix="min" /></View></>}

      <StepHeading number="6" title="Recognition reward" subtitle="The competition is about achievement; the reward comes after the win." />
      <View style={s.rewardList}>{REWARDS.map((reward) => <TouchableOpacity key={reward.key} onPress={() => setReward(reward.key)} style={[s.rewardRow, rewardKey === reward.key && s.rewardRowActive]}><View style={[s.rewardIcon, rewardKey === reward.key && s.rewardIconActive]}><Ionicons name={reward.icon as any} size={19} color={rewardKey === reward.key ? appearanceColor(colors.navy, 'onFilledAction') : appearanceColor(colors.coral, 'accent')} /></View><View style={s.flex}><Text style={s.rewardTitle}>{reward.label}</Text><Text style={s.rewardBody}>{reward.helper}</Text></View><Ionicons name={rewardKey === reward.key ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={rewardKey === reward.key ? appearanceColor(colors.green, 'success') : appearanceColor('#C7CFD8', 'disabledText')} /></TouchableOpacity>)}</View>
      {rewardKey === 'recognition_time' && <NumberField label="Recognition time" value={recognitionHours} onChange={setRecognitionHours} suffix="hours" />}
      {rewardKey === 'custom' && <TextInput value={customReward} onChangeText={setCustomReward} placeholder="Reward name" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={s.input} />}

      <StepHeading number="7" title="How long is it open?" subtitle="Choose a simple window. The challenge starts when you publish it." />
      <View style={s.chipWrap}>
        {[
          { label: '24 hours', ms: 24 * 60 * 60 * 1000 },
          { label: '3 days', ms: 3 * 24 * 60 * 60 * 1000 },
          { label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
          { label: 'End of Period', ms: Math.max(60 * 60 * 1000, getCurrentPeriod().endDate.getTime() - Date.now()) },
        ].map((item) => {
          const target = Date.now() + item.ms;
          const selected = Math.abs(Number(draft.endAtMs || 0) - target) < 10 * 60 * 1000 || (item.label === 'End of Period' && Math.abs(Number(draft.endAtMs || 0) - getCurrentPeriod().endDate.getTime()) < 10 * 60 * 1000);
          return <SelectChip key={item.label} label={item.label} selected={selected} onPress={() => { const now = Date.now(); setDraft((current: any) => ({ ...current, startAtMs: now, endAtMs: item.label === 'End of Period' ? getCurrentPeriod().endDate.getTime() : now + item.ms })); }} />;
        })}
      </View>

      <StepHeading number="8" title="Final touches" subtitle="Optional controls that keep the challenge fresh." />
      <TouchableOpacity onPress={() => setDraft((current: any) => ({ ...current, isMystery: !current.isMystery }))} style={[s.mysteryToggle, draft.isMystery && s.mysteryToggleActive]}><View style={s.mysteryToggleIcon}><Ionicons name="gift-outline" size={20} color={draft.isMystery ? '#fff' : appearanceColor(colors.purple, 'violet')} /></View><View style={s.flex}><Text style={[s.mysteryTitle, draft.isMystery && { color: '#fff' }]}>Mystery reveal</Text><Text style={[s.mysteryBody, draft.isMystery && { color: '#DDD5FF' }]}>Hide the challenge details until it opens.</Text></View><Ionicons name={draft.isMystery ? 'toggle' : 'toggle-outline'} size={30} color={draft.isMystery ? '#fff' : appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>
    </View>
  );
}

function StepHeading({ number, title, subtitle }: { number: string; title: string; subtitle: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return <View style={s.stepHeading}><View style={s.stepNumber}><Text style={s.stepNumberText}>{number}</Text></View><View style={s.flex}><Text style={s.stepTitle}>{title}</Text><Text style={s.stepSubtitle}>{subtitle}</Text></View></View>;
}

function SelectChip({ label, selected, onPress, icon }: { label: string; selected: boolean; onPress: () => void; icon?: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return <TouchableOpacity onPress={onPress} style={[s.chip, selected && s.chipActive]}><>{icon ? <Ionicons name={icon as any} size={14} color={selected ? '#fff' : appearanceColor(colors.navy, 'text')} /> : null}</><Text style={[s.chipText, selected && s.chipTextActive]}>{label}</Text></TouchableOpacity>;
}

function NumberField({ label, value, onChange, suffix }: { label: string; value: string; onChange: (value: string) => void; suffix: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaBuilder);
  const s = appearance.styles;
  return <View style={s.numberField}><Text style={s.numberLabel}>{label}</Text><View style={s.numberInputRow}><TextInput value={value} onChangeText={(text) => onChange(text.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" style={s.numberInput} /><Text style={s.numberSuffix}>{suffix}</Text></View></View>;
}

const baseReviewedStyles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: 16, paddingBottom: 50 },
  topBar: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10 },
  roundButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  topCopy: { flex: 1, minWidth: 0 },
  topKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  topTitle: { color: colors.navy, fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 2 },
  hero: { minHeight: 210, borderRadius: 28, padding: 20, overflow: 'hidden', ...shadow.soft },
  heroGlow: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -105, top: -115, backgroundColor: 'rgba(255,111,97,0.13)' },
  heroIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  heroKicker: { color: '#BDD3E8', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 16 },
  heroTitle: { color: '#fff', fontSize: 24, lineHeight: 29, fontWeight: '900', marginTop: 5 },
  heroBody: { color: '#D2E2F1', fontSize: 11.5, lineHeight: 17, fontWeight: '600', marginTop: 6, maxWidth: 520 },
  formatGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  formatCard: { width: '48%', minHeight: 182, borderRadius: 23, padding: 15, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  formatCardCompact: { width: '100%', minHeight: 150 },
  formatIcon: { width: 45, height: 45, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  formatTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900', marginTop: 11 },
  formatBody: { color: colors.mutedText, fontSize: 10, lineHeight: 15, fontWeight: '600', marginTop: 4, flex: 1 },
  formatArrow: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EB', alignSelf: 'flex-end' },
  sheet: { borderRadius: 26, padding: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  stepHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 16 },
  stepNumber: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EB' },
  stepNumberText: { color: colors.coral, fontSize: 10, fontWeight: '900' },
  stepTitle: { color: colors.navy, fontSize: 14, lineHeight: 18, fontWeight: '900' },
  stepSubtitle: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '600', marginTop: 2 },
  input: { minHeight: 48, borderRadius: 15, marginTop: 10, paddingHorizontal: 13, paddingVertical: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '650' as any },
  textArea: { minHeight: 90 },
  largeArea: { minHeight: 150 },
  fieldLabel: { color: colors.navy, fontSize: 10.5, fontWeight: '900', marginTop: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  segmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  chip: { minHeight: 42, borderRadius: 13, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: '#F4F7FA', borderWidth: 1, borderColor: '#E2E7ED' },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.navy, fontSize: 10, fontWeight: '850' as any },
  chipTextActive: { color: '#fff' },
  numberField: { minHeight: 70, borderRadius: 17, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E3E8EF' },
  numberLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '800' },
  numberInputRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  numberInput: { flex: 1, minHeight: 32, color: colors.navy, fontSize: 18, fontWeight: '900', padding: 0 },
  numberSuffix: { color: colors.mutedText, fontSize: 10, fontWeight: '800' },
  questionCard: { borderRadius: 21, marginTop: 12, padding: 13, backgroundColor: '#F9FBFD', borderWidth: 1, borderColor: '#E5EBF1' },
  questionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  questionKicker: { color: colors.coral, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  questionHeaderTitle: { color: colors.navy, fontSize: 12.5, fontWeight: '900', marginTop: 2 },
  deleteButton: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF1ED' },
  optionEditorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7 },
  correctButton: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F6', borderWidth: 1, borderColor: '#DDE4EB' },
  correctButtonActive: { backgroundColor: colors.green, borderColor: colors.green },
  optionInput: { flex: 1, marginTop: 0 },
  optionInputLocked: { backgroundColor: '#F2F4F7', color: colors.navy },
  explanationInput: { minHeight: 70 },
  addButton: { minHeight: 48, borderRadius: 15, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: '#D6EAF8' },
  addButtonText: { color: colors.blue, fontSize: 11, fontWeight: '900' },
  rubricRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rubricLabel: { flex: 1 },
  rubricWeight: { width: 72, textAlign: 'center' },
  percentMark: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  ruleChoice: { minHeight: 74, borderRadius: 18, marginTop: 9, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  ruleChoiceActive: { backgroundColor: '#F4F8FF', borderColor: '#B9D2F8' },
  radio: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#CAD3DE' },
  radioActive: { borderColor: colors.blue },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.blue },
  ruleChoiceTitle: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  ruleChoiceBody: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '600', marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 8 },
  rewardList: { gap: 8, marginTop: 10 },
  rewardRow: { minHeight: 72, borderRadius: 18, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F9FAFC', borderWidth: 1, borderColor: '#E4E9EF' },
  rewardRowActive: { backgroundColor: '#FFF8F4', borderColor: '#FFD8CA' },
  rewardIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0EB' },
  rewardIconActive: { backgroundColor: colors.coral },
  rewardTitle: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  rewardBody: { color: colors.mutedText, fontSize: 9.2, lineHeight: 13, fontWeight: '600', marginTop: 2 },
  mysteryToggle: { minHeight: 84, borderRadius: 20, marginTop: 10, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F7F3FF', borderWidth: 1, borderColor: '#E9E1FF' },
  mysteryToggleActive: { backgroundColor: colors.purple, borderColor: colors.purple },
  mysteryToggleIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  mysteryTitle: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  mysteryBody: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '600', marginTop: 2 },
  footerActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  primaryButton: { flex: 1, minHeight: 56, borderRadius: 18, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.coral },
  primaryButtonText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  secondaryButton: { minWidth: 115, minHeight: 56, borderRadius: 18, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DDE4EB' },
  secondaryButtonText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  disabled: { opacity: 0.45 },
});
