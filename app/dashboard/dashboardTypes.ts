export type DashboardShift = 'day' | 'night';

export type DashboardSlot = Readonly<{
  dateKey: string;
  shift: DashboardShift;
}>;

export type DashboardTimeContext = Readonly<{
  capturedAtIso: string;
  timezone: 'Asia/Riyadh';
  riyadhCalendarDateKey: string;
  operationalServiceDateKey: string;
  operationalShift: DashboardShift;
  currentSlot: DashboardSlot;
  nextSlot: DashboardSlot;
  clinicCalendarDateKey: string;
  nextClinicCalendarDateKey: string;
}>;

export type DashboardContext = Readonly<DashboardTimeContext & {
  selectedDateKey: string;
  selectedShift: DashboardShift;
  educationCalendarDateKey: string;
  loadStatsDateKey: string;
  loadStatsShift: DashboardShift;
  userRole: string;
}>;

export type DashboardLoadToken = Readonly<{
  id: number;
  contextKey: string;
  context: DashboardContext;
}>;
