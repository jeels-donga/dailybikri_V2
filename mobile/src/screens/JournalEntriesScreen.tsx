import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { JournalEntry, LedgerAccount } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { DEFAULT_CHART_OF_ACCOUNTS, formatAccountingIsoDate } from '../utils/accountingAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import {
  Badge,
  Card,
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

export interface JournalEntriesScreenProps {
  ledgerAccounts: LedgerAccount[];
  journalEntries: JournalEntry[];
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

let draftLineSeq = 0;
function nextDraftLineKey(): string {
  draftLineSeq += 1;
  return `line_${draftLineSeq}`;
}

interface DraftLine {
  key: string;
  accountCode: string;
  debit: string;
  credit: string;
  description: string;
}

export default function JournalEntriesScreen({
  ledgerAccounts,
  journalEntries,
  onRefresh,
  onShowToast,
}: JournalEntriesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [accountFilters, setAccountFilters] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(formatAccountingIsoDate(new Date()));
  const [narration, setNarration] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { key: nextDraftLineKey(), accountCode: '5030', debit: '', credit: '', description: '' },
    { key: nextDraftLineKey(), accountCode: '1010', debit: '', credit: '', description: '' },
  ]);

  const accounts = useMemo(
    () => (ledgerAccounts && ledgerAccounts.length > 0 ? ledgerAccounts : DEFAULT_CHART_OF_ACCOUNTS),
    [ledgerAccounts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (journalEntries || []).filter((je) => {
      if (!matchesMultiFilter(statusFilters, je.status || 'POSTED')) return false;
      if (!isDateInFilterRange(je.date || je.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (accountFilters.length > 0) {
        const hitAcc = (je.lines || []).some((l) => accountFilters.includes(String(l.accountCode || '')));
        if (!hitAcc) return false;
      }
      if (!q) return true;
      return (
        je.entryNumber.toLowerCase().includes(q) ||
        je.narration.toLowerCase().includes(q) ||
        (je.referenceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [journalEntries, statusFilters, accountFilters, dateRange, customStartDate, customEndDate, search]);

  const { slice: paged, totalItems } = useMemo(() => paginate(filtered, page, 12), [filtered, page]);

  const formTotals = useMemo(() => {
    const dr = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const cr = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    const diff = Math.round((dr - cr) * 100) / 100;
    return { dr, cr, diff, balanced: dr > 0 && Math.abs(diff) <= 0.01 };
  }, [lines]);

  const openCreate = () => {
    setEditing(null);
    setDate(formatAccountingIsoDate(new Date()));
    setNarration('');
    setReferenceNumber('');
    setLines([
      { key: nextDraftLineKey(), accountCode: '5030', debit: '', credit: '', description: '' },
      { key: nextDraftLineKey(), accountCode: '1010', debit: '', credit: '', description: '' },
    ]);
    setModalOpen(true);
  };

  const openEdit = (je: JournalEntry) => {
    setEditing(je);
    setDate(formatAccountingIsoDate(je.date));
    setNarration(je.narration);
    setReferenceNumber(je.referenceNumber || '');
    setLines(
      (je.lines || []).map((l) => ({
        key: nextDraftLineKey(),
        accountCode: l.accountCode,
        debit: l.debit > 0 ? String(l.debit) : '',
        credit: l.credit > 0 ? String(l.credit) : '',
        description: l.description || '',
      }))
    );
    setModalOpen(true);
  };

  const updateLine = (idx: number, key: keyof DraftLine, val: string) => {
    setLines((prev) => {
      const next = [...prev];
      const row = { ...next[idx], [key]: val };
      if (key === 'debit' && Number(val) > 0) row.credit = '';
      if (key === 'credit' && Number(val) > 0) row.debit = '';
      next[idx] = row;
      return next;
    });
  };

  const handleSave = async () => {
    if (!narration.trim()) {
      onShowToast('error', t('Narration is required.'));
      return;
    }
    if (!formTotals.balanced) {
      onShowToast('error', t('Debit and Credit totals must match cleanly.'));
      return;
    }
    if (editing && isOptimisticRecord(editing)) {
      onShowToast('error', t('Could not post entry.'));
      return;
    }

    const editingTarget = editing;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const accMap = new Map(accounts.map((a) => [String(a.code), a.name]));
    const payload = {
      date,
      narration: narration.trim(),
      referenceNumber: referenceNumber.trim(),
      lines: lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: accMap.get(String(l.accountCode)) || '',
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        description: l.description.trim(),
      })),
    };
    const tempJE: JournalEntry = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          totalDebit: formTotals.dr,
          totalCredit: formTotals.cr,
        }
      : {
          ...payload,
          id: createOptimisticId('je'),
          entryNumber: 'JE-PENDING',
          status: 'POSTED',
          totalDebit: formTotals.dr,
          totalCredit: formTotals.cr,
          createdAt: new Date().toISOString(),
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Journal Entry updated.') : t('Journal Entry posted.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'journalEntries',
              targetId: id,
              patch: tempJE as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { journalEntry?: JournalEntry } | undefined)?.journalEntry,
            }
          : {
              type: 'create',
              domain: 'journalEntries',
              tempItem: tempJE as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { journalEntry?: JournalEntry } | undefined)?.journalEntry,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; journalEntry?: JournalEntry; message?: string }>(
          isEdit ? `/api/journal-entries/${id}` : '/api/journal-entries',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'accounting',
      errorMessage: t('Could not post entry.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleToggleVoid = async (je: JournalEntry) => {
    const id = getEntityId(je);
    if (!id || isOptimisticRecord(je)) return;
    const nextStatus = je.status === 'VOID' ? 'POSTED' : 'VOID';
    onShowToast('success', t('{{number}} status toggled.', { number: je.entryNumber }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'journalEntries',
          targetId: id,
          patch: { status: nextStatus },
          resolveServerItem: (d: unknown) =>
            (d as { journalEntry?: JournalEntry } | undefined)?.journalEntry,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; journalEntry?: JournalEntry; message?: string }>(
          `/api/journal-entries/${id}/void`,
          { method: 'POST', silent: true }
        ),
      scope: 'accounting',
      errorMessage: t('Network error.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async (je: JournalEntry) => {
    const id = je.id || je._id;
    const { res } = await apiFetch(`/api/journal-entries/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onShowToast('success', t('Deleted {{number}}.', { number: je.entryNumber }));
      await onRefresh();
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <FlatList
        key={`je-${cardCols}`}
        numColumns={cardCols}
        data={paged}
        keyExtractor={(item) => String(item.id || item._id || item.entryNumber)}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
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
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Card>
              <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={[styles.title, { color: tokens.text }]}>{t('Journal Entries')}</Text>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>
                    {t('{{count}} double-entry vouchers', { count: journalEntries.length })}
                  </Text>
                </View>
                <ThemedButton title={t('New Voucher')} icon="add-circle-outline" compact onPress={openCreate} />
              </View>
            </Card>

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All') },
                { id: 'POSTED', label: t('Posted') },
                { id: 'VOID', label: t('Voided') },
              ]}
              selectedValues={statusFilters}
              onSelectValues={(ids) => { setStatusFilters(ids); setPage(1); }}
            />

            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={(v) => { setDateRange(v); setPage(1); }}
              customStartDate={customStartDate}
              onCustomStartChange={(d) => { setCustomStartDate(d); setPage(1); }}
              customEndDate={customEndDate}
              onCustomEndChange={(d) => { setCustomEndDate(d); setPage(1); }}
              presets={SHORT_DATE_RANGE_PRESETS}
            />

            <MultiSelectFilterField
              label={t('Account')}
              allLabel={t('All Accounts')}
              searchable
              selected={accountFilters}
              onChange={(ids) => { setAccountFilters(ids); setPage(1); }}
              options={accounts.map((a) => ({ value: String(a.code), id: String(a.code), label: `${a.code} — ${a.name}` }))}
            />

            <LabeledInput
              placeholder={t('Search voucher # or narration...')}
              value={search}
              onChangeText={(txt) => { setSearch(txt); setPage(1); }}
              leftIcon="search-outline"
            />
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[styles.code, { color: tokens.palette.accent }]}>{item.entryNumber}</Text>
                  <Badge label={item.status} tone={item.status === 'VOID' ? 'neutral' : 'emerald'} />
                </View>
                <Text style={[styles.sub, { color: tokens.textMuted }]}>{formatDisplayDate(item.date)}</Text>
              </View>
              <Text style={[styles.narration, { color: tokens.text }]}>{item.narration}</Text>
              {(item.lines || []).map((l, idx) => (
                <View key={idx} style={styles.lineRow}>
                  <Text style={{ color: tokens.textMuted, fontSize: 12, flex: 1 }}>
                    {l.accountCode} {l.accountName}
                  </Text>
                  <Text style={{ color: '#10b981', fontSize: 12, width: 78, textAlign: 'right' }}>
                    {l.debit > 0 ? t('Dr {{amount}}', { amount: formatIndianCurrency(l.debit) }) : ''}
                  </Text>
                  <Text style={{ color: '#0ea5e9', fontSize: 12, width: 78, textAlign: 'right' }}>
                    {l.credit > 0 ? t('Cr {{amount}}', { amount: formatIndianCurrency(l.credit) }) : ''}
                  </Text>
                </View>
              ))}
              <View style={[styles.actionRow, { borderTopColor: tokens.border }]}>
                <TouchableOpacity onPress={() => openEdit(item)}>
                  <Text style={{ color: tokens.palette.accent, fontSize: 12, fontWeight: '600' }}>{t('Edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleToggleVoid(item)}>
                  <Text style={{ color: '#f59e0b', fontSize: 12, fontWeight: '600' }}>
                    {item.status === 'VOID' ? t('Restore') : t('Void')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDelete(item)}>
                  <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: '600' }}>{t('Delete')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          paged.length === 0 ? <EmptyState icon="document-text-outline" title={t('No journal entries yet')} /> : undefined
        }
        ListFooterComponent={
          totalItems > 12 ? (
            <PaginationBar currentPage={page} totalItems={totalItems} pageSize={12} onPageChange={setPage} />
          ) : undefined
        }
        contentContainerStyle={[
          { padding: 14, paddingBottom: 32, gap: 10 },
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <Card
            style={[
              styles.modalSheet,
              r.isTabletOrDesktop ? [r.modalCardStyle(true), { borderRadius: 16 }] : undefined,
            ]}
          >
            <ModalHeader
              title={editing ? t('Edit {{number}}', { number: editing.entryNumber }) : t('New Journal Voucher')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView>
              <DatePickerField label={t('Voucher Date')} value={date} onChange={setDate} />
              <LabeledInput label={t('Narration')} required value={narration} onChangeText={setNarration} placeholder={t('Entry reason...')} />
              <LabeledInput label={t('Reference #')} value={referenceNumber} onChangeText={setReferenceNumber} placeholder={t('Optional bill/cheque #')} />

              {lines.map((line, idx) => (
                <View key={line.key} style={[styles.draftBox, { borderColor: tokens.border }]}>
                  <View style={styles.rowBetween}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                      {t('Line #{{num}}', { num: idx + 1 })}
                    </Text>
                    {lines.length > 2 ? (
                      <TouchableOpacity onPress={() => setLines((p) => p.filter((_, i) => i !== idx))}>
                        <Text style={{ color: '#ef4444', fontSize: 12 }}>{t('Remove')}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <HorizontalChips
                    options={accounts.map((a) => ({ id: a.code, label: `${a.code} ${a.name}` }))}
                    selected={line.accountCode}
                    onSelect={(v) => updateLine(idx, 'accountCode', v)}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <LabeledInput
                      label={t('Debit ₹')}
                      value={line.debit}
                      onChangeText={(v) => updateLine(idx, 'debit', v)}
                      keyboardType="numeric"
                      containerStyle={{ flex: 1 }}
                    />
                    <LabeledInput
                      label={t('Credit ₹')}
                      value={line.credit}
                      onChangeText={(v) => updateLine(idx, 'credit', v)}
                      keyboardType="numeric"
                      containerStyle={{ flex: 1 }}
                    />
                  </View>
                </View>
              ))}

              <ThemedButton
                title={t('Add Line')}
                variant="secondary"
                icon="add-outline"
                compact
                onPress={() => setLines((p) => [...p, { key: nextDraftLineKey(), accountCode: '1010', debit: '', credit: '', description: '' }])}
              />

              <Text style={{ color: formTotals.balanced ? '#10b981' : '#ef4444', fontWeight: '700', marginTop: 10 }}>
                {t('Dr {{dr}} vs Cr {{cr}}', {
                  dr: formatIndianCurrency(formTotals.dr),
                  cr: formatIndianCurrency(formTotals.cr),
                })}
              </Text>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <ThemedButton title={t('Cancel')} variant="secondary" style={{ flex: 1 }} onPress={() => setModalOpen(false)} />
                <ThemedButton
                  title={t('Post JV')}
                  loading={saving}
                  disabled={!formTotals.balanced}
                  style={{ flex: 1 }}
                  onPress={handleSave}
                />
              </View>
            </KeyboardAwareScrollView>
          </Card>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerBlock: { gap: 10, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  rowCard: { marginBottom: 10 },
  code: { fontSize: 13, fontWeight: '700' },
  narration: { fontSize: 14, fontWeight: '600', marginVertical: 6 },
  lineRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2 },
  actionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16, borderTopWidth: 1, marginTop: 8, paddingTop: 8 },
  draftBox: { borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { maxHeight: '90%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24 },
});
