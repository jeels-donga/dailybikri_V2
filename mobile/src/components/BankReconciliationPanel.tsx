import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import * as XLSX from 'xlsx';
import { LuArrowRight } from 'react-icons/lu';
import { ReactIcon } from './ReactIcon';
import { BankSettlement, Invoice, SettlementStats } from '../types';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../services/api';
import { formatDisplayDateIN, sanitizeCustomerName } from '../utils/invoiceAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import {
  Badge,
  Card,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  ResponsiveGrid,
  ThemedButton,
} from './UIPrimitives';
import { useResponsive } from '../utils/responsive';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonCardList } from './Skeleton';

const BANK_STATEMENT_TEMPLATE_HEADERS = [
  'Txn Date',
  'UTR / Ref No',
  'Narration',
  'Payer Name',
  'UPI ID',
  'Credit Amount',
];

const readUriBytesViaBlob = (uri: string): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => {
      if (xhr.status !== 200 && xhr.status !== 0) {
        reject(new Error(`Unable to read file (HTTP ${xhr.status}).`));
        return;
      }
      const blob = xhr.response as Blob | null;
      if (!blob) {
        reject(new Error('Selected file returned empty data.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
        } else {
          reject(new Error('Unable to decode file bytes.'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Failed to read file bytes.'));
      reader.readAsArrayBuffer(blob);
    };
    xhr.onerror = () => reject(new Error('Unable to read selected file from device.'));
    xhr.responseType = 'blob';
    xhr.open('GET', uri, true);
    xhr.send(null);
  });

export interface BankReconciliationPanelProps {
  invoices: Invoice[];
  onRefreshInvoices: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function BankReconciliationPanel({
  invoices,
  onRefreshInvoices,
  onShowToast,
}: BankReconciliationPanelProps) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [settlements, setSettlements] = useState<BankSettlement[]>([]);
  const [stats, setStats] = useState<SettlementStats>({
    total: 0,
    reconciledCount: 0,
    suggestedCount: 0,
    unmatchedCount: 0,
    ignoredCount: 0,
    reconciledAmount: 0,
    unmatchedAmount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [rescoring, setRescoring] = useState(false);
  const [autoApply, setAutoApply] = useState(true);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [sourceFilters, setSourceFilters] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual Entry Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [txnDate, setTxnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [utr, setUtr] = useState('');
  const [payerName, setPayerName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');

  // Link Invoice Modal
  const [linkingItem, setLinkingItem] = useState<BankSettlement | null>(null);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadSettlements = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        settlements?: BankSettlement[];
        stats?: SettlementStats;
      }>('/api/reconciliation/settlements', 'settlements', { silent: true });
      if (res.ok && data.success) {
        setSettlements(data.settlements || []);
        if (data.stats) setStats(data.stats);
      }
    } catch {
      onShowToast('error', t('Failed to load bank settlements.'));
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    loadSettlements();
  }, [loadSettlements]);

  const openInvoices = useMemo(
    () => invoices.filter((i) => (Number(i.dueAmount) || 0) > 0.01),
    [invoices]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return settlements.filter((s) => {
      if (!matchesMultiFilter(statusFilters, s.status)) return false;
      if (!matchesMultiFilter(sourceFilters, s.source || 'csv')) return false;
      if (!isDateInFilterRange(s.txnDate || s.reconciledAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (s.utr || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        (s.payerName || '').toLowerCase().includes(q) ||
        (s.matchedInvoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [settlements, statusFilters, sourceFilters, dateRange, customStartDate, customEndDate, searchQuery]);

  const handleImportRows = async (rows: Array<Record<string, unknown>>, source = 'csv') => {
    if (!rows.length) {
      onShowToast('error', t('No rows found in statement.'));
      return;
    }
    setImporting(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        importedCount?: number;
        autoReconciledCount?: number;
        suggestedCount?: number;
        duplicateCount?: number;
        message?: string;
      }>('/api/reconciliation/import', {
        method: 'POST',
        body: JSON.stringify({ rows, autoApply, source }),
      });
      if (res.ok && data.success) {
        onShowToast(
          'success',
          t('Imported {{imported}} ({{matched}} auto-matched, {{suggested}} suggested).', {
            imported: data.importedCount || 0,
            matched: data.autoReconciledCount || 0,
            suggested: data.suggestedCount || 0,
          })
        );
        await loadSettlements();
        if ((data.autoReconciledCount || 0) > 0) {
          await onRefreshInvoices();
        }
      } else {
        onShowToast('error', data.message || t('Statement import failed.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Statement import failed.'));
    } finally {
      setImporting(false);
    }
  };

  const handlePickStatement = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      let bytes: Uint8Array;
      if (asset.file) {
        bytes = new Uint8Array(await asset.file.arrayBuffer());
      } else {
        bytes = await readUriBytesViaBlob(asset.uri);
      }
      const wb = XLSX.read(bytes, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      const ext = (asset.name || '').toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
      await handleImportRows(rows, ext);
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Could not parse file.'));
    }
  };

  const handleDownloadSample = async () => {
    const ws = XLSX.utils.aoa_to_sheet([BANK_STATEMENT_TEMPLATE_HEADERS]);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const fname = 'bank-settlement-template.csv';
    if (Platform.OS === 'web') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast('success', t('Sample CSV downloaded.'));
      return;
    }
    const file = new File(Paths.cache, fname);
    await file.write(csv);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: fname });
    } else {
      onShowToast('info', t('Saved sample to {{uri}}', { uri: file.uri }));
    }
  };

  const handleAddManual = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid settlement amount.'));
      return;
    }

    const rowPayload = {
      'Txn Date': txnDate,
      UTR: utr.trim(),
      'Payer Name': payerName.trim(),
      'UPI ID': upiId.trim(),
      Narration: description.trim() || t('Payment from {{name}}', { name: payerName.trim() || t('Customer') }),
      'Credit Amount': amt,
    };
    const src = upiId.trim() ? 'upi' : 'manual';
    const tempSettlement: BankSettlement = {
      id: createOptimisticId('bankset'),
      txnDate,
      utr: utr.trim(),
      payerName: payerName.trim(),
      upiId: upiId.trim(),
      description: rowPayload.Narration,
      amount: amt,
      source: src,
      status: 'UNMATCHED',
      matchConfidence: 0,
      matchReasons: [],
    };

    setManualOpen(false);
    setUtr('');
    setPayerName('');
    setUpiId('');
    setDescription('');
    setAmount('');
    onShowToast('success', t('Imported'));

    void runOptimisticLocal<BankSettlement>({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'create',
          tempItem: tempSettlement,
        },
      ],
      request: async () =>
        apiFetch<{
          success?: boolean;
          autoReconciledCount?: number;
          message?: string;
        }>('/api/reconciliation/import', {
          method: 'POST',
          silent: true,
          body: JSON.stringify({ rows: [rowPayload], autoApply, source: src }),
        }),
      errorMessage: t('Statement import failed.'),
      silentGlobalError: true,
      onCommit: async (data) => {
        await loadSettlements({ silent: true });
        if ((data?.autoReconciledCount || 0) > 0) await onRefreshInvoices();
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Statement import failed.'));
      },
    });
  };

  const handleRescore = async () => {
    setRescoring(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        checked?: number;
        reconciledCount?: number;
        updatedSuggestions?: number;
        message?: string;
      }>('/api/reconciliation/auto-match', {
        method: 'POST',
        body: JSON.stringify({ autoApply }),
      });
      if (res.ok && data.success) {
        onShowToast(
          'success',
          t('Scanned {{checked}}: {{matched}} matched, {{suggested}} suggested.', {
            checked: data.checked || 0,
            matched: data.reconciledCount || 0,
            suggested: data.updatedSuggestions || 0,
          })
        );
        await loadSettlements();
        if ((data.reconciledCount || 0) > 0) await onRefreshInvoices();
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Auto-match failed.'));
    } finally {
      setRescoring(false);
    }
  };

  const handleMatchInvoice = async (settlementId: string, invoiceId: string) => {
    const targetItem = settlements.find((s) => getEntityId(s) === settlementId);
    if (!targetItem || isOptimisticRecord(targetItem)) {
      onShowToast('error', t('Could not reconcile.'));
      return;
    }
    const matchedInv = openInvoices.find((inv) => getEntityId(inv) === invoiceId);
    setLinkingItem(null);
    setBusyId('');
    onShowToast('success', t('Reconciled to invoice.'));

    void runOptimisticLocal<BankSettlement>({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'update',
          targetId: settlementId,
          patch: {
            status: 'RECONCILED',
            matchedInvoiceId: invoiceId,
            matchedInvoiceNumber: matchedInv?.invoiceNumber || targetItem.matchedInvoiceNumber || '',
            reconciledAt: new Date().toISOString(),
          },
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/reconciliation/settlements/${settlementId}/match`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ invoiceId }),
          }
        ),
      errorMessage: t('Could not reconcile.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSettlements({ silent: true });
        await onRefreshInvoices();
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Match failed.'));
      },
    });
  };

  const handleIgnoreToggle = async (s: BankSettlement) => {
    const sid = getEntityId(s);
    if (!sid || isOptimisticRecord(s)) return;
    const reopen = s.status === 'IGNORED';
    const nextStatus = reopen ? (s.candidates?.length ? 'SUGGESTED' : 'UNMATCHED') : 'IGNORED';

    void runOptimisticLocal<BankSettlement>({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'update',
          targetId: sid,
          patch: { status: nextStatus },
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/reconciliation/settlements/${sid}/ignore`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ reopen }),
          }
        ),
      errorMessage: t('Failed to update settlement.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSettlements({ silent: true });
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Failed to update settlement.'));
      },
    });
  };

  const filteredModalInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return openInvoices.filter((inv) => {
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.customer?.name || '').toLowerCase().includes(q)
      );
    });
  }, [openInvoices, invoiceSearch]);

  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { color: tokens.text }]}>{t('Bank / UPI Auto-Reconcile')}</Text>
            <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
              {t('Import CSV/Excel bank or UPI payouts to match against open invoices')}
            </Text>
          </View>
          <Switch value={autoApply} onValueChange={setAutoApply} />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <ThemedButton
            title={importing ? t('Importing...') : t('Upload CSV/XLSX')}
            icon="cloud-upload-outline"
            compact
            loading={importing}
            onPress={handlePickStatement}
          />
          <ThemedButton
            title={t('Add Entry')}
            variant="secondary"
            icon="add-outline"
            compact
            onPress={() => setManualOpen(true)}
          />
          <ThemedButton
            title={t('Re-Scan')}
            variant="secondary"
            icon="refresh-outline"
            compact
            loading={rescoring}
            onPress={handleRescore}
          />
          <ThemedButton
            title={t('Sample')}
            variant="secondary"
            icon="download-outline"
            compact
            onPress={handleDownloadSample}
          />
        </View>
      </Card>

      <View style={styles.kpiRow}>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Reconciled')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
            ₹{Number(stats.reconciledAmount || 0).toLocaleString('en-IN')}
          </Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{stats.reconciledCount} matched</Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Pending / Suggested')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
            ₹{Number(stats.unmatchedAmount || 0).toLocaleString('en-IN')}
          </Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
            {t('{{suggested}} suggested • {{open}} open', {
              suggested: stats.suggestedCount,
              open: stats.unmatchedCount,
            })}
          </Text>
        </Card>
      </View>

      <HorizontalChips
        multiple
        allId="all"
        options={[
          { id: 'all', label: t('All ({{count}})', { count: stats.total }) },
          { id: 'SUGGESTED', label: t('Suggested ({{count}})', { count: stats.suggestedCount }) },
          { id: 'UNMATCHED', label: t('Unmatched ({{count}})', { count: stats.unmatchedCount }) },
          { id: 'RECONCILED', label: t('Reconciled ({{count}})', { count: stats.reconciledCount }) },
          { id: 'IGNORED', label: t('Ignored ({{count}})', { count: stats.ignoredCount }) },
        ]}
        selectedValues={statusFilters}
        onSelectValues={setStatusFilters}
      />

      <DateRangeFilterBar
        range={dateRange}
        onRangeChange={setDateRange}
        customStartDate={customStartDate}
        onCustomStartChange={setCustomStartDate}
        customEndDate={customEndDate}
        onCustomEndChange={setCustomEndDate}
        presets={SHORT_DATE_RANGE_PRESETS}
      />

      <MultiSelectFilterField
        label={t('Source')}
        allLabel={t('All Sources')}
        selected={sourceFilters}
        onChange={setSourceFilters}
        options={[
          { id: 'csv', label: 'CSV' },
          { id: 'xlsx', label: 'Excel' },
          { id: 'upi', label: 'UPI' },
          { id: 'razorpay', label: 'Razorpay' },
          { id: 'manual', label: t('Manual') },
        ]}
      />

      <LabeledInput
        value={searchQuery}
        onChangeText={setSearchQuery}
        leftIcon="search-outline"
        placeholder={t('Search UTR, narration or invoice #...')}
      />

      {loading && filtered.length === 0 ? (
        <SkeletonCardList count={4} columns={r.colsFor(1, 2, 2, 3)} />
      ) : !loading && filtered.length === 0 ? (
        <EmptyState
          icon="document-attach-outline"
          title={t('No settlement entries')}
          subtitle={t('Upload a bank/UPI CSV or add a payout manually to match invoices')}
        />
      ) : (
        <ResponsiveGrid columns={r.colsFor(1, 2, 2, 3)} gap={10}>
        {filtered.map((s) => {
          const sid = s.id || s._id || '';
          const topCand = s.candidates?.[0];
          const targetInvId = s.matchedInvoiceId || topCand?.invoiceId;
          const targetInvNo = s.matchedInvoiceNumber || topCand?.invoiceNumber;

          return (
            <Card key={sid} style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.text }}>
                    ₹{Number(s.amount || 0).toLocaleString('en-IN')}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                    {t('{{date}} • Ref: {{ref}}', { date: formatDisplayDateIN(s.txnDate), ref: s.utr || '-' })}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
                  {s.matchConfidence > 0 && s.status !== 'IGNORED' ? (
                    <Badge label={`${s.matchConfidence}%`} tone="blue" />
                  ) : null}
                  <Badge
                    label={t(s.status)}
                    tone={
                      s.status === 'RECONCILED'
                        ? 'emerald'
                        : s.status === 'SUGGESTED'
                        ? 'amber'
                        : s.status === 'IGNORED'
                        ? 'neutral'
                        : 'rose'
                    }
                  />
                </View>
              </View>

              <Text style={{ fontSize: 12.5, color: tokens.text }}>{s.description}</Text>
              {s.matchReasons?.length ? (
                <Text style={{ fontSize: 11, color: tokens.emeraldText }}>
                  {s.matchReasons.join(' • ')}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
                {s.status === 'RECONCILED' ? (
                  <Badge label={t('Matched: {{invoice}}', { invoice: s.matchedInvoiceNumber })} tone="emerald" />
                ) : (
                  <>
                    {s.status === 'SUGGESTED' && targetInvId ? (
                      <ThemedButton
                        title={t('Approve {{invoice}}', { invoice: targetInvNo })}
                        variant="emerald"
                        compact
                        loading={busyId === sid}
                        onPress={() => handleMatchInvoice(sid, targetInvId)}
                      />
                    ) : null}
                    {s.status !== 'IGNORED' ? (
                      <ThemedButton
                        title={t('Link Invoice')}
                        variant="secondary"
                        compact
                        onPress={() => {
                          setLinkingItem(s);
                          setInvoiceSearch('');
                        }}
                      />
                    ) : null}
                    <ThemedButton
                      title={s.status === 'IGNORED' ? t('Reopen') : t('Ignore')}
                      variant="secondary"
                      compact
                      onPress={() => handleIgnoreToggle(s)}
                    />
                  </>
                )}
              </View>
            </Card>
          );
        })}
        </ResponsiveGrid>
      )}

      {/* Manual Entry Modal */}
      <Modal visible={manualOpen} transparent animationType="fade" onRequestClose={() => setManualOpen(false)}>
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader title={t('Add Bank / UPI Credit')} onClose={() => setManualOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Txn Date (YYYY-MM-DD)')} value={txnDate} onChangeText={setTxnDate} />
              <LabeledInput label={t('Amount (₹)')} required keyboardType="numeric" value={amount} onChangeText={setAmount} />
              <LabeledInput label={t('UTR / Reference')} value={utr} onChangeText={setUtr} />
              <LabeledInput label={t('Payer Name')} value={payerName} onChangeText={setPayerName} />
              <LabeledInput label={t('UPI ID')} value={upiId} onChangeText={setUpiId} autoCapitalize="none" />
              <LabeledInput label={t('Narration / Remarks')} value={description} onChangeText={setDescription} />
              <ThemedButton title={t('Import & Match')} loading={importing} onPress={handleAddManual} />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Link Invoice Modal */}
      <Modal visible={Boolean(linkingItem)} transparent animationType="fade" onRequestClose={() => setLinkingItem(null)}>
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={t('Match ₹{{amount}}', { amount: linkingItem?.amount || 0 })}
              subtitle={linkingItem?.description}
              onClose={() => setLinkingItem(null)}
            />
            <View style={{ padding: 12, gap: 8, maxHeight: 420 }}>
              <LabeledInput
                value={invoiceSearch}
                onChangeText={setInvoiceSearch}
                leftIcon="search-outline"
                placeholder={t('Search open invoice # or customer...')}
              />
              <ScrollView contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
                {filteredModalInvoices.map((inv) => (
                  <TouchableOpacity
                    key={inv.id}
                    onPress={() => linkingItem && handleMatchInvoice(linkingItem.id || linkingItem._id || '', inv.id)}
                    style={[styles.invPickRow, { borderColor: tokens.border, backgroundColor: tokens.cardSecondary }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: tokens.text }}>{inv.invoiceNumber}</Text>
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {sanitizeCustomerName(inv.customer?.name) ? `${sanitizeCustomerName(inv.customer?.name)} • ` : ''}{formatDisplayDateIN(inv.date)}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontWeight: '800', color: tokens.amberText }}>
                        {t('Due ₹{{amount}}', { amount: inv.dueAmount })}
                      </Text>
                      <ReactIcon icon={LuArrowRight} size={14} color={tokens.textMuted} />
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 10, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  heading: { fontSize: 15, fontWeight: '800' },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { flex: 1, gap: 2 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiVal: { fontSize: 16, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'center', padding: 16 },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '92%' },
  invPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
});
