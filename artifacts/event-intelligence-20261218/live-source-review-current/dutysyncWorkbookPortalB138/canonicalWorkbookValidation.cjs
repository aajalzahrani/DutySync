'use strict';

function createCanonicalWorkbookValidation({ xlsx, classify, roster, staff, personnel, periodDates, hashWorkbook, maxWorkbookBytes }) {
  return async function validateWorkbook(scope, workbook) {
    const base64 = workbook?.fileContentBase64;
    if (typeof base64 !== 'string' || !base64 || base64.length > Math.ceil(maxWorkbookBytes / 3) * 4) {
      return { ...scope, valid:false };
    }
    try {
      const bytes = Buffer.from(base64,'base64');
      if (!bytes.length || bytes.length > maxWorkbookBytes || bytes.toString('base64') !== base64 ||
          classify({fileName:workbook.fileName}).rosterType !== scope.type) return {...scope,valid:false};
      if (scope.type === 'staff_data') {
        if (!staff.parseStaffRows(workbook.fileName,base64).records.length) return {...scope,valid:false};
      } else if (scope.type === 'personnel_file') {
        if (!personnel.scanPersonnelWorkbookFromBuffer(bytes,workbook.fileName).validRows) return {...scope,valid:false};
      } else {
        const parsed = xlsx.read(bytes,{type:'buffer'});
        const inferred = roster.inferRosterTypeFromWorkbook(parsed);
        if (inferred && inferred !== scope.type) return {...scope,valid:false};
        const rows = roster.parseWorkbook(parsed,scope.type,workbook.fileName);
        if (!rows.length || rows.some(row => row.period !== scope.period || row.year !== scope.year)) return {...scope,valid:false};
        const dates = [...new Set(rows.map(row=>String(row.date || '').trim()))].sort();
        periodDates(dates,{period:scope.period,year:scope.year,requireMetadata:true});
      }
      const contentHash = hashWorkbook(base64);
      return {...scope,valid:/^[0-9a-f]{64}$/.test(contentHash),contentHash};
    } catch (_) {
      return {...scope,valid:false};
    }
  };
}
module.exports = { createCanonicalWorkbookValidation };

