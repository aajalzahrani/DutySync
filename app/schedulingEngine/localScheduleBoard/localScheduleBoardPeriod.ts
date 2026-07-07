export interface LocalScheduleBoardPeriod {
  id: string;
  label: string;
  startDateIso: string;
  dayCount: number;
  localOnly: true;
  firebaseEnabled: false;
  publishEnabled: false;
}

function addDaysIso(startDateIso: string, offset: number): string {
  const date = new Date(`${startDateIso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function createLocalScheduleBoardPreviewPeriod(): LocalScheduleBoardPeriod {
  return {
    id: "local-preview-period-001",
    label: "Local 7-day preview period",
    startDateIso: "2026-01-01",
    dayCount: 7,
    localOnly: true,
    firebaseEnabled: false,
    publishEnabled: false,
  };
}

export function buildLocalScheduleBoardDates(period: LocalScheduleBoardPeriod): readonly string[] {
  return Array.from({ length: period.dayCount }, (_, index) => addDaysIso(period.startDateIso, index));
}
