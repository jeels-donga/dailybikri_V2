import React, { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuUserPlus,
  LuSearch,
  LuPenLine,
  LuTrash2,
  LuPhone,
  LuBookOpen,
  LuWallet,
  LuCalendar,
  LuCheck,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuDownload,
  LuX,
  LuLoaderCircle,
  LuFileText,
  LuUpload,
  LuFileSpreadsheet,
  LuInfo
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
const RojgarWorkerFormModal = lazy(() => import('./RojgarWorkerFormModal'));
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { generateEmployeeFormPdf } from '../utils/employeeFormPdf';
import { uploadToS3IfEnabled } from '../utils/s3Upload';
import { usePageHeader } from '../utils/pageHeader';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import {
  ROJGAR_PAYMENT_MODES,
  computeAttendanceWage,
  computeRojgarAttendanceReport,
  computeRojgarDirectorySummary,
  computeShiftHours,
  formatHoursAsClock,
  formatRojgarIsoDate,
  resolveRojgarAttendanceTimes
} from '../../shared/rojgarAutomation';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import {
  ROJGAR_ATTENDANCE_IMPORT_HEADERS,
  buildRojgarAttendanceSheetRows,
  matchRojgarAttendanceImport,
  parseRojgarAttendanceSheetRows,
  toRojgarAttendanceSheetCode
} from '../../shared/rojgarAttendanceImport';
import { objectsToCsv, parseSpreadsheetBuffer, triggerBlobDownload } from '../utils/spreadsheet';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

function formatCurrency(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

const ROJGAR_ATTENDANCE_BADGES = {
  PRESENT: { label: 'Present', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  HALF_DAY: { label: 'Half Day', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  ABSENT: { label: 'Absent', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  LEAVE: { label: 'Leave', className: 'bg-blue-50 text-blue-700 border-blue-200' }
};

function formatAttendanceDateLabel(dateKey) {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey || '-';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function firstDayOfMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function RojgarWorkersScreen({
  workers = [],
  entries = [],
  token,
  settings = null,
  financialAccounts = [],
  onRefresh,
  onOpenLedger,
  onOpenPayroll
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'Workers & Daily Attendance',
    'Manage karigars/workers, daily or monthly wages, daily attendance & quick payouts'
  );

  const [selectedDate, setSelectedDate] = useState(() => formatRojgarIsoDate(new Date()));
  const [searchTerm, setSearchTerm] = useState('');
  const [filterModes, setFilterModes] = useState([]);
  const [attendanceFilters, setAttendanceFilters] = useState([]);
  const [roleFilters, setRoleFilters] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [toast, setToast] = useState(null);

  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState(null);
  const [workerDocuments, setWorkerDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [savingWorker, setSavingWorker] = useState(false);
  const [pdfBusyId, setPdfBusyId] = useState('');

  const [deletingWorker, setDeletingWorker] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [busyWorkerId, setBusyWorkerId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);

  const [otModalWorker, setOtModalWorker] = useState(null);
  const [otStatus, setOtStatus] = useState('PRESENT');
  const [otHours, setOtHours] = useState('');
  const [otInTime, setOtInTime] = useState('');
  const [otOutTime, setOtOutTime] = useState('');
  const [otAmount, setOtAmount] = useState('');
  const [otNote, setOtNote] = useState('');
  const [savingOt, setSavingOt] = useState(false);

  const [payModalWorker, setPayModalWorker] = useState(null);
  const [payKind, setPayKind] = useState('PAYOUT');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => formatRojgarIsoDate(new Date()));
  const [payMode, setPayMode] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [savingPay, setSavingPay] = useState(false);

  const [attendanceReportOpen, setAttendanceReportOpen] = useState(false);
  const [importingReportSheet, setImportingReportSheet] = useState(false);
  const [reportImportResult, setReportImportResult] = useState(null);
  const reportFileInputRef = useRef(null);
  const [reportRange, setReportRange] = useState('this_month');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [reportWorkerId, setReportWorkerId] = useState('');
  const [reportStatusFilters, setReportStatusFilters] = useState([]);
  const [reportSearch, setReportSearch] = useState('');
  const [reportPage, setReportPage] = useState(1);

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

  const directory = useMemo(
    () =>
      computeRojgarDirectorySummary({
        workers,
        entries,
        targetDateKey: selectedDate
      }),
    [workers, entries, selectedDate]
  );

  const roleOptions = useMemo(() => {
    const roles = new Set();
    directory.workers.forEach((w) => {
      roles.add((w.roleTitle || 'Helper').trim());
    });
    return Array.from(roles).sort().map((rVal) => ({ value: rVal, label: rVal }));
  }, [directory.workers]);

  const filteredWorkers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return directory.workers.filter((w) => {
      if (filterModes.length > 0) {
        const matchesAnyMode = filterModes.some((fm) => {
          if (fm === 'ACTIVE') return w.status !== 'INACTIVE';
          if (fm === 'INACTIVE') return w.status === 'INACTIVE';
          if (fm === 'DAILY') return w.wageType === 'DAILY';
          if (fm === 'MONTHLY') return w.wageType === 'MONTHLY';
          if (fm === 'DUE') return Number(w.computedBalance || 0) > 0.01;
          if (fm === 'ADVANCE') return Number(w.computedBalance || 0) < -0.01;
          return false;
        });
        if (!matchesAnyMode) return false;
      }
      if (attendanceFilters.length > 0) {
        const att = w.todayStatus || 'UNMARKED';
        if (!matchesMultiFilter(attendanceFilters, att)) return false;
      }
      if (roleFilters.length > 0) {
        if (!matchesMultiFilter(roleFilters, (w.roleTitle || 'Helper').trim())) return false;
      }
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.roleTitle || '').toLowerCase().includes(q)
      );
    });
  }, [directory.workers, searchTerm, filterModes, attendanceFilters, roleFilters]);

  const { slice: pagedWorkers, safePage } = useMemo(
    () => paginate(filteredWorkers, page, pageSize),
    [filteredWorkers, page, pageSize]
  );

  const attendanceReport = useMemo(
    () =>
      computeRojgarAttendanceReport({
        workers,
        entries,
        range: reportRange,
        customStartDate: reportStartDate,
        customEndDate: reportEndDate,
        workerId: reportWorkerId,
        search: reportSearch,
        statusFilter: reportStatusFilters
      }),
    [
      workers,
      entries,
      reportRange,
      reportStartDate,
      reportEndDate,
      reportWorkerId,
      reportSearch,
      reportStatusFilters
    ]
  );

  const { slice: pagedReportGroups, safePage: reportSafePage } = useMemo(
    () => paginate(attendanceReport.groups, reportPage, 7),
    [attendanceReport.groups, reportPage]
  );

  const reportWorkerOptions = useMemo(
    () =>
      [...(workers || [])]
        .map((w) => ({ id: String(w.id || w._id || ''), name: w.name || 'Worker' }))
        .filter((w) => w.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [workers]
  );

  const handleReportRangeChange = (nextRange) => {
    setReportRange(nextRange);
    if (nextRange === 'custom') {
      if (!reportStartDate) setReportStartDate(firstDayOfMonthKey());
      if (!reportEndDate) setReportEndDate(formatRojgarIsoDate(new Date()));
    }
    setReportPage(1);
  };

  const handleExportAttendanceReportCsv = () => {
    const headers = [
      'Date',
      'Employee Code',
      'Worker',
      'Role',
      'Status',
      'In Time',
      'Out Time',
      'Wage Type',
      'Worked Hours',
      'Overtime Hours',
      'Overtime Amount',
      'Wage',
      'Note'
    ];
    const lines = attendanceReport.rows.map((row) => [
      row.dateKey,
      row.employeeCode || '',
      `"${String(row.workerName || '').replace(/"/g, '""')}"`,
      `"${String(row.roleTitle || '').replace(/"/g, '""')}"`,
      toRojgarAttendanceSheetCode(row.attendanceStatus),
      row.inTime || '',
      row.outTime || '',
      row.wageType,
      Number(row.workedHours || 0),
      Number(row.overtimeHours || 0),
      Number(row.overtimeAmount || 0),
      Number(row.amount || 0),
      `"${String(row.note || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...lines.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_attendance_${attendanceReport.startDate || 'all'}_${attendanceReport.endDate || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadReportAttendanceTemplate = async () => {
    try {
      const rows = buildRojgarAttendanceSheetRows({
        workers,
        entries,
        startDateKey: attendanceReport.startDate,
        endDateKey: attendanceReport.endDate
      });
      if (rows.length === 0) {
        showToast('error', t('No workers available for attendance on this date.'));
        return;
      }
      const csv = await objectsToCsv(rows, ROJGAR_ATTENDANCE_IMPORT_HEADERS);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      triggerBlobDownload(
        blob,
        `attendance_sheet_${attendanceReport.startDate || 'all'}_${attendanceReport.endDate || 'all'}.csv`
      );
    } catch (err) {
      console.error('Failed to build attendance sheet template:', err);
      showToast('error', t('Could not read the attendance sheet.'));
    }
  };

  const openAddWorker = () => {
    setEditingWorker(null);
    setWorkerDocuments([]);
    setDocumentsLoading(false);
    setWorkerModalOpen(true);
  };

  const openEditWorker = async (w) => {
    setEditingWorker(w);
    setWorkerDocuments([]);
    setWorkerModalOpen(true);
    const wid = getEntityId(w);
    if (!wid || isOptimisticRecord(w)) return;

    setDocumentsLoading(true);
    try {
      const { ok, data } = await fetchAllPages(`/api/rojgar/workers/${wid}/documents`, 'documents', {
        headers: getAuthHeaders()
      });
      if (ok && Array.isArray(data.documents)) {
        setWorkerDocuments(data.documents);
      }
    } catch {
      setWorkerDocuments([]);
    } finally {
      setDocumentsLoading(false);
    }
  };

  const handleSaveWorker = async ({ payload, pendingDocuments = [], removedDocumentIds = [] }) => {
    if (editingWorker && isOptimisticRecord(editingWorker)) {
      showToast('error', t('Failed to save worker.'));
      return;
    }

    const editingTarget = editingWorker;
    const wid = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(wid);
    const tempWorker = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id: wid,
          _id: editingTarget._id || wid,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('rworker'),
          balance: payload.openingBalance,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setSavingWorker(true);
    const result = await runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'rojgarWorkers',
              targetId: wid,
              patch: tempWorker,
              resolveServerItem: (d) => d?.worker
            }
          : {
              type: 'create',
              domain: 'rojgarWorkers',
              tempItem: tempWorker,
              resolveServerItem: (d) => d?.worker
            }
      ],
      request: async () => {
        const url = isEdit ? `/api/rojgar/workers/${wid}` : '/api/rojgar/workers';
        const config = { headers: getAuthHeaders(), silent: true };
        const res = isEdit
          ? await apiClient.put(url, payload, config)
          : await apiClient.post(url, payload, config);
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Failed to save worker.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Failed to save worker.'));
      }
    });

    if (!result.ok) {
      setSavingWorker(false);
      return;
    }

    const savedWorkerId = getEntityId(result.data?.worker || {}) || wid;
    let documentWarning = '';

    const documentTasks = [
      ...removedDocumentIds.map(async (documentId) => {
        try {
          const res = await apiClient.delete(
            `/api/rojgar/workers/${savedWorkerId}/documents/${documentId}`,
            { headers: getAuthHeaders(), silent: true }
          );
          if (!res.ok) documentWarning = t('Some document changes could not be saved.');
        } catch {
          documentWarning = t('Some document changes could not be saved.');
        }
      }),
      ...pendingDocuments.map(async (document) => {
        try {
          const uploaded = await uploadToS3IfEnabled({
            scope: 'worker_document',
            dataUrl: document.dataUrl,
            fileName: document.fileName || document.name || 'document',
            mimeType: document.mimeType || '',
            sizeBytes: document.size || 0,
            workerId: savedWorkerId,
            token
          });
          const docPayload = uploaded.directUpload
            ? {
                kind: document.kind,
                name: document.name,
                fileName: document.fileName,
                mimeType: uploaded.mimeType || document.mimeType,
                size: uploaded.size || document.size,
                s3Key: uploaded.key
              }
            : {
                kind: document.kind,
                name: document.name,
                fileName: document.fileName,
                dataUrl: document.dataUrl
              };
          const res = await apiClient.post(
            `/api/rojgar/workers/${savedWorkerId}/documents`,
            docPayload,
            { headers: getAuthHeaders(), silent: true }
          );
          if (!res.ok) documentWarning = t('Some document changes could not be saved.');
        } catch {
          documentWarning = t('Some document changes could not be saved.');
        }
      })
    ];
    await Promise.all(documentTasks);

    setSavingWorker(false);
    setWorkerModalOpen(false);
    setWorkerDocuments([]);
    showToast(
      documentWarning ? 'error' : 'success',
      documentWarning ||
        (isEdit ? t('Worker updated successfully.') : t('Worker added successfully.'))
    );
  };

  const handleDeleteWorker = async () => {
    if (!deletingWorker) return;
    setIsDeleting(true);
    try {
      const wid = deletingWorker.id || deletingWorker._id;
      const res = await apiClient.delete(`/api/rojgar/workers/${wid}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Worker removed successfully.'));
        setDeletingWorker(null);
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Failed to delete worker.'));
      }
    } catch {
      showToast('error', t('Network error while deleting worker.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadEmployeeForm = async (worker) => {
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      showToast('error', t('Failed to generate employee form.'));
      return;
    }

    setPdfBusyId(wid);
    try {
      let documents = [];
      try {
        const res = await apiClient.get(`/api/rojgar/workers/${wid}/documents`, {
          headers: getAuthHeaders()
        });
        const data = getApiData(res);
        if (res.ok && Array.isArray(data.documents)) documents = data.documents;
      } catch {
        documents = [];
      }

      const doc = await generateEmployeeFormPdf(worker, settings, documents);
      const fileBase =
        String(worker.name || 'employee')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'employee';
      doc.save(`${fileBase}-employee-form.pdf`);
      showToast('success', t('Employee form downloaded.'));
    } catch {
      showToast('error', t('Failed to generate employee form.'));
    } finally {
      setPdfBusyId('');
    }
  };

  const handleMarkSingleAttendance = async (worker, status) => {
    if (worker.noAttendanceCheck) {
      showToast(
        'error',
        t('Attendance check is disabled for {{name}}.', { name: worker.name })
      );
      return;
    }
    const joiningDateKey =
      worker.joiningDateKey || (worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '');
    if (joiningDateKey && selectedDate < joiningDateKey) {
      showToast('error', t('Attendance cannot be marked before the joining date.'));
      return;
    }
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      showToast('error', t('Could not save attendance.'));
      return;
    }
    const existing = worker.todayEntry;
    if (existing && isOptimisticRecord(existing)) {
      showToast('error', t('Could not save attendance.'));
      return;
    }

    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: status,
      overtimeHours: existing?.overtimeHours || 0,
      overtimeAmount: existing?.overtimeAmount || 0,
      workedHours: existing?.workedHours || 0,
      shiftHours: computeShiftHours(worker.shiftInTime, worker.shiftOutTime)
    });
    const entryPatch = {
      workerId: wid,
      workerName: worker.name,
      date: selectedDate,
      dateKey: selectedDate,
      entryKind: 'ATTENDANCE',
      type: 'CREDIT',
      attendanceStatus: wage.attendanceStatus,
      baseWage: wage.baseWage,
      workedHours: wage.workedHours,
      overtimeHours: wage.overtimeHours,
      overtimeAmount: wage.overtimeAmount,
      amount: wage.totalEarned,
      note: existing?.note || ''
    };
    const existingId = existing ? getEntityId(existing) : '';

    setBusyWorkerId('');
    showToast('success', t('Attendance updated for {{name}}.', { name: worker.name }));

    void runOptimisticDomain({
      actions: [
        existingId
          ? {
              type: 'update',
              domain: 'rojgarEntries',
              targetId: existingId,
              patch: entryPatch,
              resolveServerItem: (d) => (Array.isArray(d?.entries) ? d.entries[0] : undefined)
            }
          : {
              type: 'create',
              domain: 'rojgarEntries',
              tempItem: {
                ...entryPatch,
                id: createOptimisticId('rentry'),
                entryNumber: 'RJ-PENDING',
                createdAt: new Date().toISOString()
              },
              resolveServerItem: (d) => (Array.isArray(d?.entries) ? d.entries[0] : undefined)
            }
      ],
      request: async () => {
        const res = await apiClient.post(
          '/api/rojgar/attendance',
          {
            dateKey: selectedDate,
            records: [
              {
                workerId: wid,
                attendanceStatus: status,
                workedHours: existing?.workedHours || 0,
                overtimeHours: existing?.overtimeHours || 0,
                overtimeAmount: existing?.overtimeAmount || 0,
                note: existing?.note || ''
              }
            ]
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Could not save attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save attendance.'));
      }
    });
  };

  const handleMarkAllStatus = async (status = 'PRESENT') => {
    const attendancePool = directory.workers.filter(
      (w) =>
        w.status !== 'INACTIVE' &&
        !isOptimisticRecord(w) &&
        w.joinedOnTargetDate !== false
    );
    const activeList = attendancePool.filter((w) => !w.noAttendanceCheck);
    if (activeList.length === 0) {
      showToast(
        'error',
        t(
          attendancePool.length > 0
            ? 'All active workers are exempt from attendance check.'
            : 'No active workers found to mark attendance.'
        )
      );
      return;
    }

    const records = activeList.map((w) => ({
      workerId: getEntityId(w),
      attendanceStatus: status,
      workedHours: w.todayEntry?.workedHours || 0,
      overtimeHours: w.todayEntry?.overtimeHours || 0,
      overtimeAmount: w.todayEntry?.overtimeAmount || 0,
      note: w.todayEntry?.note || ''
    }));
    const actions = activeList.map((w) => {
      const wid = getEntityId(w);
      const existing = w.todayEntry;
      const existingId = existing && !isOptimisticRecord(existing) ? getEntityId(existing) : '';
      const wage = computeAttendanceWage({
        wageType: w.wageType,
        wageRate: w.wageRate,
        monthlyWorkingDays: w.monthlyWorkingDays,
        attendanceStatus: status,
        overtimeHours: existing?.overtimeHours || 0,
        overtimeAmount: existing?.overtimeAmount || 0,
        workedHours: existing?.workedHours || 0,
        shiftHours: computeShiftHours(w.shiftInTime, w.shiftOutTime)
      });
      const patch = {
        workerId: wid,
        workerName: w.name,
        date: selectedDate,
        dateKey: selectedDate,
        entryKind: 'ATTENDANCE',
        type: 'CREDIT',
        attendanceStatus: wage.attendanceStatus,
        baseWage: wage.baseWage,
        workedHours: wage.workedHours,
        overtimeHours: wage.overtimeHours,
        overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned,
        note: existing?.note || ''
      };
      const matchServer = (d) =>
        Array.isArray(d?.entries) ? d.entries.find((e) => String(e.workerId) === wid) : undefined;
      return existingId
        ? { type: 'update', domain: 'rojgarEntries', targetId: existingId, patch, resolveServerItem: matchServer }
        : {
            type: 'create',
            domain: 'rojgarEntries',
            tempItem: {
              ...patch,
              id: createOptimisticId('rentry'),
              entryNumber: 'RJ-PENDING',
              createdAt: new Date().toISOString()
            },
            resolveServerItem: matchServer
          };
    });

    setMarkingAll(false);
    showToast('success', t('Marked attendance for {{count}} active workers.', { count: activeList.length }));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          '/api/rojgar/attendance',
          {
            dateKey: selectedDate,
            records
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Failed to mark team attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Failed to mark team attendance.'));
      }
    });
  };

  const handleReportAttendanceSheetFile = async (file) => {
    if (!file) return;
    setImportingReportSheet(true);
    setReportImportResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const sheetRows = await parseSpreadsheetBuffer(buffer, file.name);
      const parsed = parseRojgarAttendanceSheetRows(sheetRows);
      const startDateKey = attendanceReport.startDate || '';
      const endDateKey = attendanceReport.endDate || '';
      // A single selected date (Custom → one day) applies undated rows to that
      // date, so a sheet without a Date column can still be imported.
      const singleDateKey = startDateKey && startDateKey === endDateKey ? startDateKey : '';
      const result = matchRojgarAttendanceImport({
        rows: parsed.rows,
        workers: workers.filter((w) => w.status !== 'INACTIVE'),
        ...(singleDateKey
          ? { targetDateKey: singleDateKey }
          : { rangeStartKey: startDateKey, rangeEndKey: endDateKey })
      });

      const matchesByDate = new Map();
      result.matches.forEach((match) => {
        if (!match.dateKey) return;
        if (!matchesByDate.has(match.dateKey)) matchesByDate.set(match.dateKey, new Map());
        matchesByDate.get(match.dateKey).set(match.workerId, match);
      });

      await Promise.all(Array.from(matchesByDate.entries()).map(async ([dateKey, matches]) => {
        const records = Array.from(matches.values()).map((match) => {
          const existing = entries.find(
            (entry) =>
              String(entry.workerId) === match.workerId &&
              entry.entryKind === 'ATTENDANCE' &&
              (entry.dateKey || formatRojgarIsoDate(entry.date)) === dateKey
          );
          const isOff = match.status === 'ABSENT' || match.status === 'LEAVE';
          const worker = workers.find((w) => getEntityId(w) === String(match.workerId));
          // Sheet punches win; when the sheet has none, the worker's set shift
          // time fills In/Out so the imported row carries the configured timing.
          const resolved = resolveRojgarAttendanceTimes({
            attendanceStatus: match.status,
            inTime: match.inTime || existing?.inTime || '',
            outTime: match.outTime || existing?.outTime || '',
            shiftInTime: worker?.shiftInTime || '09:00',
            shiftOutTime: worker?.shiftOutTime || '18:00',
            workedHours: existing?.workedHours || 0
          });
          const inTime = isOff ? '' : resolved.inTime;
          const outTime = isOff ? '' : resolved.outTime;
          const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
          return {
            workerId: match.workerId,
            attendanceStatus: match.status,
            inTime,
            outTime,
            workedHours: isOff ? 0 : hoursFromTimes || existing?.workedHours || 0,
            overtimeHours: existing?.overtimeHours || 0,
            overtimeAmount: existing?.overtimeAmount || 0,
            note: existing?.note || ''
          };
        });
        const res = await apiClient.post(
          '/api/rojgar/attendance',
          { dateKey, records },
          { headers: getAuthHeaders(), silent: true }
        );
        const data = getApiData(res);
        if (!res.ok) {
          throw new Error(data.message || t('Could not read the attendance sheet.'));
        }
      }));

      setReportImportResult({
        fileName: file.name,
        imported: result.matches.length,
        unmatched: result.unmatched.length,
        dateSkipped: result.dateSkipped.length,
        notMarkable: result.notMarkable.length,
        invalid: parsed.missingStatus
      });

      if (result.matches.length > 0) {
        showToast(
          'success',
          t('Attendance imported for {{count}} workers.', { count: result.matches.length })
        );
        await onRefresh?.();
      } else {
        showToast('error', t('{{count}} rows did not match any worker.', { count: parsed.rows.length }));
      }
    } catch (err) {
      console.error('Attendance register sheet import failed:', err);
      showToast('error', err?.message || t('Could not read the attendance sheet.'));
    } finally {
      setImportingReportSheet(false);
      if (reportFileInputRef.current) reportFileInputRef.current.value = '';
    }
  };

  const openOtModal = (worker) => {
    if (worker.noAttendanceCheck) {
      showToast(
        'error',
        t('Attendance check is disabled for {{name}}.', { name: worker.name })
      );
      return;
    }
    const joiningDateKey =
      worker.joiningDateKey || (worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '');
    if (joiningDateKey && selectedDate < joiningDateKey) {
      showToast('error', t('Attendance cannot be marked before the joining date.'));
      return;
    }
    setOtModalWorker(worker);
    setOtStatus(worker.todayStatus || 'PRESENT');
    setOtHours(worker.todayEntry?.overtimeHours ? String(worker.todayEntry.overtimeHours) : '');
    setOtInTime(worker.todayEntry?.inTime || worker.shiftInTime || '09:00');
    setOtOutTime(worker.todayEntry?.outTime || worker.shiftOutTime || '18:00');
    setOtAmount(worker.todayEntry?.overtimeAmount ? String(worker.todayEntry.overtimeAmount) : '');
    setOtNote(worker.todayEntry?.note || '');
  };

  const handleSaveOtAttendance = async (e) => {
    e.preventDefault();
    if (!otModalWorker) return;
    const worker = otModalWorker;
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      showToast('error', t('Could not save attendance.'));
      return;
    }
    const existing = worker.todayEntry;
    const existingId = existing && !isOptimisticRecord(existing) ? getEntityId(existing) : '';
    const otHrs = Math.max(0, Number(otHours) || 0);
    const otAmt = Math.max(0, Number(otAmount) || 0);
    const shiftHours = computeShiftHours(worker.shiftInTime, worker.shiftOutTime);
    const inTime = otInTime.trim();
    const outTime = otOutTime.trim();
    const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
    const workedHrs = hoursFromTimes || (worker.wageType === 'HOURLY' ? shiftHours : 0);
    const noteText = otNote.trim();
    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: otStatus,
      overtimeHours: otHrs,
      overtimeAmount: otAmt,
      workedHours: workedHrs,
      shiftHours
    });
    const entryPatch = {
      workerId: wid,
      workerName: worker.name,
      date: selectedDate,
      dateKey: selectedDate,
      entryKind: 'ATTENDANCE',
      type: 'CREDIT',
      attendanceStatus: wage.attendanceStatus,
      baseWage: wage.baseWage,
      inTime,
      outTime,
      workedHours:
        wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
          ? 0
          : wage.workedHours || workedHrs || 0,
      overtimeHours: wage.overtimeHours,
      overtimeAmount: wage.overtimeAmount,
      amount: wage.totalEarned,
      note: noteText
    };

    setOtModalWorker(null);
    setSavingOt(false);
    showToast('success', t('Attendance & overtime saved for {{name}}.', { name: worker.name }));

    void runOptimisticDomain({
      actions: [
        existingId
          ? {
              type: 'update',
              domain: 'rojgarEntries',
              targetId: existingId,
              patch: entryPatch,
              resolveServerItem: (d) => (Array.isArray(d?.entries) ? d.entries[0] : undefined)
            }
          : {
              type: 'create',
              domain: 'rojgarEntries',
              tempItem: {
                ...entryPatch,
                id: createOptimisticId('rentry'),
                entryNumber: 'RJ-PENDING',
                createdAt: new Date().toISOString()
              },
              resolveServerItem: (d) => (Array.isArray(d?.entries) ? d.entries[0] : undefined)
            }
      ],
      request: async () => {
        const res = await apiClient.post(
          '/api/rojgar/attendance',
          {
            dateKey: selectedDate,
            records: [
              {
                workerId: wid,
                attendanceStatus: wage.attendanceStatus,
                inTime,
                outTime,
                workedHours:
                  wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
                    ? 0
                    : wage.workedHours || workedHrs || 0,
                overtimeHours: otHrs,
                overtimeAmount: otAmt,
                note: noteText
              }
            ]
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Could not save attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save attendance.'));
      }
    });
  };

  const openPayModal = (worker, kind = 'PAYOUT') => {
    setPayModalWorker(worker);
    setPayKind(kind);
    const due = Math.max(0, Number(worker.computedBalance || 0));
    setPayAmount(kind === 'PAYOUT' && due > 0 ? String(due) : '');
    setPayDate(formatRojgarIsoDate(new Date()));
    setPayMode(
      ROJGAR_PAYMENT_MODES.includes(worker.salaryPaymentMode) ? worker.salaryPaymentMode : 'Cash'
    );
    setPayAccountId(worker.salaryAccountId || '');
    setPayRef('');
    setPayNote('');
    setSyncToBooks(true);
  };

  const handleSaveQuickPay = async (e) => {
    e.preventDefault();
    if (!payModalWorker) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      showToast('error', t('Amount must be greater than 0.'));
      return;
    }
    const worker = payModalWorker;
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      showToast('error', t('Could not save entry.'));
      return;
    }

    const kind = payKind;
    const paymentAccount = resolveSelectedAccountPayload(financialAccounts, payMode, payAccountId);
    const payload = {
      workerId: wid,
      entryKind: kind,
      amount: amt,
      date: payDate,
      paymentMode: payMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      referenceNumber: payRef.trim(),
      note: payNote.trim(),
      syncToBooks
    };
    const tempEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: worker.name,
      entryNumber: 'RJ-PENDING',
      dateKey: payDate,
      type: kind === 'BONUS' ? 'CREDIT' : 'DEBIT',
      createdAt: new Date().toISOString()
    };

    setPayModalWorker(null);
    setSavingPay(false);
    showToast(
      'success',
      kind === 'ADVANCE'
        ? t('Upad / advance recorded for {{name}}.', { name: worker.name })
        : t('Payout recorded for {{name}}.', { name: worker.name })
    );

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

  const handleExportCsv = () => {
    const headers = [
      'Name',
      'Phone',
      'Role',
      'Wage Type',
      'Rate',
      'Status',
      `Attendance (${selectedDate})`,
      'Month Earned',
      'Month Paid',
      'Net Balance'
    ];
    const lines = filteredWorkers.map((w) => [
      `"${(w.name || '').replace(/"/g, '""')}"`,
      `"${w.phone || ''}"`,
      `"${(w.roleTitle || '').replace(/"/g, '""')}"`,
      w.wageType || 'DAILY',
      Number(w.wageRate || 0),
      w.status || 'ACTIVE',
      w.todayStatus ? toRojgarAttendanceSheetCode(w.todayStatus) : 'UNMARKED',
      Number(w.monthEarned || 0),
      Number(w.monthPaid || 0),
      Number(w.computedBalance || 0)
    ]);
    const csv = [headers.join(','), ...lines.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_workers_${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
          {toast.type === 'success' ? (
            <LuCircleCheckBig className="w-[18px] h-[18px]" />
          ) : (
            <LuTriangleAlert className="w-[18px] h-[18px]" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Active Workers')}</div>
          <div className="text-xl font-bold font-mono text-gray-900 mt-1 tabular-nums">
            {directory.summary.activeWorkers}
            <span className="text-xs font-normal text-gray-400 ml-1">/ {directory.summary.totalWorkers}</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Marked on Date')}</div>
          <div className="text-xl font-bold font-mono text-gray-900 mt-1 tabular-nums">
            {directory.summary.todayMarkedCount}
            <span className="text-xs font-normal text-emerald-600 ml-1.5">
              ({directory.summary.todayPresentCount}P / {directory.summary.todayHalfDayCount}H)
            </span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Net Payable Due')}</div>
          <div className="text-xl font-bold font-mono text-emerald-700 mt-1 tabular-nums">
            {formatCurrency(directory.summary.totalPayable)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Upad / Advance')}</div>
          <div className="text-xl font-bold font-mono text-rose-700 mt-1 tabular-nums">
            {formatCurrency(directory.summary.totalAdvance)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs col-span-2 sm:col-span-1">
          <div className="text-[11px] font-medium text-gray-500">{t('Month Earned / Paid')}</div>
          <div className="text-sm font-bold font-mono text-gray-900 mt-1 tabular-nums">
            {formatCurrency(directory.summary.thisMonthEarned)}
          </div>
          <div className="text-[11px] font-mono text-gray-500 tabular-nums">
            {t('Paid')}: {formatCurrency(directory.summary.thisMonthPaid)}
          </div>
          <div className="text-[11px] font-mono text-gray-500 tabular-nums">
            {t('Total Hours')}:{' '}
            {directory.summary.thisMonthWorkedHours > 0
              ? `${formatHoursAsClock(directory.summary.thisMonthWorkedHours)}h`
              : '—'}
          </div>
        </div>
      </div>

      {/* Controls & Daily Attendance Toolbar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
              <LuCalendar className="w-[16px] h-[16px] text-gray-500" />
              <span className="text-[11px] font-semibold text-gray-600">{t('Attendance Date')}:</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value || formatRojgarIsoDate(new Date()))}
                className="text-xs font-semibold text-gray-900 bg-transparent focus:outline-hidden"
              />
            </div>

            <button
              type="button"
              onClick={() => handleMarkAllStatus('PRESENT')}
              disabled={markingAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {markingAll ? <LuLoaderCircle className="w-[16px] h-[16px] animate-spin" /> : <LuCheck className="w-[16px] h-[16px]" />}
              {t('Mark All Present')}
            </button>

            <button
              type="button"
              onClick={() => handleMarkAllStatus('ABSENT')}
              disabled={markingAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {markingAll ? <LuLoaderCircle className="w-[16px] h-[16px] animate-spin" /> : <LuX className="w-[16px] h-[16px]" />}
              {t('Mark All Absent')}
            </button>

            {onOpenPayroll && (
              <button
                type="button"
                onClick={onOpenPayroll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                <LuWallet className="w-[16px] h-[16px]" />
                {t('Payroll Summary')}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setAttendanceReportOpen((prev) => !prev);
                setReportPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                attendanceReportOpen
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              <LuFileText className="w-[16px] h-[16px]" />
              {t('Attendance Report')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <LuDownload className="w-[16px] h-[16px]" />
              {t('CSV')}
            </button>
            <button
              type="button"
              onClick={openAddWorker}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer shadow-xs"
            >
              <LuUserPlus className="w-[16px] h-[16px]" />
              {t('Add Worker')}
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder={t('Search worker name, role or phone...')}
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFilterModes([]);
                setPage(1);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                filterModes.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {t('All')}
            </button>
            {[
              { id: 'ACTIVE', label: 'Active' },
              { id: 'DAILY', label: 'Daily Wage' },
              { id: 'MONTHLY', label: 'Monthly' },
              { id: 'DUE', label: 'Payable Due' },
              { id: 'ADVANCE', label: 'Advance (Upad)' },
              { id: 'INACTIVE', label: 'Inactive' }
            ].map((chip) => {
              const active = filterModes.includes(chip.id);
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setFilterModes((prev) => toggleMultiFilterValue(prev, chip.id));
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {t(chip.label)}
                </button>
              );
            })}
            <MultiSelectFilter
              label={t('Attendance')}
              allLabel={t('All Attendance')}
              selected={attendanceFilters}
              onChange={(vals) => {
                setAttendanceFilters(vals);
                setPage(1);
              }}
              options={[
                { value: 'PRESENT', label: t('Present') },
                { value: 'HALF_DAY', label: t('Half Day') },
                { value: 'ABSENT', label: t('Absent') },
                { value: 'PAID_LEAVE', label: t('Paid Leave') },
                { value: 'UNMARKED', label: t('Unmarked') }
              ]}
            />
            {roleOptions.length > 0 && (
              <MultiSelectFilter
                label={t('Role')}
                allLabel={t('All Roles')}
                searchable
                selected={roleFilters}
                onChange={(vals) => {
                  setRoleFilters(vals);
                  setPage(1);
                }}
                options={roleOptions}
              />
            )}
          </div>
        </div>
      </div>

      {/* Attendance Report (date-wise register) */}
      {attendanceReportOpen && (
        <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/60 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-gray-900">{t('Attendance Register')}</div>
              <div className="text-[11px] text-gray-500">
                {t('Date-wise Attendance')} • {attendanceReport.rangeLabel}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => reportFileInputRef.current?.click()}
                disabled={importingReportSheet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer disabled:opacity-50"
              >
                {importingReportSheet ? (
                  <LuLoaderCircle className="w-[15px] h-[15px] animate-spin" />
                ) : (
                  <LuUpload className="w-[15px] h-[15px]" />
                )}
                {t('Import Attendance Sheet')}
              </button>
              <input
                ref={reportFileInputRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => handleReportAttendanceSheetFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={handleExportAttendanceReportCsv}
                disabled={attendanceReport.rows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
              >
                <LuDownload className="w-[15px] h-[15px]" />
                {t('Export CSV')}
              </button>
              <button
                type="button"
                onClick={handleDownloadReportAttendanceTemplate}
                title={t('Download Attendance Template')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                <LuFileSpreadsheet className="w-[15px] h-[15px]" />
                {t('Template')}
              </button>
              <button
                type="button"
                onClick={() => setAttendanceReportOpen(false)}
                className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                title={t('Close')}
              >
                <LuX className="w-[16px] h-[16px]" />
              </button>
            </div>
          </div>

          {reportImportResult ? (
            <div className="px-4 py-2 border-b border-blue-100 bg-blue-50/60 text-[11px] text-blue-900">
              <span className="font-semibold">{reportImportResult.fileName}</span>
              {' · '}
              {t('Imported')}: {reportImportResult.imported}
              {reportImportResult.unmatched > 0
                ? ` · ${t('{{count}} rows did not match any worker.', {
                    count: reportImportResult.unmatched
                  })}`
                : ''}
              {reportImportResult.dateSkipped > 0
                ? ` · ${t('{{count}} rows skipped for another date.', {
                    count: reportImportResult.dateSkipped
                  })}`
                : ''}
              {reportImportResult.notMarkable > 0
                ? ` · ${t('{{count}} rows cannot be marked on this date.', {
                    count: reportImportResult.notMarkable
                  })}`
                : ''}
              {reportImportResult.invalid > 0
                ? ` · ${t('{{count}} rows had no valid status.', {
                    count: reportImportResult.invalid
                  })}`
                : ''}
            </div>
          ) : null}

          <div className="p-4 space-y-3">
            <div className="flex items-start gap-1.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-[11px] text-blue-900">
              <LuInfo className="w-[14px] h-[14px] mt-0.5 shrink-0" />
              <span>
                <span className="font-semibold">{t('Import date')}:</span>{' '}
                {attendanceReport.rangeLabel}
                {' · '}
                {t('Pick the sheet date from Custom')}
                {' · '}
                <span className="font-semibold">{t('Status')}:</span> P = {t('Present')}, A ={' '}
                {t('Absent')}, HD = {t('Half Day')}
                {' · '}
                {t('In / Out time is optional')}
              </span>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7days', label: '7 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_month', label: 'Last Month' },
                  { id: 'custom', label: 'Custom' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleReportRangeChange(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                      reportRange === opt.id
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {t(opt.label)}
                  </button>
                ))}
              </div>

              {reportRange === 'custom' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-semibold text-gray-600">{t('From Date')}</span>
                    <input
                      type="date"
                      value={reportStartDate}
                      onChange={(e) => {
                        setReportStartDate(e.target.value);
                        setReportPage(1);
                      }}
                      className="text-xs font-semibold text-gray-900 bg-transparent focus:outline-hidden"
                    />
                  </div>
                  <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-semibold text-gray-600">{t('To Date')}</span>
                    <input
                      type="date"
                      value={reportEndDate}
                      onChange={(e) => {
                        setReportEndDate(e.target.value);
                        setReportPage(1);
                      }}
                      className="text-xs font-semibold text-gray-900 bg-transparent focus:outline-hidden"
                    />
                  </div>
                </div>
              )}

              <select
                value={reportWorkerId}
                onChange={(e) => {
                  setReportWorkerId(e.target.value);
                  setReportPage(1);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700"
              >
                <option value="">{t('All')} — {t('Worker')}</option>
                {reportWorkerOptions.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={reportSearch}
                onChange={(e) => {
                  setReportSearch(e.target.value);
                  setReportPage(1);
                }}
                placeholder={t('Search worker name, role or phone...')}
                className="px-2.5 py-1.5 w-48 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
              />

              <MultiSelectFilter
                label={t('Attendance')}
                allLabel={t('All Attendance')}
                selected={reportStatusFilters}
                onChange={(vals) => {
                  setReportStatusFilters(vals);
                  setReportPage(1);
                }}
                options={[
                  { value: 'PRESENT', label: t('Present') },
                  { value: 'HALF_DAY', label: t('Half Day') },
                  { value: 'ABSENT', label: t('Absent') },
                  { value: 'LEAVE', label: t('Leave') }
                ]}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {[
                { label: 'Present', value: attendanceReport.summary.presentCount, tone: 'text-emerald-700' },
                { label: 'Half Day', value: attendanceReport.summary.halfDayCount, tone: 'text-amber-700' },
                { label: 'Absent', value: attendanceReport.summary.absentCount, tone: 'text-rose-700' },
                { label: 'Leave', value: attendanceReport.summary.leaveCount, tone: 'text-blue-700' },
                {
                  label: 'Total Hours',
                  value: `${formatHoursAsClock(attendanceReport.summary.workedHours)} h`,
                  tone: 'text-gray-900'
                },
                {
                  label: 'Overtime Hours',
                  value: `${attendanceReport.summary.overtimeHours}h • ${formatCurrency(attendanceReport.summary.overtimeAmount)}`,
                  tone: 'text-gray-900'
                },
                { label: 'Total Wage', value: formatCurrency(attendanceReport.summary.totalWage), tone: 'text-gray-900' }
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-gray-200/80 bg-gray-50/60 px-3 py-2">
                  <div className="text-[10.5px] font-medium text-gray-500">{t(kpi.label)}</div>
                  <div className={`text-sm font-bold font-mono mt-0.5 tabular-nums ${kpi.tone}`}>
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            {attendanceReport.groups.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">
                {t('No attendance records found for this period.')}
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  {pagedReportGroups.map((group) => (
                    <div
                      key={group.dateKey}
                      className="rounded-xl border border-gray-200/80 overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-gray-50/80 border-b border-gray-200/70 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-gray-900">
                          {formatAttendanceDateLabel(group.dateKey)}
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] font-mono text-gray-600">
                          <span className="text-emerald-700 font-semibold">{group.presentCount}P</span>
                          <span className="text-amber-600 font-semibold">{group.halfDayCount}H</span>
                          <span className="text-rose-600 font-semibold">{group.absentCount}A</span>
                          <span className="text-blue-600 font-semibold">{group.leaveCount}L</span>
                          <span>
                            {t('Total Hours')}: {formatHoursAsClock(group.workedHours)}h
                          </span>
                          {group.overtimeHours > 0 && (
                            <span>
                              {t('Overtime Hours')}: {group.overtimeHours}h • {formatCurrency(group.overtimeAmount)}
                            </span>
                          )}
                          <span className="font-bold text-gray-900">
                            {t('Total Wage')}: {formatCurrency(group.totalWage)}
                          </span>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-white border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                              <th className="py-2 px-3 font-semibold">{t('Worker')}</th>
                              <th className="py-2 px-3 font-semibold">{t('Role')}</th>
                              <th className="py-2 px-3 font-semibold">{t('Status')}</th>
                              <th className="py-2 px-3 font-semibold">{t('In / Out')}</th>
                              <th className="py-2 px-3 font-semibold text-right">{t('Worked Hours')}</th>
                              <th className="py-2 px-3 font-semibold text-right">{t('Overtime Hours')}</th>
                              <th className="py-2 px-3 font-semibold text-right">{t('Earned')}</th>
                              <th className="py-2 px-3 font-semibold">{t('Notes')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {group.rows.map((row) => {
                              const badge = ROJGAR_ATTENDANCE_BADGES[row.attendanceStatus] || ROJGAR_ATTENDANCE_BADGES.PRESENT;
                              // Punches win; without them Present shows the full shift and
                              // Half Day shows half the shift so the time matches the hours.
                              const displayTimes = resolveRojgarAttendanceTimes(row);
                              return (
                                <tr key={`${row.dateKey}-${row.workerId}`} className="hover:bg-gray-50/60">
                                  <td className="py-2 px-3">
                                    <div className="font-semibold text-gray-900">{row.workerName}</div>
                                    {row.phone && <div className="text-[10px] text-gray-400 font-mono">{row.phone}</div>}
                                  </td>
                                  <td className="py-2 px-3 text-gray-600">
                                    <div>{row.roleTitle}</div>
                                    <div className="text-[10px] text-gray-400">
                                      {row.wageType === 'MONTHLY' ? t('Monthly') : row.wageType === 'HOURLY' ? t('Hourly Wage') : t('Daily Wage')}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3">
                                    <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.className}`}>
                                      {t(badge.label)}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-mono text-gray-700 whitespace-nowrap">
                                    {displayTimes.inTime && displayTimes.outTime ? (
                                      <>
                                        <div>{displayTimes.inTime} – {displayTimes.outTime}</div>
                                        <div className="text-[10px] text-gray-400">
                                          {formatHoursAsClock(row.workedHours)} h
                                          {displayTimes.usesShiftTime ? ` • ${t('Shift')}` : ''}
                                        </div>
                                      </>
                                    ) : (
                                      '—'
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono text-gray-700">
                                    {row.workedHours > 0 ? `${row.workedHours}h` : '—'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono text-gray-700">
                                    {row.overtimeHours > 0
                                      ? `${row.overtimeHours}h • ${formatCurrency(row.overtimeAmount)}`
                                      : '—'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono font-bold text-gray-900">
                                    {formatCurrency(row.amount)}
                                  </td>
                                  <td className="py-2 px-3 text-gray-500 max-w-[180px] truncate" title={row.note || ''}>
                                    {row.note || '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>

                <Pagination
                  currentPage={reportSafePage}
                  totalItems={attendanceReport.groups.length}
                  pageSize={7}
                  onPageChange={setReportPage}
                  label="days"
                  compact
                />
              </>
            )}

            {attendanceReport.workerSummaries.length > 0 && (
              <div className="rounded-xl border border-gray-200/80 overflow-hidden">
                <div className="px-3 py-2 bg-gray-50/80 border-b border-gray-200/70 text-xs font-bold text-gray-900">
                  {t('Worker Summary')}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                        <th className="py-2 px-3 font-semibold">{t('Worker')}</th>
                        <th className="py-2 px-3 font-semibold">{t('Role')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Present')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Half Day')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Absent')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Leave')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Total Hours')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Overtime Hours')}</th>
                        <th className="py-2 px-3 font-semibold text-right">{t('Total Wage')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {attendanceReport.workerSummaries.map((summary) => (
                        <tr key={summary.workerId} className="hover:bg-gray-50/60">
                          <td className="py-2 px-3 font-semibold text-gray-900">{summary.name}</td>
                          <td className="py-2 px-3 text-gray-600">
                            {summary.roleTitle}
                            <span className="text-[10px] text-gray-400 ml-1">
                              {summary.wageType === 'MONTHLY' ? t('Monthly') : summary.wageType === 'HOURLY' ? t('Hourly Wage') : t('Daily Wage')}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-emerald-700 font-semibold">{summary.presentDays}</td>
                          <td className="py-2 px-3 text-right font-mono text-amber-600">{summary.halfDays}</td>
                          <td className="py-2 px-3 text-right font-mono text-rose-600">{summary.absentDays}</td>
                          <td className="py-2 px-3 text-right font-mono text-blue-600">{summary.leaveDays}</td>
                          <td className="py-2 px-3 text-right font-mono text-gray-700">
                            {summary.workedHours > 0
                              ? `${formatHoursAsClock(summary.workedHours)}h`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-gray-700">
                            {summary.overtimeHours > 0
                              ? `${summary.overtimeHours}h • ${formatCurrency(summary.overtimeAmount)}`
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-gray-900">
                            {formatCurrency(summary.totalWage)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Worker List & Attendance Register */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
        {filteredWorkers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-gray-900">{t('No workers found')}</p>
            <p className="text-xs text-gray-500">
              {t('Add your karigars, helpers, or salaried staff to track daily attendance, Upad, and wages.')}
            </p>
            <button
              type="button"
              onClick={openAddWorker}
              className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer"
            >
              <LuUserPlus className="w-[16px] h-[16px]" />
              {t('Add Worker')}
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< lg) */}
            <div className="lg:hidden divide-y divide-gray-100">
              {pagedWorkers.map((w) => {
                const bal = Number(w.computedBalance || 0);
                const isBusy = busyWorkerId === w.id;
                return (
                  <div key={w.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-gray-900">{w.name}</span>
                          {w.employeeCode ? (
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                              {w.employeeCode}
                            </span>
                          ) : null}
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-gray-100 text-gray-700">
                            {w.roleTitle || 'Helper'}
                          </span>
                          {w.status === 'INACTIVE' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              {t('Inactive')}
                            </span>
                          )}
                          {w.noAttendanceCheck && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              {t('Attendance exempt')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500 flex items-center gap-3 mt-0.5">
                          <span>
                            {w.wageType === 'MONTHLY'
                              ? `${formatCurrency(w.wageRate)} / ${t('Month')}`
                              : w.wageType === 'HOURLY'
                                ? `${formatCurrency(w.wageRate)} / ${t('Hour')}`
                                : `${formatCurrency(w.wageRate)} / ${t('Day')}`}
                          </span>
                          {w.phone && (
                            <span className="inline-flex items-center gap-1 font-mono">
                              <LuPhone className="w-3 h-3" /> {w.phone}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={`text-xs font-bold font-mono ${
                            bal > 0.01 ? 'text-emerald-700' : bal < -0.01 ? 'text-rose-700' : 'text-gray-600'
                          }`}
                        >
                          {bal > 0.01
                            ? `${t('Due')}: ${formatCurrency(bal)}`
                            : bal < -0.01
                              ? `${t('Upad')}: ${formatCurrency(Math.abs(bal))}`
                              : t('Settled')}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          {w.monthPresentDays}P / {w.monthHalfDays}H {t('this month')}
                        </div>
                      </div>
                    </div>

                    {/* Attendance buttons */}
                    {w.noAttendanceCheck ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
                        <LuCalendar className="w-3.5 h-3.5" />
                        {t('Attendance exempt')}
                      </div>
                    ) : w.joinedOnTargetDate === false ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600">
                        <LuCalendar className="w-3.5 h-3.5" />
                        {t('Not joined on this date')} • {t('Joining Date')}:{' '}
                        {String(w.joiningDateKey || '').split('-').reverse().join('-')}
                      </div>
                    ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'PRESENT', label: 'P', full: 'Present', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                        { id: 'HALF_DAY', label: '½', full: 'Half Day', activeCls: 'bg-amber-500 text-white border-amber-500' },
                        { id: 'ABSENT', label: 'A', full: 'Absent', activeCls: 'bg-rose-600 text-white border-rose-600' },
                        { id: 'LEAVE', label: 'L', full: 'Leave', activeCls: 'bg-blue-600 text-white border-blue-600' }
                      ].map((btn) => {
                        const active = w.todayStatus === btn.id;
                        return (
                          <button
                            key={btn.id}
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleMarkSingleAttendance(w, btn.id)}
                            title={t(btn.full)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                              active ? btn.activeCls : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                            }`}
                          >
                            {btn.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => openOtModal(w)}
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer"
                      >
                        {w.todayEntry?.overtimeAmount > 0 ? `+OT ₹${w.todayEntry.overtimeAmount}` : '+ OT'}
                      </button>
                    </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openPayModal(w, 'PAYOUT')}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {t('Pay / Upad')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLedger?.(w)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-700 text-[11px] font-semibold cursor-pointer"
                      >
                        {t('Ledger')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadEmployeeForm(w)}
                        disabled={pdfBusyId === w.id}
                        className="p-1.5 rounded-lg border border-gray-200 text-gray-600 cursor-pointer disabled:opacity-60"
                        title={t('Employee Form PDF')}
                      >
                        {pdfBusyId === w.id ? (
                          <LuLoaderCircle className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <LuFileText className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditWorker(w)}
                        className="p-1.5 rounded-lg border border-gray-200 text-gray-600 cursor-pointer"
                        title={t('Edit')}
                      >
                        <LuPenLine className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingWorker(w)}
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 cursor-pointer"
                        title={t('Delete')}
                      >
                        <LuTrash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= lg) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="py-2.5 px-4 font-semibold">{t('Worker')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t('Wage Rate')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t('Attendance')} ({selectedDate})</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{t('Month Earned / Paid')}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{t('Net Balance')}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {pagedWorkers.map((w) => {
                    const bal = Number(w.computedBalance || 0);
                    const isBusy = busyWorkerId === w.id;
                    return (
                      <tr key={w.id} className="hover:bg-gray-50/60 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-gray-900">{w.name}</span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-gray-100 text-gray-700">
                              {w.roleTitle || 'Helper'}
                            </span>
                            {w.status === 'INACTIVE' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                {t('Inactive')}
                              </span>
                            )}
                          </div>
                          {w.phone && (
                            <div className="text-[11px] text-gray-500 font-mono mt-0.5 flex items-center gap-1">
                              <LuPhone className="w-3 h-3" /> {w.phone}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 font-mono text-gray-800">
                          <div>{formatCurrency(w.wageRate)}</div>
                          <div className="text-[10px] text-gray-400">
                            {w.wageType === 'MONTHLY'
                              ? `${t('Monthly')} (${w.monthlyWorkingDays || 30}d)`
                              : t('Daily Wage')}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          {w.joinedOnTargetDate === false ? (
                            <div className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-gray-500">
                              <LuCalendar className="w-3.5 h-3.5" />
                              {t('Not joined on this date')}
                            </div>
                          ) : (
                          <div className="flex items-center gap-1">
                            {[
                              { id: 'PRESENT', label: 'P', full: 'Present', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                              { id: 'HALF_DAY', label: '½', full: 'Half Day', activeCls: 'bg-amber-500 text-white border-amber-500' },
                              { id: 'ABSENT', label: 'A', full: 'Absent', activeCls: 'bg-rose-600 text-white border-rose-600' },
                              { id: 'LEAVE', label: 'L', full: 'Leave', activeCls: 'bg-blue-600 text-white border-blue-600' }
                            ].map((btn) => {
                              const active = w.todayStatus === btn.id;
                              return (
                                <button
                                  key={btn.id}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleMarkSingleAttendance(w, btn.id)}
                                  title={t(btn.full)}
                                  className={`w-7 h-7 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                                    active ? btn.activeCls : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                  }`}
                                >
                                  {btn.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => openOtModal(w)}
                              className="px-2 h-7 rounded-lg text-[11px] font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer ml-1"
                              title={t('Add overtime or notes')}
                            >
                              {w.todayEntry?.overtimeAmount > 0 ? `+₹${w.todayEntry.overtimeAmount}` : '+ OT'}
                            </button>
                          </div>
                          )}
                          {w.todayEntry && (
                            <div className="text-[10px] text-gray-500 mt-1 font-mono">
                              {t('Earned')}: {formatCurrency(w.todayEntry.amount)}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right font-mono">
                          <div className="text-gray-900 font-semibold">{formatCurrency(w.monthEarned)}</div>
                          <div className="text-[10px] text-gray-500">
                            {t('Paid')}: {formatCurrency(w.monthPaid)} • {w.monthPresentDays}P/{w.monthHalfDays}H
                          </div>
                          <div className="text-[10px] text-gray-500">
                            {t('Total Hours')}:{' '}
                            {w.monthWorkedHours > 0 ? `${formatHoursAsClock(w.monthWorkedHours)}h` : '—'}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md font-bold ${
                              bal > 0.01
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : bal < -0.01
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {bal > 0.01
                              ? `${t('Due')}: ${formatCurrency(bal)}`
                              : bal < -0.01
                                ? `${t('Upad')}: ${formatCurrency(Math.abs(bal))}`
                                : t('Settled')}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPayModal(w, 'PAYOUT')}
                              className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {t('Pay / Upad')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenLedger?.(w)}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer"
                              title={t('Worker Ledger & Upad')}
                            >
                              <LuBookOpen className="w-[15px] h-[15px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadEmployeeForm(w)}
                              disabled={pdfBusyId === w.id}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-60"
                              title={t('Employee Form PDF')}
                            >
                              {pdfBusyId === w.id ? (
                                <LuLoaderCircle className="w-[15px] h-[15px] animate-spin" />
                              ) : (
                                <LuFileText className="w-[15px] h-[15px]" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditWorker(w)}
                              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                              title={t('Edit Worker')}
                            >
                              <LuPenLine className="w-[15px] h-[15px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingWorker(w)}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title={t('Delete Worker')}
                            >
                              <LuTrash2 className="w-[15px] h-[15px]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={safePage}
              totalItems={filteredWorkers.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label="workers"
            />
          </>
        )}
      </div>

      {/* Add / Edit Worker Modal */}
      {workerModalOpen && (
        <Suspense fallback={null}>
        <RojgarWorkerFormModal
          worker={editingWorker}
          documents={workerDocuments}
          documentsLoading={documentsLoading}
          financialAccounts={financialAccounts}
          saving={savingWorker}
          onClose={() => {
            setWorkerModalOpen(false);
            setWorkerDocuments([]);
          }}
          onSave={handleSaveWorker}
        />
        </Suspense>
      )}

      {/* Attendance + Overtime Modal */}
      {otModalWorker && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Attendance & Overtime')} — {otModalWorker.name}
              </h3>
              <button
                type="button"
                onClick={() => setOtModalWorker(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSaveOtAttendance} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Attendance Status')}</label>
                <select
                  value={otStatus}
                  onChange={(e) => setOtStatus(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white"
                >
                  <option value="PRESENT">{t('Present (Full Day)')}</option>
                  <option value="HALF_DAY">{t('Half Day')}</option>
                  <option value="ABSENT">{t('Absent')}</option>
                  <option value="LEAVE">{t('Paid / Unpaid Leave')}</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('In Time')}</label>
                  <input
                    type="time"
                    value={otInTime}
                    onChange={(e) => setOtInTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Out Time')}</label>
                  <input
                    type="time"
                    value={otOutTime}
                    onChange={(e) => setOtOutTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-gray-50 border border-gray-200">
                <span className="font-semibold text-gray-700">{t('Total Hours')}</span>
                <span className="font-mono font-bold text-gray-900">
                  {otInTime && otOutTime
                    ? `${formatHoursAsClock(computeShiftHours(otInTime, otOutTime))} h`
                    : '—'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Overtime Hours')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={otHours}
                    onChange={(e) => setOtHours(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Overtime / Extra (₹)')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={otAmount}
                    onChange={(e) => setOtAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Work Note')}</label>
                <input
                  type="text"
                  value={otNote}
                  onChange={(e) => setOtNote(e.target.value)}
                  placeholder={t('Site, shift or extra work note...')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setOtModalWorker(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-700 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingOt}
                  className="px-4 py-2 rounded-xl bg-gray-900 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingOt ? t('Saving...') : t('Save Attendance')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Pay / Upad Modal */}
      {payModalWorker && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Pay / Upad')} — {payModalWorker.name}
              </h3>
              <button
                type="button"
                onClick={() => setPayModalWorker(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSaveQuickPay} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'PAYOUT', label: 'Salary / Rojgar Payout' },
                  { id: 'ADVANCE', label: 'Upad / Advance' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPayKind(opt.id)}
                    className={`py-2 px-3 rounded-xl font-semibold border cursor-pointer ${
                      payKind === opt.id
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-700 border-gray-200'
                    }`}
                  >
                    {t(opt.label)}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹)')} *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Payment Mode')}</label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value)}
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
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder={t('Optional')}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                  />
                </div>
              </div>

              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMode}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={t('Optional payment note...')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                />
              </div>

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

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setPayModalWorker(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-700 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingPay}
                  className="px-4 py-2 rounded-xl bg-gray-900 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPay ? t('Saving...') : t('Save Entry')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deletingWorker && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-sm w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Worker?')}</h3>
            <p className="text-xs text-gray-600">
              {t('Remove {{name}}? Workers with attendance, salary or ledger entries cannot be deleted. Mark them inactive instead.', { name: deletingWorker.name })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingWorker(null)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteWorker}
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
