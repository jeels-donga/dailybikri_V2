import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  Product,
  Purchase,
  PurchaseDocPreview,
  PurchasePayment,
  PurchaseReturn,
  StoreSettings,
  Supplier,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { computePurchaseHistoryReport } from '../utils/purchaseAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  Badge,
  Card,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
  ResponsiveGrid,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface PurchaseHistoryScreenProps {
  purchases: Purchase[];
  purchaseReturns: PurchaseReturn[];
  purchasePayments: PurchasePayment[];
  suppliers: Supplier[];
  products: Product[];
  settings?: StoreSettings | null;
  onRefresh: () => Promise<void>;
  onViewDoc: (doc: PurchaseDocPreview) => void;
}

const RANGES = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7days', label: '7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

export default function PurchaseHistoryScreen({
  purchases,
  purchaseReturns,
  purchasePayments,
  suppliers,
  products,
  settings,
  onRefresh,
  onViewDoc,
}: PurchaseHistoryScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const kpiCols = r.colsFor(2, 4, 4);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [timelineTypeFilters, setTimelineTypeFilters] = useState<string[]>([]);
  const [supplierFilters, setSupplierFilters] = useState<string[]>([]);
  const [viewTab, setViewTab] = useState<'timeline' | 'suppliers' | 'items' | 'itc'>('timeline');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const report = useMemo(
    () =>
      computePurchaseHistoryReport({
        purchases,
        purchaseReturns,
        purchasePayments,
        suppliers,
        products,
        settings,
        range,
        customStartDate,
        customEndDate,
      }),
    [purchases, purchaseReturns, purchasePayments, suppliers, products, settings, range, customStartDate, customEndDate]
  );

  const supplierOptions = useMemo(() => {
    const names = new Set<string>();
    report.supplierRows.forEach((s) => {
      if (s.name) names.add(s.name);
    });
    return Array.from(names).sort().map((n) => ({ id: n, label: n }));
  }, [report.supplierRows]);

  const q = search.trim().toLowerCase();
  const timelineRows = useMemo(
    () =>
      report.timelineRows.filter((row) => {
        if (!matchesMultiFilter(timelineTypeFilters, row.entryType)) return false;
        if (!matchesMultiFilter(supplierFilters, row.supplierName)) return false;
        if (!q) return true;
        return (
          row.documentNumber.toLowerCase().includes(q) ||
          row.supplierName.toLowerCase().includes(q) ||
          (row.mode || '').toLowerCase().includes(q)
        );
      }),
    [report.timelineRows, timelineTypeFilters, supplierFilters, q]
  );
  const supplierRows = useMemo(
    () =>
      report.supplierRows.filter((s) => {
        if (!matchesMultiFilter(supplierFilters, s.name)) return false;
        if (!q) return true;
        return s.name.toLowerCase().includes(q) || (s.gstin || '').toLowerCase().includes(q);
      }),
    [report.supplierRows, supplierFilters, q]
  );
  const itemRows = useMemo(
    () => report.itemRows.filter((it) => !q || it.name.toLowerCase().includes(q)),
    [report.itemRows, q]
  );

  const activeRows =
    viewTab === 'timeline'
      ? timelineRows
      : viewTab === 'suppliers'
        ? supplierRows
        : viewTab === 'items'
          ? itemRows
          : report.gstr2Itc.b2bRows;

  const paged = useMemo(() => paginate(activeRows as never[], page, 10), [activeRows, page]);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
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
      <Card style={{ gap: 10 }}>
        <Text style={[styles.heading, { color: tokens.text }]}>{t('Purchase History & ITC')}</Text>
        <DateRangeFilterBar
          range={range}
          onRangeChange={(rng) => {
            setRange(rng);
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
          presets={RANGES}
        />
        <View style={styles.kpiGrid}>
          <View
            style={[
              styles.kpiBox,
              kpiCols === 4 ? { flex: 1, minWidth: 140, width: undefined } : undefined,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Net Purchases')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.text }]}>
              ₹{formatIndianCurrency(report.summary.netPurchases)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiBox,
              kpiCols === 4 ? { flex: 1, minWidth: 140, width: undefined } : undefined,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Returns')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.amberText }]}>
              ₹{formatIndianCurrency(report.summary.totalReturns)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiBox,
              kpiCols === 4 ? { flex: 1, minWidth: 140, width: undefined } : undefined,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Paid Out')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.emeraldText }]}>
              ₹{formatIndianCurrency(report.summary.totalPaymentsRecorded)}
            </Text>
          </View>
          <View
            style={[
              styles.kpiBox,
              kpiCols === 4 ? { flex: 1, minWidth: 140, width: undefined } : undefined,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Net Eligible ITC')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.blueText }]}>
              ₹{formatIndianCurrency(report.gstr2Itc.summary.netEligibleItc)}
            </Text>
          </View>
        </View>

        <HorizontalChips
          options={[
            { id: 'timeline', label: t('Timeline') },
            { id: 'suppliers', label: t('Suppliers') },
            { id: 'items', label: t('Items') },
            { id: 'itc', label: t('GSTR-2 ITC') },
          ]}
          selected={viewTab}
          onSelect={(tab) => {
            setViewTab(tab as 'timeline' | 'suppliers' | 'items' | 'itc');
            setPage(1);
          }}
        />

        {viewTab === 'timeline' && (
          <HorizontalChips
            multiple
            allId="ALL"
            options={[
              { id: 'ALL', label: t('ALL') },
              { id: 'PURCHASE', label: t('PURCHASE') },
              { id: 'RETURN', label: t('RETURN') },
              { id: 'PAYMENT', label: t('PAYMENT') },
            ]}
            selectedValues={timelineTypeFilters}
            onSelectValues={(next) => {
              setTimelineTypeFilters(next);
              setPage(1);
            }}
          />
        )}

        {(viewTab === 'timeline' || viewTab === 'suppliers') && (
          <MultiSelectFilterField
            label={t('Supplier')}
            allLabel={t('All Suppliers')}
            searchable
            selected={supplierFilters}
            onChange={(next) => {
              setSupplierFilters(next);
              setPage(1);
            }}
            options={supplierOptions}
          />
        )}

        {viewTab !== 'itc' && (
          <LabeledInput
            value={search}
            onChangeText={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t('Search...')}
            leftIcon="search"
          />
        )}
      </Card>

      {paged.slice.length === 0 ? (
        <EmptyState icon="time-outline" title={t('No purchase history in this period')} />
      ) : (
        <ResponsiveGrid columns={cardCols}>
          {paged.slice.map((row: unknown, idx) => {
            if (viewTab === 'timeline') {
              const tr = row as (typeof timelineRows)[number];
              return (
                <TouchableOpacity
                  key={`${tr.entryType}_${tr.id}_${idx}`}
                  activeOpacity={0.8}
                  onPress={() =>
                    onViewDoc({
                      ...(tr.raw as Purchase),
                      _docKind:
                        tr.entryType === 'RETURN'
                          ? 'return'
                          : tr.entryType === 'PAYMENT'
                            ? 'payment'
                            : 'purchase',
                    } as PurchaseDocPreview)
                  }
                >
                  <Card style={{ gap: 4 }}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.title, { color: tokens.text }]}>{tr.documentNumber}</Text>
                      <Badge
                        label={tr.entryType}
                        tone={tr.entryType === 'PURCHASE' ? 'blue' : tr.entryType === 'RETURN' ? 'amber' : 'emerald'}
                      />
                    </View>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.sub, { color: tokens.textMuted }]}>
                        {tr.supplierName} • {formatDisplayDate(tr.date)}
                      </Text>
                      <Text style={[styles.title, { color: tokens.text }]}>
                        ₹{formatIndianCurrency(tr.amount)}
                      </Text>
                    </View>
                  </Card>
                </TouchableOpacity>
              );
            }

            if (viewTab === 'suppliers') {
              const sr = row as (typeof supplierRows)[number];
              return (
                <Card key={sr.key} style={{ gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.title, { color: tokens.text }]}>{sr.name}</Text>
                    <Text style={[styles.title, { color: tokens.text }]}>₹{formatIndianCurrency(sr.netSpend)}</Text>
                  </View>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>
                    {t('Bills: {{count}} • Returns: ₹{{returns}} • Due: ₹{{due}}', {
                      count: sr.purchaseCount,
                      returns: formatIndianCurrency(sr.returnsAmount),
                      due: formatIndianCurrency(sr.currentPayableBalance),
                    })}
                  </Text>
                </Card>
              );
            }

            if (viewTab === 'items') {
              const ir = row as (typeof itemRows)[number];
              return (
                <Card key={ir.key} style={{ gap: 4 }}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.title, { color: tokens.text, flex: 1 }]}>{ir.name}</Text>
                    <Text style={[styles.title, { color: tokens.text }]}>₹{formatIndianCurrency(ir.netSpend)}</Text>
                  </View>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>
                    {t('Net Qty: {{qty}} {{unit}} • Avg Cost ₹{{cost}}', {
                      qty: ir.netQty,
                      unit: t(ir.unit),
                      cost: formatIndianCurrency(ir.avgCostPrice),
                    })}
                  </Text>
                </Card>
              );
            }

            const b2b = row as (typeof report.gstr2Itc.b2bRows)[number];
            return (
              <Card key={`${b2b.purchaseNumber}_${idx}`} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.title, { color: tokens.text }]}>{b2b.gstin}</Text>
                  <Text style={[styles.title, { color: tokens.text }]}>₹{formatIndianCurrency(b2b.invoiceValue)}</Text>
                </View>
                <Text style={[styles.sub, { color: tokens.textMuted }]}>
                  {t('{{supplier}} • {{number}} • CGST ₹{{cgst}} SGST ₹{{sgst}} IGST ₹{{igst}}', {
                    supplier: b2b.supplierName,
                    number: b2b.purchaseNumber,
                    cgst: formatIndianCurrency(b2b.cgst),
                    sgst: formatIndianCurrency(b2b.sgst),
                    igst: formatIndianCurrency(b2b.igst),
                  })}
                </Text>
              </Card>
            );
          })}
        </ResponsiveGrid>
      )}

      <PaginationBar
        currentPage={paged.safePage}
        totalItems={activeRows.length}
        pageSize={10}
        onPageChange={setPage}
        label={t('records')}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 12, gap: 10, paddingBottom: 28 },
  heading: { fontSize: 15, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiBox: { width: '48%', padding: 10, borderRadius: 10, borderWidth: 1, gap: 2 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiValue: { fontSize: 15, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 13.5, fontWeight: '800' },
  sub: { fontSize: 11.5 },
});
