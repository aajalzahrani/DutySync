import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';
import type { PersonnelEvidenceInspection, PersonnelPickedEvidence } from './personnelSubmissionService';

export type PersonnelControlCapabilities = {
  canReview: boolean;
  canViewCompliance: boolean;
  canManageCredentials: boolean;
  canAssignRequirements: boolean;
  canConfigureRequirements: boolean;
  canConfigureVerificationSources: boolean;
  canConfigureEnforcement: boolean;
};

export type PersonnelControlAccess = {
  allowed: boolean;
  reason: string;
  role: string;
  todayDateKey: string;
  employeeId: string;
  capabilities: PersonnelControlCapabilities;
};

export type PersonnelControlSubmission = {
  id: string;
  submissionKind: 'credential' | 'booking' | string;
  requirementKey: string;
  requirementName: string;
  status: string;
  employeeId: string;
  employeeName: string;
  expiryDate?: string | null;
  detectedExpiryDate?: string | null;
  expiryOverride?: boolean;
  bookingDate?: string | null;
  fileName: string;
  contentType: string;
  byteSize: number;
  verificationUrl?: string;
  verification?: {
    provider?: string;
    providerName?: string;
    mode?: string;
    status?: 'officially_verified' | 'official_invalid' | 'official_mismatch' | 'preliminary_match' | 'preliminary_mismatch' | 'assisted' | 'source_unavailable' | 'needs_review' | 'auto_pending' | string;
    officialUrl?: string;
    directUrl?: string;
    lookupLabel?: string;
    lookupValue?: string;
    holderName?: string;
    courseName?: string;
    validFrom?: string;
    expiryDate?: string;
    expiryPrecision?: string;
    expirySource?: string;
    summary?: string;
    barcodeDetected?: boolean;
    barcodeTrusted?: boolean | null;
    barcodeValue?: string;
    nameMatched?: boolean | null;
    courseMatched?: boolean | null;
    expiryMatched?: boolean | null;
    alternatives?: Array<{ provider?: string; providerName?: string; officialUrl?: string }>;
    checkedAt?: string | null;
    errorCode?: string;
  } | null;
  ocrText?: string;
  reviewReason?: string;
  storageAvailable?: boolean;
  storageDeletionPending?: boolean;
  storageDeletionReason?: string;
  precheck?: {
    outcome?: string;
    autoApproval?: boolean;
    imageOcrAvailable?: boolean;
    keywordMatched?: boolean | null;
    employeeIdMatched?: boolean | null;
    verificationSourceMatched?: boolean;
    verificationSourceConfigured?: boolean;
    pdfPageCount?: number | null;
    pdfPageCountVerified?: boolean | null;
    maxPages?: number;
  } | null;
  submittedAt?: any;
  submittedByEmployeeId?: string;
  submittedOnBehalf?: boolean;
  reviewedAt?: any;
};

export type PersonnelControlHome = {
  access: PersonnelControlAccess;
  reviewQueue: PersonnelControlSubmission[];
  reviewSummary: {
    total: number;
    credentials: number;
    bookings: number;
    precheckSupported: number;
  };
  lifecycleIssues: PersonnelControlSubmission[];
};

export type PersonnelComplianceRow = {
  employeeId: string;
  employeeName: string;
  summary: {
    totalRecords: number;
    active: number;
    nearlyExpired: number;
    expired: number;
    booked: number;
    missingRequired: number;
    actionNeeded: number;
    blockingIssues: number;
    compliant: boolean;
  };
  restrictions: {
    canRequestSwap: boolean;
    canRequestDaysOff: boolean;
    canRequestBooking: boolean;
  };
  updatedAt?: any;
};

export type PersonnelComplianceReport = {
  metrics: {
    employees: number;
    compliantEmployees: number;
    actionNeededEmployees: number;
    active: number;
    expiring: number;
    expired: number;
    missing: number;
    booked: number;
    blockingIssues: number;
  };
  employees: PersonnelComplianceRow[];
  truncated: boolean;
  limit: number;
};

export type PersonnelRequirement = {
  key: string;
  displayName: string;
  enabled: boolean;
  expiryRequired: boolean;
  documentRequired: boolean;
  documentType: string;
  maxPages: number;
  maxFileSizeBytes: number;
  bookingPolicy: string;
  bookable: boolean;
  verificationMode: string;
  officialVerificationEligible: boolean;
  blockingBehavior: string;
  warningDays: number;
  persisted?: boolean;
};

export type PersonnelVerificationSource = {
  id?: string;
  requirementKey?: string;
  displayName?: string;
  allowedHosts?: string[];
  officialUrl?: string;
  enabled?: boolean;
  verificationMode?: string;
  providerOptions?: Array<{ provider?: string; displayName?: string; officialUrl?: string }>;
};

export type PersonnelAuditEvent = {
  id: string;
  action: string;
  actor?: { employeeId?: string; role?: string; accessReason?: string };
  targetEmployeeId?: string;
  requirementKey?: string;
  source?: string;
  details?: Record<string, any>;
  createdAt?: any;
};

export type PersonnelEmployeeControlState = {
  employeeId: string;
  file: any | null;
  requirements: Record<string, any>;
  requirementsUpdatedAt?: any;
};

export type PersonnelSubmissionEvidence = {
  fileName: string;
  contentType: string;
  byteSize: number;
  fileContentBase64: string;
};

async function personnelCallable(payload: Record<string, any>) {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const response: any = await callable(payload);
  return response?.data || {};
}

export async function loadPersonnelControlHome(): Promise<PersonnelControlHome> {
  const data = await personnelCallable({ action: 'control_center_home' });
  return {
    access: data.access,
    reviewQueue: Array.isArray(data.reviewQueue) ? data.reviewQueue : [],
    reviewSummary: data.reviewSummary || { total: 0, credentials: 0, bookings: 0, precheckSupported: 0 },
    lifecycleIssues: Array.isArray(data.lifecycleIssues) ? data.lifecycleIssues : [],
  };
}

export async function loadPersonnelComplianceReport(): Promise<PersonnelComplianceReport> {
  const data = await personnelCallable({ action: 'load_compliance_report' });
  return {
    metrics: data.metrics || {},
    employees: Array.isArray(data.employees) ? data.employees : [],
    truncated: data.truncated === true,
    limit: Number(data.limit || 500),
  } as PersonnelComplianceReport;
}

export async function loadPersonnelEmployeeControlState(employeeId: string): Promise<PersonnelEmployeeControlState> {
  const data = await personnelCallable({ action: 'load_employee_control_state', employeeId });
  return {
    employeeId: String(data.employeeId || employeeId),
    file: data.file || null,
    requirements: data.requirements && typeof data.requirements === 'object' ? data.requirements : {},
    requirementsUpdatedAt: data.requirementsUpdatedAt || null,
  };
}

export async function inspectPersonnelEvidenceForEmployee(input: {
  employeeId: string;
  requirementKey: string;
  evidence: PersonnelPickedEvidence;
}): Promise<PersonnelEvidenceInspection> {
  const data = await personnelCallable({
    action: 'inspect_credential_for_employee',
    employeeId: input.employeeId,
    requirementKey: input.requirementKey,
    fileName: input.evidence.fileName,
    contentType: input.evidence.contentType,
    byteSize: input.evidence.byteSize,
    fileContentBase64: input.evidence.fileContentBase64,
    ocrText: input.evidence.ocrText,
    ocrMode: input.evidence.ocrMode,
    barcodeValues: input.evidence.barcodeValues,
    barcodeMode: input.evidence.barcodeMode,
  });
  return (data.inspection || {}) as PersonnelEvidenceInspection;
}

export async function submitPersonnelCredentialForEmployee(input: {
  employeeId: string;
  requirementKey: string;
  expiryDate?: string;
  expiryOverride?: boolean;
  evidence: PersonnelPickedEvidence;
}): Promise<PersonnelControlSubmission> {
  const data = await personnelCallable({
    action: 'submit_credential_for_employee',
    employeeId: input.employeeId,
    requirementKey: input.requirementKey,
    expiryDate: input.expiryDate || '',
    expiryOverride: input.expiryOverride === true,
    fileName: input.evidence.fileName,
    contentType: input.evidence.contentType,
    byteSize: input.evidence.byteSize,
    fileContentBase64: input.evidence.fileContentBase64,
    ocrText: input.evidence.ocrText,
    ocrMode: input.evidence.ocrMode,
    barcodeValues: input.evidence.barcodeValues,
    barcodeMode: input.evidence.barcodeMode,
  });
  return data.submission as PersonnelControlSubmission;
}

export async function loadPersonnelRequirementCatalog(): Promise<PersonnelRequirement[]> {
  const data = await personnelCallable({ action: 'list_requirement_catalog' });
  return Array.isArray(data.requirements) ? data.requirements : [];
}

export async function savePersonnelRequirement(requirement: Partial<PersonnelRequirement> & { key: string; displayName: string }) {
  const data = await personnelCallable({ action: 'upsert_requirement', requirement });
  return data.requirement as PersonnelRequirement;
}

export async function assignPersonnelRequirement(employeeId: string, requirementKey: string) {
  return personnelCallable({ action: 'assign_requirement', employeeId, requirementKey });
}

export async function removePersonnelRequirement(employeeId: string, requirementKey: string) {
  return personnelCallable({ action: 'remove_requirement', employeeId, requirementKey });
}

export async function loadPersonnelVerificationSources(): Promise<PersonnelVerificationSource[]> {
  const data = await personnelCallable({ action: 'list_verification_sources' });
  return Array.isArray(data.sources) ? data.sources : [];
}

export async function savePersonnelVerificationSource(input: {
  requirementKey: string;
  displayName: string;
  allowedHosts: string[];
  officialUrl: string;
  enabled: boolean;
}) {
  const data = await personnelCallable({ action: 'upsert_verification_source', ...input });
  return data.source as PersonnelVerificationSource;
}

export async function loadPersonnelRecentAudit(): Promise<PersonnelAuditEvent[]> {
  const data = await personnelCallable({ action: 'list_recent_audit' });
  return Array.isArray(data.events) ? data.events : [];
}

export async function reviewPersonnelSubmission(input: {
  submissionId: string;
  submissionKind: string;
  decision: 'approve' | 'reject' | 'request_new_document';
  reviewReason?: string;
}) {
  return personnelCallable({ action: 'review_submission', ...input });
}

export async function recheckPersonnelSubmissionVerification(input: {
  submissionId: string;
  submissionKind: string;
}): Promise<PersonnelControlSubmission> {
  const data = await personnelCallable({ action: 'recheck_submission_verification', ...input });
  return data.submission as PersonnelControlSubmission;
}

export async function loadPersonnelSubmissionEvidence(submissionId: string, submissionKind: string): Promise<PersonnelSubmissionEvidence> {
  return personnelCallable({ action: 'get_submission_file', submissionId, submissionKind });
}

export async function retryPersonnelStorageCleanup(submissionId: string, submissionKind: string) {
  return personnelCallable({ action: 'retry_storage_cleanup', submissionId, submissionKind });
}

export function personnelCallableDateMillis(value: any): number {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis() || 0);
  if (Number.isFinite(Number(value?._seconds))) return Number(value._seconds) * 1000 + Math.floor(Number(value?._nanoseconds || 0) / 1000000);
  if (Number.isFinite(Number(value?.seconds))) return Number(value.seconds) * 1000 + Math.floor(Number(value?.nanoseconds || 0) / 1000000);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function personnelCallableDateLabel(value: any) {
  const millis = personnelCallableDateMillis(value);
  return millis ? new Date(millis).toLocaleString() : 'Not available';
}

export function personnelEvidenceDataUri(evidence: PersonnelSubmissionEvidence) {
  return `data:${evidence.contentType || 'application/octet-stream'};base64,${evidence.fileContentBase64}`;
}

export async function openPersonnelPdfEvidence(evidence: PersonnelSubmissionEvidence, submissionId: string) {
  if (evidence.contentType !== 'application/pdf') throw new Error('The selected evidence is not a PDF.');
  const base64 = String(evidence.fileContentBase64 || '').replace(/\s+/g, '');
  if (!base64) throw new Error('The submitted PDF is empty. Reload the document and try again.');
  if (!FileSystem.cacheDirectory) throw new Error('PDF preview storage is not available on this device.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('PDF opening is not available on this device.');

  const safeId = String(submissionId || 'evidence').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'evidence';
  const uri = `${FileSystem.cacheDirectory}dutysync-personnel-${safeId}.pdf`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: 'Open submitted PDF',
  });
  return uri;
}
