'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let passed = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function check(label, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`);
}

const trainee = read('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx');
const homeCard = read('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx');
const educator = read('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx');
const trainer = read('app/educatorHub/TraineeReviewDetailsView.tsx');
const evaluationShell = read('app/MyEvaluationDetailsScreen.tsx');
const trainerQueue = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const educatorTools = read('app/educatorHub/EducatorHubToolCards.tsx');
const backend = read('functions/educatorHub.js');
const domain = read('functions/shared/domain/dailyClinicalProgress.js');

check('Daily Statistics and Evaluation name remains consistent', () => {
  for (const source of [trainee, homeCard, educator, trainer, trainerQueue, educatorTools]) {
    assert(source.includes('Daily Statistics and Evaluation'));
  }
});

check('trainee screen installs Android no-history back fallback', () => {
  assert(trainee.includes('useAndroidNoHistoryBackFallback(navigation, APP_HOME_FALLBACK)'));
});

check('trainer deep-link back fallback returns to Trainee Reviews', () => {
  assert(trainer.includes("mode: 'traineeReviews'"));
  assert(trainer.includes('trainerQueueFallback'));
  assert(evaluationShell.includes("mode: 'traineeReviews'"));
  assert(evaluationShell.includes("name: 'EducatorHub'"));
});

check('educator detail intercepts native back before leaving the workspace', () => {
  assert(educator.includes("navigation.addListener('beforeRemove'"));
  assert(educator.includes('event.preventDefault()'));
  assert(educator.includes('setReview(null)'));
});

check('educator detail intercepts Android hardware back', () => {
  assert(educator.includes("BackHandler.addEventListener('hardwareBackPress'"));
  assert(educator.includes("Platform.OS !== 'android' || !review"));
});

check('educator workspace keeps safe no-history fallback outside detail mode', () => {
  assert(educator.includes("useAndroidNoHistoryBackFallback(navigation, { name: 'EducatorHub', params: { user } }, !review)"));
});

check('trainee input flow uses the shared keyboard-aware scroll contract', () => {
  assert(trainee.includes("keyboardAwareScrollProps"));
  assert((trainee.match(/\.\.\.keyboardAwareScrollProps/g) || []).length >= 2);
});

check('Daily Statistics trainee items use a real two-column grid on phone layouts', () => {
  assert(trainee.includes("fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'"));
  assert(trainee.includes("numericCard: { width: '48%'"));
  assert(trainee.includes("satisfactionBlock: { width: '100%'"));
  assert(!trainee.includes("numericCard: { width: '100%'"));
});

check('Preceptor Daily Statistics verification uses the same two-column grid', () => {
  assert(trainer.includes("dailyStatsGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between'"));
  assert(trainer.includes("dailyStatCard:{width:'48%'"));
  assert(trainer.includes('<View style={s.dailyStatsGrid}>{section.items.map'));
});

check('trainer review uses the shared keyboard-aware scroll contract', () => {
  assert(trainer.includes('...keyboardAwareScrollProps'));
});

check('educator search and final review use the shared keyboard-aware scroll contract', () => {
  assert((educator.match(/\.\.\.keyboardAwareScrollProps/g) || []).length >= 2);
});

check('educator long-text inputs align to the top', () => {
  assert(educator.includes('textAlignVertical="top"'));
});

check('educator review renders the reviewed template-backed clinical snapshot read-only', () => {
  assert(educator.includes("const clinicalItems = (template?.sections || []).flatMap((section: any) => section.items || []).filter((field: any) => Object.prototype.hasOwnProperty.call(values || {}, field.id))"));
  assert(educator.includes("const educationItems = DOMAIN.COMMON_EDUCATION_ITEMS.filter((field: any) => Object.prototype.hasOwnProperty.call(record.education || {}, field.id))"));
});

check('educator review no longer caps non-zero snapshot fields at 18', () => {
  assert(!educator.includes('.slice(0, 18)'));
});

check('educator profile no longer caps recorded exposure at 14', () => {
  assert(!educator.includes('profile.exposureTotals.slice(0, 14)'));
  assert(educator.includes('profile.exposureTotals.map'));
});

check('trainee review still suppresses zero clinical counters', () => {
  assert(trainee.includes('Number(statistics[field.id] || 0) > 0'));
  assert(trainee.includes('Number(education[field.id] || 0) > 0'));
});

check('technical routing explanations are absent from trainee-facing UI', () => {
  for (const phrase of [
    'trainerScheduleCode',
    'This placement skips trainer review',
    'After you submit, it goes directly to the Educator',
    'Preview only. Changes are disabled.',
  ]) assert(!trainee.includes(phrase), phrase);
});

check('technical routing explanations are absent from educator-facing UI', () => {
  for (const phrase of [
    'REVIEW PATH',
    'Trainee → Educator → Complete',
    'Trainer ratings are shown as the starting reference',
    'No trainer review is required for this placement',
  ]) assert(!educator.includes(phrase), phrase);
});

check('technical helper copy is absent from trainer-facing Daily Statistics UI', () => {
  for (const phrase of [
    'Reported by trainee · verify only what needs correction',
    'Complete all four domains before forwarding to the Educator',
    'Preview only. Actions are disabled.',
  ]) assert(!trainer.includes(phrase), phrase);
});

check('trainee Home card micro typography is legible and consistent', () => {
  assert(homeCard.includes("statusText:{color:'#FFFFFF',fontSize:9.5"));
  assert(homeCard.includes("railLabel:{color:'rgba(255,255,255,0.62)',fontSize:9"));
});

check('trainee wizard micro typography is legible and consistent', () => {
  assert(trainee.includes("reviewMetricLabel: { color: colors.mutedText, fontSize: 9"));
  assert(trainee.includes("factLabel: { color: colors.mutedText, fontSize: 9.5"));
  assert(trainee.includes("charCount: { alignSelf: 'flex-end', color: colors.mutedText, fontSize: 10"));
});

check('trainer review micro typography is legible and consistent', () => {
  assert(trainer.includes("dailyStatusText:{color:'#17677A',fontSize:9"));
  assert(trainer.includes("dailyRatingText:{color:colors.mutedText,fontSize:9.5"));
  assert(trainer.includes("dailyCharCount:{color:colors.mutedText,fontSize:10"));
});


check('Educator tool card uses the final Daily Statistics naming', () => {
  assert(educatorTools.includes("clinical ? 'DAILY STATISTICS'"));
  assert(!educatorTools.includes("clinical ? 'DAILY CLINICAL'"));
});

check('trainer queue micro typography matches the review surfaces', () => {
  assert(trainerQueue.includes("readOnlyText:{color:'#FFFFFF',fontSize:9.5"));
  assert(trainerQueue.includes("metricLabel:{color:'rgba(255,255,255,0.58)',fontSize:9"));
  assert(trainerQueue.includes("newText:{color:'#B65B47',fontSize:9"));
  assert(trainerQueue.includes("viewedText:{color:'#4E7562',fontSize:9"));
});

check('removed Educator route explainer styles cannot drift back into the UI', () => {
  for (const token of ['reviewRouteCard', 'reviewRouteLabel', 'reviewRouteValue']) assert(!educator.includes(token), token);
});

check('educator review micro typography is legible and consistent', () => {
  assert(educator.includes("metricLabel: { color: 'rgba(255,255,255,.58)', fontSize: 9"));
  assert(educator.includes("snapshotLabel: { color: colors.mutedText, fontSize: 10"));
  assert(educator.includes("charCount: { color: colors.mutedText, fontSize: 10"));
});


check('Daily Statistics notes use one shared 50-to-500 character contract', () => {
  assert(domain.includes('const MIN_NOTE_CHARACTERS = 50;'));
  assert(domain.includes('const MAX_NOTE_CHARACTERS = 500;'));
  assert(domain.includes('MIN_NOTE_CHARACTERS,'));
  assert(domain.includes('MAX_NOTE_CHARACTERS,'));
  assert(backend.includes('MAX_NOTE_CHARACTERS: DAILY_PROGRESS_MAX_NOTE_CHARACTERS'));
});

check('trainee reflection requires 50 to 500 characters in client and backend', () => {
  assert(trainee.includes('reflectionLength < MIN_NOTE_CHARACTERS || reflectionLength > MAX_NOTE_CHARACTERS'));
  assert(trainee.includes('maxLength={MAX_NOTE_CHARACTERS}'));
  assert(trainee.includes('reflection.trim().length > MAX_NOTE_CHARACTERS'));
  assert(trainee.includes('/ {MAX_NOTE_CHARACTERS.toLocaleString()} · minimum {MIN_NOTE_CHARACTERS}'));
  assert(backend.includes("dailyProgressRequiredNote(current.traineeReflection, 'Orientee comment')"));
});

check('preceptor comment is required for approval only and capped at 500', () => {
  assert(trainer.includes('comment.trim().length < MIN_NOTE_CHARACTERS || comment.trim().length > MAX_NOTE_CHARACTERS'));
  assert(trainer.includes('maxLength={MAX_NOTE_CHARACTERS}'));
  assert(trainer.includes('assignment.trim().length > MAX_NOTE_CHARACTERS'));
  assert(backend.includes("? dailyProgressRequiredNote(payload?.preceptorComment, 'Preceptor comment')"));
  assert(backend.includes(': current.preceptorComment;'));
  assert(trainer.includes("decision === 'approve' && commonInvalid"));
  assert(trainer.includes("decision === 'approve' && lowCommentInvalid"));
});

check('trainer return reason requires 50 to 500 characters', () => {
  assert(trainer.includes("decision === 'return' && (returnReason.trim().length < MIN_NOTE_CHARACTERS || returnReason.trim().length > MAX_NOTE_CHARACTERS)"));
  assert(backend.includes("dailyProgressRequiredNote(payload?.reason, 'Return reason')"));
});

check('educator approval note follows the current route policy and is capped at 500', () => {
  assert(educator.includes('const commentLength = comment.trim().length'));
  assert(educator.includes('const commentInvalid = commentLength > MAX_NOTE_CHARACTERS'));
  assert(educator.includes('maxLength={MAX_NOTE_CHARACTERS}'));
  assert(educator.includes("decision, ...(decision === 'approve' ? { educatorComment: comment } : {}), reason, expectedRevision: record.revision,"));
  assert(educator.includes('verifiedStatistics: directStatistics'));
  assert(educator.includes('EDUCATOR COMMENT · OPTIONAL'));
  assert(backend.includes("const educatorComment = decision === 'return'"));
  assert(backend.includes("? current.educatorComment"));
  assert(backend.includes('current.requiresTrainer === false || action === DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION'));
  assert(backend.includes("dailyProgressRequiredNote(payload?.educatorComment, 'Educator comment')"));
  assert(educator.includes("decision === 'approve' && commentInvalid"));
  assert(backend.includes("? dailyProgressOptionalNote(payload?.educatorComment, 'Educator comment')"));
  assert(backend.includes(": dailyProgressRequiredNote(payload?.educatorComment, 'Educator comment')"));
  assert(backend.includes("requireLowRatings: decision === 'approve'"));
});

check('educator return reason requires 50 to 500 characters', () => {
  assert(educator.includes("decision === 'return' && (reason.trim().length < MIN_NOTE_CHARACTERS || reason.trim().length > MAX_NOTE_CHARACTERS)"));
});

check('Preceptor Assignment remains optional and capped while Educator sees it read-only', () => {
  assert(trainer.includes('label="Assignment"'));
  assert(!trainer.includes('label="Assignment" placeholder="Match the intern level with the assignment" value={assignment} editable={canAct} onChange={setAssignment} requiredMin'));
  assert(trainer.includes('assignment.trim().length > MAX_NOTE_CHARACTERS'));
  assert(trainer.includes('Assignment can be up to ${MAX_NOTE_CHARACTERS} characters.'));
  assert(educator.includes('record.assignment?<Callout label="Assignment" value={record.assignment}/>'));
  assert(!educator.includes('setAssignment'));
  assert(!educator.includes('Educator assignment'));
  assert(backend.includes("dailyProgressOptionalNote(payload?.assignment, 'Assignment')"));
});

check('server rejects over-500 Daily Statistics text instead of silently truncating', () => {
  assert(backend.includes("if (text.length > DAILY_PROGRESS_MAX_NOTE_CHARACTERS) throw new HttpsError"));
  assert(backend.includes('must be no more than ${DAILY_PROGRESS_MAX_NOTE_CHARACTERS} characters.'));
});

console.log(`DAILY STATISTICS AND EVALUATION v1.2.1 UX SMOKE: ${passed} PASS, 0 FAIL`);
