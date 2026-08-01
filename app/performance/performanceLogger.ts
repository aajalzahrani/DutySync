type PerformanceDetails = Readonly<Record<string, string | number | boolean | null | undefined>>;

function enabled() {
  return typeof __DEV__ !== 'undefined' && __DEV__;
}

function detailsText(details?: PerformanceDetails) {
  if (!details) return '';
  return Object.entries(details)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');
}

export function performanceErrorCode(error: unknown) {
  const value = error as any;
  return String(value?.code || value?.name || 'unknown')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 100) || 'unknown';
}

export function startPerformancePhase(screenName: string, phase: string) {
  const startedAt = Date.now();
  if (enabled()) console.log(`[PERF][${screenName}][${phase}] start`);

  return {
    success(details?: PerformanceDetails) {
      if (!enabled()) return;
      const suffix = detailsText(details);
      console.log(
        `[PERF][${screenName}][${phase}] success durationMs=${Date.now() - startedAt}${suffix ? ` ${suffix}` : ''}`,
      );
    },
    failure(error: unknown, details?: PerformanceDetails) {
      if (!enabled()) return;
      const suffix = detailsText(details);
      console.log(
        `[PERF][${screenName}][${phase}] failure durationMs=${Date.now() - startedAt} code=${performanceErrorCode(error)}${suffix ? ` ${suffix}` : ''}`,
      );
    },
  };
}
