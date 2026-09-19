import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

import { cloudFunctions } from '../firebaseConfig';
import { httpsCallable } from '../viewAs/guardedFunctions';
import type {
  TechnicalSupportAttachment,
  TechnicalSupportPickedImage,
  TechnicalSupportRequest,
  TechnicalSupportStatus,
} from './technicalSupportTypes';

export const TECHNICAL_SUPPORT_MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function imageContentType(asset: DocumentPicker.DocumentPickerAsset): 'image/jpeg' | 'image/png' | '' {
  const declared = String(asset.mimeType || '').toLowerCase();
  const name = String(asset.name || '').toLowerCase();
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

export async function pickTechnicalSupportImage(): Promise<TechnicalSupportPickedImage | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png'],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const contentType = imageContentType(asset);
  if (!contentType) throw new Error('Choose a JPG or PNG image.');
  let byteSize = Number(asset.size || 0);
  if (!byteSize) {
    const info: any = await FileSystem.getInfoAsync(asset.uri);
    byteSize = Number(info?.size || 0);
  }
  if (!byteSize || byteSize > TECHNICAL_SUPPORT_MAX_IMAGE_BYTES) throw new Error('The image must be 2 MB or smaller.');
  const fileContentBase64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
  const exactBytes = estimatedBase64Bytes(fileContentBase64);
  if (!exactBytes || exactBytes > TECHNICAL_SUPPORT_MAX_IMAGE_BYTES) throw new Error('The image must be 2 MB or smaller.');
  return {
    uri: asset.uri,
    fileName: String(asset.name || (contentType === 'image/png' ? 'screenshot.png' : 'screenshot.jpg')),
    contentType,
    byteSize: exactBytes,
    fileContentBase64,
  };
}

async function callTechnicalSupport(payload: Record<string, any>) {
  const callable = httpsCallable(cloudFunctions, 'technicalSupportApi');
  const response: any = await callable(payload);
  return response?.data || {};
}

export async function createTechnicalSupportRequest(input: {
  title: string;
  description: string;
  image?: TechnicalSupportPickedImage | null;
}): Promise<TechnicalSupportRequest> {
  const data = await callTechnicalSupport({
    action: 'create_request',
    title: input.title,
    description: input.description,
    ...(input.image ? {
      fileName: input.image.fileName,
      contentType: input.image.contentType,
      byteSize: input.image.byteSize,
      fileContentBase64: input.image.fileContentBase64,
    } : {}),
  });
  return data.request as TechnicalSupportRequest;
}

export async function listMyTechnicalSupportRequests(): Promise<TechnicalSupportRequest[]> {
  const data = await callTechnicalSupport({ action: 'list_my_requests' });
  return Array.isArray(data.requests) ? data.requests : [];
}

export async function listOwnerTechnicalSupportRequests(): Promise<TechnicalSupportRequest[]> {
  const data = await callTechnicalSupport({ action: 'owner_list_requests' });
  return Array.isArray(data.requests) ? data.requests : [];
}

export async function setTechnicalSupportRequestStatus(
  requestId: string,
  status: TechnicalSupportStatus,
): Promise<TechnicalSupportRequest> {
  const data = await callTechnicalSupport({ action: 'owner_set_status', requestId, status });
  return data.request as TechnicalSupportRequest;
}

export async function getTechnicalSupportAttachment(
  requestId: string,
  ownerMode: boolean,
): Promise<TechnicalSupportAttachment> {
  const data = await callTechnicalSupport({ action: 'get_attachment', requestId, ownerMode });
  return data.attachment as TechnicalSupportAttachment;
}
