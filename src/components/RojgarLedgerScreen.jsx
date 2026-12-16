import React, { useEffect, useMemo, useState } from 'react';
import {
  LuSearch,
  LuUserCheck,
  LuUsers,
  LuMessageSquare,
  LuDownload,
  LuPrinter,
  LuTrash2,
  LuPlus,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import {
  ROJGAR_PAYMENT_MODES,
  collectRojgarSalarySlipRows,
  computeRojgarPayrollSummary,
  computeWorkerLedgerStatement,
  enumerateRojgarMonthKeys,
  formatRojgarIsoDate,
  formatRojgarMonthKey,
  formatRojgarMonthLabel,
  summarizeRojgarSalaryRegisterRows
} from '../../shared/rojgarAutomation';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { buildWhatsAppRojgarMessage, buildWhatsAppUrl } from '../utils/whatsapp';
import { printRojgarSalaryRegister } from '../utils/rojgarSalaryRegisterPrint';
import { printRojgarSalarySlips } from '../utils/rojgarSalarySlipPrint';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7days', label: '7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' }
];

function formatCurrency(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function formatMonthLabel(monthKey) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ''))) return monthKey || '';
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric'
  });
}

export default function RojgarLedgerScreen({
  workers = [],
  entries = [],
  settings = {},
  token,
  financialAccounts = [],
  initialWorker = null,
  onClearInitialWorker,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'Worker Ledger & Upad Passbook',
    'Track earned wages, overtime, bonuses, Upad/advances, salary payouts & WhatsApp hisab'
  );

  const [workerSearch, setWorkerSearch] = useState('');
  const [workerPage, setWorkerPage] = useState(1);
  const [selectedWorkerId, setSelectedWorkerId] = useState('');

  const [viewMode, setViewMode] = useState('ledger'); // 'ledger' | 'monthSummary' | 'salaryRegister'
  const [summaryMonthKey, setSummaryMonthKey] = useState(() => formatRojgarMonthKey(new Date()));
  const [summarySearch, setSummarySearch] = useState('');
  const [summaryPage, setSummaryPage] = useState(1);
  const [summaryPageSize, setSummaryPageSize] = useState(15);

  const [registerFromMonth, setRegisterFromMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [registerToMonth, setRegisterToMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [registerSearch, setRegisterSearch] = useState('');
  const [registerPage, setRegisterPage] = useState(1);
  const [registerPageSize, setRegisterPageSize] = useState(15);
  const [bulkSlipOpen, setBulkSlipOpen] = useState(false);
  const [bulkSlipWorkerId, setBulkSlipWorkerId] = useState('all');
  const [bulkSlipFromMonth, setBulkSlipFromMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [bulkSlipToMonth, setBulkSlipToMonth] = useState(() => formatRojgarMonthKey(new Date()));

  const [dateFilter, setDateFilter] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [entryKindFilters, setEntryKindFilters] = useState([]);
  const [paymentModeFilters, setPaymentModeFilters] = useState([]);
  const [entrySearch, setEntrySearch] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(15);
  const [toast, setToast] = useState(null);

  const [modalKind, setModalKind] = useState(null); // 'PAYOUT' | 'ADVANCE' | 'BONUS' | 'DEDUCTION'
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(() => formatRojgarIsoDate(new Date()));
  const [txMode, setTxMode] = useState('Cash');
  const [txAccountId, setTxAccountId] = useState('');
  const [txRef, setTxRef] = useState('');
  const [txNote, setTxNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [savingTx, setSavingTx] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (initialWorker) {
      const wid = String(initialWorker.id || initialWorker._id || '');
      if (wid) setSelectedWorkerId(wid);
      onClearInitialWorker?.();
    } else if (!selectedWorkerId && workers.length > 0) {
      setSelectedWorkerId(String(workers[0].id || workers[0]._id || ''));
    }
  }, [initialWorker, workers, selectedWorkerId, onClearInitialWorker]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return (workers || []).filter((w) => {
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.roleTitle || '').toLowerCase().includes(q)
      );
    });
  }, [workers, workerSearch]);

  const { slice: pagedWorkers, safePage: safeWorkerPage } = useMemo(
    () => paginate(filteredWorkers, workerPage, 10),
    [filteredWorkers, workerPage]
  );

  const selectedWorker = useMemo(
    () =>
      (workers || []).find((w) => String(w.id || w._id) === selectedWorkerId) ||
      workers[0] ||
      null,
    [workers, selectedWorkerId]
  );

  const workerEntries = useMemo(() => {
    if (!selectedWorker) return [];
    const sid = String(selectedWorker.id || selectedWorker._id);
    return (entries || []).filter((e) => String(e.workerId) === sid);
  }, [entries, selectedWorker]);

  const statement = useMemo(
    () =>
      computeWorkerLedgerStatement({
        worker: selectedWorker,
        entries: workerEntries,
        range: dateFilter,
        customStartDate,
        customEndDate,
        entryKindFilter: entryKindFilters
      }),
    [selectedWorker, workerEntries, dateFilter, customStartDate, customEndDate, entryKindFilters]
  );

  const filteredStatementRows = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return statement.rows.filter((row) => {
      if (paymentModeFilters.length > 0 && !matchesMultiFilter(paymentModeFilters, row.paymentMode || '')) {
        return false;
      }
      if (!q) return true;
      return (
        (row.note || '').toLowerCase().includes(q) ||
        (row.reference || '').toLowerCase().includes(q) ||
        (row.paymentMode || '').toLowerCase().includes(q) ||
        (row.attendanceStatus || '').toLowerCase().includes(q)
      );
    });
  }, [statement.rows, paymentModeFilters, entrySearch]);

  const { slice: pagedRows, safePage: safeLedgerPage } = useMemo(
    () => paginate(filteredStatementRows, ledgerPage, ledgerPageSize),
    [filteredStatementRows, ledgerPage, ledgerPageSize]
  );

  const monthlySummary = useMemo(
    () =>
      computeRojgarPayrollSummary({
        workers,
        entries,
        monthKey: summaryMonthKey,
        range: 'month',
        search: summarySearch,
        statusFilter: 'ALL'
      }),
    [workers, entries, summaryMonthKey, summarySearch]
  );

  const summaryRows = useMemo(() => {
    const list = [...monthlySummary.rows];
    list.sort((a, b) => {
      const aCode = String(a.employeeCode || '');
      const bCode = String(b.employeeCode || '');
      if (aCode && !bCode) return -1;
      if (!aCode && bCode) return 1;
      const byCode = aCode.localeCompare(bCode, undefined, { numeric: true });
      if (byCode !== 0) return byCode;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return list;
  }, [monthlySummary.rows]);

  const { slice: pagedSummaryRows, safePage: safeSummaryPage } = useMemo(
    () => paginate(summaryRows, summaryPage, summaryPageSize),
    [summaryRows, summaryPage, summaryPageSize]
  );

  const summaryTotals = useMemo(
    () =>
      summaryRows.reduce(
        (acc, row) => {
          acc.workers += 1;
          acc.effectiveDays += row.effectiveDays;
          acc.monthSalary += row.wageEarned + row.overtimeEarned;
          acc.bonus += row.bonusEarned;
          acc.advance += row.advanceTaken;
          acc.deductions += row.deductions;
          acc.paid += row.payoutDone;
          acc.net += row.periodNet;
          return acc;
        },
        {
          workers: 0,
          effectiveDays: 0,
          monthSalary: 0,
          bonus: 0,
          advance: 0,
          deductions: 0,
          paid: 0,
          net: 0
        }
      ),
    [summaryRows]
  );

  const registerMonthKeys = useMemo(() => {
    const keys = enumerateRojgarMonthKeys(registerFromMonth, registerToMonth);
    return keys.length ? keys : [registerFromMonth];
  }, [registerFromMonth, registerToMonth]);

  const registerRangeLabel = useMemo(() => {
    const first = registerMonthKeys[0];
    const last = registerMonthKeys[registerMonthKeys.length - 1];
    if (!first) return '';
    if (first === last) return formatRojgarMonthLabel(first);
    return `${formatRojgarMonthLabel(first)} – ${formatRojgarMonthLabel(last)}`;
  }, [registerMonthKeys]);

  const salaryRegister = useMemo(() => {
    const rows = collectRojgarSalarySlipRows({
      workers,
      entries,
      monthKeys: registerMonthKeys,
      search: registerSearch
    });
    return {
      monthKeys: registerMonthKeys,
      rows,
      summary: summarizeRojgarSalaryRegisterRows(rows)
    };
  }, [workers, entries, registerMonthKeys, registerSearch]);

  const registerWorkerCount = useMemo(
    () => new Set(salaryRegister.rows.map((row) => String(row.workerId))).size,
    [salaryRegister.rows]
  );

  const { slice: pagedRegisterRows, safePage: safeRegisterPage } = useMemo(
    () => paginate(salaryRegister.rows, registerPage, registerPageSize),
    [salaryRegister.rows, registerPage, registerPageSize]
  );

  const registerTotals = salaryRegister.summary;

  const openTxModal = (kind) => {
    if (!selectedWorker) return;
    setModalKind(kind);
    const bal = Math.max(0, Number(selectedWorker.balance || 0));
    setTxAmount(kind === 'PAYOUT' && bal > 0 ? String(bal) : '');
    setTxDate(formatRojgarIsoDate(new Date()));
    setTxMode(
      ROJGAR_PAYMENT_MODES.includes(selectedWorker.salaryPaymentMode)
        ? selectedWorker.salaryPaymentMode
        : 'Cash'
    );
    setTxAccountId(selectedWorker.salaryAccountId || '');
    setTxRef('');
    setTxNote('');
    setSyncToBooks(kind === 'PAYOUT' || kind === 'ADVANCE');
  };

  const handleSaveTx = async (e) => {
    e.preventDefault();
    if (!selectedWorker || !modalKind) return;
    const amt = Number(txAmount) || 0;
    if (amt <= 0) {
      showToast('error', t('Amount must be greater than 0.'));
      return;
    }
    const worker = selectedWorker;
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      showToast('error', t('Could not save entry.'));
      return;
    }

    const kind = modalKind;
    const paymentAccount = resolveSelectedAccountPayload(financialAccounts, txMode, txAccountId);
    const payload = {
      workerId: wid,
      entryKind: kind,
      amount: amt,
      date: txDate,
      paymentMode: txMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      referenceNumber: txRef.trim(),
      note: txNote.trim(),
      syncToBooks: kind === 'PAYOUT' || kind === 'ADVANCE' ? syncToBooks : false
    };
    const tempEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: worker.name,
      entryNumber: 'RJ-PENDING',
      dateKey: txDate,
      type: kind === 'BONUS' ? 'CREDIT' : 'DEBIT',
      createdAt: new Date().toISOString()
    };

    setModalKind(null);
    setSavingTx(false);
    showToast('success', t('Ledger entry recorded successfully.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'rojgarEntries',
          tempItem: tempEntry,
          resolveServerItem: (d) => d?.entry
        },
        {
          type: 'balanceDelta',
          domain: 'rojgarWorkers',
          targetId: wid,
          delta: kind === 'BONUS' ? amt : -amt
        }
      ],
      request: async () => {
        const res = await apiClient.post('/api/rojgar/entries', payload, {
          headers: getAuthHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Could not save entry.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save entry.'));
      }
    });
  };

  const handleDeleteEntry = async () => {
    if (!deletingEntry) return;
    setIsDeleting(true);
    try {
      const id = deletingEntry.id || deletingEntry._id;
      const res = await apiClient.delete(`/api/rojgar/entries/${id}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Entry deleted and balance recalculated.'));
        setDeletingEntry(null);
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Failed to delete entry.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleWhatsAppShare = () => {
    if (!selectedWorker) return;
    const msg = buildWhatsAppRojgarMessage(selectedWorker, statement.summary, settings);
    const url = buildWhatsAppUrl(selectedWorker.phone, msg);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleExportCsv = () => {
    if (!selectedWorker) return;
    const headers = ['Date', 'Entry #', 'Kind', 'Status/Mode', 'Credit (+)', 'Debit (-)', 'Running Balance', 'Note'];
    const lines = statement.rows.map((r) => [
      formatRojgarIsoDate(r.date || r.createdAt),
      r.entryNumber || '',
      r.entryKind,
      r.attendanceStatus || r.paymentMode || '',
      r.type === 'CREDIT' ? r.amount : 0,
      r.type === 'DEBIT' ? r.amount : 0,
      r.runningBalance,
      `"${(r.note || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...lines.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_ledger_${(selectedWorker.name || 'worker').replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportSummaryCsv = () => {
    const headers = [
      'Employee Code',
      'Name',
      'Total Attendance',
      'Present',
      'Half Day',
      'Absent',
      'Leave',
      'Salary Type',
      'Salary Rate',
      'Month Salary',
      'Overtime',
      'Upad',
      'Bonus',
      'Deduction',
      'Paid',
      'Net Salary'
    ];
    const lines = summaryRows.map((r) => [
      `"${(r.employeeCode || '').replace(/"/g, '""')}"`,
      `"${(r.name || '').replace(/"/g, '""')}"`,
      r.effectiveDays,
      r.presentDays,
      r.halfDays,
      r.absentDays,
      r.leaveDays,
      r.wageType,
      r.wageRate,
      r.wageEarned + r.overtimeEarned,
      r.overtimeEarned,
      r.advanceTaken,
      r.bonusEarned,
      r.deductions,
      r.payoutDone,
      r.periodNet
    ]);
    const csv = [headers.join(','), ...lines.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_month_summary_${summaryMonthKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportRegisterCsv = () => {
    const headers = [
      'Emp Code',
      'Name',
      'Month',
      'Salary',
      'P Attendance',
      'Gross Salary',
      'PF',
      'TDS',
      'ESIC',
      'PT',
      'Allowance',
      'Deduction',
      'Upad',
      'Bonus',
      'Net Salary',
      'Sign'
    ];
    const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = salaryRegister.rows.map((r) => [
      csvCell(r.employeeCode),
      csvCell(r.name),
      csvCell(r.monthLabel || registerRangeLabel),
      r.wageRate,
      r.presentDays,
      r.grossSalary,
      r.pf,
      r.tds,
      r.esic,
      r.pt,
      r.allowance,
      r.deduction,
      r.advance,
      r.bonus,
      r.netSalary,
      ''
    ]);
    const totalsLine = [
      '',
      csvCell(`${t('Total')} (${registerTotals.workerCount})`),
      '',
      '',
      registerTotals.totalPresentDays,
      registerTotals.totalGross,
      registerTotals.totalPf,
      registerTotals.totalTds,
      registerTotals.totalEsic,
      registerTotals.totalPt,
      registerTotals.totalAllowance,
      registerTotals.totalDeduction,
      registerTotals.totalAdvance,
      registerTotals.totalBonus,
      registerTotals.totalNet,
      ''
    ];
    const csv = [headers.join(','), ...lines.map((row) => row.join(',')), totalsLine.join(',')].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_salary_register_${registerFromMonth}_${registerToMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintRegister = () => {
    printRojgarSalaryRegister({
      rows: salaryRegister.rows,
      summary: registerTotals,
      monthLabel: registerRangeLabel,
      storeName: settings?.storeName || '',
      labels: {
        title: t('Monthly Salary Register'),
        employeeCode: t('Employee Code'),
        name: t('Name'),
        salary: t('Salary'),
        presentAttendance: t('P Attendance'),
        grossSalary: t('Gross Salary'),
        pf: t('PF'),
        tds: t('TDS'),
        esic: t('ESIC'),
        pt: t('PT'),
        allowance: t('Allowance'),
        deduction: t('Deduction'),
        advance: t('Upad'),
        bonus: t('Bonus'),
        netSalary: t('Net Salary'),
        sign: t('Sign'),
        total: t('Total'),
        generatedOn: t('Generated on'),
        formula: t('Net Salary = Gross Salary + Allowance + Bonus - PF - TDS - ESIC - PT - Deduction - Upad'),
        statutoryNote: t('Statutory deductions are calculated on gross salary.'),
        allowanceNote: t('Allowance includes overtime earnings.'),
        day: t('Day'),
        month: t('Month'),
        hour: t('Hour')
      }
    });
  };

  const getSlipStore = () => ({
    name: settings?.storeName || '',
    address: settings?.address || '',
    phone: settings?.phone || '',
    gstin: settings?.gstin || '',
    logoUrl: settings?.logoUrl || ''
  });

  const getSlipLabels = () => ({
    title: t('Salary Slip'),
    name: t('Name'),
    employeeCode: t('Employee Code'),
    role: t('Role'),
    wageRate: t('Wage Rate'),
    paidDays: t('Paid Days'),
    attendance: t('Attendance'),
    earnings: t('Earnings'),
    deductions: t('Deductions'),
    grossSalary: t('Gross Salary'),
    allowance: t('Allowance'),
    bonus: t('Bonus'),
    pf: t('PF'),
    tds: t('TDS'),
    esic: t('ESIC'),
    pt: t('PT'),
    loan: t('Loan'),
    otherDeduction: t('Other Deduction'),
    advance: t('Upad'),
    totalEarnings: t('Total Earnings'),
    totalDeductions: t('Total Deductions'),
    netPay: t('Net Pay'),
    netPayInWords: t('Net Pay in Words'),
    mobile: t('Mobile'),
    gstin: t('GSTIN'),
    generatedOn: t('Generated on'),
    month: t('Month'),
    hour: t('Hour'),
    day: t('Day'),
    presentAttendance: t('P Attendance'),
    formula: t('Net Salary = Gross Salary + Allowance + Bonus - PF - TDS - ESIC - PT - Deduction - Upad'),
    statutoryNote: t('Statutory deductions are calculated on gross salary.'),
    allowanceNote: t('Allowance includes overtime earnings.'),
    employeeSignature: t('Employee Signature'),
    authorisedSignatory: t('Authorised Signatory')
  });

  const handlePrintSlip = (row) => {
    printRojgarSalarySlips({
      rows: [row],
      monthLabel: row.monthLabel || registerRangeLabel,
      store: getSlipStore(),
      labels: getSlipLabels()
    });
  };

  const handlePrintAllSlips = () => {
    if (!salaryRegister.rows.length) return;
    printRojgarSalarySlips({
      rows: salaryRegister.rows,
      monthLabel: registerRangeLabel,
      store: getSlipStore(),
      labels: getSlipLabels()
    });
  };

  const openBulkSlips = () => {
    setBulkSlipWorkerId('all');
    setBulkSlipFromMonth(registerFromMonth);
    setBulkSlipToMonth(registerToMonth);
    setBulkSlipOpen(true);
  };

  const handlePrintBulkSlips = () => {
    const monthKeys = enumerateRojgarMonthKeys(bulkSlipFromMonth, bulkSlipToMonth);
    const rows = collectRojgarSalarySlipRows({
      workers,
      entries,
      monthKeys,
      workerIds: bulkSlipWorkerId === 'all' ? [] : [bulkSlipWorkerId]
    });
    if (!rows.length) {
      showToast('error', t('No salary slips found for the selected range.'));
      return;
    }
    printRojgarSalarySlips({
      rows,
      store: getSlipStore(),
      labels: getSlipLabels()
    });
    setBulkSlipOpen(false);
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl border shadow-lg text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? <LuCircleCheckBig className="w-[18px] h-[18px]" /> : <LuTriangleAlert className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-gray-100 border border-gray-200">
          <button
            type="button"
            onClick={() => setViewMode('ledger')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              viewMode === 'ledger' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <LuUserCheck className="w-[15px] h-[15px]" />
            {t('Worker Ledger')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('monthSummary')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              viewMode === 'monthSummary' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <LuUsers className="w-[15px] h-[15px]" />
            {t('Month Summary')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('salaryRegister')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              viewMode === 'salaryRegister' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <LuPrinter className="w-[15px] h-[15px]" />
            {t('Salary Register')}
          </button>
        </div>
      </div>

      {viewMode === 'ledger' ? (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Worker Picker */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-gray-100 space-y-2">
            <div className="relative">
              <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={workerSearch}
                onChange={(e) => {
                  setWorkerSearch(e.target.value);
                  setWorkerPage(1);
                }}
                placeholder={t('Search worker...')}
                className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
              />
            </div>
          </div>

          <div className="divide-y divide-gray-100 max-h-[520px] overflow-y-auto">
            {pagedWorkers.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-500">{t('No workers found')}</div>
            ) : (
              pagedWorkers.map((w) => {
                const wid = String(w.id || w._id);
                const isSelected = selectedWorker && String(selectedWorker.id || selectedWorker._id) === wid;
                const bal = Number(w.balance || 0);
                return (
                  <button
                    key={wid}
                    type="button"
                    onClick={() => {
                      setSelectedWorkerId(wid);
                      setLedgerPage(1);
                    }}
                    className={`w-full text-left p-3.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected ? 'bg-gray-900 text-white' : 'hover:bg-gray-50 text-gray-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{w.name}</div>
                      <div className={`text-[11px] truncate ${isSelected ? 'text-gray-300' : 'text-gray-500'}`}>
                        {w.roleTitle || 'Helper'} • {formatCurrency(w.wageRate)}/{w.wageType === 'MONTHLY' ? t('Mo') : t('Day')}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs font-bold">
                      <span
                        className={
                          isSelected
                            ? 'text-white'
                            : bal > 0.01
                              ? 'text-emerald-700'
                              : bal < -0.01
                                ? 'text-rose-700'
                                : 'text-gray-500'
                        }
                      >
                        {bal > 0.01
                          ? `+${formatCurrency(bal)}`
                          : bal < -0.01
                            ? `-${formatCurrency(Math.abs(bal))}`
                            : '₹0.00'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <Pagination
            currentPage={safeWorkerPage}
            totalItems={filteredWorkers.length}
            pageSize={10}
            onPageChange={setWorkerPage}
            compact
            label="workers"
          />
        </div>

        {/* Right Worker Passbook */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedWorker ? (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-10 text-center text-xs text-gray-500">
              {t('Select a worker to view their Rojgar passbook, Upad, and salary payouts.')}
            </div>
          ) : (
            <>
              {/* Worker Summary Header */}
              <div className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <LuUserCheck className="w-[18px] h-[18px] text-gray-700" />
                      <h3 className="text-base font-bold text-gray-900">{selectedWorker.name}</h3>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-gray-100 text-gray-700">
                        {selectedWorker.roleTitle || 'Helper'}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 font-mono">
                      {selectedWorker.wageType === 'MONTHLY'
                        ? `${formatCurrency(selectedWorker.wageRate)} / ${t('Month')}`
                        : `${formatCurrency(selectedWorker.wageRate)} / ${t('Day')}`}
                      {selectedWorker.phone ? ` • ${selectedWorker.phone}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleWhatsAppShare}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                    >
                      <LuMessageSquare className="w-[15px] h-[15px]" />
                      {t('WhatsApp Hisab')}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-gray-700 text-xs font-semibold hover:bg-gray-50 cursor-pointer"
                    >
                      <LuDownload className="w-[15px] h-[15px]" />
                      {t('CSV')}
                    </button>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openTxModal('PAYOUT')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <LuPlus className="w-[15px] h-[15px]" />
                    {t('Pay Salary / Rojgar')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('ADVANCE')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <LuPlus className="w-[15px] h-[15px]" />
                    {t('Give Upad / Advance')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('BONUS')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                  >
                    {t('+ Bonus / Extra')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openTxModal('DEDUCTION')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer"
                  >
                    {t('- Deduction')}
                  </button>
                </div>

                {/* Period KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-gray-100 text-xs">
                  <div className="p-2.5 rounded-xl bg-gray-50">
                    <div className="text-[10px] text-gray-500 font-medium">{t('Earned (+)')}</div>
                    <div className="font-bold font-mono text-emerald-700 mt-0.5">{formatCurrency(statement.summary.totalCreditEarned)}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50">
                    <div className="text-[10px] text-gray-500 font-medium">{t('Paid & Upad (-)')}</div>
                    <div className="font-bold font-mono text-rose-700 mt-0.5">{formatCurrency(statement.summary.totalDebitPaid)}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50">
                    <div className="text-[10px] text-gray-500 font-medium">{t('Attendance')}</div>
                    <div className="font-bold font-mono text-gray-900 mt-0.5">
                      {statement.summary.presentDays}P • {statement.summary.halfDays}H • {statement.summary.absentDays}A
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50">
                    <div className="text-[10px] text-gray-500 font-medium">{t('Closing Balance')}</div>
                    <div
                      className={`font-bold font-mono mt-0.5 ${
                        statement.summary.closingBalance > 0.01
                          ? 'text-emerald-700'
                          : statement.summary.closingBalance < -0.01
                            ? 'text-rose-700'
                            : 'text-gray-800'
                      }`}
                    >
                      {statement.summary.closingBalance > 0.01
                        ? `${t('Due')}: ${formatCurrency(statement.summary.closingBalance)}`
                        : statement.summary.closingBalance < -0.01
                          ? `${t('Upad')}: ${formatCurrency(Math.abs(statement.summary.closingBalance))}`
                          : t('Settled')}
                    </div>
                  </div>
                </div>
              </div>

              {/* Filters & Passbook Entries */}
              <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
                <div className="p-3 border-b border-gray-100 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {DATE_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setDateFilter(p.id);
                          setLedgerPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                          dateFilter === p.id
                            ? 'bg-gray-900 text-white border-gray-900'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        {t(p.label)}
                      </button>
                    ))}
                  </div>

                  {dateFilter === 'custom' && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => setCustomStartDate(e.target.value)}
                        className="px-2.5 py-1.5 border border-gray-200 rounded-lg"
                      />
                      <span className="text-gray-400">→</span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => setCustomEndDate(e.target.value)}
                        className="px-2.5 py-1.5 border border-gray-200 rounded-lg"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEntryKindFilters([]);
                        setLedgerPage(1);
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-semibold border cursor-pointer ${
                        entryKindFilters.length === 0
                          ? 'bg-gray-800 text-white border-gray-800'
                          : 'bg-gray-50 text-gray-600 border-gray-200'
                      }`}
                    >
                      {t('All Entries')}
                    </button>
                    {[
                      { id: 'ATTENDANCE', label: 'Attendance' },
                      { id: 'PAYOUT', label: 'Payouts' },
                      { id: 'ADVANCE', label: 'Upad / Advance' },
                      { id: 'BONUS', label: 'Bonus' },
                      { id: 'DEDUCTION', label: 'Deductions' }
                    ].map((k) => {
                      const active = entryKindFilters.includes(k.id);
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => {
                            setEntryKindFilters((prev) => toggleMultiFilterValue(prev, k.id));
                            setLedgerPage(1);
                          }}
                          className={`px-2 py-1 rounded-md text-[10px] font-semibold border cursor-pointer ${
                            active
                              ? 'bg-gray-800 text-white border-gray-800'
                              : 'bg-gray-50 text-gray-600 border-gray-200'
                          }`}
                        >
                          {t(k.label)}
                        </button>
                      );
                    })}
                    <MultiSelectFilter
                      label={t('Mode')}
                      allLabel={t('All Modes')}
                      selected={paymentModeFilters}
                      onChange={(vals) => {
                        setPaymentModeFilters(vals);
                        setLedgerPage(1);
                      }}
                      options={ROJGAR_PAYMENT_MODES.map((m) => ({ value: m, label: t(m) }))}
                    />
                    <div className="relative w-44">
                      <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-2.5 top-1.5" />
                      <input
                        type="text"
                        value={entrySearch}
                        onChange={(e) => {
                          setEntrySearch(e.target.value);
                          setLedgerPage(1);
                        }}
                        placeholder={t('Search entry ref, note...')}
                        className="w-full pl-8 pr-2.5 py-1 text-[11px] bg-gray-50 border border-gray-200 rounded-md"
                      />
                    </div>
                  </div>
                </div>

                {pagedRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-500">
                    {t('No ledger entries found for the selected filter.')}
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[11px] uppercase tracking-wide text-gray-500">
                            <th className="py-2.5 px-3 font-semibold">{t('Date')}</th>
                            <th className="py-2.5 px-3 font-semibold">{t('Particulars')}</th>
                            <th className="py-2.5 px-3 font-semibold text-right">{t('Earned (+)')}</th>
                            <th className="py-2.5 px-3 font-semibold text-right">{t('Paid (-)')}</th>
                            <th className="py-2.5 px-3 font-semibold text-right">{t('Balance')}</th>
                            <th className="py-2.5 px-3 font-semibold text-right">{t('Action')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {pagedRows.map((row) => (
                            <tr key={row.id} className="hover:bg-gray-50/60">
                              <td className="py-2.5 px-3 font-mono text-[11px] text-gray-600 whitespace-nowrap">
                                <div>{formatDisplayDateIN(row.date || row.createdAt)}</div>
                                {row.entryNumber && <div className="text-[10px] text-gray-400">{row.entryNumber}</div>}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      row.entryKind === 'ATTENDANCE'
                                        ? 'bg-blue-50 text-blue-700'
                                        : row.entryKind === 'PAYOUT'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : row.entryKind === 'ADVANCE'
                                            ? 'bg-rose-50 text-rose-700'
                                            : row.entryKind === 'BONUS'
                                              ? 'bg-purple-50 text-purple-700'
                                              : 'bg-gray-100 text-gray-700'
                                    }`}
                                  >
                                    {row.entryKind}
                                  </span>
                                  {row.attendanceStatus && (
                                    <span className="text-[11px] font-semibold text-gray-800">{row.attendanceStatus}</span>
                                  )}
                                  {row.paymentMode && (
                                    <span className="text-[11px] font-medium text-gray-600">
                                      {row.paymentMode}
                                      {row.accountName ? ` • ${row.accountName}` : ''}
                                    </span>
                                  )}
                                  {row.linkedExpenseNumber && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-800 border border-amber-200 font-mono">
                                      {row.linkedExpenseNumber}
                                    </span>
                                  )}
                                </div>
                                {row.note && <div className="text-[11px] text-gray-500 mt-0.5">{row.note}</div>}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                                {row.type === 'CREDIT' ? formatCurrency(row.amount) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-700">
                                {row.type === 'DEBIT' ? formatCurrency(row.amount) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                                {formatCurrency(row.runningBalance)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                {row.entryKind !== 'OPENING' && (
                                  <button
                                    type="button"
                                    onClick={() => setDeletingEntry(row)}
                                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title={t('Delete entry')}
                                  >
                                    <LuTrash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <Pagination
                      currentPage={safeLedgerPage}
                      totalItems={statement.rows.length}
                      pageSize={ledgerPageSize}
                      onPageChange={setLedgerPage}
                      onPageSizeChange={setLedgerPageSize}
                      label="entries"
                    />
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      ) : viewMode === 'monthSummary' ? (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-gray-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-gray-900">{t('Month Summary')}</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t('Monthly salary summary by worker')} • {formatMonthLabel(summaryMonthKey)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="month"
                    value={summaryMonthKey}
                    onChange={(e) => {
                      setSummaryMonthKey(e.target.value || formatRojgarMonthKey(new Date()));
                      setSummaryPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleExportSummaryCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    <LuDownload className="w-[15px] h-[15px]" />
                    {t('CSV')}
                  </button>
                </div>
              </div>

              <div className="relative max-w-sm">
                <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={summarySearch}
                  onChange={(e) => {
                    setSummarySearch(e.target.value);
                    setSummaryPage(1);
                  }}
                  placeholder={t('Search worker, role or phone...')}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 p-4 border-b border-gray-100 text-xs">
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Total Workers')}</div>
                <div className="font-bold font-mono text-gray-900 mt-0.5">{summaryTotals.workers}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Total Attendance')}</div>
                <div className="font-bold font-mono text-blue-700 mt-0.5">
                  {Number(summaryTotals.effectiveDays.toFixed(1))} {t('Days')}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Month Salary')}</div>
                <div className="font-bold font-mono text-emerald-700 mt-0.5">
                  {formatCurrency(summaryTotals.monthSalary)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Upad')}</div>
                <div className="font-bold font-mono text-rose-700 mt-0.5">
                  {formatCurrency(summaryTotals.advance)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Bonus')}</div>
                <div className="font-bold font-mono text-purple-700 mt-0.5">
                  {formatCurrency(summaryTotals.bonus)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Net Salary')}</div>
                <div
                  className={`font-bold font-mono mt-0.5 ${
                    summaryTotals.net < 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(summaryTotals.net)}
                </div>
              </div>
            </div>

            {pagedSummaryRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">
                {t('No workers found for the selected month.')}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[11px] uppercase tracking-wide text-gray-500">
                        <th className="py-2.5 px-3 font-semibold">{t('Employee Code')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('Name')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('Total Attendance')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Salary')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Month Salary')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Upad')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Bonus')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Deductions')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Paid')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Net Salary')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedSummaryRows.map((row) => (
                        <tr key={row.workerId} className="hover:bg-gray-50/60">
                          <td className="py-3 px-3 font-mono text-[11px] text-gray-600">
                            {row.employeeCode || '—'}
                          </td>
                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWorkerId(row.workerId);
                                setLedgerPage(1);
                                setViewMode('ledger');
                              }}
                              className="text-left cursor-pointer"
                            >
                              <div className="font-bold text-gray-900 hover:text-emerald-700">{row.name}</div>
                              <div className="text-[10px] text-gray-500">
                                {row.roleTitle} •{' '}
                                {row.wageType === 'MONTHLY'
                                  ? t('Monthly')
                                  : row.wageType === 'HOURLY'
                                    ? t('Hourly Wage')
                                    : t('Daily Wage')}
                              </div>
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-mono font-semibold text-gray-900">
                              {Number(row.effectiveDays.toFixed(1))} {t('Days')}
                            </div>
                            <div className="text-[10px] text-gray-500">
                              {row.presentDays}P • {row.halfDays}H • {row.absentDays}A
                              {row.leaveDays ? ` • ${row.leaveDays}L` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-gray-700">
                            {formatCurrency(row.wageRate)}
                            <span className="text-[10px] text-gray-400">
                              /{row.wageType === 'MONTHLY' ? t('Month') : row.wageType === 'HOURLY' ? t('Hour') : t('Day')}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700">
                            <div>{formatCurrency(row.wageEarned + row.overtimeEarned)}</div>
                            {row.overtimeEarned > 0 && (
                              <div className="text-[10px] text-gray-400">
                                OT: {formatCurrency(row.overtimeEarned)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-rose-700">
                            {formatCurrency(row.advanceTaken)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-purple-700">
                            {formatCurrency(row.bonusEarned)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-amber-700">
                            {formatCurrency(row.deductions)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-gray-700">
                            {formatCurrency(row.payoutDone)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-gray-900">
                            {formatCurrency(row.periodNet)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-gray-50/80 font-semibold">
                        <td className="py-2.5 px-3" colSpan={2}>
                          {t('Total')}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {Number(summaryTotals.effectiveDays.toFixed(1))} {t('Days')}
                        </td>
                        <td className="py-2.5 px-3" />
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                          {formatCurrency(summaryTotals.monthSalary)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                          {formatCurrency(summaryTotals.advance)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-purple-700">
                          {formatCurrency(summaryTotals.bonus)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                          {formatCurrency(summaryTotals.deductions)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                          {formatCurrency(summaryTotals.paid)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-900">
                          {formatCurrency(summaryTotals.net)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="px-3 py-2 text-[10px] text-gray-500 border-t border-gray-100">
                  {t('Net Salary = Month Salary + Bonus - Upad - Deduction - Paid')}
                </div>
                <Pagination
                  currentPage={safeSummaryPage}
                  totalItems={summaryRows.length}
                  pageSize={summaryPageSize}
                  onPageChange={setSummaryPage}
                  onPageSizeChange={setSummaryPageSize}
                  label="workers"
                />
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="p-4 border-b border-gray-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-gray-900">{t('Monthly Salary Register')}</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t('Salary Register')} • {registerRangeLabel}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                    {t('From Month')}
                    <input
                      type="month"
                      value={registerFromMonth}
                      onChange={(e) => {
                        const next = e.target.value || formatRojgarMonthKey(new Date());
                        setRegisterFromMonth(next);
                        if (next > registerToMonth) setRegisterToMonth(next);
                        setRegisterPage(1);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                    {t('To Month')}
                    <input
                      type="month"
                      value={registerToMonth}
                      onChange={(e) => {
                        const next = e.target.value || registerFromMonth;
                        setRegisterToMonth(next);
                        if (next < registerFromMonth) setRegisterFromMonth(next);
                        setRegisterPage(1);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const current = formatRojgarMonthKey(new Date());
                      setRegisterFromMonth(current);
                      setRegisterToMonth(current);
                      setRegisterPage(1);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    {t('This Month')}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintRegister}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    <LuPrinter className="w-[15px] h-[15px]" />
                    {t('Print Register')}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintAllSlips}
                    disabled={!salaryRegister.rows.length}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <LuPrinter className="w-[15px] h-[15px]" />
                    {t('Print Slips')}
                  </button>
                  <button
                    type="button"
                    onClick={() => (bulkSlipOpen ? setBulkSlipOpen(false) : openBulkSlips())}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                      bulkSlipOpen
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <LuUsers className="w-[15px] h-[15px]" />
                    {t('Bulk Slips')}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRegisterCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    <LuDownload className="w-[15px] h-[15px]" />
                    {t('CSV')}
                  </button>
                </div>
              </div>

              {bulkSlipOpen && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-gray-900">{t('Bulk Salary Slips')}</div>
                    <button
                      type="button"
                      onClick={() => setBulkSlipOpen(false)}
                      className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-white cursor-pointer"
                      title={t('Close')}
                    >
                      <LuX className="w-[15px] h-[15px]" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-[10px] font-semibold text-gray-600">
                      <span className="block mb-1">{t('Employee')}</span>
                      <select
                        value={bulkSlipWorkerId}
                        onChange={(e) => setBulkSlipWorkerId(e.target.value)}
                        className="min-w-[180px] px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                      >
                        <option value="all">{t('All Employees')}</option>
                        {workers.map((worker) => {
                          const workerId = String(worker.id || worker._id || '');
                          return (
                            <option key={workerId} value={workerId}>
                              {worker.name}
                              {worker.employeeCode ? ` (${worker.employeeCode})` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <label className="text-[10px] font-semibold text-gray-600">
                      <span className="block mb-1">{t('From Month')}</span>
                      <input
                        type="month"
                        value={bulkSlipFromMonth}
                        onChange={(e) => setBulkSlipFromMonth(e.target.value || registerFromMonth)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                      />
                    </label>
                    <label className="text-[10px] font-semibold text-gray-600">
                      <span className="block mb-1">{t('To Month')}</span>
                      <input
                        type="month"
                        value={bulkSlipToMonth}
                        onChange={(e) => setBulkSlipToMonth(e.target.value || bulkSlipFromMonth)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handlePrintBulkSlips}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <LuPrinter className="w-[15px] h-[15px]" />
                      {t('Generate Salary Slips')}
                    </button>
                  </div>
                  <p className="text-[10px] text-gray-500">
                    {t('Select all employees or one employee, then choose a single month or a month range.')}
                  </p>
                </div>
              )}

              <div className="relative max-w-sm">
                <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={registerSearch}
                  onChange={(e) => {
                    setRegisterSearch(e.target.value);
                    setRegisterPage(1);
                  }}
                  placeholder={t('Search worker, role or phone...')}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 p-4 border-b border-gray-100 text-xs">
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Total Workers')}</div>
                <div className="font-bold font-mono text-gray-900 mt-0.5">{registerWorkerCount}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Gross Salary')}</div>
                <div className="font-bold font-mono text-emerald-700 mt-0.5">
                  {formatCurrency(registerTotals.totalGross)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Deductions')}</div>
                <div className="font-bold font-mono text-amber-700 mt-0.5">
                  {formatCurrency(registerTotals.totalAllDeductions)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Bonus')}</div>
                <div className="font-bold font-mono text-purple-700 mt-0.5">
                  {formatCurrency(registerTotals.totalBonus)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-gray-50">
                <div className="text-[10px] text-gray-500 font-medium">{t('Net Salary')}</div>
                <div
                  className={`font-bold font-mono mt-0.5 ${
                    registerTotals.totalNet < 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(registerTotals.totalNet)}
                </div>
              </div>
            </div>

            {pagedRegisterRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">
                {t('No salary register rows for the selected month.')}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[10px] uppercase tracking-wide text-gray-500">
                        <th className="py-2.5 px-3 font-semibold">{t('Employee Code')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('Name')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('Month')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Salary')}</th>
                        <th className="py-2.5 px-3 font-semibold text-center">{t('P Attendance')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Gross Salary')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('PF')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('TDS')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('ESIC')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('PT')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Allowance')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Deduction')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Upad')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Bonus')}</th>
                        <th className="py-2.5 px-3 font-semibold text-right">{t('Net Salary')}</th>
                        <th className="py-2.5 px-3 font-semibold">{t('Sign')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedRegisterRows.map((row) => (
                        <tr key={`${row.workerId}-${row.monthKey || ''}`} className="hover:bg-gray-50/60">
                          <td className="py-2.5 px-3 font-mono text-[10px] text-gray-600">
                            {row.employeeCode || '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedWorkerId(row.workerId);
                                setLedgerPage(1);
                                setViewMode('ledger');
                              }}
                              className="text-left cursor-pointer"
                            >
                              <div className="font-bold text-gray-900 hover:text-emerald-700">{row.name}</div>
                              <div className="text-[9px] text-gray-500">{row.roleTitle}</div>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-[10px] font-semibold text-gray-600">
                            {row.monthLabel || registerRangeLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                            {formatCurrency(row.wageRate)}
                            <span className="text-[9px] text-gray-400">
                              /{row.wageType === 'MONTHLY' ? t('Month') : row.wageType === 'HOURLY' ? t('Hour') : t('Day')}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="font-mono font-semibold text-gray-900">{row.presentDays}</div>
                            <div className="text-[9px] text-gray-500">
                              {row.halfDays ? `${row.halfDays}H` : ''}
                              {row.halfDays && (row.absentDays || row.leaveDays) ? ' • ' : ''}
                              {row.absentDays ? `${row.absentDays}A` : ''}
                              {row.absentDays && row.leaveDays ? ' • ' : ''}
                              {row.leaveDays ? `${row.leaveDays}L` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                            {formatCurrency(row.grossSalary)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-700">{formatCurrency(row.pf)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-700">{formatCurrency(row.tds)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-700">{formatCurrency(row.esic)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-700">{formatCurrency(row.pt)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-blue-700">{formatCurrency(row.allowance)}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                            <div>{formatCurrency(row.deduction)}</div>
                            {row.loan > 0 && (
                              <div className="text-[9px] text-gray-400">
                                {t('Loan')}: {formatCurrency(row.loan)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                            {formatCurrency(row.advance)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-purple-700">{formatCurrency(row.bonus)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                            {formatCurrency(row.netSalary)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="h-6 w-14 border-b border-dotted border-gray-400" />
                              <button
                                type="button"
                                onClick={() => handlePrintSlip(row)}
                                title={t('Print Slip')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-gray-200 text-[10px] font-semibold text-gray-600 hover:bg-gray-100 cursor-pointer"
                              >
                                <LuPrinter className="w-[12px] h-[12px]" />
                                {t('Slip')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-gray-50/80 font-semibold">
                        <td className="py-2.5 px-3" colSpan={3}>
                          {t('Total')} ({registerTotals.workerCount})
                        </td>
                        <td className="py-2.5 px-3" />
                        <td className="py-2.5 px-3 text-center font-mono">{registerTotals.totalPresentDays}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                          {formatCurrency(registerTotals.totalGross)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                          {formatCurrency(registerTotals.totalPf)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                          {formatCurrency(registerTotals.totalTds)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                          {formatCurrency(registerTotals.totalEsic)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-700">
                          {formatCurrency(registerTotals.totalPt)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-700">
                          {formatCurrency(registerTotals.totalAllowance)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                          {formatCurrency(registerTotals.totalDeduction)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-amber-700">
                          {formatCurrency(registerTotals.totalAdvance)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-purple-700">
                          {formatCurrency(registerTotals.totalBonus)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-gray-900">
                          {formatCurrency(registerTotals.totalNet)}
                        </td>
                        <td className="py-2.5 px-3" />
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="px-3 py-2 text-[10px] text-gray-500 border-t border-gray-100 space-y-0.5">
                  <div>{t('Net Salary = Gross Salary + Allowance + Bonus - PF - TDS - ESIC - PT - Deduction - Upad')}</div>
                  <div>{t('Statutory deductions are calculated on gross salary.')}</div>
                  <div>{t('Allowance includes overtime earnings.')}</div>
                </div>
                <Pagination
                  currentPage={safeRegisterPage}
                  totalItems={salaryRegister.rows.length}
                  pageSize={registerPageSize}
                  onPageChange={setRegisterPage}
                  onPageSizeChange={setRegisterPageSize}
                  label="workers"
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Add Transaction Modal */}
      {modalKind && selectedWorker && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
              <h3 className="text-sm font-bold text-gray-900">
                {modalKind === 'PAYOUT'
                  ? t('Pay Salary / Rojgar')
                  : modalKind === 'ADVANCE'
                    ? t('Give Upad / Advance')
                    : modalKind === 'BONUS'
                      ? t('Add Bonus / Extra')
                      : t('Add Deduction')} — {selectedWorker.name}
              </h3>
              <button
                type="button"
                onClick={() => setModalKind(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSaveTx} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹)')} *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                  />
                </div>
              </div>

              {(modalKind === 'PAYOUT' || modalKind === 'ADVANCE') && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">{t('Payment Mode')}</label>
                    <select
                      value={txMode}
                      onChange={(e) => setTxMode(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white"
                    >
                      {ROJGAR_PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {t(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">{t('Reference / UTR')}</label>
                    <input
                      type="text"
                      value={txRef}
                      onChange={(e) => setTxRef(e.target.value)}
                      placeholder={t('Optional')}
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                    />
                  </div>
                </div>
              )}

              {(modalKind === 'PAYOUT' || modalKind === 'ADVANCE') && (
                <PaymentAccountSelector
                  financialAccounts={financialAccounts}
                  paymentMode={txMode}
                  accountId={txAccountId}
                  onChangeAccountId={setTxAccountId}
                />
              )}

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder={t('Optional details...')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                />
              </div>

              {(modalKind === 'PAYOUT' || modalKind === 'ADVANCE') && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToBooks}
                    onChange={(e) => setSyncToBooks(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-gray-900">
                      {t('Sync to Expenses & Cash/Bank Book')}
                    </div>
                    <div className="text-[11px] text-gray-500">
                      {t('Automatically records under Staff Salaries & Wages and updates Cash/Bank Book.')}
                    </div>
                  </div>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalKind(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-700 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingTx}
                  className="px-4 py-2 rounded-xl bg-gray-900 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingTx ? t('Saving...') : t('Save Entry')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Entry Confirm */}
      {deletingEntry && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-sm w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Entry?')}</h3>
            <p className="text-xs text-gray-600">
              {t('Delete this {{kind}} entry of {{amount}}? Linked expense record (if synced) will also be removed.', {
                kind: deletingEntry.entryKind,
                amount: formatCurrency(deletingEntry.amount)
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingEntry(null)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteEntry}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
