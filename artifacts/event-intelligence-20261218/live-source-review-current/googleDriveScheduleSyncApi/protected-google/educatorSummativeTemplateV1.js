'use strict';

const TEMPLATE_VERSION = 1;
const PERFORMANCE_RATINGS = ['excellent', 'above_average', 'average', 'below_average', 'unacceptable'];
const RATINGS = [...PERFORMANCE_RATINGS, 'not_applicable'];
const POINTS = { excellent: 5, above_average: 4, average: 3, below_average: 2, unacceptable: 1 };

const SECTIONS = [
  ['communication', ['communication.patientInteraction', 'communication.teamInteraction']],
  ['professionalism', ['professionalism.tardiness', 'professionalism.documentation', 'professionalism.timeManagement', 'professionalism.professionalism', 'professionalism.initiative']],
  ['skills', ['skills.physicalAssessment', 'skills.technicalSkills', 'skills.performingProcedure']],
  ['knowledge', ['knowledge.knowledgeAssessment', 'knowledge.patientPresentation', 'knowledge.radiography', 'knowledge.labsBloodGases', 'knowledge.criticalThinking', 'knowledge.planning', 'knowledge.policyProcedure']],
];
const CRITERIA = SECTIONS.flatMap(([, ids]) => ids);

function calculateScore(responses) {
  let totalPoints = 0;
  let ratedCount = 0;
  const sections = {};
  for (const [sectionId, ids] of SECTIONS) {
    let points = 0;
    let rated = 0;
    for (const id of ids) {
      const rating = responses[id];
      if (!rating || rating === 'not_applicable') continue;
      points += POINTS[rating];
      rated += 1;
      totalPoints += POINTS[rating];
      ratedCount += 1;
    }
    sections[sectionId] = {
      totalPoints: points,
      ratedCount: rated,
      averageScore: rated ? points / rated : 0,
      percentageScore: rated ? (points / (rated * 5)) * 100 : 0,
    };
  }
  return {
    totalPoints,
    ratedCount,
    averageScore: ratedCount ? totalPoints / ratedCount : 0,
    percentageScore: ratedCount ? (totalPoints / (ratedCount * 5)) * 100 : 0,
    sections,
  };
}

function percentageFromLegacy(input) {
  const totalPoints = Number(input?.totalPoints || 0);
  const ratedCount = Number(input?.ratedCount || 0);
  if (ratedCount > 0 && Number.isFinite(totalPoints)) return Math.max(0, Math.min(100, (totalPoints / (ratedCount * 5)) * 100));
  const percentage = Number(input?.percentageScore);
  if (Number.isFinite(percentage)) return Math.max(0, Math.min(100, percentage));
  const average = Number(input?.averageScore || 0);
  return Number.isFinite(average) ? Math.max(0, Math.min(100, average * 20)) : 0;
}

module.exports = { TEMPLATE_VERSION, PERFORMANCE_RATINGS, RATINGS, POINTS, SECTIONS, CRITERIA, calculateScore, percentageFromLegacy };
