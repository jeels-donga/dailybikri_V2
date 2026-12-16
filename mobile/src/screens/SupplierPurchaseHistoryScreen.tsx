import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Purchase, PurchaseDocPreview, PurchaseReturn, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { computeSupplierPurchaseHistory } from '../utils/supplierAutomation';
import {
  Badge,
  Card,
  DatePickerField,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface SupplierPurchaseHistoryScreenProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  purchaseReturns: PurchaseReturn[];
  initialSupplier?: Supplier | null;
  onClearInitialSupplier?: () => void;
  onSelectPurchaseDoc: (doc: PurchaseDocPreview) => void;
  onAddPurchase?: () => void;
  onEditPurchase?: (pur: Purchase) => void;
  onReturnPurchase?: (pur: Purchase) => void;
  onRefresh: () => Promise<void>;
}

export default function SupplierPurchaseHistoryScreen({
  suppliers,
  purchases,
  purchaseReturns,
  initialSupplier,
  onClearInitialSupplier,
  onSelectPurchaseDoc,
  onAddPurchase,
  onEditPurchase,
  onReturnPurchase,
  onRefresh,
}: SupplierPurchaseHistoryScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [supplierIds, setSupplierIds] = useState<string[]>([]);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [docView, setDocView] = useState<'bills' | 'returns'>('bills');
  const [expandedId, setExpandedId] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialSupplier) {
      const sid = String(initialSupplier.id || initialSupplier._id || '');
      if (sid) setSupplierIds([sid]);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier, onClearInitialSupplier]);

  const result = useMemo(
    () =>
      computeSupplierPurchaseHistory({
        purchases,
        purchaseReturns,
        suppliers,
        supplierId: supplierIds,
        status: statusFilters,
        range,
        customStartDate,
        customEndDate,
        search,
      }),
    [purchases, purchaseReturns, suppliers, supplierIds, statusFilters, range, customStartDate, customEndDate, search]
  );

  const activeList = docView === 'bills' ? result.purchases : result.returns;
  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate<Purchase | PurchaseReturn>(activeList, page, 10),
    [activeList, page]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        key={`spuh-${cardCols}`}
        numColumns={cardCols}
        data={pagedRows}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('Supplier Purchase History')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Vendor bills, item procurement & debit note returns')}
                </Text>
              </View>
              {onAddPurchase ? (
                <ThemedButton
                  title={t('New Bill')}
                  icon="bag-add-outline"
                  compact
                  onPress={onAddPurchase}
                />
              ) : null}
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Bills & Units')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  {t('{{bills}} ({{units}} u)', {
                    bills: result.summary.billCount,
                    units: result.summary.totalUnits,
                  })}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Gross Purchases')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(result.summary.grossAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Net After Returns')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(result.summary.netAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Bill Due')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  ₹{formatIndianCurrency(result.summary.dueAmount, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search bill #, vendor invoice #, item, supplier...')}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              leftIcon="search-outline"
            />

            <HorizontalChips
              options={[
                { id: 'bills', label: t('Purchase Bills ({{count}})', { count: result.purchases.length }) },
                { id: 'returns', label: t('Debit Notes ({{count}})', { count: result.returns.length }) },
              ]}
              selected={docView}
              onSelect={(id) => {
                setDocView(id as 'bills' | 'returns');
                setPage(1);
              }}
            />

            <MultiSelectFilterField
              label={t('Suppliers')}
              allLabel={t('All Suppliers')}
              searchable
              selected={supplierIds}
              onChange={(ids) => {
                setSupplierIds(ids);
                setPage(1);
              }}
              options={(suppliers || []).map((s) => ({
                id: String(s.id || s._id),
                label: s.name,
              }))}
            />

            {docView === 'bills' ? (
              <HorizontalChips
                multiple
                allId="all"
                options={[
                  { id: 'all', label: t('All Status') },
                  { id: 'COMPLETED', label: t('Paid') },
                  { id: 'DUE', label: t('Due / Partial') },
                  { id: 'PARTIAL', label: t('Partial Only') },
                  { id: 'DRAFT', label: t('Drafts') },
                ]}
                selectedValues={statusFilters}
                onSelectValues={(ids) => {
                  setStatusFilters(ids);
                  setPage(1);
                }}
              />
            ) : null}

            <HorizontalChips
              options={[
                { id: 'all', label: t('All Time') },
                { id: 'today', label: t('Today') },
                { id: '7days', label: t('7 Days') },
                { id: 'this_month', label: t('This Month') },
                { id: 'last_month', label: t('Last Month') },
                { id: 'custom', label: t('Custom') },
              ]}
              selected={range}
              onSelect={(id) => {
                setRange(id);
                setPage(1);
              }}
            />

            {range === 'custom' ? (
              <View style={styles.twoCol}>
                <DatePickerField
                  label={t('From')}
                  compact
                  value={customStartDate}
                  onChange={setCustomStartDate}
                  allowClear
                  containerStyle={{ flex: 1 }}
                />
                <DatePickerField
                  label={t('To')}
                  compact
                  value={customEndDate}
                  onChange={setCustomEndDate}
                  allowClear
                  containerStyle={{ flex: 1 }}
                />
              </View>
            ) : null}
          </Card>
        }
        renderItem={({ item }) => {
          if (docView === 'returns') {
            const ret = item as PurchaseReturn;
            return (
              <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
                <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                  <View style={styles.rowTop}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={styles.badgeRow}>
                        <Text style={[styles.docNum, { color: tokens.text }]}>{ret.returnNumber}</Text>
                        <Badge label={t(ret.refundMode || 'Debit Note')} tone="amber" />
                      </View>
                      <Text style={[styles.supName, { color: tokens.textSecondary }]}>
                        {ret.supplier?.name || t('Walk-in Supplier')}
                        {ret.originalPurchaseNumber
                          ? `  •  ${t('Against {{number}}', { number: ret.originalPurchaseNumber })}`
                          : ''}
                      </Text>
                      <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                        {formatDisplayDate(ret.date || ret.createdAt)} •{' '}
                        {t('{{count}} items', { count: (ret.items || []).length })}
                      </Text>
                    </View>
                    <Text style={[styles.amtText, { color: tokens.amberText }]}>
                      ₹{formatIndianCurrency(ret.grandTotal)}
                    </Text>
                  </View>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      onPress={() => onSelectPurchaseDoc({ ...ret, _docKind: 'return' })}
                      style={[styles.btnPill, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('View Debit Note')}</Text>
                    </TouchableOpacity>
                  </View>
                </Card>
              </View>
            );
          }

          const pur = item as Purchase;
          const pid = String(pur.id || pur._id || '');
          const isExpanded = expandedId === pid;
          const due = Number(pur.dueAmount) || 0;
          const tone =
            pur.status === 'DRAFT' ? 'neutral' : due > 0.01 ? 'rose' : 'emerald';
          const statusLabel =
            pur.status === 'DRAFT'
              ? t('DRAFT')
              : due > 0.01
              ? t('DUE ₹{{amount}}', { amount: formatIndianCurrency(due, 0) })
              : t('PAID');

          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.badgeRow}>
                      <Text style={[styles.docNum, { color: tokens.text }]}>{pur.purchaseNumber}</Text>
                      <Badge label={statusLabel} tone={tone} />
                    </View>
                    <Text style={[styles.supName, { color: tokens.textSecondary }]}>
                      {pur.supplier?.name || t('Walk-in Supplier')}
                      {pur.supplierInvoiceNumber
                        ? `  •  ${t('Inv: {{invoice}}', { invoice: pur.supplierInvoiceNumber })}`
                        : ''}
                    </Text>
                    <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                      {formatDisplayDate(pur.date || pur.createdAt)} •{' '}
                      {t('{{count}} items • Tax ₹{{tax}}', {
                        count: (pur.items || []).length,
                        tax: formatIndianCurrency(pur.taxTotal, 0),
                      })}
                    </Text>
                  </View>
                  <Text style={[styles.amtText, { color: tokens.text }]}>
                    ₹{formatIndianCurrency(pur.grandTotal)}
                  </Text>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                    style={[styles.btnPill, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('View Bill')}</Text>
                  </TouchableOpacity>
                  {onReturnPurchase && pur.status !== 'DRAFT' ? (
                    <TouchableOpacity
                      onPress={() => onReturnPurchase(pur)}
                      style={[styles.btnPill, { borderColor: tokens.amberBorder, backgroundColor: tokens.amberBg }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.amberText }}>{t('Return')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {onEditPurchase ? (
                    <TouchableOpacity
                      onPress={() => onEditPurchase(pur)}
                      style={[styles.btnPill, { borderColor: tokens.blueBorder, backgroundColor: tokens.blueBg }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.blueText }}>{t('Edit')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {(pur.items || []).length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setExpandedId(isExpanded ? '' : pid)}
                      style={[styles.btnPill, { borderColor: tokens.border, backgroundColor: tokens.mutedBg }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textSecondary }}>
                        {isExpanded
                          ? t('Hide Items')
                          : t('Items ({{count}})', { count: (pur.items || []).length })}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {isExpanded ? (
                  <View style={[styles.itemsBox, { borderColor: tokens.border, backgroundColor: tokens.cardSecondary }]}>
                    {(pur.items || []).map((it, idx) => (
                      <View key={idx} style={[styles.itemLine, { borderBottomColor: tokens.border }]}>
                        <Text style={{ flex: 1, fontSize: 11, fontWeight: '600', color: tokens.text }} numberOfLines={1}>
                          {it.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                          {it.quantity} × ₹{formatIndianCurrency(it.price, 0)} = ₹{formatIndianCurrency(it.total, 0)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="time-outline"
            title={t('No purchase history found')}
            subtitle={t('Adjust supplier, status, or date range filters')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={10}
              onPageChange={setPage}
              label={docView === 'bills' ? t('bills') : t('debit notes')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kpiBox: { width: '48.5%', borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 8 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  docNum: { fontSize: 13, fontWeight: '800' },
  supName: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  metaText: { fontSize: 11, marginTop: 2 },
  amtText: { fontSize: 15, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  btnPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  itemsBox: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  itemLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, borderBottomWidth: 1, gap: 8 },
});
