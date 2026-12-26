import { cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';
import type { PersonnelEvidenceInspection, PersonnelPickedEvidence } from './personnelSubmissionService';
import type { PersonnelDocumentPreview } from './PersonnelDocumentViewer';

export type PersonnelControlCapabilities = {
  canReview: boolean;
  canViewApproved: boolean;
  canAcknowledge: boolean;
  canShareDocuments: boolean;
  canFile: boolean;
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
  expiryRequired?: boolean;
  expirySource?: string;
  reviewerConfirmedExpiryDate?: string | null;
  bookingDate?: string | null;
  fileName: string;
  contentType: string;
  byteSize: number;
  verificationUrl?: string;
  verification?: {
    provider?: string;
    providerName?: string;
    mode?: string;
    status?: 'officially_verified' | 'official_invalid' | 'official_not_found' | 'official_revoked' | 'official_identity_mismatch' | 'official_credential_mismatch' | 'official_date_conflict' | 'official_captcha_required' | 'official_timeout' | 'official_rate_limited' | 'official_inconclusive' | 'official_unsupported' | 'suspicious_verification_link' | 'preliminary_match' | 'preliminary_mismatch' | 'assisted' | 'source_unavailable' | 'needs_review' | 'auto_pending' | string;
    officialStatus?: string;
    securityState?: 'suspicious' | 'trusted' | 'untrusted' | 'not_present' | string;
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
  reviewReasonCodes?: string[];
  reviewReasonDetails?: Array<{ code: string; message: string }>;
  previewAvailable?: boolean;
  previewPageCount?: number;
  documentDetails?: {
    certificateType?: string;
    certificateTypeKey?: string;
    certificateTypeMatched?: boolean;
    certificateTypeAmbiguous?: boolean;
    holderName?: string;
    nameMatched?: boolean | null;
    nameMatchMode?: 'exact' | 'normalized' | 'bilingual_transliteration' | 'approximate' | 'unresolved' | string;
    nameMatchBasis?: string;
    employeeReference?: string;
    employeeReferenceNormalized?: string;
    employeeIdMatched?: boolean | null;
    issuer?: string;
    insurer?: string;
    issueDate?: string;
    completionDate?: string;
    effectiveDate?: string;
    coverageStartDate?: string;
    printedExpiryDate?: string;
    expiryDate?: string;
    expirySource?: string;
    appliedExpiryDate?: string | null;
    appliedExpirySource?: string;
    certificateNumber?: string;
    credentialId?: string;
    registrationNumber?: string;
    policyNumber?: string;
    courseName?: string;
    pageCount?: number;
  } | null;
  documentProcessing?: {
    extractionMethod?: string;
    nativeTextAvailable?: boolean;
    ocrUsed?: boolean;
    pageCount?: number;
  } | null;
  storageAvailable?: boolean;
  storageDeletionPending?: boolean;
  storageDeletionReason?: string;
  filingStatus?: 'pending' | 'filed' | 'not_required' | 'superseded' | string;
  filedAt?: any;
  filedBy?: string;
  reconciliationSource?: string;
  reconciliationVersion?: number;
  reconciliationRelease?: string;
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
  reviewedBy?: string;
  approvalMode?: string;
  acknowledgedByMe?: boolean;
  acknowledgedAt?: any;
  acknowledgementCount?: number;
};

export type PersonnelBookingRegister = {
  submissions: PersonnelControlSubmission[];
  hasMore: boolean;
  nextCursor: string;
  limit: number;
  pendingTruncated?: boolean;
};

export type PersonnelControlHome = {
  access: PersonnelControlAccess;
  reviewQueue: PersonnelControlSubmission[];
  bookingRegister: PersonnelBookingRegister;
  filingQueue: PersonnelControlSubmission[];
  reviewSummary: {
    total: number;
    credentials: number;
    bookings: number;
    activeBookings: number;
    confirmedBookings: number;
    unacknowledged: number;
    precheckSupported: number;
  };
  lifecycleIssues: PersonnelControlSubmission[];
};

export type PersonnelAuditPage = {
  events: PersonnelAuditEvent[];
  hasMore: boolean;
  nextCursor: string;
  limit: number;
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
  actor?: { employeeId?: string; employeeDocumentId?: string; displayName?: string; role?: string; accessReason?: string };
  targetEmployeeId?: string;
  targetEmployeeName?: string;
  requirementKey?: string;
  requirementName?: string;
  submissionId?: string;
  submissionKind?: 'credential' | 'booking' | string;
  documentAvailable?: boolean;
  source?: string;
  details?: Record<string, any>;
  createdAt?: any;
};

export type PersonnelEmployeeSearchResult = {
  employeeDocumentId: string;
  employeeId: string;
  employeeIdExact?: string;
  employeeName: string;
  department?: string;
  role?: string;
  isActive: boolean;
};

export type PersonnelEmployeeControlState = {
  employeeDocumentId?: string;
  employeeId: string;
  employeeName: string;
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

export async function loadPersonnelControlAccess(): Promise<PersonnelControlAccess> {
  const data = await personnelCallable({ action: 'access' });
  const capabilities = data.capabilities && typeof data.capabilities === 'object' ? data.capabilities : {};
  return {
    allowed: data.allowed === true,
    reason: String(data.reason || ''),
    role: String(data.role || ''),
    todayDateKey: String(data.todayDateKey || ''),
    employeeId: String(data.employeeId || ''),
    capabilities: {
      canReview: capabilities.canReview === true,
      canViewApproved: capabilities.canViewApproved === true,
      canAcknowledge: capabilities.canAcknowledge === true,
      canShareDocuments: capabilities.canShareDocuments === true,
      canFile: capabilities.canFile === true,
      canViewCompliance: capabilities.canViewCompliance === true,
      canManageCredentials: capabilities.canManageCredentials === true,
      canAssignRequirements: capabilities.canAssignRequirements === true,
      canConfigureRequirements: capabilities.canConfigureRequirements === true,
      canConfigureVerificationSources: capabilities.canConfigureVerificationSources === true,
      canConfigureEnforcement: capabilities.canConfigureEnforcement === true,
    },
  };
}

export async function loadPersonnelControlHome(): Promise<PersonnelControlHome> {
  const data = await personnelCallable({ action: 'control_center_home' });
  const bookingRegister = data.bookingRegister && typeof data.bookingRegister === 'object' ? data.bookingRegister : {};
  return {
    access: data.access,
    reviewQueue: Array.isArray(data.reviewQueue) ? data.reviewQueue : [],
    bookingRegister: {
      submissions: Array.isArray(bookingRegister.submissions) ? bookingRegister.submissions : [],
      hasMore: bookingRegister.hasMore === true,
      nextCursor: String(bookingRegister.nextCursor || ''),
      limit: Number(bookingRegister.limit || 120),
      pendingTruncated: bookingRegister.pendingTruncated === true,
    },
    filingQueue: Array.isArray(data.filingQueue) ? data.filingQueue : [],
    reviewSummary: data.reviewSummary || { total: 0, credentials: 0, bookings: 0, activeBookings: 0, confirmedBookings: 0, unacknowledged: 0, precheckSupported: 0 },
    lifecycleIssues: Array.isArray(data.lifecycleIssues) ? data.lifecycleIssues : [],
  };
}

export async function loadPersonnelBookingRegister(afterId = ''): Promise<PersonnelBookingRegister> {
  const data = await personnelCallable({ action: 'list_booking_register', afterId: String(afterId || '') });
  return {
    submissions: Array.isArray(data.submissions) ? data.submissions : [],
    hasMore: data.hasMore === true,
    nextCursor: String(data.nextCursor || ''),
    limit: Number(data.limit || 120),
    pendingTruncated: data.pendingTruncated === true,
  };
}

export async function searchPersonnelEmployees(query: string): Promise<PersonnelEmployeeSearchResult[]> {
  const data = await personnelCallable({ action: 'search_employees', query: String(query || '').trim() });
  return Array.isArray(data.employees) ? data.employees : [];
}

export async function acknowledgePersonnelSubmission(input: { submissionId: string; submissionKind: string }): Promise<PersonnelControlSubmission> {
  const data = await personnelCallable({ action: 'acknowledge_submission', ...input });
  return data.submission as PersonnelControlSubmission;
}

export async function recordPersonnelDocumentShare(input: { submissionId: string; submissionKind: string; channel: 'email' | 'share' }) {
  return personnelCallable({ action: 'record_submission_share', ...input });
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

export async function loadPersonnelEmployeeControlState(input: string | { employeeId?: string; employeeDocumentId?: string }): Promise<PersonnelEmployeeControlState> {
  const employeeId = typeof input === 'string' ? input : String(input?.employeeId || '');
  const employeeDocumentId = typeof input === 'string' ? '' : String(input?.employeeDocumentId || '');
  const data = await personnelCallable({ action: 'load_employee_control_state', employeeId, employeeDocumentId });
  return {
    employeeDocumentId: String(data.employeeDocumentId || employeeDocumentId || ''),
    employeeId: String(data.employeeId || employeeId),
    employeeName: String(data.employeeName || data.file?.staffName || employeeId),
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

export async function loadPersonnelRecentAudit(afterId = ''): Promise<PersonnelAuditPage> {
  const data = await personnelCallable({ action: 'list_recent_audit', afterId: String(afterId || '') });
  return {
    events: Array.isArray(data.events) ? data.events : [],
    hasMore: data.hasMore === true,
    nextCursor: String(data.nextCursor || ''),
    limit: Number(data.limit || 80),
  };
}

export async function markPersonnelSubmissionFiled(input: { submissionId: string }) {
  return personnelCallable({ action: 'mark_submission_filed', submissionId: input.submissionId, submissionKind: 'credential' });
}

export async function reviewPersonnelSubmission(input: {
  submissionId: string;
  submissionKind: string;
  decision: 'approve' | 'reject' | 'request_new_document';
  reviewReason?: string;
  reviewerExpiryDate?: string;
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

export async function loadPersonnelSubmissionPreview(submissionId: string, submissionKind: string): Promise<PersonnelDocumentPreview> {
  return personnelCallable({ action: 'get_submission_preview', submissionId, submissionKind });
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
