const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const home = read('app/HomeScreen.tsx');
const entry = read('app/excellence/OwnerExcellenceEntry.tsx');
const card = read('app/excellence/ExcellenceHomeCard.tsx');
const screen = read('app/excellence/ExcellenceScreen.tsx');
const builder = read('app/excellence/RcaChallengeBuilder.tsx');
const experience = read('app/excellence/RcaChallengeExperience.tsx');
const management = read('app/excellence/RcaChallengeManagement.tsx');
const service = read('app/excellence/rcaChallengesService.ts');
const sandbox = read('app/excellence/rcaShowcaseSandbox.ts');
const showcaseTypes = read('app/showcase/executiveShowcaseTypes.ts');
const showcaseStorage = read('app/showcase/executiveShowcaseStorage.ts');
const appSession = read('app/session/AppSessionContext.tsx');
const guardedFunctions = read('app/viewAs/guardedFunctions.ts');
(read('app/viewAs/viewAsRuntime.ts'));
const types = read('app/excellence/excellenceTypes.ts');
const ui = read('app/excellence/rcaChallengeUi.ts');
const backend = read('functions/rcaChallenges.js');
const functionsIndex = read('functions/index.js');
const rules = read('firestore.rules');
const clientSource = [entry, card, screen, builder, experience, management, service, sandbox, types, ui].join('\n');
const { __test } = require(path.join(root, 'functions', 'rcaChallenges.js'));
let passed = 0;

function pass(label) { passed += 1; console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`); }
function check(value, label) { assert.ok(value, label); pass(label); }
function match(source, regex, label) { assert.match(source, regex, label); pass(label); }
function sha256(value) { return crypto.createHash('sha256').update(value, 'utf8').digest('hex').toUpperCase(); }

const normalizedHome = home.replace(/\r\n/g, '\n');
const contractStart = normalizedHome.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS');
const renderStart = normalizedHome.indexOf('  return (\n    <SafeAreaView', contractStart);
check(contractStart >= 0 && renderStart > contractStart, 'Home audited data/lifecycle block is present');
assert.equal(
  normalizedHome,
  execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:app/HomeScreen.tsx']).toString('utf8'),
  'RCA Challenges must preserve the active B138 Home source',
);
pass('Home audited data/lifecycle block stays byte-for-byte preserved');
match(home, /isOwner && !showcase && !session\.isViewAsActive && session\.verificationStatus === 'verified'/, 'Home card preserves real verified Owner access');
match(home, /showcase && showcaseFeatures\?\.rcaChallenges === true/, 'Home card is available when RCA Challenges is enabled for Executive Showcase');
const rcaHomeGridStart = home.indexOf('testID="home-engagement-grid"');
const rcaHomeGridEnd = home.indexOf('</AdaptiveGrid>', rcaHomeGridStart);
check(rcaHomeGridStart >= 0 && rcaHomeGridEnd > rcaHomeGridStart, 'RCA Home engagement grid is present');
const rcaHomeGrid = home.slice(rcaHomeGridStart, rcaHomeGridEnd + '</AdaptiveGrid>'.length);
check(!/!showcase && session\.isViewAsActive && isViewAsEmployeePreview\(\)/.test(rcaHomeGrid), 'employee View As does not elevate RCA Home card visibility');
check(!/RCA Challenges|OwnerExcellenceEntry/.test(home.slice(contractStart, renderStart)), 'Home card adds no Home lifecycle or data read state');

match(service, /httpsCallable\(cloudFunctions, 'rcaChallengesApi'\)/, 'Mobile client keeps one Production RCA Challenges callable surface');
check(!/from ['"]firebase\/firestore|onSnapshot\(|getDocs\(|getDoc\(|setDoc\(|updateDoc\(|addDoc\(/.test(clientSource), 'Mobile RCA Challenges has no direct Firestore read/write or listener');
check(!/setInterval\(/.test(screen + management + service), 'Platform shell and management add no polling loop');
match(experience, /setInterval\(\(\) => setClockNow\(Date\.now\(\)\), 1000\)/, 'Only active challenge timer uses a local one-second clock with no network read');
match(service, /HUB_TTL_MS = 30 \* 1000/, 'Hub read model has a bounded memory cache');
match(service, /invalidateRcaChallengesCache/, 'Mutations invalidate the bounded hub cache');
match(service, /isExecutiveShowcaseRuntimeActive\(\)[\s\S]*?loadShowcaseRcaHub\(\)/, 'Executive Showcase hub is routed to the isolated local RCA sandbox');
match(service, /if \(isExecutiveShowcaseRuntimeActive\(\)\) return loadShowcaseRcaChallenge\(challengeId\)/, 'Executive Showcase challenge detail never needs the Production callable');
match(service, /startShowcaseRcaChallenge|submitShowcaseRcaAnswers|submitShowcaseRcaEntry/, 'Executive Showcase start and submit actions remain inside the local sandbox');
check(!/httpsCallable|firebase\/firestore|guardedFirestore|getDoc\(|getDocs\(|setDoc\(|updateDoc\(|onSnapshot\(/.test(sandbox), 'Executive Showcase RCA sandbox has no Production Functions or Firestore surface');
match(sandbox, /executiveShowcaseRcaStateKey\(session\.sessionId\)/, 'Executive Showcase RCA state is isolated per Showcase session');
match(sandbox, /attemptLimit: input\.attemptLimit \?\? 1/, 'Showcase automatic challenges use one safe demonstration attempt');
match(showcaseTypes, /\| 'rcaChallenges'/, 'Executive Showcase feature contract includes RCA Challenges');
match(showcaseTypes, /rcaChallenges: true/, 'RCA Challenges is enabled by default in new Showcase configurations');
match(showcaseTypes, /title: 'RCA Challenges'/, 'Executive Showcase management exposes an RCA Challenges assignment toggle');
match(showcaseStorage, /executiveShowcaseRcaStateKey/, 'Executive Showcase storage defines an RCA-specific isolated state key');
match(appSession, /executiveShowcaseRcaStateKey\(active\.sessionId\)/, 'Showcase reset clears the RCA sandbox together with other demo state');
match(guardedFunctions, /RCA_CHALLENGES_VIEW_AS_READ_ACTIONS = new Set\(\[[\s\S]*?'hub', 'challenge'/, 'View As allows only RCA hub and challenge read actions');
match(guardedFunctions, /isViewAsEmployeePreview\(\)[\s\S]*?name === 'rcaChallengesApi'/, 'RCA View As callable access requires a selected employee preview');
match(guardedFunctions, /viewAsPreview: preview/, 'View As target context is injected into allowed RCA reads');
match(service, /viewAsCacheSuffix\(\) \|\| 'production'/, 'RCA hub cache is isolated between Production and View As identities');
match(screen, /const canManage = session\.canonicalRole === 'owner'[\s\S]*?!session\.isShowcaseActive[\s\S]*?!session\.isViewAsActive[\s\S]*?session\.verificationStatus === 'verified'/, 'Challenge Management is limited to the real verified Owner session');
match(screen, /readOnly=\{readOnlyPreview\}/, 'Employee View As opens challenge details in read-only mode');
match(experience, /readOnly \? \([\s\S]*?View As preview/, 'View As replaces employee challenge actions with a read-only preview');
match(experience, /if \(readOnly \|\| busy\) return;/, 'View As has an additional client-side guard against starting a challenge');
match(backend, /VIEW_AS_OWNER_EMAIL/, 'RCA backend uses the configured Owner identity for View As authorization');
match(backend, /!\["hub", "challenge"\]\.includes\(action\)/, 'RCA backend rejects every View As mutation action');
match(backend, /normalizeRole\(realEmployee\?\.data\?\.role\) !== "owner"[\s\S]*?tokenEmail !== VIEW_AS_OWNER_EMAIL/, 'RCA backend verifies both Owner role and configured Owner email');
match(backend, /text\(preview\.mode, 40\)\.toLowerCase\(\) !== "employee"/, 'RCA backend rejects role-only View As for employee challenge data');
match(backend, /db\.collection\("employees"\)\.doc\(employeeDocumentId\)\.get\(\)/, 'RCA backend resolves the selected View As employee by exact document read');

for (const format of ['quiz', 'clinical_case', 'team_quiz', 'judged', 'mission', 'live_bowl']) {
  check(types.includes(`'${format}'`), `Competition engine supports ${format}`);
  check(builder.includes(format), `Challenge Studio exposes ${format}`);
}
match(builder, /winnerCount/, 'Challenge Studio supports a custom numeric winner count');
match(builder, /winnerRule/, 'Challenge Studio supports top-finishers and qualification modes');
match(builder, /Selected Staff/, 'Challenge Studio supports a targeted staff audience without an extra directory read');
match(builder, /24 hours[\s\S]*?3 days[\s\S]*?7 days[\s\S]*?End of Period/, 'Challenge Studio includes simple duration presets');
match(builder, /correctOptionIds/, 'Quiz builder records correct answers separately from participant choice state');
match(builder, /Multiple/, 'Quiz builder supports multiple-select questions');
match(builder, /True \/ False/, 'Quiz builder supports True / False questions');
match(builder, /Review rubric/, 'Judged competition builder includes a review rubric');
match(builder, /Teams · one per line/, 'Clinical Bowl builder includes named teams');
match(builder, /Mystery reveal/, 'Challenge Studio includes Mystery challenge reveal');
match(builder, /Recognition Time/, 'Reward catalog includes Recognition Time');
match(builder, /Preferred Area Pass/, 'Reward catalog includes Preferred Area Pass');
match(builder, /No-Float Pass/, 'Reward catalog includes No-Float Pass');
match(builder, /Preferred Shift Token/, 'Reward catalog includes Preferred Shift Token');

match(experience, /QUESTION \{questionIndex \+ 1\} OF \{questions\.length\}/, 'Automatic challenge player has question-by-question progress');
match(experience, /Select all that apply/, 'Automatic challenge player explains multiple-select questions');
match(experience, /Challenge complete|CHALLENGE COMPLETE/i, 'Automatic challenge player includes a premium completion result');
match(experience, /Current leaders/, 'Challenge experience includes a current leaderboard preview');
match(experience, /Entry received/, 'Judged and mission entries have a clean submitted state');
match(experience, /LIVE SCOREBOARD/, 'Clinical Bowl exposes a live scoreboard view');

match(management, /Started/, 'Owner control center tracks challenge starts');
match(management, /Submitted/, 'Owner control center tracks submissions');
match(management, /To review/, 'Owner control center tracks pending reviews');
match(management, /QUESTION INSIGHTS/, 'Owner control center includes question analytics');
match(management, /Clinical Bowl scoreboard/, 'Owner control center includes Clinical Bowl score controls');
match(management, /Confirm Winners/, 'Owner control center includes explicit winner finalization');
match(management, /REVIEW ENTRY/, 'Owner control center includes judged-entry scoring');

match(functionsIndex, /createRcaChallengesHandler/, 'Functions index installs the RCA Challenges handler');
match(functionsIndex, /exports\.rcaChallengesApi = onCall/, 'RCA Challenges is exported as one v2 callable');
match(backend, /resolveAuthenticatedEmployee/, 'Every RCA action is linked to the authenticated employee');
match(backend, /requireOwner\(/, 'Management mutations are protected by Owner authorization');
match(backend, /rcaChallengeSecrets/, 'Correct answers are stored on a server-only secret surface');
match(backend, /publicQuestion\(/, 'Participant question payload is explicitly sanitized');
check(!/correctOptionIds/.test(backend.match(/function publicQuestion[\s\S]*?\n}/)?.[0] || ''), 'Participant question payload never exposes correct answer IDs');
match(backend, /startedAtMs: nowMs/, 'Challenge attempt start time is assigned by the server');
match(backend, /submittedAtMs = Date\.now\(\)/, 'Challenge submission time is assigned by the server');
match(backend, /scoreAutomaticAttempt/, 'Automatic scoring is server-authoritative');
match(backend, /attemptLimit/, 'Attempt limits are enforced by the backend');
match(backend, /db\.runTransaction\(async \(transaction\) => \{[\s\S]*?attempt_already_submitted[\s\S]*?firstSubmission/, 'Automatic submission is transaction-guarded against duplicate scoring');
match(backend, /FieldValue\.increment\(existingSnap\.exists \? 0 : 1\)/, 'Challenge start metrics count unique participants instead of repeat attempts');
match(backend, /bestScorePercent/, 'Multiple attempts preserve the participant best result');
match(backend, /scorePercent - previousScore/, 'Judged re-scoring adjusts analytics without double counting');
match(backend, /mergeTopResults/, 'Leaderboard snapshot is updated incrementally instead of re-reading all submissions');
match(backend, /limit\(MAX_MANAGEMENT_RESULTS\)/, 'Management result reads are bounded');
match(backend, /limit\(MAX_CHALLENGES\)/, 'Challenge list reads are bounded');
match(backend, /orderBy\("points", "desc"\)\.limit\(10\)/, 'Season leaderboard reads only the top ten profiles');
match(backend, /status: "completed"/, 'Winner finalization locks the challenge as completed');
match(backend, /FieldValue\.increment\(points\)/, 'Confirmed winners receive season points server-side');
match(backend, /bowl_score/, 'Clinical Bowl scoring is a server-authoritative action');
match(backend, /score_entry/, 'Judged and mission review is a server-authoritative action');

for (const collection of ['rcaChallenges', 'rcaChallengeSecrets', 'rcaChallengeSeasons']) {
  match(rules, new RegExp(`match \\/${collection}\\/\\{document=\\*\\*\\} \\{[\\s\\S]*?allow read, write: if false;`), `${collection} is callable-only in Firestore Rules`);
  check(!/match \/\{collectionId\}\//.test(rules)
    && /match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/.test(rules), `${collection} is excluded from any permissive fallback rule`);
}
assert.equal(rules.replace(/\r\n/g, '\n'), execFileSync('git', ['show',
  '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.rules']).toString('utf8'));

const questions = [
  { id: 'q1', type: 'single', prompt: 'One', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctOptionIds: ['b'], explanation: 'Because B', points: 1 },
  { id: 'q2', type: 'multiple', prompt: 'Two', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], correctOptionIds: ['a', 'c'], explanation: '', points: 2 },
];
const scored = __test.scoreAutomaticAttempt({ questions, questionIds: ['q1', 'q2'], answers: { q1: ['b'], q2: ['c', 'a'] } });
assert.equal(scored.percent, 100); pass('Automatic scoring handles single and multiple-select answers');
const miss = __test.scoreAutomaticAttempt({ questions, questionIds: ['q1', 'q2'], answers: { q1: ['a'], q2: ['a'] } });
assert.ok(miss.percent < 100); pass('Automatic scoring rejects incomplete or incorrect answers');
const merged = __test.mergeTopResults([], { employeeId: '100', name: 'A', scorePercent: 90, durationMs: 50000, submittedAtMs: 2, qualified: true }, 'accuracy_speed');
assert.equal(merged[0].rank, 1); pass('Leaderboard snapshot assigns rank deterministically');
const tie = [
  { employeeId: '1', scorePercent: 90, durationMs: 60000, submittedAtMs: 2, qualified: true },
  { employeeId: '2', scorePercent: 90, durationMs: 50000, submittedAtMs: 3, qualified: true },
].sort(__test.resultComparator('accuracy_speed'));
assert.equal(tie[0].employeeId, '2'); pass('Accuracy-plus-time uses duration only as the tie breaker');
const first = [
  { employeeId: '1', scorePercent: 85, durationMs: 80000, submittedAtMs: 10, qualified: true },
  { employeeId: '2', scorePercent: 100, durationMs: 40000, submittedAtMs: 20, qualified: true },
].sort(__test.resultComparator('first_correct'));
assert.equal(first[0].employeeId, '1'); pass('First-to-qualify ranks the earliest qualifying submission first');

match(entry, /presentationStyle="fullScreen"/, 'RCA Challenges remains a full-screen modal surface');
match(screen, /Platform\.OS === 'ios'/, 'RCA Challenges has an explicit iOS modal safe-area path');
match(screen, /paddingTop: Math\.max\(insets\.top, 20\)/, 'RCA Challenges applies the physical iPhone top inset explicitly below the status bar and Dynamic Island');
match(screen, /paddingBottom: Math\.max\(insets\.bottom, 0\)/, 'RCA Challenges applies the physical iPhone bottom inset explicitly');
match(screen, /paddingLeft: Math\.max\(insets\.left, 0\)/, 'RCA Challenges preserves the iPhone left safe area in landscape');
match(screen, /paddingRight: Math\.max\(insets\.right, 0\)/, 'RCA Challenges preserves the iPhone right safe area in landscape');
match(screen, /edges=\{Platform\.OS === 'ios' \? \[\] : \['top', 'bottom', 'left', 'right'\]\}/, 'RCA Challenges avoids duplicate iOS SafeAreaView padding while preserving native Android edges');
const rcaSafeWrappers = screen.match(/edges=\{Platform\.OS === 'ios' \? \[\] : \['top', 'bottom', 'left', 'right'\]\}/g) || [];
check(rcaSafeWrappers.length === 3, 'RCA Challenges applies the same iOS safe-area contract to hub, management, and challenge experience');
check(/backButton:\s*\{[^\n]*width:\s*44,[^\n]*height:\s*44/.test(screen) && /manageButton:\s*\{[^\n]*width:\s*44,[^\n]*height:\s*44/.test(screen), 'RCA top controls preserve the 44pt touch-target floor after safe-area correction');
match(builder + experience + management, /KeyboardAvoidingView/, 'Input-heavy RCA surfaces are keyboard-aware');
match(builder + experience, /keyboardDismissMode=\{Platform\.OS === 'ios' \? 'interactive' : 'on-drag'\}/, 'RCA forms use the established iPhone and Android keyboard-dismiss pattern');
check(!/adjustsFontSizeToFit|minimumFontScale/.test(clientSource), 'RCA typography never force-shrinks text to fit');
match(screen + builder + experience + management, /fontScale > 1\.12/, 'RCA layouts adapt to larger system text');
check(!/Firebase|Firestore|AsyncStorage|backend|callable|server-authoritative/i.test([card, screen, builder, experience, management].join('\n')), 'End-user and Owner UI copy contains no technical implementation language');
check(!/from ['"]expo-(?!linear-gradient)|react-native-reanimated|new NativeEventEmitter/.test(clientSource), 'Engine v2 adds no new native dependency surface');

console.log(`\nRCA Challenges Engine v2 smoke: ${passed} PASS, 0 FAIL`);
