import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import {
  ROJGAR_ATTENDANCE_STATUSES,
  ROJGAR_PAYMENT_MODES,
  computeAttendanceWage,
  computeMonthlyGrossWage,
  computeRojgarAttendanceReport,
  computeRojgarDeductions,
  computeRojgarDirectorySummary,
  computeRojgarPayrollSummary,
  computeRojgarSalaryRegister,
  collectRojgarSalarySlipRows,
  enumerateRojgarMonthKeys,
  formatRojgarMonthLabel,
  summarizeRojgarSalaryRegisterRows,
  computeShiftHours,
  formatHoursAsClock,
  addHoursToTime,
  resolveRojgarAttendanceTimes,
  computeWorkerBalanceFromEntries,
  computeWorkerLedgerStatement
} from '../shared/rojgarAutomation.js';

import {
  ROJGAR_ATTENDANCE_STATUSES as MOBILE_ATTENDANCE_STATUSES,
  ROJGAR_PAYMENT_MODES as MOBILE_PAYMENT_MODES,
  computeAttendanceWage as mobileComputeAttendanceWage,
  computeMonthlyGrossWage as mobileComputeMonthlyGrossWage,
  computeRojgarAttendanceReport as mobileComputeRojgarAttendanceReport,
  computeRojgarDeductions as mobileComputeRojgarDeductions,
  computeRojgarDirectorySummary as mobileComputeRojgarDirectorySummary,
  computeRojgarPayrollSummary as mobileComputeRojgarPayrollSummary,
  computeRojgarSalaryRegister as mobileComputeRojgarSalaryRegister,
  collectRojgarSalarySlipRows as mobileCollectRojgarSalarySlipRows,
  enumerateRojgarMonthKeys as mobileEnumerateRojgarMonthKeys,
  formatRojgarMonthLabel as mobileFormatRojgarMonthLabel,
  summarizeRojgarSalaryRegisterRows as mobileSummarizeRojgarSalaryRegisterRows,
  formatHoursAsClock as mobileFormatHoursAsClock,
  computeShiftHours as mobileComputeShiftHours,
  addHoursToTime as mobileAddHoursToTime,
  resolveRojgarAttendanceTimes as mobileResolveRojgarAttendanceTimes,
  computeWorkerBalanceFromEntries as mobileComputeWorkerBalanceFromEntries,
  computeWorkerLedgerStatement as mobileComputeWorkerLedgerStatement
} from '../mobile/src/utils/rojgarAutomation.ts';

import { buildRojgarSalarySlipHtml } from '../src/utils/rojgarSalarySlipPrint.js';
import { buildRojgarSalarySlipHtml as mobileBuildRojgarSalarySlipHtml } from '../mobile/src/utils/rojgarSalarySlipPrint.ts';

import {
  VALID_ROUTES,
  getRequestedRouteFromLocation,
  resolveAllowedTab
} from '../src/utils/authRouting.js';
import { isTabAllowedForRole } from '../src/utils/roles.js';
import { isTabAllowedForRole as mobileIsTabAllowedForRole } from '../mobile/src/utils/roles.ts';
import {
  ALL_SYNC_DOMAINS,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';
import {
  ALL_MOBILE_SYNC_DOMAINS,
  resolveSyncDomainsForTab as mobileResolveSyncDomainsForTab
} from '../mobile/src/utils/liveSync.ts';
import { buildWhatsAppRojgarMessage } from '../src/utils/whatsapp.js';
import {
  ROJGAR_ATTENDANCE_IMPORT_HEADERS,
  buildRojgarAttendanceSheetRows,
  normalizeRojgarImportDate,
  normalizeRojgarImportStatus,
  normalizeRojgarImportTime,
  parseRojgarAttendanceSheetRows,
  matchRojgarAttendanceImport
} from '../shared/rojgarAttendanceImport.js';
import { buildTableXlsxBlob, parseSpreadsheetBuffer } from '../src/utils/spreadsheet.js';
import {
  ROJGAR_ATTENDANCE_IMPORT_HEADERS as mobileAttendanceImportHeaders,
  buildRojgarAttendanceSheetRows as mobileBuildRojgarAttendanceSheetRows,
  normalizeRojgarImportDate as mobileNormalizeRojgarImportDate,
  normalizeRojgarImportStatus as mobileNormalizeRojgarImportStatus,
  normalizeRojgarImportTime as mobileNormalizeRojgarImportTime,
  parseRojgarAttendanceSheetRows as mobileParseRojgarAttendanceSheetRows,
  matchRojgarAttendanceImport as mobileMatchRojgarAttendanceImport
} from '../mobile/src/utils/rojgarAttendanceImport.ts';

import User from '../server/models/User.js';
import Settings from '../server/models/Settings.js';
import Subscription from '../server/models/Subscription.js';
import RojgarWorker from '../server/models/RojgarWorker.js';
import RojgarEntry from '../server/models/RojgarEntry.js';
import RojgarWorkerDocument from '../server/models/RojgarWorkerDocument.js';
import Expense from '../server/models/Expense.js';
import ExpenseCategory from '../server/models/ExpenseCategory.js';

const ROJGAR_TABS = ['rojgar', 'rojgar-ledger', 'rojgar-payroll'];

test('computeAttendanceWage & computeWorkerBalanceFromEntries calculate daily/monthly wages and match mobile', () => {
  assert.deepEqual(ROJGAR_ATTENDANCE_STATUSES, MOBILE_ATTENDANCE_STATUSES);
  assert.deepEqual(ROJGAR_PAYMENT_MODES, MOBILE_PAYMENT_MODES);

  const dailyPresentWeb = computeAttendanceWage({
    wageType: 'DAILY',
    wageRate: 600,
    attendanceStatus: 'PRESENT',
    overtimeHours: 2,
    overtimeAmount: 150
  });
  const dailyPresentMob = mobileComputeAttendanceWage({
    wageType: 'DAILY',
    wageRate: 600,
    attendanceStatus: 'PRESENT',
    overtimeHours: 2,
    overtimeAmount: 150
  });
  assert.deepEqual(dailyPresentWeb, dailyPresentMob);
  assert.equal(dailyPresentWeb.baseWage, 600);
  assert.equal(dailyPresentWeb.overtimeAmount, 150);
  assert.equal(dailyPresentWeb.totalEarned, 750);

  const monthlyHalfWeb = computeAttendanceWage({
    wageType: 'MONTHLY',
    wageRate: 15000,
    monthlyWorkingDays: 30,
    attendanceStatus: 'HALF_DAY',
    overtimeAmount: 50
  });
  const monthlyHalfMob = mobileComputeAttendanceWage({
    wageType: 'MONTHLY',
    wageRate: 15000,
    monthlyWorkingDays: 30,
    attendanceStatus: 'HALF_DAY',
    overtimeAmount: 50
  });
  assert.deepEqual(monthlyHalfWeb, monthlyHalfMob);
  assert.equal(monthlyHalfWeb.dailyEquivalent, 500);
  assert.equal(monthlyHalfWeb.baseWage, 250);
  assert.equal(monthlyHalfWeb.totalEarned, 300);

  const absentWeb = computeAttendanceWage({
    wageType: 'DAILY',
    wageRate: 600,
    attendanceStatus: 'ABSENT',
    overtimeAmount: 200
  });
  assert.equal(absentWeb.totalEarned, 0);

  const entries = [
    { id: 'e1', entryKind: 'OPENING', type: 'CREDIT', amount: 1000 },
    { id: 'e2', entryKind: 'ATTENDANCE', type: 'CREDIT', amount: 750 },
    { id: 'e3', entryKind: 'BONUS', type: 'CREDIT', amount: 250 },
    { id: 'e4', entryKind: 'ADVANCE', type: 'DEBIT', amount: 500 },
    { id: 'e5', entryKind: 'PAYOUT', type: 'DEBIT', amount: 800 },
    { id: 'e6', entryKind: 'DEDUCTION', type: 'DEBIT', amount: 100 }
  ];
  const balWeb = computeWorkerBalanceFromEntries(entries);
  const balMob = mobileComputeWorkerBalanceFromEntries(entries);
  assert.deepEqual(balWeb, balMob);
  assert.equal(balWeb.earnedTotal, 1000);
  assert.equal(balWeb.advanceTotal, 500);
  assert.equal(balWeb.paidTotal, 800);
  assert.equal(balWeb.deductionTotal, 100);
  assert.equal(balWeb.balance, 600);
});

test('computeShiftHours, hourly wages and statutory deductions match mobile', () => {
  assert.equal(computeShiftHours('09:00', '18:00'), 9);
  assert.equal(computeShiftHours('22:00', '06:00'), 8);
  assert.equal(computeShiftHours('09:00', '18:00', 60), 8);
  assert.equal(computeShiftHours('bad', '18:00'), 8);
  assert.equal(mobileComputeShiftHours('22:00', '06:00'), 8);
  assert.equal(computeShiftHours('09:00', '17:25'), 8.42);
  assert.equal(mobileComputeShiftHours('09:00', '17:25'), 8.42);
  assert.equal(formatHoursAsClock(computeShiftHours('09:00', '17:25')), '8:25');
  assert.equal(
    mobileFormatHoursAsClock(mobileComputeShiftHours('09:00', '17:25')),
    '8:25'
  );

  const hourlyWeb = computeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 100,
    attendanceStatus: 'PRESENT',
    workedHours: 7.5,
    shiftHours: 9
  });
  const hourlyMob = mobileComputeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 100,
    attendanceStatus: 'PRESENT',
    workedHours: 7.5,
    shiftHours: 9
  });
  assert.deepEqual(hourlyWeb, hourlyMob);
  assert.equal(hourlyWeb.dailyEquivalent, 750);
  assert.equal(hourlyWeb.baseWage, 750);
  assert.equal(hourlyWeb.workedHours, 7.5);

  const hourlyDefaultWeb = computeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 100,
    attendanceStatus: 'HALF_DAY',
    shiftHours: 9
  });
  const hourlyDefaultMob = mobileComputeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 100,
    attendanceStatus: 'HALF_DAY',
    shiftHours: 9
  });
  assert.deepEqual(hourlyDefaultWeb, hourlyDefaultMob);
  assert.equal(hourlyDefaultWeb.baseWage, 450);
  assert.equal(hourlyDefaultWeb.workedHours, 9);

  // Imported half days carry the half shift as worked hours; the wage must be
  // half of the full-day pay, not a quarter of it.
  const hourlyImportedHalfWeb = computeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 125,
    attendanceStatus: 'HALF_DAY',
    workedHours: 4,
    shiftHours: 8
  });
  const hourlyImportedHalfMob = mobileComputeAttendanceWage({
    wageType: 'HOURLY',
    wageRate: 125,
    attendanceStatus: 'HALF_DAY',
    workedHours: 4,
    shiftHours: 8
  });
  assert.deepEqual(hourlyImportedHalfWeb, hourlyImportedHalfMob);
  assert.equal(hourlyImportedHalfWeb.baseWage, 500);

  const grossInput = {
    wageType: 'HOURLY',
    wageRate: 100,
    shiftHours: 9,
    monthlyWorkingDays: 26
  };
  assert.equal(computeMonthlyGrossWage(grossInput), mobileComputeMonthlyGrossWage(grossInput));
  assert.equal(computeMonthlyGrossWage(grossInput), 23400);

  const deductionInput = {
    wageType: 'MONTHLY',
    wageRate: 20000,
    monthlyWorkingDays: 30,
    ptEnabled: true,
    ptAmount: 200,
    pfEnabled: true,
    pfPercent: 12,
    pfWageCeiling: 15000,
    tdsEnabled: true,
    tdsPercent: 1,
    esicEnabled: true,
    esicPercent: 0.75,
    esicWageCeiling: 21000,
    loanEnabled: true,
    loanInstallment: 500
  };
  const dedWeb = computeRojgarDeductions(deductionInput);
  const dedMob = mobileComputeRojgarDeductions(deductionInput);
  assert.deepEqual(dedWeb, dedMob);
  assert.equal(dedWeb.monthlyGross, 20000);
  assert.equal(dedWeb.pt, 200);
  assert.equal(dedWeb.pf, 1800);
  assert.equal(dedWeb.esic, 150);
  assert.equal(dedWeb.tds, 200);
  assert.equal(dedWeb.loan, 500);
  assert.equal(dedWeb.totalDeductions, 2850);
  assert.equal(dedWeb.netMonthly, 17150);

  const esicDed = computeRojgarDeductions({
    wageType: 'MONTHLY',
    wageRate: 10000,
    esicEnabled: true,
    esicPercent: 0.75,
    esicWageCeiling: 21000
  });
  assert.equal(esicDed.esic, 75);
});

test('computeRojgarDirectorySummary, computeWorkerLedgerStatement & computeRojgarPayrollSummary match mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const workers = [
    { id: 'w1', name: 'Rameshbhai', roleTitle: 'Karigar', wageType: 'DAILY', wageRate: 600, status: 'ACTIVE', balance: 400 },
    { id: 'w2', name: 'Suresh', roleTitle: 'Helper', wageType: 'MONTHLY', wageRate: 15000, monthlyWorkingDays: 30, status: 'ACTIVE', balance: -300 }
  ];
  const entries = [
    { id: 'r1', workerId: 'w1', date: '2026-10-28T12:00:00Z', dateKey: '2026-10-28', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'PRESENT', amount: 600, overtimeAmount: 0 },
    { id: 'r2', workerId: 'w1', date: '2026-11-20T12:00:00Z', dateKey: '2026-11-20', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'PRESENT', amount: 700, overtimeAmount: 100 },
    { id: 'r3', workerId: 'w1', date: '2026-11-20T14:00:00Z', dateKey: '2026-11-20', entryKind: 'PAYOUT', type: 'DEBIT', amount: 900, paymentMode: 'Cash' },
    { id: 'r4', workerId: 'w2', date: '2026-11-20T12:00:00Z', dateKey: '2026-11-20', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'HALF_DAY', amount: 250, overtimeAmount: 0 },
    { id: 'r5', workerId: 'w2', date: '2026-11-20T13:00:00Z', dateKey: '2026-11-20', entryKind: 'ADVANCE', type: 'DEBIT', amount: 550, paymentMode: 'UPI' }
  ];

  const dirWeb = computeRojgarDirectorySummary({ workers, entries, targetDateKey: '2026-11-20', now });
  const dirMob = mobileComputeRojgarDirectorySummary({ workers, entries, targetDateKey: '2026-11-20', now });
  assert.deepEqual(dirWeb, dirMob);
  assert.equal(dirWeb.summary.activeWorkers, 2);
  assert.equal(dirWeb.summary.todayMarkedCount, 2);
  assert.equal(dirWeb.summary.todayPresentCount, 1);
  assert.equal(dirWeb.summary.todayHalfDayCount, 1);
  assert.equal(dirWeb.summary.totalPayable, 400);
  assert.equal(dirWeb.summary.totalAdvance, 300);

  const ledWeb = computeWorkerLedgerStatement({
    worker: workers[0],
    entries: entries.filter((e) => e.workerId === 'w1'),
    range: 'this_month',
    now
  });
  const ledMob = mobileComputeWorkerLedgerStatement({
    worker: workers[0],
    entries: entries.filter((e) => e.workerId === 'w1'),
    range: 'this_month',
    now
  });
  assert.deepEqual(ledWeb, ledMob);
  assert.equal(ledWeb.summary.openingBalanceBeforeRange, 600);
  assert.equal(ledWeb.summary.totalCreditEarned, 700);
  assert.equal(ledWeb.summary.totalDebitPaid, 900);
  assert.equal(ledWeb.summary.closingBalance, 400);

  const payWeb = computeRojgarPayrollSummary({
    workers,
    entries,
    monthKey: '2026-11',
    range: 'month',
    now
  });
  const payMob = mobileComputeRojgarPayrollSummary({
    workers,
    entries,
    monthKey: '2026-11',
    range: 'month',
    now
  });
  assert.deepEqual(payWeb, payMob);
  assert.equal(payWeb.summary.totalEarned, 950);
  assert.equal(payWeb.summary.totalAdvance, 550);
  assert.equal(payWeb.summary.totalPayout, 900);
  assert.equal(payWeb.summary.totalPendingBalance, 400);

  const msgWeb = buildWhatsAppRojgarMessage(workers[0], ledWeb.summary, { storeName: 'Test Store', phone: '9876543210' });
  assert.match(msgWeb, /Rameshbhai/);
  assert.match(msgWeb, /Net Payable Due to You: ₹400\.00/);
  const mobileWaSrc = fs.readFileSync(path.resolve('mobile/src/utils/whatsapp.ts'), 'utf8');
  assert.match(mobileWaSrc, /export function buildWhatsAppRojgarMessage/);
});

test('Rojgar month summary exposes employee code, attendance, salary, Upad, bonus, deduction and net salary', () => {
  const now = new Date('2026-11-25T12:00:00Z');
  const workers = [
    { id: 'w1', employeeCode: 'EMP-001', name: 'Ramesh', roleTitle: 'Karigar', wageType: 'DAILY', wageRate: 600, status: 'ACTIVE' },
    { id: 'w2', employeeCode: 'EMP-002', name: 'Suresh', roleTitle: 'Helper', wageType: 'MONTHLY', wageRate: 15000, monthlyWorkingDays: 30, status: 'ACTIVE' }
  ];
  const entries = [
    { id: 'm1', workerId: 'w1', dateKey: '2026-11-05', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'PRESENT', amount: 600 },
    { id: 'm2', workerId: 'w1', dateKey: '2026-11-06', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'HALF_DAY', amount: 300 },
    { id: 'm3', workerId: 'w1', dateKey: '2026-11-10', entryKind: 'BONUS', type: 'CREDIT', amount: 200 },
    { id: 'm4', workerId: 'w1', dateKey: '2026-11-11', entryKind: 'ADVANCE', type: 'DEBIT', amount: 100 },
    { id: 'm5', workerId: 'w1', dateKey: '2026-11-12', entryKind: 'DEDUCTION', type: 'DEBIT', amount: 50 },
    { id: 'm6', workerId: 'w1', dateKey: '2026-11-15', entryKind: 'PAYOUT', type: 'DEBIT', amount: 200 }
  ];

  const web = computeRojgarPayrollSummary({ workers, entries, monthKey: '2026-11', range: 'month', now });
  const mobile = mobileComputeRojgarPayrollSummary({ workers, entries, monthKey: '2026-11', range: 'month', now });
  assert.deepEqual(web, mobile);

  const ramesh = web.rows.find((row) => row.workerId === 'w1');
  assert.equal(ramesh.employeeCode, 'EMP-001');
  assert.equal(ramesh.presentDays, 1);
  assert.equal(ramesh.halfDays, 1);
  assert.equal(ramesh.effectiveDays, 1.5);
  assert.equal(ramesh.wageEarned, 900);
  assert.equal(ramesh.bonusEarned, 200);
  assert.equal(ramesh.periodEarned, 1100);
  assert.equal(ramesh.advanceTaken, 100);
  assert.equal(ramesh.payoutDone, 200);
  assert.equal(ramesh.deductions, 50);
  assert.equal(ramesh.periodNet, 750);

  const suresh = web.rows.find((row) => row.workerId === 'w2');
  assert.equal(suresh.employeeCode, 'EMP-002');
  assert.equal(suresh.periodNet, 0);

  const webLedgerSrc = fs.readFileSync(path.resolve('src/components/RojgarLedgerScreen.jsx'), 'utf8');
  assert.match(webLedgerSrc, /computeRojgarPayrollSummary/);
  assert.match(webLedgerSrc, /Month Summary/);
  assert.match(webLedgerSrc, /Employee Code/);
  assert.match(webLedgerSrc, /Total Attendance/);
  assert.match(webLedgerSrc, /Net Salary/);
  assert.match(webLedgerSrc, /handleExportSummaryCsv/);

  const mobileLedgerSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarLedgerScreen.tsx'),
    'utf8'
  );
  assert.match(mobileLedgerSrc, /computeRojgarPayrollSummary/);
  assert.match(mobileLedgerSrc, /Month Summary/);
  assert.match(mobileLedgerSrc, /Employee Code|employeeCode/);
  assert.match(mobileLedgerSrc, /Total Attendance/);
  assert.match(mobileLedgerSrc, /Net Salary/);
});

test('computeRojgarSalaryRegister calculates statutory deductions, allowance, bonus and net salary and matches mobile', () => {
  const workers = [
    {
      id: 'w1',
      employeeCode: 'EMP-002',
      name: 'Suresh',
      roleTitle: 'Helper',
      wageType: 'MONTHLY',
      wageRate: 15000,
      monthlyWorkingDays: 30,
      status: 'ACTIVE',
      ptEnabled: true,
      ptAmount: 200,
      pfEnabled: true,
      pfPercent: 12,
      pfWageCeiling: 15000
    },
    {
      id: 'w2',
      employeeCode: 'EMP-001',
      name: 'Ramesh',
      roleTitle: 'Karigar',
      wageType: 'DAILY',
      wageRate: 600,
      status: 'ACTIVE',
      ptEnabled: true,
      ptAmount: 200,
      pfEnabled: true,
      pfPercent: 12,
      pfWageCeiling: 15000,
      tdsEnabled: true,
      tdsPercent: 1,
      esicEnabled: true,
      esicPercent: 0.75,
      esicWageCeiling: 21000,
      loanEnabled: true,
      loanInstallment: 500
    }
  ];

  const entries = Array.from({ length: 20 }, (_, index) => ({
    id: `att-${index}`,
    workerId: 'w2',
    dateKey: `2026-11-${String(index + 1).padStart(2, '0')}`,
    entryKind: 'ATTENDANCE',
    type: 'CREDIT',
    attendanceStatus: 'PRESENT',
    amount: 600
  }));
  entries.push(
    { id: 'bonus-1', workerId: 'w2', dateKey: '2026-11-21', entryKind: 'BONUS', type: 'CREDIT', amount: 500 },
    { id: 'ded-1', workerId: 'w2', dateKey: '2026-11-22', entryKind: 'DEDUCTION', type: 'DEBIT', amount: 100 },
    { id: 'adv-1', workerId: 'w2', dateKey: '2026-11-23', entryKind: 'ADVANCE', type: 'DEBIT', amount: 50 },
    { id: 'pay-1', workerId: 'w2', dateKey: '2026-11-24', entryKind: 'PAYOUT', type: 'DEBIT', amount: 100 }
  );

  const web = computeRojgarSalaryRegister({ workers, entries, monthKey: '2026-11' });
  const mobile = mobileComputeRojgarSalaryRegister({ workers, entries, monthKey: '2026-11' });
  assert.deepEqual(web, mobile);
  assert.equal(web.monthKey, '2026-11');

  const ramesh = web.rows[0];
  assert.equal(ramesh.employeeCode, 'EMP-001');
  assert.equal(ramesh.presentDays, 20);
  assert.equal(ramesh.grossSalary, 12000);
  assert.equal(ramesh.allowance, 0);
  assert.equal(ramesh.bonus, 500);
  assert.equal(ramesh.pf, 1440);
  assert.equal(ramesh.tds, 120);
  assert.equal(ramesh.esic, 90);
  assert.equal(ramesh.pt, 200);
  assert.equal(ramesh.loan, 500);
  assert.equal(ramesh.manualDeduction, 100);
  assert.equal(ramesh.deduction, 600);
  assert.equal(ramesh.totalDeductions, 2450);
  assert.equal(ramesh.advance, 50);
  assert.equal(ramesh.netSalary, 10000);

  const suresh = web.rows[1];
  assert.equal(suresh.employeeCode, 'EMP-002');
  assert.equal(suresh.grossSalary, 0);
  assert.equal(suresh.pf, 0);
  assert.equal(suresh.pt, 0);
  assert.equal(suresh.netSalary, 0);

  assert.deepEqual(web.summary, {
    workerCount: 2,
    totalPresentDays: 20,
    totalGross: 12000,
    totalAllowance: 0,
    totalBonus: 500,
    totalPf: 1440,
    totalTds: 120,
    totalEsic: 90,
    totalPt: 200,
    totalDeduction: 600,
    totalAdvance: 50,
    totalAllDeductions: 2500,
    totalNet: 10000
  });

  const webLedgerSrc = fs.readFileSync(path.resolve('src/components/RojgarLedgerScreen.jsx'), 'utf8');
  assert.match(webLedgerSrc, /collectRojgarSalarySlipRows/);
  assert.match(webLedgerSrc, /summarizeRojgarSalaryRegisterRows/);
  assert.match(webLedgerSrc, /registerFromMonth/);
  assert.match(webLedgerSrc, /registerToMonth/);
  assert.match(webLedgerSrc, /From Month/);
  assert.match(webLedgerSrc, /To Month/);
  assert.match(webLedgerSrc, /Monthly Salary Register/);
  assert.match(webLedgerSrc, /Print Register/);
  assert.match(webLedgerSrc, /handlePrintRegister/);
  assert.match(webLedgerSrc, /handleExportRegisterCsv/);
  assert.match(webLedgerSrc, /P Attendance/);
  assert.match(webLedgerSrc, /Gross Salary/);
  assert.match(webLedgerSrc, /Allowance/);

  const webPrintSrc = fs.readFileSync(path.resolve('src/utils/rojgarSalaryRegisterPrint.js'), 'utf8');
  assert.match(webPrintSrc, /@page \{ size: A4 landscape/);
  assert.match(webPrintSrc, /printRojgarSalaryRegister/);
  assert.match(webPrintSrc, /row\.advance/);
  assert.match(webPrintSrc, /row\.monthLabel/);
  assert.match(webPrintSrc, /labels\.month/);
  assert.match(webLedgerSrc, /totalAdvance/);

  const mobileLedgerSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarLedgerScreen.tsx'),
    'utf8'
  );
  assert.match(mobileLedgerSrc, /collectRojgarSalarySlipRows/);
  assert.match(mobileLedgerSrc, /summarizeRojgarSalaryRegisterRows/);
  assert.match(mobileLedgerSrc, /registerFromMonth/);
  assert.match(mobileLedgerSrc, /registerToMonth/);
  assert.match(mobileLedgerSrc, /From Month/);
  assert.match(mobileLedgerSrc, /To Month/);
  assert.match(mobileLedgerSrc, /Monthly Salary Register/);
  assert.match(mobileLedgerSrc, /Print Register/);
  assert.match(mobileLedgerSrc, /handlePrintRegister/);
  assert.match(mobileLedgerSrc, /P Attendance/);
  assert.match(mobileLedgerSrc, /Gross Salary/);
  assert.match(mobileLedgerSrc, /Allowance/);

  const mobilePrintSrc = fs.readFileSync(
    path.resolve('mobile/src/utils/rojgarSalaryRegisterPrint.ts'),
    'utf8'
  );
  assert.match(mobilePrintSrc, /@page \{ size: A4 landscape/);
  assert.match(mobilePrintSrc, /buildRojgarSalaryRegisterHtml/);
});

test('attendance forms capture In/Out times and show computed total hours', () => {
  const webSrc = fs.readFileSync(path.resolve('src/components/RojgarWorkersScreen.jsx'), 'utf8');
  assert.match(webSrc, /In Time/);
  assert.match(webSrc, /Out Time/);
  assert.match(webSrc, /Total Hours/);
  assert.match(webSrc, /In \/ Out/);
  assert.match(webSrc, /inTime/);
  assert.match(webSrc, /handleReportAttendanceSheetFile/);
  assert.match(webSrc, /rangeStartKey/);
  assert.match(webSrc, /rangeEndKey/);

  const mobileSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarWorkersScreen.tsx'),
    'utf8'
  );
  assert.match(mobileSrc, /In Time/);
  assert.match(mobileSrc, /Out Time/);
  assert.match(mobileSrc, /Total Hours/);
  assert.match(mobileSrc, /inTime/);
  assert.match(mobileSrc, /bulkTimes/);
  assert.match(mobileSrc, /handleReportAttendanceSheetImport/);
  assert.match(mobileSrc, /rangeStartKey/);
  assert.match(mobileSrc, /rangeEndKey/);
});

test('bulk salary slip row collection supports multiple months for one employee and matches mobile', () => {
  const workers = [
    {
      id: 'w1',
      employeeCode: 'EMP-001',
      name: 'Ramesh',
      roleTitle: 'Karigar',
      wageType: 'DAILY',
      wageRate: 600,
      status: 'ACTIVE'
    },
    {
      id: 'w2',
      employeeCode: 'EMP-002',
      name: 'Suresh',
      roleTitle: 'Helper',
      wageType: 'MONTHLY',
      wageRate: 15000,
      monthlyWorkingDays: 30,
      status: 'ACTIVE'
    }
  ];
  const entries = [
    ...Array.from({ length: 10 }, (_, index) => ({
      id: `nov-${index}`,
      workerId: 'w1',
      dateKey: `2026-11-${String(index + 1).padStart(2, '0')}`,
      entryKind: 'ATTENDANCE',
      type: 'CREDIT',
      attendanceStatus: 'PRESENT',
      amount: 600
    })),
    ...Array.from({ length: 4 }, (_, index) => ({
      id: `dec-${index}`,
      workerId: 'w1',
      dateKey: `2026-12-${String(index + 1).padStart(2, '0')}`,
      entryKind: 'ATTENDANCE',
      type: 'CREDIT',
      attendanceStatus: 'PRESENT',
      amount: 600
    }))
  ];

  const monthKeys = enumerateRojgarMonthKeys('2026-11', '2027-01');
  assert.deepEqual(monthKeys, ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(mobileEnumerateRojgarMonthKeys('2026-11', '2027-01'), monthKeys);
  assert.deepEqual(enumerateRojgarMonthKeys('2026-12', '2026-10'), ['2026-10', '2026-11', '2026-12']);
  assert.equal(formatRojgarMonthLabel('2026-11'), 'November 2026');
  assert.equal(mobileFormatRojgarMonthLabel('2026-11'), 'November 2026');

  const rows = collectRojgarSalarySlipRows({
    workers,
    entries,
    monthKeys,
    workerIds: ['w1']
  });
  const mobileRows = mobileCollectRojgarSalarySlipRows({
    workers,
    entries,
    monthKeys,
    workerIds: ['w1']
  });
  assert.deepEqual(rows, mobileRows);
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((row) => row.monthLabel),
    ['November 2026', 'December 2026', 'January 2027']
  );
  assert.deepEqual(
    rows.map((row) => row.workerId),
    ['w1', 'w1', 'w1']
  );
  assert.deepEqual(
    rows.map((row) => row.presentDays),
    [10, 4, 0]
  );

  const allRows = collectRojgarSalarySlipRows({ workers, entries, monthKeys });
  assert.equal(allRows.length, 6);

  const summary = summarizeRojgarSalaryRegisterRows(rows);
  const mobileSummary = mobileSummarizeRojgarSalaryRegisterRows(mobileRows);
  assert.deepEqual(summary, mobileSummary);
  assert.equal(summary.workerCount, 1);
  assert.equal(summary.totalPresentDays, 14);
  assert.equal(summary.totalGross, 8400);
  assert.equal(summary.totalNet, 8400);

  const multiMonthHtml = buildRojgarSalarySlipHtml({
    rows,
    store: { name: 'Ezo Store', address: 'Surat', phone: '9876543210' },
    labels: {
      title: 'Salary Slip',
      name: 'Name',
      employeeCode: 'Employee Code',
      role: 'Role',
      wageRate: 'Wage Rate',
      paidDays: 'Paid Days',
      attendance: 'Attendance',
      earnings: 'Earnings',
      deductions: 'Deductions',
      grossSalary: 'Gross Salary',
      allowance: 'Allowance',
      bonus: 'Bonus',
      pf: 'PF',
      tds: 'TDS',
      esic: 'ESIC',
      pt: 'PT',
      loan: 'Loan',
      otherDeduction: 'Other Deduction',
      advance: 'Upad',
      totalEarnings: 'Total Earnings',
      totalDeductions: 'Total Deductions',
      netPay: 'Net Pay',
      netPayInWords: 'Net Pay in Words',
      mobile: 'Mobile',
      generatedOn: 'Generated on',
      month: 'Month',
      hour: 'Hour',
      day: 'Day',
      presentAttendance: 'P Attendance',
      formula: 'Formula',
      statutoryNote: 'Statutory note',
      allowanceNote: 'Allowance note',
      employeeSignature: 'Employee Signature',
      authorisedSignatory: 'Authorised Signatory'
    }
  });
  assert.equal((multiMonthHtml.match(/class="slip"/g) || []).length, 3);
  assert.match(multiMonthHtml, /Salary Slip — November 2026/);
  assert.match(multiMonthHtml, /Salary Slip — December 2026/);
  assert.match(multiMonthHtml, /Salary Slip — January 2027/);
});

test('buildRojgarSalarySlipHtml prints a monthly salary slip per worker and matches mobile', () => {
  const labels = {
    title: 'Salary Slip',
    name: 'Name',
    employeeCode: 'Employee Code',
    role: 'Role',
    wageRate: 'Wage Rate',
    paidDays: 'Paid Days',
    attendance: 'Attendance',
    earnings: 'Earnings',
    deductions: 'Deductions',
    grossSalary: 'Gross Salary',
    allowance: 'Allowance',
    bonus: 'Bonus',
    pf: 'PF',
    tds: 'TDS',
    esic: 'ESIC',
    pt: 'PT',
    loan: 'Loan',
    otherDeduction: 'Other Deduction',
    advance: 'Upad',
    totalEarnings: 'Total Earnings',
    totalDeductions: 'Total Deductions',
    netPay: 'Net Pay',
    generatedOn: 'Generated on',
    month: 'Month',
    hour: 'Hour',
    day: 'Day',
    presentAttendance: 'P Attendance',
    formula: 'Net Salary = Gross Salary + Allowance + Bonus - PF - TDS - ESIC - PT - Deduction',
    statutoryNote: 'Statutory deductions are calculated on gross salary.',
    allowanceNote: 'Allowance includes overtime earnings.',
    employeeSignature: 'Employee Signature',
    authorisedSignatory: 'Authorised Signatory'
  };

  const row = {
    workerId: 'w1',
    employeeCode: 'EMP-001',
    name: 'Rameshbhai',
    phone: '9876543210',
    roleTitle: 'Karigar',
    wageType: 'DAILY',
    wageRate: 600,
    status: 'ACTIVE',
    presentDays: 20,
    halfDays: 0,
    absentDays: 2,
    leaveDays: 0,
    effectiveDays: 20,
    grossSalary: 12000,
    allowance: 150,
    bonus: 500,
    pf: 1440,
    tds: 120,
    esic: 90,
    pt: 200,
    loan: 500,
    manualDeduction: 100,
    deduction: 600,
    advance: 0,
    totalDeductions: 2450,
    netSalary: 10200
  };

  const webHtml = buildRojgarSalarySlipHtml({
    rows: [row],
    monthLabel: 'November 2026',
    storeName: 'Ezo Store',
    labels
  });
  const mobileHtml = mobileBuildRojgarSalarySlipHtml({
    rows: [row],
    monthLabel: 'November 2026',
    storeName: 'Ezo Store',
    labels
  });
  assert.equal(webHtml, mobileHtml);
  assert.match(webHtml, /@page \{ size: A4 portrait/);
  assert.match(webHtml, /break-inside: avoid/);
  assert.doesNotMatch(webHtml, /page-break-after:\s*always/);
  assert.match(webHtml, /Salary Slip — November 2026/);
  assert.match(webHtml, /Rameshbhai/);
  assert.match(webHtml, /EMP-001/);
  assert.match(webHtml, /₹12,000\.00/);
  assert.match(webHtml, /₹12,650\.00/);
  assert.match(webHtml, /₹10,200\.00/);
  assert.match(webHtml, /Employee Signature/);
  assert.match(webHtml, /Authorised Signatory/);
  assert.equal((webHtml.match(/class="slip"/g) || []).length, 1);

  const twoSlips = buildRojgarSalarySlipHtml({
    rows: [row, { ...row, workerId: 'w2', name: '<Suresh>' }],
    monthLabel: 'November 2026',
    storeName: 'Ezo Store',
    labels
  });
  assert.equal((twoSlips.match(/class="slip"/g) || []).length, 2);
  assert.match(twoSlips, /&lt;Suresh&gt;/);
  assert.doesNotMatch(twoSlips, /<Suresh>/);

  // Company branding, logo, mobile number and net pay in words appear on the A4 slip.
  const brandedOptions = {
    rows: [{ ...row, monthLabel: 'December 2026' }],
    store: {
      name: 'Ezo Store',
      address: '12 MG Road, Surat',
      phone: '9876543210',
      logoUrl: 'data:image/png;base64,logo'
    },
    labels: { ...labels, netPayInWords: 'Net Pay in Words', mobile: 'Mobile' }
  };
  const brandedWeb = buildRojgarSalarySlipHtml(brandedOptions);
  const brandedMobile = mobileBuildRojgarSalarySlipHtml(brandedOptions);
  assert.equal(brandedWeb, brandedMobile);
  assert.match(brandedWeb, /class="logo" src="data:image\/png;base64,logo"/);
  assert.match(brandedWeb, /12 MG Road, Surat/);
  assert.match(brandedWeb, /Mobile: 9876543210/);
  assert.match(brandedWeb, /Net Pay in Words/);
  assert.match(brandedWeb, /Ten Thousand Two Hundred Rupees Only/);
  assert.match(brandedWeb, /Salary Slip — December 2026/);
  assert.match(brandedWeb, /@page \{ size: A4 portrait/);

  // A single batch can mix months because each row carries its own monthLabel.
  const multiMonth = buildRojgarSalarySlipHtml({
    rows: [
      { ...row, monthLabel: 'November 2026' },
      { ...row, monthLabel: 'December 2026' }
    ],
    store: { name: 'Ezo Store' },
    labels
  });
  assert.equal((multiMonth.match(/class="slip"/g) || []).length, 2);
  assert.match(multiMonth, /Salary Slip — November 2026/);
  assert.match(multiMonth, /Salary Slip — December 2026/);

  const webLedgerSrc = fs.readFileSync(path.resolve('src/components/RojgarLedgerScreen.jsx'), 'utf8');
  assert.match(webLedgerSrc, /printRojgarSalarySlips/);
  assert.match(webLedgerSrc, /handlePrintAllSlips/);
  assert.match(webLedgerSrc, /Print Slips/);
  assert.match(webLedgerSrc, /Print Slip/);
  assert.match(webLedgerSrc, /Bulk Slips/);
  assert.match(webLedgerSrc, /handlePrintBulkSlips/);

  const mobileLedgerSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarLedgerScreen.tsx'),
    'utf8'
  );
  assert.match(mobileLedgerSrc, /buildRojgarSalarySlipHtml/);
  assert.match(mobileLedgerSrc, /Print Slips/);
  assert.match(mobileLedgerSrc, /Print Slip/);
  assert.match(mobileLedgerSrc, /Bulk Slips/);
  assert.match(mobileLedgerSrc, /handlePrintBulkSlips/);
});

test('computeRojgarAttendanceReport builds a date-wise worker register and matches mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const workers = [
    { id: 'w1', name: 'Rameshbhai', employeeCode: 'EMP-001', roleTitle: 'Karigar', wageType: 'DAILY', wageRate: 600, phone: '9876543210', status: 'ACTIVE' },
    { id: 'w2', name: 'Suresh', roleTitle: 'Helper', wageType: 'MONTHLY', wageRate: 15000, monthlyWorkingDays: 30, phone: '', status: 'ACTIVE' }
  ];
  const entries = [
    { id: 'a1', workerId: 'w1', dateKey: '2026-11-18', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'PRESENT', baseWage: 600, inTime: '09:00', outTime: '17:25', workedHours: 8, overtimeHours: 2, overtimeAmount: 150, amount: 750, note: 'Site A' },
    { id: 'a2', workerId: 'w2', dateKey: '2026-11-18', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'ABSENT', baseWage: 0, amount: 0 },
    { id: 'a3', workerId: 'w1', dateKey: '2026-11-20', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'HALF_DAY', baseWage: 300, workedHours: 4, amount: 300 },
    { id: 'a4', workerId: 'w2', dateKey: '2026-11-20', entryKind: 'ATTENDANCE', type: 'CREDIT', attendanceStatus: 'LEAVE', baseWage: 0, amount: 0 },
    { id: 'a5', workerId: 'w1', dateKey: '2026-11-20', entryKind: 'PAYOUT', type: 'DEBIT', amount: 500, paymentMode: 'Cash' }
  ];

  const web = computeRojgarAttendanceReport({ workers, entries, range: 'this_month', now });
  const mobile = mobileComputeRojgarAttendanceReport({ workers, entries, range: 'this_month', now });
  assert.deepEqual(web, mobile);

  assert.equal(web.groups.length, 2);
  assert.equal(web.groups[0].dateKey, '2026-11-20', 'newest attendance date should come first');
  assert.equal(web.groups[0].rows.length, 2);
  assert.equal(web.groups[1].rows[0].workerName, 'Rameshbhai');
  assert.equal(web.summary.recordCount, 4);
  assert.equal(web.summary.presentCount, 1);
  assert.equal(web.summary.halfDayCount, 1);
  assert.equal(web.summary.absentCount, 1);
  assert.equal(web.summary.leaveCount, 1);
  assert.equal(web.summary.overtimeHours, 2);
  assert.equal(web.summary.overtimeAmount, 150);
  assert.equal(web.summary.totalWage, 1050);
  assert.equal(web.summary.workerCount, 2);

  const timedRow = web.rows.find((row) => row.workerId === 'w1' && row.dateKey === '2026-11-18');
  assert.equal(timedRow.employeeCode, 'EMP-001');
  assert.equal(timedRow.inTime, '09:00');
  assert.equal(timedRow.outTime, '17:25');
  const untimedRow = web.rows.find((row) => row.workerId === 'w1' && row.dateKey === '2026-11-20');
  assert.equal(untimedRow.inTime, '');
  assert.equal(untimedRow.outTime, '');

  const ramesh = web.workerSummaries.find((row) => row.workerId === 'w1');
  assert.equal(ramesh.presentDays, 1);
  assert.equal(ramesh.halfDays, 1);
  assert.equal(ramesh.effectiveDays, 1.5);
  assert.equal(ramesh.totalWage, 1050);

  const onlyRameshPresent = computeRojgarAttendanceReport({
    workers,
    entries,
    range: 'this_month',
    now,
    workerId: 'w1',
    statusFilter: ['PRESENT']
  });
  assert.equal(onlyRameshPresent.rows.length, 1);
  assert.equal(onlyRameshPresent.rows[0].id, 'a1');

  const searchFiltered = computeRojgarAttendanceReport({
    workers,
    entries,
    range: 'this_month',
    now,
    search: 'karigar'
  });
  assert.equal(searchFiltered.rows.length, 2);
  assert.ok(searchFiltered.rows.every((row) => row.workerId === 'w1'));

  const customRange = computeRojgarAttendanceReport({
    workers,
    entries,
    range: 'custom',
    customStartDate: '2026-11-18',
    customEndDate: '2026-11-18',
    now
  });
  assert.equal(customRange.groups.length, 1);
  assert.equal(customRange.groups[0].dateKey, '2026-11-18');
  assert.equal(customRange.workerSummaries.length, 2);
  assert.equal(customRange.summary.totalWage, 750);

  const joinedWorkers = [
    { ...workers[0], joiningDate: '2026-11-19' },
    { ...workers[1], joiningDate: '2026-11-01' }
  ];
  const dirBeforeJoining = computeRojgarDirectorySummary({
    workers: joinedWorkers,
    entries,
    targetDateKey: '2026-11-18',
    now
  });
  const dirBeforeJoiningMobile = mobileComputeRojgarDirectorySummary({
    workers: joinedWorkers,
    entries,
    targetDateKey: '2026-11-18',
    now
  });
  assert.deepEqual(dirBeforeJoining, dirBeforeJoiningMobile);
  assert.equal(dirBeforeJoining.workers[0].joiningDateKey, '2026-11-19');
  assert.equal(dirBeforeJoining.workers[0].joinedOnTargetDate, false);
  assert.equal(dirBeforeJoining.workers[1].joinedOnTargetDate, true);

  const dirOnJoiningDate = computeRojgarDirectorySummary({
    workers: joinedWorkers,
    entries,
    targetDateKey: '2026-11-19',
    now
  });
  assert.equal(dirOnJoiningDate.workers[0].joinedOnTargetDate, true);

  const reportBeforeJoining = computeRojgarAttendanceReport({
    workers: joinedWorkers,
    entries,
    range: 'this_month',
    now
  });
  const reportBeforeJoiningMobile = mobileComputeRojgarAttendanceReport({
    workers: joinedWorkers,
    entries,
    range: 'this_month',
    now
  });
  assert.deepEqual(reportBeforeJoining, reportBeforeJoiningMobile);
  assert.equal(reportBeforeJoining.rows.length, 3, 'rows before the joining date must be excluded');
  assert.equal(reportBeforeJoining.summary.totalWage, 300);

  const workersSrc = fs.readFileSync(path.resolve('src/components/RojgarWorkersScreen.jsx'), 'utf8');
  assert.match(workersSrc, /computeRojgarAttendanceReport/);
  assert.match(workersSrc, /Attendance Report/);
  assert.match(workersSrc, /Date-wise Attendance/);
  assert.match(workersSrc, /handleExportAttendanceReportCsv/);
  assert.match(workersSrc, /Export CSV/);
  assert.match(workersSrc, /joinedOnTargetDate/);
  assert.match(workersSrc, /Attendance cannot be marked before the joining date/);
  assert.match(workersSrc, /Mark All Present/);
  assert.match(workersSrc, /Mark All Absent/);

  const mobileWorkersSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarWorkersScreen.tsx'),
    'utf8'
  );
  assert.match(mobileWorkersSrc, /computeRojgarAttendanceReport/);
  assert.match(mobileWorkersSrc, /Attendance Report/);
  assert.match(mobileWorkersSrc, /Date-wise Attendance/);
  assert.match(mobileWorkersSrc, /handleExportAttendanceReportCsv/);
  assert.match(mobileWorkersSrc, /joinedOnTargetDate/);
  assert.match(mobileWorkersSrc, /Attendance cannot be marked before the joining date/);
  assert.match(mobileWorkersSrc, /Bulk Attendance/);
  assert.match(mobileWorkersSrc, /bulkStatuses/);
  assert.match(mobileWorkersSrc, /handleBulkSetAll/);
  assert.match(mobileWorkersSrc, /handleSaveBulkAttendance/);
  assert.match(mobileWorkersSrc, /Attendance saved for \{\{count\}\} workers\./);
});

test('half-day attendance without punches shows half-shift timing and matches mobile', () => {
  assert.equal(addHoursToTime('09:00', 4.5), '13:30');
  assert.equal(addHoursToTime('22:00', 4.5), '02:30');
  assert.equal(addHoursToTime('09:00', -4.5), '04:30');
  assert.equal(addHoursToTime('09:00', 0), '09:00');

  const present = resolveRojgarAttendanceTimes({ attendanceStatus: 'PRESENT' });
  assert.deepEqual(present, { inTime: '09:00', outTime: '18:00', usesShiftTime: true });

  const halfDay = resolveRojgarAttendanceTimes({ attendanceStatus: 'HALF_DAY' });
  assert.deepEqual(halfDay, { inTime: '09:00', outTime: '13:30', usesShiftTime: true });

  const overnightHalfDay = resolveRojgarAttendanceTimes({
    attendanceStatus: 'HALF_DAY',
    shiftInTime: '22:00',
    shiftOutTime: '06:00'
  });
  assert.deepEqual(overnightHalfDay, { inTime: '22:00', outTime: '02:00', usesShiftTime: true });

  const punched = resolveRojgarAttendanceTimes({
    attendanceStatus: 'HALF_DAY',
    inTime: '10:00',
    outTime: '14:00'
  });
  assert.deepEqual(punched, { inTime: '10:00', outTime: '14:00', usesShiftTime: false });

  const absent = resolveRojgarAttendanceTimes({ attendanceStatus: 'ABSENT' });
  assert.deepEqual(absent, { inTime: '', outTime: '', usesShiftTime: false });

  assert.equal(mobileAddHoursToTime('09:00', 4.5), addHoursToTime('09:00', 4.5));
  assert.deepEqual(
    mobileResolveRojgarAttendanceTimes({ attendanceStatus: 'HALF_DAY' }),
    halfDay
  );

  const workers = [
    { id: 'w1', name: 'Ramesh', wageType: 'DAILY', wageRate: 600, status: 'ACTIVE' }
  ];
  const entries = [
    {
      id: 'a1',
      workerId: 'w1',
      dateKey: '2026-11-20',
      entryKind: 'ATTENDANCE',
      type: 'CREDIT',
      attendanceStatus: 'HALF_DAY',
      baseWage: 300,
      amount: 300
    }
  ];
  const report = computeRojgarAttendanceReport({
    workers,
    entries,
    range: 'this_month',
    now: new Date('2026-11-20T12:00:00Z')
  });
  const row = report.rows[0];
  assert.equal(row.inTime, '');
  assert.equal(row.workedHours, 4.5);
  assert.deepEqual(resolveRojgarAttendanceTimes(row), {
    inTime: '09:00',
    outTime: '13:30',
    usesShiftTime: true
  });

  const workersSrc = fs.readFileSync(path.resolve('src/components/RojgarWorkersScreen.jsx'), 'utf8');
  assert.match(workersSrc, /resolveRojgarAttendanceTimes/);

  const mobileWorkersSrc = fs.readFileSync(
    path.resolve('mobile/src/screens/RojgarWorkersScreen.tsx'),
    'utf8'
  );
  assert.match(mobileWorkersSrc, /resolveRojgarAttendanceTimes/);
});

test('Rojgar routes, RBAC roles, and liveSync domains stay aligned across Web and Mobile', () => {
  for (const tab of ROJGAR_TABS) {
    assert.equal(VALID_ROUTES.includes(tab), true, `Expected ${tab} in VALID_ROUTES`);
    assert.equal(getRequestedRouteFromLocation(`/${tab}`, ''), tab);
    assert.equal(resolveAllowedTab(tab, 'admin'), tab);
    assert.equal(resolveAllowedTab(tab, 'cashier'), 'pos');
    assert.equal(isTabAllowedForRole(tab, 'superAdmin'), true);
    assert.equal(isTabAllowedForRole(tab, 'admin'), true);
    assert.equal(isTabAllowedForRole(tab, 'manager'), true);
    assert.equal(isTabAllowedForRole(tab, 'accountant'), true);
    assert.equal(isTabAllowedForRole(tab, 'cashier'), false);
    assert.equal(mobileIsTabAllowedForRole(tab, 'admin'), true);
    assert.equal(mobileIsTabAllowedForRole(tab, 'cashier'), false);
    assert.ok(resolveSyncDomainsForTab(tab).includes('rojgarWorkers'));
    assert.ok(mobileResolveSyncDomainsForTab(tab).includes('rojgarWorkers'));
  }

  assert.ok(ALL_SYNC_DOMAINS.includes('rojgarWorkers'));
  assert.ok(ALL_SYNC_DOMAINS.includes('rojgarEntries'));
  assert.ok(ALL_MOBILE_SYNC_DOMAINS.includes('rojgarWorkers'));
  assert.ok(ALL_MOBILE_SYNC_DOMAINS.includes('rojgarEntries'));
  assert.deepEqual(resolveSyncDomainsForScope('rojgar'), [
    'rojgarWorkers',
    'rojgarEntries',
    'expenses',
    'expenseCategories',
    'stats'
  ]);
});

test('Rojgar worker salary bank settings and Pay/Upad forms prompt for the paying bank and default to the default bank account', () => {
  const appSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  const workersSrc = fs.readFileSync(path.resolve('src/components/RojgarWorkersScreen.jsx'), 'utf8');
  const ledgerSrc = fs.readFileSync(path.resolve('src/components/RojgarLedgerScreen.jsx'), 'utf8');
  const payrollSrc = fs.readFileSync(path.resolve('src/components/RojgarPayrollScreen.jsx'), 'utf8');
  const mobileAppSrc = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  const mobileWorkersSrc = fs.readFileSync(path.resolve('mobile/src/screens/RojgarWorkersScreen.tsx'), 'utf8');
  const mobileLedgerSrc = fs.readFileSync(path.resolve('mobile/src/screens/RojgarLedgerScreen.tsx'), 'utf8');
  const mobilePayrollSrc = fs.readFileSync(path.resolve('mobile/src/screens/RojgarPayrollScreen.tsx'), 'utf8');
  const workerFormSrc = fs.readFileSync(path.resolve('src/components/RojgarWorkerFormModal.jsx'), 'utf8');
  const workerModel = fs.readFileSync(path.resolve('server/models/RojgarWorker.js'), 'utf8');
  const entryModel = fs.readFileSync(path.resolve('server/models/RojgarEntry.js'), 'utf8');
  const expenseModel = fs.readFileSync(path.resolve('server/models/Expense.js'), 'utf8');
  const serviceSrc = fs.readFileSync(path.resolve('server/utils/rojgarService.js'), 'utf8');
  const cashBankSrc = fs.readFileSync(path.resolve('shared/cashBankAutomation.js'), 'utf8');

  for (const src of [
    workersSrc,
    ledgerSrc,
    payrollSrc,
    mobileWorkersSrc,
    mobileLedgerSrc,
    mobilePayrollSrc
  ]) {
    assert.match(src, /PaymentAccountSelector/);
    assert.match(src, /resolveSelectedAccountPayload\(financialAccounts/);
    assert.match(src, /accountId: paymentAccount\.paymentAccountId/);
    assert.match(src, /accountName: paymentAccount\.paymentAccountName/);
  }

  const appRojgarBlocks = appSrc.match(/<Rojgar(?:Workers|Ledger|Payroll)Screen[\s\S]*?\/>/g) || [];
  assert.equal(appRojgarBlocks.length, 3);
  for (const block of appRojgarBlocks) {
    assert.match(block, /financialAccounts=\{effectiveInvoiceFinancialAccounts\}/);
  }
  const mobileRojgarBlocks = mobileAppSrc.match(/<Rojgar(?:Workers|Ledger|Payroll)Screen[\s\S]*?\/>/g) || [];
  assert.equal(mobileRojgarBlocks.length, 3);
  for (const block of mobileRojgarBlocks) {
    assert.match(block, /financialAccounts=\{effectiveInvoiceFinancialAccounts\}/);
  }

  assert.match(entryModel, /accountId: \{ type: String, default: '' \}/);
  assert.match(entryModel, /accountName: \{ type: String, default: '', trim: true \}/);
  assert.match(expenseModel, /accountId: \{ type: String, default: '' \}/);
  assert.match(serviceSrc, /buildPaymentAccountFields/);
  assert.match(serviceSrc, /accountId: entry\.accountId \|\| ''/);
  assert.match(cashBankSrc, /resolveAccountRef\(exp\.accountId, ch\)/);

  // Worker salary settings choose the paying bank once, then Pay Salary / Rojgar reuses it.
  assert.match(workerModel, /salaryAccountId: \{ type: String, default: '' \}/);
  assert.match(workerModel, /salaryAccountName: \{ type: String, default: '', trim: true \}/);
  assert.match(workerFormSrc, /PaymentAccountSelector/);
  assert.match(workerFormSrc, /salaryAccountId: salaryAccount\.paymentAccountId/);
  assert.match(workerFormSrc, /salaryAccountName: salaryAccount\.paymentAccountName/);
  assert.match(workerFormSrc, /financialAccounts=\{financialAccounts\}/);
  assert.match(serviceSrc, /salaryAccountId/);
  assert.match(serviceSrc, /salaryAccountName/);
  assert.match(workersSrc, /worker\.salaryPaymentMode/);
  assert.match(workersSrc, /worker\.salaryAccountId/);
  assert.match(ledgerSrc, /selectedWorker\.salaryPaymentMode/);
  assert.match(ledgerSrc, /selectedWorker\.salaryAccountId/);
  assert.match(payrollSrc, /worker\?\.salaryPaymentMode/);
  assert.match(payrollSrc, /worker\?\.salaryAccountId/);
  assert.match(mobileWorkersSrc, /w\.salaryPaymentMode/);
  assert.match(mobileWorkersSrc, /w\.salaryAccountId/);
  assert.match(mobileLedgerSrc, /selectedWorker\.salaryPaymentMode/);
  assert.match(mobileLedgerSrc, /selectedWorker\.salaryAccountId/);
  assert.match(mobilePayrollSrc, /worker\?\.salaryPaymentMode/);
  assert.match(mobilePayrollSrc, /worker\?\.salaryAccountId/);
});

test('End-to-end Rojgar API enforces subscription gating, RBAC, IDOR, employee codes, profile validation, hourly attendance, documents, guarded delete, and linked Expense sync/cleanup', async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-rojgar-secret-key';
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const storeAId = new mongoose.Types.ObjectId();
  const storeBId = new mongoose.Types.ObjectId();
  const cashierAId = new mongoose.Types.ObjectId();

  const usersStore = [
    {
      _id: storeAId,
      name: 'Store A Admin',
      username: 'storea_rojgar',
      email: 'storea_rojgar@example.com',
      password: await bcrypt.hash('pass1234', 10),
      role: 'admin',
      isVerified: true,
      isActive: true
    },
    {
      _id: storeBId,
      name: 'Store B Admin',
      username: 'storeb_rojgar',
      email: 'storeb_rojgar@example.com',
      password: await bcrypt.hash('pass1234', 10),
      role: 'admin',
      isVerified: true,
      isActive: true
    },
    {
      _id: cashierAId,
      name: 'Cashier A',
      username: 'cashiera_rojgar',
      email: '',
      password: await bcrypt.hash('pass1234', 10),
      role: 'cashier',
      ownerId: storeAId,
      isVerified: true,
      isActive: true
    }
  ];

  const subscriptionsStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      planTier: 'base',
      billingCycle: '3m',
      status: 'active',
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2027-12-31T00:00:00Z')
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeBId,
      planTier: 'standard',
      billingCycle: '3m',
      status: 'active',
      startsAt: new Date('2026-01-01T00:00:00Z'),
      endsAt: new Date('2027-12-31T00:00:00Z')
    }
  ];

  const settingsStore = [];
  const workersStore = [];
  const entriesStore = [];
  const workerDocumentsStore = [];
  const expensesStore = [];
  const categoriesStore = [];

  const matchQuery = (doc, query = {}) => {
    if (!query || Object.keys(query).length === 0) return true;
    for (const [key, val] of Object.entries(query)) {
      if (key === '$or') {
        if (!val.some((clause) => matchQuery(doc, clause))) return false;
        continue;
      }
      if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
        if ('$in' in val) {
          if (!val.$in.map(String).includes(String(doc[key]))) return false;
          continue;
        }
        if ('$regex' in val) {
          const re = new RegExp(val.$regex, val.$options || '');
          if (!re.test(String(doc[key] || ''))) return false;
          continue;
        }
      }
      if (String(doc[key] ?? '') !== String(val ?? '')) return false;
    }
    return true;
  };

  const makeQuery = (rows) => {
    const q = {
      sort() {
        return q;
      },
      limit() {
        return q;
      },
      lean() {
        return q;
      },
      then(resolve, reject) {
        return Promise.resolve(rows).then(resolve, reject);
      }
    };
    return q;
  };

  const wrapDoc = (store, raw) => {
    const wrapped = {
      ...raw,
      id: String(raw._id),
      async save() {
        const idx = store.findIndex((item) => String(item._id) === String(this._id));
        const nextRaw = { ...this };
        delete nextRaw.save;
        delete nextRaw.toJSON;
        if (idx >= 0) store[idx] = nextRaw;
        else store.push(nextRaw);
        return this;
      },
      toJSON() {
        const out = { ...this, id: String(this._id) };
        delete out.save;
        delete out.toJSON;
        return out;
      }
    };
    return wrapped;
  };

  const wrapUserDoc = (raw) => ({
    ...wrapDoc(usersStore, raw),
    async comparePassword(candidate) {
      return Boolean(this.password) && bcrypt.compare(candidate, this.password);
    }
  });

  const mocks = [
    mock.method(User, 'findOne', async (q) => {
      const found = usersStore.find((u) => matchQuery(u, q));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(User, 'findById', async (id) => {
      const found = usersStore.find((u) => String(u._id) === String(id));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(Subscription, 'findOne', async (q) => {
      const found = subscriptionsStore.find((s) => matchQuery(s, q));
      return found ? wrapDoc(subscriptionsStore, found) : null;
    }),
    mock.method(Settings, 'findOne', (q) => {
      const found = settingsStore.find((s) => matchQuery(s, q));
      return makeQuery(found ? wrapDoc(settingsStore, found) : null);
    }),
    mock.method(Settings, 'findOneAndUpdate', async (q, update) => {
      let idx = settingsStore.findIndex((s) => matchQuery(s, q));
      if (idx < 0) {
        const created = {
          _id: new mongoose.Types.ObjectId(),
          userId: q.userId,
          expensePrefix: 'EXP',
          expenseCounter: 1000,
          rojgarPrefix: 'ROJ',
          rojgarCounter: 1000
        };
        if (update?.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            created[k] = (Number(created[k]) || 1000) + v;
          }
        }
        settingsStore.push(created);
        return wrapDoc(settingsStore, created);
      }
      if (update?.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          settingsStore[idx][k] = (Number(settingsStore[idx][k]) || 1000) + v;
        }
      }
      return wrapDoc(settingsStore, settingsStore[idx]);
    }),
    mock.method(RojgarWorker, 'find', (q) =>
      makeQuery(workersStore.filter((w) => matchQuery(w, q)).map((w) => wrapDoc(workersStore, w)))
    ),
    mock.method(RojgarWorker, 'findOne', async (q) => {
      const found = workersStore.find((w) => matchQuery(w, q));
      return found ? wrapDoc(workersStore, found) : null;
    }),
    mock.method(RojgarWorker, 'findById', async (id) => {
      const found = workersStore.find((w) => String(w._id) === String(id));
      return found ? wrapDoc(workersStore, found) : null;
    }),
    mock.method(RojgarWorker, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      workersStore.push(doc);
      return wrapDoc(workersStore, doc);
    }),
    mock.method(RojgarWorker, 'findOneAndUpdate', async (q, update) => {
      const idx = workersStore.findIndex((w) => matchQuery(w, q));
      if (idx < 0) return null;
      workersStore[idx] = { ...workersStore[idx], ...(update?.$set || update), updatedAt: new Date() };
      return wrapDoc(workersStore, workersStore[idx]);
    }),
    mock.method(RojgarWorker, 'deleteOne', async (q) => {
      const idx = workersStore.findIndex((w) => matchQuery(w, q));
      if (idx >= 0) workersStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(RojgarEntry, 'find', (q) =>
      makeQuery(entriesStore.filter((e) => matchQuery(e, q)).map((e) => wrapDoc(entriesStore, e)))
    ),
    mock.method(RojgarEntry, 'findOne', async (q) => {
      const found = entriesStore.find((e) => matchQuery(e, q));
      return found ? wrapDoc(entriesStore, found) : null;
    }),
    mock.method(RojgarEntry, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      entriesStore.push(doc);
      return wrapDoc(entriesStore, doc);
    }),
    mock.method(RojgarEntry.prototype, 'save', async function saveRojgarEntryMock() {
      const doc = {
        _id: this._id || new mongoose.Types.ObjectId(),
        userId: this.userId,
        workerId: this.workerId,
        workerName: this.workerName || '',
        entryNumber: this.entryNumber || '',
        date: this.date || new Date(),
        dateKey: this.dateKey || '',
        entryKind: this.entryKind,
        type: this.type,
        attendanceStatus: this.attendanceStatus || '',
        baseWage: Number(this.baseWage) || 0,
        inTime: this.inTime || '',
        outTime: this.outTime || '',
        workedHours: Number(this.workedHours) || 0,
        overtimeHours: Number(this.overtimeHours) || 0,
        overtimeAmount: Number(this.overtimeAmount) || 0,
        amount: Number(this.amount) || 0,
        paymentMode: this.paymentMode || '',
        accountId: this.accountId || '',
        accountName: this.accountName || '',
        referenceNumber: this.referenceNumber || '',
        syncToBooks: Boolean(this.syncToBooks),
        linkedExpenseId: this.linkedExpenseId || '',
        linkedExpenseNumber: this.linkedExpenseNumber || '',
        note: this.note || '',
        createdByName: this.createdByName || '',
        createdAt: this.createdAt || new Date(),
        updatedAt: new Date()
      };
      const idx = entriesStore.findIndex((e) => String(e._id) === String(doc._id));
      if (idx >= 0) entriesStore[idx] = doc;
      else entriesStore.push(doc);
      this._id = doc._id;
      return wrapDoc(entriesStore, doc);
    }),
    mock.method(RojgarEntry, 'deleteOne', async (q) => {
      const idx = entriesStore.findIndex((e) => matchQuery(e, q));
      if (idx >= 0) entriesStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(RojgarEntry, 'deleteMany', async (q) => {
      let count = 0;
      for (let i = entriesStore.length - 1; i >= 0; i--) {
        if (matchQuery(entriesStore[i], q)) {
          entriesStore.splice(i, 1);
          count += 1;
        }
      }
      return { deletedCount: count };
    }),
    mock.method(RojgarEntry, 'updateMany', async () => ({ modifiedCount: 0 })),
    mock.method(RojgarWorkerDocument, 'find', (q) =>
      makeQuery(
        workerDocumentsStore
          .filter((d) => matchQuery(d, q))
          .map((d) => wrapDoc(workerDocumentsStore, d))
      )
    ),
    mock.method(RojgarWorkerDocument, 'findOne', async (q) => {
      const found = workerDocumentsStore.find((d) => matchQuery(d, q));
      return found ? wrapDoc(workerDocumentsStore, found) : null;
    }),
    mock.method(RojgarWorkerDocument, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      workerDocumentsStore.push(doc);
      return wrapDoc(workerDocumentsStore, doc);
    }),
    mock.method(RojgarWorkerDocument, 'deleteOne', async (q) => {
      const idx = workerDocumentsStore.findIndex((d) => matchQuery(d, q));
      if (idx >= 0) workerDocumentsStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(RojgarWorkerDocument, 'deleteMany', async (q) => {
      let count = 0;
      for (let i = workerDocumentsStore.length - 1; i >= 0; i--) {
        if (matchQuery(workerDocumentsStore[i], q)) {
          workerDocumentsStore.splice(i, 1);
          count += 1;
        }
      }
      return { deletedCount: count };
    }),
    mock.method(ExpenseCategory, 'find', (q) =>
      makeQuery(categoriesStore.filter((c) => matchQuery(c, q)).map((c) => wrapDoc(categoriesStore, c)))
    ),
    mock.method(ExpenseCategory, 'findOne', async (q) => {
      const found = categoriesStore.find((c) => matchQuery(c, q));
      return found ? wrapDoc(categoriesStore, found) : null;
    }),
    mock.method(ExpenseCategory, 'insertMany', async (docs) => {
      const inserted = docs.map((d) => ({ ...d, _id: new mongoose.Types.ObjectId() }));
      categoriesStore.push(...inserted);
      return inserted;
    }),
    mock.method(Expense, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      expensesStore.push(doc);
      return wrapDoc(expensesStore, doc);
    }),
    mock.method(Expense, 'findOneAndDelete', async (q) => {
      const idx = expensesStore.findIndex((e) => matchQuery(e, q));
      if (idx < 0) return null;
      const [removed] = expensesStore.splice(idx, 1);
      return wrapDoc(expensesStore, removed);
    }),
    mock.method(Expense, 'deleteMany', async (q) => {
      let count = 0;
      for (let i = expensesStore.length - 1; i >= 0; i--) {
        if (matchQuery(expensesStore[i], q)) {
          expensesStore.splice(i, 1);
          count += 1;
        }
      }
      return { deletedCount: count };
    })
  ];

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const login = async (username) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: 'pass1234' })
      });
      const data = await res.json();
      assert.equal(res.status, 200);
      return data.token;
    };

    const tokenA = await login('storea_rojgar');
    const tokenB = await login('storeb_rojgar');
    const tokenCashier = await login('cashiera_rojgar');

    // 1. Base Plan blocks /api/rojgar/* with 403 PLAN_UPGRADE_REQUIRED (requiredPlan = standard)
    const baseBlocked = await fetch(`${baseUrl}/api/rojgar/workers`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const baseBlockedData = await baseBlocked.json();
    assert.equal(baseBlocked.status, 403);
    assert.equal(baseBlockedData.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(baseBlockedData.requiredPlan, 'standard');

    // Upgrade Store A to Standard Plan
    subscriptionsStore[0].planTier = 'standard';

    // 2. Cashier role blocked with 403
    const cashierBlocked = await fetch(`${baseUrl}/api/rojgar/workers`, {
      headers: { Authorization: `Bearer ${tokenCashier}` }
    });
    assert.equal(cashierBlocked.status, 403);

    // 3. Create worker with opening balance 500 -> balance = 500 + OPENING entry
    const createWorkerRes = await fetch(`${baseUrl}/api/rojgar/workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Mahesh Karigar',
        phone: '9876543210',
        roleTitle: 'Karigar',
        wageType: 'DAILY',
        wageRate: 600,
        joiningDate: '2026-11-01',
        salaryPaymentMode: 'Bank Transfer',
        salaryAccountId: 'acc-hdfc-current',
        salaryAccountName: 'HDFC Current',
        openingBalance: 500
      })
    });
    const createdWorkerData = await createWorkerRes.json();
    assert.equal(createWorkerRes.status, 201);
    const workerId = createdWorkerData.worker.id;
    assert.equal(createdWorkerData.worker.balance, 500);
    assert.equal(createdWorkerData.worker.salaryPaymentMode, 'Bank Transfer');
    assert.equal(createdWorkerData.worker.salaryAccountId, 'acc-hdfc-current');
    assert.equal(createdWorkerData.worker.salaryAccountName, 'HDFC Current');

    // 4. Mark attendance on 2026-11-20 (PRESENT + ₹100 OT = 700), then update same date to HALF_DAY (300 + 0 = 300)
    // Verify upsert updates same record rather than duplicating!
    const att1Res = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-20',
        records: [{ workerId, attendanceStatus: 'PRESENT', overtimeAmount: 100 }]
      })
    });
    assert.equal(att1Res.status, 201);

    const att2Res = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-20',
        records: [{ workerId, attendanceStatus: 'HALF_DAY', overtimeAmount: 0 }]
      })
    });
    assert.equal(att2Res.status, 201);

    const attEntries = entriesStore.filter((e) => e.workerId === workerId && e.entryKind === 'ATTENDANCE');
    assert.equal(attEntries.length, 1);
    assert.equal(attEntries[0].amount, 300);

    const beforeJoiningRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-10-31',
        records: [{ workerId, attendanceStatus: 'PRESENT' }]
      })
    });
    const beforeJoiningData = await beforeJoiningRes.json();
    assert.equal(beforeJoiningRes.status, 400);
    assert.match(beforeJoiningData.message, /joining date/i);

    // 5. Record PAYOUT of 600 with syncToBooks=true -> creates linked Expense in Staff Salaries & Wages
    const payoutRes = await fetch(`${baseUrl}/api/rojgar/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        workerId,
        entryKind: 'PAYOUT',
        amount: 600,
        date: '2026-11-20',
        paymentMode: 'Bank Transfer',
        accountId: 'acc-hdfc-current',
        accountName: 'HDFC Current',
        note: 'Weekly settlement',
        syncToBooks: true
      })
    });
    const payoutData = await payoutRes.json();
    assert.equal(payoutRes.status, 201);
    assert.equal(payoutData.entry.syncToBooks, true);
    assert.equal(payoutData.entry.paymentMode, 'Bank Transfer');
    assert.equal(payoutData.entry.accountId, 'acc-hdfc-current');
    assert.equal(payoutData.entry.accountName, 'HDFC Current');
    assert.ok(payoutData.entry.linkedExpenseId);
    assert.equal(payoutData.balance, 200); // 500 + 300 - 600 = 200
    assert.equal(expensesStore.length, 1);
    assert.equal(expensesStore[0].categoryName, 'Staff Salaries & Wages');
    assert.equal(expensesStore[0].paymentMode, 'Bank Transfer');
    assert.equal(expensesStore[0].accountId, 'acc-hdfc-current');
    assert.equal(expensesStore[0].accountName, 'HDFC Current');

    // 6. Record ADVANCE (Upad) of 150 with syncToBooks=false -> no extra Expense created
    const advRes = await fetch(`${baseUrl}/api/rojgar/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        workerId,
        entryKind: 'ADVANCE',
        amount: 150,
        date: '2026-11-20',
        paymentMode: 'Cash',
        syncToBooks: false
      })
    });
    const advData = await advRes.json();
    assert.equal(advRes.status, 201);
    assert.equal(advData.entry.syncToBooks, false);
    assert.equal(advData.balance, 50); // 200 - 150 = 50
    assert.equal(expensesStore.length, 1);

    // 7. IDOR: Store B cannot view or delete Store A's worker or entry
    const idorWorker = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}/ledger`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorWorker.status, 404);

    const idorDeleteEntry = await fetch(`${baseUrl}/api/rojgar/entries/${payoutData.entry.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorDeleteEntry.status, 404);

    // 8. Delete synced PAYOUT entry -> linked Expense removed & balance recalculated (500 + 300 - 150 = 650)
    const delPayoutRes = await fetch(`${baseUrl}/api/rojgar/entries/${payoutData.entry.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const delPayoutData = await delPayoutRes.json();
    assert.equal(delPayoutRes.status, 200);
    assert.equal(delPayoutData.balance, 650);
    assert.equal(expensesStore.length, 0);

    // 9. Employee code is auto-generated and worker profile fields are persisted
    assert.match(createdWorkerData.worker.employeeCode, /^EMP-\d+$/);
    const manualCode = createdWorkerData.worker.employeeCode;

    const profileRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        department: 'Production',
        gender: 'MALE',
        bloodGroup: 'B+',
        panNo: 'ABCDE1234F',
        aadhaarNo: '123412341234',
        uanNo: '101234567890',
        bankIfsc: 'SBIN0001234',
        bankAccountNumber: '123456789012',
        shiftName: 'Night',
        shiftInTime: '22:00',
        shiftOutTime: '06:00',
        allowedLateMinutes: 10,
        allowedEarlyMinutes: 5,
        ptEnabled: true,
        ptAmount: 200,
        pfEnabled: true,
        pfPercent: 12,
        pfWageCeiling: 15000
      })
    });
    const profileData = await profileRes.json();
    assert.equal(profileRes.status, 200);
    assert.equal(profileData.worker.department, 'Production');
    assert.equal(profileData.worker.panNo, 'ABCDE1234F');
    assert.equal(profileData.worker.aadhaarNo, '123412341234');
    assert.equal(profileData.worker.shiftInTime, '22:00');
    assert.equal(profileData.worker.shiftOutTime, '06:00');
    assert.equal(profileData.worker.allowedLateMinutes, 10);
    assert.equal(profileData.worker.pfEnabled, true);
    assert.equal(profileData.worker.salaryPaymentMode, 'Bank Transfer');
    assert.equal(profileData.worker.salaryAccountId, 'acc-hdfc-current');
    assert.equal(profileData.worker.salaryAccountName, 'HDFC Current');

    const cashSalaryRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ salaryPaymentMode: 'Cash' })
    });
    const cashSalaryData = await cashSalaryRes.json();
    assert.equal(cashSalaryRes.status, 200);
    assert.equal(cashSalaryData.worker.salaryPaymentMode, 'Cash');
    assert.equal(cashSalaryData.worker.salaryAccountId, '');
    assert.equal(cashSalaryData.worker.salaryAccountName, '');

    const invalidPanRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ panNo: 'BADPAN' })
    });
    assert.equal(invalidPanRes.status, 400);

    // 9a. IFSC entered with spaces/hyphens or lowercase is normalised, not rejected
    for (const [input, expected] of [
      ['icic0001874', 'ICIC0001874'],
      ['ICIC 0001874', 'ICIC0001874'],
      ['ICIC-0001874', 'ICIC0001874']
    ]) {
      const ifscRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ bankIfsc: input })
      });
      const ifscData = await ifscRes.json();
      assert.equal(ifscRes.status, 200);
      assert.equal(ifscData.worker.bankIfsc, expected);
    }

    const badIfscRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ bankIfsc: 'ICIC1001874' })
    });
    assert.equal(badIfscRes.status, 400);

    const duplicateCodeRes = await fetch(`${baseUrl}/api/rojgar/workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Duplicate Code Worker',
        employeeCode: manualCode,
        wageType: 'DAILY',
        wageRate: 100
      })
    });
    assert.equal(duplicateCodeRes.status, 400);

    // 10. Hourly wage worker earns rate x worked hours
    const hourlyRes = await fetch(`${baseUrl}/api/rojgar/workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Hourly Worker',
        wageType: 'HOURLY',
        wageRate: 100,
        joiningDate: '2026-11-01',
        shiftInTime: '09:00',
        shiftOutTime: '18:00'
      })
    });
    const hourlyData = await hourlyRes.json();
    assert.equal(hourlyRes.status, 201);
    assert.match(hourlyData.worker.employeeCode, /^EMP-\d+$/);
    const hourlyWorkerId = hourlyData.worker.id;

    const hourlyAttRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-21',
        records: [{ workerId: hourlyWorkerId, attendanceStatus: 'PRESENT', workedHours: 7 }]
      })
    });
    assert.equal(hourlyAttRes.status, 201);
    const hourlyEntry = entriesStore.find(
      (e) => e.workerId === hourlyWorkerId && e.entryKind === 'ATTENDANCE'
    );
    assert.equal(hourlyEntry.workedHours, 7);
    assert.equal(hourlyEntry.amount, 700);

    // 10a. In/Out times are stored and total hours are derived from them
    const timesAttRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-21',
        records: [
          {
            workerId: hourlyWorkerId,
            attendanceStatus: 'PRESENT',
            inTime: '09:00',
            outTime: '17:25'
          }
        ]
      })
    });
    assert.equal(timesAttRes.status, 201);
    const timesEntry = entriesStore.find(
      (e) => e.workerId === hourlyWorkerId && e.entryKind === 'ATTENDANCE'
    );
    assert.equal(timesEntry.inTime, '09:00');
    assert.equal(timesEntry.outTime, '17:25');
    assert.equal(timesEntry.workedHours, 8.42);
    assert.equal(timesEntry.amount, 842);

    const dailyTimesRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-23',
        records: [
          {
            workerId,
            attendanceStatus: 'PRESENT',
            inTime: '09:00',
            outTime: '17:25'
          }
        ]
      })
    });
    assert.equal(dailyTimesRes.status, 201);
    const dailyTimesEntry = entriesStore.find(
      (e) => e.workerId === workerId && e.dateKey === '2026-11-23'
    );
    assert.equal(dailyTimesEntry.inTime, '09:00');
    assert.equal(dailyTimesEntry.outTime, '17:25');
    assert.equal(dailyTimesEntry.workedHours, 8.42);

    // 10b. Bulk attendance accepts mixed Present/Absent statuses for multiple workers in one save
    const bulkAttRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-22',
        records: [
          { workerId, attendanceStatus: 'PRESENT' },
          { workerId: hourlyWorkerId, attendanceStatus: 'ABSENT' }
        ]
      })
    });
    const bulkAttData = await bulkAttRes.json();
    assert.equal(bulkAttRes.status, 201);
    assert.equal(bulkAttData.count, 2);
    const bulkAttEntries = entriesStore.filter(
      (e) => e.entryKind === 'ATTENDANCE' && e.dateKey === '2026-11-22'
    );
    assert.equal(bulkAttEntries.length, 2);
    assert.equal(
      bulkAttEntries.find((e) => e.workerId === workerId).attendanceStatus,
      'PRESENT'
    );
    assert.equal(
      bulkAttEntries.find((e) => e.workerId === hourlyWorkerId).attendanceStatus,
      'ABSENT'
    );

    // 11. Attendance-exempt workers skip attendance checks
    const exemptRes = await fetch(`${baseUrl}/api/rojgar/workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Exempt Consultant',
        wageType: 'MONTHLY',
        wageRate: 30000,
        noAttendanceCheck: true,
        isConsultant: true
      })
    });
    const exemptData = await exemptRes.json();
    assert.equal(exemptRes.status, 201);
    assert.equal(exemptData.worker.noAttendanceCheck, true);
    const exemptWorkerId = exemptData.worker.id;

    const exemptAttRes = await fetch(`${baseUrl}/api/rojgar/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        dateKey: '2026-11-21',
        records: [{ workerId: exemptWorkerId, attendanceStatus: 'PRESENT' }]
      })
    });
    assert.equal(exemptAttRes.status, 400);

    // 12. Documents: upload, list without payload, fetch, IDOR, delete
    const pngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3iSAAAAABJRU5ErkJggg==';
    const uploadDocRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        kind: 'AADHAAR',
        name: 'Aadhaar Card',
        fileName: 'aadhaar.png',
        dataUrl: pngDataUrl
      })
    });
    const uploadDocData = await uploadDocRes.json();
    assert.equal(uploadDocRes.status, 201);
    const documentId = uploadDocData.document.id;

    const badDocRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ kind: 'PAN', dataUrl: 'https://example.com/not-a-data-uri.png' })
    });
    assert.equal(badDocRes.status, 400);

    const listDocsRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}/documents`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const listDocsData = await listDocsRes.json();
    assert.equal(listDocsRes.status, 200);
    assert.equal(listDocsData.count, 1);
    assert.equal(listDocsData.documents[0].kind, 'AADHAAR');
    assert.equal(listDocsData.documents[0].dataUrl, undefined);

    const singleDocRes = await fetch(
      `${baseUrl}/api/rojgar/workers/${workerId}/documents/${documentId}`,
      { headers: { Authorization: `Bearer ${tokenA}` } }
    );
    const singleDocData = await singleDocRes.json();
    assert.equal(singleDocRes.status, 200);
    assert.equal(singleDocData.document.dataUrl, pngDataUrl);

    const idorDocRes = await fetch(
      `${baseUrl}/api/rojgar/workers/${workerId}/documents/${documentId}`,
      { headers: { Authorization: `Bearer ${tokenB}` } }
    );
    assert.equal(idorDocRes.status, 404);

    const deleteDocRes = await fetch(
      `${baseUrl}/api/rojgar/workers/${workerId}/documents/${documentId}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${tokenA}` } }
    );
    assert.equal(deleteDocRes.status, 200);
    assert.equal(workerDocumentsStore.length, 0);

    // 13. Guarded delete: workers with ledger entries cannot be deleted
    const guardedDeleteRes = await fetch(`${baseUrl}/api/rojgar/workers/${workerId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const guardedDeleteData = await guardedDeleteRes.json();
    assert.equal(guardedDeleteRes.status, 409);
    assert.match(guardedDeleteData.message, /Cannot delete/);
    assert.ok(workersStore.some((w) => String(w._id) === workerId));

    // 14. Worker without ledger entries can be deleted
    const emptyWorkerRes = await fetch(`${baseUrl}/api/rojgar/workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'No Ledger Worker', wageType: 'DAILY', wageRate: 500 })
    });
    const emptyWorkerData = await emptyWorkerRes.json();
    assert.equal(emptyWorkerRes.status, 201);
    const emptyWorkerId = emptyWorkerData.worker.id;
    const emptyDeleteRes = await fetch(`${baseUrl}/api/rojgar/workers/${emptyWorkerId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(emptyDeleteRes.status, 200);
    assert.equal(workersStore.some((w) => String(w._id) === emptyWorkerId), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const m of mocks) m.mock.restore();
  }
});

test('attendance sheet import parses statuses and applies them to the selected date only', () => {
  for (const token of ['P', 'present', '1', 'Y']) {
    assert.equal(normalizeRojgarImportStatus(token), 'PRESENT');
    assert.equal(mobileNormalizeRojgarImportStatus(token), 'PRESENT');
  }
  assert.equal(normalizeRojgarImportStatus('½'), 'HALF_DAY');
  assert.equal(normalizeRojgarImportStatus('H'), 'HALF_DAY');
  assert.equal(normalizeRojgarImportStatus('A'), 'ABSENT');
  assert.equal(normalizeRojgarImportStatus('L'), 'LEAVE');
  assert.equal(normalizeRojgarImportStatus(''), null);
  assert.equal(normalizeRojgarImportStatus('holiday'), null);

  const rawRows = [
    {
      'Emp Code': 'EMP-1',
      'Worker Name': 'Ramesh',
      Attendance: 'P',
      Date: '09/12/2026',
      'In Time': '9:00',
      'Out Time': '5.25'
    },
    {
      'Emp Code': '',
      'Worker Name': 'Suresh',
      Attendance: 'A',
      Date: '2026-12-09',
      'In Time': '',
      'Out Time': ''
    },
    {
      'Emp Code': 'EMP-3',
      'Worker Name': 'Mahesh',
      Attendance: 'H',
      Date: '2026-12-08',
      'In Time': '09:00',
      'Out Time': '13:00'
    },
    {
      'Emp Code': 'EMP-9',
      'Worker Name': 'Unknown',
      Attendance: 'L',
      Date: '2026-12-09',
      'In Time': '',
      'Out Time': ''
    },
    {
      'Emp Code': 'EMP-1',
      'Worker Name': 'Ramesh',
      Attendance: 'X',
      Date: '2026-12-09',
      'In Time': '',
      'Out Time': ''
    }
  ];
  const parsed = parseRojgarAttendanceSheetRows(rawRows);
  const parsedMobile = mobileParseRojgarAttendanceSheetRows(rawRows);
  assert.deepEqual(parsed, parsedMobile);
  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.missingStatus, 1);
  assert.equal(parsed.rows[0].inTime, '09:00');
  assert.equal(parsed.rows[0].outTime, '17:25');

  const workers = [
    { id: 'w1', name: 'Ramesh', employeeCode: 'EMP-1' },
    { id: 'w2', name: 'Suresh', employeeCode: '' },
    { id: 'w3', name: 'Mahesh', employeeCode: 'EMP-3', joinedOnTargetDate: false }
  ];
  const result = matchRojgarAttendanceImport({
    rows: parsed.rows,
    workers,
    targetDateKey: '2026-12-09'
  });
  const resultMobile = mobileMatchRojgarAttendanceImport({
    rows: parsedMobile.rows,
    workers,
    targetDateKey: '2026-12-09'
  });
  assert.deepEqual(result, resultMobile);

  assert.deepEqual(
    result.matches.map((m) => ({ workerId: m.workerId, status: m.status })).sort((a, b) =>
      a.workerId.localeCompare(b.workerId)
    ),
    [
      { workerId: 'w1', status: 'PRESENT' },
      { workerId: 'w2', status: 'ABSENT' }
    ]
  );
  assert.equal(result.matches.find((m) => m.workerId === 'w1').inTime, '09:00');
  assert.equal(result.matches.find((m) => m.workerId === 'w1').outTime, '17:25');
  assert.equal(result.matches.find((m) => m.workerId === 'w1').dateKey, '2026-12-09');
  assert.equal(result.dateSkipped.length, 1);
  assert.equal(result.dateSkipped[0].workerName, 'Mahesh');
  assert.equal(result.unmatched.length, 1);
  assert.equal(result.unmatched[0].workerName, 'Unknown');
});

test('attendance import normalizes In/Out times and derives total hours', () => {
  assert.deepEqual(ROJGAR_ATTENDANCE_IMPORT_HEADERS, [
    'Employee Code',
    'Worker Name',
    'Attendance Status',
    'Date',
    'In Time',
    'Out Time'
  ]);
  assert.deepEqual(mobileAttendanceImportHeaders, ROJGAR_ATTENDANCE_IMPORT_HEADERS);

  for (const value of ['9:00', '09:00', '9.00', '09:00:00', '0.375']) {
    assert.equal(normalizeRojgarImportTime(value), '09:00');
    assert.equal(mobileNormalizeRojgarImportTime(value), '09:00');
  }
  assert.equal(normalizeRojgarImportTime('5:25 pm'), '17:25');
  assert.equal(normalizeRojgarImportTime(0.375), '09:00');
  assert.equal(normalizeRojgarImportTime(''), '');
  assert.equal(normalizeRojgarImportTime('not-a-time'), '');
  assert.equal(mobileNormalizeRojgarImportTime('5:25 pm'), '17:25');

  assert.equal(normalizeRojgarImportDate(46365), '2026-12-09');
  assert.equal(mobileNormalizeRojgarImportDate(46365), '2026-12-09');
  assert.equal(normalizeRojgarImportDate('09/12/2026'), '2026-12-09');
  assert.equal(mobileNormalizeRojgarImportDate('09/12/2026'), '2026-12-09');

  const sheetRows = [
    {
      'Employee Code': 'EMP-1',
      'Worker Name': 'Ramesh',
      Status: 'P',
      Date: '2026-12-09',
      In: '9:00',
      Out: '5.25'
    },
    {
      'Employee Code': 'EMP-1',
      'Worker Name': 'Ramesh',
      Status: 'P',
      Date: '2026-12-10',
      In: '10:00',
      Out: '19:00'
    },
    {
      'Employee Code': 'EMP-2',
      'Worker Name': 'Suresh',
      Status: 'P',
      In: '09:30',
      Out: '18:00'
    }
  ];
  const parsed = parseRojgarAttendanceSheetRows(sheetRows);
  const parsedMobile = mobileParseRojgarAttendanceSheetRows(sheetRows);
  assert.deepEqual(parsed, parsedMobile);

  const workers = [
    { id: 'w1', name: 'Ramesh', employeeCode: 'EMP-1' },
    { id: 'w2', name: 'Suresh', employeeCode: 'EMP-2' }
  ];
  const result = matchRojgarAttendanceImport({
    rows: parsed.rows,
    workers,
    targetDateKey: '2026-12-09'
  });
  const resultMobile = mobileMatchRojgarAttendanceImport({
    rows: parsedMobile.rows,
    workers,
    targetDateKey: '2026-12-09'
  });
  assert.deepEqual(result, resultMobile);

  assert.equal(result.matches.length, 2);
  assert.equal(result.dateSkipped.length, 1);
  assert.equal(result.dateSkipped[0].dateKey, '2026-12-10');
  const ramesh = result.matches.find((m) => m.workerId === 'w1');
  const suresh = result.matches.find((m) => m.workerId === 'w2');
  assert.equal(ramesh.inTime, '09:00');
  assert.equal(ramesh.outTime, '17:25');
  assert.equal(suresh.inTime, '09:30');
  assert.equal(suresh.outTime, '18:00');
  assert.equal(computeShiftHours(ramesh.inTime, ramesh.outTime), 8.42);
  assert.equal(formatHoursAsClock(computeShiftHours(ramesh.inTime, ramesh.outTime)), '8:25');
  assert.equal(
    mobileFormatHoursAsClock(
      mobileComputeShiftHours(ramesh.inTime, ramesh.outTime)
    ),
    '8:25'
  );

  const rangeResult = matchRojgarAttendanceImport({
    rows: parsed.rows,
    workers,
    rangeStartKey: '2026-12-09',
    rangeEndKey: '2026-12-10'
  });
  const rangeResultMobile = mobileMatchRojgarAttendanceImport({
    rows: parsedMobile.rows,
    workers,
    rangeStartKey: '2026-12-09',
    rangeEndKey: '2026-12-10'
  });
  assert.deepEqual(rangeResult, rangeResultMobile);
  assert.equal(rangeResult.matches.length, 2);
  assert.equal(rangeResult.dateSkipped.length, 1);
  assert.equal(rangeResult.dateSkipped[0].workerName, 'Suresh');
  assert.equal(
    rangeResult.matches.find((m) => m.workerId === 'w1' && m.dateKey === '2026-12-10').inTime,
    '10:00'
  );

  const singleDayRange = matchRojgarAttendanceImport({
    rows: parsed.rows,
    workers,
    rangeStartKey: '2026-12-10',
    rangeEndKey: '2026-12-10'
  });
  assert.equal(singleDayRange.matches.length, 1);
  assert.equal(singleDayRange.matches[0].dateKey, '2026-12-10');
  assert.equal(singleDayRange.dateSkipped.length, 2);

  const joinedLater = [
    { id: 'w9', name: 'Later', employeeCode: 'EMP-9', joiningDate: '2026-12-10' }
  ];
  const joiningRange = matchRojgarAttendanceImport({
    rows: [
      {
        line: 2,
        employeeCode: 'EMP-9',
        workerName: 'Later',
        status: 'PRESENT',
        dateKey: '2026-12-09',
        inTime: '',
        outTime: ''
      }
    ],
    workers: joinedLater,
    rangeStartKey: '2026-12-09',
    rangeEndKey: '2026-12-10'
  });
  assert.equal(joiningRange.matches.length, 0);
  assert.equal(joiningRange.notMarkable.length, 1);
});

test('attendance sheet import keeps In/Out times that Excel stores as time cells', async () => {
  const blob = await buildTableXlsxBlob({
    headers: ['Employee Code', 'Worker Name', 'Attendance Status', 'Date', 'In Time', 'Out Time'],
    rows: [['EMP-1', 'Ramesh', 'P', '2026-12-09', 0.375, 0.7291666666666666]],
    numberFormatMap: { 4: 'h:mm', 5: 'h:mm' }
  });
  const sheetRows = await parseSpreadsheetBuffer(
    new Uint8Array(await blob.arrayBuffer()),
    'attendance.xlsx'
  );
  const parsed = parseRojgarAttendanceSheetRows(sheetRows);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].inTime, '09:00');
  assert.equal(parsed.rows[0].outTime, '17:30');
});

test('attendance range template lists every active worker per date and prefills saved entries', () => {
  const workers = [
    {
      id: 'w1',
      name: 'Ramesh',
      employeeCode: 'EMP-1',
      joiningDate: '2026-12-09'
    },
    { id: 'w2', name: 'Suresh', employeeCode: 'EMP-2', status: 'INACTIVE' },
    { id: 'w3', name: 'Mahesh', employeeCode: 'EMP-3', noAttendanceCheck: true }
  ];
  const entries = [
    {
      id: 'a1',
      workerId: 'w1',
      dateKey: '2026-12-09',
      entryKind: 'ATTENDANCE',
      attendanceStatus: 'PRESENT',
      inTime: '09:00',
      outTime: '17:25'
    }
  ];

  const rows = buildRojgarAttendanceSheetRows({
    workers,
    entries,
    startDateKey: '2026-12-08',
    endDateKey: '2026-12-10'
  });
  const mobileRows = mobileBuildRojgarAttendanceSheetRows({
    workers,
    entries,
    startDateKey: '2026-12-08',
    endDateKey: '2026-12-10'
  });
  assert.deepEqual(rows, mobileRows);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    'Employee Code': 'EMP-1',
    'Worker Name': 'Ramesh',
    'Attendance Status': 'P',
    Date: '2026-12-09',
    'In Time': '09:00',
    'Out Time': '17:25'
  });
  assert.equal(normalizeRojgarImportStatus(rows[0]['Attendance Status']), 'PRESENT');
  assert.equal(rows[1].Date, '2026-12-10');
  assert.equal(rows[1]['Attendance Status'], '');

  const emptyRange = buildRojgarAttendanceSheetRows({
    workers,
    entries,
    startDateKey: '2026-12-10',
    endDateKey: '2026-12-08'
  });
  assert.deepEqual(emptyRange, []);
});
