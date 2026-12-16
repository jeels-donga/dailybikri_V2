import React, { useMemo, useRef, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Image,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as XLSX from 'xlsx';
import { FinancialAccount, RojgarAttendanceStatus, RojgarEntry, RojgarWorker, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { centeredContentStyle, useResponsive } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, formatDisplayDate, getTodayStr, paginate } from '../utils/formatters';
import {
  ROJGAR_PAYMENT_MODES,
  computeAttendanceWage,
  computeRojgarAttendanceReport,
  computeRojgarDirectorySummary,
  computeShiftHours,
  formatHoursAsClock,
  formatRojgarIsoDate,
  resolveRojgarAttendanceTimes,
} from '../utils/rojgarAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  ROJGAR_ATTENDANCE_IMPORT_HEADERS,
  buildRojgarAttendanceSheetRows,
  matchRojgarAttendanceImport,
  parseRojgarAttendanceSheetRows,
  toRojgarAttendanceSheetCode,
} from '../utils/rojgarAttendanceImport';
import {
  Badge,
  Card,
  ConfirmDialog,
  DatePickerField,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  PaginationBar,
  SelectField,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import PaymentAccountSelector from '../components/PaymentAccountSelector';
import RojgarWorkerFormModal, {
  resolveWorkerMediaUrl,
  type WorkerFormSubmitData,
} from '../components/RojgarWorkerFormModal';
import {
  ensurePendingDocumentDataUrl,
  type ExistingWorkerDocument,
} from '../utils/employeeDocuments';
import { uploadFileToS3IfEnabled } from '../utils/s3Upload';
import { buildEmployeeFormHtml, printOrShareEmployeeForm } from '../utils/employeeFormHtml';

export interface RojgarWorkersScreenProps {
  workers: RojgarWorker[];
  entries: RojgarEntry[];
  financialAccounts?: FinancialAccount[];
  settings?: StoreSettings | null;
  onRefresh: () => Promise<void>;
  onOpenLedger: (worker: RojgarWorker) => void;
  onOpenPayroll?: () => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ATTENDANCE_REPORT_BADGES: Record<
  string,
  { label: string; tone: 'emerald' | 'amber' | 'rose' | 'blue' }
> = {
  PRESENT: { label: 'Present', tone: 'emerald' },
  HALF_DAY: { label: 'Half Day', tone: 'amber' },
  ABSENT: { label: 'Absent', tone: 'rose' },
  LEAVE: { label: 'Leave', tone: 'blue' },
};

export default function RojgarWorkersScreen({
  workers,
  entries,
  financialAccounts = [],
  settings = null,
  onRefresh,
  onOpenLedger,
  onOpenPayroll,
  onShowToast,
}: RojgarWorkersScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);

  const [selectedDate, setSelectedDate] = useState(getTodayStr());
  const [search, setSearch] = useState('');
  const [filterModes, setFilterModes] = useState<string[]>([]);
  const [attendanceFilters, setAttendanceFilters] = useState<string[]>([]);
  const [roleFilters, setRoleFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<RojgarWorker | null>(null);
  const [workerDocuments, setWorkerDocuments] = useState<ExistingWorkerDocument[]>([]);
  const [loadingWorkerDocs, setLoadingWorkerDocs] = useState(false);
  const [savingWorker, setSavingWorker] = useState(false);
  const [printingWorkerId, setPrintingWorkerId] = useState('');

  const [deletingWorker, setDeletingWorker] = useState<RojgarWorker | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [busyWorkerId, setBusyWorkerId] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkStatuses, setBulkStatuses] = useState<Record<string, RojgarAttendanceStatus>>({});
  const [bulkTimes, setBulkTimes] = useState<
    Record<string, { inTime: string; outTime: string }>
  >({});
  const [savingBulk, setSavingBulk] = useState(false);
  const [importingSheet, setImportingSheet] = useState(false);
  const [importResult, setImportResult] = useState<{
    fileName: string;
    imported: number;
    unmatched: number;
    dateSkipped: number;
    notMarkable: number;
    invalid: number;
  } | null>(null);

  const [otWorker, setOtWorker] = useState<RojgarWorker | null>(null);
  const [otStatus, setOtStatus] = useState<RojgarAttendanceStatus>('PRESENT');
  const [otHours, setOtHours] = useState('');
  const [otInTime, setOtInTime] = useState('');
  const [otOutTime, setOtOutTime] = useState('');
  const [otAmount, setOtAmount] = useState('');
  const [otNote, setOtNote] = useState('');
  const [savingOt, setSavingOt] = useState(false);

  const [payWorker, setPayWorker] = useState<(RojgarWorker & { computedBalance?: number }) | null>(null);
  const [payKind, setPayKind] = useState<'PAYOUT' | 'ADVANCE'>('PAYOUT');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayStr());
  const [payMode, setPayMode] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [savingPay, setSavingPay] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportRange, setReportRange] = useState('this_month');
  const [reportStartDate, setReportStartDate] = useState('');
  const [reportEndDate, setReportEndDate] = useState('');
  const [reportWorkerId, setReportWorkerId] = useState('');
  const [reportStatusFilters, setReportStatusFilters] = useState<string[]>([]);
  const [reportSearch, setReportSearch] = useState('');
  const [reportPage, setReportPage] = useState(1);
  const [exportingReport, setExportingReport] = useState(false);
  const [exportingSheet, setExportingSheet] = useState(false);
  const [importingReportSheet, setImportingReportSheet] = useState(false);
  const [reportImportResult, setReportImportResult] = useState<{
    fileName: string;
    imported: number;
    unmatched: number;
    dateSkipped: number;
    notMarkable: number;
    invalid: number;
  } | null>(null);

  const directory = useMemo(
    () =>
      computeRojgarDirectorySummary({
        workers,
        entries,
        targetDateKey: selectedDate,
      }),
    [workers, entries, selectedDate]
  );

  const bulkWorkers = useMemo(
    () => directory.workers.filter((w) => w.status !== 'INACTIVE' && !isOptimisticRecord(w)),
    [directory.workers]
  );

  // Workers whose In/Out boxes are still showing the shift-derived times (no
  // saved punch and no manual edit). Their times follow any status change.
  const bulkTimesFromShift = useRef<Set<string>>(new Set());

  const resolveBulkTimes = (
    worker: RojgarWorker & { todayEntry?: RojgarEntry | null },
    status: RojgarAttendanceStatus
  ) => {
    const resolved = resolveRojgarAttendanceTimes({
      attendanceStatus: status,
      inTime: worker.todayEntry?.inTime || '',
      outTime: worker.todayEntry?.outTime || '',
      shiftInTime: worker.shiftInTime || '09:00',
      shiftOutTime: worker.shiftOutTime || '18:00',
      workedHours: worker.todayEntry?.workedHours || 0,
    });
    return {
      times: { inTime: resolved.inTime, outTime: resolved.outTime },
      fromShift: resolved.usesShiftTime,
    };
  };

  const bulkSummary = useMemo(() => {
    const counts: Record<RojgarAttendanceStatus, number> = {
      PRESENT: 0,
      HALF_DAY: 0,
      ABSENT: 0,
      LEAVE: 0,
    };
    Object.values(bulkStatuses).forEach((status) => {
      if (counts[status] !== undefined) counts[status] += 1;
    });
    return counts;
  }, [bulkStatuses]);

  const roleOptions = useMemo(() => {
    const set = new Set<string>();
    directory.workers.forEach((w) => set.add((w.roleTitle || 'Helper').trim()));
    return Array.from(set).sort().map((rVal) => ({ id: rVal, label: rVal }));
  }, [directory.workers]);

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return directory.workers.filter((w) => {
      if (filterModes.length > 0) {
        const ok = filterModes.some((fm) => {
          if (fm === 'ACTIVE') return w.status !== 'INACTIVE';
          if (fm === 'INACTIVE') return w.status === 'INACTIVE';
          if (fm === 'DAILY') return w.wageType === 'DAILY';
          if (fm === 'MONTHLY') return w.wageType === 'MONTHLY';
          if (fm === 'HOURLY') return w.wageType === 'HOURLY';
          if (fm === 'DUE') return Number(w.computedBalance || 0) > 0.01;
          if (fm === 'ADVANCE') return Number(w.computedBalance || 0) < -0.01;
          return false;
        });
        if (!ok) return false;
      }
      if (attendanceFilters.length > 0 && !matchesMultiFilter(attendanceFilters, w.todayStatus || 'UNMARKED')) {
        return false;
      }
      if (roleFilters.length > 0 && !matchesMultiFilter(roleFilters, (w.roleTitle || 'Helper').trim())) {
        return false;
      }
      if (!q) return true;
      return (
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.roleTitle || '').toLowerCase().includes(q)
      );
    });
  }, [directory.workers, search, filterModes, attendanceFilters, roleFilters]);

  const { slice: pagedWorkers, totalItems, safePage } = useMemo(
    () => paginate(filteredWorkers, page, 10),
    [filteredWorkers, page]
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
        statusFilter: reportStatusFilters,
      }),
    [
      workers,
      entries,
      reportRange,
      reportStartDate,
      reportEndDate,
      reportWorkerId,
      reportSearch,
      reportStatusFilters,
    ]
  );

  const {
    slice: pagedReportGroups,
    totalItems: reportTotalItems,
    safePage: reportSafePage,
  } = useMemo(
    () => paginate(attendanceReport.groups, reportPage, 6),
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

  const handleReportRangeChange = (nextRange: string) => {
    setReportRange(nextRange);
    if (nextRange === 'custom') {
      if (!reportStartDate) {
        const now = new Date();
        setReportStartDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
      }
      if (!reportEndDate) setReportEndDate(formatRojgarIsoDate(new Date()));
    }
    setReportPage(1);
  };

  const handleExportAttendanceReportCsv = async () => {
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
      'Note',
    ];
    const csvEscape = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = attendanceReport.rows.map((row) =>
      [
        row.dateKey,
        row.employeeCode || '',
        csvEscape(row.workerName),
        csvEscape(row.roleTitle),
        toRojgarAttendanceSheetCode(row.attendanceStatus),
        csvEscape(row.inTime || ''),
        csvEscape(row.outTime || ''),
        row.wageType,
        Number(row.workedHours || 0),
        Number(row.overtimeHours || 0),
        Number(row.overtimeAmount || 0),
        Number(row.amount || 0),
        csvEscape(row.note),
      ].join(',')
    );
    const csv = [headers.join(','), ...lines].join('\n');
    const filename = `rojgar_attendance_${attendanceReport.startDate || 'all'}_${attendanceReport.endDate || 'all'}.csv`;

    setExportingReport(true);
    try {
      if (Platform.OS === 'web') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const file = new File(Paths.cache, filename);
        await file.write(csv);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            mimeType: 'text/csv',
            dialogTitle: filename,
          });
        } else {
          onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
        }
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('CSV export failed.'));
    } finally {
      setExportingReport(false);
    }
  };

  const handleDownloadReportAttendanceTemplate = async () => {
    const rows = buildRojgarAttendanceSheetRows({
      workers,
      entries,
      startDateKey: attendanceReport.startDate,
      endDateKey: attendanceReport.endDate,
    });
    if (rows.length === 0) {
      onShowToast('error', t('No workers available for attendance on this date.'));
      return;
    }
    const csvEscape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csv = [
      ROJGAR_ATTENDANCE_IMPORT_HEADERS.join(','),
      ...rows.map((row) =>
        ROJGAR_ATTENDANCE_IMPORT_HEADERS.map((header) => csvEscape(row[header] || '')).join(',')
      ),
    ].join('\n');
    const filename = `attendance_sheet_${attendanceReport.startDate || 'all'}_${attendanceReport.endDate || 'all'}.csv`;

    setExportingSheet(true);
    try {
      if (Platform.OS === 'web') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const file = new File(Paths.cache, filename);
        await file.write(csv);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            mimeType: 'text/csv',
            dialogTitle: filename,
          });
        } else {
          onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
        }
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('CSV export failed.'));
    } finally {
      setExportingSheet(false);
    }
  };

  const handleReportAttendanceSheetImport = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        copyToCacheDirectory: Platform.OS === 'ios',
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setImportingReportSheet(true);
      setReportImportResult(null);

      const sheetRows = await readPickedSheetRows(asset);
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
          : { rangeStartKey: startDateKey, rangeEndKey: endDateKey }),
      });

      const matchesByDate = new Map<string, Map<string, (typeof result.matches)[number]>>();
      result.matches.forEach((match) => {
        if (!match.dateKey) return;
        if (!matchesByDate.has(match.dateKey)) matchesByDate.set(match.dateKey, new Map());
        matchesByDate.get(match.dateKey)!.set(match.workerId, match);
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
          const worker = workers.find((w) => getEntityId(w) === match.workerId);
          // Sheet punches win; when the sheet has none, the worker's set shift
          // time fills In/Out so the imported row carries the configured timing.
          const resolved = resolveRojgarAttendanceTimes({
            attendanceStatus: match.status,
            inTime: match.inTime || existing?.inTime || '',
            outTime: match.outTime || existing?.outTime || '',
            shiftInTime: worker?.shiftInTime || '09:00',
            shiftOutTime: worker?.shiftOutTime || '18:00',
            workedHours: existing?.workedHours || 0,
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
            note: existing?.note || '',
          };
        });
        await apiFetch('/api/rojgar/attendance', {
          method: 'POST',
          silent: true,
          body: JSON.stringify({ dateKey, records }),
        });
      }));

      setReportImportResult({
        fileName: asset.name || 'attendance-sheet',
        imported: result.matches.length,
        unmatched: result.unmatched.length,
        dateSkipped: result.dateSkipped.length,
        notMarkable: result.notMarkable.length,
        invalid: parsed.missingStatus,
      });

      if (result.matches.length > 0) {
        onShowToast(
          'success',
          t('Attendance imported for {{count}} workers.', { count: result.matches.length })
        );
        await onRefresh();
      } else {
        onShowToast(
          'error',
          t('{{count}} rows did not match any worker.', { count: parsed.rows.length })
        );
      }
    } catch (err) {
      console.error('Attendance register sheet import failed:', err);
      onShowToast('error', (err as Error)?.message || t('Could not read the attendance sheet.'));
    } finally {
      setImportingReportSheet(false);
    }
  };

  const openAddWorker = () => {
    setEditingWorker(null);
    setWorkerDocuments([]);
    setLoadingWorkerDocs(false);
    setWorkerModalOpen(true);
  };

  const openEditWorker = async (w: RojgarWorker) => {
    setEditingWorker(w);
    setWorkerDocuments([]);
    setWorkerModalOpen(true);
    const wid = getEntityId(w);
    if (!wid || isOptimisticRecord(w)) return;
    setLoadingWorkerDocs(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        documents?: ExistingWorkerDocument[];
      }>(`/api/rojgar/workers/${wid}/documents`, 'documents');
      if (res.ok && Array.isArray(data?.documents)) {
        setWorkerDocuments(data.documents);
      }
    } catch {
      // Ignore transient doc fetch errors; user can retry or still edit fields
    } finally {
      setLoadingWorkerDocs(false);
    }
  };

  const handlePrintEmployeeForm = async (
    worker: Partial<RojgarWorker>,
    preloadedDocs?: ExistingWorkerDocument[]
  ) => {
    const wid = String(worker?.id || worker?._id || '');
    setPrintingWorkerId(wid || 'draft');
    try {
      let docs: ExistingWorkerDocument[] = Array.isArray(preloadedDocs) ? preloadedDocs : [];
      if (!preloadedDocs && wid && !String(wid).startsWith('tmp')) {
        try {
          const { res, data } = await apiFetch<{
            success?: boolean;
            documents?: ExistingWorkerDocument[];
          }>(`/api/rojgar/workers/${wid}/documents`);
          if (res.ok && Array.isArray(data?.documents)) {
            docs = data.documents;
          }
        } catch {
          docs = [];
        }
      }
      const html = buildEmployeeFormHtml(
        worker,
        settings,
        docs,
        resolveWorkerMediaUrl(worker.photoUrl)
      );
      await printOrShareEmployeeForm(html);
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Printing failed on this device.'));
    } finally {
      setPrintingWorkerId('');
    }
  };

  const handleSaveWorker = async ({
    payload,
    pendingDocuments,
    removedDocumentIds,
  }: WorkerFormSubmitData) => {
    const cleanName = String(payload.name || '').trim();
    if (!cleanName) {
      onShowToast('error', t('Worker name is required.'));
      return;
    }
    if (editingWorker && isOptimisticRecord(editingWorker)) {
      onShowToast('error', t('Failed to save worker.'));
      return;
    }

    const editingTarget = editingWorker;
    const wid = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(wid);
    const hasDocChanges = pendingDocuments.length > 0 || removedDocumentIds.length > 0;

    const workerPatch: Partial<RojgarWorker> = {
      ...(payload as unknown as Partial<RojgarWorker>),
      name: cleanName,
      roleTitle: String(payload.roleTitle || 'Helper'),
      wageType: (payload.wageType as RojgarWorker['wageType']) || 'DAILY',
      wageRate: Math.max(0, Number(payload.wageRate) || 0),
      monthlyWorkingDays: Math.max(1, Math.min(31, Number(payload.monthlyWorkingDays) || 30)),
      openingBalance: Number(payload.openingBalance) || 0,
      joiningDate: String(payload.joiningDate || getTodayStr()),
      status: payload.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    };

    const tempWorker: RojgarWorker = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...workerPatch,
          name: cleanName,
          id: wid,
          _id: editingTarget._id || wid,
        }
      : {
          ...workerPatch,
          name: cleanName,
          wageType: workerPatch.wageType || 'DAILY',
          wageRate: Number(workerPatch.wageRate) || 0,
          status: workerPatch.status || 'ACTIVE',
          id: createOptimisticId('rworker'),
          balance: workerPatch.openingBalance ?? 0,
          createdAt: new Date().toISOString(),
        };

    if (!hasDocChanges) {
      setWorkerModalOpen(false);
      setSavingWorker(false);
      onShowToast(
        'success',
        isEdit ? t('Worker updated successfully.') : t('Worker added successfully.')
      );

      void runOptimisticDomain({
        actions: [
          isEdit
            ? {
                type: 'update',
                domain: 'rojgarWorkers',
                targetId: wid,
                patch: tempWorker as unknown as Record<string, unknown>,
                resolveServerItem: (d: unknown) =>
                  (d as { worker?: RojgarWorker } | undefined)?.worker,
              }
            : {
                type: 'create',
                domain: 'rojgarWorkers',
                tempItem: tempWorker as unknown as Record<string, unknown>,
                resolveServerItem: (d: unknown) =>
                  (d as { worker?: RojgarWorker } | undefined)?.worker,
              },
        ],
        request: async () =>
          apiFetch<{ success?: boolean; worker?: RojgarWorker; message?: string }>(
            isEdit ? `/api/rojgar/workers/${wid}` : '/api/rojgar/workers',
            {
              method: isEdit ? 'PUT' : 'POST',
              silent: true,
              body: JSON.stringify(payload),
            }
          ),
        scope: 'rojgar',
        errorMessage: t('Failed to save worker.'),
        silentGlobalError: true,
        onRollback: (msg) => {
          onShowToast('error', msg || t('Failed to save worker.'));
        },
      });
      return;
    }

    setSavingWorker(true);
    try {
      const result = await runOptimisticDomain({
        actions: [
          isEdit
            ? {
                type: 'update',
                domain: 'rojgarWorkers',
                targetId: wid,
                patch: tempWorker as unknown as Record<string, unknown>,
                resolveServerItem: (d: unknown) =>
                  (d as { worker?: RojgarWorker } | undefined)?.worker,
              }
            : {
                type: 'create',
                domain: 'rojgarWorkers',
                tempItem: tempWorker as unknown as Record<string, unknown>,
                resolveServerItem: (d: unknown) =>
                  (d as { worker?: RojgarWorker } | undefined)?.worker,
              },
        ],
        request: async () =>
          apiFetch<{ success?: boolean; worker?: RojgarWorker; message?: string }>(
            isEdit ? `/api/rojgar/workers/${wid}` : '/api/rojgar/workers',
            {
              method: isEdit ? 'PUT' : 'POST',
              silent: true,
              body: JSON.stringify(payload),
            }
          ),
        scope: 'rojgar',
        errorMessage: t('Failed to save worker.'),
        silentGlobalError: true,
        onRollback: (msg) => {
          onShowToast('error', msg || t('Failed to save worker.'));
        },
      });

      if (!result.ok) {
        return;
      }

      const savedWorker = (result.data as { worker?: RojgarWorker } | null)?.worker;
      const savedWorkerId = wid || (savedWorker ? getEntityId(savedWorker) : '');
      if (!savedWorkerId) {
        setWorkerModalOpen(false);
        onShowToast('success', t('Worker saved successfully.'));
        return;
      }

      const docErrors: string[] = [];
      const documentTasks = [
        ...removedDocumentIds.map((docId) =>
          apiFetch(`/api/rojgar/workers/${savedWorkerId}/documents/${docId}`, {
            method: 'DELETE',
          }).catch(() => undefined)
        ),
        ...pendingDocuments.map(async (doc) => {
          try {
            const s3Res = await uploadFileToS3IfEnabled({
              scope: 'worker_document',
              uri: doc.uri,
              file: doc.file || null,
              base64: doc.base64,
              fileName: doc.fileName,
              mimeType: doc.mimeType,
              sizeBytes: doc.size,
              workerId: savedWorkerId,
            });

            const body =
              s3Res.directUpload && s3Res.key
                ? {
                    kind: doc.kind || 'OTHER',
                    name: doc.name || doc.fileName,
                    fileName: doc.fileName,
                    mimeType: s3Res.mimeType || doc.mimeType,
                    size: s3Res.size || doc.size,
                    s3Key: s3Res.key,
                  }
                : {
                    kind: doc.kind || 'OTHER',
                    name: doc.name || doc.fileName,
                    fileName: doc.fileName,
                    mimeType: doc.mimeType,
                    size: doc.size,
                    dataUrl: await ensurePendingDocumentDataUrl(doc),
                  };

            const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
              `/api/rojgar/workers/${savedWorkerId}/documents`,
              {
                method: 'POST',
                body: JSON.stringify(body),
              }
            );
            if (!res.ok || data?.success === false) {
              docErrors.push(data?.message || doc.fileName);
            }
          } catch (err) {
            docErrors.push((err as Error)?.message || doc.fileName);
          }
        }),
      ];
      await Promise.all(documentTasks);

      setWorkerModalOpen(false);
      await onRefresh();
      if (docErrors.length > 0) {
        onShowToast(
          'error',
          t('Worker saved, but some documents failed to upload: {{err}}', {
            err: docErrors[0],
          })
        );
      } else {
        onShowToast(
          'success',
          isEdit ? t('Worker and documents updated.') : t('Worker and documents saved.')
        );
      }
    } finally {
      setSavingWorker(false);
    }
  };

  const handleDeleteWorker = async () => {
    if (!deletingWorker) return;
    setDeleting(true);
    try {
      const wid = deletingWorker.id || deletingWorker._id;
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/rojgar/workers/${wid}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Failed to delete worker.'));
        return;
      }
      setDeletingWorker(null);
      await onRefresh();
      onShowToast('success', t('Worker removed successfully.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleMarkSingle = async (
    worker: RojgarWorker & { todayEntry?: RojgarEntry | null },
    status: RojgarAttendanceStatus
  ) => {
    const joiningDateKey = worker.joiningDate ? formatRojgarIsoDate(worker.joiningDate) : '';
    if (joiningDateKey && selectedDate < joiningDateKey) {
      onShowToast('error', t('Attendance cannot be marked before the joining date.'));
      return;
    }
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      onShowToast('error', t('Could not save attendance.'));
      return;
    }
    const existing = worker.todayEntry;
    if (existing && isOptimisticRecord(existing)) {
      onShowToast('error', t('Could not save attendance.'));
      return;
    }

    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: status,
      overtimeHours: existing?.overtimeHours || 0,
      overtimeAmount: existing?.overtimeAmount || 0,
    });
    const entryPatch = {
      workerId: wid,
      workerName: worker.name,
      date: selectedDate,
      dateKey: selectedDate,
      entryKind: 'ATTENDANCE' as const,
      type: 'CREDIT' as const,
      attendanceStatus: wage.attendanceStatus,
      baseWage: wage.baseWage,
      overtimeHours: wage.overtimeHours,
      overtimeAmount: wage.overtimeAmount,
      amount: wage.totalEarned,
      note: existing?.note || '',
    };
    const existingId = existing ? getEntityId(existing) : '';

    setBusyWorkerId('');
    onShowToast('success', t('Attendance updated for {{name}}.', { name: worker.name }));

    void runOptimisticDomain({
      actions: [
        existingId
          ? {
              type: 'update',
              domain: 'rojgarEntries',
              targetId: existingId,
              patch: entryPatch,
              resolveServerItem: (d: unknown) => {
                const rec = d as { entries?: RojgarEntry[] } | undefined;
                return Array.isArray(rec?.entries) ? rec.entries[0] : undefined;
              },
            }
          : {
              type: 'create',
              domain: 'rojgarEntries',
              tempItem: {
                ...entryPatch,
                id: createOptimisticId('rentry'),
                entryNumber: 'RJ-PENDING',
                createdAt: new Date().toISOString(),
              },
              resolveServerItem: (d: unknown) => {
                const rec = d as { entries?: RojgarEntry[] } | undefined;
                return Array.isArray(rec?.entries) ? rec.entries[0] : undefined;
              },
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; entries?: RojgarEntry[]; message?: string }>(
          '/api/rojgar/attendance',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              dateKey: selectedDate,
              records: [
                {
                  workerId: wid,
                  attendanceStatus: status,
                  overtimeHours: existing?.overtimeHours || 0,
                  overtimeAmount: existing?.overtimeAmount || 0,
                  note: existing?.note || '',
                },
              ],
            }),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Could not save attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save attendance.'));
      },
    });
  };

  const handleMarkAllPresent = async () => {
    const activeList = directory.workers.filter(
      (w) =>
        w.status !== 'INACTIVE' &&
        !isOptimisticRecord(w) &&
        w.joinedOnTargetDate !== false
    );
    if (activeList.length === 0) {
      onShowToast('error', t('No active workers found to mark attendance.'));
      return;
    }

    const records = activeList.map((w) => ({
      workerId: getEntityId(w),
      attendanceStatus: w.todayStatus || 'PRESENT',
      overtimeHours: w.todayEntry?.overtimeHours || 0,
      overtimeAmount: w.todayEntry?.overtimeAmount || 0,
      note: w.todayEntry?.note || '',
    }));
    const actions = activeList.map((w) => {
      const wid = getEntityId(w);
      const existing = w.todayEntry;
      const existingId = existing && !isOptimisticRecord(existing) ? getEntityId(existing) : '';
      const wage = computeAttendanceWage({
        wageType: w.wageType,
        wageRate: w.wageRate,
        monthlyWorkingDays: w.monthlyWorkingDays,
        attendanceStatus: (w.todayStatus as RojgarAttendanceStatus) || 'PRESENT',
        overtimeHours: existing?.overtimeHours || 0,
        overtimeAmount: existing?.overtimeAmount || 0,
      });
      const patch = {
        workerId: wid,
        workerName: w.name,
        date: selectedDate,
        dateKey: selectedDate,
        entryKind: 'ATTENDANCE' as const,
        type: 'CREDIT' as const,
        attendanceStatus: wage.attendanceStatus,
        baseWage: wage.baseWage,
        overtimeHours: wage.overtimeHours,
        overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned,
        note: existing?.note || '',
      };
      const matchServer = (d: unknown) => {
        const rec = d as { entries?: RojgarEntry[] } | undefined;
        return Array.isArray(rec?.entries) ? rec.entries.find((e) => String(e.workerId) === wid) : undefined;
      };
      return existingId
        ? { type: 'update' as const, domain: 'rojgarEntries' as const, targetId: existingId, patch, resolveServerItem: matchServer }
        : {
            type: 'create' as const,
            domain: 'rojgarEntries' as const,
            tempItem: {
              ...patch,
              id: createOptimisticId('rentry'),
              entryNumber: 'RJ-PENDING',
              createdAt: new Date().toISOString(),
            },
            resolveServerItem: matchServer,
          };
    });

    setMarkingAll(false);
    onShowToast('success', t('Marked attendance for {{count}} active workers.', { count: activeList.length }));

    void runOptimisticDomain({
      actions,
      request: async () =>
        apiFetch<{ success?: boolean; entries?: RojgarEntry[]; message?: string }>(
          '/api/rojgar/attendance',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              dateKey: selectedDate,
              records,
            }),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Failed to mark team attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Failed to mark team attendance.'));
      },
    });
  };

  const openBulkAttendance = () => {
    const next: Record<string, RojgarAttendanceStatus> = {};
    const nextTimes: Record<string, { inTime: string; outTime: string }> = {};
    const fromShift = new Set<string>();
    bulkWorkers.forEach((w) => {
      const wid = getEntityId(w);
      if (!wid || w.noAttendanceCheck || w.joinedOnTargetDate === false) return;
      next[wid] = (w.todayStatus as RojgarAttendanceStatus) || 'PRESENT';
      // Prefill In/Out with the saved punch, else with the worker's set shift
      // time (half the shift for a Half Day), so the set time shows up here.
      const resolved = resolveBulkTimes(w, next[wid]);
      nextTimes[wid] = resolved.times;
      if (resolved.fromShift) fromShift.add(wid);
    });
    bulkTimesFromShift.current = fromShift;
    if (Object.keys(next).length === 0) {
      onShowToast('error', t('No workers available for attendance on this date.'));
      return;
    }
    setBulkStatuses(next);
    setBulkTimes(nextTimes);
    setImportResult(null);
    setBulkOpen(true);
  };

  const handleBulkStatusChange = (wid: string, status: RojgarAttendanceStatus) => {
    setBulkStatuses((prev) => ({ ...prev, [wid]: status }));
    if (!bulkTimesFromShift.current.has(wid)) return;
    const worker = bulkWorkers.find((w) => getEntityId(w) === wid);
    if (!worker) return;
    const resolved = resolveBulkTimes(worker, status);
    setBulkTimes((prev) => ({ ...prev, [wid]: resolved.times }));
  };

  const handleBulkTimeChange = (wid: string, field: 'inTime' | 'outTime', value: string) => {
    // A typed time is a real punch, so it no longer tracks status changes.
    bulkTimesFromShift.current.delete(wid);
    setBulkTimes((prev) => ({
      ...prev,
      [wid]: { ...(prev[wid] || { inTime: '', outTime: '' }), [field]: value },
    }));
  };

  const readPickedSheetRows = async (asset: DocumentPicker.DocumentPickerAsset) => {
    let workbook: XLSX.WorkBook;
    if (Platform.OS === 'web') {
      const webFile = (asset as DocumentPicker.DocumentPickerAsset & { file?: Blob }).file;
      const buffer = webFile ? await webFile.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
      workbook = XLSX.read(buffer, { type: 'array' });
    } else {
      const bytes = await new File(asset.uri).bytes();
      workbook = XLSX.read(bytes, { type: 'array' });
    }
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) return [];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet], {
      defval: '',
    });
  };

  const handleImportAttendanceSheet = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        copyToCacheDirectory: Platform.OS === 'ios',
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setImportingSheet(true);
      setImportResult(null);

      const sheetRows = await readPickedSheetRows(asset);
      const parsed = parseRojgarAttendanceSheetRows(sheetRows);
      const result = matchRojgarAttendanceImport({
        rows: parsed.rows,
        workers: bulkWorkers.map((w) => ({
          id: getEntityId(w),
          name: w.name,
          employeeCode: w.employeeCode,
          noAttendanceCheck: w.noAttendanceCheck,
          joinedOnTargetDate: w.joinedOnTargetDate,
        })),
        targetDateKey: selectedDate,
      });

      if (result.matches.length > 0) {
        setBulkStatuses((prev) => {
          const next = { ...prev };
          result.matches.forEach((match) => {
            next[match.workerId] = match.status;
          });
          return next;
        });
        setBulkTimes((prev) => {
          const next = { ...prev };
          result.matches.forEach((match) => {
            const current = next[match.workerId] || { inTime: '', outTime: '' };
            const inTime = match.inTime || current.inTime || '';
            const outTime = match.outTime || current.outTime || '';
            next[match.workerId] = { inTime, outTime };
            // Sheet times win; keep following the shift only when the sheet had none.
            if (match.inTime || match.outTime || inTime || outTime) {
              bulkTimesFromShift.current.delete(match.workerId);
            }
          });
          return next;
        });
      }

      setImportResult({
        fileName: asset.name || 'attendance-sheet',
        imported: result.matches.length,
        unmatched: result.unmatched.length,
        dateSkipped: result.dateSkipped.length,
        notMarkable: result.notMarkable.length,
        invalid: parsed.missingStatus,
      });

      if (result.matches.length > 0) {
        onShowToast(
          'success',
          t('Attendance imported for {{count}} workers.', { count: result.matches.length })
        );
      } else {
        onShowToast('error', t('{{count}} rows did not match any worker.', { count: parsed.rows.length }));
      }
    } catch (err) {
      console.error('Attendance sheet import failed:', err);
      onShowToast('error', t('Could not read the attendance sheet.'));
    } finally {
      setImportingSheet(false);
    }
  };

  const handleBulkSetAll = (status: RojgarAttendanceStatus) => {
    setBulkStatuses((prev) => {
      const next: Record<string, RojgarAttendanceStatus> = {};
      Object.keys(prev).forEach((wid) => {
        next[wid] = status;
      });
      return next;
    });
    setBulkTimes((prev) => {
      const next = { ...prev };
      bulkTimesFromShift.current.forEach((wid) => {
        const worker = bulkWorkers.find((w) => getEntityId(w) === wid);
        if (worker) next[wid] = resolveBulkTimes(worker, status).times;
      });
      return next;
    });
  };

  const handleSaveBulkAttendance = async () => {
    const targets = bulkWorkers.filter((w) => {
      const wid = getEntityId(w);
      return wid && !w.noAttendanceCheck && w.joinedOnTargetDate !== false && bulkStatuses[wid];
    });
    if (targets.length === 0) {
      onShowToast('error', t('No workers available for attendance on this date.'));
      return;
    }

    const details = targets.map((w) => {
      const wid = getEntityId(w);
      const existing = w.todayEntry;
      const status = bulkStatuses[wid] || 'PRESENT';
      const isOff = status === 'ABSENT' || status === 'LEAVE';
      const times = bulkTimes[wid] || { inTime: '', outTime: '' };
      const inTime = isOff ? '' : String(times.inTime || '').trim();
      const outTime = isOff ? '' : String(times.outTime || '').trim();
      const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
      const wage = computeAttendanceWage({
        wageType: w.wageType,
        wageRate: w.wageRate,
        monthlyWorkingDays: w.monthlyWorkingDays,
        attendanceStatus: status,
        overtimeHours: existing?.overtimeHours || 0,
        overtimeAmount: existing?.overtimeAmount || 0,
        workedHours: hoursFromTimes,
        shiftHours: computeShiftHours(w.shiftInTime, w.shiftOutTime),
      });
      const workedHours =
        wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
          ? 0
          : wage.workedHours || hoursFromTimes || existing?.workedHours || 0;
      return { w, wid, existing, inTime, outTime, wage, workedHours };
    });

    const records = details.map(({ wid, existing, inTime, outTime, wage, workedHours }) => ({
      workerId: wid,
      attendanceStatus: wage.attendanceStatus,
      inTime,
      outTime,
      workedHours,
      overtimeHours: wage.overtimeHours,
      overtimeAmount: wage.overtimeAmount,
      note: existing?.note || '',
    }));

    const actions = details.map(({ w, wid, existing, inTime, outTime, wage, workedHours }) => {
      const existingId = existing && !isOptimisticRecord(existing) ? getEntityId(existing) : '';
      const patch = {
        workerId: wid,
        workerName: w.name,
        date: selectedDate,
        dateKey: selectedDate,
        entryKind: 'ATTENDANCE' as const,
        type: 'CREDIT' as const,
        attendanceStatus: wage.attendanceStatus,
        baseWage: wage.baseWage,
        inTime,
        outTime,
        workedHours,
        overtimeHours: wage.overtimeHours,
        overtimeAmount: wage.overtimeAmount,
        amount: wage.totalEarned,
        note: existing?.note || '',
      };
      const matchServer = (d: unknown) => {
        const rec = d as { entries?: RojgarEntry[] } | undefined;
        return Array.isArray(rec?.entries)
          ? rec.entries.find((e) => String(e.workerId) === wid)
          : undefined;
      };
      return existingId
        ? {
            type: 'update' as const,
            domain: 'rojgarEntries' as const,
            targetId: existingId,
            patch,
            resolveServerItem: matchServer,
          }
        : {
            type: 'create' as const,
            domain: 'rojgarEntries' as const,
            tempItem: {
              ...patch,
              id: createOptimisticId('rentry'),
              entryNumber: 'RJ-PENDING',
              createdAt: new Date().toISOString(),
            },
            resolveServerItem: matchServer,
          };
    });

    setSavingBulk(true);
    const result = await runOptimisticDomain({
      actions,
      request: async () =>
        apiFetch<{ success?: boolean; entries?: RojgarEntry[]; message?: string }>(
          '/api/rojgar/attendance',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              dateKey: selectedDate,
              records,
            }),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Failed to mark team attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Failed to mark team attendance.'));
      },
    });
    setSavingBulk(false);

    if (result?.ok) {
      setBulkOpen(false);
      onShowToast(
        'success',
        t('Attendance saved for {{count}} workers.', { count: targets.length })
      );
    }
  };

  const openOtModal = (w: RojgarWorker & { todayStatus?: string; todayEntry?: RojgarEntry | null }) => {
    const joiningDateKey = w.joiningDate ? formatRojgarIsoDate(w.joiningDate) : '';
    if (joiningDateKey && selectedDate < joiningDateKey) {
      onShowToast('error', t('Attendance cannot be marked before the joining date.'));
      return;
    }
    setOtWorker(w);
    setOtStatus((w.todayStatus as RojgarAttendanceStatus) || 'PRESENT');
    setOtHours(w.todayEntry?.overtimeHours ? String(w.todayEntry.overtimeHours) : '');
    setOtInTime(w.todayEntry?.inTime || w.shiftInTime || '09:00');
    setOtOutTime(w.todayEntry?.outTime || w.shiftOutTime || '18:00');
    setOtAmount(w.todayEntry?.overtimeAmount ? String(w.todayEntry.overtimeAmount) : '');
    setOtNote(w.todayEntry?.note || '');
  };

  const handleSaveOt = async () => {
    if (!otWorker) return;
    const worker = otWorker as RojgarWorker & { todayEntry?: RojgarEntry | null };
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      onShowToast('error', t('Could not save attendance.'));
      return;
    }
    const existing = worker.todayEntry;
    const existingId = existing && !isOptimisticRecord(existing) ? getEntityId(existing) : '';
    const otHrs = Math.max(0, Number(otHours) || 0);
    const otAmt = Math.max(0, Number(otAmount) || 0);
    const noteText = otNote.trim();
    const inTime = otInTime.trim();
    const outTime = otOutTime.trim();
    const shiftHours = computeShiftHours(worker.shiftInTime, worker.shiftOutTime);
    const hoursFromTimes = inTime && outTime ? computeShiftHours(inTime, outTime) : 0;
    const workedHrs = hoursFromTimes || (worker.wageType === 'HOURLY' ? shiftHours : 0);
    const wage = computeAttendanceWage({
      wageType: worker.wageType,
      wageRate: worker.wageRate,
      monthlyWorkingDays: worker.monthlyWorkingDays,
      attendanceStatus: otStatus,
      overtimeHours: otHrs,
      overtimeAmount: otAmt,
      workedHours: workedHrs,
      shiftHours,
    });
    const entryWorkedHours =
      wage.attendanceStatus === 'ABSENT' || wage.attendanceStatus === 'LEAVE'
        ? 0
        : wage.workedHours || workedHrs || 0;
    const entryPatch = {
      workerId: wid,
      workerName: worker.name,
      date: selectedDate,
      dateKey: selectedDate,
      entryKind: 'ATTENDANCE' as const,
      type: 'CREDIT' as const,
      attendanceStatus: wage.attendanceStatus,
      baseWage: wage.baseWage,
      inTime,
      outTime,
      workedHours: entryWorkedHours,
      overtimeHours: wage.overtimeHours,
      overtimeAmount: wage.overtimeAmount,
      amount: wage.totalEarned,
      note: noteText,
    };

    setOtWorker(null);
    setSavingOt(false);
    onShowToast('success', t('Attendance & overtime saved for {{name}}.', { name: worker.name }));

    void runOptimisticDomain({
      actions: [
        existingId
          ? {
              type: 'update',
              domain: 'rojgarEntries',
              targetId: existingId,
              patch: entryPatch,
              resolveServerItem: (d: unknown) => {
                const rec = d as { entries?: RojgarEntry[] } | undefined;
                return Array.isArray(rec?.entries) ? rec.entries[0] : undefined;
              },
            }
          : {
              type: 'create',
              domain: 'rojgarEntries',
              tempItem: {
                ...entryPatch,
                id: createOptimisticId('rentry'),
                entryNumber: 'RJ-PENDING',
                createdAt: new Date().toISOString(),
              },
              resolveServerItem: (d: unknown) => {
                const rec = d as { entries?: RojgarEntry[] } | undefined;
                return Array.isArray(rec?.entries) ? rec.entries[0] : undefined;
              },
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; entries?: RojgarEntry[]; message?: string }>(
          '/api/rojgar/attendance',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              dateKey: selectedDate,
              records: [
                {
                  workerId: wid,
                  attendanceStatus: wage.attendanceStatus,
                  inTime,
                  outTime,
                  workedHours: entryWorkedHours,
                  overtimeHours: otHrs,
                  overtimeAmount: otAmt,
                  note: noteText,
                },
              ],
            }),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Could not save attendance.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save attendance.'));
      },
    });
  };

  const openPayModal = (w: RojgarWorker & { computedBalance?: number }, kind: 'PAYOUT' | 'ADVANCE') => {
    setPayWorker(w);
    setPayKind(kind);
    const due = Math.max(0, Number(w.computedBalance || 0));
    setPayAmount(kind === 'PAYOUT' && due > 0 ? String(due) : '');
    setPayDate(getTodayStr());
    setPayMode(
      ROJGAR_PAYMENT_MODES.includes(w.salaryPaymentMode || '') ? w.salaryPaymentMode! : 'Cash'
    );
    setPayAccountId(w.salaryAccountId || '');
    setPayRef('');
    setPayNote('');
    setSyncToBooks(true);
  };

  const handleSavePay = async () => {
    if (!payWorker) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      onShowToast('error', t('Amount must be greater than 0.'));
      return;
    }
    const worker = payWorker;
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      onShowToast('error', t('Could not save entry.'));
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
      syncToBooks,
    };
    const tempEntry: RojgarEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: worker.name,
      entryNumber: 'RJ-PENDING',
      dateKey: payDate,
      type: 'DEBIT',
      createdAt: new Date().toISOString(),
    };

    setPayWorker(null);
    setSavingPay(false);
    onShowToast(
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
          tempItem: tempEntry as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) => (d as { entry?: RojgarEntry } | undefined)?.entry,
        },
        {
          type: 'balanceDelta',
          domain: 'rojgarWorkers',
          targetId: wid,
          delta: -amt,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; entry?: RojgarEntry; message?: string }>(
          '/api/rojgar/entries',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Could not save entry.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save entry.'));
      },
    });
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await onRefresh();
            setRefreshing(false);
          }}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* KPI Strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[
          { label: 'Active Workers', val: `${directory.summary.activeWorkers}/${directory.summary.totalWorkers}`, color: tokens.text },
          { label: 'Marked on Date', val: `${directory.summary.todayMarkedCount} (${directory.summary.todayPresentCount}P)`, color: tokens.blueText },
          { label: 'Net Payable Due', val: `₹${formatIndianCurrency(directory.summary.totalPayable)}`, color: tokens.emeraldText },
          { label: 'Total Upad / Advance', val: `₹${formatIndianCurrency(directory.summary.totalAdvance)}`, color: tokens.roseText },
          { label: 'Month Earned', val: `₹${formatIndianCurrency(directory.summary.thisMonthEarned)}`, color: tokens.text },
          { label: 'Total Hours', val: `${formatHoursAsClock(directory.summary.thisMonthWorkedHours)}h`, color: tokens.text },
        ].map((kpi) => (
          <View
            key={kpi.label}
            style={[styles.kpiBox, { backgroundColor: tokens.card, borderColor: tokens.border }]}
          >
            <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>{t(kpi.label)}</Text>
            <Text style={{ fontSize: 16, fontWeight: '900', color: kpi.color, marginTop: 2 }}>{kpi.val}</Text>
          </View>
        ))}
      </ScrollView>

      {/* Toolbar */}
      <Card style={{ gap: 10 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <DatePickerField
              label="Attendance Date"
              value={selectedDate}
              onChange={(d) => setSelectedDate(d || getTodayStr())}
              compact
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignSelf: 'flex-end' }}>
            <ThemedButton
              title="Bulk Attendance"
              variant="secondary"
              icon="people-outline"
              compact
              onPress={openBulkAttendance}
            />
            <ThemedButton
              title="Mark All Present"
              variant="emerald"
              compact
              loading={markingAll}
              onPress={handleMarkAllPresent}
            />
            {onOpenPayroll && (
              <ThemedButton
                title="Payroll Summary"
                variant="secondary"
                compact
                onPress={onOpenPayroll}
              />
            )}
            <ThemedButton
              title={t('Attendance Report')}
              variant={reportOpen ? undefined : 'secondary'}
              icon="document-text-outline"
              compact
              onPress={() => {
                setReportOpen((prev) => !prev);
                setReportPage(1);
              }}
            />
            <ThemedButton
              title="+ Add Worker"
              compact
              onPress={openAddWorker}
            />
          </View>
        </View>

        <LabeledInput
          value={search}
          onChangeText={(val) => {
            setSearch(val);
            setPage(1);
          }}
          leftIcon="search-outline"
          placeholder="Search worker name, role or phone..."
        />

        <HorizontalChips
          multiple
          allId="ALL"
          options={[
            { id: 'ALL', label: t('All') },
            { id: 'ACTIVE', label: t('Active') },
            { id: 'DAILY', label: t('Daily Wage') },
            { id: 'MONTHLY', label: t('Monthly') },
            { id: 'HOURLY', label: t('Hourly Wage') },
            { id: 'DUE', label: t('Payable Due') },
            { id: 'ADVANCE', label: t('Advance (Upad)') },
            { id: 'INACTIVE', label: t('Inactive') },
          ]}
          selectedValues={filterModes}
          onSelectValues={(ids) => {
            setFilterModes(ids);
            setPage(1);
          }}
        />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Attendance')}
              allLabel={t('All Attendance')}
              selected={attendanceFilters}
              onChange={(ids) => {
                setAttendanceFilters(ids);
                setPage(1);
              }}
              options={[
                { id: 'PRESENT', label: t('Present') },
                { id: 'HALF_DAY', label: t('Half Day') },
                { id: 'ABSENT', label: t('Absent') },
                { id: 'PAID_LEAVE', label: t('Paid Leave') },
                { id: 'UNMARKED', label: t('Unmarked') },
              ]}
            />
          </View>
          {roleOptions.length > 0 && (
            <View style={{ flex: 1, minWidth: 140 }}>
              <MultiSelectFilterField
                label={t('Role')}
                allLabel={t('All Roles')}
                searchable
                selected={roleFilters}
                onChange={(ids) => {
                  setRoleFilters(ids);
                  setPage(1);
                }}
                options={roleOptions}
              />
            </View>
          )}
        </View>
      </Card>

      {/* Worker List */}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {pagedWorkers.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No workers found"
            subtitle="Add your karigars, helpers, or salaried staff to track daily attendance, Upad, and wages."
          />
        ) : (
          <View style={{ padding: 12, flexDirection: cardCols > 1 ? 'row' : 'column', flexWrap: 'wrap', gap: 10 }}>
            {pagedWorkers.map((w) => {
              const bal = Number(w.computedBalance || 0);
              const isBusy = busyWorkerId === w.id;
              return (
                <View
                  key={w.id}
                  style={[
                    styles.workerCard,
                    {
                      width: cardCols > 1 ? '49%' : '100%',
                      backgroundColor: tokens.cardSecondary,
                      borderColor: tokens.border,
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 8 }}>
                      <View
                        style={[
                          styles.avatarBox,
                          { borderColor: tokens.border, backgroundColor: tokens.cardSecondary },
                        ]}
                      >
                        {w.photoUrl ? (
                          <Image
                            source={{ uri: resolveWorkerMediaUrl(w.photoUrl) }}
                            style={styles.avatarImage}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.textMuted }}>
                            {String(w.name || 'W')
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((p) => p[0] || '')
                              .join('')
                              .toUpperCase()}
                          </Text>
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <Text style={{ fontWeight: '800', fontSize: 14, color: tokens.text }}>{w.name}</Text>
                          {w.employeeCode ? <Badge label={w.employeeCode} tone="blue" /> : null}
                          <Badge label={w.roleTitle || 'Helper'} tone="neutral" />
                          {w.noAttendanceCheck ? <Badge label={t('Exempt')} tone="amber" /> : null}
                          {w.status === 'INACTIVE' && <Badge label="Inactive" tone="rose" />}
                        </View>
                        <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                          ₹{formatIndianCurrency(w.wageRate)} /{' '}
                          {w.wageType === 'MONTHLY'
                            ? t('Month')
                            : w.wageType === 'HOURLY'
                              ? t('Hour')
                              : t('Day')}
                          {w.phone ? ` • ${w.phone}` : ''}
                        </Text>
                      </View>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Badge
                        label={
                          bal > 0.01
                            ? `₹${formatIndianCurrency(bal)}`
                            : bal < -0.01
                              ? `-₹${formatIndianCurrency(Math.abs(bal))}`
                              : '₹0.00'
                        }
                        tone={bal > 0.01 ? 'emerald' : bal < -0.01 ? 'rose' : 'neutral'}
                      />
                      <Text style={{ fontSize: 10, color: tokens.textMuted, marginTop: 2 }}>
                        {w.monthPresentDays}P / {w.monthHalfDays}H
                      </Text>
                    </View>
                  </View>

                  {/* Attendance Chips */}
                  {w.joinedOnTargetDate === false ? (
                    <View
                      style={{
                        marginTop: 8,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: tokens.border,
                        backgroundColor: tokens.mutedBg,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textSecondary }}>
                        {t('Not joined on this date')} • {t('Joining Date')}:{' '}
                        {String(w.joiningDateKey || '').split('-').reverse().join('-')}
                      </Text>
                    </View>
                  ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {(
                      [
                        { id: 'PRESENT', label: 'P' },
                        { id: 'HALF_DAY', label: '½' },
                        { id: 'ABSENT', label: 'A' },
                        { id: 'LEAVE', label: 'L' },
                      ] as const
                    ).map((btn) => {
                      const active = w.todayStatus === btn.id;
                      const activeBg =
                        btn.id === 'PRESENT'
                          ? '#059669'
                          : btn.id === 'HALF_DAY'
                            ? '#d97706'
                            : btn.id === 'ABSENT'
                              ? '#e11d48'
                              : '#2563eb';
                      return (
                        <TouchableOpacity
                          key={btn.id}
                          disabled={isBusy}
                          onPress={() => handleMarkSingle(w, btn.id)}
                          style={[
                            styles.attBtn,
                            {
                              backgroundColor: active ? activeBg : tokens.card,
                              borderColor: active ? activeBg : tokens.borderStrong,
                            },
                          ]}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#fff' : tokens.text }}>
                            {btn.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                    <TouchableOpacity
                      onPress={() => openOtModal(w)}
                      style={[
                        styles.attBtn,
                        { paddingHorizontal: 10, backgroundColor: tokens.card, borderColor: tokens.borderStrong },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>
                        {w.todayEntry?.overtimeAmount ? `+₹${w.todayEntry.overtimeAmount}` : '+ OT'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  )}

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    <ThemedButton
                      title="Pay / Upad"
                      compact
                      onPress={() => openPayModal(w, 'PAYOUT')}
                    />
                    <ThemedButton
                      title="Ledger"
                      variant="secondary"
                      icon="book-outline"
                      compact
                      onPress={() => onOpenLedger(w)}
                    />
                    <ThemedButton
                      title="Edit"
                      variant="secondary"
                      compact
                      onPress={() => openEditWorker(w)}
                    />
                    <ThemedButton
                      title="Form"
                      variant="secondary"
                      compact
                      loading={printingWorkerId === w.id}
                      onPress={() => handlePrintEmployeeForm(w)}
                    />
                    <ThemedButton
                      title="Delete"
                      variant="danger"
                      compact
                      onPress={() => setDeletingWorker(w)}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <PaginationBar
          currentPage={safePage}
          totalItems={totalItems}
          pageSize={10}
          onPageChange={setPage}
          label="workers"
        />
      </Card>

      {/* Attendance Report Modal */}
      <Modal
        visible={reportOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setReportOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={t('Attendance Report')}
              onClose={() => setReportOpen(false)}
            />
            <ScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                  {t('Date-wise Attendance')}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                  {attendanceReport.rangeLabel}
                </Text>
              </View>

              <DateRangeFilterBar
                range={reportRange}
                onRangeChange={handleReportRangeChange}
                customStartDate={reportStartDate}
                customEndDate={reportEndDate}
                onCustomStartChange={(val) => {
                  setReportStartDate(val);
                  setReportPage(1);
                }}
                onCustomEndChange={(val) => {
                  setReportEndDate(val);
                  setReportPage(1);
                }}
              />

              <SelectField
                label="Worker"
                value={reportWorkerId}
                onChange={(val) => {
                  setReportWorkerId(val);
                  setReportPage(1);
                }}
                placeholder={t('All Workers')}
                options={[
                  { value: '', label: t('All Workers'), raw: true },
                  ...reportWorkerOptions.map((w) => ({ value: w.id, label: w.name, raw: true })),
                ]}
                allowClear={false}
              />

              <LabeledInput
                value={reportSearch}
                onChangeText={(val) => {
                  setReportSearch(val);
                  setReportPage(1);
                }}
                leftIcon="search-outline"
                placeholder={t('Search worker name, role or phone...')}
              />

              <MultiSelectFilterField
                label={t('Attendance')}
                allLabel={t('All Attendance')}
                selected={reportStatusFilters}
                onChange={(ids) => {
                  setReportStatusFilters(ids);
                  setReportPage(1);
                }}
                options={[
                  { id: 'PRESENT', label: t('Present') },
                  { id: 'HALF_DAY', label: t('Half Day') },
                  { id: 'ABSENT', label: t('Absent') },
                  { id: 'LEAVE', label: t('Leave') },
                ]}
              />

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[
                  { label: 'Present', value: `${attendanceReport.summary.presentCount}`, color: tokens.emeraldText },
                  { label: 'Half Day', value: `${attendanceReport.summary.halfDayCount}`, color: tokens.amberText },
                  { label: 'Absent', value: `${attendanceReport.summary.absentCount}`, color: tokens.roseText },
                  { label: 'Leave', value: `${attendanceReport.summary.leaveCount}`, color: tokens.blueText },
                  {
                    label: 'Total Hours',
                    value: `${formatHoursAsClock(attendanceReport.summary.workedHours)}h`,
                    color: tokens.text,
                  },
                  {
                    label: 'Overtime Hours',
                    value: `${attendanceReport.summary.overtimeHours}h • ₹${formatIndianCurrency(attendanceReport.summary.overtimeAmount)}`,
                    color: tokens.text,
                  },
                  {
                    label: 'Total Wage',
                    value: `₹${formatIndianCurrency(attendanceReport.summary.totalWage)}`,
                    color: tokens.text,
                  },
                ].map((kpi) => (
                  <View
                    key={kpi.label}
                    style={{
                      flexGrow: 1,
                      minWidth: '30%',
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: tokens.border,
                      backgroundColor: tokens.cardSecondary,
                      padding: 9,
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '600', color: tokens.textMuted }}>
                      {t(kpi.label)}
                    </Text>
                    <Text style={{ fontSize: 13, fontWeight: '900', color: kpi.color, marginTop: 2 }}>
                      {kpi.value}
                    </Text>
                  </View>
                ))}
              </View>

              <ThemedButton
                title={t('Import Attendance Sheet')}
                variant="secondary"
                icon="cloud-upload-outline"
                loading={importingReportSheet}
                onPress={handleReportAttendanceSheetImport}
              />

              <Text style={{ fontSize: 10.5, lineHeight: 15, color: tokens.textMuted }}>
                <Text style={{ fontWeight: '700' }}>{t('Import date')}: </Text>
                {attendanceReport.rangeLabel}
                {' · '}
                {t('Pick the sheet date from Custom')}
                {' · '}
                <Text style={{ fontWeight: '700' }}>{t('Status')}: </Text>
                P = {t('Present')}, A = {t('Absent')}, HD = {t('Half Day')}
                {' · '}
                {t('In / Out time is optional')}
              </Text>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ThemedButton
                    title={t('Export CSV')}
                    variant="secondary"
                    icon="download-outline"
                    loading={exportingReport}
                    disabled={attendanceReport.rows.length === 0}
                    onPress={handleExportAttendanceReportCsv}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedButton
                    title={t('Template')}
                    variant="secondary"
                    icon="document-attach-outline"
                    loading={exportingSheet}
                    onPress={handleDownloadReportAttendanceTemplate}
                  />
                </View>
              </View>

              {reportImportResult ? (
                <View
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    backgroundColor: tokens.cardSecondary,
                    padding: 9,
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>
                    {reportImportResult.fileName}
                  </Text>
                  <Text style={{ fontSize: 10.5, color: tokens.textSecondary }}>
                    {t('Imported')}: {reportImportResult.imported}
                    {reportImportResult.unmatched > 0
                      ? ` · ${t('{{count}} rows did not match any worker.', {
                          count: reportImportResult.unmatched,
                        })}`
                      : ''}
                    {reportImportResult.dateSkipped > 0
                      ? ` · ${t('{{count}} rows skipped for another date.', {
                          count: reportImportResult.dateSkipped,
                        })}`
                      : ''}
                    {reportImportResult.notMarkable > 0
                      ? ` · ${t('{{count}} rows cannot be marked on this date.', {
                          count: reportImportResult.notMarkable,
                        })}`
                      : ''}
                    {reportImportResult.invalid > 0
                      ? ` · ${t('{{count}} rows had no valid status.', {
                          count: reportImportResult.invalid,
                        })}`
                      : ''}
                  </Text>
                </View>
              ) : null}

              {attendanceReport.groups.length === 0 ? (
                <EmptyState
                  icon="calendar-outline"
                  title="No attendance records found for this period."
                  subtitle={attendanceReport.rangeLabel}
                />
              ) : (
                <>
                  {pagedReportGroups.map((group) => (
                    <View
                      key={group.dateKey}
                      style={{
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: tokens.border,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          padding: 10,
                          backgroundColor: tokens.cardSecondary,
                          borderBottomWidth: 1,
                          borderBottomColor: tokens.border,
                          gap: 3,
                        }}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                            {formatDisplayDate(group.dateKey)}
                          </Text>
                          <Text style={{ fontWeight: '800', fontSize: 12, color: tokens.text }}>
                            ₹{formatIndianCurrency(group.totalWage)}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                          {group.presentCount}P • {group.halfDayCount}H • {group.absentCount}A •{' '}
                          {group.leaveCount}L • {t('Total Hours')}: {formatHoursAsClock(group.workedHours)}h
                          {group.overtimeHours > 0
                            ? ` • ${t('Overtime Hours')}: ${group.overtimeHours}h ₹${formatIndianCurrency(group.overtimeAmount)}`
                            : ''}
                        </Text>
                      </View>
                      {group.rows.map((row) => {
                        const badge =
                          ATTENDANCE_REPORT_BADGES[row.attendanceStatus] ||
                          ATTENDANCE_REPORT_BADGES.PRESENT;
                        const displayTimes = resolveRojgarAttendanceTimes(row);
                        return (
                          <View
                            key={`${row.dateKey}-${row.workerId}`}
                            style={{
                              padding: 10,
                              borderBottomWidth: 1,
                              borderBottomColor: tokens.border,
                              gap: 4,
                            }}
                          >
                            <View style={styles.rowBetween}>
                              <Text
                                style={{
                                  fontWeight: '700',
                                  fontSize: 12.5,
                                  color: tokens.text,
                                  flex: 1,
                                  paddingRight: 8,
                                }}
                              >
                                {row.workerName}
                              </Text>
                              <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                                ₹{formatIndianCurrency(row.amount)}
                              </Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                              <Badge label={badge.label} tone={badge.tone} />
                              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                                {row.roleTitle}
                                {displayTimes.inTime && displayTimes.outTime
                                  ? ` • ${displayTimes.inTime}–${displayTimes.outTime} (${formatHoursAsClock(row.workedHours)}h)`
                                  : row.workedHours > 0
                                    ? ` • ${row.workedHours}h`
                                    : ''}
                                {row.overtimeHours > 0
                                  ? ` • OT ${row.overtimeHours}h ₹${formatIndianCurrency(row.overtimeAmount)}`
                                  : ''}
                              </Text>
                            </View>
                            {row.note ? (
                              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{row.note}</Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                  <PaginationBar
                    currentPage={reportSafePage}
                    totalItems={reportTotalItems}
                    pageSize={6}
                    onPageChange={setReportPage}
                    label="days"
                  />
                </>
              )}

              {attendanceReport.workerSummaries.length > 0 && (
                <View
                  style={{
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    overflow: 'hidden',
                  }}
                >
                  <View
                    style={{
                      padding: 10,
                      backgroundColor: tokens.cardSecondary,
                      borderBottomWidth: 1,
                      borderBottomColor: tokens.border,
                    }}
                  >
                    <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                      {t('Worker Summary')}
                    </Text>
                  </View>
                  {attendanceReport.workerSummaries.map((summary) => (
                    <View
                      key={summary.workerId}
                      style={{
                        padding: 10,
                        borderBottomWidth: 1,
                        borderBottomColor: tokens.border,
                        gap: 3,
                      }}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={{ fontWeight: '700', fontSize: 12.5, color: tokens.text, flex: 1 }}>
                          {summary.name}
                        </Text>
                        <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                          ₹{formatIndianCurrency(summary.totalWage)}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                        {summary.roleTitle} • {summary.presentDays}P • {summary.halfDays}H •{' '}
                        {summary.absentDays}A • {summary.leaveDays}L
                        {summary.workedHours > 0
                          ? ` • ${t('Total Hours')}: ${formatHoursAsClock(summary.workedHours)}h`
                          : ''}
                        {summary.overtimeHours > 0
                          ? ` • OT ${summary.overtimeHours}h ₹${formatIndianCurrency(summary.overtimeAmount)}`
                          : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <RojgarWorkerFormModal
        visible={workerModalOpen}
        editingWorker={editingWorker}
        financialAccounts={financialAccounts}
        initialDocuments={workerDocuments}
        loadingDocuments={loadingWorkerDocs}
        saving={savingWorker}
        onClose={() => setWorkerModalOpen(false)}
        onSave={handleSaveWorker}
        onPrintForm={(draft, docs) => handlePrintEmployeeForm(draft, docs)}
        onShowToast={onShowToast}
      />

      {/* Bulk Attendance Modal */}
      <Modal
        visible={bulkOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setBulkOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={`${t('Bulk Attendance')} — ${formatDisplayDate(selectedDate)}`}
              onClose={() => setBulkOpen(false)}
            />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 14, gap: 10 }}
            >
              <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                {t('Mark attendance for multiple workers together.')}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <ThemedButton
                  title="All Present"
                  variant="secondary"
                  compact
                  onPress={() => handleBulkSetAll('PRESENT')}
                />
                <ThemedButton
                  title="All Absent"
                  variant="secondary"
                  compact
                  onPress={() => handleBulkSetAll('ABSENT')}
                />
                <ThemedButton
                  title={t('Import Attendance Sheet')}
                  variant="secondary"
                  compact
                  loading={importingSheet}
                  onPress={handleImportAttendanceSheet}
                />
              </View>

              {importResult ? (
                <View
                  style={{
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    backgroundColor: tokens.cardSecondary,
                    padding: 8,
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: tokens.text }}>
                    {importResult.fileName} · {t('Imported')}: {importResult.imported}
                  </Text>
                  {importResult.unmatched > 0 ? (
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {t('{{count}} rows did not match any worker.', {
                        count: importResult.unmatched,
                      })}
                    </Text>
                  ) : null}
                  {importResult.dateSkipped > 0 ? (
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {t('{{count}} rows skipped for another date.', {
                        count: importResult.dateSkipped,
                      })}
                    </Text>
                  ) : null}
                  {importResult.notMarkable > 0 ? (
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {t('{{count}} rows cannot be marked on this date.', {
                        count: importResult.notMarkable,
                      })}
                    </Text>
                  ) : null}
                  {importResult.invalid > 0 ? (
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {t('{{count}} rows had no valid status.', { count: importResult.invalid })}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {bulkWorkers.map((w) => {
                const wid = getEntityId(w);
                const markable = !w.noAttendanceCheck && w.joinedOnTargetDate !== false;
                const status = bulkStatuses[wid] || 'PRESENT';
                const time = bulkTimes[wid] || { inTime: '', outTime: '' };
                const inTime = time.inTime || '';
                const outTime = time.outTime || '';
                const workedClock =
                  inTime && outTime ? formatHoursAsClock(computeShiftHours(inTime, outTime)) : '—';
                return (
                  <View
                    key={wid || w.name}
                    style={{
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: tokens.border,
                      backgroundColor: tokens.cardSecondary,
                      padding: 10,
                      gap: 8,
                    }}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <Text style={{ fontWeight: '700', fontSize: 13, color: tokens.text }}>
                            {w.name}
                          </Text>
                          {w.employeeCode ? (
                            <Text style={{ fontSize: 9.5, color: tokens.blueText, fontWeight: '700' }}>
                              {w.employeeCode}
                            </Text>
                          ) : null}
                          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                            {w.roleTitle || 'Helper'}
                          </Text>
                        </View>
                      </View>
                      {markable ? (
                        <Badge
                          label={ATTENDANCE_REPORT_BADGES[status]?.label || 'Present'}
                          tone={ATTENDANCE_REPORT_BADGES[status]?.tone || 'neutral'}
                        />
                      ) : null}
                    </View>

                    {markable ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {(
                          [
                            { id: 'PRESENT', label: 'P' },
                            { id: 'HALF_DAY', label: '½' },
                            { id: 'ABSENT', label: 'A' },
                            { id: 'LEAVE', label: 'L' },
                          ] as const
                        ).map((btn) => {
                          const active = status === btn.id;
                          const activeBg =
                            btn.id === 'PRESENT'
                              ? '#059669'
                              : btn.id === 'HALF_DAY'
                                ? '#d97706'
                                : btn.id === 'ABSENT'
                                  ? '#e11d48'
                                  : '#2563eb';
                          return (
                            <TouchableOpacity
                              key={btn.id}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              onPress={() => handleBulkStatusChange(wid, btn.id)}
                              style={[
                                styles.attBtn,
                                {
                                  backgroundColor: active ? activeBg : tokens.card,
                                  borderColor: active ? activeBg : tokens.borderStrong,
                                },
                              ]}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '800',
                                  color: active ? '#fff' : tokens.text,
                                }}
                              >
                                {btn.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : (
                      <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>
                        {w.noAttendanceCheck
                          ? t('Attendance exempt')
                          : `${t('Not joined on this date')} • ${t('Joining Date')}: ${String(
                              w.joiningDateKey || ''
                            )
                              .split('-')
                              .reverse()
                              .join('-')}`}
                      </Text>
                    )}

                    {markable && (status === 'PRESENT' || status === 'HALF_DAY') ? (
                      <View style={{ gap: 6 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <LabeledInput
                              label="In Time"
                              placeholder="09:00"
                              value={inTime}
                              onChangeText={(value) => handleBulkTimeChange(wid, 'inTime', value)}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <LabeledInput
                              label="Out Time"
                              placeholder="17:25"
                              value={outTime}
                              onChangeText={(value) => handleBulkTimeChange(wid, 'outTime', value)}
                            />
                          </View>
                        </View>
                        <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>
                          {t('Total Hours')}: {workedClock}
                          {workedClock !== '—' ? ' h' : ''}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}

              <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
                <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textSecondary }}>
                  P {bulkSummary.PRESENT} · ½ {bulkSummary.HALF_DAY} · A {bulkSummary.ABSENT} · L{' '}
                  {bulkSummary.LEAVE}
                </Text>
                <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textMuted }}>
                  {t('Total')}: {Object.keys(bulkStatuses).length}
                </Text>
              </View>

              <ThemedButton
                title={`${t('Save Attendance')} (${Object.keys(bulkStatuses).length})`}
                variant="emerald"
                loading={savingBulk}
                onPress={handleSaveBulkAttendance}
              />
            </ScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Overtime Modal */}
      <Modal
        visible={Boolean(otWorker)}
        transparent
        animationType="fade"
        onRequestClose={() => setOtWorker(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={otWorker ? `${t('Attendance & Overtime')} — ${otWorker.name}` : 'Attendance & Overtime'}
              onClose={() => setOtWorker(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <HorizontalChips
                options={[
                  { id: 'PRESENT', label: 'Present' },
                  { id: 'HALF_DAY', label: 'Half Day' },
                  { id: 'ABSENT', label: 'Absent' },
                  { id: 'LEAVE', label: 'Leave' },
                ]}
                selected={otStatus}
                onSelect={(id) => setOtStatus(id as RojgarAttendanceStatus)}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <LabeledInput
                    label="In Time"
                    placeholder="09:00"
                    value={otInTime}
                    onChangeText={setOtInTime}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <LabeledInput
                    label="Out Time"
                    placeholder="17:25"
                    value={otOutTime}
                    onChangeText={setOtOutTime}
                  />
                </View>
              </View>
              <View style={[styles.rowBetween, { alignItems: 'center' }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
                  {t('Total Hours')}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                  {otInTime && otOutTime
                    ? `${formatHoursAsClock(computeShiftHours(otInTime, otOutTime))} h`
                    : '—'}
                </Text>
              </View>
              <LabeledInput
                label="Overtime Hours"
                keyboardType="numeric"
                value={otHours}
                onChangeText={setOtHours}
              />
              <LabeledInput
                label="Overtime / Extra (₹)"
                keyboardType="numeric"
                value={otAmount}
                onChangeText={setOtAmount}
              />
              <LabeledInput
                label="Work Note"
                value={otNote}
                onChangeText={setOtNote}
              />
              <ThemedButton
                title="Save Attendance"
                variant="emerald"
                loading={savingOt}
                onPress={handleSaveOt}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Quick Pay / Upad Modal */}
      <Modal
        visible={Boolean(payWorker)}
        transparent
        animationType="slide"
        onRequestClose={() => setPayWorker(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={payWorker ? `${t('Pay / Upad')} — ${payWorker.name}` : 'Pay / Upad'}
              onClose={() => setPayWorker(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <HorizontalChips
                options={[
                  { id: 'PAYOUT', label: 'Salary / Rojgar Payout' },
                  { id: 'ADVANCE', label: 'Upad / Advance' },
                ]}
                selected={payKind}
                onSelect={(id) => setPayKind(id as 'PAYOUT' | 'ADVANCE')}
              />
              <LabeledInput
                label="Amount (₹)"
                required
                keyboardType="numeric"
                value={payAmount}
                onChangeText={setPayAmount}
              />
              <DatePickerField
                label="Date"
                value={payDate}
                onChange={(d) => setPayDate(d || getTodayStr())}
              />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                {t('Payment Mode')}
              </Text>
              <HorizontalChips
                options={ROJGAR_PAYMENT_MODES.map((m) => ({ id: m, label: m }))}
                selected={payMode}
                onSelect={setPayMode}
              />
              <LabeledInput
                label="Reference / UTR"
                value={payRef}
                onChangeText={setPayRef}
              />
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMode}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />
              <LabeledInput
                label="Note"
                value={payNote}
                onChangeText={setPayNote}
              />
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                    {t('Sync to Expenses & Cash/Bank Book')}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                    {t('Automatically records under Staff Salaries & Wages and updates Cash/Bank Book.')}
                  </Text>
                </View>
                <Switch value={syncToBooks} onValueChange={setSyncToBooks} />
              </View>
              <ThemedButton
                title="Save Entry"
                variant="emerald"
                loading={savingPay}
                onPress={handleSavePay}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingWorker)}
        title="Delete Worker?"
        message="Remove this worker and all their attendance and payout ledger entries?"
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeletingWorker(null)}
        onConfirm={handleDeleteWorker}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingVertical: 14,
    gap: 12,
  },
  kpiBox: {
    minWidth: 132,
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  workerCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  avatarBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  attBtn: {
    minWidth: 36,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'center',
    padding: 14,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '92%',
  },
});
