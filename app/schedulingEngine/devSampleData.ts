import type { StaffDirectoryRow } from "./staffDirectoryMapper";

export const SCHEDULING_ENGINE_SAMPLE_STAFF_ROWS: StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "001306",
    "E mail Display Name": "Sample CC Staff",
    "Working Areas": "(CC);#(GC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "009999",
    "E mail Display Name": "Sample Admin",
    "Working Areas": "(Admin Support)",
    Religion: "Non-Muslim",
    Position: "Admin Support",
    Department: "Respiratory Administration",
  },
  {
    Status: "Active",
    "Employee ID": "000777",
    "E mail Display Name": "Sample Unknown Religion",
    "Working Areas": "(Education)",
    Religion: "",
    Position: "Respiratory Educator",
    Department: "Respiratory",
    Section: "Education",
  },
];
