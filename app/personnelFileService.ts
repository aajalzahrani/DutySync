import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { doc, getDoc, limit, where } from 'firebase/firestore';
import { db } from './firebaseConfig';
import { isDemoUser } from './demoData';

export type PersonnelRequestType = 'swap' | 'days_off' | 'booking' | 'vacation';

export type PersonnelFileItem = {
  certificateKey?: string;
  certificate?: string;
  certificateName?: string;
  displayName?: string;
  status?: string;
  expiryDate?: any;
  bookingDate?: any;
  itemType?: string;
  daysLeft?: number;
  employeeVisibleStatus?: string;
  required?: boolean;
  waived?: boolean;
  blocksSwap?: boolean;
  blocksDaysOff?: boolean;
  evidenceSubmissionId?: string;
  verificationStatus?: string;
  verificationMethod?: string;
  expirySource?: string;
  documentDetails?: Record<string, any> | null;
};

export type PersonnelFileRecord = {
  docId?: string;
  employeeId?: string;
  employeeIdRaw?: string;
  employeeIdNormalized?: string;
  staffName?: string;
  lastSyncedAt?: any;
  updatedAt?: any;
  sourceUpdatedAt?: any;
  summary?: {
    totalRecords?: number;
    active?: number;
    nearlyExpired?: number;
    expired?: number;
    booked?: number;
    missingRequired?: number;
    actionNeeded?: number;
    blockingIssues?: number;
    compliant?: boolean;
  };
  restrictions?: {
    canRequestSwap?: boolean;
    canRequestDaysOff?: boolean;
    canRequestBooking?: boolean;
    blockingReasons?: string[];
  };
  items?: PersonnelFileItem[];
};

export type PersonnelFileSettings = {
  enabled: boolean;
  employeeHomeCardEnabled: boolean;
  enforcement: {
    enabled: boolean;
    blockSwap: boolean;
    blockDaysOff: boolean;
    blockBooking: boolean;
  };
  rules: {
    expiredBlocks: boolean;
    missingRequiredBlocks: boolean;
    nearlyExpiredBlocks: boolean;
    bookedDoesNotBlock: boolean;
  };
  warningDays: number;
  blockingCertificateKeys: Record<string, boolean>;
};

export const PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS: Record<string, boolean> = {
  bls_certificate: true,
  acls_certificate: true,
  pals_certificate: true,
  nrp_certificate: true,
  scfhs_license: true,
  medical_malpractice_insurance: true,
  fire_response_certificate: true,
  disaster_management_certificate: true,
  basic_infection_control_skills_license_bicsl: true,
  cyber_security_certificate: false,
  isbar_certificate: false,
  basic_radiation_safety_certificate: false,
  bg_machine_certificate: false,
  kfmc_id: false,
};

export const PERSONNEL_BLOCKING_CERTIFICATE_LABELS: Record<string, string> = {
  bls_certificate: 'BLS Certificate',
  acls_certificate: 'ACLS Certificate',
  pals_certificate: 'PALS Certificate',
  nrp_certificate: 'NRP Certificate',
  scfhs_license: 'SCFHS License',
  medical_malpractice_insurance: 'Medical Malpractice Insurance',
  fire_response_certificate: 'Fire Response Certificate',
  disaster_management_certificate: 'Disaster Management Certificate',
  basic_infection_control_skills_license_bicsl: 'Basic Infection Control Skills License (BICSL)',
  cyber_security_certificate: 'Cyber Security Certificate',
  isbar_certificate: 'ISBAR Certificate',
  basic_radiation_safety_certificate: 'Basic Radiation Safety Certificate',
  bg_machine_certificate: 'BG Machine Certificate',
  kfmc_id: 'KFMC ID',
};

const DEFAULT_SETTINGS: PersonnelFileSettings = {
  enabled: false,
  employeeHomeCardEnabled: true,
  enforcement: {
    enabled: false,
    blockSwap: false,
    blockDaysOff: false,
    blockBooking: false,
  },
  rules: {
    expiredBlocks: true,
    missingRequiredBlocks: true,
    nearlyExpiredBlocks: false,
    bookedDoesNotBlock: true,
  },
  warningDays: 90,
  blockingCertificateKeys: PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
};

export function normalizePersonnelEmployeeId(value: any) {
  return String(value || '')
    .replace(/[^0-9]/g, '')
    .replace(/^0+/, '')
    .trim();
}

function normalizeRoleValue(role: any) {
  return String(role || 'employee')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeSearchText(value: any) {
  return String(value || '').trim().toLowerCase();
}

export function canViewStaffPersonnelFiles(role: any) {
  return ['owner', 'operation', 'operations', 'ops', 'line_manager', 'linemanager', 'lm', 'manager'].includes(normalizeRoleValue(role));
}

export async function searchPersonnelFiles(searchText: string, maxResults = 100): Promise<PersonnelFileRecord[]> {
  const settings = await loadPersonnelFileSettings();
  const reads = await openScheduleReadForCurrentMode(db);
  const safeLimit = Math.min(Math.max(Number(maxResults) || 100, 1), 500);
  const textNeedle = normalizeSearchText(searchText);
  const idNeedle = normalizePersonnelEmployeeId(searchText);

  if (idNeedle) {
    const directRecords = await loadPersonnelFilesByIdNeedle(searchText, idNeedle, settings, reads);
    if (directRecords.length) {
      return directRecords.sort((a, b) => String(a.staffName || '').localeCompare(String(b.staffName || '')));
    }
  }

  const snap = await reads.readQuery('personnelFiles', limit(safeLimit));
  const records = dedupePersonnelRecords(snap.docs.map((item) => normalizePersonnelFileRecord(item.data(), item.id, settings)));

  const filtered = !textNeedle && !idNeedle
    ? records
    : records.filter((record) => {
      const name = normalizeSearchText(record.staffName);
      const rawId = normalizeSearchText(record.employeeIdRaw || record.employeeId);
      const normalizedId = normalizePersonnelEmployeeId(record.employeeIdNormalized || record.employeeIdRaw || record.employeeId);
      const docId = normalizeSearchText(record.docId || '');
      const docIdNormalized = normalizePersonnelEmployeeId(record.docId);
      return (
        (!!textNeedle && (name.includes(textNeedle) || rawId.includes(textNeedle) || docId.includes(textNeedle))) ||
        (!!idNeedle && (normalizedId.includes(idNeedle) || docIdNormalized.includes(idNeedle)))
      );
    });

  return filtered.sort((a, b) => String(a.staffName || '').localeCompare(String(b.staffName || '')));
}

export async function getPersonnelFileByEmployeeId(employeeIdNormalized: any): Promise<PersonnelFileRecord | null> {
  const employeeId = normalizePersonnelEmployeeId(employeeIdNormalized);
  if (!employeeId) return null;
  const settings = await loadPersonnelFileSettings();
  const reads = await openScheduleReadForCurrentMode(db);
  const snap = await reads.readDocument('personnelFiles', employeeId);
  return snap.exists() ? normalizePersonnelFileRecord(snap.data(), employeeId, settings) : null;
}

function toBool(value: any, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

async function loadPersonnelFilesByIdNeedle(searchText: string, normalizedId: string, settings: PersonnelFileSettings, reads: Awaited<ReturnType<typeof openScheduleReadForCurrentMode>>) {
  const rawDigits = String(searchText || '').replace(/\D/g, '').trim();
  const paddedSix = normalizedId ? normalizedId.padStart(6, '0') : '';
  const docIds = Array.from(new Set([normalizedId, rawDigits, paddedSix].filter(Boolean)));
  const directSnaps = await Promise.all(docIds.map((id) => reads.readDocument('personnelFiles', id)));
  const directRecords = directSnaps
    .map((snap, index) => (snap.exists() ? normalizePersonnelFileRecord(snap.data(), docIds[index], settings) : null))
    .filter(Boolean) as PersonnelFileRecord[];

  const fieldQueries = await Promise.all([
    reads.readQuery('personnelFiles', where('employeeIdNormalized', '==', normalizedId), limit(5)),
    rawDigits && rawDigits !== normalizedId
      ? reads.readQuery('personnelFiles', where('employeeIdRaw', '==', rawDigits), limit(5))
      : Promise.resolve(null as any),
  ]);

  const fieldRecords = fieldQueries
    .flatMap((snap) => (snap?.docs || []).map((item: any) => normalizePersonnelFileRecord(item.data(), item.id, settings)));

  return dedupePersonnelRecords([...directRecords, ...fieldRecords]);
}

function dedupePersonnelRecords(records: PersonnelFileRecord[]) {
  const map = new Map<string, PersonnelFileRecord>();
  records.forEach((record, index) => {
    const key = normalizePersonnelEmployeeId(record.employeeIdNormalized || record.employeeIdRaw || record.employeeId || record.docId) || normalizeSearchText(record.staffName) || `row_${index}`;
    if (!map.has(key)) map.set(key, record);
  });
  return Array.from(map.values());
}

export async function loadPersonnelFileSettings(): Promise<PersonnelFileSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'personnelFile'));
    if (!snap.exists()) return DEFAULT_SETTINGS;
    const raw: any = snap.data() || {};
    return {
      enabled: toBool(raw.enabled, DEFAULT_SETTINGS.enabled),
      employeeHomeCardEnabled: toBool(raw.employeeHomeCardEnabled, DEFAULT_SETTINGS.employeeHomeCardEnabled),
      enforcement: {
        enabled: toBool(raw?.enforcement?.enabled, DEFAULT_SETTINGS.enforcement.enabled),
        blockSwap: toBool(raw?.enforcement?.blockSwap, DEFAULT_SETTINGS.enforcement.blockSwap),
        blockDaysOff: toBool(raw?.enforcement?.blockDaysOff, DEFAULT_SETTINGS.enforcement.blockDaysOff),
        blockBooking: toBool(raw?.enforcement?.blockBooking, DEFAULT_SETTINGS.enforcement.blockBooking),
      },
      rules: {
        expiredBlocks: toBool(raw?.rules?.expiredBlocks, DEFAULT_SETTINGS.rules.expiredBlocks),
        missingRequiredBlocks: toBool(raw?.rules?.missingRequiredBlocks, DEFAULT_SETTINGS.rules.missingRequiredBlocks),
        nearlyExpiredBlocks: toBool(raw?.rules?.nearlyExpiredBlocks, DEFAULT_SETTINGS.rules.nearlyExpiredBlocks),
        bookedDoesNotBlock: toBool(raw?.rules?.bookedDoesNotBlock, DEFAULT_SETTINGS.rules.bookedDoesNotBlock),
      },
      warningDays: Number(raw.warningDays || DEFAULT_SETTINGS.warningDays),
      blockingCertificateKeys: {
        ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
        ...(raw?.blockingCertificateKeys || {}),
      },
    };
  } catch (error) {
    console.log('Personnel file settings load error:', error);
    return DEFAULT_SETTINGS;
  }
}

export async function loadPersonnelFileForUser(user: any): Promise<{ settings: PersonnelFileSettings; file: PersonnelFileRecord | null }> {
  if (isDemoUser(user)) {
    return { settings: { ...DEFAULT_SETTINGS, enabled: true, employeeHomeCardEnabled: true }, file: buildDemoPersonnelFile(user) };
  }
  const settings = await loadPersonnelFileSettings();
  const reads = await openScheduleReadForCurrentMode(db);
  if (!settings.enabled && !settings.employeeHomeCardEnabled) return { settings, file: null };
  const employeeId = normalizePersonnelEmployeeId(user?.employeeId || user?.id || user?.employeeIdNormalized);
  if (!employeeId) return { settings, file: null };
  try {
    const snap = await reads.readDocument('personnelFiles', employeeId);
    return { settings, file: snap.exists() ? normalizePersonnelFileRecord(snap.data(), employeeId, settings) : null };
  } catch (error) {
    console.log('Personnel file load error:', error);
    return { settings, file: null };
  }
}

export async function checkPersonnelFileRequestAllowed(user: any, requestType: PersonnelRequestType) {
  if (isDemoUser(user)) return { allowed: true, enabled: false, message: '' };
  const { settings, file } = await loadPersonnelFileForUser(user);
  if (!settings.enabled || !settings.enforcement.enabled) return { allowed: true, enabled: false, message: '' };
  if (requestType === 'swap' && !settings.enforcement.blockSwap) return { allowed: true, enabled: true, message: '' };
  if (requestType === 'days_off' && !settings.enforcement.blockDaysOff) return { allowed: true, enabled: true, message: '' };
  if (requestType !== 'swap' && requestType !== 'days_off') return { allowed: true, enabled: true, message: '' };

  const blocking = calculatePersonnelBlocking(file, settings, requestType);
  if (!blocking.blocked) return { allowed: true, enabled: true, message: '' };
  return {
    allowed: false,
    enabled: true,
    message: 'Your personnel file requires attention before submitting this request. Please review your Personnel File card or contact RCA Operation.',
  };
}

export function calculatePersonnelBlocking(file: PersonnelFileRecord | null, settings: PersonnelFileSettings, requestType: PersonnelRequestType) {
  if (!file) return { blocked: false, reasons: [] as string[] };
  const reasons = getBlockingReasonsForRequest(file, settings, requestType);
  return { blocked: reasons.length > 0, reasons };
}

export function normalizePersonnelFileRecord(raw: any, employeeId: string, settings: PersonnelFileSettings = DEFAULT_SETTINGS): PersonnelFileRecord {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  const normalized: PersonnelFileRecord = {
    ...raw,
    docId: String(employeeId || '').trim(),
    employeeIdNormalized: normalizePersonnelEmployeeId(raw?.employeeIdNormalized || raw?.employeeId || employeeId),
    items,
    summary: {
      totalRecords: Number(raw?.summary?.totalRecords ?? items.length ?? 0),
      active: Number(raw?.summary?.active || 0),
      nearlyExpired: Number(raw?.summary?.nearlyExpired || 0),
      expired: Number(raw?.summary?.expired || 0),
      booked: Number(raw?.summary?.booked || 0),
      missingRequired: Number(raw?.summary?.missingRequired || 0),
      actionNeeded: Number(raw?.summary?.actionNeeded || 0),
      blockingIssues: Number(raw?.summary?.blockingIssues || 0),
      compliant: raw?.summary?.compliant !== false,
    },
  };
  return applyPersonnelBlockingSettings(normalized, settings);
}

export function normalizePersonnelStatus(value: any) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return 'unknown';
  if (raw.includes('book')) return 'booked';
  if (raw.includes('nearly') || raw.includes('soon') || raw.includes('expiring')) return 'nearly_expired';
  if (raw.includes('expir')) return 'expired';
  if (raw.includes('miss')) return 'missing';
  if (raw.includes('active') || raw.includes('valid')) return 'active';
  return raw.replace(/[^a-z0-9]+/g, '_');
}

export function personnelStatusLabel(value: any) {
  const status = normalizePersonnelStatus(value);
  if (status === 'nearly_expired') return 'Nearly Expired';
  if (status === 'expired') return 'Expired';
  if (status === 'booked') return 'Booked';
  if (status === 'missing') return 'Missing';
  if (status === 'active') return 'Active';
  return String(value || 'Unknown');
}

export function buildDemoPersonnelFile(user: any): PersonnelFileRecord {
  return applyPersonnelBlockingSettings({
    employeeId: 'D-1001',
    employeeIdNormalized: '1001',
    staffName: user?.fullName || 'Demo Nurse 01',
    lastSyncedAt: new Date().toISOString(),
    summary: {
      totalRecords: 8,
      active: 5,
      nearlyExpired: 1,
      expired: 1,
      booked: 1,
      missingRequired: 0,
      actionNeeded: 2,
      blockingIssues: 1,
      compliant: false,
    },
    restrictions: {
      canRequestSwap: false,
      canRequestDaysOff: false,
      canRequestBooking: true,
      blockingReasons: ['expired_demo_certificate'],
    },
    items: [
      { certificateKey: 'bls_certificate', certificateName: 'BLS Certificate', status: 'Active', expiryDate: nextIsoDate(240), itemType: 'Certificate' },
      { certificateKey: 'cyber_security', certificateName: 'Cyber Security Certificate', status: 'Nearly Expired', expiryDate: nextIsoDate(45), itemType: 'Certificate' },
      { certificateKey: 'fire_response', certificateName: 'Fire Response Certificate', status: 'Booked', expiryDate: nextIsoDate(-10), bookingDate: nextIsoDate(12), itemType: 'Certificate' },
      { certificateKey: 'medical_malpractice', certificateName: 'Medical Malpractice Insurance', status: 'Expired', expiryDate: nextIsoDate(-22), itemType: 'Insurance' },
      { certificateKey: 'scfhs_license', certificateName: 'SCFHS License', status: 'Active', expiryDate: nextIsoDate(410), itemType: 'License' },
    ],
  }, {
    ...DEFAULT_SETTINGS,
    enabled: true,
    employeeHomeCardEnabled: true,
    enforcement: {
      enabled: true,
      blockSwap: true,
      blockDaysOff: true,
      blockBooking: false,
    },
  });
}

function normalizeBlockingKey(value: any) {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const aliasMap: Record<string, string> = {
    bls: 'bls_certificate',
    bls_certificate: 'bls_certificate',
    acls: 'acls_certificate',
    acls_certificate: 'acls_certificate',
    pals: 'pals_certificate',
    pals_certificate: 'pals_certificate',
    nrp: 'nrp_certificate',
    nrp_certificate: 'nrp_certificate',
    scfhs: 'scfhs_license',
    scfhs_license: 'scfhs_license',
    medical_malpractice: 'medical_malpractice_insurance',
    medical_malpractice_insurance: 'medical_malpractice_insurance',
    fire_response: 'fire_response_certificate',
    fire_response_certificate: 'fire_response_certificate',
    disaster_management: 'disaster_management_certificate',
    disaster_management_certificate: 'disaster_management_certificate',
    basic_infection_control_skills_license: 'basic_infection_control_skills_license_bicsl',
    basic_infection_control_skills_license_bicsl: 'basic_infection_control_skills_license_bicsl',
    bicsl: 'basic_infection_control_skills_license_bicsl',
    cyber_security: 'cyber_security_certificate',
    cyber_security_certificate: 'cyber_security_certificate',
    isbar: 'isbar_certificate',
    isbar_certificate: 'isbar_certificate',
    basic_radiation_safety: 'basic_radiation_safety_certificate',
    basic_radiation_safety_certificate: 'basic_radiation_safety_certificate',
    bg_machine: 'bg_machine_certificate',
    bg_machine_certificate: 'bg_machine_certificate',
    kfmc_id: 'kfmc_id',
  };

  return aliasMap[raw] || raw;
}

function itemBlockingKey(item: PersonnelFileItem) {
  return normalizeBlockingKey(item.certificateKey || item.certificate || item.certificateName || item.displayName);
}

function isBlockingCertificate(item: PersonnelFileItem, settings: PersonnelFileSettings) {
  const key = itemBlockingKey(item);
  if (!key) return false;
  return settings.blockingCertificateKeys[key] === true;
}

function getBlockingReasonsForRequest(file: PersonnelFileRecord, settings: PersonnelFileSettings, requestType: PersonnelRequestType) {
  const reasons: string[] = [];
  const items = Array.isArray(file.items) ? file.items : [];

  items.forEach((item) => {
    if (item.waived) return;
    if (!isBlockingCertificate(item, settings)) return;

    const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
    const hasBooking = !!item.bookingDate;
    if (settings.rules.bookedDoesNotBlock && hasBooking) return;

    const blocksThisRequest = requestType === 'swap' ? item.blocksSwap !== false : item.blocksDaysOff !== false;
    if (!blocksThisRequest) return;

    const key = itemBlockingKey(item) || 'certificate';
    if (settings.rules.expiredBlocks && status === 'expired') reasons.push(`expired:${key}`);
    if (settings.rules.missingRequiredBlocks && status === 'missing') reasons.push(`missing:${key}`);
    if (settings.rules.nearlyExpiredBlocks && status === 'nearly_expired') reasons.push(`expiring:${key}`);
  });

  return Array.from(new Set(reasons));
}

function getBlockingIssueCount(file: PersonnelFileRecord, settings: PersonnelFileSettings) {
  const items = Array.isArray(file.items) ? file.items : [];
  let count = 0;
  items.forEach((item) => {
    if (item.waived) return;
    if (!isBlockingCertificate(item, settings)) return;
    const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
    const hasBooking = !!item.bookingDate;
    if (settings.rules.bookedDoesNotBlock && hasBooking) return;
    const canBlockSwap = item.blocksSwap !== false;
    const canBlockDaysOff = item.blocksDaysOff !== false;
    if (!canBlockSwap && !canBlockDaysOff) return;
    const isBlockingStatus =
      (settings.rules.expiredBlocks && status === 'expired') ||
      (settings.rules.missingRequiredBlocks && status === 'missing') ||
      (settings.rules.nearlyExpiredBlocks && status === 'nearly_expired');
    if (isBlockingStatus) count += 1;
  });
  return count;
}

function applyPersonnelBlockingSettings(file: PersonnelFileRecord, settings: PersonnelFileSettings): PersonnelFileRecord {
  const swapReasons = getBlockingReasonsForRequest(file, settings, 'swap');
  const daysOffReasons = getBlockingReasonsForRequest(file, settings, 'days_off');
  const blockingIssues = getBlockingIssueCount(file, settings);
  const summary = file.summary || {};
  return {
    ...file,
    summary: {
      ...summary,
      totalRecords: Number(summary.totalRecords ?? file.items?.length ?? 0),
      blockingIssues,
      compliant: blockingIssues === 0 && Number(summary.actionNeeded || 0) === 0,
    },
    restrictions: {
      ...file.restrictions,
      canRequestSwap: swapReasons.length === 0,
      canRequestDaysOff: daysOffReasons.length === 0,
      canRequestBooking: file.restrictions?.canRequestBooking !== false,
      blockingReasons: Array.from(new Set([...swapReasons, ...daysOffReasons])),
    },
  };
}

function nextIsoDate(offsetDays: number) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}
