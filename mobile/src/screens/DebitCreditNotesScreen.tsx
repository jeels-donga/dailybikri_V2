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
import { AccountNote, Customer, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import {
  ACCOUNT_NOTE_REASONS,
  computeAccountNoteTotals,
  formatAccountingIsoDate,
} from '../utils/accountingAutomation';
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
import { createOptimisticId, isOptimisticId } from '../utils/liveSync';

export interface DebitCreditNotesScreenProps {
  accountNotes: AccountNote[];
  customers: Customer[];
  suppliers: Supplier[];
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function DebitCreditNotesScreen({
  accountNotes,
  customers,
  suppliers,
  onRefresh,
  onShowToast,
}: DebitCreditNotesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [partyFilters, setPartyFilters] = useState<string[]>([]);
  const [reasonFilters, setReasonFilters] = useState<string[]>([]);
  const [gstFilter, setGstFilter] = useState<'all' | 'with_gst' | 'no_gst'>('all');
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [noteType, setNoteType] = useState<'DEBIT_NOTE' | 'CREDIT_NOTE'>('CREDIT_NOTE');
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [partyId, setPartyId] = useState('');
  const [partyName, setPartyName] = useState('');
  const [date, setDate] = useState(formatAccountingIsoDate(new Date()));
  const [referenceDocNumber, setReferenceDocNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [gstRate, setGstRate] = useState('0');
  const [reason, setReason] = useState(ACCOUNT_NOTE_REASONS[0]);

  const preview = useMemo(
    () => computeAccountNoteTotals({ amount: Number(amount) || 0, gstRate: Number(gstRate) || 0 }),
    [amount, gstRate]
  );

  const reasonFilterOptions = useMemo(() => {
    const set = new Set<string>(ACCOUNT_NOTE_REASONS);
    (accountNotes || []).forEach((n) => {
      if (n.reason) set.add(n.reason);
    });
    return Array.from(set).map((rs) => ({ id: rs, label: t(rs) }));
  }, [accountNotes, t]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (accountNotes || []).filter((n) => {
      if (!matchesMultiFilter(typeFilters, n.noteType)) return false;
      if (!matchesMultiFilter(partyFilters, n.partyType)) return false;
      if (!matchesMultiFilter(reasonFilters, n.reason || '')) return false;
      if (gstFilter === 'with_gst' && (Number(n.gstRate) || 0) <= 0) return false;
      if (gstFilter === 'no_gst' && (Number(n.gstRate) || 0) > 0) return false;
      if (!isDateInFilterRange(n.date || n.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        n.noteNumber.toLowerCase().includes(q) ||
        n.partyName.toLowerCase().includes(q) ||
        (n.referenceDocNumber || '').toLowerCase().includes(q)
      );
    });
  }, [accountNotes, typeFilters, partyFilters, reasonFilters, gstFilter, dateRange, customStartDate, customEndDate, search]);

  const { slice: paged, totalItems } = useMemo(() => paginate(filtered, page, 12), [filtered, page]);
  const partyOptions = partyType === 'CUSTOMER' ? customers : suppliers;

  const openModal = (preset: 'DEBIT_NOTE' | 'CREDIT_NOTE') => {
    setNoteType(preset);
    setPartyType(preset === 'DEBIT_NOTE' ? 'SUPPLIER' : 'CUSTOMER');
    setPartyId('');
    setPartyName('');
    setDate(formatAccountingIsoDate(new Date()));
    setReferenceDocNumber('');
    setAmount('');
    setGstRate('0');
    setReason(ACCOUNT_NOTE_REASONS[0]);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!partyName.trim()) {
      onShowToast('error', t('Party name is required.'));
      return;
    }
    if (!(Number(amount) > 0)) {
      onShowToast('error', t('Amount must be greater than zero.'));
      return;
    }

    const payload = {
      noteType,
      partyType,
      partyId,
      partyName: partyName.trim(),
      date,
      referenceDocNumber: referenceDocNumber.trim(),
      amount: Number(amount),
      gstRate: Number(gstRate) || 0,
      reason,
      adjustPartyLedger: Boolean(partyId),
    };
    const tempNote: AccountNote = {
      ...payload,
      id: createOptimisticId('note'),
      noteNumber: noteType === 'CREDIT_NOTE' ? 'CN-PENDING' : 'DN-PENDING',
      subTotal: preview.subTotal,
      taxAmount: preview.taxAmount,
      totalAmount: preview.totalAmount,
      createdAt: new Date().toISOString(),
    };

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'create',
        domain: 'accountNotes',
        tempItem: tempNote as unknown as Record<string, unknown>,
        resolveServerItem: (d: unknown) =>
          (d as { accountNote?: AccountNote } | undefined)?.accountNote,
      },
    ];
    if (partyId && !isOptimisticId(partyId)) {
      const partyDomain = partyType === 'CUSTOMER' ? 'customers' : 'suppliers';
      const sign =
        partyType === 'CUSTOMER'
          ? noteType === 'CREDIT_NOTE'
            ? -1
            : 1
          : noteType === 'DEBIT_NOTE'
            ? -1
            : 1;
      actions.push({
        type: 'balanceDelta',
        domain: partyDomain,
        targetId: partyId,
        delta: sign * preview.totalAmount,
      });
    }

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', t('Note issued successfully.'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; accountNote?: AccountNote; message?: string }>(
          '/api/debit-credit-notes',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'accounting',
      errorMessage: t('Could not issue note.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async (note: AccountNote) => {
    const id = note.id || note._id;
    const { res } = await apiFetch(`/api/debit-credit-notes/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onShowToast('success', t('{{number}} deleted and reversed.', { number: note.noteNumber }));
      await onRefresh();
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <FlatList
        key={`dcn-${cardCols}`}
        numColumns={cardCols}
        data={paged}
        keyExtractor={(item) => String(item.id || item._id || item.noteNumber)}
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
              <Text style={[styles.title, { color: tokens.text }]}>{t('Debit & Credit Notes')}</Text>
              <Text style={[styles.sub, { color: tokens.textMuted }]}>
                {t('Rate adjustments & GST notes synced to Customer / Supplier ledgers')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                <ThemedButton
                  title={t('Debit Note')}
                  variant="amber"
                  compact
                  style={{ flex: 1, minWidth: 120 }}
                  onPress={() => openModal('DEBIT_NOTE')}
                />
                <ThemedButton
                  title={t('Credit Note')}
                  variant="primary"
                  compact
                  style={{ flex: 1, minWidth: 120 }}
                  onPress={() => openModal('CREDIT_NOTE')}
                />
              </View>
            </Card>

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All') },
                { id: 'DEBIT_NOTE', label: t('Debit Notes') },
                { id: 'CREDIT_NOTE', label: t('Credit Notes') },
              ]}
              selectedValues={typeFilters}
              onSelectValues={(ids) => { setTypeFilters(ids); setPage(1); }}
            />

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Parties') },
                { id: 'CUSTOMER', label: t('Customers') },
                { id: 'SUPPLIER', label: t('Suppliers') },
              ]}
              selectedValues={partyFilters}
              onSelectValues={(ids) => { setPartyFilters(ids); setPage(1); }}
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

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 145 }}>
                <MultiSelectFilterField
                  label={t('Reason')}
                  allLabel={t('All Reasons')}
                  selected={reasonFilters}
                  onChange={(ids) => { setReasonFilters(ids); setPage(1); }}
                  options={reasonFilterOptions}
                />
              </View>
              <View style={{ flex: 1, minWidth: 145 }}>
                <HorizontalChips
                  options={[
                    { id: 'all', label: t('All GST') },
                    { id: 'with_gst', label: t('With GST') },
                    { id: 'no_gst', label: t('No GST') },
                  ]}
                  selected={gstFilter}
                  onSelect={(v) => { setGstFilter(v as 'all' | 'with_gst' | 'no_gst'); setPage(1); }}
                />
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search note #, party or invoice...')}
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
                  <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.palette.accent }}>{item.noteNumber}</Text>
                  <Badge
                    label={item.noteType === 'DEBIT_NOTE' ? t('Debit Note') : t('Credit Note')}
                    tone={item.noteType === 'DEBIT_NOTE' ? 'amber' : 'purple'}
                  />
                </View>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>{formatDisplayDate(item.date)}</Text>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '600', color: tokens.text, marginTop: 4 }}>
                {item.partyName} ({item.partyType})
              </Text>
              <Text style={{ fontSize: 12, color: tokens.textMuted, marginTop: 2 }}>{item.reason}</Text>
              <View style={[styles.rowBetween, { marginTop: 8 }]}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: tokens.text }}>
                  {formatIndianCurrency(item.totalAmount)}
                </Text>
                <TouchableOpacity onPress={() => handleDelete(item)}>
                  <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: '600' }}>{t('Delete & Reverse')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          paged.length === 0 ? <EmptyState icon="document-outline" title={t('No notes issued yet')} /> : undefined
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
              r.isTabletOrDesktop ? [r.modalCardStyle(false), { borderRadius: 16 }] : undefined,
            ]}
          >
            <ModalHeader
              title={noteType === 'DEBIT_NOTE' ? t('Issue Debit Note') : t('Issue Credit Note')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView>
              <HorizontalChips
                options={[
                  { id: 'CUSTOMER', label: t('Customer') },
                  { id: 'SUPPLIER', label: t('Supplier') },
                ]}
                selected={partyType}
                onSelect={(v) => { setPartyType(v as 'CUSTOMER' | 'SUPPLIER'); setPartyId(''); setPartyName(''); }}
              />
              {partyOptions.length > 0 ? (
                <HorizontalChips
                  options={partyOptions.slice(0, 12).map((p) => ({
                    id: String(p.id || p._id),
                    label: p.name,
                  }))}
                  selected={partyId}
                  onSelect={(id) => {
                    const m = partyOptions.find((p) => String(p.id || p._id) === id);
                    setPartyId(id);
                    if (m) setPartyName(m.name);
                  }}
                />
              ) : null}
              <LabeledInput label={t('Party Name')} required value={partyName} onChangeText={setPartyName} placeholder={t('Customer or Supplier name...')} />
              <DatePickerField label={t('Date')} value={date} onChange={setDate} />
              <LabeledInput label={t('Ref Bill / Invoice #')} value={referenceDocNumber} onChangeText={setReferenceDocNumber} placeholder={t('Optional reference #')} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <LabeledInput
                  label={t('Base Amount ₹')}
                  required
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="numeric"
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('GST %')}
                  value={gstRate}
                  onChangeText={setGstRate}
                  keyboardType="numeric"
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <Text style={{ fontSize: 12, color: tokens.palette.accent, fontWeight: '700', marginBottom: 8 }}>
                {t('Total Note: {{total}} (GST: {{gst}})', {
                  total: formatIndianCurrency(preview.totalAmount),
                  gst: formatIndianCurrency(preview.taxAmount),
                })}
              </Text>
              <HorizontalChips
                options={ACCOUNT_NOTE_REASONS.map((r) => ({ id: r, label: t(r) }))}
                selected={reason}
                onSelect={setReason}
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <ThemedButton title={t('Cancel')} variant="secondary" style={{ flex: 1 }} onPress={() => setModalOpen(false)} />
                <ThemedButton title={t('Issue Note')} loading={saving} style={{ flex: 1 }} onPress={handleSave} />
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { maxHeight: '90%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24 },
});
