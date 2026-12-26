/**
 * Converts localized decimal input without changing its numeric value.
 * Invalid/pasted characters stay visible so validation can reject them rather
 * than silently turning e.g. 1a2 into 12 or 1,2.3 into 1.2.
 */
export function normalizeLoadStatsNumberEntry(input: string): string {
  return String(input ?? '')
    .replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[\u066b\u060c,]/g, '.')
    .replace(/[\u200e\u200f\u061c]/g, '');
}

export function isValidLoadStatsNumberEntry(input: string, wholeNumber = false): boolean {
  const text = normalizeLoadStatsNumberEntry(input).trim();
  if (!text || !(wholeNumber ? /^\d+$/ : /^(?:\d+)(?:\.\d+)?$/).test(text)) return false;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && (!wholeNumber || Number.isSafeInteger(value));
}
