export type TechnicalSupportStatus = 'in_process' | 'solved';

export type TechnicalSupportRequest = {
  id: string;
  requesterEmployeeId: string;
  requesterName: string;
  title: string;
  description: string;
  status: TechnicalSupportStatus;
  statusLabel: string;
  hasAttachment: boolean;
  attachmentName: string;
  attachmentContentType: string;
  attachmentByteSize: number;
  createdAtMs: number;
  updatedAtMs: number;
  solvedAtMs: number;
};

export type TechnicalSupportPickedImage = {
  uri: string;
  fileName: string;
  contentType: 'image/jpeg' | 'image/png';
  byteSize: number;
  fileContentBase64: string;
};

export type TechnicalSupportAttachment = {
  fileName: string;
  contentType: string;
  byteSize: number;
  base64: string;
};
