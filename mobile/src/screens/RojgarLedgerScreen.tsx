import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import * as Print from 'expo-print';
import { FinancialAccount, RojgarEntry, RojgarWorker, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { centeredContentStyle, useResponsive } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  ROJGAR_PAYMENT_MODES,
  collectRojgarSalarySlipRows,
  computeRojgarPayrollSummary,
  computeWorkerLedgerStatement,
  enumerateRojgarMonthKeys,
  formatRojgarMonthKey,
  formatRojgarMonthLabel,
  summarizeRojgarSalaryRegisterRows,
} from '../utils/rojgarAutomation';
import { buildRojgarSalaryRegisterHtml } from '../utils/rojgarSalaryRegisterPrint';
import { buildRojgarSalarySlipHtml } from '../utils/rojgarSalarySlipPrint';
import { matchesMultiFilter } from '../utils/filterUtils';
import { buildWhatsAppRojgarMessage, openWhatsAppChat } from '../utils/whatsapp';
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
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import PaymentAccountSelector from '../components/PaymentAccountSelector';

function formatMonthLabel(monthKey: string) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ''))) return monthKey || '';
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

function shiftMonthKey(monthKey: string, delta: number) {
  const [year, month] = monthKey.split('-').map(Number);
  const next = new Date(year, month - 1 + delta, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
}

export interface RojgarLedgerScreenProps {
  workers: RojgarWorker[];
  entries: RojgarEntry[];
  settings?: StoreSettings;
  financialAccounts?: FinancialAccount[];
  initialWorker?: RojgarWorker | null;
  onClearInitialWorker?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function RojgarLedgerScreen({
  workers,
  entries,
  settings,
  financialAccounts = [],
  initialWorker,
  onClearInitialWorker,
  onRefresh,
  onShowToast,
}: RojgarLedgerScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();

  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [workerSearch, setWorkerSearch] = useState('');
  const [viewMode, setViewMode] = useState<'ledger' | 'monthSummary' | 'salaryRegister'>('ledger');
  const [summaryMonthKey, setSummaryMonthKey] = useState(() => formatRojgarMonthKey(new Date()));
  const [summarySearch, setSummarySearch] = useState('');
  const [summaryPage, setSummaryPage] = useState(1);
  const [registerFromMonth, setRegisterFromMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [registerToMonth, setRegisterToMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [registerSearch, setRegisterSearch] = useState('');
  const [registerPage, setRegisterPage] = useState(1);
  const [printingRegister, setPrintingRegister] = useState(false);
  const [printingSlip, setPrintingSlip] = useState<string | null>(null);
  const [bulkSlipOpen, setBulkSlipOpen] = useState(false);
  const [bulkSlipWorkerId, setBulkSlipWorkerId] = useState('all');
  const [bulkSlipFromMonth, setBulkSlipFromMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [bulkSlipToMonth, setBulkSlipToMonth] = useState(() => formatRojgarMonthKey(new Date()));
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [kindFilters, setKindFilters] = useState<string[]>([]);
  const [modeFilters, setModeFilters] = useState<string[]>([]);
  const [entrySearch, setEntrySearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalKind, setModalKind] = useState<null | 'PAYOUT' | 'ADVANCE' | 'BONUS' | 'DEDUCTION'>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(getTodayStr());
  const [txMode, setTxMode] = useState('Cash');
  const [txAccountId, setTxAccountId] = useState('');
  const [txRef, setTxRef] = useState('');
  const [txNote, setTxNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState<RojgarEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (initialWorker) {
      const wid = String(initialWorker.id || initialWorker._id || '');
      if (wid) setSelectedWorkerId(wid);
      onClearInitialWorker?.();
    } else if (!selectedWorkerId && workers.length > 0) {
      setSelectedWorkerId(String(workers[0].id || workers[0]._id || ''));
    }
  }, [initialWorker, workers, selectedWorkerId, onClearInitialWorker]);

  const selectedWorker = useMemo(
    () =>
      (workers || []).find((w) => String(w.id || w._id) === selectedWorkerId) ||
      workers[0] ||
      null,
    [workers, selectedWorkerId]
  );

  const workerEntries = useMemo(() => {
    if (!selectedWorker) return [];
    const wid = String(selectedWorker.id || selectedWorker._id);
    return (entries || []).filter((e) => String(e.workerId) === wid);
  }, [entries, selectedWorker]);

  const filteredPickerWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    if (!q) return workers || [];
    return (workers || []).filter(
      (w) =>
        (w.name || '').toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.roleTitle || '').toLowerCase().includes(q)
    );
  }, [workers, workerSearch]);

  const statement = useMemo(
    () =>
      computeWorkerLedgerStatement({
        worker: selectedWorker,
        entries: workerEntries,
        range,
        customStartDate,
        customEndDate,
        entryKindFilter: kindFilters,
      }),
    [selectedWorker, workerEntries, range, customStartDate, customEndDate, kindFilters]
  );

  const filteredStatementRows = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return statement.rows.filter((row) => {
      if (modeFilters.length > 0 && !matchesMultiFilter(modeFilters, row.paymentMode || '')) {
        return false;
      }
      if (!q) return true;
      return (
        (row.note || '').toLowerCase().includes(q) ||
        (row.referenceNumber || row.entryNumber || '').toLowerCase().includes(q) ||
        (row.paymentMode || '').toLowerCase().includes(q) ||
        (row.attendanceStatus || '').toLowerCase().includes(q)
      );
    });
  }, [statement.rows, modeFilters, entrySearch]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filteredStatementRows, page, 12),
    [filteredStatementRows, page]
  );

  const monthlySummary = useMemo(
    () =>
      computeRojgarPayrollSummary({
        workers,
        entries,
        monthKey: summaryMonthKey,
        range: 'month',
        search: summarySearch,
        statusFilter: 'ALL',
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
    () => paginate(summaryRows, summaryPage, 12),
    [summaryRows, summaryPage]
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
          net: 0,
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
      search: registerSearch,
    });
    return {
      monthKeys: registerMonthKeys,
      rows,
      summary: summarizeRojgarSalaryRegisterRows(rows),
    };
  }, [workers, entries, registerMonthKeys, registerSearch]);

  const registerWorkerCount = useMemo(
    () => new Set(salaryRegister.rows.map((row) => String(row.workerId))).size,
    [salaryRegister.rows]
  );

  const { slice: pagedRegisterRows, safePage: safeRegisterPage } = useMemo(
    () => paginate(salaryRegister.rows, registerPage, 12),
    [salaryRegister.rows, registerPage]
  );

  const registerTotals = salaryRegister.summary;

  const openModal = (kind: 'PAYOUT' | 'ADVANCE' | 'BONUS' | 'DEDUCTION') => {
    if (!selectedWorker) return;
    setModalKind(kind);
    const bal = Math.max(0, Number(selectedWorker.balance || 0));
    setTxAmount(kind === 'PAYOUT' && bal > 0 ? String(bal) : '');
    setTxDate(getTodayStr());
    setTxMode(
      ROJGAR_PAYMENT_MODES.includes(selectedWorker.salaryPaymentMode || '')
        ? selectedWorker.salaryPaymentMode!
        : 'Cash'
    );
    setTxAccountId(selectedWorker.salaryAccountId || '');
    setTxRef('');
    setTxNote('');
    setSyncToBooks(kind === 'PAYOUT' || kind === 'ADVANCE');
  };

  const handleSaveTx = async () => {
    if (!selectedWorker || !modalKind) return;
    const amt = Number(txAmount) || 0;
    if (amt <= 0) {
      onShowToast('error', t('Amount must be greater than 0.'));
      return;
    }
    const worker = selectedWorker;
    const wid = getEntityId(worker);
    if (!wid || isOptimisticRecord(worker)) {
      onShowToast('error', t('Could not save entry.'));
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
      syncToBooks: kind === 'PAYOUT' || kind === 'ADVANCE' ? syncToBooks : false,
    };
    const tempEntry: RojgarEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: worker.name,
      entryNumber: 'RJ-PENDING',
      dateKey: txDate,
      type: kind === 'BONUS' ? 'CREDIT' : 'DEBIT',
      createdAt: new Date().toISOString(),
    };

    setModalKind(null);
    setSaving(false);
    onShowToast('success', t('Ledger entry recorded successfully.'));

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
          delta: kind === 'BONUS' ? amt : -amt,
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

  const handleDeleteEntry = async () => {
    if (!deletingEntry) return;
    setDeleting(true);
    try {
      const id = deletingEntry.id || deletingEntry._id;
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/rojgar/entries/${id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Failed to delete entry.'));
        return;
      }
      setDeletingEntry(null);
      await onRefresh();
      onShowToast('success', t('Entry deleted and balance recalculated.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleWhatsAppShare = async () => {
    if (!selectedWorker) return;
    const msg = buildWhatsAppRojgarMessage(selectedWorker, statement.summary, settings);
    await openWhatsAppChat(selectedWorker.phone, msg);
  };

  const getSlipStore = () => ({
    name: settings?.storeName || '',
    address: settings?.address || '',
    phone: settings?.phone || '',
    gstin: settings?.gstin || '',
    logoUrl: settings?.logoUrl || '',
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
    authorisedSignatory: t('Authorised Signatory'),
  });

  const printSlips = async (rowsToPrint: typeof salaryRegister.rows, key: string) => {
    if (!rowsToPrint.length) return;
    setPrintingSlip(key);
    try {
      const html = buildRojgarSalarySlipHtml({
        rows: rowsToPrint,
        monthLabel: rowsToPrint[0]?.monthLabel || registerRangeLabel,
        store: getSlipStore(),
        labels: getSlipLabels(),
      });
      await Print.printAsync({ html });
    } catch {
      onShowToast('error', t('Printing failed on this device.'));
    } finally {
      setPrintingSlip(null);
    }
  };

  const openBulkSlips = () => {
    setBulkSlipWorkerId('all');
    setBulkSlipFromMonth(registerFromMonth);
    setBulkSlipToMonth(registerToMonth);
    setBulkSlipOpen(true);
  };

  const handlePrintBulkSlips = async () => {
    const monthKeys = enumerateRojgarMonthKeys(bulkSlipFromMonth, bulkSlipToMonth);
    const rows = collectRojgarSalarySlipRows({
      workers,
      entries,
      monthKeys,
      workerIds: bulkSlipWorkerId === 'all' ? [] : [bulkSlipWorkerId],
    });
    if (!rows.length) {
      onShowToast('error', t('No salary slips found for the selected range.'));
      return;
    }
    setBulkSlipOpen(false);
    await printSlips(rows, 'bulk');
  };

  const handlePrintRegister = async () => {
    setPrintingRegister(true);
    try {
      const html = buildRojgarSalaryRegisterHtml({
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
          hour: t('Hour'),
        },
      });
      await Print.printAsync({ html });
    } catch {
      onShowToast('error', t('Printing failed on this device.'));
    } finally {
      setPrintingRegister(false);
    }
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
      <HorizontalChips
        options={[
          { id: 'ledger', label: t('Worker Ledger') },
          { id: 'monthSummary', label: t('Month Summary') },
          { id: 'salaryRegister', label: t('Salary Register') },
        ]}
        selected={viewMode}
        onSelect={(id) =>
          setViewMode(
            id === 'monthSummary'
              ? 'monthSummary'
              : id === 'salaryRegister'
                ? 'salaryRegister'
                : 'ledger'
          )
        }
      />

      {viewMode === 'ledger' ? (
        <>
      {/* Worker Chips Picker */}
      <Card style={{ gap: 8 }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
          {t('Select Worker')}
        </Text>
        <LabeledInput
          value={workerSearch}
          onChangeText={setWorkerSearch}
          placeholder={t('Search worker name or role...')}
          leftIcon="search-outline"
        />
        {filteredPickerWorkers.length === 0 ? (
          <EmptyState icon="people-outline" title="No workers found" />
        ) : (
          <HorizontalChips
            options={filteredPickerWorkers.map((w) => ({
              id: String(w.id || w._id),
              label: w.name,
            }))}
            selected={selectedWorker ? String(selectedWorker.id || selectedWorker._id) : ''}
            onSelect={(id) => {
              setSelectedWorkerId(id);
              setPage(1);
            }}
          />
        )}
      </Card>

      {selectedWorker && (
        <>
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.text }}>{selectedWorker.name}</Text>
                <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                  {selectedWorker.roleTitle || 'Helper'} • ₹{formatIndianCurrency(selectedWorker.wageRate)}/
                  {selectedWorker.wageType === 'MONTHLY' ? t('Month') : t('Day')}
                </Text>
              </View>
              <ThemedButton
                title="WhatsApp Hisab"
                variant="emerald"
                icon="logo-whatsapp"
                compact
                onPress={handleWhatsAppShare}
              />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <ThemedButton
                title="Pay Salary / Rojgar"
                compact
                onPress={() => openModal('PAYOUT')}
              />
              <ThemedButton
                title="Give Upad / Advance"
                variant="danger"
                compact
                onPress={() => openModal('ADVANCE')}
              />
              <ThemedButton
                title="+ Bonus / Extra"
                variant="emerald"
                compact
                onPress={() => openModal('BONUS')}
              />
              <ThemedButton
                title="- Deduction"
                variant="amber"
                compact
                onPress={() => openModal('DEDUCTION')}
              />
            </View>

            <View style={styles.kpiRow}>
              <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
                <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Earned (+)')}</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.emeraldText }}>
                  ₹{formatIndianCurrency(statement.summary.totalCreditEarned)}
                </Text>
              </View>
              <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
                <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Paid & Upad (-)')}</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.roseText }}>
                  ₹{formatIndianCurrency(statement.summary.totalDebitPaid)}
                </Text>
              </View>
              <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
                <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Closing Balance')}</Text>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '900',
                    color:
                      statement.summary.closingBalance > 0.01
                        ? tokens.emeraldText
                        : statement.summary.closingBalance < -0.01
                          ? tokens.roseText
                          : tokens.text,
                  }}
                >
                  ₹{formatIndianCurrency(statement.summary.closingBalance)}
                </Text>
              </View>
            </View>
          </Card>

          <Card style={{ gap: 8 }}>
            <DateRangeFilterBar
              range={range}
              onRangeChange={(id) => {
                setRange(id);
                setPage(1);
              }}
              customStartDate={customStartDate}
              onCustomStartChange={(d) => {
                setCustomStartDate(d);
                setPage(1);
              }}
              customEndDate={customEndDate}
              onCustomEndChange={(d) => {
                setCustomEndDate(d);
                setPage(1);
              }}
              presets={[
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: '7days', label: '7 Days' },
                { id: 'this_month', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
                { id: 'custom', label: 'Custom' },
              ]}
            />
            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Entries') },
                { id: 'ATTENDANCE', label: t('Attendance') },
                { id: 'PAYOUT', label: t('Payouts') },
                { id: 'ADVANCE', label: t('Upad / Advance') },
                { id: 'BONUS', label: t('Bonus') },
                { id: 'DEDUCTION', label: t('Deductions') },
              ]}
              selectedValues={kindFilters}
              onSelectValues={(ids) => {
                setKindFilters(ids);
                setPage(1);
              }}
            />
            <MultiSelectFilterField
              label={t('Payment Mode')}
              allLabel={t('All Modes')}
              selected={modeFilters}
              onChange={(ids) => {
                setModeFilters(ids);
                setPage(1);
              }}
              options={ROJGAR_PAYMENT_MODES.map((m) => ({ id: m, label: t(m) }))}
            />
            <LabeledInput
              value={entrySearch}
              onChangeText={(v) => {
                setEntrySearch(v);
                setPage(1);
              }}
              placeholder={t('Search entry ref, note...')}
              leftIcon="search-outline"
            />

            {pagedRows.length === 0 ? (
              <EmptyState icon="book-outline" title="No ledger entries found for the selected filter." />
            ) : (
              <View style={{ gap: 8 }}>
                {pagedRows.map((row) => (
                  <View
                    key={row.id}
                    style={[
                      styles.entryRow,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                        <Badge
                          label={row.entryKind}
                          tone={
                            row.entryKind === 'PAYOUT'
                              ? 'emerald'
                              : row.entryKind === 'ADVANCE'
                                ? 'rose'
                                : row.entryKind === 'ATTENDANCE'
                                  ? 'blue'
                                  : 'neutral'
                          }
                        />
                        <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                          {formatDisplayDate(row.date || row.createdAt)}
                        </Text>
                        {row.linkedExpenseNumber ? (
                          <Badge label={row.linkedExpenseNumber} tone="amber" />
                        ) : null}
                      </View>
                      <Text
                        style={{
                          fontSize: 13.5,
                          fontWeight: '800',
                          color: row.type === 'CREDIT' ? tokens.emeraldText : tokens.roseText,
                        }}
                      >
                        {row.type === 'CREDIT' ? '+' : '-'}₹{formatIndianCurrency(row.amount)}
                      </Text>
                    </View>
                    <View style={[styles.rowBetween, { marginTop: 4 }]}>
                      <Text style={{ fontSize: 11.5, color: tokens.textSecondary, flex: 1 }}>
                        {[row.attendanceStatus, row.paymentMode, row.accountName, row.note]
                          .filter(Boolean)
                          .join(' • ') || '—'}
                      </Text>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textMuted }}>
                        {t('Balance')}: ₹{formatIndianCurrency(row.runningBalance)}
                      </Text>
                    </View>
                    {row.entryKind !== 'OPENING' && (
                      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 }}>
                        <ThemedButton
                          title="Delete"
                          variant="danger"
                          compact
                          onPress={() => setDeletingEntry(row)}
                        />
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}

            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label="entries"
            />
          </Card>
        </>
      )}
        </>
      ) : viewMode === 'monthSummary' ? (
        <>
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.text }}>
                  {t('Month Summary')}
                </Text>
                <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                  {t('Monthly salary summary by worker')} • {formatMonthLabel(summaryMonthKey)}
                </Text>
              </View>
              <Badge label={`${summaryTotals.workers}`} tone="blue" />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <ThemedButton
                title="This Month"
                variant="secondary"
                compact
                onPress={() => {
                  setSummaryMonthKey(formatRojgarMonthKey(new Date()));
                  setSummaryPage(1);
                }}
              />
              <ThemedButton
                title="Last Month"
                variant="secondary"
                compact
                onPress={() => {
                  setSummaryMonthKey(shiftMonthKey(summaryMonthKey, -1));
                  setSummaryPage(1);
                }}
              />
              <ThemedButton
                title="Next Month"
                variant="secondary"
                compact
                onPress={() => {
                  setSummaryMonthKey(shiftMonthKey(summaryMonthKey, 1));
                  setSummaryPage(1);
                }}
              />
            </View>

            <DatePickerField
              label="Select Month"
              value={`${summaryMonthKey}-01`}
              onChange={(d) => {
                const next = d || `${formatRojgarMonthKey(new Date())}-01`;
                setSummaryMonthKey(next.slice(0, 7));
                setSummaryPage(1);
              }}
            />

            <LabeledInput
              value={summarySearch}
              onChangeText={(val) => {
                setSummarySearch(val);
                setSummaryPage(1);
              }}
              placeholder={t('Search worker, role or phone...')}
              leftIcon="search-outline"
            />
          </Card>

          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Total Attendance')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.blueText }}>
                {Number(summaryTotals.effectiveDays.toFixed(1))} {t('Days')}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Month Salary')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.emeraldText }}>
                ₹{formatIndianCurrency(summaryTotals.monthSalary)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Net Salary')}</Text>
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '900',
                  color: summaryTotals.net < 0 ? tokens.roseText : tokens.emeraldText,
                }}
              >
                ₹{formatIndianCurrency(summaryTotals.net)}
              </Text>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Upad')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.roseText }}>
                ₹{formatIndianCurrency(summaryTotals.advance)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Bonus')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.purpleText }}>
                ₹{formatIndianCurrency(summaryTotals.bonus)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Deductions')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.amberText }}>
                ₹{formatIndianCurrency(summaryTotals.deductions)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Paid')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(summaryTotals.paid)}
              </Text>
            </View>
          </View>

          <Card style={{ gap: 10 }}>
            {pagedSummaryRows.length === 0 ? (
              <EmptyState
                icon="people-outline"
                title="No workers found for the selected month."
              />
            ) : (
              pagedSummaryRows.map((row) => (
                <View
                  key={row.workerId}
                  style={[
                    styles.entryRow,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontWeight: '800', fontSize: 14, color: tokens.text }}>
                        {row.name}
                      </Text>
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {row.employeeCode || '—'} • {row.roleTitle} • ₹
                        {formatIndianCurrency(row.wageRate)}/
                        {row.wageType === 'MONTHLY'
                          ? t('Month')
                          : row.wageType === 'HOURLY'
                            ? t('Hour')
                            : t('Day')}
                      </Text>
                    </View>
                    <Badge
                      label={`₹${formatIndianCurrency(row.periodNet)}`}
                      tone={row.periodNet < 0 ? 'rose' : 'emerald'}
                    />
                  </View>

                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginTop: 8,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                      {t('Total Attendance')}:{' '}
                      <Text style={{ fontWeight: '700', color: tokens.text }}>
                        {Number(row.effectiveDays.toFixed(1))}
                      </Text>{' '}
                      ({row.presentDays}P • {row.halfDays}H • {row.absentDays}A
                      {row.leaveDays ? ` • ${row.leaveDays}L` : ''})
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>
                      {t('Month Salary')}: ₹{formatIndianCurrency(row.wageEarned + row.overtimeEarned)}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                    <Text style={{ fontSize: 11, color: tokens.roseText }}>
                      {t('Upad')}: ₹{formatIndianCurrency(row.advanceTaken)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.purpleText }}>
                      {t('Bonus')}: ₹{formatIndianCurrency(row.bonusEarned)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.amberText }}>
                      {t('Deductions')}: ₹{formatIndianCurrency(row.deductions)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                      {t('Paid')}: ₹{formatIndianCurrency(row.payoutDone)}
                    </Text>
                  </View>
                </View>
              ))
            )}

            <View
              style={[
                styles.rowBetween,
                {
                  borderTopWidth: 1,
                  borderTopColor: tokens.border,
                  paddingTop: 10,
                  flexWrap: 'wrap',
                  gap: 6,
                },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                {t('Total')} ({summaryTotals.workers})
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.emeraldText }}>
                {t('Net Salary')}: ₹{formatIndianCurrency(summaryTotals.net)}
              </Text>
            </View>
            <Text style={{ fontSize: 10, color: tokens.textMuted }}>
              {t('Net Salary = Month Salary + Bonus - Upad - Deduction - Paid')}
            </Text>

            <PaginationBar
              currentPage={safeSummaryPage}
              totalItems={summaryRows.length}
              pageSize={12}
              onPageChange={setSummaryPage}
              label="workers"
            />
          </Card>
        </>
      ) : (
        <>
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.text }}>
                  {t('Monthly Salary Register')}
                </Text>
                <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                  {t('Salary Register')} • {registerRangeLabel}
                </Text>
              </View>
              <Badge label={`${registerWorkerCount}`} tone="blue" />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <ThemedButton
                title="This Month"
                variant="secondary"
                compact
                onPress={() => {
                  const current = formatRojgarMonthKey(new Date());
                  setRegisterFromMonth(current);
                  setRegisterToMonth(current);
                  setRegisterPage(1);
                }}
              />
              <ThemedButton
                title="Last Month"
                variant="secondary"
                compact
                onPress={() => {
                  setRegisterFromMonth(shiftMonthKey(registerFromMonth, -1));
                  setRegisterToMonth(shiftMonthKey(registerToMonth, -1));
                  setRegisterPage(1);
                }}
              />
              <ThemedButton
                title="Next Month"
                variant="secondary"
                compact
                onPress={() => {
                  setRegisterFromMonth(shiftMonthKey(registerFromMonth, 1));
                  setRegisterToMonth(shiftMonthKey(registerToMonth, 1));
                  setRegisterPage(1);
                }}
              />
            </View>

            <DatePickerField
              label={t('From Month')}
              value={`${registerFromMonth}-01`}
              onChange={(d) => {
                const next = (d || `${registerFromMonth}-01`).slice(0, 7);
                setRegisterFromMonth(next);
                if (next > registerToMonth) setRegisterToMonth(next);
                setRegisterPage(1);
              }}
            />
            <DatePickerField
              label={t('To Month')}
              value={`${registerToMonth}-01`}
              onChange={(d) => {
                const next = (d || `${registerFromMonth}-01`).slice(0, 7);
                setRegisterToMonth(next);
                if (next < registerFromMonth) setRegisterFromMonth(next);
                setRegisterPage(1);
              }}
            />

            <LabeledInput
              value={registerSearch}
              onChangeText={(val) => {
                setRegisterSearch(val);
                setRegisterPage(1);
              }}
              placeholder={t('Search worker, role or phone...')}
              leftIcon="search-outline"
            />

            <ThemedButton
              title="Print Register"
              icon="print-outline"
              variant="emerald"
              loading={printingRegister}
              onPress={handlePrintRegister}
            />

            <ThemedButton
              title="Print Slips"
              icon="print-outline"
              variant="secondary"
              disabled={!salaryRegister.rows.length}
              loading={printingSlip === 'all'}
              onPress={() => printSlips(salaryRegister.rows, 'all')}
            />

            <ThemedButton
              title="Bulk Slips"
              icon="people-outline"
              variant="secondary"
              onPress={() => (bulkSlipOpen ? setBulkSlipOpen(false) : openBulkSlips())}
            />
          </Card>

          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Gross Salary')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.emeraldText }}>
                ₹{formatIndianCurrency(registerTotals.totalGross)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Deductions')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.amberText }}>
                ₹{formatIndianCurrency(registerTotals.totalAllDeductions)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Net Salary')}</Text>
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '900',
                  color: registerTotals.totalNet < 0 ? tokens.roseText : tokens.emeraldText,
                }}
              >
                ₹{formatIndianCurrency(registerTotals.totalNet)}
              </Text>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('PF')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(registerTotals.totalPf)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('TDS')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(registerTotals.totalTds)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('ESIC')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(registerTotals.totalEsic)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('PT')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(registerTotals.totalPt)}
              </Text>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Allowance')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.blueText }}>
                ₹{formatIndianCurrency(registerTotals.totalAllowance)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Deduction')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.amberText }}>
                ₹{formatIndianCurrency(registerTotals.totalDeduction)}
              </Text>
            </View>
            <View style={[styles.kpiCell, { backgroundColor: tokens.cardSecondary }]}>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Bonus')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.purpleText }}>
                ₹{formatIndianCurrency(registerTotals.totalBonus)}
              </Text>
            </View>
          </View>

          <Card style={{ gap: 10 }}>
            {pagedRegisterRows.length === 0 ? (
              <EmptyState
                icon="document-text-outline"
                title="No salary register rows for the selected month."
              />
            ) : (
              pagedRegisterRows.map((row) => (
                <View
                  key={`${row.workerId}-${row.monthKey || ''}`}
                  style={[
                    styles.entryRow,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontWeight: '800', fontSize: 14, color: tokens.text }}>
                        {row.name}
                      </Text>
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {row.monthLabel || registerRangeLabel} • {row.employeeCode || '—'} •{' '}
                        {row.roleTitle} • ₹{formatIndianCurrency(row.wageRate)}/
                        {row.wageType === 'MONTHLY'
                          ? t('Month')
                          : row.wageType === 'HOURLY'
                            ? t('Hour')
                            : t('Day')}
                      </Text>
                    </View>
                    <Badge
                      label={`₹${formatIndianCurrency(row.netSalary)}`}
                      tone={row.netSalary < 0 ? 'rose' : 'emerald'}
                    />
                  </View>

                  <Text style={{ fontSize: 11, color: tokens.textSecondary, marginTop: 8 }}>
                    {t('P Attendance')}:{' '}
                    <Text style={{ fontWeight: '700', color: tokens.text }}>{row.presentDays}</Text>
                    {(row.halfDays || row.absentDays || row.leaveDays) && (
                      <Text style={{ color: tokens.textMuted }}>
                        {' '}({row.halfDays}H • {row.absentDays}A
                        {row.leaveDays ? ` • ${row.leaveDays}L` : ''})
                      </Text>
                    )}
                  </Text>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>
                      {t('Gross Salary')}: ₹{formatIndianCurrency(row.grossSalary)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.text }}>
                      {t('PF')}: ₹{formatIndianCurrency(row.pf)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.text }}>
                      {t('TDS')}: ₹{formatIndianCurrency(row.tds)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.text }}>
                      {t('ESIC')}: ₹{formatIndianCurrency(row.esic)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.text }}>
                      {t('PT')}: ₹{formatIndianCurrency(row.pt)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.blueText }}>
                      {t('Allowance')}: ₹{formatIndianCurrency(row.allowance)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.amberText }}>
                      {t('Deduction')}: ₹{formatIndianCurrency(row.deduction)}
                      {row.loan > 0 ? ` (${t('Loan')}: ₹${formatIndianCurrency(row.loan)})` : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.amberText }}>
                      {t('Upad')}: ₹{formatIndianCurrency(row.advance)}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.purpleText }}>
                      {t('Bonus')}: ₹{formatIndianCurrency(row.bonus)}
                    </Text>
                  </View>

                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: tokens.border,
                      marginTop: 8,
                      paddingTop: 6,
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {t('Sign')}: ______________________________
                    </Text>
                    <ThemedButton
                      title="Print Slip"
                      icon="print-outline"
                      variant="secondary"
                      compact
                      loading={printingSlip === row.workerId}
                      onPress={() => printSlips([row], row.workerId)}
                    />
                  </View>
                </View>
              ))
            )}

            <View
              style={[
                styles.rowBetween,
                {
                  borderTopWidth: 1,
                  borderTopColor: tokens.border,
                  paddingTop: 10,
                  flexWrap: 'wrap',
                  gap: 6,
                },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                {t('Total')} ({registerTotals.workerCount})
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.emeraldText }}>
                {t('Net Salary')}: ₹{formatIndianCurrency(registerTotals.totalNet)}
              </Text>
            </View>
            <Text style={{ fontSize: 10, color: tokens.textMuted }}>
              {t('Net Salary = Gross Salary + Allowance + Bonus - PF - TDS - ESIC - PT - Deduction - Upad')}
            </Text>
            <Text style={{ fontSize: 10, color: tokens.textMuted }}>
              {t('Statutory deductions are calculated on gross salary.')}
            </Text>
            <Text style={{ fontSize: 10, color: tokens.textMuted }}>
              {t('Allowance includes overtime earnings.')}
            </Text>

            <PaginationBar
              currentPage={safeRegisterPage}
              totalItems={salaryRegister.rows.length}
              pageSize={12}
              onPageChange={setRegisterPage}
              label="workers"
            />
          </Card>
        </>
      )}

      <Modal
        visible={bulkSlipOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setBulkSlipOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title="Bulk Salary Slips" onClose={() => setBulkSlipOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textSecondary }}>
                {t('Employee')}
              </Text>
              <HorizontalChips
                options={[
                  { id: 'all', label: t('All Employees') },
                  ...workers.map((worker) => ({
                    id: String(worker.id || (worker as { _id?: string })._id || ''),
                    label: worker.name,
                  })),
                ]}
                selected={bulkSlipWorkerId}
                onSelect={setBulkSlipWorkerId}
              />

              <DatePickerField
                label={t('From Month')}
                value={`${bulkSlipFromMonth}-01`}
                onChange={(next) => setBulkSlipFromMonth((next || `${bulkSlipFromMonth}-01`).slice(0, 7))}
              />
              <DatePickerField
                label={t('To Month')}
                value={`${bulkSlipToMonth}-01`}
                onChange={(next) => setBulkSlipToMonth((next || `${bulkSlipToMonth}-01`).slice(0, 7))}
              />

              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                {t('Select all employees or one employee, then choose a single month or a month range.')}
              </Text>

              <ThemedButton
                title="Generate Salary Slips"
                icon="print-outline"
                loading={printingSlip === 'bulk'}
                onPress={handlePrintBulkSlips}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <Modal
        visible={Boolean(modalKind)}
        transparent
        animationType="slide"
        onRequestClose={() => setModalKind(null)}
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
              title={
                modalKind === 'PAYOUT'
                  ? 'Pay Salary / Rojgar'
                  : modalKind === 'ADVANCE'
                    ? 'Give Upad / Advance'
                    : modalKind === 'BONUS'
                      ? 'Add Bonus / Extra'
                      : 'Add Deduction'
              }
              onClose={() => setModalKind(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label="Amount (₹)"
                required
                keyboardType="numeric"
                value={txAmount}
                onChangeText={setTxAmount}
              />
              <DatePickerField
                label="Date"
                value={txDate}
                onChange={(d) => setTxDate(d || getTodayStr())}
              />
              {(modalKind === 'PAYOUT' || modalKind === 'ADVANCE') && (
                <>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                    {t('Payment Mode')}
                  </Text>
                  <HorizontalChips
                    options={ROJGAR_PAYMENT_MODES.map((m) => ({ id: m, label: m }))}
                    selected={txMode}
                    onSelect={setTxMode}
                  />
                  <PaymentAccountSelector
                    financialAccounts={financialAccounts}
                    paymentMode={txMode}
                    accountId={txAccountId}
                    onChangeAccountId={setTxAccountId}
                  />
                  <LabeledInput label="Reference / UTR" value={txRef} onChangeText={setTxRef} />
                </>
              )}
              <LabeledInput label="Note" value={txNote} onChangeText={setTxNote} />
              {(modalKind === 'PAYOUT' || modalKind === 'ADVANCE') && (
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
              )}
              <ThemedButton
                title="Save Entry"
                variant="emerald"
                loading={saving}
                onPress={handleSaveTx}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingEntry)}
        title="Delete Entry?"
        message="Delete this entry? Linked expense record (if synced) will also be removed."
        confirmLabel="Delete"
        loading={deleting}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={handleDeleteEntry}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingVertical: 14, gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kpiRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  kpiCell: { flex: 1, minWidth: 100, borderRadius: 10, padding: 10 },
  entryRow: { borderRadius: 10, borderWidth: 1, padding: 10 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.48)', justifyContent: 'center', padding: 14 },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '92%' },
});
