export const SUMMATIVE_TEMPLATE_VERSION = 1 as const;

export const SUMMATIVE_PERFORMANCE_RATINGS = [
  'excellent',
  'above_average',
  'average',
  'below_average',
  'unacceptable',
] as const;

export const SUMMATIVE_RATINGS = [
  ...SUMMATIVE_PERFORMANCE_RATINGS,
  'not_applicable',
] as const;

export type SummativeRating = typeof SUMMATIVE_RATINGS[number];
export type SummativePerformanceRating = typeof SUMMATIVE_PERFORMANCE_RATINGS[number];

export const SUMMATIVE_RATING_LABELS: Record<SummativeRating, string> = {
  not_applicable: 'Not Applicable',
  excellent: 'Excellent',
  above_average: 'Above Average',
  average: 'Average',
  below_average: 'Below Average',
  unacceptable: 'Unacceptable',
};

export const SUMMATIVE_RATING_POINTS: Record<Exclude<SummativeRating, 'not_applicable'>, number> = {
  excellent: 5,
  above_average: 4,
  average: 3,
  below_average: 2,
  unacceptable: 1,
};

export type SummativeCriterion = Readonly<{ id: string; label: string; description: string }>;
export type SummativeSection = Readonly<{ id: string; label: string; criteria: readonly SummativeCriterion[] }>;

export const SUMMATIVE_TEMPLATE_V1: readonly SummativeSection[] = [
  {
    id: 'communication', label: 'Communication', criteria: [
      { id: 'communication.patientInteraction', label: 'Patient interaction', description: 'Develops rapport and trust; accurately elicits, synthesizes and conveys relevant information; develops a common understanding of issues, problems and plans.' },
      { id: 'communication.teamInteraction', label: 'Team interaction', description: 'Participates effectively and appropriately in an interprofessional healthcare team.' },
    ],
  },
  {
    id: 'professionalism', label: 'Professionalism', criteria: [
      { id: 'professionalism.tardiness', label: 'Tardiness', description: 'Arrives to work on time and adheres to break-time rules.' },
      { id: 'professionalism.documentation', label: 'Documentation', description: 'Comprehensively, concisely and legibly documents relevant matters.' },
      { id: 'professionalism.timeManagement', label: 'Time management', description: 'Uses time effectively and efficiently, meets deadlines, and prioritizes tasks and assignments.' },
      { id: 'professionalism.professionalism', label: 'Professional conduct', description: 'Respects others, handles conflict appropriately, and maintains professional behavior, language, appearance, dress code and identification.' },
      { id: 'professionalism.initiative', label: 'Initiative', description: 'Self-motivated, eager to learn and able to perform tasks independently.' },
    ],
  },
  {
    id: 'skills', label: 'Skills', criteria: [
      { id: 'skills.physicalAssessment', label: 'Physical assessment', description: 'Performs proper patient physical assessment.' },
      { id: 'skills.technicalSkills', label: 'Technical Skills', description: 'Able to use and troubleshoot different respiratory care equipment.' },
      { id: 'skills.performingProcedure', label: 'Performing procedure', description: 'Prepares appropriately and performs interventions safely according to current IPPs and guidelines.' },
    ],
  },
  {
    id: 'knowledge', label: 'Knowledge', criteria: [
      { id: 'knowledge.knowledgeAssessment', label: 'Knowledge Assessment', description: 'Understanding of topics related to respiratory and non-respiratory care.' },
      { id: 'knowledge.patientPresentation', label: 'Comprehensive Patient Presentation', description: 'Obtains accurate and adequate patient information and connects it to current treatment and clinical presentation.' },
      { id: 'knowledge.radiography', label: 'Radiography Assessment', description: 'Interprets relevant radiography including X-ray, CT and MRI.' },
      { id: 'knowledge.labsBloodGases', label: 'Lab and Blood Gases', description: 'Interprets laboratory and blood gas results.' },
      { id: 'knowledge.criticalThinking', label: 'Critical Thinking', description: 'Demonstrates sound judgment and clinical decision making.' },
      { id: 'knowledge.planning', label: 'Planning', description: 'Formulates an appropriate clinical plan.' },
      { id: 'knowledge.policyProcedure', label: 'Policy and Procedure', description: 'Reads and complies with policy and procedure.' },
    ],
  },
] as const;

export const SUMMATIVE_CRITERIA = SUMMATIVE_TEMPLATE_V1.flatMap((section) => section.criteria);
export const SUMMATIVE_CRITERION_IDS = SUMMATIVE_CRITERIA.map((item) => item.id);
export const SUMMATIVE_CRITERION_COUNT = SUMMATIVE_CRITERION_IDS.length;

export type SummativeScore = Readonly<{
  totalPoints: number;
  ratedCount: number;
  averageScore: number;
  percentageScore: number;
  sections: Record<string, { totalPoints: number; ratedCount: number; averageScore: number; percentageScore: number }>;
}>;

export function isSummativeRating(value: unknown): value is SummativeRating {
  return SUMMATIVE_RATINGS.includes(value as SummativeRating);
}

export function calculateSummativeScore(responses: Record<string, SummativeRating>): SummativeScore {
  let totalPoints = 0;
  let ratedCount = 0;
  const sections: Record<string, {
    totalPoints: number;
    ratedCount: number;
    averageScore: number;
    percentageScore: number;
  }> = {};

  for (const section of SUMMATIVE_TEMPLATE_V1) {
    let sectionPoints = 0;
    let sectionRated = 0;
    for (const criterion of section.criteria) {
      const rating = responses[criterion.id];
      if (!rating || rating === 'not_applicable') continue;
      const points = SUMMATIVE_RATING_POINTS[rating];
      sectionPoints += points;
      sectionRated += 1;
      totalPoints += points;
      ratedCount += 1;
    }
    sections[section.id] = {
      totalPoints: sectionPoints,
      ratedCount: sectionRated,
      averageScore: sectionRated ? sectionPoints / sectionRated : 0,
      percentageScore: sectionRated ? (sectionPoints / (sectionRated * 5)) * 100 : 0,
    };
  }

  return Object.freeze({
    totalPoints,
    ratedCount,
    averageScore: ratedCount ? totalPoints / ratedCount : 0,
    percentageScore: ratedCount ? (totalPoints / (ratedCount * 5)) * 100 : 0,
    sections,
  });
}

export function summativePercentageFromLegacy(input: { totalPoints?: unknown; ratedCount?: unknown; percentageScore?: unknown; averageScore?: unknown }) {
  const totalPoints = Number(input?.totalPoints || 0);
  const ratedCount = Number(input?.ratedCount || 0);
  if (ratedCount > 0 && Number.isFinite(totalPoints)) return Math.max(0, Math.min(100, (totalPoints / (ratedCount * 5)) * 100));
  const percentage = Number(input?.percentageScore);
  if (Number.isFinite(percentage)) return Math.max(0, Math.min(100, percentage));
  const average = Number(input?.averageScore || 0);
  return Number.isFinite(average) ? Math.max(0, Math.min(100, average * 20)) : 0;
}

export function formatSummativePercentage(value: number) {
  const safe = Math.max(0, Math.min(100, Number(value || 0)));
  return `${Number.isInteger(safe) ? safe.toFixed(0) : safe.toFixed(1)}%`;
}
