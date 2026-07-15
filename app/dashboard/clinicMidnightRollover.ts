import { getMillisecondsUntilNextRiyadhMidnight } from './dashboardContext';

type TimerHandle = ReturnType<typeof setTimeout>;

type ClinicMidnightSchedulerOptions = {
  getNow: () => Date;
  onMidnight: (capturedNow: Date) => void;
  scheduleTimeout?: (callback: () => void, delayMs: number) => TimerHandle;
  clearScheduledTimeout?: (handle: TimerHandle) => void;
};

export type ClinicMidnightScheduler = Readonly<{
  schedule: () => void;
  clear: () => void;
  hasScheduledTimer: () => boolean;
}>;

export function createClinicMidnightScheduler({
  getNow,
  onMidnight,
  scheduleTimeout = (callback, delayMs) => setTimeout(callback, delayMs),
  clearScheduledTimeout = (handle) => clearTimeout(handle),
}: ClinicMidnightSchedulerOptions): ClinicMidnightScheduler {
  let timer: TimerHandle | null = null;

  const clear = () => {
    if (timer === null) return;
    clearScheduledTimeout(timer);
    timer = null;
  };

  const schedule = () => {
    clear();
    const delayMs = getMillisecondsUntilNextRiyadhMidnight(getNow());
    timer = scheduleTimeout(() => {
      timer = null;
      onMidnight(getNow());
      schedule();
    }, delayMs);
  };

  return Object.freeze({
    schedule,
    clear,
    hasScheduledTimer: () => timer !== null,
  });
}
