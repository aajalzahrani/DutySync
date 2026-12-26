import { classifyScheduleCode, normalizeScheduleCode } from '../scheduleCodeContract';

export type OperationalShift = 'day' | 'night';
export type OperationalCoverageGroup = 'cc' | 'gc' | 'er';
export type OperationalSpecialty = 'cctt_bronch' | null;

export type OperationalCodeIdentity = Readonly<{
  code: string;
  shift: OperationalShift | '';
  group: OperationalCoverageGroup | '';
  specialty: OperationalSpecialty;
  classification: string;
  displayLabel: string;
  isWorking: boolean;
  isSupervisor: boolean;
  occupancyKey: string;
}>;

export type SupervisorAssignmentTarget = Readonly<{
  key: string;
  code: string;
  shift: OperationalShift;
  group: 'cc' | 'gc';
  groupLabel: 'Critical Care' | 'General Care';
  label: string;
}>;

const SUPERVISOR_CODES_BY_GROUP = Object.freeze({
  cc: Object.freeze({
    day: Object.freeze(['AD', 'PD', 'DS'] as const),
    night: Object.freeze(['AN', 'PN', 'NS'] as const),
  }),
  gc: Object.freeze({
    day: Object.freeze(['DS', 'GDS'] as const),
    night: Object.freeze(['NS', 'GNS'] as const),
  }),
});

function normalizeGroup(value: unknown): OperationalCoverageGroup | '' {
  const group = String(value || '').trim().toLowerCase();
  if (group === 'cc' || group === 'critical_care' || group === 'critical care') return 'cc';
  if (group === 'gc' || group === 'general_care' || group === 'general care') return 'gc';
  if (group === 'er' || group === 'cctt_bronch' || group === 'cctt bronch' || group === 'cctt+bronch' || group === 'cctt + bronch') return 'er';
  return '';
}

function specialtyForCode(code: string): OperationalSpecialty {
  return code === 'D50' || code === 'N50' ? 'cctt_bronch' : null;
}

export function operationalGroupLabel(group: OperationalCoverageGroup) {
  if (group === 'cc') return 'Critical Care';
  if (group === 'gc') return 'General Care';
  return 'ER';
}

export function resolveOperationalCodeIdentity(
  value: unknown,
  context: Readonly<{ sourceGroup?: unknown; rosterType?: unknown }> = {},
): OperationalCodeIdentity {
  const code = normalizeScheduleCode(value);
  const sourceGroup = normalizeGroup(context.sourceGroup || context.rosterType);
  const classified = classifyScheduleCode(code, { rosterType: sourceGroup || String(context.rosterType || '') });
  const group = normalizeGroup(classified.area || sourceGroup);
  const shift: OperationalShift | '' = classified.shift === 'day' || classified.shift === 'night' ? classified.shift : '';
  const specialty = specialtyForCode(code);
  const displayLabel = String(classified.displayLabel || code || 'Off Duty').trim();

  return Object.freeze({
    code,
    shift,
    group,
    specialty,
    classification: String(classified.classification || '').trim(),
    displayLabel,
    isWorking: classified.isWorking === true,
    isSupervisor: classified.classification === 'supervisor',
    occupancyKey: group && code ? `${group}|${code}` : '',
  });
}

export function buildSupervisorAssignmentTargets(shift: OperationalShift): SupervisorAssignmentTarget[] {
  const groups = ['cc', 'gc'] as const;
  return groups.flatMap((group) => SUPERVISOR_CODES_BY_GROUP[group][shift].map((code) => {
    const identity = resolveOperationalCodeIdentity(code, { sourceGroup: group });
    if (!identity.isSupervisor || identity.shift !== shift || identity.group !== group) {
      throw new Error(`Supervisor code contract mismatch for ${group}|${code}`);
    }
    return Object.freeze({
      key: `${group}|${code}`,
      code,
      shift,
      group,
      groupLabel: group === 'cc' ? 'Critical Care' : 'General Care',
      label: identity.displayLabel,
    });
  }));
}

export function isCcttBronchOperationalCode(value: unknown) {
  return specialtyForCode(normalizeScheduleCode(value)) === 'cctt_bronch';
}
