import { setProfileHomeGroup, setProfileReviewStatus } from "./profileActions";
import { buildSchedulingProfileReview, type ProfileReviewResult } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildEmployeeProfileDataQualitySummary,
  type EmployeeProfileDataQualitySummary,
} from "./employeeProfileDataQuality";

export interface EmployeeProfileDataQualityPreview {
  review: ProfileReviewResult;
  summary: EmployeeProfileDataQualitySummary;
  sampleRows: readonly StaffDirectoryRow[];
  sampleLabel: string;
  isSampleData: true;
}

const SAMPLE_STAFF_ROWS: readonly StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "001306",
    "E mail Display Name": "Ready Employee",
    "Working Areas": "(CC);#(GC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "009999",
    "E mail Display Name": "Needs Review Employee",
    "Working Areas": "",
    Religion: "Unknown",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "General Care",
  },
  {
    Status: "Inactive",
    "Employee ID": "008888",
    "E mail Display Name": "Inactive Admin",
    "Working Areas": "(Admin Support)",
    Religion: "Non-Muslim",
    Position: "Admin Support",
    Department: "Respiratory Administration",
  },
];

export function buildEmployeeProfileDataQualityPreview(): EmployeeProfileDataQualityPreview {
  const initialReview = buildSchedulingProfileReview([...SAMPLE_STAFF_ROWS]);

  const readyProfile = setProfileReviewStatus(
    setProfileHomeGroup(initialReview.items[0].profile, "CC_SHIFTS").profile,
    "confirmed",
  ).profile;

  const inactiveAdminProfile = setProfileReviewStatus(
    setProfileHomeGroup(initialReview.items[2].profile, "ADMIN").profile,
    "confirmed",
  ).profile;

  const review = buildSchedulingProfileReview([...SAMPLE_STAFF_ROWS], {
    "001306": readyProfile,
    "008888": inactiveAdminProfile,
  });

  return {
    review,
    summary: buildEmployeeProfileDataQualitySummary(review),
    sampleRows: SAMPLE_STAFF_ROWS,
    sampleLabel: "Owner preview sample",
    isSampleData: true,
  };
}
