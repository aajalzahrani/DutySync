import TextRecognition from '@react-native-ml-kit/text-recognition';
import * as DocumentPicker from 'expo-document-picker';
import { Camera } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';

import { cloudFunctions } from './firebaseConfig';
import { httpsCallable } from './viewAs/guardedFunctions';
import type { PersonnelDocumentPreview, PersonnelOriginalDocument } from './PersonnelDocumentViewer';

export const PERSONNEL_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

export type PersonnelPortalRequirement = {
  key: string;
  displayName: string;
  documentType: 'pdf' | 'image_or_pdf' | string;
  expiryRequired: boolean;
  bookingPolicy: string;
  bookable: boolean;
  bookingRules?: {
    policy?: string;
    attachmentRequired?: boolean;
    minimumBookingDate?: string;
    intakeCutoffDate?: string;
    cutoffPassed?: boolean;
    currentPeriodLabel?: string;
    currentPeriodStart?: string;
    currentPeriodEnd?: string;
    targetPeriodLabel?: string;
  } | null;
  verificationMode: string;
  officialVerificationEligible: boolean;
  assigned: boolean;
  currentStatus: string;
  currentExists: boolean;
  canSubmitReplacement: boolean;
};

export type PersonnelSubmissionSummary = {
  id: string;
  submissionKind: 'credential' | 'booking' | string;
  requirementKey: string;
  requirementName: string;
  status: string;
  expiryDate?: string | null;
  bookingDate?: string | null;
  fileName: string;
  contentType: string;
  byteSize: number;
  verificationUrl?: string;
  precheck?: {
    outcome?: string;
    autoApproval?: boolean;
    imageOcrAvailable?: boolean;
    keywordMatched?: boolean | null;
    employeeIdMatched?: boolean | null;
    verificationSourceMatched?: boolean;
  } | null;
  submittedAt?: any;
  reviewedAt?: any;
  reviewReason?: string;
  previewAvailable?: boolean;
  previewPageCount?: number;
  storageAvailable?: boolean;
  documentDetails?: {
    certificateType?: string;
    certificateTypeKey?: string;
    certificateTypeMatched?: boolean;
    certificateTypeAmbiguous?: boolean;
    holderName?: string;
    nameMatched?: boolean | null;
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
};

export type PersonnelPortalState = {
  requirements: PersonnelPortalRequirement[];
  submissions: PersonnelSubmissionSummary[];
};

export type PersonnelPickedEvidence = {
  uri: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  fileContentBase64: string;
  ocrText: string;
  ocrMode: 'device_image_ocr' | 'device_image_ocr_unavailable' | 'pdf_no_device_ocr';
  barcodeValues: string[];
  barcodeMode: 'device_image_barcode' | 'device_image_barcode_unavailable' | 'pdf_no_device_barcode';
};

export type PersonnelEvidenceInspection = {
  provider?: string;
  providerName?: string;
  status?: string;
  summary?: string;
  holderName?: string;
  courseName?: string;
  expiryDate?: string;
  expiryPrecision?: 'day' | 'month' | string;
  expirySource?: 'official_sha' | 'document' | 'manual' | string;
  nameMatched?: boolean | null;
  courseMatched?: boolean | null;
  expiryMatched?: boolean | null;
  lookupLabel?: string;
  lookupValue?: string;
  officialUrl?: string;
  directUrl?: string;
  barcodeDetected?: boolean;
  barcodeTrusted?: boolean | null;
  barcodeValue?: string;
  checkedAt?: string | null;
  errorCode?: string;
};

function safeMimeType(asset: DocumentPicker.DocumentPickerAsset) {
  const declared = String(asset.mimeType || '').toLowerCase();
  const name = String(asset.name || '').toLowerCase();
  if (declared === 'application/pdf' || name.endsWith('.pdf')) return 'application/pdf';
  if (declared === 'image/png' || name.endsWith('.png')) return 'image/png';
  if (declared === 'image/jpeg' || declared === 'image/jpg' || name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

function estimatedBase64Bytes(base64: string) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(clean.length * 3 / 4) - padding);
}

export async function pickPersonnelEvidence(requirement: Pick<PersonnelPortalRequirement, 'documentType'>): Promise<PersonnelPickedEvidence | null> {
  const imageAllowed = requirement.documentType === 'image_or_pdf';
  const result = await DocumentPicker.getDocumentAsync({
    type: imageAllowed ? ['application/pdf', 'image/jpeg', 'image/png'] : ['application/pdf'],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;

  const asset = result.assets[0];
  const contentType = safeMimeType(asset);
  if (!contentType) throw new Error('Only PDF, JPG, JPEG, or PNG files are accepted.');
  if (!imageAllowed && contentType !== 'application/pdf') throw new Error('This requirement accepts PDF documents only.');

  let byteSize = Number(asset.size || 0);
  if (!byteSize) {
    const info: any = await FileSystem.getInfoAsync(asset.uri);
    byteSize = Number(info?.size || 0);
  }
  if (byteSize > PERSONNEL_UPLOAD_MAX_BYTES) throw new Error('The selected file must be 5 MB or smaller.');

  const fileContentBase64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
  const exactEstimatedBytes = estimatedBase64Bytes(fileContentBase64);
  if (!exactEstimatedBytes || exactEstimatedBytes > PERSONNEL_UPLOAD_MAX_BYTES) throw new Error('The selected file must be 5 MB or smaller.');
  byteSize = exactEstimatedBytes;

  let ocrText = '';
  let ocrMode: PersonnelPickedEvidence['ocrMode'] = 'pdf_no_device_ocr';
  let barcodeValues: string[] = [];
  let barcodeMode: PersonnelPickedEvidence['barcodeMode'] = 'pdf_no_device_barcode';
  if (contentType.startsWith('image/')) {
    try {
      const recognized: any = await TextRecognition.recognize(asset.uri);
      ocrText = String(recognized?.text || '').normalize('NFKC').trim().slice(0, 6000);
      ocrMode = ocrText ? 'device_image_ocr' : 'device_image_ocr_unavailable';
    } catch (error) {
      console.log('Personnel image OCR unavailable:', error);
      ocrMode = 'device_image_ocr_unavailable';
    }
    try {
      const scanned: any[] = await Camera.scanFromURLAsync(asset.uri, ['qr', 'code128', 'pdf417', 'datamatrix', 'code39', 'code93']);
      barcodeValues = Array.from(new Set((Array.isArray(scanned) ? scanned : []).map((entry: any) => String(entry?.data || '').trim()).filter(Boolean))).slice(0, 8);
      barcodeMode = barcodeValues.length ? 'device_image_barcode' : 'device_image_barcode_unavailable';
    } catch (error) {
      console.log('Personnel image barcode scan unavailable:', error);
      barcodeMode = 'device_image_barcode_unavailable';
    }
  }

  return {
    uri: asset.uri,
    fileName: String(asset.name || `personnel-document.${contentType === 'application/pdf' ? 'pdf' : contentType === 'image/png' ? 'png' : 'jpg'}`),
    contentType,
    byteSize,
    fileContentBase64,
    ocrText,
    ocrMode,
    barcodeValues,
    barcodeMode,
  };
}

export async function loadPersonnelPortalState(): Promise<PersonnelPortalState> {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const response: any = await callable({ action: 'portal_state' });
  return {
    requirements: Array.isArray(response?.data?.requirements) ? response.data.requirements : [],
    submissions: Array.isArray(response?.data?.submissions) ? response.data.submissions : [],
  };
}


export async function inspectPersonnelEvidence(input: {
  requirementKey: string;
  evidence: PersonnelPickedEvidence;
}): Promise<PersonnelEvidenceInspection> {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const response: any = await callable({
    action: 'inspect_submission_evidence',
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
  return (response?.data?.inspection || {}) as PersonnelEvidenceInspection;
}

export async function submitPersonnelEvidence(input: {
  submissionKind: 'credential' | 'booking';
  requirementKey: string;
  expiryDate?: string | null;
  bookingDate?: string | null;
  verificationUrl?: string;
  evidence?: PersonnelPickedEvidence | null;
}) {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const payload: any = {
    action: input.submissionKind === 'booking' ? 'submit_booking' : 'submit_credential',
    requirementKey: input.requirementKey,
    expiryDate: input.expiryDate || null,
    bookingDate: input.bookingDate || null,
    verificationUrl: String(input.verificationUrl || '').trim(),
  };
  if (input.submissionKind === 'credential' && !input.evidence) throw new Error('Select a certificate document before submitting.');
  const acceptsAttachment = input.submissionKind === 'credential'
    || ['bls_certificate', 'acls_certificate', 'pals_certificate', 'nrp_certificate'].includes(input.requirementKey);
  if (input.evidence && acceptsAttachment) {
    Object.assign(payload, {
      fileName: input.evidence.fileName,
      contentType: input.evidence.contentType,
      byteSize: input.evidence.byteSize,
      fileContentBase64: input.evidence.fileContentBase64,
      ocrText: input.evidence.ocrText,
      ocrMode: input.evidence.ocrMode,
      barcodeValues: input.evidence.barcodeValues,
      barcodeMode: input.evidence.barcodeMode,
    });
  }
  const response: any = await callable(payload);
  return response?.data?.submission as PersonnelSubmissionSummary;
}

export async function cancelPersonnelSubmission(submission: Pick<PersonnelSubmissionSummary, 'id' | 'submissionKind'>) {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  await callable({
    action: 'cancel_submission',
    submissionId: submission.id,
    submissionKind: submission.submissionKind === 'booking' ? 'booking' : 'credential',
  });
}

export async function loadMyPersonnelSubmissionPreview(submission: Pick<PersonnelSubmissionSummary, 'id' | 'submissionKind'>): Promise<PersonnelDocumentPreview> {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const response: any = await callable({
    action: 'get_my_submission_preview',
    submissionId: submission.id,
    submissionKind: submission.submissionKind === 'booking' ? 'booking' : 'credential',
  });
  return response?.data as PersonnelDocumentPreview;
}

export async function loadMyPersonnelSubmissionEvidence(submission: Pick<PersonnelSubmissionSummary, 'id' | 'submissionKind'>): Promise<PersonnelOriginalDocument> {
  const callable = httpsCallable(cloudFunctions, 'personnelFileControlApi');
  const response: any = await callable({
    action: 'get_my_submission_file',
    submissionId: submission.id,
    submissionKind: submission.submissionKind === 'booking' ? 'booking' : 'credential',
  });
  return response?.data as PersonnelOriginalDocument;
}
