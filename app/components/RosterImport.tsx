import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as XLSX from 'xlsx';
import {
  doc,
  getDoc,
  writeBatch,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

import { db } from '../firebaseConfig';
import {
  RosterType,
  ShiftType,
  classifyShift,
  getPeriodForDate,
  getShiftLabel,
  getShiftTime,
  normalizeEmployeeId,
  toIsoDate,
} from '../useRoster';
import { colors, radius, spacing, typography } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  user?: any;
};

type ParsedRosterRow = {
  rosterType: RosterType;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  date: string;
  weekday?: string;
  hijriDay?: string;
  shiftCode: string;
  shiftType: ShiftType;
  shiftLabel: string;
  startTime: string | null;
  endTime: string | null;
  period: number;
  year: number;
  sourceFile: string;
};

type EmployeeRosterDoc = {
  rosterType: RosterType;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  employeeNameKey: string;
  period: number;
  year: number;
  startDate: string;
  endDate: string;
  sourceFile: string;
  rosterHash: string;
  shifts: Record<
    string,
    {
      code: string;
      codeKey: string;
      type: ShiftType;
      label: string;
      startTime: string | null;
      endTime: string | null;
      rosterType: RosterType;
      period: number;
      year: number;
    }
  >;
};

type CoverageSummary = {
  date: string;
  rosterType: RosterType;
  ccDay: number;
  ccNight: number;
  gcDay: number;
  gcNight: number;
  erDay: number;
  erNight: number;
  vacation: number;
  off: number;
  totalRows: number;
  sourceFile: string;
  summaryHash: string;
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export default function RosterImport({ visible, onClose, user }: Props) {
  const [loading, setLoading] = useState(false);
  const [lastMessage, setLastMessage] = useState('');

  async function pickAndImport() {
    try {
      setLoading(true);
      setLastMessage('');

      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
      });

      if (result.canceled) return;

      const file = result.assets[0];
      const rosterType = detectRosterType(file.name);

      if (!rosterType) {
        Alert.alert('Invalid file name', 'File name must contain admin, cc, gc, or ambulatory.');
        return;
      }

      const limitCheck = await checkDailyUploadLimit(rosterType);
      if (!limitCheck.allowed) {
        Alert.alert('Upload limit reached', `${rosterType.toUpperCase()} roster can be uploaded once every 3 hours.`);
        return;
      }

      const base64 = await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      const workbook = XLSX.read(base64, { type: 'base64' });
      const parsedRows = parseWorkbook(workbook, rosterType, file.name);

      if (parsedRows.length === 0) {
        Alert.alert('No roster data found', 'No valid employee rows were found.');
        return;
      }

      const period = parsedRows[0].period;
      const year = parsedRows[0].year;
      const uploadKey = `${rosterType}_${year}_p${period}`;

      const employeeResult = await saveEmployeeRosters(parsedRows, uploadKey);
      const coverageResult = await saveCoverageSummaries(parsedRows, rosterType, file.name);
      const onCallRows = rosterType === 'admin' ? parseOnCallDaily(workbook, file.name) : [];
      const onCallResult = rosterType === 'admin' ? await saveOnCallDaily(onCallRows) : { total: 0, written: 0, skipped: 0 };

      await incrementDailyUploadCount(rosterType, file.name, limitCheck.count + 1);

      await setDoc(
        doc(db, 'rosterUploads', uploadKey),
        {
          uploadKey,
          rosterType,
          period,
          year,
          sourceFile: file.name,
          uploadedBy: getUploadUserName(user),
          uploadedByEmployeeId: getUploadUserId(user),
          rowsCount: parsedRows.length,
          employeesCount: employeeResult.total,
          employeeDocsWritten: employeeResult.written,
          employeeDocsSkipped: employeeResult.skipped,
          coverageDocsWritten: coverageResult.written,
          coverageDocsSkipped: coverageResult.skipped,
          onCallDocsWritten: onCallResult.written,
          onCallDocsSkipped: onCallResult.skipped,
          uploadNumberToday: limitCheck.count + 1,
          uploadedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await setDoc(
        doc(db, 'rosterUploads', rosterType),
        {
          latestUploadKey: uploadKey,
          rosterType,
          period,
          year,
          sourceFile: file.name,
          uploadedBy: getUploadUserName(user),
          uploadedByEmployeeId: getUploadUserId(user),
          rowsCount: parsedRows.length,
          employeesCount: employeeResult.total,
          employeeDocsWritten: employeeResult.written,
          employeeDocsSkipped: employeeResult.skipped,
          coverageDocsWritten: coverageResult.written,
          coverageDocsSkipped: coverageResult.skipped,
          onCallDocsWritten: onCallResult.written,
          onCallDocsSkipped: onCallResult.skipped,
          uploadNumberToday: limitCheck.count + 1,
          uploadedAt: serverTimestamp(),
        },
        { merge: true }
      );

      const msg = `${employeeResult.written} updated, ${employeeResult.skipped} unchanged. Coverage ${coverageResult.written} updated. On-call ${onCallResult.written} updated.`;
      setLastMessage(msg);
      Alert.alert('Roster uploaded', msg);
    } catch (error: any) {
      console.log('Roster import error:', error);
      Alert.alert('Import failed', error?.message || 'Could not import roster.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={s.overlay}>
        <View style={s.modal}>
          <View style={s.header}>
            <View>
              <Text style={s.title}>Roster Uploads</Text>
              <Text style={s.subTitle}>Admin  CC  GC  Ambulatory</Text>
            </View>

            <TouchableOpacity onPress={onClose} style={s.closeButton}>
              <Text style={s.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={s.infoBox}>
              <Text style={s.infoTitle}>Smart Lightweight Upload</Text>
              <Text style={s.infoText}>
                File name must include Admin, CC, GC, or Ambulatory. Dates are read from inside the Excel file. Upload replaces the same area and period, while unchanged employee rosters are skipped.
              </Text>
            </View>

            <View style={s.rulesBox}>
              <Text style={s.rule}> Empty cell = Off</Text>
              <Text style={s.rule}> D / D1 / D2 = Day Shift</Text>
              <Text style={s.rule}> N / N1 / N2 = Night Shift</Text>
              <Text style={s.rule}> D40+ / N40+ = ER</Text>
              <Text style={s.rule}> DS/AD/PD/NS/AN/PN = Supervisor shifts</Text>
              <Text style={s.rule}> Admin-On Call row 11 is saved for Dashboard On-Call</Text>
              <Text style={s.rule}> 9 / 9B = Admin Day</Text>
              <Text style={s.rule}> V / EF / EA / ND / FD = Vacation</Text>
              <Text style={s.rule}> Spaces and letter case are ignored during comparison</Text>
            </View>

            {!!lastMessage && (
              <View style={s.successBox}>
                <Text style={s.successText}>{lastMessage}</Text>
              </View>
            )}

            <TouchableOpacity
              style={[s.uploadButton, loading && { opacity: 0.7 }]}
              onPress={pickAndImport}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={s.uploadText}>Upload Roster Excel</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={s.cancelButton} onPress={onClose}>
              <Text style={s.cancelText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function todayIso() {
  return toIsoDate(new Date());
}

async function checkDailyUploadLimit(rosterType: RosterType) {
  const id = `${todayIso()}_${rosterType}`;
  const ref = doc(db, 'rosterUploadDailyLimits', id);
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : {};
  const lastUploadAt: any = data?.lastUploadAt || null;

  if (!lastUploadAt) return { allowed: true, count: Number(data?.count || 0) };

  const lastDate =
    typeof lastUploadAt?.toDate === 'function'
      ? lastUploadAt.toDate()
      : typeof lastUploadAt?.seconds === 'number'
        ? new Date(lastUploadAt.seconds * 1000)
        : new Date(lastUploadAt);

  const threeHours = 3 * 60 * 60 * 1000;
  const allowed = Number.isNaN(lastDate.getTime()) ? true : Date.now() - lastDate.getTime() >= threeHours;

  return { allowed, count: Number(data?.count || 0) };
}

async function incrementDailyUploadCount(rosterType: RosterType, sourceFile: string, count: number) {
  const id = `${todayIso()}_${rosterType}`;
  await setDoc(
    doc(db, 'rosterUploadDailyLimits', id),
    {
      date: todayIso(),
      rosterType,
      count,
      sourceFile,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

function detectRosterType(fileName: string): RosterType | null {
  const name = String(fileName || '').toLowerCase();

  if (name.includes('ambulatory')) return 'ambulatory';
  if (name.includes('admin')) return 'admin';
  if (name.includes('cc')) return 'cc';
  if (name.includes('gc')) return 'gc';

  return null;
}

function normalizeText(value: any) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeShiftCode(value: any) {
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function stableStringify(value: any): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function makeRosterHash(docData: Omit<EmployeeRosterDoc, 'rosterHash'>) {
  const compactShifts: Record<string, any> = {};

  Object.keys(docData.shifts).sort().forEach((date) => {
    const s = docData.shifts[date];
    compactShifts[date] = {
      codeKey: s.codeKey,
      type: s.type,
      startTime: s.startTime || '',
      endTime: s.endTime || '',
    };
  });

  return stableStringify({
    rosterType: docData.rosterType,
    employeeIdNormalized: docData.employeeIdNormalized,
    employeeNameKey: docData.employeeNameKey,
    period: docData.period,
    year: docData.year,
    startDate: docData.startDate,
    endDate: docData.endDate,
    shifts: compactShifts,
  });
}

function makeSummaryHash(summary: Omit<CoverageSummary, 'summaryHash'>) {
  return stableStringify({
    date: summary.date,
    rosterType: summary.rosterType,
    ccDay: summary.ccDay,
    ccNight: summary.ccNight,
    gcDay: summary.gcDay,
    gcNight: summary.gcNight,
    erDay: summary.erDay,
    erNight: summary.erNight,
    vacation: summary.vacation,
    off: summary.off,
    totalRows: summary.totalRows,
  });
}

function parseWorkbook(
  workbook: XLSX.WorkBook,
  rosterType: RosterType,
  sourceFile: string
): ParsedRosterRow[] {
  const rows: ParsedRosterRow[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: true,
    });

    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, 'WEEKDAYS');
    const hijriRowIndex = findRowIndex(matrix, 'HIJRAH');
    const gregorianRowIndex = findRowIndex(matrix, 'GREGORIAN');

    if (!periodStartDate || weekdayRowIndex < 0 || gregorianRowIndex < 0) return;

    const dateColumns = ensureSixWeekDateColumns(matrix, getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex));
    if (dateColumns.length === 0) return;

    for (let r = gregorianRowIndex + 1; r < matrix.length; r++) {
      const firstCell = String(matrix[r]?.[0] || '').trim();
      const employee = parseEmployeeCell(firstCell);

      if (!employee.employeeIdNormalized) continue;

      dateColumns.forEach((col, index) => {
        const currentDate = new Date(periodStartDate);
        currentDate.setDate(periodStartDate.getDate() + index);

        const date = toIsoDate(currentDate);
        const shiftCode = normalizeShiftCode(matrix[r]?.[col] || '');
        const shiftType = classifyShift(shiftCode);
        const time = getShiftTime(shiftCode);
        const periodInfo = getPeriodForDate(date);

        rows.push({
          rosterType,
          employeeId: employee.employeeId,
          employeeIdNormalized: employee.employeeIdNormalized,
          employeeName: employee.employeeName,
          date,
          weekday: String(matrix[weekdayRowIndex]?.[col] || '').trim(),
          hijriDay: hijriRowIndex >= 0 ? String(matrix[hijriRowIndex]?.[col] || '').trim() : '',
          shiftCode,
          shiftType,
          shiftLabel: getShiftLabel(shiftCode, rosterType),
          startTime: time.startTime,
          endTime: time.endTime,
          period: periodInfo.period,
          year: periodInfo.year,
          sourceFile,
        });
      });
    }
  });

  return rows;
}

async function saveEmployeeRosters(rows: ParsedRosterRow[], uploadKey: string) {
  const grouped: Record<string, Omit<EmployeeRosterDoc, 'rosterHash'>> = {};

  rows.forEach((row) => {
    const docId = `${row.rosterType}_${row.employeeIdNormalized}_${row.year}_p${row.period}`;

    if (!grouped[docId]) {
      grouped[docId] = {
        rosterType: row.rosterType,
        employeeId: row.employeeId,
        employeeIdNormalized: row.employeeIdNormalized,
        employeeName: row.employeeName,
        employeeNameKey: normalizeText(row.employeeName),
        period: row.period,
        year: row.year,
        startDate: row.date,
        endDate: row.date,
        sourceFile: row.sourceFile,
        shifts: {},
      };
    }

    if (row.date < grouped[docId].startDate) grouped[docId].startDate = row.date;
    if (row.date > grouped[docId].endDate) grouped[docId].endDate = row.date;

    const codeKey = normalizeShiftCode(row.shiftCode);

    grouped[docId].shifts[row.date] = {
      code: row.shiftCode,
      codeKey,
      type: row.shiftType,
      label: row.shiftLabel,
      startTime: row.startTime,
      endTime: row.endTime,
      rosterType: row.rosterType,
      period: row.period,
      year: row.year,
    };
  });

  const entries = Object.entries(grouped).map(([docId, data]) => {
    const rosterHash = makeRosterHash(data);
    return [docId, { ...data, rosterHash }] as const;
  });

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;

  for (const [docId, data] of entries) {
    const ref = doc(db, 'employeeRosters', docId);
    const existing = await getDoc(ref);
    const oldHash = existing.exists() ? String(existing.data().rosterHash || '') : '';

    if (oldHash === data.rosterHash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...data,
        uploadKey,
        uploadedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  return { total: entries.length, written, skipped };
}


function isRosterDayCountCode(code: any) {
  return /^D\d*$/.test(normalizeShiftCode(code));
}

function isRosterNightCountCode(code: any) {
  return /^N\d*$/.test(normalizeShiftCode(code));
}

function getRosterCodeNumber(code: any) {
  const value = normalizeShiftCode(code);
  const match = value.match(/^[DN](\d+)$/);
  if (!match) return value === 'D' || value === 'N' ? 0 : -1;
  return Number(match[1]);
}

function isRosterErCode(code: any) {
  const value = normalizeShiftCode(code);
  if (!/^[DN]\d+$/.test(value)) return false;
  return getRosterCodeNumber(value) >= 40;
}

function getUploadUserName(user: any) {
  return String(user?.fullName || user?.employeeName || user?.name || user?.email || user?.employeeId || 'Operation Team').trim();
}

function getUploadUserId(user: any) {
  return String(user?.employeeId || user?.id || user?.email || '').trim();
}
async function saveCoverageSummaries(rows: ParsedRosterRow[], rosterType: RosterType, sourceFile: string) {
  const grouped: Record<string, Omit<CoverageSummary, 'summaryHash'>> = {};

  rows.forEach((row) => {
    if (!grouped[row.date]) {
      grouped[row.date] = {
        date: row.date,
        rosterType,
        ccDay: 0,
        ccNight: 0,
        gcDay: 0,
        gcNight: 0,
        erDay: 0,
        erNight: 0,
        vacation: 0,
        off: 0,
        totalRows: 0,
        sourceFile,
      };
    }

    grouped[row.date].totalRows++;

    const code = normalizeShiftCode(row.shiftCode);

    if (!code) {
      grouped[row.date].off++;
      return;
    }

    if (['V', 'EF', 'EA', 'ND', 'FD'].includes(code)) {
      grouped[row.date].vacation++;
      return;
    }

    const match = code.match(/^([DN])(\d+)$/);
    const isER = !!match && Number(match[2]) >= 40;
    const isDay = code === 'D' || /^D\d+$/i.test(code);
    const isNight = code === 'N' || /^N\d+$/i.test(code);

    if (isER && isDay) grouped[row.date].erDay++;
    if (isER && isNight) grouped[row.date].erNight++;

    if (!isER && rosterType === 'cc' && isDay) grouped[row.date].ccDay++;
    if (!isER && rosterType === 'cc' && isNight) grouped[row.date].ccNight++;

    if (!isER && rosterType === 'gc' && isDay) grouped[row.date].gcDay++;
    if (!isER && rosterType === 'gc' && isNight) grouped[row.date].gcNight++;
  });

  const entries = Object.values(grouped).map((summary) => ({
    ...summary,
    summaryHash: makeSummaryHash(summary),
  }));

  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;

  for (const summary of entries) {
    const ref = doc(db, 'rosterDailyCoverage', `${summary.date}_${rosterType}`);
    const existing = await getDoc(ref);
    const oldHash = existing.exists() ? String(existing.data().summaryHash || '') : '';

    if (oldHash === summary.summaryHash) {
      skipped++;
      continue;
    }

    batch.set(
      ref,
      {
        ...summary,
        uploadedAt: serverTimestamp(),
      },
      { merge: false }
    );

    written++;
    pending++;

    if (pending >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  return { total: entries.length, written, skipped };
}



type ParsedOnCallDay = {
  date: string;
  onCallName: string;
  period: number;
  year: number;
  sourceFile: string;
  hash: string;
};

function parseOnCallDaily(workbook: XLSX.WorkBook, sourceFile: string): ParsedOnCallDay[] {
  const rows: ParsedOnCallDay[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
    const periodStartDate = extractPeriodStartDate(matrix);
    const weekdayRowIndex = findRowIndex(matrix, 'WEEKDAYS');
    const gregorianRowIndex = findRowIndex(matrix, 'GREGORIAN');
    if (!periodStartDate || weekdayRowIndex < 0 || gregorianRowIndex < 0) return;

    const dateColumns = ensureSixWeekDateColumns(matrix, getDateColumns(matrix, gregorianRowIndex, weekdayRowIndex));
    if (!dateColumns.length) return;

    // On-call is not supervisor shift. It is stored in the Admin-On Call sheet row 11 only.
    // Excel row 11 = zero-based index 10. If the row is shifted in another template,
    // use the row immediately below the "On Call" label row.
    const labelRowIndex = matrix.findIndex((row) =>
      row.some((cell) => String(cell || '').trim().toLowerCase() === 'on call')
    );
    const onCallRowIndex = matrix[10]?.some((cell) => String(cell || '').trim()) ? 10 : labelRowIndex + 1;
    if (onCallRowIndex < 0 || onCallRowIndex >= matrix.length) return;

    let lastName = '';
    dateColumns.forEach((col, index) => {
      const raw = String(matrix[onCallRowIndex]?.[col] || '').trim();
      if (raw) lastName = raw;

      const currentDate = new Date(periodStartDate);
      currentDate.setDate(periodStartDate.getDate() + index);
      const date = toIsoDate(currentDate);
      const periodInfo = getPeriodForDate(date);
      const onCallName = lastName || '';
      const hash = stableStringify({ date, onCallName: normalizeText(onCallName), sourceFile, row: 11 });
      rows.push({ date, onCallName, period: periodInfo.period, year: periodInfo.year, sourceFile, hash });
    });
  });

  return rows;
}

async function saveOnCallDaily(rows: ParsedOnCallDay[]) {
  let batch = writeBatch(db);
  let pending = 0;
  let written = 0;
  let skipped = 0;

  for (const row of rows) {
    const ref = doc(db, 'onCallDaily', row.date);
    const existing = await getDoc(ref);
    const oldHash = existing.exists() ? String(existing.data().hash || '') : '';
    if (oldHash === row.hash) { skipped++; continue; }

    batch.set(ref, {
      ...row,
      updatedAt: serverTimestamp(),
    }, { merge: false });
    written++;
    pending++;
    if (pending >= 400) { await batch.commit(); batch = writeBatch(db); pending = 0; }
  }
  if (pending > 0) await batch.commit();
  return { total: rows.length, written, skipped };
}

function findRowIndex(matrix: any[][], keyword: string): number {
  return matrix.findIndex((row) =>
    row.some((cell) => String(cell || '').trim().toUpperCase() === keyword)
  );
}

function getDateColumns(matrix: any[][], gregorianRowIndex: number, weekdayRowIndex: number): number[] { const gregorianRow = matrix[gregorianRowIndex] || []; const weekdayRow = matrix[weekdayRowIndex] || []; let startCol = -1; for (let c = 1; c < gregorianRow.length; c++) { const dayNumber = Number(String(gregorianRow[c] || "").trim()); const weekday = String(weekdayRow[c] || "").trim(); if (dayNumber >= 1 && dayNumber <= 31 && weekday.length <= 3) { startCol = c; break; } } if (startCol < 0) return []; return Array.from({ length: 42 }, (_, i) => startCol + i); }

function parseEmployeeCell(cell: string) {
  const text = String(cell || '').trim();
  const match = text.match(/\((\d+)\)/);
  const employeeId = match ? match[1] : '';
  const employeeIdNormalized = normalizeEmployeeId(employeeId);

  const employeeName = text
    .replace(/\(\d+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    employeeName,
    employeeId,
    employeeIdNormalized,
  };
}

function extractPeriodStartDate(matrix: any[][]): Date | null {
  const joined = matrix
    .slice(0, 12)
    .flat()
    .map((x) => String(x || ''))
    .join(' ');

  const yearMatch = joined.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  if (!year) return null;

  const monthMatch = joined.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)/i
  );

  if (!monthMatch) return null;

  const monthText = monthMatch[1].toLowerCase();
  const month = MONTHS[monthText];
  if (month === undefined) return null;

  const afterMonth = joined.slice(joined.toLowerCase().indexOf(monthText));
  const dayMatch = afterMonth.match(/\b(\d{1,2})(st|nd|rd|th)?\b/i);
  const day = dayMatch ? Number(dayMatch[1]) : null;
  if (!day) return null;

  return new Date(year, month, day);
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(6,27,53,0.42)',
    justifyContent: 'center',
    padding: 16,
  },
  modal: {
    maxHeight: '90%',
    backgroundColor: colors.cream,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.h2,
    color: colors.text,
  },
  subTitle: {
    ...typography.caption,
    color: colors.mutedText,
    marginTop: 4,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 18,
    backgroundColor: colors.coralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: colors.coral,
    fontSize: 26,
    lineHeight: 28,
    fontWeight: '900',
  },
  infoBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  infoTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: 6,
  },
  infoText: {
    ...typography.caption,
    color: colors.mutedText,
    lineHeight: 19,
  },
  rulesBox: {
    backgroundColor: colors.blueSoft,
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 22,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  rule: {
    ...typography.caption,
    color: colors.text,
    marginBottom: 5,
  },
  successBox: {
    backgroundColor: colors.sageSoft,
    borderColor: colors.lightBorder,
    borderWidth: 1,
    borderRadius: 22,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  successText: {
    ...typography.caption,
    color: colors.sage,
    fontWeight: '800',
  },
  uploadButton: {
    backgroundColor: colors.navy,
    borderRadius: 22,
    padding: 16,
    alignItems: 'center',
    marginBottom: 10,
  },
  uploadText: {
    ...typography.h4,
    color: '#FFFFFF',
  },
  cancelButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  cancelText: {
    ...typography.h4,
    color: colors.mutedText,
  },
});
function ensureSixWeekDateColumns(matrix: any[][], columns: number[]) {
  const clean = [...new Set(columns)].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (clean.length >= 42) return clean.slice(0, 42);
  const result = [...clean];
  while (result.length < 42 && result.length > 0) {
    result.push(result[result.length - 1] + 1);
  }
  return result;
}


