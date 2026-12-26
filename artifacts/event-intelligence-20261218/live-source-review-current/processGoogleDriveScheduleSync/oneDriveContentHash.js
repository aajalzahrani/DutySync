const crypto = require('crypto');
const XLSX = require('xlsx');

function normalizeBase64(value) {
  if (Buffer.isBuffer(value)) return value.toString('base64');
  let content = String(value || '').trim();
  if (!content) return '';
  const commaIndex = content.indexOf(',');
  if (content.startsWith('data:') && commaIndex >= 0) content = content.slice(commaIndex + 1);
  return content.replace(/\s/g, '');
}

function normalizeCellValue(value) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  return value;
}

function buildWorkbookSemanticPayload(workbook) {
  const sheets = workbook.SheetNames.map((sheetName, sheetIndex) => {
    const sheet = workbook.Sheets[sheetName] || {};
    const cells = Object.keys(sheet)
      .filter((address) => {
        if (address.startsWith('!')) return false;
        const cell = sheet[address];
        return cell && (cell.v !== undefined || cell.f !== undefined);
      })
      .sort()
      .map((address) => {
        const cell = sheet[address] || {};
        return [
          address,
          String(cell.t || ''),
          normalizeCellValue(cell.v),
          cell.f === undefined ? null : String(cell.f),
          cell.w === undefined ? null : String(cell.w),
        ];
      });
    const merges = Array.isArray(sheet['!merges'])
      ? sheet['!merges'].map((range) => XLSX.utils.encode_range(range)).sort()
      : [];

    return {
      index: sheetIndex,
      name: sheetName,
      ref: String(sheet['!ref'] || ''),
      cells,
      merges,
    };
  });
  return {
    date1904: workbook?.Workbook?.WBProps?.date1904 === true,
    sheets,
  };
}

function workbookSemanticPayload(fileContentBase64) {
  const base64 = normalizeBase64(fileContentBase64);
  if (!base64) return null;

  const workbook = XLSX.read(Buffer.from(base64, 'base64'), {
    type: 'buffer',
    cellDates: false,
    cellNF: false,
    cellStyles: false,
  });
  return buildWorkbookSemanticPayload(workbook);
}

function hashWorkbookModelSemanticContent(workbook) {
  return crypto.createHash('sha256').update(JSON.stringify(buildWorkbookSemanticPayload(workbook))).digest('hex');
}

function hashWorkbookSemanticContent(fileContentBase64) {
  const payload = workbookSemanticPayload(fileContentBase64);
  if (!payload) return '';
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function decideOneDriveQueueImport({ forceSync, matchesProcessed }) {
  const forced = forceSync === true;
  const unchanged = matchesProcessed === true;
  return {
    forceSync: forced,
    matchesProcessed: unchanged,
    shouldImport: forced || !unchanged,
    reason: forced ? 'forced' : unchanged ? 'unchanged_content' : 'changed_content',
  };
}

function shouldPersistOneDriveContentBaselineForSkip(reason) {
  const cleanReason = String(reason || '').trim().toLowerCase();
  return cleanReason === 'unchanged' || cleanReason === 'force_unchanged';
}

function buildOneDriveContentBaselinePatch(rosterType, contentHash) {
  const cleanRosterType = String(rosterType || '').trim().toLowerCase();
  const cleanContentHash = String(contentHash || '').trim();
  if (!cleanRosterType || !cleanContentHash) return {};
  return {
    lastContentHash: cleanContentHash,
    lastContentHashByRosterType: {
      [cleanRosterType]: cleanContentHash,
    },
  };
}

async function findActiveOneDriveQueueMatch({
  fileHash,
  contentHash,
  rosterType,
  lookupActiveMatch,
}) {
  const cleanFileHash = String(fileHash || '').trim();
  const cleanContentHash = String(contentHash || '').trim();
  const cleanRosterType = String(rosterType || '').trim().toLowerCase();
  if (!cleanRosterType || typeof lookupActiveMatch !== 'function') return null;

  const lookups = [
    ...(cleanContentHash ? [{ hashField: 'contentHash', hashValue: cleanContentHash }] : []),
    ...(cleanFileHash ? [{ hashField: 'fileHash', hashValue: cleanFileHash }] : []),
  ];

  for (const lookup of lookups) {
    for (const status of ['queued', 'importing']) {
      const match = await lookupActiveMatch({
        ...lookup,
        rosterType: cleanRosterType,
        status,
        limit: 1,
      });
      if (match) return match;
    }
  }
  return null;
}

module.exports = {
  buildOneDriveContentBaselinePatch,
  buildWorkbookSemanticPayload,
  decideOneDriveQueueImport,
  findActiveOneDriveQueueMatch,
  hashWorkbookSemanticContent,
  hashWorkbookModelSemanticContent,
  shouldPersistOneDriveContentBaselineForSkip,
  workbookSemanticPayload,
};
