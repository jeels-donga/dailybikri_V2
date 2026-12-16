function toFilterArray(val?: string | string[] | null): string[] {
  if (val == null) return [];
  const list = Array.isArray(val) ? val : [val];
  return list
    .map((x) => String(x ?? '').trim())
    .filter((x) => x !== '' && x.toLowerCase() !== 'all');
}

function getPurchaseDateRangeBounds(
  range = 'all',
  now = new Date(),
  customStartDate = '',
  customEndDate = ''
) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (range === 'today') return { start: startOfDay(now), end: endOfDay(now), label: 'Today' };
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { start: startOfDay(y), end: endOfDay(y), label: 'Yesterday' };
  }
  if (range === '7days') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { start: startOfDay(s), end: endOfDay(now), label: 'Last 7 Days' };
  }
  if (range === 'this_month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Month' };
  }
  if (range === 'last_month') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: startOfDay(s), end: endOfDay(e), label: 'Last Month' };
  }
  if (range === 'custom') {
    const start = customStartDate ? startOfDay(new Date(customStartDate)) : null;
    const end = customEndDate ? endOfDay(new Date(customEndDate)) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
      label: 'Custom Range',
    };
  }
  return { start: null, end: null, label: 'All Time' };
}

export type RojgarWageType = 'DAILY' | 'MONTHLY' | 'HOURLY';
export type RojgarAttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE';
export type RojgarEntryKind =
  | 'OPENING'
  | 'ATTENDANCE'
  | 'BONUS'
  | 'ADVANCE'
  | 'PAYOUT'
  | 'DEDUCTION';

export const ROJGAR_WAGE_TYPES: RojgarWageType[] = ['DAILY', 'MONTHLY', 'HOURLY'];

export const ROJGAR_ATTENDANCE_STATUSES: RojgarAttendanceStatus[] = [
  'PRESENT',
  'HALF_DAY',
  'ABSENT',
  'LEAVE',
];

export const ROJGAR_ENTRY_KINDS: RojgarEntryKind[] = [
  'OPENING',
  'ATTENDANCE',
  'BONUS',
  'ADVANCE',
  'PAYOUT',
  'DEDUCTION',
];

export const ROJGAR_PAYMENT_MODES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Petty Cash',
];

export interface RojgarWorkerLike {
  id?: string;
  _id?: string;
  employeeCode?: string;
  name: string;
  phone?: string;
  roleTitle?: string;
  wageType?: RojgarWageType;
  wageRate?: number;
  monthlyWorkingDays?: number;
  shiftInTime?: string;
  shiftOutTime?: string;
  ptEnabled?: boolean;
  ptAmount?: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  pfWageCeiling?: number;
  tdsEnabled?: boolean;
  tdsPercent?: number;
  esicEnabled?: boolean;
  esicPercent?: number;
  esicWageCeiling?: number;
  loanEnabled?: boolean;
  loanInstallment?: number;
  openingBalance?: number;
  balance?: number;
  joiningDate?: string | Date;
  status?: 'ACTIVE' | 'INACTIVE';
  notes?: string;
}

export interface RojgarEntryLike {
  id?: string;
  _id?: string;
  workerId: string;
  workerName?: string;
  entryNumber?: string;
  date?: string | Date;
  createdAt?: string | Date;
  dateKey?: string;
  entryKind: RojgarEntryKind;
  type: 'CREDIT' | 'DEBIT';
  attendanceStatus?: RojgarAttendanceStatus | '';
  baseWage?: number;
  inTime?: string;
  outTime?: string;
  workedHours?: number;
  overtimeHours?: number;
  overtimeAmount?: number;
  amount: number;
  paymentMode?: string;
  referenceNumber?: string;
  syncToBooks?: boolean;
  linkedExpenseId?: string;
  linkedExpenseNumber?: string;
  note?: string;
}

function round2(n: number | string | undefined | null): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatRojgarIsoDate(d?: string | number | Date | null): string {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) {
    return d.trim();
  }
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function formatRojgarMonthKey(d?: string | number | Date | null): string {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

function isWithinDateBounds(
  dateVal: string | number | Date | undefined,
  start: Date | null,
  end: Date | null
): boolean {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export function computeShiftHours(
  inTime = '09:00',
  outTime = '18:00',
  breakMinutes = 0
): number {
  const parseMinutes = (raw: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(raw || '').trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  };

  const start = parseMinutes(inTime);
  const end = parseMinutes(outTime);
  if (start === null || end === null) return 8;

  let diff = end - start;
  if (diff <= 0) diff += 24 * 60;
  const pause = Math.max(0, Number(breakMinutes) || 0);
  return round2(Math.max(0, diff - pause) / 60);
}

/**
 * Format decimal hours (e.g. 8.42) as a readable H:MM clock value (e.g. "8:25").
 */
export function formatHoursAsClock(totalHours = 0): string {
  const totalMinutes = Math.round(Math.max(0, Number(totalHours) || 0) * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Add decimal hours to an HH:MM time and return the wrapped HH:MM clock value.
 * Supports overnight results (e.g. 22:00 + 4.5h = "02:30").
 */
export function addHoursToTime(time = '09:00', hours = 0): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return '';
  const startHours = Number(match[1]);
  const startMinutes = Number(match[2]);
  if (startHours > 23 || startMinutes > 59) return '';

  const minutesInDay = 24 * 60;
  const delta = Math.round(Math.max(0, Number(hours) || 0) * 60);
  const total =
    (((startHours * 60 + startMinutes + delta) % minutesInDay) + minutesInDay) % minutesInDay;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Resolve the In/Out clock times shown for an attendance report row.
 * Entered punches win. Without punches, a Present row uses the full shift and
 * a Half Day row uses half the shift duration from the shift start, so the
 * printed timing matches the half-day worked hours.
 */
export function resolveRojgarAttendanceTimes({
  attendanceStatus = 'PRESENT',
  inTime = '',
  outTime = '',
  shiftInTime = '09:00',
  shiftOutTime = '18:00',
  workedHours = 0,
}: {
  attendanceStatus?: RojgarAttendanceStatus | '';
  inTime?: string;
  outTime?: string;
  shiftInTime?: string;
  shiftOutTime?: string;
  workedHours?: number;
} = {}): { inTime: string; outTime: string; usesShiftTime: boolean } {
  const punchIn = String(inTime || '').trim();
  const punchOut = String(outTime || '').trim();
  if (punchIn && punchOut) {
    return { inTime: punchIn, outTime: punchOut, usesShiftTime: false };
  }
  if (attendanceStatus !== 'PRESENT' && attendanceStatus !== 'HALF_DAY') {
    return { inTime: '', outTime: '', usesShiftTime: false };
  }

  const shiftIn = String(shiftInTime || '09:00').trim() || '09:00';
  if (attendanceStatus === 'HALF_DAY') {
    const halfShiftHours = round2(
      computeShiftHours(shiftIn, String(shiftOutTime || '18:00').trim() || '18:00') / 2
    );
    const hours = Math.max(round2(workedHours) || 0, halfShiftHours);
    return {
      inTime: shiftIn,
      outTime: addHoursToTime(shiftIn, hours),
      usesShiftTime: true,
    };
  }

  return {
    inTime: shiftIn,
    outTime: String(shiftOutTime || '18:00').trim() || '18:00',
    usesShiftTime: true,
  };
}

export function computeAttendanceWage({
  wageType = 'DAILY',
  wageRate = 0,
  monthlyWorkingDays = 30,
  attendanceStatus = 'PRESENT',
  overtimeHours = 0,
  overtimeAmount = 0,
  workedHours = 0,
  shiftHours = 8,
}: {
  wageType?: RojgarWageType;
  wageRate?: number;
  monthlyWorkingDays?: number;
  attendanceStatus?: RojgarAttendanceStatus;
  overtimeHours?: number;
  overtimeAmount?: number;
  workedHours?: number;
  shiftHours?: number;
} = {}) {
  const rate = Math.max(0, round2(wageRate));
  const workingDays = Math.max(1, Math.min(31, Number(monthlyWorkingDays) || 30));
  const hoursPerDay =
    Math.max(0, round2(workedHours)) || Math.max(0, round2(shiftHours)) || 8;

  let dailyEquivalent = rate;
  if (wageType === 'MONTHLY') {
    dailyEquivalent = round2(rate / workingDays);
  } else if (wageType === 'HOURLY') {
    dailyEquivalent = round2(rate * hoursPerDay);
  }

  const status: RojgarAttendanceStatus = ROJGAR_ATTENDANCE_STATUSES.includes(attendanceStatus)
    ? attendanceStatus
    : 'PRESENT';

  let baseWage = 0;
  if (status === 'PRESENT') {
    baseWage = dailyEquivalent;
  } else if (status === 'HALF_DAY') {
    if (wageType === 'HOURLY') {
      // Hours worked can already be the half shift (e.g. imported 09:00-13:00),
      // so pay the actual hours capped at half the shift instead of halving twice.
      const halfShiftHours = (Math.max(0, round2(shiftHours)) || 8) / 2;
      baseWage = round2(rate * Math.min(hoursPerDay, halfShiftHours));
    } else {
      baseWage = round2(dailyEquivalent * 0.5);
    }
  }

  const otHours = Math.max(0, round2(overtimeHours));
  const otAmt =
    status === 'ABSENT' || status === 'LEAVE' ? 0 : Math.max(0, round2(overtimeAmount));
  const totalEarned = round2(baseWage + otAmt);

  return {
    attendanceStatus: status,
    dailyEquivalent,
    baseWage,
    overtimeHours: otHours,
    overtimeAmount: otAmt,
    workedHours: wageType === 'HOURLY' ? hoursPerDay : 0,
    totalEarned,
  };
}

export function computeMonthlyGrossWage({
  wageType = 'DAILY',
  wageRate = 0,
  monthlyWorkingDays = 30,
  shiftHours = 8,
  workedHours = 0,
}: {
  wageType?: RojgarWageType;
  wageRate?: number;
  monthlyWorkingDays?: number;
  shiftHours?: number;
  workedHours?: number;
} = {}): number {
  const rate = Math.max(0, round2(wageRate));
  const workingDays = Math.max(1, Math.min(31, Number(monthlyWorkingDays) || 30));
  if (wageType === 'MONTHLY') return round2(rate);
  if (wageType === 'HOURLY') {
    const hours =
      Math.max(0, round2(workedHours)) || Math.max(0, round2(shiftHours)) || 8;
    return round2(rate * hours * workingDays);
  }
  return round2(rate * workingDays);
}

function clampPercent(value: number | undefined | null): number {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

export function computeRojgarDeductions({
  wageType = 'DAILY',
  wageRate = 0,
  monthlyWorkingDays = 30,
  shiftHours = 8,
  workedHours = 0,
  ptEnabled = false,
  ptAmount = 0,
  pfEnabled = false,
  pfPercent = 12,
  pfWageCeiling = 15000,
  tdsEnabled = false,
  tdsPercent = 0,
  esicEnabled = false,
  esicPercent = 0.75,
  esicWageCeiling = 21000,
  loanEnabled = false,
  loanInstallment = 0,
}: {
  wageType?: RojgarWageType;
  wageRate?: number;
  monthlyWorkingDays?: number;
  shiftHours?: number;
  workedHours?: number;
  ptEnabled?: boolean;
  ptAmount?: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  pfWageCeiling?: number;
  tdsEnabled?: boolean;
  tdsPercent?: number;
  esicEnabled?: boolean;
  esicPercent?: number;
  esicWageCeiling?: number;
  loanEnabled?: boolean;
  loanInstallment?: number;
} = {}) {
  const monthlyGross = computeMonthlyGrossWage({
    wageType,
    wageRate,
    monthlyWorkingDays,
    shiftHours,
    workedHours,
  });

  const pt = ptEnabled ? Math.max(0, round2(ptAmount)) : 0;
  const pfBase = Math.min(monthlyGross, Math.max(0, Number(pfWageCeiling) || 0));
  const pf = pfEnabled ? round2((pfBase * clampPercent(pfPercent)) / 100) : 0;
  const esicCeiling = Math.max(0, Number(esicWageCeiling) || 0);
  const esic =
    esicEnabled && monthlyGross <= esicCeiling
      ? round2((monthlyGross * clampPercent(esicPercent)) / 100)
      : 0;
  const tds = tdsEnabled ? round2((monthlyGross * clampPercent(tdsPercent)) / 100) : 0;
  const loan = loanEnabled ? Math.max(0, round2(loanInstallment)) : 0;

  const totalDeductions = round2(pt + pf + esic + tds + loan);
  const netMonthly = round2(Math.max(0, monthlyGross - totalDeductions));

  return {
    monthlyGross,
    pt,
    pf,
    esic,
    tds,
    loan,
    totalDeductions,
    netMonthly,
  };
}

export function computeWorkerBalanceFromEntries(entries: RojgarEntryLike[] = []) {
  let earnedTotal = 0;
  let paidTotal = 0;
  let advanceTotal = 0;
  let deductionTotal = 0;
  let balance = 0;

  (entries || []).forEach((e) => {
    const amt = Math.max(0, round2(e?.amount || 0));
    const kind = String(e?.entryKind || '').toUpperCase();
    const isCredit = e?.type === 'CREDIT';

    if (isCredit) {
      balance = round2(balance + amt);
      if (kind !== 'OPENING') {
        earnedTotal = round2(earnedTotal + amt);
      }
    } else {
      balance = round2(balance - amt);
      if (kind === 'ADVANCE') {
        advanceTotal = round2(advanceTotal + amt);
      } else if (kind === 'DEDUCTION') {
        deductionTotal = round2(deductionTotal + amt);
      } else if (kind === 'PAYOUT') {
        paidTotal = round2(paidTotal + amt);
      }
    }
  });

  return {
    earnedTotal,
    paidTotal,
    advanceTotal,
    deductionTotal,
    balance,
  };
}

export function computeRojgarDirectorySummary<
  W extends RojgarWorkerLike,
  E extends RojgarEntryLike,
>({
  workers = [],
  entries = [],
  targetDateKey = '',
  now = new Date(),
}: {
  workers?: W[];
  entries?: E[];
  targetDateKey?: string;
  now?: Date;
} = {}) {
  const effectiveDateKey = targetDateKey || formatRojgarIsoDate(now);
  const currentMonthKey = effectiveDateKey
    ? effectiveDateKey.slice(0, 7)
    : formatRojgarMonthKey(now);

  const workerEntryMap = new Map<string, E[]>();
  (entries || []).forEach((e) => {
    const wid = String(e.workerId || '');
    if (!wid) return;
    if (!workerEntryMap.has(wid)) workerEntryMap.set(wid, []);
    workerEntryMap.get(wid)!.push(e);
  });

  let activeWorkers = 0;
  let totalPayable = 0;
  let totalAdvance = 0;
  let netBalance = 0;
  let todayPresentCount = 0;
  let todayHalfDayCount = 0;
  let todayAbsentCount = 0;
  let todayLeaveCount = 0;
  let thisMonthEarned = 0;
  let thisMonthPaid = 0;
  let thisMonthWorkedHours = 0;

  const enrichedWorkers = (workers || []).map((w) => {
    const wid = String(w.id || w._id || '');
    const list = workerEntryMap.get(wid) || [];
    const computedStats = computeWorkerBalanceFromEntries(list);
    const bal = list.length > 0 ? computedStats.balance : round2(w.balance || 0);

    if (w.status !== 'INACTIVE') activeWorkers += 1;
    if (bal > 0) totalPayable = round2(totalPayable + bal);
    else if (bal < 0) totalAdvance = round2(totalAdvance + Math.abs(bal));
    netBalance = round2(netBalance + bal);

    let todayEntry: E | null = null;
    let monthEarned = 0;
    let monthPaid = 0;
    let monthPresentDays = 0;
    let monthHalfDays = 0;
    let monthWorkedHours = 0;

    for (const e of list) {
      const eDateKey = e.dateKey || formatRojgarIsoDate(e.date || e.createdAt);
      const eMonthKey = eDateKey
        ? eDateKey.slice(0, 7)
        : formatRojgarMonthKey(e.date || e.createdAt);
      const amt = Math.max(0, round2(e.amount || 0));

      if (e.entryKind === 'ATTENDANCE' && eDateKey === effectiveDateKey) {
        todayEntry = e;
      }
      if (eMonthKey === currentMonthKey) {
        if (e.type === 'CREDIT' && e.entryKind !== 'OPENING') {
          monthEarned = round2(monthEarned + amt);
        }
        if (e.type === 'DEBIT' && (e.entryKind === 'PAYOUT' || e.entryKind === 'ADVANCE')) {
          monthPaid = round2(monthPaid + amt);
        }
        if (e.entryKind === 'ATTENDANCE') {
          if (e.attendanceStatus === 'PRESENT') monthPresentDays += 1;
          else if (e.attendanceStatus === 'HALF_DAY') monthHalfDays += 1;
          // Same hours rule as the attendance register: use the In/Out punch
          // when present, otherwise fall back to the worker's shift hours.
          const shiftHours = computeShiftHours(w.shiftInTime || '09:00', w.shiftOutTime || '18:00');
          const timesHours = e.inTime && e.outTime ? computeShiftHours(e.inTime, e.outTime) : 0;
          const storedHours = round2(e.workedHours || 0);
          if (e.attendanceStatus === 'PRESENT') {
            monthWorkedHours = round2(monthWorkedHours + round2(timesHours || storedHours || shiftHours));
          } else if (e.attendanceStatus === 'HALF_DAY') {
            const halfShiftHours = round2(shiftHours / 2);
            monthWorkedHours = round2(
              monthWorkedHours + round2(Math.max(timesHours || storedHours, halfShiftHours))
            );
          }
        }
      }
    }

    if (todayEntry) {
      if (todayEntry.attendanceStatus === 'PRESENT') todayPresentCount += 1;
      else if (todayEntry.attendanceStatus === 'HALF_DAY') todayHalfDayCount += 1;
      else if (todayEntry.attendanceStatus === 'ABSENT') todayAbsentCount += 1;
      else if (todayEntry.attendanceStatus === 'LEAVE') todayLeaveCount += 1;
    }

    thisMonthEarned = round2(thisMonthEarned + monthEarned);
    thisMonthPaid = round2(thisMonthPaid + monthPaid);
    thisMonthWorkedHours = round2(thisMonthWorkedHours + monthWorkedHours);
    const joiningDateKey = w.joiningDate ? formatRojgarIsoDate(w.joiningDate) : '';

    return {
      ...w,
      id: wid,
      computedBalance: bal,
      todayEntry,
      todayStatus: todayEntry?.attendanceStatus || '',
      joiningDateKey,
      joinedOnTargetDate: !joiningDateKey || effectiveDateKey >= joiningDateKey,
      monthEarned,
      monthPaid,
      monthPresentDays,
      monthHalfDays,
      monthWorkedHours,
    };
  });

  return {
    targetDateKey: effectiveDateKey,
    currentMonthKey,
    workers: enrichedWorkers,
    summary: {
      totalWorkers: enrichedWorkers.length,
      activeWorkers,
      totalPayable,
      totalAdvance,
      netBalance,
      todayPresentCount,
      todayHalfDayCount,
      todayAbsentCount,
      todayLeaveCount,
      todayMarkedCount:
        todayPresentCount + todayHalfDayCount + todayAbsentCount + todayLeaveCount,
      thisMonthEarned,
      thisMonthPaid,
      thisMonthWorkedHours,
    },
  };
}

export function computeWorkerLedgerStatement<E extends RojgarEntryLike>({
  worker = null,
  entries = [],
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  entryKindFilter = 'ALL',
  now = new Date(),
}: {
  worker?: RojgarWorkerLike | null;
  entries?: E[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  entryKindFilter?: string | string[];
  now?: Date;
} = {}) {
  const sortedAsc = [...(entries || [])].sort((a, b) => {
    const da = new Date(a.date || a.createdAt || 0).getTime();
    const db = new Date(b.date || b.createdAt || 0).getTime();
    if (da !== db) return da - db;
    if (a.entryKind === 'OPENING' && b.entryKind !== 'OPENING') return -1;
    if (b.entryKind === 'OPENING' && a.entryKind !== 'OPENING') return 1;
    return String(a.id || a._id || '').localeCompare(String(b.id || b._id || ''));
  });

  const useBounds = range !== 'all' || Boolean(customStartDate || customEndDate);
  const { start, end, label: rangeLabel } = useBounds
    ? getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate)
    : { start: null, end: null, label: 'All Time' };

  let runningBalance = 0;
  let openingBalanceBeforeRange = 0;
  let totalCreditEarned = 0;
  let totalDebitPaid = 0;
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let leaveDays = 0;
  let bonusTotal = 0;
  let advanceTotal = 0;
  let payoutTotal = 0;
  let deductionTotal = 0;
  const rowsAsc: Array<E & { id: string; signedDelta: number; runningBalance: number }> = [];

  const activeKinds = toFilterArray(entryKindFilter);
  for (const e of sortedAsc) {
    const amt = Math.max(0, round2(e.amount || 0));
    const delta = e.type === 'CREDIT' ? amt : -amt;
    const dt = e.date || e.createdAt;

    if (useBounds && start && new Date(dt || 0) < start) {
      runningBalance = round2(runningBalance + delta);
      openingBalanceBeforeRange = runningBalance;
      continue;
    }
    if (useBounds && end && !isWithinDateBounds(dt, null, end)) {
      continue;
    }

    runningBalance = round2(runningBalance + delta);
    if (e.type === 'CREDIT') {
      totalCreditEarned = round2(totalCreditEarned + amt);
    } else {
      totalDebitPaid = round2(totalDebitPaid + amt);
    }

    if (e.entryKind === 'ATTENDANCE') {
      if (e.attendanceStatus === 'PRESENT') presentDays += 1;
      else if (e.attendanceStatus === 'HALF_DAY') halfDays += 1;
      else if (e.attendanceStatus === 'ABSENT') absentDays += 1;
      else if (e.attendanceStatus === 'LEAVE') leaveDays += 1;
    } else if (e.entryKind === 'BONUS') {
      bonusTotal = round2(bonusTotal + amt);
    } else if (e.entryKind === 'ADVANCE') {
      advanceTotal = round2(advanceTotal + amt);
    } else if (e.entryKind === 'PAYOUT') {
      payoutTotal = round2(payoutTotal + amt);
    } else if (e.entryKind === 'DEDUCTION') {
      deductionTotal = round2(deductionTotal + amt);
    }

    if (activeKinds.length > 0 && !activeKinds.includes(e.entryKind)) {
      continue;
    }

    rowsAsc.push({
      ...e,
      id: String(e.id || e._id || ''),
      signedDelta: round2(delta),
      runningBalance,
    });
  }

  return {
    workerId: worker ? String(worker.id || worker._id || '') : '',
    rangeLabel,
    rows: rowsAsc.reverse(),
    summary: {
      openingBalanceBeforeRange: round2(openingBalanceBeforeRange),
      totalCreditEarned,
      totalDebitPaid,
      closingBalance: round2(runningBalance),
      entryCount: rowsAsc.length,
      presentDays,
      halfDays,
      absentDays,
      leaveDays,
      bonusTotal,
      advanceTotal,
      payoutTotal,
      deductionTotal,
    },
  };
}

export function computeRojgarPayrollSummary<
  W extends RojgarWorkerLike,
  E extends RojgarEntryLike,
>({
  workers = [],
  entries = [],
  monthKey = '',
  range = 'this_month',
  customStartDate = '',
  customEndDate = '',
  search = '',
  statusFilter = 'ALL',
  now = new Date(),
}: {
  workers?: W[];
  entries?: E[];
  monthKey?: string;
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  search?: string;
  statusFilter?: string | string[];
  now?: Date;
} = {}) {
  const effectiveMonthKey = monthKey || formatRojgarMonthKey(now);
  const useMonthMode = range === 'month' && Boolean(effectiveMonthKey);
  const useBounds =
    !useMonthMode && (range !== 'all' || Boolean(customStartDate || customEndDate));
  const { start, end, label: rangeLabel } = useBounds
    ? getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate)
    : { start: null, end: null, label: useMonthMode ? effectiveMonthKey : 'All Time' };

  const q = String(search || '').trim().toLowerCase();
  const entriesByWorker = new Map<string, E[]>();
  (entries || []).forEach((e) => {
    const wid = String(e.workerId || '');
    if (!wid) return;
    if (!entriesByWorker.has(wid)) entriesByWorker.set(wid, []);
    entriesByWorker.get(wid)!.push(e);
  });

  const rows: Array<{
    workerId: string;
    employeeCode: string;
    name: string;
    phone: string;
    roleTitle: string;
    wageType: RojgarWageType;
    wageRate: number;
    status: string;
    presentDays: number;
    halfDays: number;
    absentDays: number;
    leaveDays: number;
    effectiveDays: number;
    wageEarned: number;
    overtimeEarned: number;
    bonusEarned: number;
    periodEarned: number;
    advanceTaken: number;
    payoutDone: number;
    deductions: number;
    periodNet: number;
    currentBalance: number;
  }> = [];

  let totalEarned = 0;
  let totalAdvance = 0;
  let totalPayout = 0;
  let totalDeduction = 0;
  let totalNetPayable = 0;
  let totalPendingBalance = 0;
  let totalPresentDays = 0;
  let totalHalfDays = 0;

  const activeStatuses = toFilterArray(statusFilter);
  (workers || []).forEach((w) => {
    if (activeStatuses.length > 0) {
      const wStatus = w.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      if (!activeStatuses.includes(wStatus)) return;
    }

    if (q) {
      const hit =
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.roleTitle || '').toLowerCase().includes(q);
      if (!hit) return;
    }

    const wid = String(w.id || w._id || '');
    const allWorkerEntries = entriesByWorker.get(wid) || [];
    const currentStats = computeWorkerBalanceFromEntries(allWorkerEntries);
    const currentBalance =
      allWorkerEntries.length > 0 ? currentStats.balance : round2(w.balance || 0);

    let presentDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    let leaveDays = 0;
    let wageEarned = 0;
    let overtimeEarned = 0;
    let bonusEarned = 0;
    let advanceTaken = 0;
    let payoutDone = 0;
    let deductions = 0;

    allWorkerEntries.forEach((e) => {
      const dt = e.date || e.createdAt;
      const eDateKey = e.dateKey || formatRojgarIsoDate(dt);
      const eMonthKey = eDateKey ? eDateKey.slice(0, 7) : formatRojgarMonthKey(dt);

      if (useMonthMode) {
        if (eMonthKey !== effectiveMonthKey) return;
      } else if (useBounds && !isWithinDateBounds(dt, start, end)) {
        return;
      }

      const amt = Math.max(0, round2(e.amount || 0));
      if (e.entryKind === 'ATTENDANCE') {
        if (e.attendanceStatus === 'PRESENT') presentDays += 1;
        else if (e.attendanceStatus === 'HALF_DAY') halfDays += 1;
        else if (e.attendanceStatus === 'ABSENT') absentDays += 1;
        else if (e.attendanceStatus === 'LEAVE') leaveDays += 1;
        const otAmt = Math.max(0, round2(e.overtimeAmount || 0));
        overtimeEarned = round2(overtimeEarned + otAmt);
        wageEarned = round2(wageEarned + Math.max(0, amt - otAmt));
      } else if (e.entryKind === 'BONUS') {
        bonusEarned = round2(bonusEarned + amt);
      } else if (e.entryKind === 'ADVANCE') {
        advanceTaken = round2(advanceTaken + amt);
      } else if (e.entryKind === 'PAYOUT') {
        payoutDone = round2(payoutDone + amt);
      } else if (e.entryKind === 'DEDUCTION') {
        deductions = round2(deductions + amt);
      }
    });

    const periodEarned = round2(wageEarned + overtimeEarned + bonusEarned);
    const periodDisbursed = round2(advanceTaken + payoutDone + deductions);
    const periodNet = round2(periodEarned - periodDisbursed);

    totalEarned = round2(totalEarned + periodEarned);
    totalAdvance = round2(totalAdvance + advanceTaken);
    totalPayout = round2(totalPayout + payoutDone);
    totalDeduction = round2(totalDeduction + deductions);
    totalNetPayable = round2(totalNetPayable + periodNet);
    if (currentBalance > 0) totalPendingBalance = round2(totalPendingBalance + currentBalance);
    totalPresentDays += presentDays;
    totalHalfDays += halfDays;

    rows.push({
      workerId: wid,
      employeeCode: w.employeeCode || '',
      name: w.name,
      phone: w.phone || '',
      roleTitle: w.roleTitle || 'Helper',
      wageType: w.wageType || 'DAILY',
      wageRate: round2(w.wageRate || 0),
      status: w.status || 'ACTIVE',
      presentDays,
      halfDays,
      absentDays,
      leaveDays,
      effectiveDays: round2(presentDays + halfDays * 0.5),
      wageEarned,
      overtimeEarned,
      bonusEarned,
      periodEarned,
      advanceTaken,
      payoutDone,
      deductions,
      periodNet,
      currentBalance,
    });
  });

  rows.sort((a, b) => b.currentBalance - a.currentBalance || b.periodEarned - a.periodEarned);

  return {
    rangeLabel,
    rows,
    summary: {
      workerCount: rows.length,
      totalPresentDays,
      totalHalfDays,
      totalEarned,
      totalAdvance,
      totalPayout,
      totalDeduction,
      totalNetPayable,
      totalPendingBalance,
    },
  };
}

export interface RojgarSalaryRegisterRow {
  workerId: string;
  employeeCode: string;
  name: string;
  phone: string;
  roleTitle: string;
  wageType: RojgarWageType;
  wageRate: number;
  status: string;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  effectiveDays: number;
  grossSalary: number;
  allowance: number;
  bonus: number;
  advance: number;
  pf: number;
  tds: number;
  esic: number;
  pt: number;
  loan: number;
  manualDeduction: number;
  deduction: number;
  totalDeductions: number;
  netSalary: number;
}

export interface RojgarSalaryRegisterSummary {
  workerCount: number;
  totalPresentDays: number;
  totalGross: number;
  totalAllowance: number;
  totalBonus: number;
  totalPf: number;
  totalTds: number;
  totalEsic: number;
  totalPt: number;
  totalDeduction: number;
  totalAdvance: number;
  totalAllDeductions: number;
  totalNet: number;
}

export function computeRojgarSalaryRegister<
  W extends RojgarWorkerLike,
  E extends RojgarEntryLike,
>({
  workers = [],
  entries = [],
  monthKey = '',
  search = '',
  statusFilter = 'ALL',
  now = new Date(),
}: {
  workers?: W[];
  entries?: E[];
  monthKey?: string;
  search?: string;
  statusFilter?: string | string[];
  now?: Date;
} = {}): {
  monthKey: string;
  rangeLabel: string;
  rows: RojgarSalaryRegisterRow[];
  summary: RojgarSalaryRegisterSummary;
} {
  const effectiveMonthKey = monthKey || formatRojgarMonthKey(now);
  const payroll = computeRojgarPayrollSummary({
    workers,
    entries,
    monthKey: effectiveMonthKey,
    range: 'month',
    search,
    statusFilter,
    now,
  });

  const workerMap = new Map<string, W>();
  (workers || []).forEach((w) => {
    const wid = String(w.id || w._id || '');
    if (wid) workerMap.set(wid, w);
  });

  const rows: RojgarSalaryRegisterRow[] = payroll.rows.map((row) => {
    const worker = workerMap.get(row.workerId);
    const grossSalary = round2(row.wageEarned);
    const allowance = round2(row.overtimeEarned);
    const bonus = round2(row.bonusEarned);
    const manualDeduction = round2(row.deductions);

    let statutory = { pf: 0, tds: 0, esic: 0, pt: 0, loan: 0 };
    if (grossSalary > 0) {
      statutory = computeRojgarDeductions({
        wageType: 'MONTHLY',
        wageRate: grossSalary,
        monthlyWorkingDays: 30,
        shiftHours: 8,
        ptEnabled: Boolean(worker?.ptEnabled),
        ptAmount: worker?.ptAmount,
        pfEnabled: Boolean(worker?.pfEnabled),
        pfPercent: worker?.pfPercent,
        pfWageCeiling: worker?.pfWageCeiling,
        tdsEnabled: Boolean(worker?.tdsEnabled),
        tdsPercent: worker?.tdsPercent,
        esicEnabled: Boolean(worker?.esicEnabled),
        esicPercent: worker?.esicPercent,
        esicWageCeiling: worker?.esicWageCeiling,
        loanEnabled: Boolean(worker?.loanEnabled),
        loanInstallment: worker?.loanInstallment,
      });
    }

    const pf = round2(statutory.pf);
    const tds = round2(statutory.tds);
    const esic = round2(statutory.esic);
    const pt = round2(statutory.pt);
    const loan = round2(statutory.loan);
    const deduction = round2(manualDeduction + loan);
    const advance = round2(row.advanceTaken);
    const totalDeductions = round2(pf + tds + esic + pt + deduction);
    const netSalary = round2(grossSalary + allowance + bonus - totalDeductions - advance);

    return {
      workerId: row.workerId,
      employeeCode: row.employeeCode || '',
      name: row.name,
      phone: row.phone || '',
      roleTitle: row.roleTitle,
      wageType: row.wageType,
      wageRate: row.wageRate,
      status: row.status,
      presentDays: row.presentDays,
      halfDays: row.halfDays,
      absentDays: row.absentDays,
      leaveDays: row.leaveDays,
      effectiveDays: row.effectiveDays,
      grossSalary,
      allowance,
      bonus,
      advance,
      pf,
      tds,
      esic,
      pt,
      loan,
      manualDeduction,
      deduction,
      totalDeductions,
      netSalary,
    };
  });

  rows.sort((a, b) => {
    const aCode = String(a.employeeCode || '');
    const bCode = String(b.employeeCode || '');
    if (aCode && !bCode) return -1;
    if (!aCode && bCode) return 1;
    const byCode = aCode.localeCompare(bCode, undefined, { numeric: true });
    if (byCode !== 0) return byCode;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const summary = rows.reduce<RojgarSalaryRegisterSummary>(
    (acc, row) => {
      acc.workerCount += 1;
      acc.totalPresentDays += row.presentDays;
      acc.totalGross = round2(acc.totalGross + row.grossSalary);
      acc.totalAllowance = round2(acc.totalAllowance + row.allowance);
      acc.totalBonus = round2(acc.totalBonus + row.bonus);
      acc.totalPf = round2(acc.totalPf + row.pf);
      acc.totalTds = round2(acc.totalTds + row.tds);
      acc.totalEsic = round2(acc.totalEsic + row.esic);
      acc.totalPt = round2(acc.totalPt + row.pt);
      acc.totalDeduction = round2(acc.totalDeduction + row.deduction);
      acc.totalAdvance = round2(acc.totalAdvance + row.advance);
      acc.totalAllDeductions = round2(
        acc.totalAllDeductions +
          row.pf +
          row.tds +
          row.esic +
          row.pt +
          row.deduction +
          row.advance
      );
      acc.totalNet = round2(acc.totalNet + row.netSalary);
      return acc;
    },
    {
      workerCount: 0,
      totalPresentDays: 0,
      totalGross: 0,
      totalAllowance: 0,
      totalBonus: 0,
      totalPf: 0,
      totalTds: 0,
      totalEsic: 0,
      totalPt: 0,
      totalDeduction: 0,
      totalAdvance: 0,
      totalAllDeductions: 0,
      totalNet: 0,
    }
  );

  return {
    monthKey: effectiveMonthKey,
    rangeLabel: payroll.rangeLabel,
    rows,
    summary,
  };
}

export interface RojgarAttendanceReportRow {
  id: string;
  dateKey: string;
  workerId: string;
  workerName: string;
  employeeCode: string;
  roleTitle: string;
  phone: string;
  wageType: RojgarWageType;
  wageRate: number;
  attendanceStatus: RojgarAttendanceStatus;
  inTime: string;
  outTime: string;
  shiftInTime: string;
  shiftOutTime: string;
  workedHours: number;
  overtimeHours: number;
  overtimeAmount: number;
  baseWage: number;
  amount: number;
  note: string;
}

export interface RojgarAttendanceReportGroup {
  dateKey: string;
  rows: RojgarAttendanceReportRow[];
  presentCount: number;
  halfDayCount: number;
  absentCount: number;
  leaveCount: number;
  workedHours: number;
  overtimeHours: number;
  overtimeAmount: number;
  totalWage: number;
}

export interface RojgarAttendanceReportWorkerSummary {
  workerId: string;
  name: string;
  roleTitle: string;
  phone: string;
  wageType: RojgarWageType;
  wageRate: number;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  workedHours: number;
  overtimeHours: number;
  overtimeAmount: number;
  totalWage: number;
  totalDays: number;
  effectiveDays: number;
}

export interface RojgarAttendanceReportResult {
  rangeLabel: string;
  startDate: string;
  endDate: string;
  groups: RojgarAttendanceReportGroup[];
  rows: RojgarAttendanceReportRow[];
  workerSummaries: RojgarAttendanceReportWorkerSummary[];
  summary: {
    recordCount: number;
    dateCount: number;
    workerCount: number;
    presentCount: number;
    halfDayCount: number;
    absentCount: number;
    leaveCount: number;
    workedHours: number;
    overtimeHours: number;
    overtimeAmount: number;
    totalWage: number;
  };
}

/**
 * Compute a date-wise attendance register for Rojgar workers.
 * Each attendance record becomes one row keyed by worker + date, grouped by date (newest first),
 * with per-worker and overall totals for the selected range.
 */
export function computeRojgarAttendanceReport<
  W extends RojgarWorkerLike,
  E extends RojgarEntryLike,
>({
  workers = [],
  entries = [],
  range = 'this_month',
  customStartDate = '',
  customEndDate = '',
  workerId = '',
  search = '',
  statusFilter = [],
  now = new Date(),
}: {
  workers?: W[];
  entries?: E[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  workerId?: string | string[];
  search?: string;
  statusFilter?: string | string[];
  now?: Date;
} = {}): RojgarAttendanceReportResult {
  const useBounds = range !== 'all' || Boolean(customStartDate || customEndDate);
  const { start, end, label: rangeLabel } = useBounds
    ? getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate)
    : { start: null, end: null, label: 'All Time' };

  const startKey = start ? formatRojgarIsoDate(start) : '';
  const endKey = end ? formatRojgarIsoDate(end) : '';
  const targetWorkerIds = toFilterArray(workerId);
  const q = String(search || '').trim().toLowerCase();
  const activeStatuses = toFilterArray(statusFilter);

  const workerMap = new Map<string, W>();
  (workers || []).forEach((w) => {
    const wid = String(w.id || w._id || '');
    if (wid) workerMap.set(wid, w);
  });

  const rows: RojgarAttendanceReportRow[] = [];
  (entries || []).forEach((e) => {
    if (e.entryKind !== 'ATTENDANCE') return;
    const wid = String(e.workerId || '');
    if (!wid) return;
    if (targetWorkerIds.length > 0 && !targetWorkerIds.includes(wid)) return;

    const eDateKey = e.dateKey || formatRojgarIsoDate(e.date || e.createdAt);
    if (!eDateKey) return;
    if (startKey && eDateKey < startKey) return;
    if (endKey && eDateKey > endKey) return;

    const status: RojgarAttendanceStatus = ROJGAR_ATTENDANCE_STATUSES.includes(
      e.attendanceStatus as RojgarAttendanceStatus
    )
      ? (e.attendanceStatus as RojgarAttendanceStatus)
      : 'PRESENT';
    if (activeStatuses.length > 0 && !activeStatuses.includes(status)) return;

    const worker = workerMap.get(wid);
    const workerName = worker?.name || e.workerName || 'Worker';
    const roleTitle = worker?.roleTitle || 'Helper';
    const phone = worker?.phone || '';
    const joiningDateKey = worker?.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && eDateKey < joiningDateKey) return;
    if (q) {
      const haystack = `${workerName} ${roleTitle} ${phone}`.toLowerCase();
      if (!haystack.includes(q)) return;
    }

    const amount = round2(e.amount || 0);
    const overtimeAmount = round2(e.overtimeAmount || 0);
    const baseWage =
      e.baseWage !== undefined && e.baseWage !== null
        ? round2(e.baseWage)
        : round2(Math.max(0, amount - overtimeAmount));

    // Total hours: use the In/Out punch when present, otherwise fall back to the
    // worker's shift duration. A Half Day always shows at least half the shift
    // hours plus any hours worked beyond that.
    const inTime = String(e.inTime || '');
    const outTime = String(e.outTime || '');
    const shiftHours = computeShiftHours(
      worker?.shiftInTime || '09:00',
      worker?.shiftOutTime || '18:00'
    );
    const timesHours = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
    const storedHours = round2(e.workedHours || 0);
    let workedHours = 0;
    if (status === 'PRESENT') {
      workedHours = round2(timesHours || storedHours || shiftHours);
    } else if (status === 'HALF_DAY') {
      const halfShiftHours = round2(shiftHours / 2);
      workedHours = round2(Math.max(timesHours || storedHours, halfShiftHours));
    }

    rows.push({
      id: String(e.id || e._id || ''),
      dateKey: eDateKey,
      workerId: wid,
      workerName,
      employeeCode: worker?.employeeCode || '',
      roleTitle,
      phone,
      wageType: worker?.wageType || 'DAILY',
      wageRate: round2(worker?.wageRate || 0),
      attendanceStatus: status,
      inTime,
      outTime,
      shiftInTime: worker?.shiftInTime || '09:00',
      shiftOutTime: worker?.shiftOutTime || '18:00',
      workedHours,
      overtimeHours: round2(e.overtimeHours || 0),
      overtimeAmount,
      baseWage,
      amount,
      note: e.note || '',
    });
  });

  rows.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
    return a.workerName.localeCompare(b.workerName);
  });

  const groupMap = new Map<string, RojgarAttendanceReportGroup>();
  const workerSummaryMap = new Map<string, RojgarAttendanceReportWorkerSummary>();
  let totalPresentCount = 0;
  let totalHalfDayCount = 0;
  let totalAbsentCount = 0;
  let totalLeaveCount = 0;
  let totalWorkedHours = 0;
  let totalOvertimeHours = 0;
  let totalOvertimeAmount = 0;
  let totalWage = 0;

  rows.forEach((row) => {
    if (!groupMap.has(row.dateKey)) {
      groupMap.set(row.dateKey, {
        dateKey: row.dateKey,
        rows: [],
        presentCount: 0,
        halfDayCount: 0,
        absentCount: 0,
        leaveCount: 0,
        workedHours: 0,
        overtimeHours: 0,
        overtimeAmount: 0,
        totalWage: 0,
      });
    }
    const group = groupMap.get(row.dateKey)!;
    group.rows.push(row);
    group.workedHours = round2(group.workedHours + row.workedHours);
    group.overtimeHours = round2(group.overtimeHours + row.overtimeHours);
    group.overtimeAmount = round2(group.overtimeAmount + row.overtimeAmount);
    group.totalWage = round2(group.totalWage + row.amount);

    if (!workerSummaryMap.has(row.workerId)) {
      workerSummaryMap.set(row.workerId, {
        workerId: row.workerId,
        name: row.workerName,
        roleTitle: row.roleTitle,
        phone: row.phone,
        wageType: row.wageType,
        wageRate: row.wageRate,
        presentDays: 0,
        halfDays: 0,
        absentDays: 0,
        leaveDays: 0,
        workedHours: 0,
        overtimeHours: 0,
        overtimeAmount: 0,
        totalWage: 0,
        totalDays: 0,
        effectiveDays: 0,
      });
    }
    const workerSummary = workerSummaryMap.get(row.workerId)!;
    workerSummary.workedHours = round2(workerSummary.workedHours + row.workedHours);
    workerSummary.overtimeHours = round2(workerSummary.overtimeHours + row.overtimeHours);
    workerSummary.overtimeAmount = round2(workerSummary.overtimeAmount + row.overtimeAmount);
    workerSummary.totalWage = round2(workerSummary.totalWage + row.amount);

    if (row.attendanceStatus === 'PRESENT') {
      totalPresentCount += 1;
      group.presentCount += 1;
      workerSummary.presentDays += 1;
    } else if (row.attendanceStatus === 'HALF_DAY') {
      totalHalfDayCount += 1;
      group.halfDayCount += 1;
      workerSummary.halfDays += 1;
    } else if (row.attendanceStatus === 'ABSENT') {
      totalAbsentCount += 1;
      group.absentCount += 1;
      workerSummary.absentDays += 1;
    } else if (row.attendanceStatus === 'LEAVE') {
      totalLeaveCount += 1;
      group.leaveCount += 1;
      workerSummary.leaveDays += 1;
    }

    totalWorkedHours = round2(totalWorkedHours + row.workedHours);
    totalOvertimeHours = round2(totalOvertimeHours + row.overtimeHours);
    totalOvertimeAmount = round2(totalOvertimeAmount + row.overtimeAmount);
    totalWage = round2(totalWage + row.amount);
  });

  const groups = Array.from(groupMap.values());
  const workerSummaries = Array.from(workerSummaryMap.values())
    .map((item) => ({
      ...item,
      totalDays: item.presentDays + item.halfDays + item.absentDays + item.leaveDays,
      effectiveDays: round2(item.presentDays + item.halfDays * 0.5),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const displayRangeLabel =
    range === 'custom' && (customStartDate || customEndDate)
      ? `${startKey || '…'} → ${endKey || '…'}`
      : rangeLabel;

  return {
    rangeLabel: displayRangeLabel,
    startDate: startKey,
    endDate: endKey,
    groups,
    rows,
    workerSummaries,
    summary: {
      recordCount: rows.length,
      dateCount: groups.length,
      workerCount: workerSummaries.length,
      presentCount: totalPresentCount,
      halfDayCount: totalHalfDayCount,
      absentCount: totalAbsentCount,
      leaveCount: totalLeaveCount,
      workedHours: totalWorkedHours,
      overtimeHours: totalOvertimeHours,
      overtimeAmount: totalOvertimeAmount,
      totalWage,
    },
  };
}

/**
 * Human-readable month label for a YYYY-MM key, e.g. "November 2026".
 */
export function formatRojgarMonthLabel(monthKey: string): string {
  const key = String(monthKey || '').trim();
  if (!/^\d{4}-\d{2}$/.test(key)) return key;
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Expand an inclusive YYYY-MM range, in ascending order, into month keys.
 */
export function enumerateRojgarMonthKeys(fromMonthKey: string, toMonthKey: string): string[] {
  const startKey = String(fromMonthKey || '').trim();
  const endKey = String(toMonthKey || '').trim();
  if (!/^\d{4}-\d{2}$/.test(startKey) || !/^\d{4}-\d{2}$/.test(endKey)) return [];
  const [startYear, startMonth] = startKey.split('-').map(Number);
  const [endYear, endMonth] = endKey.split('-').map(Number);
  let startIndex = startYear * 12 + (startMonth - 1);
  let endIndex = endYear * 12 + (endMonth - 1);
  if (startIndex > endIndex) [startIndex, endIndex] = [endIndex, startIndex];
  const keys: string[] = [];
  for (let index = startIndex; index <= endIndex; index += 1) {
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    keys.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return keys;
}

/**
 * Collect salary-register rows for one or more months and workers, tagging each
 * row with its own month so a single print batch can span multiple months.
 */
export function collectRojgarSalarySlipRows<
  W extends RojgarWorkerLike,
  E extends RojgarEntryLike,
>({
  workers = [],
  entries = [],
  monthKeys = [],
  workerIds = [],
  search = '',
}: {
  workers?: W[];
  entries?: E[];
  monthKeys?: string[];
  workerIds?: string[];
  search?: string;
} = {}): Array<RojgarSalaryRegisterRow & { monthKey: string; monthLabel: string }> {
  const wantedWorkerIds = new Set((workerIds || []).map((id) => String(id)));
  const output: Array<RojgarSalaryRegisterRow & { monthKey: string; monthLabel: string }> = [];
  (monthKeys || []).forEach((monthKey) => {
    const key = String(monthKey || '');
    if (!/^\d{4}-\d{2}$/.test(key)) return;
    const register = computeRojgarSalaryRegister({
      workers,
      entries,
      monthKey: key,
      search,
      statusFilter: 'ALL',
    });
    register.rows.forEach((row) => {
      if (wantedWorkerIds.size && !wantedWorkerIds.has(String(row.workerId))) return;
      output.push({
        ...row,
        monthKey: key,
        monthLabel: formatRojgarMonthLabel(key),
      });
    });
  });
  return output;
}

/**
 * Merge salary-register rows (possibly across months) into one summary.
 */
export function summarizeRojgarSalaryRegisterRows(
  rows: RojgarSalaryRegisterRow[] = []
): RojgarSalaryRegisterSummary {
  const seenWorkerIds = new Set<string>();
  const summary = (rows || []).reduce<RojgarSalaryRegisterSummary>(
    (acc, row) => {
      if (row.workerId !== undefined && row.workerId !== null) {
        const wid = String(row.workerId);
        if (wid) seenWorkerIds.add(wid);
      }
      acc.totalPresentDays += row.presentDays;
      acc.totalGross = round2(acc.totalGross + row.grossSalary);
      acc.totalAllowance = round2(acc.totalAllowance + row.allowance);
      acc.totalBonus = round2(acc.totalBonus + row.bonus);
      acc.totalPf = round2(acc.totalPf + row.pf);
      acc.totalTds = round2(acc.totalTds + row.tds);
      acc.totalEsic = round2(acc.totalEsic + row.esic);
      acc.totalPt = round2(acc.totalPt + row.pt);
      acc.totalDeduction = round2(acc.totalDeduction + row.deduction);
      acc.totalAdvance = round2(acc.totalAdvance + row.advance);
      acc.totalAllDeductions = round2(
        acc.totalAllDeductions +
          row.pf +
          row.tds +
          row.esic +
          row.pt +
          row.deduction +
          row.advance
      );
      acc.totalNet = round2(acc.totalNet + row.netSalary);
      return acc;
    },
    {
      workerCount: 0,
      totalPresentDays: 0,
      totalGross: 0,
      totalAllowance: 0,
      totalBonus: 0,
      totalPf: 0,
      totalTds: 0,
      totalEsic: 0,
      totalPt: 0,
      totalDeduction: 0,
      totalAdvance: 0,
      totalAllDeductions: 0,
      totalNet: 0,
    }
  );
  summary.workerCount = seenWorkerIds.size;
  return summary;
}
