import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import * as XLSX from 'xlsx';
import { Customer, Gstr1Report, Invoice, SellReturn, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { computeGstr1Report } from '../utils/invoiceAutomation';
import { formatIndianCurrency, paginate } from '../utils/formatters';
import { Badge, Card, EmptyState, HorizontalChips, LabeledInput, MultiSelectFilterField, PaginationBar, ResponsiveGrid, ThemedButton } from './UIPrimitives';
import { matchesMultiFilter } from '../utils/filterUtils';
import { useResponsive } from '../utils/responsive';
import { useTranslation } from '../context/LanguageContext';

export interface Gstr1ReportPanelProps {
  invoices: Invoice[];
  sellReturns: SellReturn[];
  customers: Customer[];
  settings?: StoreSettings | null;
  searchQuery?: string;
  rangeLabel: string;
  onViewInvoice?: (inv: Invoice) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

type SectionId = 'register' | 'b2b' | 'b2cs' | 'hsn' | 'cdnr';

export default function Gstr1ReportPanel({
  invoices,
  sellReturns,
  customers,
  settings,
  searchQuery = '',
  rangeLabel,
  onViewInvoice,
  onShowToast,
}: Gstr1ReportPanelProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [section, setSection] = useState<SectionId>('register');
  const [supplyFilters, setSupplyFilters] = useState<string[]>([]);
  const [taxModeFilters, setTaxModeFilters] = useState<string[]>([]);
  const [localSearch, setLocalSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);

  const gstr1 = useMemo(
    () => computeGstr1Report({ invoices, sellReturns, customers, settings }),
    [invoices, sellReturns, customers, settings]
  );

  const invoiceMap = useMemo(() => {
    const m = new Map<string, Invoice>();
    invoices.forEach((inv) => m.set(inv.id, inv));
    return m;
  }, [invoices]);

  const activeRows = useMemo(() => {
    const q = (localSearch || searchQuery).trim().toLowerCase();
    if (section === 'register') {
      return gstr1.registerRows.filter((row) => {
        if (!matchesMultiFilter(supplyFilters, row.supplyType)) return false;
        if (!matchesMultiFilter(taxModeFilters, row.taxMode || '')) return false;
        if (!q) return true;
        return (
          row.invoiceNumber.toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          row.buyerGstin.toLowerCase().includes(q)
        );
      });
    }
    if (section === 'b2b') {
      return gstr1.b2bRows.filter(
        (row) =>
          !q ||
          row.invoiceNumber.toLowerCase().includes(q) ||
          row.receiverName.toLowerCase().includes(q) ||
          row.gstin.toLowerCase().includes(q)
      );
    }
    if (section === 'b2cs') {
      return gstr1.b2csRows.filter(
        (row) => !q || row.placeOfSupply.toLowerCase().includes(q) || String(row.rate).includes(q)
      );
    }
    if (section === 'hsn') {
      return gstr1.hsnRows.filter(
        (row) => !q || row.hsnCode.toLowerCase().includes(q) || row.description.toLowerCase().includes(q)
      );
    }
    return gstr1.cdnrRows.filter(
      (row) =>
        !q ||
        row.returnNumber.toLowerCase().includes(q) ||
        row.originalInvoiceNumber.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q)
    );
  }, [gstr1, section, supplyFilters, taxModeFilters, searchQuery, localSearch]);

  const paged = useMemo(() => paginate<unknown>(activeRows as unknown[], page, 10), [activeRows, page]);

  const exportFile = async (kind: 'xlsx' | 'json') => {
    setExporting(true);
    try {
      if (kind === 'json') {
        const json = JSON.stringify(gstr1.gstr1Json, null, 2);
        const fname = `DailyBikri_GSTR1_${gstr1.gstr1Json.fp || 'export'}.json`;
        if (Platform.OS === 'web') {
          const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fname;
          a.click();
          URL.revokeObjectURL(url);
          onShowToast('success', t('Downloaded {{name}}', { name: fname }));
          return;
        }
        const file = new File(Paths.cache, fname);
        await file.write(json);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: fname });
        } else {
          onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
        }
        return;
      }

      const wb = XLSX.utils.book_new();
      const s = gstr1.summary;
      const appendSheet = (name: string, rows: Array<Record<string, unknown>>, fallback: Record<string, unknown>) => {
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [fallback]);
        XLSX.utils.book_append_sheet(wb, ws, name);
      };

      appendSheet(
        'CA_Summary',
        [
          { Metric: 'Store', Value: settings?.storeName || '' },
          { Metric: 'GSTIN', Value: settings?.gstin || '-' },
          { Metric: 'Period', Value: rangeLabel },
          { Metric: 'Total Invoices', Value: s.totalInvoices },
          { Metric: 'B2B Count', Value: s.b2bCount },
          { Metric: 'B2C Count', Value: s.b2cCount },
          { Metric: 'Taxable Value', Value: s.totalTaxableValue },
          { Metric: 'CGST', Value: s.totalCgst },
          { Metric: 'SGST', Value: s.totalSgst },
          { Metric: 'IGST', Value: s.totalIgst },
          { Metric: 'Net Tax Payable', Value: s.netTaxPayable },
        ],
        { Metric: 'Summary', Value: 0 }
      );
      appendSheet('Invoice_Register', gstr1.registerRows as unknown as Array<Record<string, unknown>>, { invoiceNumber: 'None' });
      appendSheet('GSTR1_B2B', gstr1.b2bRows as unknown as Array<Record<string, unknown>>, { invoiceNumber: 'None' });
      appendSheet('GSTR1_B2CS', gstr1.b2csRows as unknown as Array<Record<string, unknown>>, { placeOfSupply: 'None' });
      appendSheet('GSTR1_HSN', gstr1.hsnRows as unknown as Array<Record<string, unknown>>, { hsnCode: 'None' });
      appendSheet('Credit_Notes', gstr1.cdnrRows as unknown as Array<Record<string, unknown>>, { returnNumber: 'None' });

      const fname = `DailyBikri_CA_GSTR1_${new Date().toISOString().slice(0, 10)}.xlsx`;
      if (Platform.OS === 'web') {
        XLSX.writeFile(wb, fname);
        onShowToast('success', t('Downloaded {{name}}', { name: fname }));
        return;
      }
      const base64Out = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const file = new File(Paths.cache, fname);
      await file.write(base64Out, { encoding: 'base64' });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: fname,
        });
      } else {
        onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const s = gstr1.summary;

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.kpiRow}>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Invoices (B2B/B2C)')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.text }]}>
            {s.totalInvoices} ({s.b2bCount}/{s.b2cCount})
          </Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
            {t('Taxable ₹{{amount}}', { amount: formatIndianCurrency(s.totalTaxableValue, 0) })}
          </Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Net GST Payable')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
            ₹{formatIndianCurrency(s.netTaxPayable)}
          </Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
            {t('Gross ₹{{gross}} • Ret -₹{{ret}}', { gross: s.totalTax, ret: s.totalCreditTax })}
          </Text>
        </Card>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <ThemedButton
          title={t('CA Workbook (.xlsx)')}
          icon="document-text-outline"
          compact
          loading={exporting}
          onPress={() => exportFile('xlsx')}
        />
        <ThemedButton
          title={t('GSTR-1 JSON')}
          variant="secondary"
          icon="code-slash-outline"
          compact
          loading={exporting}
          onPress={() => exportFile('json')}
        />
      </View>

      <HorizontalChips
        options={[
          { id: 'register', label: t('Register ({{count}})', { count: gstr1.registerRows.length }) },
          { id: 'b2b', label: t('B2B ({{count}})', { count: gstr1.b2bRows.length }) },
          { id: 'b2cs', label: t('B2CS ({{count}})', { count: gstr1.b2csRows.length }) },
          { id: 'hsn', label: t('HSN ({{count}})', { count: gstr1.hsnRows.length }) },
          { id: 'cdnr', label: t('Credit Notes ({{count}})', { count: gstr1.cdnrRows.length }) },
        ]}
        selected={section}
        onSelect={(id) => {
          setSection(id as SectionId);
          setPage(1);
        }}
      />

      <LabeledInput
        value={localSearch}
        onChangeText={(txt) => {
          setLocalSearch(txt);
          setPage(1);
        }}
        placeholder={t('Search invoice #, GSTIN, HSN, customer, state...')}
        leftIcon="search-outline"
      />

      {section === 'register' && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <View style={{ flex: 1, minWidth: 130 }}>
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All') },
                { id: 'B2B', label: 'B2B' },
                { id: 'B2C', label: 'B2C' },
              ]}
              selectedValues={supplyFilters}
              onSelectValues={(ids) => {
                setSupplyFilters(ids);
                setPage(1);
              }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 145 }}>
            <MultiSelectFilterField
              label={t('Tax Mode')}
              allLabel={t('All Supply')}
              selected={taxModeFilters}
              onChange={(ids) => {
                setTaxModeFilters(ids);
                setPage(1);
              }}
              options={[
                { id: 'Intra-State', label: t('Intra-State') },
                { id: 'Inter-State', label: t('Inter-State') },
              ]}
            />
          </View>
        </View>
      )}

      {paged.slice.length === 0 ? (
        <EmptyState icon="receipt-outline" title={t('No records in this GSTR-1 section')} />
      ) : (
        <ResponsiveGrid columns={r.colsFor(1, 2, 2, 3)} gap={10}>
        {paged.slice.map((row, idx) => {
          if (section === 'register') {
            const r = row as Gstr1Report['registerRows'][number];
            const invObj = invoiceMap.get(r.id);
            return (
              <Card key={r.id || idx} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontWeight: '800', color: tokens.text }}>{r.invoiceNumber}</Text>
                  <Badge label={r.supplyType} tone={r.supplyType === 'B2B' ? 'blue' : 'neutral'} />
                </View>
                <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                  {r.customerName} {r.buyerGstin ? `• ${r.buyerGstin}` : ''}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                  {t('{{date}} • Due {{dueDate}} • {{pos}}', {
                    date: r.dateDisplay,
                    dueDate: r.dueDateDisplay,
                    pos: r.placeOfSupply,
                  })}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                    {t('Taxable ₹{{taxable}} + GST ₹{{gst}}', {
                      taxable: r.taxableValue,
                      gst: r.taxTotal,
                    })}
                  </Text>
                  <Text style={{ fontWeight: '800', color: tokens.text }}>₹{r.grandTotal}</Text>
                </View>
                {invObj && onViewInvoice ? (
                  <View style={{ paddingTop: 4 }}>
                    <ThemedButton title={t('View Bill')} variant="secondary" compact onPress={() => onViewInvoice(invObj)} />
                  </View>
                ) : null}
              </Card>
            );
          }
          if (section === 'b2b') {
            const r = row as Gstr1Report['b2bRows'][number];
            return (
              <Card key={`${r.invoiceNumber}-${r.rate}-${idx}`} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontWeight: '800', color: tokens.blueText }}>{r.gstin}</Text>
                  <Badge label={`${r.rate}%`} tone="blue" />
                </View>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>{r.receiverName}</Text>
                <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                  {r.invoiceNumber} ({r.invoiceDate}) • {r.placeOfSupply}
                </Text>
                <Text style={{ fontSize: 12, color: tokens.text }}>
                  {t('Taxable ₹{{taxable}} • Tax ₹{{tax}} • Inv ₹{{inv}}', {
                    taxable: r.taxableValue,
                    tax: (r.cgst + r.sgst + r.igst).toFixed(2),
                    inv: r.invoiceValue,
                  })}
                </Text>
              </Card>
            );
          }
          if (section === 'b2cs') {
            const r = row as Gstr1Report['b2csRows'][number];
            return (
              <Card key={`${r.placeOfSupply}-${r.rate}-${idx}`} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontWeight: '800', color: tokens.text }}>{r.placeOfSupply}</Text>
                  <Badge label={t('{{rate}}% GST', { rate: r.rate })} tone="neutral" />
                </View>
                <Text style={{ fontSize: 12, color: tokens.text }}>
                  {t('Taxable ₹{{taxable}} • CGST ₹{{cgst}} • SGST ₹{{sgst}} • IGST ₹{{igst}}', {
                    taxable: r.taxableValue,
                    cgst: r.cgst,
                    sgst: r.sgst,
                    igst: r.igst,
                  })}
                </Text>
              </Card>
            );
          }
          if (section === 'hsn') {
            const h = row as Gstr1Report['hsnRows'][number];
            return (
              <Card key={`${h.hsnCode}-${h.gstRate}-${idx}`} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontWeight: '800', color: tokens.text }}>
                    {t('HSN {{code}}', { code: h.hsnCode })}
                  </Text>
                  <Badge label={`${h.gstRate}%`} tone="blue" />
                </View>
                <Text style={{ fontSize: 12, color: tokens.textSecondary }}>{h.description}</Text>
                <Text style={{ fontSize: 12, color: tokens.text }}>
                  {t('Qty: {{qty}} • Taxable ₹{{taxable}} • Total ₹{{total}}', {
                    qty: h.totalQty,
                    taxable: h.taxableValue,
                    total: h.totalValue,
                  })}
                </Text>
              </Card>
            );
          }
          const c = row as Gstr1Report['cdnrRows'][number];
          return (
            <Card key={`${c.returnNumber}-${idx}`} style={{ gap: 4 }}>
              <View style={styles.rowBetween}>
                <Text style={{ fontWeight: '800', color: tokens.roseText }}>{c.returnNumber}</Text>
                <Badge label={t(c.supplyType)} tone="amber" />
              </View>
              <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                {t('Orig: {{orig}} • {{customer}}', {
                  orig: c.originalInvoiceNumber,
                  customer: c.customerName,
                })}
              </Text>
              <Text style={{ fontSize: 12, color: tokens.text }}>
                {t('Taxable ₹{{taxable}} • Total ₹{{total}}', {
                  taxable: c.taxableValue,
                  total: c.noteValue,
                })}
              </Text>
            </Card>
          );
        })}
        </ResponsiveGrid>
      )}

      <PaginationBar
        currentPage={paged.safePage}
        totalItems={paged.totalItems}
        pageSize={10}
        onPageChange={setPage}
        label={t('records')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { flex: 1, gap: 2 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiVal: { fontSize: 14.5, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
});
