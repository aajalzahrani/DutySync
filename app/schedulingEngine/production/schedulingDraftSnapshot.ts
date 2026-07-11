import type { SchedulingInputSnapshot } from './schedulingBusinessTypes';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value);
}
export function schedulingInputSignature(value: Omit<SchedulingInputSnapshot, 'inputSignature' | 'generatedAt'> | Record<string, unknown>): string {
  const source = canonical(value);
  let result = 2166136261;
  for (let index = 0; index < source.length; index += 1) { result ^= source.charCodeAt(index); result = Math.imul(result, 16777619); }
  return `fnv1a-${(result >>> 0).toString(16).padStart(8, '0')}`;
}

export function isLegacySchedulingDraft(value: unknown): boolean {
  return !value || typeof value !== 'object' || (value as any).schemaVersion !== 2 || !(value as any).inputSnapshot;
}
