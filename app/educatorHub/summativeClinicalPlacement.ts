import { buildRecommendedCodeCatalog } from '../schedulingEngine/production/schedulingCodeCatalog';

export type SummativeClinicalPlacementInput = {
  targetArea?: string;
  expectedTrainerCode?: string;
  fallbackUnit?: string;
  fallbackSection?: string;
  fallbackCategory?: string;
};

const codeCatalog = buildRecommendedCodeCatalog();

function areaKey(input: SummativeClinicalPlacementInput) {
  const values = [input.targetArea, input.fallbackSection, input.fallbackCategory]
    .map((value) => String(value || '').trim().toLowerCase());
  if (values.some((value) => value === 'cc' || value === 'critical care' || value === 'critical_care')) return 'CC';
  if (values.some((value) => value === 'gc' || value === 'general care' || value === 'general_care')) return 'GC';
  if (values.some((value) => value === 'er' || value === 'emergency')) return 'ER';
  if (values.some((value) => value === 'ambulatory' || value === 'amb')) return 'AMB';
  if (values.some((value) => value === 'education' || value === 'edu')) return 'EDU';
  if (values.some((value) => value === 'admin')) return 'ADMIN';
  return '';
}

function displayUnit(value: string) {
  const unit = String(value || '').trim();
  if (!unit) return '';
  if (unit.toUpperCase() === 'AICU') return 'GICU';
  return unit;
}

function trainerNumber(value: string) {
  const match = /^[DN](\d+)$/i.exec(String(value || '').trim());
  return match ? Number(match[1]) : 0;
}

export function formatSummativeClinicalPlacement(input: SummativeClinicalPlacementInput) {
  const area = areaKey(input);
  const number = trainerNumber(input.expectedTrainerCode || '');
  const catalog = (area === 'CC' || area === 'GC') && number > 0
    ? codeCatalog.find((item) => item.workforceGroup === area && item.codeNumber === number)
    : null;
  const unit = displayUnit(catalog?.unit || input.fallbackUnit || '');
  if (area === 'CC') return unit ? `Critical Care · ${unit}` : 'Critical Care';
  if (area === 'GC') return unit ? `General Care · ${unit}` : 'General Care';
  if (area === 'ER') return 'Emergency Coverage';
  if (area === 'AMB') return 'Ambulatory';
  if (area === 'EDU') return 'Education';
  if (area === 'ADMIN') return 'Admin';
  return unit || 'Clinical placement unavailable';
}
