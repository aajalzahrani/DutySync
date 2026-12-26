export type EducationQualityField = 'assignmentQuality' | 'statisticsAccuracy' | 'preceptorComments';
// Historical v2 entries can still contain not_assessed. New reviews cannot.
export type EducationQualityRating = 1 | 2 | 'not_assessed';
export type LatePreceptorProcessing = { decision: 'justified' | 'unjustified'; comment: string; classification?: 'technical_missed' | 'missed' | null };
export type EducationQualityCounts = { met: number; needsImprovement: number; notAssessed: number; rated: number; rate: number | null };
export type EducationQualityRow = {
  id: string; name: string; spotChecks: number; finalizedSpotChecks: number;
  dailyStatistics: number; finalizedDailyStatistics: number; qualityReviews: number; historicalQualityReviews: number;
  lateProcessing: { autoProcessed: number; justified: number; unjustified: number; notRecorded: number; technicalMissed?: number; missed?: number; unclassified?: number };
  orienteeCount: number; educatorCount: number; preceptorCount: number;
  quality: Record<EducationQualityField, EducationQualityCounts>;
};
export type EducationQualityEvidence = {
  type: 'spot_check' | 'daily_statistics'; directoryId: string; recordId: string;
  orienteeName: string; orienteeId: string; preceptorEmployeeId: string;
  preceptorName: string; educatorEmployeeId: string; educatorName: string;
  dateKey: string; status: string; preceptorAutoProcessed?: boolean;
  qualitySchemaVersion?: number; latePreceptorProcessing?: LatePreceptorProcessing | null; quality: Partial<Record<EducationQualityField, EducationQualityRating>> | null;
  feedback?: string;
};
const EDUCATION_QUALITY_EVIDENCE_STATUS_LABELS: Readonly<
  Record<EducationQualityEvidence['type'], Readonly<Record<string, string>>>
> = {
  spot_check: {
    pending_trainee_review: 'Awaiting Orientee',
    pending_final_approval: 'Awaiting Final Approval',
    finalized: 'Approved',
  },
  daily_statistics: {
    draft: 'Draft',
    returned_to_trainee: 'Returned to Orientee',
    pending_trainer: 'Awaiting Preceptor',
    returned_to_trainer: 'Returned to Preceptor',
    pending_educator: 'Awaiting Educator',
    finalized: 'Completed',
  },
};

export function educationQualityEvidenceStatusLabel(
  type: EducationQualityEvidence['type'],
  status: string,
) {
  const normalizedStatus = String(status || '').trim().toLowerCase();
  return EDUCATION_QUALITY_EVIDENCE_STATUS_LABELS[type][normalizedStatus] || 'Status unavailable';
}

export type EducationQualityReport = {
  period: { startDate: string; endDate: string }; activeOrienteeCount: number;
  summary: { spotChecks: number; dailyStatistics: number; qualityReviews: number };
  rows: { preceptor: EducationQualityRow[]; orientee: EducationQualityRow[]; educator: EducationQualityRow[] };
  evidence: EducationQualityEvidence[];
};
