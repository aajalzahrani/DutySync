"use strict";

const crypto = require("crypto");
const viewAsConfig = require("./shared/viewAsConfig.json");

const VIEW_AS_OWNER_EMAIL = String(viewAsConfig?.ownerEmail || "").trim().toLowerCase();

const COLLECTIONS = Object.freeze({
  challenges: "rcaChallenges",
  secrets: "rcaChallengeSecrets",
  seasons: "rcaChallengeSeasons",
});

const FORMATS = new Set([
  "quiz",
  "clinical_case",
  "team_quiz",
  "judged",
  "mission",
  "live_bowl",
]);
const SCORING_MODES = new Set(["accuracy", "accuracy_speed", "first_correct"]);
const STATUSES = new Set(["draft", "published", "live", "closed", "completed", "archived"]);
const QUESTION_TYPES = new Set(["single", "multiple", "boolean"]);
const AUDIENCE_KINDS = new Set(["all", "unit", "specific"]);
const KNOWN_UNITS = new Set(["critical_care", "general_care", "er", "ambulatory"]);
const MAX_CHALLENGES = 100;
const MAX_QUESTIONS = 60;
const MAX_OPTIONS = 8;
const MAX_WINNERS = 50;
const MAX_ATTEMPTS = 5;
const MAX_MANAGEMENT_RESULTS = 300;
const LEADERBOARD_SIZE = 20;
const MAX_PARTICIPANT_CHALLENGES = 40;
const DEFAULT_POINTS = 100;

function text(value, max = 1000) {
  return String(value == null ? "" : value).trim().replace(/\s+/g, " ").slice(0, max);
}

function rawText(value, max = 4000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function asInt(value, min, max, fallback) {
  return Math.round(clampNumber(value, min, max, fallback));
}

function bool(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function cleanId(value, max = 120) {
  return text(value, max).replace(/[^A-Za-z0-9_-]+/g, "");
}

function normalizeEmployeeId(value) {
  return text(value, 80).toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function displayName(employee = {}, fallback = "Employee") {
  return text(
    employee.fullName
      || employee.employeeName
      || employee.name
      || employee.staffProfile?.fullName
      || employee.staffProfile?.displayName
      || employee.staffProfile?.staffName
      || fallback,
    120,
  ) || fallback;
}

function employeeIdFromRecord(record) {
  return normalizeEmployeeId(record?.data?.employeeIdNormalized || record?.data?.employeeId || record?.id);
}

function normalizeUnitToken(value) {
  const raw = text(value, 160).toLowerCase();
  const compact = raw.replace(/[^a-z0-9]+/g, "");
  if (!compact) return "";
  if (["cc", "criticalcare", "adultcriticalcare", "icu", "intensivecare"].some((token) => compact.includes(token))) return "critical_care";
  if (["gc", "generalcare", "ward", "wards", "inpatient"].some((token) => compact.includes(token))) return "general_care";
  if (["er", "ed", "emergency", "emergencyroom", "cctt", "bronch"].some((token) => compact.includes(token))) return "er";
  if (["ambulatory", "pft", "pulmonaryfunction", "clinic", "outpatient"].some((token) => compact.includes(token))) return "ambulatory";
  return "";
}

function employeeUnit(employee = {}) {
  const values = [
    employee.homeGroup,
    employee.area,
    employee.department,
    employee.unit,
    employee.workArea,
    employee.staffProfile?.homeGroup,
    employee.staffProfile?.area,
    employee.staffProfile?.department,
    employee.staffProfile?.unit,
    employee.orienteeProfileSummary?.area,
    employee.orienteeProfileSummary?.department,
  ];
  for (const value of values) {
    const unit = normalizeUnitToken(value);
    if (unit) return unit;
  }
  return "other";
}

function unitLabel(unit) {
  if (unit === "critical_care") return "Critical Care";
  if (unit === "general_care") return "General Care";
  if (unit === "er") return "ER";
  if (unit === "ambulatory") return "Ambulatory";
  return "Other";
}

function normalizeAudience(raw = {}) {
  const kind = AUDIENCE_KINDS.has(text(raw.kind, 30).toLowerCase()) ? text(raw.kind, 30).toLowerCase() : "all";
  if (kind === "unit") {
    const unit = normalizeUnitToken(raw.unit);
    return unit && KNOWN_UNITS.has(unit) ? { kind: "unit", unit } : { kind: "all" };
  }
  if (kind === "specific") {
    const employeeIds = Array.isArray(raw.employeeIds)
      ? Array.from(new Set(raw.employeeIds.map(normalizeEmployeeId).filter(Boolean))).slice(0, 100)
      : [];
    return employeeIds.length ? { kind: "specific", employeeIds } : { kind: "all" };
  }
  return { kind: "all" };
}

function audienceLabel(audience) {
  if (audience?.kind === "unit") return unitLabel(audience.unit);
  if (audience?.kind === "specific") return `${audience.employeeIds?.length || 0} selected staff`;
  return "All RTs";
}

function employeeEligibleForAudience(employeeRecord, audience) {
  const employeeId = employeeIdFromRecord(employeeRecord);
  if (!employeeId) return false;
  if (!audience || audience.kind === "all") return true;
  if (audience.kind === "unit") return employeeUnit(employeeRecord.data || {}) === audience.unit;
  if (audience.kind === "specific") return Array.isArray(audience.employeeIds) && audience.employeeIds.includes(employeeId);
  return false;
}

function normalizeReward(raw = {}) {
  const kind = text(raw.kind || raw.key || "preferred_area", 40).toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  const label = text(raw.label, 80) || (
    kind === "recognition_time" ? "Recognition Time"
      : kind === "preferred_area" ? "Preferred Area Pass"
        : kind === "no_float" ? "No-Float Pass"
          : kind === "preferred_shift" ? "Preferred Shift Token"
            : "Recognition Reward"
  );
  const hours = kind === "recognition_time" ? clampNumber(raw.hours, 0.5, 12, 2) : null;
  return { kind, label, ...(hours ? { hours } : {}) };
}

function normalizeRubric(raw) {
  const rows = Array.isArray(raw) ? raw : [];
  const cleaned = rows.map((row, index) => ({
    id: cleanId(row?.id, 40) || `criterion_${index + 1}`,
    label: text(row?.label, 100),
    weight: asInt(row?.weight, 1, 100, 25),
  })).filter((row) => row.label).slice(0, 10);
  if (!cleaned.length) return [];
  const total = cleaned.reduce((sum, row) => sum + row.weight, 0) || 1;
  return cleaned.map((row) => ({ ...row, weight: Number(((row.weight / total) * 100).toFixed(2)) }));
}

function normalizeQuestion(raw, index) {
  const type = QUESTION_TYPES.has(text(raw?.type, 30).toLowerCase()) ? text(raw.type, 30).toLowerCase() : "single";
  const prompt = rawText(raw?.prompt, 1400);
  const id = cleanId(raw?.id, 48) || `q_${index + 1}`;
  let options = Array.isArray(raw?.options)
    ? raw.options.map((option, optionIndex) => ({
      id: cleanId(option?.id, 36) || `o_${optionIndex + 1}`,
      text: rawText(option?.text, 500),
    })).filter((option) => option.text).slice(0, MAX_OPTIONS)
    : [];
  let correctOptionIds = Array.isArray(raw?.correctOptionIds)
    ? Array.from(new Set(raw.correctOptionIds.map((value) => cleanId(value, 36)).filter(Boolean)))
    : [];
  if (type === "boolean") {
    options = [
      { id: "true", text: "True" },
      { id: "false", text: "False" },
    ];
    const answer = String(raw?.correctBoolean ?? raw?.answer ?? "").toLowerCase();
    correctOptionIds = [answer === "false" ? "false" : "true"];
  }
  const validOptionIds = new Set(options.map((option) => option.id));
  correctOptionIds = correctOptionIds.filter((idValue) => validOptionIds.has(idValue));
  if (type === "single" && correctOptionIds.length > 1) correctOptionIds = correctOptionIds.slice(0, 1);
  return {
    id,
    type,
    prompt,
    options,
    correctOptionIds,
    explanation: rawText(raw?.explanation, 1200),
    points: asInt(raw?.points, 1, 20, 1),
  };
}

function validateQuestions(raw, format) {
  const questions = (Array.isArray(raw) ? raw : []).map(normalizeQuestion).filter((question) => question.prompt).slice(0, MAX_QUESTIONS);
  if (["quiz", "clinical_case", "team_quiz", "live_bowl"].includes(format)) {
    if (!questions.length) throw new Error("questions_required");
    for (const question of questions) {
      if (!question.options.length || !question.correctOptionIds.length) throw new Error("question_answer_required");
    }
  }
  return questions;
}

function publicQuestion(question, optionOrder) {
  const byId = new Map(question.options.map((option) => [option.id, option]));
  const ordered = (Array.isArray(optionOrder) ? optionOrder : question.options.map((option) => option.id))
    .map((id) => byId.get(id))
    .filter(Boolean);
  return {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    options: ordered,
    points: question.points,
  };
}

function hashToInt(seed) {
  const digest = crypto.createHash("sha256").update(String(seed)).digest();
  return digest.readUInt32BE(0);
}

function seededShuffle(values, seed) {
  const result = [...values];
  let state = hashToInt(seed) || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function attemptQuestionPlan(questions, seed, questionLimit) {
  const ids = seededShuffle(questions.map((question) => question.id), `${seed}:questions`).slice(0, Math.min(questionLimit || questions.length, questions.length));
  const optionOrders = {};
  for (const question of questions) {
    if (!ids.includes(question.id)) continue;
    optionOrders[question.id] = question.type === "boolean"
      ? question.options.map((option) => option.id)
      : seededShuffle(question.options.map((option) => option.id), `${seed}:${question.id}:options`);
  }
  return { ids, optionOrders };
}

function normalizeAnswerIds(value) {
  const list = Array.isArray(value) ? value : value == null ? [] : [value];
  return Array.from(new Set(list.map((item) => cleanId(item, 36)).filter(Boolean))).sort();
}

function sameIds(left, right) {
  const a = normalizeAnswerIds(left);
  const b = normalizeAnswerIds(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function scoreAutomaticAttempt({ questions, questionIds, answers }) {
  const questionMap = new Map(questions.map((question) => [question.id, question]));
  let earned = 0;
  let available = 0;
  let correctCount = 0;
  const detail = [];
  for (const questionId of questionIds) {
    const question = questionMap.get(questionId);
    if (!question) continue;
    available += question.points;
    const submitted = normalizeAnswerIds(answers?.[questionId]);
    const correct = sameIds(submitted, question.correctOptionIds);
    if (correct) {
      earned += question.points;
      correctCount += 1;
    }
    detail.push({
      questionId,
      correct,
      submittedOptionIds: submitted,
      correctOptionIds: question.correctOptionIds,
      explanation: question.explanation,
    });
  }
  const percent = available > 0 ? Number(((earned / available) * 100).toFixed(2)) : 0;
  return { earned, available, percent, correctCount, totalQuestions: detail.length, detail };
}

function resultComparator(mode = "accuracy_speed") {
  return (left, right) => {
    if (mode === "first_correct") {
      const leftQualified = left.qualified === true ? 1 : 0;
      const rightQualified = right.qualified === true ? 1 : 0;
      if (leftQualified !== rightQualified) return rightQualified - leftQualified;
      if ((left.submittedAtMs || 0) !== (right.submittedAtMs || 0)) return (left.submittedAtMs || 0) - (right.submittedAtMs || 0);
      if ((left.scorePercent || 0) !== (right.scorePercent || 0)) return (right.scorePercent || 0) - (left.scorePercent || 0);
      return (left.durationMs || Number.MAX_SAFE_INTEGER) - (right.durationMs || Number.MAX_SAFE_INTEGER);
    }
    if ((left.scorePercent || 0) !== (right.scorePercent || 0)) return (right.scorePercent || 0) - (left.scorePercent || 0);
    if (mode === "accuracy_speed" && (left.durationMs || 0) !== (right.durationMs || 0)) return (left.durationMs || Number.MAX_SAFE_INTEGER) - (right.durationMs || Number.MAX_SAFE_INTEGER);
    return (left.submittedAtMs || 0) - (right.submittedAtMs || 0);
  };
}

function mergeTopResults(existing, candidate, scoringMode, limit = LEADERBOARD_SIZE) {
  const byId = new Map();
  for (const item of [...(Array.isArray(existing) ? existing : []), candidate]) {
    if (!item?.employeeId) continue;
    const current = byId.get(item.employeeId);
    if (!current || resultComparator(scoringMode)(item, current) < 0) byId.set(item.employeeId, item);
  }
  return Array.from(byId.values()).sort(resultComparator(scoringMode)).slice(0, limit).map((item, index) => ({ ...item, rank: index + 1 }));
}

function normalizeChallengeDraft(raw = {}) {
  const format = FORMATS.has(text(raw.format, 40).toLowerCase()) ? text(raw.format, 40).toLowerCase() : "quiz";
  const scoringMode = SCORING_MODES.has(text(raw.scoringMode, 40).toLowerCase()) ? text(raw.scoringMode, 40).toLowerCase() : "accuracy_speed";
  const title = text(raw.title, 120);
  if (!title) throw new Error("title_required");
  const audience = normalizeAudience(raw.audience);
  const winnerRule = text(raw.winnerRule, 30).toLowerCase() === "qualified" ? "qualified" : "top";
  const winnerCount = asInt(raw.winnerCount, 1, MAX_WINNERS, 3);
  const qualifyingScore = clampNumber(raw.qualifyingScore, 1, 100, 80);
  const attemptLimit = asInt(raw.attemptLimit, 1, MAX_ATTEMPTS, 1);
  const timeLimitSeconds = asInt(raw.timeLimitSeconds, 0, 3600, 0);
  const questionLimit = asInt(raw.questionLimit, 0, MAX_QUESTIONS, 0);
  const points = asInt(raw.points, 10, 1000, DEFAULT_POINTS);
  const startAtMs = Number(raw.startAtMs || 0) || Date.now();
  const endAtMs = Number(raw.endAtMs || 0) || (startAtMs + 7 * 86400000);
  if (endAtMs <= startAtMs) throw new Error("invalid_dates");
  const isMystery = bool(raw.isMystery, false);
  const seasonKey = cleanId(raw.seasonKey, 60) || "current";
  const seasonLabel = text(raw.seasonLabel, 80) || "Current Period";
  const description = rawText(raw.description, 1400);
  const entryPrompt = rawText(raw.entryPrompt, 1800);
  const rubric = normalizeRubric(raw.rubric);
  const bowlTeams = Array.isArray(raw.bowlTeams)
    ? Array.from(new Set(raw.bowlTeams.map((value) => text(value, 80)).filter(Boolean))).slice(0, 12)
    : [];
  const reward = normalizeReward(raw.reward);
  const questions = validateQuestions(raw.questions, format);
  if (["judged", "mission"].includes(format) && !entryPrompt) throw new Error("entry_prompt_required");
  if (format === "judged" && !rubric.length) throw new Error("rubric_required");
  if (format === "live_bowl" && bowlTeams.length < 2) throw new Error("teams_required");
  return {
    format,
    title,
    description,
    audience,
    audienceLabel: audienceLabel(audience),
    winnerRule,
    winnerCount,
    qualifyingScore,
    scoringMode,
    attemptLimit,
    timeLimitSeconds,
    questionLimit: questionLimit || questions.length,
    points,
    startAtMs,
    endAtMs,
    isMystery,
    seasonKey,
    seasonLabel,
    entryPrompt,
    rubric,
    bowlTeams,
    reward,
    questions,
    category: text(raw.category, 60) || (format === "clinical_case" ? "Clinical" : format === "judged" ? "Innovation" : format === "team_quiz" ? "Team" : "General"),
  };
}

function publicChallengeFromData(id, data, nowMs = Date.now()) {
  const startsAtMs = Number(data.startsAtMs || 0);
  const endsAtMs = Number(data.endsAtMs || 0);
  let state = data.status || "draft";
  if (state === "published" && startsAtMs > nowMs) state = "upcoming";
  if (state === "published" && startsAtMs <= nowMs && (!endsAtMs || nowMs <= endsAtMs)) state = "active";
  if ((state === "published" || state === "live") && endsAtMs && nowMs > endsAtMs) state = "ended";
  return {
    id,
    title: text(data.title, 120),
    description: rawText(data.description, 1400),
    format: data.format || "quiz",
    category: text(data.category, 60) || "General",
    audience: data.audience || { kind: "all" },
    audienceLabel: text(data.audienceLabel, 80) || "All RTs",
    winnerRule: data.winnerRule || "top",
    winnerCount: asInt(data.winnerCount, 1, MAX_WINNERS, 3),
    qualifyingScore: clampNumber(data.qualifyingScore, 1, 100, 80),
    scoringMode: data.scoringMode || "accuracy_speed",
    attemptLimit: asInt(data.attemptLimit, 1, MAX_ATTEMPTS, 1),
    timeLimitSeconds: asInt(data.timeLimitSeconds, 0, 3600, 0),
    questionCount: asInt(data.questionCount, 0, MAX_QUESTIONS, 0),
    questionLimit: asInt(data.questionLimit, 0, MAX_QUESTIONS, 0),
    points: asInt(data.points, 10, 1000, DEFAULT_POINTS),
    status: data.status || "draft",
    state,
    startsAtMs,
    endsAtMs,
    isMystery: data.isMystery === true,
    seasonKey: text(data.seasonKey, 60) || "current",
    seasonLabel: text(data.seasonLabel, 80) || "Current Period",
    reward: data.reward || normalizeReward({}),
    stats: {
      started: Number(data.stats?.started || 0),
      submitted: Number(data.stats?.submitted || 0),
      reviewed: Number(data.stats?.reviewed || 0),
    },
    winners: Array.isArray(data.winners) ? data.winners : [],
    winnerPublished: data.winnerPublished === true,
    entryPrompt: rawText(data.entryPrompt, 1800),
    rubric: Array.isArray(data.rubric) ? data.rubric : [],
    bowlTeams: Array.isArray(data.bowlTeams) ? data.bowlTeams : [],
    liveScores: data.liveScores && typeof data.liveScores === "object" ? data.liveScores : {},
  };
}

function userResultSummary(attempt) {
  if (!attempt) return null;
  return {
    status: text(attempt.status, 40),
    attemptNo: Number(attempt.attemptNo || 0),
    scorePercent: Number(attempt.scorePercent || 0),
    correctCount: Number(attempt.correctCount || 0),
    totalQuestions: Number(attempt.totalQuestions || 0),
    durationMs: Number(attempt.durationMs || 0),
    qualified: attempt.qualified === true,
    submittedAtMs: Number(attempt.submittedAtMs || 0),
    rank: Number(attempt.rank || 0) || null,
    reviewStatus: text(attempt.reviewStatus, 40),
    reviewerNote: rawText(attempt.reviewerNote, 600),
  };
}

function formatError(error, HttpsError) {
  if (error instanceof HttpsError) return error;
  const code = String(error?.message || error || "");
  const invalid = new Set([
    "title_required", "questions_required", "question_answer_required", "entry_prompt_required",
    "rubric_required", "teams_required", "invalid_dates", "challenge_id_required", "attempt_id_required",
    "answers_required", "score_required", "team_required",
  ]);
  if (invalid.has(code)) return new HttpsError("invalid-argument", "Please review the challenge details and try again.");
  if (code === "challenge_not_found") return new HttpsError("not-found", "This challenge is no longer available.");
  if (code === "challenge_not_open") return new HttpsError("failed-precondition", "This challenge is not open right now.");
  if (code === "challenge_frozen") return new HttpsError("failed-precondition", "Published challenge content is locked.");
  if (code === "attempt_limit_reached") return new HttpsError("failed-precondition", "You have completed the available attempts.");
  if (code === "attempt_not_found") return new HttpsError("failed-precondition", "Start the challenge before submitting.");
  if (code === "attempt_already_submitted") return new HttpsError("failed-precondition", "This attempt has already been submitted.");
  if (code === "not_eligible") return new HttpsError("permission-denied", "This challenge is not available for your group.");
  if (code === "owner_only") return new HttpsError("permission-denied", "Challenge Management is available to the Owner.");
  return new HttpsError("internal", "RCA Challenges could not complete this action. Please try again.");
}

function challengeIsOpen(data, nowMs = Date.now()) {
  if (!["published", "live"].includes(String(data.status || ""))) return false;
  if (Number(data.startsAtMs || 0) > nowMs) return false;
  if (Number(data.endsAtMs || 0) && nowMs > Number(data.endsAtMs)) return false;
  return true;
}

function requireOwner(employee, normalizeRole) {
  if (normalizeRole(employee?.data?.role) !== "owner") throw new Error("owner_only");
}

function resultRowFromAttempt(attempt) {
  return {
    employeeId: normalizeEmployeeId(attempt.employeeId),
    name: text(attempt.employeeName, 120) || "Employee",
    unit: text(attempt.unit, 40) || "other",
    unitLabel: text(attempt.unitLabel, 80) || unitLabel(attempt.unit),
    scorePercent: Number(attempt.scorePercent || 0),
    durationMs: Number(attempt.durationMs || 0),
    submittedAtMs: Number(attempt.submittedAtMs || 0),
    qualified: attempt.qualified === true,
    reviewStatus: text(attempt.reviewStatus, 40),
  };
}

function updateTeamStats(existing, row) {
  const source = existing && typeof existing === "object" ? { ...existing } : {};
  const key = row.unit || "other";
  const current = source[key] || { unit: key, label: row.unitLabel || unitLabel(key), members: {} };
  const members = current.members && typeof current.members === "object" ? { ...current.members } : {};
  const previous = members[row.employeeId];
  if (!previous || resultComparator("accuracy_speed")(row, previous) < 0) {
    members[row.employeeId] = {
      employeeId: row.employeeId,
      scorePercent: Number(row.scorePercent || 0),
      durationMs: Number(row.durationMs || 0),
      submittedAtMs: Number(row.submittedAtMs || 0),
    };
  }
  const values = Object.values(members);
  const totalScore = values.reduce((sum, item) => sum + Number(item.scorePercent || 0), 0);
  const next = {
    unit: key,
    label: current.label || row.unitLabel || unitLabel(key),
    members,
    submissions: values.length,
    totalScore,
    bestScore: values.reduce((best, item) => Math.max(best, Number(item.scorePercent || 0)), 0),
    averageScore: Number((totalScore / Math.max(1, values.length)).toFixed(2)),
  };
  source[key] = next;
  return source;
}

function rankedTeams(teamStats) {
  return Object.values(teamStats || {})
    .filter((row) => Number(row.submissions || 0) > 0)
    .sort((a, b) => Number(b.averageScore || 0) - Number(a.averageScore || 0) || Number(b.bestScore || 0) - Number(a.bestScore || 0) || String(a.label || "").localeCompare(String(b.label || "")))
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function chooseWinners(challenge, attempts) {
  if (challenge.format === "live_bowl") {
    const rows = Object.entries(challenge.liveScores || {}).map(([team, score]) => ({ team, score: Number(score || 0) }));
    rows.sort((a, b) => b.score - a.score || a.team.localeCompare(b.team));
    return rows.slice(0, challenge.winnerCount || 1).map((row, index) => ({ rank: index + 1, type: "team", team: row.team, score: row.score }));
  }
  if (challenge.format === "team_quiz") {
    const stats = {};
    for (const attempt of attempts.filter((row) => row.status === "submitted" || row.status === "scored")) {
      const current = stats[attempt.unit] || { unit: attempt.unit || "other", label: attempt.unitLabel || unitLabel(attempt.unit), submissions: 0, totalScore: 0, bestScore: 0 };
      current.submissions += 1;
      current.totalScore += Number(attempt.scorePercent || 0);
      current.bestScore = Math.max(current.bestScore, Number(attempt.scorePercent || 0));
      current.averageScore = Number((current.totalScore / Math.max(1, current.submissions)).toFixed(2));
      stats[current.unit] = current;
    }
    return rankedTeams(stats).slice(0, challenge.winnerCount || 1).map((row) => ({ rank: row.rank, type: "team", team: row.label, unit: row.unit, score: row.averageScore }));
  }
  const eligible = attempts.filter((row) => ["submitted", "scored"].includes(row.status) && Number.isFinite(Number(row.scorePercent)));
  eligible.forEach((row) => { row.qualified = Number(row.scorePercent || 0) >= Number(challenge.qualifyingScore || 80); });
  const sorted = eligible.sort(resultComparator(challenge.scoringMode));
  const selected = challenge.winnerRule === "qualified"
    ? sorted.filter((row) => row.qualified)
    : sorted.slice(0, challenge.winnerCount || 3);
  return selected.map((row, index) => ({
    rank: index + 1,
    type: "employee",
    employeeId: normalizeEmployeeId(row.employeeId),
    name: text(row.employeeName, 120) || "Employee",
    unit: row.unit || "other",
    scorePercent: Number(row.scorePercent || 0),
    durationMs: Number(row.durationMs || 0),
    submittedAtMs: Number(row.submittedAtMs || 0),
  }));
}

function createRcaChallengesHandler({ admin, db, HttpsError, resolveAuthenticatedEmployee, normalizeRole }) {
  const FieldValue = admin.firestore.FieldValue;
  const Timestamp = admin.firestore.Timestamp;

  function challengeRef(challengeId) {
    return db.collection(COLLECTIONS.challenges).doc(challengeId);
  }
  function secretRef(challengeId) {
    return db.collection(COLLECTIONS.secrets).doc(challengeId);
  }
  function attemptRef(challengeId, employeeId) {
    return challengeRef(challengeId).collection("attempts").doc(employeeId);
  }
  function leaderboardRef(challengeId) {
    return challengeRef(challengeId).collection("system").doc("leaderboard");
  }
  function seasonProfileRef(seasonKey, employeeId) {
    return db.collection(COLLECTIONS.seasons).doc(seasonKey).collection("profiles").doc(employeeId);
  }

  async function resolveRcaActor(context, payload, action) {
    const realEmployee = await resolveAuthenticatedEmployee(context, payload);
    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === "object" ? payload.viewAsPreview : null;
    if (!preview) return realEmployee;
    if (!["hub", "challenge"].includes(action)) {
      throw new HttpsError("failed-precondition", "View As is read-only. Exit preview mode to perform this RCA Challenges action.");
    }
    const tokenEmail = text(context?.auth?.token?.email, 320).toLowerCase();
    if (normalizeRole(realEmployee?.data?.role) !== "owner" || !VIEW_AS_OWNER_EMAIL || tokenEmail !== VIEW_AS_OWNER_EMAIL) {
      throw new HttpsError("permission-denied", "View As is restricted to the configured Owner account.");
    }
    if (text(preview.mode, 40).toLowerCase() !== "employee") {
      throw new HttpsError("permission-denied", "RCA Challenges preview requires a selected employee.");
    }
    const employeeDocumentId = text(preview.employeeDocumentId, 220);
    if (!employeeDocumentId || employeeDocumentId.includes("/")) {
      throw new HttpsError("invalid-argument", "Select an employee to preview.");
    }
    const targetSnap = await db.collection("employees").doc(employeeDocumentId).get();
    if (!targetSnap.exists) throw new HttpsError("not-found", "Preview employee was not found.");
    return {
      id: targetSnap.id,
      ref: targetSnap.ref,
      data: targetSnap.data() || {},
      callerUid: realEmployee.callerUid || context?.auth?.uid || "",
      viewAsPreview: true,
      realActorEmployeeId: employeeIdFromRecord(realEmployee),
    };
  }

  async function loadChallengeOrThrow(challengeId) {
    const clean = cleanId(challengeId);
    if (!clean) throw new Error("challenge_id_required");
    const snap = await challengeRef(clean).get();
    if (!snap.exists) throw new Error("challenge_not_found");
    return { id: snap.id, ref: snap.ref, data: snap.data() || {} };
  }

  async function loadHub(employee) {
    const employeeId = employeeIdFromRecord(employee);
    const challengeSnap = await db.collection(COLLECTIONS.challenges).where("status", "in", ["published", "live", "closed", "completed"]).limit(MAX_PARTICIPANT_CHALLENGES).get();
    const nowMs = Date.now();
    const all = challengeSnap.docs
      .map((docSnap) => publicChallengeFromData(docSnap.id, docSnap.data() || {}, nowMs))
      .filter((challenge) => challenge.status !== "archived")
      .filter((challenge) => employeeEligibleForAudience(employee, challenge.audience))
      .sort((a, b) => (a.state === "active" ? 0 : a.state === "upcoming" ? 1 : 2) - (b.state === "active" ? 0 : b.state === "upcoming" ? 1 : 2) || a.startsAtMs - b.startsAtMs);
    const seasonKey = all[0]?.seasonKey || "current";
    const [profileSnap, topSnap] = await Promise.all([
      seasonProfileRef(seasonKey, employeeId).get(),
      db.collection(COLLECTIONS.seasons).doc(seasonKey).collection("profiles").orderBy("points", "desc").limit(10).get(),
    ]);
    const profile = profileSnap.exists ? profileSnap.data() || {} : {};
    const leaderboard = topSnap.docs.map((docSnap, index) => ({
      rank: index + 1,
      employeeId: docSnap.id,
      name: text(docSnap.data()?.employeeName, 120) || "Employee",
      points: Number(docSnap.data()?.points || 0),
      wins: Number(docSnap.data()?.wins || 0),
    }));
    return {
      ok: true,
      season: {
        key: seasonKey,
        label: all[0]?.seasonLabel || text(profile.seasonLabel, 80) || "Current Period",
        points: Number(profile.points || 0),
        wins: Number(profile.wins || 0),
        totalRewards: Number(profile.totalRewards || 0),
        achievementIds: Array.isArray(profile.achievementIds) ? profile.achievementIds : [],
        lastReward: profile.lastReward || null,
      },
      challenges: all,
      leaderboard,
    };
  }

  async function getChallenge(employee, payload) {
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (!employeeEligibleForAudience(employee, challenge.data.audience || { kind: "all" })) throw new Error("not_eligible");
    const employeeId = employeeIdFromRecord(employee);
    const [attemptSnap, leaderboardSnap] = await Promise.all([
      attemptRef(challenge.id, employeeId).get(),
      leaderboardRef(challenge.id).get(),
    ]);
    return {
      ok: true,
      challenge: publicChallengeFromData(challenge.id, challenge.data),
      myResult: attemptSnap.exists ? userResultSummary(attemptSnap.data() || {}) : null,
      leaderboard: leaderboardSnap.exists ? (leaderboardSnap.data()?.topResults || []) : [],
      teamLeaderboard: leaderboardSnap.exists ? rankedTeams(leaderboardSnap.data()?.teamStats || {}) : [],
    };
  }

  async function startChallenge(employee, payload) {
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (!challengeIsOpen(challenge.data)) throw new Error("challenge_not_open");
    if (!employeeEligibleForAudience(employee, challenge.data.audience || { kind: "all" })) throw new Error("not_eligible");
    if (!["quiz", "clinical_case", "team_quiz"].includes(challenge.data.format)) {
      return {
        ok: true,
        challenge: publicChallengeFromData(challenge.id, challenge.data),
        mode: challenge.data.format,
      };
    }
    const employeeId = employeeIdFromRecord(employee);
    const secretSnap = await secretRef(challenge.id).get();
    if (!secretSnap.exists) throw new Error("challenge_not_found");
    const secret = secretSnap.data() || {};
    const questions = Array.isArray(secret.questions) ? secret.questions : [];
    const attemptDocument = attemptRef(challenge.id, employeeId);
    const nowMs = Date.now();
    const result = await db.runTransaction(async (transaction) => {
      const existingSnap = await transaction.get(attemptDocument);
      const existing = existingSnap.exists ? existingSnap.data() || {} : null;
      if (existing?.status === "started") {
        const questionMap = new Map(questions.map((question) => [question.id, question]));
        const publicQuestions = (existing.questionIds || []).map((id) => publicQuestion(questionMap.get(id), existing.optionOrders?.[id])).filter((item) => item?.id);
        return { existing: true, data: existing, publicQuestions };
      }
      const previousAttempts = Number(existing?.attemptNo || 0);
      if (previousAttempts >= Number(challenge.data.attemptLimit || 1)) throw new Error("attempt_limit_reached");
      const attemptNo = previousAttempts + 1;
      const seed = `${challenge.id}:${employeeId}:${attemptNo}`;
      const plan = attemptQuestionPlan(questions, seed, Number(challenge.data.questionLimit || questions.length));
      const record = {
        challengeId: challenge.id,
        employeeId,
        employeeName: displayName(employee.data || {}, employeeId),
        unit: employeeUnit(employee.data || {}),
        unitLabel: unitLabel(employeeUnit(employee.data || {})),
        attemptNo,
        status: "started",
        startedAtMs: nowMs,
        startedAt: Timestamp.fromMillis(nowMs),
        questionIds: plan.ids,
        optionOrders: plan.optionOrders,
        bestScorePercent: Number(existing?.bestScorePercent ?? existing?.scorePercent ?? -1),
        bestDurationMs: Number(existing?.bestDurationMs ?? existing?.durationMs ?? Number.MAX_SAFE_INTEGER),
        bestSubmittedAtMs: Number(existing?.bestSubmittedAtMs ?? existing?.submittedAtMs ?? Number.MAX_SAFE_INTEGER),
        bestQualified: Boolean(existing?.bestQualified ?? existing?.qualified ?? false),
        hasSubmitted: Boolean(existing?.hasSubmitted || existing?.status === "submitted" || existing?.status === "scored"),
        createdAt: existing?.createdAt || Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs),
      };
      transaction.set(attemptDocument, record, { merge: true });
      transaction.set(challenge.ref, { "stats.started": FieldValue.increment(existingSnap.exists ? 0 : 1), updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
      const questionMap = new Map(questions.map((question) => [question.id, question]));
      const publicQuestions = plan.ids.map((id) => publicQuestion(questionMap.get(id), plan.optionOrders[id]));
      return { existing: false, data: record, publicQuestions };
    });
    return {
      ok: true,
      challenge: publicChallengeFromData(challenge.id, challenge.data),
      attempt: {
        attemptNo: result.data.attemptNo,
        startedAtMs: result.data.startedAtMs,
        timeLimitSeconds: Number(challenge.data.timeLimitSeconds || 0),
      },
      questions: result.publicQuestions,
    };
  }

  async function updateLeaderboardForResult(challenge, row) {
    const ref = leaderboardRef(challenge.id);
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const current = snap.exists ? snap.data() || {} : {};
      const topResults = mergeTopResults(current.topResults, row, challenge.data.scoringMode || "accuracy_speed");
      const teamStats = challenge.data.format === "team_quiz" ? updateTeamStats(current.teamStats, row) : (current.teamStats || {});
      transaction.set(ref, {
        challengeId: challenge.id,
        scoringMode: challenge.data.scoringMode || "accuracy_speed",
        topResults,
        teamStats,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });
  }

  async function submitAutomatic(employee, payload) {
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (!["quiz", "clinical_case", "team_quiz"].includes(challenge.data.format)) throw new Error("answers_required");
    if (!employeeEligibleForAudience(employee, challenge.data.audience || { kind: "all" })) throw new Error("not_eligible");
    const employeeId = employeeIdFromRecord(employee);
    const answers = payload.answers && typeof payload.answers === "object" ? payload.answers : null;
    if (!answers) throw new Error("answers_required");
    const secretSnap = await secretRef(challenge.id).get();
    const secret = secretSnap.exists ? secretSnap.data() || {} : {};
    const questions = Array.isArray(secret.questions) ? secret.questions : [];
    const ref = attemptRef(challenge.id, employeeId);
    const txResult = await db.runTransaction(async (transaction) => {
      const attemptSnap = await transaction.get(ref);
      if (!attemptSnap.exists) throw new Error("attempt_not_found");
      const attempt = attemptSnap.data() || {};
      if (attempt.status === "submitted" || attempt.status === "scored") throw new Error("attempt_already_submitted");
      if (attempt.status !== "started") throw new Error("attempt_not_found");
      const scored = scoreAutomaticAttempt({ questions, questionIds: attempt.questionIds || [], answers });
      const submittedAtMs = Date.now();
      const durationMs = Math.max(0, submittedAtMs - Number(attempt.startedAtMs || submittedAtMs));
      const qualified = scored.percent >= Number(challenge.data.qualifyingScore || 80);
      const currentRow = {
        employeeId,
        name: displayName(employee.data || {}, employeeId),
        unit: attempt.unit || employeeUnit(employee.data || {}),
        unitLabel: attempt.unitLabel || unitLabel(attempt.unit || employeeUnit(employee.data || {})),
        scorePercent: scored.percent,
        durationMs,
        submittedAtMs,
        qualified,
      };
      const previousBestRow = Number(attempt.bestScorePercent ?? -1) >= 0 ? {
        employeeId,
        name: currentRow.name,
        unit: currentRow.unit,
        unitLabel: currentRow.unitLabel,
        scorePercent: Number(attempt.bestScorePercent),
        durationMs: Number(attempt.bestDurationMs || Number.MAX_SAFE_INTEGER),
        submittedAtMs: Number(attempt.bestSubmittedAtMs || Number.MAX_SAFE_INTEGER),
        qualified: Boolean(attempt.bestQualified),
      } : null;
      const comparator = resultComparator(challenge.data.scoringMode || "accuracy_speed");
      const bestRow = previousBestRow && comparator(previousBestRow, currentRow) <= 0 ? previousBestRow : currentRow;
      const previousBestScore = previousBestRow ? Number(previousBestRow.scorePercent || 0) : 0;
      const firstSubmission = !attempt.hasSubmitted;
      transaction.set(ref, {
        status: "submitted",
        hasSubmitted: true,
        answers,
        lastScorePercent: scored.percent,
        lastQualified: qualified,
        lastDurationMs: durationMs,
        lastSubmittedAtMs: submittedAtMs,
        scorePercent: bestRow.scorePercent,
        correctCount: scored.correctCount,
        totalQuestions: scored.totalQuestions,
        pointsEarned: scored.earned,
        pointsAvailable: scored.available,
        qualified: bestRow.qualified,
        durationMs: bestRow.durationMs,
        submittedAtMs: bestRow.submittedAtMs,
        bestScorePercent: bestRow.scorePercent,
        bestDurationMs: bestRow.durationMs,
        bestSubmittedAtMs: bestRow.submittedAtMs,
        bestQualified: bestRow.qualified,
        submittedAt: Timestamp.fromMillis(submittedAtMs),
        resultDetail: scored.detail,
        updatedAt: Timestamp.fromMillis(submittedAtMs),
      }, { merge: true });
      transaction.set(challenge.ref, {
        "stats.submitted": FieldValue.increment(firstSubmission ? 1 : 0),
        "stats.scoreTotal": FieldValue.increment(Number(bestRow.scorePercent || 0) - previousBestScore),
        updatedAt: Timestamp.fromMillis(submittedAtMs),
      }, { merge: true });
      return { scored, currentRow, bestRow, firstSubmission };
    });
    await updateLeaderboardForResult(challenge, txResult.bestRow);
    const leaderboardSnap = await leaderboardRef(challenge.id).get();
    const top = leaderboardSnap.exists ? leaderboardSnap.data()?.topResults || [] : [];
    const own = top.find((row) => row.employeeId === employeeId);
    if (own?.rank) await ref.set({ rank: own.rank }, { merge: true });
    return {
      ok: true,
      result: {
        scorePercent: txResult.scored.percent,
        correctCount: txResult.scored.correctCount,
        totalQuestions: txResult.scored.totalQuestions,
        qualified: txResult.currentRow.qualified,
        durationMs: txResult.currentRow.durationMs,
        rank: own?.rank || null,
        review: txResult.scored.detail.map((item) => ({ questionId: item.questionId, correct: item.correct, explanation: item.explanation })),
      },
      leaderboard: top,
      teamLeaderboard: leaderboardSnap.exists ? rankedTeams(leaderboardSnap.data()?.teamStats || {}) : [],
    };
  }

  async function submitEntry(employee, payload) {
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (!["judged", "mission"].includes(challenge.data.format)) throw new Error("challenge_not_open");
    if (!challengeIsOpen(challenge.data)) throw new Error("challenge_not_open");
    if (!employeeEligibleForAudience(employee, challenge.data.audience || { kind: "all" })) throw new Error("not_eligible");
    const employeeId = employeeIdFromRecord(employee);
    const entryText = rawText(payload.entryText, 8000);
    if (!entryText) throw new Error("entry_prompt_required");
    const ref = attemptRef(challenge.id, employeeId);
    const existing = await ref.get();
    const previous = existing.exists ? existing.data() || {} : {};
    if (["pending_review", "scored", "submitted"].includes(previous.status)) throw new Error("attempt_limit_reached");
    const nowMs = Date.now();
    await Promise.all([
      ref.set({
        challengeId: challenge.id,
        employeeId,
        employeeName: displayName(employee.data || {}, employeeId),
        unit: employeeUnit(employee.data || {}),
        unitLabel: unitLabel(employeeUnit(employee.data || {})),
        attemptNo: 1,
        status: "pending_review",
        reviewStatus: "pending",
        entryText,
        startedAtMs: nowMs,
        submittedAtMs: nowMs,
        startedAt: Timestamp.fromMillis(nowMs),
        submittedAt: Timestamp.fromMillis(nowMs),
        createdAt: previous.createdAt || Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs),
      }, { merge: true }),
      challenge.ref.set({ "stats.started": FieldValue.increment(existing.exists ? 0 : 1), "stats.submitted": FieldValue.increment(1), updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true }),
    ]);
    return { ok: true, result: { status: "pending_review", submittedAtMs: nowMs } };
  }

  async function managementList(owner) {
    requireOwner(owner, normalizeRole);
    const snap = await db.collection(COLLECTIONS.challenges).limit(MAX_CHALLENGES).get();
    const challenges = snap.docs
      .map((docSnap) => publicChallengeFromData(docSnap.id, docSnap.data() || {}))
      .sort((a, b) => Number(b.startsAtMs || 0) - Number(a.startsAtMs || 0));
    return { ok: true, challenges };
  }

  async function managementDetail(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    const [secretSnap, attemptsSnap, leaderboardSnap] = await Promise.all([
      secretRef(challenge.id).get(),
      challenge.ref.collection("attempts").limit(MAX_MANAGEMENT_RESULTS).get(),
      leaderboardRef(challenge.id).get(),
    ]);
    const attempts = attemptsSnap.docs.map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    const sorted = attempts.filter((item) => ["submitted", "scored"].includes(item.status)).sort(resultComparator(challenge.data.scoringMode || "accuracy_speed"));
    const questionAnalytics = {};
    for (const attempt of attempts) {
      for (const item of Array.isArray(attempt.resultDetail) ? attempt.resultDetail : []) {
        const row = questionAnalytics[item.questionId] || { questionId: item.questionId, responses: 0, correct: 0 };
        row.responses += 1;
        if (item.correct) row.correct += 1;
        row.percentCorrect = Number(((row.correct / Math.max(1, row.responses)) * 100).toFixed(1));
        questionAnalytics[item.questionId] = row;
      }
    }
    const secret = secretSnap.exists ? secretSnap.data() || {} : {};
    return {
      ok: true,
      challenge: publicChallengeFromData(challenge.id, challenge.data),
      builder: {
        questions: Array.isArray(secret.questions) ? secret.questions : [],
      },
      results: sorted.slice(0, MAX_MANAGEMENT_RESULTS).map((attempt, index) => ({
        id: attempt.id,
        rank: index + 1,
        employeeId: normalizeEmployeeId(attempt.employeeId),
        name: text(attempt.employeeName, 120) || "Employee",
        unit: text(attempt.unitLabel, 80) || unitLabel(attempt.unit),
        status: attempt.status,
        reviewStatus: attempt.reviewStatus || "",
        entryText: rawText(attempt.entryText, 8000),
        scorePercent: Number(attempt.scorePercent || 0),
        durationMs: Number(attempt.durationMs || 0),
        submittedAtMs: Number(attempt.submittedAtMs || 0),
        qualified: attempt.qualified === true,
        reviewerNote: rawText(attempt.reviewerNote, 600),
        rubricScores: attempt.rubricScores || {},
      })),
      pendingReview: attempts.filter((item) => item.status === "pending_review").length,
      questionAnalytics: Object.values(questionAnalytics),
      leaderboard: leaderboardSnap.exists ? (leaderboardSnap.data()?.topResults || []) : [],
      teamLeaderboard: leaderboardSnap.exists ? rankedTeams(leaderboardSnap.data()?.teamStats || {}) : [],
    };
  }

  async function saveChallenge(owner, payload) {
    requireOwner(owner, normalizeRole);
    const normalized = normalizeChallengeDraft(payload.challenge || {});
    let challengeId = cleanId(payload.challengeId) || db.collection(COLLECTIONS.challenges).doc().id;
    const ref = challengeRef(challengeId);
    const existingSnap = await ref.get();
    const existing = existingSnap.exists ? existingSnap.data() || {} : null;
    if (existing && existing.status !== "draft") throw new Error("challenge_frozen");
    const nowMs = Date.now();
    const creatorId = employeeIdFromRecord(owner);
    const publicData = {
      title: normalized.title,
      description: normalized.description,
      category: normalized.category,
      format: normalized.format,
      audience: normalized.audience,
      audienceLabel: normalized.audienceLabel,
      winnerRule: normalized.winnerRule,
      winnerCount: normalized.winnerCount,
      qualifyingScore: normalized.qualifyingScore,
      scoringMode: normalized.scoringMode,
      attemptLimit: normalized.attemptLimit,
      timeLimitSeconds: normalized.timeLimitSeconds,
      questionCount: normalized.questions.length,
      questionLimit: normalized.questionLimit,
      points: normalized.points,
      startsAtMs: normalized.startAtMs,
      endsAtMs: normalized.endAtMs,
      isMystery: normalized.isMystery,
      seasonKey: normalized.seasonKey,
      seasonLabel: normalized.seasonLabel,
      entryPrompt: normalized.entryPrompt,
      rubric: normalized.rubric,
      bowlTeams: normalized.bowlTeams,
      liveScores: normalized.bowlTeams.reduce((acc, team) => ({ ...acc, [team]: Number(existing?.liveScores?.[team] || 0) }), {}),
      reward: normalized.reward,
      status: "draft",
      stats: existing?.stats || { started: 0, submitted: 0, reviewed: 0, scoreTotal: 0 },
      createdByEmployeeId: existing?.createdByEmployeeId || creatorId,
      createdByName: existing?.createdByName || displayName(owner.data || {}, creatorId),
      createdAt: existing?.createdAt || Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs),
    };
    await Promise.all([
      ref.set(publicData, { merge: false }),
      secretRef(challengeId).set({
        challengeId,
        questions: normalized.questions,
        version: Number(existing?.version || 0) + 1,
        updatedAt: Timestamp.fromMillis(nowMs),
      }, { merge: false }),
    ]);
    return { ok: true, challenge: publicChallengeFromData(challengeId, publicData) };
  }

  async function publishChallenge(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (challenge.data.status !== "draft") throw new Error("challenge_frozen");
    const secretSnap = await secretRef(challenge.id).get();
    const questions = secretSnap.exists ? secretSnap.data()?.questions || [] : [];
    if (["quiz", "clinical_case", "team_quiz"].includes(challenge.data.format) && !questions.length) throw new Error("questions_required");
    if (["judged", "mission"].includes(challenge.data.format) && !text(challenge.data.entryPrompt, 1800)) throw new Error("entry_prompt_required");
    const nowMs = Date.now();
    await challenge.ref.set({ status: "published", publishedAtMs: nowMs, publishedAt: Timestamp.fromMillis(nowMs), updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    return { ok: true, challenge: publicChallengeFromData(challenge.id, { ...challenge.data, status: "published", publishedAtMs: nowMs }) };
  }

  async function closeChallenge(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (["completed", "archived"].includes(challenge.data.status)) return { ok: true, challenge: publicChallengeFromData(challenge.id, challenge.data) };
    const nowMs = Date.now();
    await challenge.ref.set({ status: "closed", closedAtMs: nowMs, closedAt: Timestamp.fromMillis(nowMs), updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    return { ok: true, challenge: publicChallengeFromData(challenge.id, { ...challenge.data, status: "closed" }) };
  }

  async function scoreEntry(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (["completed", "archived"].includes(challenge.data.status)) throw new Error("challenge_frozen");
    if (!["judged", "mission"].includes(challenge.data.format)) throw new Error("score_required");
    const employeeId = normalizeEmployeeId(payload.employeeId);
    if (!employeeId) throw new Error("score_required");
    const ref = attemptRef(challenge.id, employeeId);
    const snap = await ref.get();
    if (!snap.exists) throw new Error("attempt_not_found");
    const attempt = snap.data() || {};
    const rubric = Array.isArray(challenge.data.rubric) ? challenge.data.rubric : [];
    const rawScores = payload.rubricScores && typeof payload.rubricScores === "object" ? payload.rubricScores : {};
    let scorePercent = 0;
    if (challenge.data.format === "judged") {
      if (!rubric.length) throw new Error("rubric_required");
      for (const criterion of rubric) {
        const score = clampNumber(rawScores[criterion.id], 0, 100, 0);
        scorePercent += score * (Number(criterion.weight || 0) / 100);
      }
      scorePercent = Number(scorePercent.toFixed(2));
    } else {
      scorePercent = clampNumber(payload.scorePercent, 0, 100, 0);
    }
    const nowMs = Date.now();
    const qualified = scorePercent >= Number(challenge.data.qualifyingScore || 80);
    const row = {
      employeeId,
      name: text(attempt.employeeName, 120) || employeeId,
      unit: attempt.unit || "other",
      unitLabel: attempt.unitLabel || unitLabel(attempt.unit),
      scorePercent,
      durationMs: Number(attempt.durationMs || 0),
      submittedAtMs: Number(attempt.submittedAtMs || nowMs),
      qualified,
    };
    await db.runTransaction(async (transaction) => {
      const freshAttemptSnap = await transaction.get(ref);
      if (!freshAttemptSnap.exists) throw new Error("attempt_not_found");
      const freshAttempt = freshAttemptSnap.data() || {};
      const wasReviewed = freshAttempt.reviewStatus === "reviewed";
      const previousScore = wasReviewed ? Number(freshAttempt.scorePercent || 0) : 0;
      transaction.set(ref, {
        status: "scored",
        reviewStatus: "reviewed",
        scorePercent,
        qualified,
        rubricScores: rawScores,
        reviewerNote: rawText(payload.reviewerNote, 600),
        reviewedByEmployeeId: employeeIdFromRecord(owner),
        reviewedByName: displayName(owner.data || {}, "Owner"),
        reviewedAtMs: nowMs,
        reviewedAt: Timestamp.fromMillis(nowMs),
        updatedAt: Timestamp.fromMillis(nowMs),
      }, { merge: true });
      transaction.set(challenge.ref, {
        "stats.reviewed": FieldValue.increment(wasReviewed ? 0 : 1),
        "stats.scoreTotal": FieldValue.increment(scorePercent - previousScore),
        updatedAt: Timestamp.fromMillis(nowMs),
      }, { merge: true });
    });
    await updateLeaderboardForResult(challenge, row);
    return { ok: true, result: { employeeId, scorePercent, qualified } };
  }

  async function bowlScore(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (["completed", "archived"].includes(challenge.data.status)) throw new Error("challenge_frozen");
    if (challenge.data.format !== "live_bowl") throw new Error("team_required");
    const team = text(payload.team, 80);
    if (!team || !Array.isArray(challenge.data.bowlTeams) || !challenge.data.bowlTeams.includes(team)) throw new Error("team_required");
    const delta = asInt(payload.delta, -20, 20, 0);
    if (!delta) throw new Error("score_required");
    const nowMs = Date.now();
    await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(challenge.ref);
      if (!fresh.exists) throw new Error("challenge_not_found");
      const data = fresh.data() || {};
      const liveScores = data.liveScores && typeof data.liveScores === "object" ? { ...data.liveScores } : {};
      liveScores[team] = Number(liveScores[team] || 0) + delta;
      transaction.set(challenge.ref, { liveScores, status: "live", updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
      const auditRef = challenge.ref.collection("scoreEvents").doc();
      transaction.set(auditRef, {
        team,
        delta,
        resultingScore: liveScores[team],
        byEmployeeId: employeeIdFromRecord(owner),
        byName: displayName(owner.data || {}, "Owner"),
        atMs: nowMs,
        at: Timestamp.fromMillis(nowMs),
      });
    });
    const fresh = await challenge.ref.get();
    return { ok: true, challenge: publicChallengeFromData(challenge.id, fresh.data() || {}) };
  }

  async function finalizeChallenge(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    if (challenge.data.status === "completed" && Array.isArray(challenge.data.winners)) {
      return { ok: true, challenge: publicChallengeFromData(challenge.id, challenge.data), winners: challenge.data.winners };
    }
    const attemptsSnap = await challenge.ref.collection("attempts").limit(500).get();
    const attempts = attemptsSnap.docs.map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
    const normalizedChallenge = publicChallengeFromData(challenge.id, challenge.data);
    const winners = chooseWinners(normalizedChallenge, attempts);
    const nowMs = Date.now();
    const batch = db.batch();
    batch.set(challenge.ref, {
      status: "completed",
      winners,
      winnerPublished: true,
      completedAtMs: nowMs,
      completedAt: Timestamp.fromMillis(nowMs),
      updatedAt: Timestamp.fromMillis(nowMs),
    }, { merge: true });
    const points = Number(challenge.data.points || DEFAULT_POINTS);
    const reward = challenge.data.reward || normalizeReward({});
    const awarded = new Set();
    if (challenge.data.format === "team_quiz") {
      const winningUnits = new Set(winners.map((winner) => winner.unit).filter(Boolean));
      for (const attempt of attempts) {
        if (!winningUnits.has(attempt.unit)) continue;
        const employeeId = normalizeEmployeeId(attempt.employeeId);
        if (!employeeId || awarded.has(employeeId)) continue;
        awarded.add(employeeId);
        const profileRef = seasonProfileRef(challenge.data.seasonKey || "current", employeeId);
        batch.set(profileRef, {
          seasonKey: challenge.data.seasonKey || "current",
          seasonLabel: challenge.data.seasonLabel || "Current Period",
          employeeId,
          employeeName: text(attempt.employeeName, 120) || employeeId,
          points: FieldValue.increment(points),
          wins: FieldValue.increment(1),
          totalRewards: FieldValue.increment(1),
          achievementIds: FieldValue.arrayUnion("team_champion"),
          lastReward: { challengeId: challenge.id, challengeTitle: challenge.data.title, reward, awardedAtMs: nowMs },
          updatedAt: Timestamp.fromMillis(nowMs),
        }, { merge: true });
      }
    } else if (challenge.data.format !== "live_bowl") {
      for (const winner of winners) {
        const employeeId = normalizeEmployeeId(winner.employeeId);
        if (!employeeId || awarded.has(employeeId)) continue;
        awarded.add(employeeId);
        const achievementId = challenge.data.category === "Clinical" ? "clinical_champion"
          : challenge.data.category === "Safety" ? "safety_champion"
            : challenge.data.category === "Education" ? "top_preceptor"
              : challenge.data.category === "Innovation" ? "innovation_owner"
                : "challenge_winner";
        const profileRef = seasonProfileRef(challenge.data.seasonKey || "current", employeeId);
        batch.set(profileRef, {
          seasonKey: challenge.data.seasonKey || "current",
          seasonLabel: challenge.data.seasonLabel || "Current Period",
          employeeId,
          employeeName: text(winner.name, 120) || employeeId,
          points: FieldValue.increment(points),
          wins: FieldValue.increment(1),
          totalRewards: FieldValue.increment(1),
          achievementIds: FieldValue.arrayUnion(achievementId),
          lastReward: { challengeId: challenge.id, challengeTitle: challenge.data.title, reward, awardedAtMs: nowMs },
          updatedAt: Timestamp.fromMillis(nowMs),
        }, { merge: true });
      }
    }
    await batch.commit();
    return { ok: true, challenge: publicChallengeFromData(challenge.id, { ...challenge.data, status: "completed", winners, winnerPublished: true }), winners };
  }

  async function archiveChallenge(owner, payload) {
    requireOwner(owner, normalizeRole);
    const challenge = await loadChallengeOrThrow(payload.challengeId);
    const nowMs = Date.now();
    await challenge.ref.set({ status: "archived", archivedAtMs: nowMs, archivedAt: Timestamp.fromMillis(nowMs), updatedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    return { ok: true };
  }

  return async function rcaChallengesHandler(payload = {}, context = {}) {
    try {
      const action = text(payload.action, 60).toLowerCase();
      const employee = await resolveRcaActor(context, payload, action);
      if (action === "hub") return await loadHub(employee);
      if (action === "challenge") return await getChallenge(employee, payload);
      if (action === "start") return await startChallenge(employee, payload);
      if (action === "submit") return await submitAutomatic(employee, payload);
      if (action === "submit_entry") return await submitEntry(employee, payload);
      if (action === "management_list") return await managementList(employee);
      if (action === "management_detail") return await managementDetail(employee, payload);
      if (action === "save_challenge") return await saveChallenge(employee, payload);
      if (action === "publish") return await publishChallenge(employee, payload);
      if (action === "close") return await closeChallenge(employee, payload);
      if (action === "score_entry") return await scoreEntry(employee, payload);
      if (action === "bowl_score") return await bowlScore(employee, payload);
      if (action === "finalize") return await finalizeChallenge(employee, payload);
      if (action === "archive") return await archiveChallenge(employee, payload);
      throw new HttpsError("invalid-argument", "Choose an RCA Challenges action.");
    } catch (error) {
      throw formatError(error, HttpsError);
    }
  };
}

module.exports = {
  createRcaChallengesHandler,
  __test: {
    audienceLabel,
    chooseWinners,
    employeeEligibleForAudience,
    employeeUnit,
    mergeTopResults,
    normalizeAudience,
    normalizeChallengeDraft,
    normalizeQuestion,
    normalizeReward,
    rankedTeams,
    resultComparator,
    scoreAutomaticAttempt,
    seededShuffle,
    unitLabel,
  },
};
