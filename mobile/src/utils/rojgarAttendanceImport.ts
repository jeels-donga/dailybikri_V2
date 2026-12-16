import type { RojgarAttendanceStatus } from './rojgarAutomation';

export const ROJGAR_ATTENDANCE_IMPORT_HEADERS = [
  'Employee Code',
  'Worker Name',
  'Attendance Status',
  'Date',
  'In Time',
  'Out Time',
];

const STATUS_ALIASES: Record<RojgarAttendanceStatus, string[]> = {
  PRESENT: ['P', 'PRESENT', 'FULLDAY', 'FULL DAY', 'PRESENT FULL DAY', '1', 'YES', 'Y'],
  HALF_DAY: ['H', 'HD', 'HALF', 'HALF DAY', 'HALFDAY', 'HALF_DAY', '1/2', '0.5'],
  ABSENT: ['A', 'ABSENT', '0', 'NO', 'N'],
  LEAVE: ['L', 'LEAVE', 'PAID LEAVE', 'PL'],
};

const HEADER_ALIASES = {
  employeeCode: ['employee code', 'emp code', 'empcode', 'code', 'employee id', 'worker code'],
  workerName: ['worker name', 'employee name', 'name', 'worker', 'karigar name', 'karigar'],
  status: ['attendance status', 'status', 'attendance', 'present absent', 'p a', 'att'],
  date: ['attendance date', 'date', 'date key', 'day'],
  inTime: ['in time', 'intime', 'in', 'time in', 'check in', 'checkin', 'punch in', 'punchin'],
  outTime: ['out time', 'outtime', 'out', 'time out', 'check out', 'checkout', 'punch out', 'punchout'],
};

function canonicalKey(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Converts P / Present / A / ½ / L (etc.) into a Rojgar attendance status. */
const SYMBOL_STATUSES: Record<string, RojgarAttendanceStatus> = {
  '½': 'HALF_DAY',
  '✓': 'PRESENT',
  '✔': 'PRESENT',
  '✗': 'ABSENT',
  '✕': 'ABSENT',
};

export function normalizeRojgarImportStatus(value: unknown): RojgarAttendanceStatus | null {
  const raw = String(value ?? '').trim();
  if (SYMBOL_STATUSES[raw]) return SYMBOL_STATUSES[raw];
  const token = canonicalKey(value).toUpperCase();
  if (!token) return null;
  for (const [status, aliases] of Object.entries(STATUS_ALIASES) as [
    RojgarAttendanceStatus,
    string[],
  ][]) {
    if (aliases.some((alias) => canonicalKey(alias).toUpperCase() === token)) {
      return status;
    }
  }
  return null;
}

const SHORT_STATUS_CODES: Record<string, string> = { PRESENT: 'P', ABSENT: 'A', HALF_DAY: 'HD', LEAVE: 'L' };

/** Converts a Rojgar attendance status into its sheet code: P / A / HD / L. */
export function toRojgarAttendanceSheetCode(status: unknown): string {
  const key = String(status ?? '').trim().toUpperCase();
  return SHORT_STATUS_CODES[key] || String(status ?? '');
}

function pickRowKey(rowKeys: string[], aliases: string[]): string {
  const wanted = aliases.map(canonicalKey);
  return rowKeys.find((key) => wanted.includes(canonicalKey(key))) || '';
}

function excelSerialToDateKey(serial: number): string {
  if (!Number.isFinite(serial) || serial < 1 || serial > 100000) return '';
  const dt = new Date(Math.round((Math.floor(serial) - 25569) * 86400000));
  if (Number.isNaN(dt.getTime())) return '';
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Normalizes an ISO date, dd/mm/yyyy, dd-mm-yyyy, Date cell, or Excel serial into YYYY-MM-DD. */
export function normalizeRojgarImportDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof value === 'number') {
    return excelSerialToDateKey(value);
  }
  const raw = String(value).trim();
  if (!raw) return '';
  const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  const dayFirstMatch = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dayFirstMatch) {
    const [, day, month, year] = dayFirstMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return normalizeRojgarImportDate(parsed);
  }
  return '';
}

function padTimePart(value: number): string {
  return String(value).padStart(2, '0');
}

function formatImportTimeValue(hours: number, minutes: number): string {
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '';
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return '';
  return `${padTimePart(hours)}:${padTimePart(minutes)}`;
}

/**
 * Normalizes a spreadsheet time cell into 24-hour HH:MM.
 * Accepts 9:00, 09:00:00, 5.25 (HH.MM), 5:25 PM, a Date cell, or an Excel
 * time serial (fraction of a day such as 0.375 = 09:00).
 */
export function normalizeRojgarImportTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return formatImportTimeValue(value.getHours(), value.getMinutes());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 0 && value < 1) {
      const totalMinutes = Math.round(value * 24 * 60) % (24 * 60);
      return formatImportTimeValue(Math.floor(totalMinutes / 60), totalMinutes % 60);
    }
  }

  const raw = String(value).trim().replace(/^'+/, '').trim();
  if (!raw) return '';

  // Excel time serial exported as a decimal string.
  if (/^0?\.\d+$/.test(raw)) {
    const fraction = Number(raw);
    if (fraction >= 0 && fraction < 1) {
      const totalMinutes = Math.round(fraction * 24 * 60) % (24 * 60);
      return formatImportTimeValue(Math.floor(totalMinutes / 60), totalMinutes % 60);
    }
  }

  const match = raw.match(
    /^(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?(?:\s*:\s*(\d{1,2}))?\s*(am|pm)?$/i
  );
  if (match) {
    let hours = Number(match[1]);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const meridiem = String(match[4] || '').toLowerCase();
    if (minutes > 59 || seconds > 59) return '';
    if (meridiem) {
      if (hours < 1 || hours > 12) return '';
      if (meridiem === 'pm' && hours < 12) hours += 12;
      if (meridiem === 'am' && hours === 12) hours = 0;
    }
    return formatImportTimeValue(hours, minutes);
  }

  const parsed = new Date(`1970-01-01T${raw}`);
  if (!Number.isNaN(parsed.getTime())) {
    return formatImportTimeValue(parsed.getHours(), parsed.getMinutes());
  }
  return '';
}

/**
 * In an In/Out pair, a small Out time that is not after In is usually an
 * evening time written without PM (e.g. 09:00 -> 5:25 means 17:25).
 */
function inferImportOutTime(inTime: string, outTime: string): string {
  if (!inTime || !outTime || outTime > inTime) return outTime;
  const inHours = Number(inTime.slice(0, 2));
  const outHours = Number(outTime.slice(0, 2));
  if (inHours >= 12 || outHours >= 12 || outHours === 0) return outTime;
  return `${padTimePart(outHours + 12)}:${outTime.slice(3)}`;
}

export interface ParsedRojgarAttendanceImportRow {
  line: number;
  employeeCode: string;
  workerName: string;
  status: RojgarAttendanceStatus;
  dateKey: string;
  inTime: string;
  outTime: string;
}

export interface RojgarAttendanceSheetWorker {
  id?: string;
  _id?: string;
  name?: string;
  employeeCode?: string;
  status?: string;
  noAttendanceCheck?: boolean;
  joiningDate?: string;
  joiningDateKey?: string;
}

export interface RojgarAttendanceSheetEntry {
  workerId?: string;
  dateKey?: string;
  date?: string;
  entryKind?: string;
  attendanceStatus?: string;
  inTime?: string;
  outTime?: string;
}

/**
 * Builds a fillable From–To attendance sheet template: one row per active
 * worker per date, prefilled with any already-saved status and In/Out times.
 * Blank status cells are ignored on import, so unfilled days stay unchanged.
 */
export function buildRojgarAttendanceSheetRows({
  workers = [],
  entries = [],
  startDateKey = '',
  endDateKey = '',
}: {
  workers?: RojgarAttendanceSheetWorker[];
  entries?: RojgarAttendanceSheetEntry[];
  startDateKey?: string;
  endDateKey?: string;
} = {}): Record<string, string>[] {
  const start = normalizeRojgarImportDate(startDateKey);
  const end = normalizeRojgarImportDate(endDateKey);
  if (!start || !end || start > end) return [];

  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  const dayCount = Math.round((endMs - startMs) / 86400000) + 1;
  if (!Number.isFinite(dayCount) || dayCount < 1 || dayCount > 366) return [];

  const activeWorkers = (Array.isArray(workers) ? workers : [])
    .filter((worker) => worker && worker.status !== 'INACTIVE' && !worker.noAttendanceCheck)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  const entryMap = new Map<string, RojgarAttendanceSheetEntry>();
  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    if (!entry || entry.entryKind !== 'ATTENDANCE') return;
    const workerId = String(entry.workerId || '');
    const dateKey = entry.dateKey || normalizeRojgarImportDate(entry.date);
    if (!workerId || !dateKey) return;
    entryMap.set(`${workerId}|${dateKey}`, entry);
  });

  const rows: Record<string, string>[] = [];
  for (let offset = 0; offset < dayCount; offset += 1) {
    const dateKey = new Date(startMs + offset * 86400000).toISOString().slice(0, 10);
    activeWorkers.forEach((worker) => {
      const workerId = String(worker.id || worker._id || '');
      if (!workerId) return;
      const joiningDateKey = worker.joiningDate
        ? normalizeRojgarImportDate(worker.joiningDate)
        : normalizeRojgarImportDate(worker.joiningDateKey || '');
      if (joiningDateKey && dateKey < joiningDateKey) return;
      const entry = entryMap.get(`${workerId}|${dateKey}`);
      rows.push({
        'Employee Code': worker.employeeCode || '',
        'Worker Name': worker.name || '',
        'Attendance Status': entry?.attendanceStatus
          ? toRojgarAttendanceSheetCode(entry.attendanceStatus)
          : '',
        Date: dateKey,
        'In Time': entry?.inTime || '',
        'Out Time': entry?.outTime || ''
      });
    });
  }
  return rows;
}

/**
 * Reads raw spreadsheet row objects into normalized import rows.
 * Rows carrying a Date that is not the selected date are kept in `dateSkipped`.
 */
export function parseRojgarAttendanceSheetRows(rows: Record<string, unknown>[]): {
  rows: ParsedRojgarAttendanceImportRow[];
  missingStatus: number;
} {
  const safeRows = Array.isArray(rows) ? rows : [];
  const parsed: ParsedRojgarAttendanceImportRow[] = [];
  if (safeRows.length === 0) return { rows: parsed, missingStatus: 0 };

  const keySet = new Set<string>();
  safeRows.forEach((row) => {
    if (row && typeof row === 'object') {
      Object.keys(row).forEach((key) => keySet.add(key));
    }
  });
  const rowKeys = Array.from(keySet);

  const codeKey = pickRowKey(rowKeys, HEADER_ALIASES.employeeCode);
  const nameKey = pickRowKey(rowKeys, HEADER_ALIASES.workerName);
  const statusKey = pickRowKey(rowKeys, HEADER_ALIASES.status);
  const dateKey = pickRowKey(rowKeys, HEADER_ALIASES.date);
  const inTimeKey = pickRowKey(rowKeys, HEADER_ALIASES.inTime);
  const outTimeKey = pickRowKey(rowKeys, HEADER_ALIASES.outTime);

  let missingStatus = 0;

  safeRows.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const employeeCode = codeKey ? String(row[codeKey] ?? '').trim() : '';
    const workerName = nameKey ? String(row[nameKey] ?? '').trim() : '';
    const rawStatus = statusKey ? row[statusKey] : '';
    const status = normalizeRojgarImportStatus(rawStatus);
    const dateKeyValue = dateKey ? normalizeRojgarImportDate(row[dateKey]) : '';
    const inTime = inTimeKey ? normalizeRojgarImportTime(row[inTimeKey]) : '';
    const outTime = outTimeKey
      ? inferImportOutTime(inTime, normalizeRojgarImportTime(row[outTimeKey]))
      : '';

    if (!employeeCode && !workerName) return;
    if (!status) {
      if (!String(rawStatus ?? '').trim()) return;
      missingStatus += 1;
      return;
    }
    parsed.push({
      line: index + 2,
      employeeCode,
      workerName,
      status,
      dateKey: dateKeyValue,
      inTime,
      outTime,
    });
  });

  return { rows: parsed, missingStatus };
}

export interface RojgarAttendanceImportWorker {
  id?: string;
  _id?: string;
  name?: string;
  employeeCode?: string;
  noAttendanceCheck?: boolean;
  joinedOnTargetDate?: boolean;
  joiningDate?: string;
  joiningDateKey?: string;
}

export interface RojgarAttendanceImportMatch {
  workerId: string;
  workerName: string;
  status: RojgarAttendanceStatus;
  line: number;
  dateKey: string;
  inTime: string;
  outTime: string;
}

/**
 * Matches parsed sheet rows to workers.
 *
 * - `targetDateKey` applies every undated row to that single date and skips
 *   rows carrying another date.
 * - `rangeStartKey` / `rangeEndKey` apply rows to their own Date column within
 *   the From–To range (used by the Attendance Register import).
 *
 * Rows outside the allowed date(s) go to `dateSkipped`; rows whose worker
 * cannot be marked on that date go to `notMarkable`.
 */
export function matchRojgarAttendanceImport({
  rows,
  workers,
  targetDateKey = '',
  rangeStartKey = '',
  rangeEndKey = '',
}: {
  rows: ParsedRojgarAttendanceImportRow[];
  workers: RojgarAttendanceImportWorker[];
  targetDateKey?: string;
  rangeStartKey?: string;
  rangeEndKey?: string;
}): {
  matches: RojgarAttendanceImportMatch[];
  unmatched: ParsedRojgarAttendanceImportRow[];
  dateSkipped: ParsedRojgarAttendanceImportRow[];
  notMarkable: ParsedRojgarAttendanceImportRow[];
} {
  const matches: RojgarAttendanceImportMatch[] = [];
  const unmatched: ParsedRojgarAttendanceImportRow[] = [];
  const dateSkipped: ParsedRojgarAttendanceImportRow[] = [];
  const notMarkable: ParsedRojgarAttendanceImportRow[] = [];
  const useRange = Boolean(rangeStartKey || rangeEndKey);

  const byCode = new Map<string, RojgarAttendanceImportWorker>();
  const byName = new Map<string, RojgarAttendanceImportWorker>();
  (Array.isArray(workers) ? workers : []).forEach((worker) => {
    const id = String(worker?.id || worker?._id || '');
    if (!id) return;
    const code = canonicalKey(worker.employeeCode);
    const name = canonicalKey(worker.name);
    if (code) byCode.set(code, worker);
    if (name && !byName.has(name)) byName.set(name, worker);
  });

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (!row || !row.status) return;
    const rowDateKey = row.dateKey || '';
    if (useRange) {
      if (
        !rowDateKey ||
        (rangeStartKey && rowDateKey < rangeStartKey) ||
        (rangeEndKey && rowDateKey > rangeEndKey)
      ) {
        dateSkipped.push({ ...row, dateKey: rowDateKey });
        return;
      }
    } else if (targetDateKey && rowDateKey && rowDateKey !== targetDateKey) {
      dateSkipped.push({ ...row, dateKey: rowDateKey });
      return;
    }

    const effectiveDateKey = rowDateKey || targetDateKey;
    const worker =
      (row.employeeCode ? byCode.get(canonicalKey(row.employeeCode)) : undefined) ||
      (row.workerName ? byName.get(canonicalKey(row.workerName)) : undefined);
    if (!worker) {
      unmatched.push(row);
      return;
    }
    const joiningDateKey =
      worker.joiningDateKey ||
      (worker.joiningDate ? normalizeRojgarImportDate(worker.joiningDate) : '');
    const beforeJoining =
      Boolean(joiningDateKey && effectiveDateKey && effectiveDateKey < joiningDateKey) ||
      (!useRange && worker.joinedOnTargetDate === false);
    if (worker.noAttendanceCheck || beforeJoining) {
      notMarkable.push(row);
      return;
    }
    matches.push({
      workerId: String(worker.id || worker._id || ''),
      workerName: worker.name || row.workerName,
      status: row.status,
      line: row.line,
      dateKey: effectiveDateKey,
      inTime: row.inTime || '',
      outTime: row.outTime || '',
    });
  });

  return { matches, unmatched, dateSkipped, notMarkable };
}
