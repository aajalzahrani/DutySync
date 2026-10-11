export type EducationQualityField = 'assignmentQuality' | 'statisticsAccuracy' | 'preceptorComments';
export type EducationQualityRating = 1 | 2 | 'not_assessed';
export type EducationQualityCounts = { met: number; needsImprovement: number; notAssessed: number; rated: number; rate: number | null };
export type EducationQualityRow = {
  id: string; name: string; spotChecks: number; finalizedSpotChecks: number;
  dailyStatistics: number; finalizedDailyStatistics: number; qualityReviews: number;
  orienteeCount: number; educatorCount: number; preceptorCount: number;
  quality: Record<EducationQualityField, EducationQualityCounts>;
};
export type EducationQualityEvidence = {
  type: 'spot_check' | 'daily_statistics'; directoryId: string; recordId: string;
  orienteeName: string; orienteeId: string; preceptorEmployeeId: string;
  preceptorName: string; educatorEmployeeId: string; educatorName: string;
  dateKey: string; status: string; quality: Partial<Record<EducationQualityField, EducationQualityRating>> | null;
  feedback?: string;
};
export type EducationQualityReport = {
  period: { startDate: string; endDate: string }; activeOrienteeCount: number;
  summary: { spotChecks: number; dailyStatistics: number; qualityReviews: number };
  rows: { preceptor: EducationQualityRow[]; orientee: EducationQualityRow[]; educator: EducationQualityRow[] };
  evidence: EducationQualityEvidence[];
};
