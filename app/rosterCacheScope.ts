export type RosterUploadScopeValue = {
  uploadKey?: string;
  docId?: string;
  uploadedAtMs?: number;
} | null;

export function buildRosterCacheScope(
  rosterTypes: readonly string[],
  uploads: Record<string, RosterUploadScopeValue>,
) {
  return rosterTypes
    .map((rosterType) => {
      const upload = uploads[rosterType];
      if (!upload) return `${rosterType}:none`;
      return `${upload.uploadKey || upload.docId}:${upload.uploadedAtMs || 0}`;
    })
    .join('|');
}
