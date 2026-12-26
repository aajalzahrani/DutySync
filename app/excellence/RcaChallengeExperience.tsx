import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useState } from 'react';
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
import type {
  RcaAutomaticResult,
  RcaChallengeDetail,
  RcaQuestion,
} from './excellenceTypes';
import { FORMAT_META, challengeStateCopy, formatDuration } from './rcaChallengeUi';
import {
  loadRcaChallenge,
  startRcaChallenge,
  submitRcaAnswers,
  submitRcaEntry,
} from './rcaChallengesService';

export default function RcaChallengeExperience({
  initial,
  onBack,
  onChanged,
  readOnly = false,
}: {
  initial: RcaChallengeDetail;
  onBack: () => void;
  onChanged?: () => void;
  readOnly?: boolean;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 || fontScale > 1.12;
  const [detail, setDetail] = useState(initial);
  const [questions, setQuestions] = useState<Array<Omit<RcaQuestion, 'correctOptionIds' | 'explanation'>>>([]);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [questionIndex, setQuestionIndex] = useState(0);
  const [attemptStartedAt, setAttemptStartedAt] = useState(0);
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(0);
  const [clockNow, setClockNow] = useState(Date.now());
  const [result, setResult] = useState<RcaAutomaticResult | null>(null);
  const [entryText, setEntryText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const challenge = detail.challenge;
  const meta = FORMAT_META[challenge.format];
  const activeQuestion = questions[questionIndex];
  const automatic = ['quiz', 'clinical_case', 'team_quiz'].includes(challenge.format);
  const entryChallenge = ['judged', 'mission'].includes(challenge.format);
  const liveBowl = challenge.format === 'live_bowl';
  const elapsedSeconds = attemptStartedAt ? Math.max(0, Math.floor((clockNow - attemptStartedAt) / 1000)) : 0;
  const remainingSeconds = timeLimitSeconds > 0 ? Math.max(0, timeLimitSeconds - elapsedSeconds) : 0;

  useEffect(() => {
    if (!questions.length || !attemptStartedAt) return undefined;
    const handle = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(handle);
  }, [questions.length, attemptStartedAt]);

  useEffect(() => {
    if (!readOnly) return;
    setQuestions([]);
    setAnswers({});
    setQuestionIndex(0);
    setAttemptStartedAt(0);
    setTimeLimitSeconds(0);
  }, [readOnly]);

  const completedCount = useMemo(
    () => questions.filter((question) => (answers[question.id] || []).length > 0).length,
    [answers, questions],
  );

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      setDetail(await loadRcaChallenge(challenge.id));
    } catch (error: any) {
      Alert.alert('Could not refresh', error?.message || 'Please try again.');
    } finally {
      setRefreshing(false);
    }
  }

  async function start() {
    if (readOnly || busy) return;
    setBusy(true);
    try {
      const started = await startRcaChallenge(challenge.id);
      setQuestions(started.questions || []);
      setQuestionIndex(0);
      setAnswers({});
      setAttemptStartedAt(Number(started.attempt?.startedAtMs || Date.now()));
      setTimeLimitSeconds(Number(started.attempt?.timeLimitSeconds || 0));
      setClockNow(Date.now());
    } catch (error: any) {
      Alert.alert('Challenge unavailable', error?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function choose(optionId: string) {
    if (readOnly || !activeQuestion || busy) return;
    setAnswers((current) => {
      const selected = current[activeQuestion.id] || [];
      if (activeQuestion.type === 'multiple') {
        const next = selected.includes(optionId)
          ? selected.filter((id) => id !== optionId)
          : [...selected, optionId];
        return { ...current, [activeQuestion.id]: next };
      }
      return { ...current, [activeQuestion.id]: [optionId] };
    });
  }

  async function submitAnswers() {
    if (readOnly || busy || !questions.length) return;
    if (completedCount < questions.length) {
      Alert.alert('Finish the challenge', `Answer all ${questions.length} questions before submitting.`);
      return;
    }
    setBusy(true);
    try {
      const response = await submitRcaAnswers(challenge.id, answers);
      setResult(response.result);
      setDetail((current) => ({ ...current, leaderboard: response.leaderboard, teamLeaderboard: response.teamLeaderboard }));
      onChanged?.();
    } catch (error: any) {
      Alert.alert('Could not submit', error?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submitEntry() {
    if (readOnly || busy || !entryText.trim()) return;
    setBusy(true);
    try {
      await submitRcaEntry(challenge.id, entryText.trim());
      const refreshed = await loadRcaChallenge(challenge.id);
      setDetail(refreshed);
      setEntryText('');
      onChanged?.();
      Alert.alert('Submitted', 'Your entry is in. Results will appear after review.');
    } catch (error: any) {
      Alert.alert('Could not submit', error?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        <TopBack title="Result" onBack={onBack} />
        <LinearGradient colors={['#071C38', '#0B2A52', '#133C69']} style={s.resultHero}>
          <View style={s.resultOrbA} />
          <View style={s.resultOrbB} />
          <View style={s.resultMedal}><Ionicons name="trophy" size={32} color="#FFD88A" /></View>
          <Text style={s.resultKicker}>CHALLENGE COMPLETE</Text>
          <Text style={s.resultScore}>{Math.round(result.scorePercent)}%</Text>
          <Text style={s.resultTitle}>{result.correctCount} of {result.totalQuestions} correct</Text>
          <Text style={s.resultBody}>{result.qualified ? 'Target reached. Strong work.' : 'Challenge complete. Keep building your streak.'}</Text>
          <View style={s.resultMetrics}>
            <ResultMetric label="Time" value={formatDuration(result.durationMs)} />
            <ResultMetric label="Rank" value={result.rank ? `#${result.rank}` : '—'} />
          </View>
        </LinearGradient>

        {!!result.review.length && (
          <View style={s.whiteCard}>
            <Text style={s.cardKicker}>YOUR REVIEW</Text>
            <Text style={s.cardTitle}>See what landed</Text>
            {result.review.map((item, index) => (
              <View key={item.questionId} style={s.reviewRow}>
                <View style={[s.reviewDot, item.correct ? s.reviewDotGood : s.reviewDotMiss]}>
                  <Ionicons name={item.correct ? 'checkmark' : 'close'} size={14} color="#fff" />
                </View>
                <View style={s.flex}>
                  <Text style={s.reviewTitle}>Question {index + 1}</Text>
                  {!!item.explanation && <Text style={s.reviewBody}>{item.explanation}</Text>}
                </View>
              </View>
            ))}
          </View>
        )}
        <LeaderboardPreview detail={detail} />
      </ScrollView>
    );
  }

  if (questions.length && activeQuestion) {
    const selected = answers[activeQuestion.id] || [];
    const last = questionIndex === questions.length - 1;
    return (
      <View style={s.flexPage}>
        <View style={s.quizTop}>
          <TouchableOpacity onPress={() => {
            Alert.alert('Leave challenge?', 'Your current answers will stay on this screen until you close RCA Challenges.', [
              { text: 'Stay', style: 'cancel' },
              { text: 'Leave', style: 'destructive', onPress: () => { setQuestions([]); setAnswers({}); } },
            ]);
          }} style={s.roundButton} accessibilityRole="button">
            <Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} />
          </TouchableOpacity>
          <View style={s.quizTopCopy}>
            <Text style={s.quizProgress}>QUESTION {questionIndex + 1} OF {questions.length}</Text>
            <View style={s.progressTrack}><View style={[s.progressFill, { width: `${((questionIndex + 1) / questions.length) * 100}%` }]} /></View>
          </View>
          <View style={[s.timerPill, timeLimitSeconds > 0 && remainingSeconds <= 30 && s.timerPillHot]}>
            <Ionicons name="time-outline" size={14} color={timeLimitSeconds > 0 && remainingSeconds <= 30 ? appearanceColor(colors.coral, 'accent') : appearanceColor(colors.navy, 'text')} />
            <Text style={[s.timerText, timeLimitSeconds > 0 && remainingSeconds <= 30 && { color: appearanceColor(colors.coral, 'accent') }]}>
              {timeLimitSeconds > 0 ? formatDuration(remainingSeconds * 1000) : formatDuration(elapsedSeconds * 1000)}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={s.quizContent} showsVerticalScrollIndicator={false}>
          <View style={s.quizTypeRow}>
            <View style={s.quizTypePill}><Ionicons name={meta.icon as any} size={14} color={appearanceColor(colors.blue, 'info')} /><Text style={s.quizTypeText}>{meta.short.toUpperCase()}</Text></View>
            {activeQuestion.type === 'multiple' && <Text style={s.multiHint}>Select all that apply</Text>}
          </View>
          <Text style={[s.questionText, compact && s.questionTextCompact]}>{activeQuestion.prompt}</Text>
          <View style={s.optionsList}>
            {activeQuestion.options.map((option, index) => {
              const active = selected.includes(option.id);
              return (
                <TouchableOpacity key={option.id} activeOpacity={0.82} onPress={() => choose(option.id)} style={[s.optionCard, active && s.optionCardActive]} accessibilityRole="button" accessibilityState={{ selected: active }}>
                  <View style={[s.optionBadge, active && s.optionBadgeActive]}><Text style={[s.optionBadgeText, active && s.optionBadgeTextActive]}>{String.fromCharCode(65 + index)}</Text></View>
                  <Text style={[s.optionText, active && s.optionTextActive]}>{option.text}</Text>
                  <View style={[s.optionCheck, active && s.optionCheckActive]}>{active && <Ionicons name="checkmark" size={14} color="#fff" />}</View>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        <View style={s.quizFooter}>
          <TouchableOpacity disabled={questionIndex === 0 || busy} onPress={() => setQuestionIndex((value) => Math.max(0, value - 1))} style={[s.secondaryWide, questionIndex === 0 && s.disabled]}>
            <Ionicons name="arrow-back" size={17} color={appearanceColor(colors.navy, 'text')} /><Text style={s.secondaryWideText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={!selected.length || busy} onPress={last ? submitAnswers : () => setQuestionIndex((value) => Math.min(questions.length - 1, value + 1))} style={[s.primaryWide, (!selected.length || busy) && s.disabled]}>
            {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Text style={s.primaryWideText}>{last ? 'Submit' : 'Next'}</Text><Ionicons name={last ? 'checkmark-circle-outline' : 'arrow-forward'} size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></>}
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={s.flexPage} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} showsVerticalScrollIndicator={false}>
        <TopBack title="Challenge" onBack={onBack} />
        <LinearGradient colors={['#071C38', '#0B2A52', '#173E69']} style={s.hero}>
          <View style={s.heroOrb} />
          <View style={s.heroIcon}><Ionicons name={meta.icon as any} size={28} color="#FFD88A" /></View>
          <Text style={s.heroKicker}>{meta.label.toUpperCase()} · {challengeStateCopy(challenge.state).toUpperCase()}</Text>
          <Text style={[s.heroTitle, compact && s.heroTitleCompact]}>{challenge.title}</Text>
          {!!challenge.description && <Text style={s.heroBody}>{challenge.description}</Text>}
          <View style={s.heroMetaRow}>
            <MetaPill icon="trophy-outline" text={challenge.winnerRule === 'qualified' ? `${challenge.qualifyingScore}% qualifies` : `Top ${challenge.winnerCount}`} />
            <MetaPill icon="gift-outline" text={challenge.reward?.label || 'Recognition'} />
            {!!challenge.points && <MetaPill icon="flash-outline" text={`${challenge.points} pts`} />}
          </View>
        </LinearGradient>

        {challenge.isMystery && challenge.state === 'upcoming' ? (
          <View style={s.mysteryCard}>
            <View style={s.mysteryIcon}><Ionicons name="lock-closed" size={24} color={appearanceColor(colors.purple, 'violet')} /></View>
            <Text style={s.cardTitle}>Mystery challenge</Text>
            <Text style={s.cardBody}>The details unlock when the challenge opens.</Text>
          </View>
        ) : (
          <>
            <View style={s.whiteCard}>
              <Text style={s.cardKicker}>HOW TO WIN</Text>
              <Text style={s.cardTitle}>{challenge.winnerRule === 'qualified' ? `Reach ${challenge.qualifyingScore}%` : `Finish in the top ${challenge.winnerCount}`}</Text>
              <Text style={s.cardBody}>{challenge.scoringMode === 'accuracy' ? 'Accuracy decides the order.' : challenge.scoringMode === 'first_correct' ? 'Reach the target, then the earliest finish leads.' : 'Accuracy comes first; time breaks a tie.'}</Text>
              <View style={s.ruleGrid}>
                <Rule icon="repeat-outline" label="Attempts" value={`${challenge.attemptLimit}`} />
                <Rule icon="help-circle-outline" label="Questions" value={challenge.questionCount ? `${challenge.questionLimit || challenge.questionCount}` : '—'} />
                <Rule icon="time-outline" label="Time limit" value={challenge.timeLimitSeconds ? formatDuration(challenge.timeLimitSeconds * 1000) : 'Open'} />
              </View>
            </View>

            {automatic && (
              <View style={s.actionCard}>
                {!!detail.myResult && ['submitted', 'scored'].includes(detail.myResult.status) ? (
                  <>
                    <Text style={s.cardKicker}>YOUR RESULT</Text>
                    <Text style={s.bigResult}>{Math.round(detail.myResult.scorePercent)}%</Text>
                    <Text style={s.cardBody}>{detail.myResult.rank ? `Current rank #${detail.myResult.rank}` : 'Your result is recorded.'}</Text>
                  </>
                ) : readOnly ? (
                  <View style={s.previewNotice}>
                    <View style={s.previewNoticeIcon}><Ionicons name="eye-outline" size={18} color={appearanceColor(colors.blue, 'info')} /></View>
                    <View style={s.flex}><Text style={s.previewNoticeTitle}>View As preview</Text><Text style={s.previewNoticeBody}>You can review this employee’s challenge experience, but attempts cannot be started or submitted here.</Text></View>
                  </View>
                ) : (
                  <>
                    <Text style={s.cardKicker}>READY WHEN YOU ARE</Text>
                    <Text style={s.cardTitle}>One focused run. Your best thinking.</Text>
                    <Text style={s.cardBody}>Questions open only after you start.</Text>
                    <TouchableOpacity onPress={start} disabled={busy || !['active', 'live'].includes(challenge.state)} style={[s.startButton, (busy || !['active', 'live'].includes(challenge.state)) && s.disabled]}>
                      {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Text style={s.startButtonText}>{detail.myResult?.status === 'started' ? 'Continue Challenge' : 'Start Challenge'}</Text><Ionicons name="arrow-forward" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></>}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {entryChallenge && (
              <View style={s.whiteCard}>
                <Text style={s.cardKicker}>{challenge.format === 'judged' ? 'YOUR ENTRY' : 'MISSION SUBMISSION'}</Text>
                <Text style={s.cardTitle}>{challenge.entryPrompt || 'Share your result'}</Text>
                {!!detail.myResult?.status ? (
                  <View style={s.pendingCard}>
                    <Ionicons name={detail.myResult.status === 'scored' ? 'checkmark-circle' : 'hourglass-outline'} size={22} color={detail.myResult.status === 'scored' ? appearanceColor(colors.green, 'success') : appearanceColor(colors.amber, 'warning')} />
                    <View style={s.flex}><Text style={s.pendingTitle}>{detail.myResult.status === 'scored' ? `${Math.round(detail.myResult.scorePercent)}% · Review complete` : 'Entry received'}</Text><Text style={s.pendingBody}>{detail.myResult.reviewerNote || 'Your entry is in the review queue.'}</Text></View>
                  </View>
                ) : readOnly ? (
                  <View style={s.previewNotice}>
                    <View style={s.previewNoticeIcon}><Ionicons name="eye-outline" size={18} color={appearanceColor(colors.blue, 'info')} /></View>
                    <View style={s.flex}><Text style={s.previewNoticeTitle}>View As preview</Text><Text style={s.previewNoticeBody}>This submission is visible for review only. Entry actions remain with the employee.</Text></View>
                  </View>
                ) : (
                  <>
                    <TextInput value={entryText} onChangeText={setEntryText} multiline textAlignVertical="top" placeholder="Write your entry here" placeholderTextColor={appearanceColor("#9AA4B2", 'placeholder')} style={s.entryInput} />
                    <TouchableOpacity onPress={submitEntry} disabled={busy || !entryText.trim()} style={[s.startButton, (busy || !entryText.trim()) && s.disabled]}>
                      {busy ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Text style={s.startButtonText}>Submit Entry</Text><Ionicons name="paper-plane-outline" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /></>}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {liveBowl && (
              <View style={s.whiteCard}>
                <View style={s.cardHeaderRow}><View><Text style={s.cardKicker}>LIVE SCOREBOARD</Text><Text style={s.cardTitle}>Clinical Bowl</Text></View><TouchableOpacity onPress={refresh} disabled={refreshing} style={s.refreshButton}>{refreshing ? <ActivityIndicator size="small" color={appearanceColor(colors.blue, 'info')} /> : <Ionicons name="refresh" size={18} color={appearanceColor(colors.blue, 'info')} />}</TouchableOpacity></View>
                <LiveScores scores={challenge.liveScores} />
              </View>
            )}
          </>
        )}
        <LeaderboardPreview detail={detail} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TopBack({ title, onBack }: { title: string; onBack: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  return <View style={s.topBar}><TouchableOpacity onPress={onBack} style={s.roundButton} accessibilityRole="button"><Ionicons name="arrow-back" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity><Text style={s.topTitle}>{title}</Text><View style={s.roundButtonGhost} /></View>;
}

function MetaPill({ icon, text }: { icon: string; text: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  return <View style={s.metaPill}><Ionicons name={icon as any} size={13} color="#DDEAF7" /><Text style={s.metaPillText}>{text}</Text></View>;
}

function Rule({ icon, label, value }: { icon: string; label: string; value: string }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  return <View style={s.ruleCard}><Ionicons name={icon as any} size={18} color={appearanceColor(colors.blue, 'info')} /><Text style={s.ruleValue}>{value}</Text><Text style={s.ruleLabel}>{label}</Text></View>;
}

function ResultMetric({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  return <View style={s.resultMetric}><Text style={s.resultMetricValue}>{value}</Text><Text style={s.resultMetricLabel}>{label}</Text></View>;
}

function LeaderboardPreview({ detail }: { detail: RcaChallengeDetail }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  const rows = detail.challenge.format === 'team_quiz' ? detail.teamLeaderboard : detail.leaderboard;
  if (!rows?.length) return null;
  return (
    <View style={s.whiteCard}>
      <Text style={s.cardKicker}>{detail.challenge.format === 'team_quiz' ? 'UNIT CUP' : 'LEADERBOARD'}</Text>
      <Text style={s.cardTitle}>Current leaders</Text>
      {rows.slice(0, 5).map((row: any, index: number) => (
        <View key={`${row.employeeId || row.unit || row.team || index}`} style={s.leaderRow}>
          <View style={[s.rankBadge, index === 0 && s.rankBadgeTop]}><Text style={[s.rankText, index === 0 && s.rankTextTop]}>#{row.rank || index + 1}</Text></View>
          <View style={s.flex}><Text style={s.leaderName}>{row.name || row.label || row.team || 'Team'}</Text><Text style={s.leaderMeta}>{row.averageScore != null ? `${Math.round(row.averageScore)}% average · ${row.submissions} entries` : row.scorePercent != null ? `${Math.round(row.scorePercent)}% · ${formatDuration(row.durationMs || 0)}` : `${row.score || 0} pts`}</Text></View>
        </View>
      ))}
    </View>
  );
}

function LiveScores({ scores }: { scores: Record<string, number> }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.rcaExperience);
  const s = appearance.styles;
  const rows = Object.entries(scores || {}).sort((a, b) => b[1] - a[1]);
  return <View style={s.liveList}>{rows.map(([team, score], index) => <View key={team} style={s.liveRow}><View style={[s.rankBadge, index === 0 && s.rankBadgeTop]}><Text style={[s.rankText, index === 0 && s.rankTextTop]}>#{index + 1}</Text></View><Text style={s.liveTeam}>{team}</Text><Text style={s.liveScore}>{score}</Text></View>)}</View>;
}

const baseReviewedStyles = StyleSheet.create({
  flex: { flex: 1 },
  flexPage: { flex: 1, backgroundColor: colors.cream },
  page: { paddingHorizontal: 16, paddingBottom: 44 },
  topBar: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.08)' },
  roundButtonGhost: { width: 44, height: 44 },
  topTitle: { color: colors.navy, fontSize: 17, fontWeight: '900' },
  hero: { borderRadius: 28, padding: 20, overflow: 'hidden', ...shadow.soft },
  heroOrb: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -100, top: -110, backgroundColor: 'rgba(255,111,97,0.13)' },
  heroIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  heroKicker: { color: '#C4D8EC', fontSize: 9, fontWeight: '900', letterSpacing: 1, marginTop: 16 },
  heroTitle: { color: '#fff', fontSize: 26, lineHeight: 31, fontWeight: '900', letterSpacing: -0.35, marginTop: 6, maxWidth: 560 },
  heroTitleCompact: { fontSize: 22, lineHeight: 27 },
  heroBody: { color: '#D7E6F5', fontSize: 12, lineHeight: 18, fontWeight: '600', marginTop: 7, maxWidth: 560 },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 16 },
  metaPill: { minHeight: 32, borderRadius: 11, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.08)' },
  metaPillText: { color: '#EEF6FE', fontSize: 9.5, fontWeight: '800' },
  whiteCard: { marginTop: 14, borderRadius: 24, padding: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(16,33,61,0.07)', ...shadow.soft },
  mysteryCard: { marginTop: 14, borderRadius: 24, padding: 20, alignItems: 'center', backgroundColor: '#F7F3FF', borderWidth: 1, borderColor: '#E9E1FF' },
  mysteryIcon: { width: 52, height: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EDE7FF', marginBottom: 8 },
  cardKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  cardTitle: { color: colors.navy, fontSize: 16, lineHeight: 21, fontWeight: '900', marginTop: 4 },
  cardBody: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '600', marginTop: 4 },
  ruleGrid: { flexDirection: 'row', gap: 8, marginTop: 14 },
  ruleCard: { flex: 1, minHeight: 92, borderRadius: 17, padding: 11, backgroundColor: '#F7F9FC', borderWidth: 1, borderColor: '#E7ECF2' },
  ruleValue: { color: colors.navy, fontSize: 14, fontWeight: '900', marginTop: 7 },
  ruleLabel: { color: colors.mutedText, fontSize: 9, fontWeight: '700', marginTop: 2 },
  actionCard: { marginTop: 14, borderRadius: 24, padding: 17, backgroundColor: '#FFF8F4', borderWidth: 1, borderColor: '#FCE5DB' },
  startButton: { minHeight: 54, borderRadius: 17, marginTop: 14, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.coral },
  startButtonText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
  disabled: { opacity: 0.45 },
  bigResult: { color: colors.navy, fontSize: 38, lineHeight: 42, fontWeight: '900', marginTop: 8 },
  entryInput: { minHeight: 150, borderRadius: 18, marginTop: 12, padding: 14, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', color: colors.text, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  pendingCard: { minHeight: 76, borderRadius: 18, marginTop: 12, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#F7F9FC' },
  previewNotice: { minHeight: 80, borderRadius: 18, marginTop: 12, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#F3F7FC', borderWidth: 1, borderColor: '#DDE8F5' },
  previewNoticeIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  previewNoticeTitle: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  previewNoticeBody: { color: colors.mutedText, fontSize: 10, lineHeight: 15, fontWeight: '600', marginTop: 2 },
  pendingTitle: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  pendingBody: { color: colors.mutedText, fontSize: 10, lineHeight: 14, fontWeight: '600', marginTop: 2 },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshButton: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  liveList: { gap: 8, marginTop: 13 },
  liveRow: { minHeight: 56, borderRadius: 16, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F8FAFC' },
  liveTeam: { flex: 1, color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  liveScore: { color: colors.coral, fontSize: 20, fontWeight: '900' },
  rankBadge: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2F6' },
  rankBadgeTop: { backgroundColor: '#FFF0D8' },
  rankText: { color: colors.navy2, fontSize: 10, fontWeight: '900' },
  rankTextTop: { color: '#9A6A1D' },
  leaderRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E8EDF3' },
  leaderName: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  leaderMeta: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700', marginTop: 2 },
  quizTop: { minHeight: 72, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.cream },
  quizTopCopy: { flex: 1 },
  quizProgress: { color: colors.navy, fontSize: 8.5, fontWeight: '900', letterSpacing: 1 },
  progressTrack: { height: 5, borderRadius: 999, overflow: 'hidden', backgroundColor: '#E3E8EF', marginTop: 6 },
  progressFill: { height: 5, borderRadius: 999, backgroundColor: colors.coral },
  timerPill: { minWidth: 72, height: 38, borderRadius: 14, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E4E9EF' },
  timerPillHot: { backgroundColor: '#FFF2EE', borderColor: '#FFD5CB' },
  timerText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  quizContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 120 },
  quizTypeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quizTypePill: { minHeight: 30, borderRadius: 11, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.blueSoft },
  quizTypeText: { color: colors.blue, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.8 },
  multiHint: { color: colors.mutedText, fontSize: 9.5, fontWeight: '700' },
  questionText: { color: colors.navy, fontSize: 24, lineHeight: 31, fontWeight: '900', letterSpacing: -0.25, marginTop: 18 },
  questionTextCompact: { fontSize: 21, lineHeight: 28 },
  optionsList: { gap: 10, marginTop: 20 },
  optionCard: { minHeight: 68, borderRadius: 19, paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1.2, borderColor: '#E3E8EF' },
  optionCardActive: { borderColor: colors.blue, backgroundColor: '#F4F8FF' },
  optionBadge: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EFF2F6' },
  optionBadgeActive: { backgroundColor: colors.blue },
  optionBadgeText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  optionBadgeTextActive: { color: '#fff' },
  optionText: { flex: 1, color: colors.navy, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  optionTextActive: { color: colors.blue },
  optionCheck: { width: 24, height: 24, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#CDD5DF' },
  optionCheckActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  quizFooter: { position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: 82, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 18, flexDirection: 'row', gap: 9, backgroundColor: '#FFF9F2F2', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E1E6EC' },
  secondaryWide: { flex: 0.72, minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DEE4EA' },
  secondaryWideText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  primaryWide: { flex: 1, minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.coral },
  primaryWideText: { color: colors.navy, fontSize: 12, fontWeight: '900' },
  resultHero: { minHeight: 330, borderRadius: 30, padding: 22, alignItems: 'center', overflow: 'hidden', ...shadow.soft },
  resultOrbA: { position: 'absolute', width: 250, height: 250, borderRadius: 125, right: -120, top: -130, backgroundColor: 'rgba(255,111,97,0.13)' },
  resultOrbB: { position: 'absolute', width: 180, height: 180, borderRadius: 90, left: -100, bottom: -100, backgroundColor: 'rgba(102,81,199,0.12)' },
  resultMedal: { width: 66, height: 66, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  resultKicker: { color: '#C8DBEE', fontSize: 9, fontWeight: '900', letterSpacing: 1.1, marginTop: 16 },
  resultScore: { color: '#fff', fontSize: 56, lineHeight: 61, fontWeight: '900', marginTop: 2 },
  resultTitle: { color: '#fff', fontSize: 17, fontWeight: '900', marginTop: 3 },
  resultBody: { color: '#CFDEED', fontSize: 11, lineHeight: 16, fontWeight: '600', textAlign: 'center', marginTop: 5 },
  resultMetrics: { flexDirection: 'row', gap: 9, marginTop: 18 },
  resultMetric: { minWidth: 94, minHeight: 64, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  resultMetricValue: { color: '#fff', fontSize: 16, fontWeight: '900' },
  resultMetricLabel: { color: '#BFD2E7', fontSize: 8.5, fontWeight: '800', marginTop: 2 },
  reviewRow: { minHeight: 58, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E8EDF2' },
  reviewDot: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  reviewDotGood: { backgroundColor: colors.green },
  reviewDotMiss: { backgroundColor: colors.coral },
  reviewTitle: { color: colors.navy, fontSize: 11.5, fontWeight: '900' },
  reviewBody: { color: colors.mutedText, fontSize: 9.5, lineHeight: 14, fontWeight: '600', marginTop: 2 },
});
