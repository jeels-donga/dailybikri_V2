import React, { useState } from 'react';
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
import { LuCircleAlert, LuCircleCheck, LuCloudUpload } from 'react-icons/lu';
import { ReactIcon } from './ReactIcon';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../services/api';
import { useResponsive } from '../utils/responsive';
import {
  BULK_PRODUCT_TEMPLATE_HEADERS,
  InvalidBulkRow,
  parseBulkProductRows,
  ParsedBulkProduct,
} from '../utils/bulkProductParser';
import { ModalHeader, ThemedButton } from './UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface BulkUploadModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: (summary?: string) => void;
}

/** Read a local file:// or content:// URI into raw bytes via React Native's Blob + FileReader pipeline. */
const readUriBytesViaBlob = (uri: string): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => {
      if (xhr.status !== 200 && xhr.status !== 0) {
        reject(new Error(`Unable to read selected file (HTTP ${xhr.status}).`));
        return;
      }
      const blob = xhr.response as Blob | null;
      if (!blob) {
        reject(new Error('Selected file returned empty data.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (result instanceof ArrayBuffer) {
          resolve(new Uint8Array(result));
        } else {
          reject(new Error('Unable to decode selected file bytes.'));
        }
      };
      reader.onerror = () => {
        reject(reader.error || new Error('Failed to read selected file bytes.'));
      };
      reader.readAsArrayBuffer(blob);
    };
    xhr.onerror = () => reject(new Error('Unable to read selected file from device storage.'));
    xhr.responseType = 'blob';
    xhr.open('GET', uri, true);
    xhr.send(null);
  });

export default function BulkUploadModal({
  visible,
  onClose,
  onSuccess,
}: BulkUploadModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [fileName, setFileName] = useState('');
  const [parsedProducts, setParsedProducts] = useState<ParsedBulkProduct[]>([]);
  const [invalidRows, setInvalidRows] = useState<InvalidBulkRow[]>([]);
  const [updateIfExists, setUpdateIfExists] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resultMsg, setResultMsg] = useState('');

  const handleResetState = () => {
    setFileName('');
    setParsedProducts([]);
    setInvalidRows([]);
    setErrorMsg('');
    setResultMsg('');
  };

  const handleClose = () => {
    handleResetState();
    onClose();
  };

  const handleDownloadSample = async (format: 'xlsx' | 'csv') => {
    setDownloading(true);
    setErrorMsg('');
    try {
      const ws = XLSX.utils.aoa_to_sheet([BULK_PRODUCT_TEMPLATE_HEADERS]);
      const fname = `product-import-template.${format}`;

      if (Platform.OS === 'web') {
        if (format === 'csv') {
          const csv = XLSX.utils.sheet_to_csv(ws);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fname;
          a.click();
          URL.revokeObjectURL(url);
        } else {
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'Products');
          XLSX.writeFile(wb, fname);
        }
        setResultMsg(t('Downloaded {{name}}', { name: fname }));
        return;
      }

      const file = new File(Paths.cache, fname);
      if (format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        await file.write(csv);
      } else {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Products');
        const base64Out = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
        await file.write(base64Out, { encoding: 'base64' });
      }

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(file.uri, {
          mimeType:
            format === 'csv'
              ? 'text/csv'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: t('Save {{name}}', { name: fname }),
        });
      } else {
        setResultMsg(t('Saved template to {{uri}}', { uri: file.uri }));
      }
    } catch (err) {
      setErrorMsg((err as Error)?.message || t('Failed to export sample template.'));
    } finally {
      setDownloading(false);
    }
  };

  const handlePickSpreadsheet = async () => {
    setErrorMsg('');
    setResultMsg('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          '*/*',
        ],
        // On Android (especially Expo Go), copyToCacheDirectory writes to context.cacheDir
        // outside expo-file-system's scoped sandbox, triggering Missing READ permission.
        copyToCacheDirectory: Platform.OS === 'ios',
      });

      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setFileName(asset.name || 'products.xlsx');

      let workbook: XLSX.WorkBook;
      if (Platform.OS === 'web') {
        const buf = asset.file
          ? await asset.file.arrayBuffer()
          : await (await fetch(asset.uri)).arrayBuffer();
        workbook = XLSX.read(buf, { type: 'array' });
      } else {
        let bytes: Uint8Array;
        try {
          const file = new File(asset.uri);
          bytes = await file.bytes();
        } catch {
          bytes = await readUriBytesViaBlob(asset.uri);
        }
        workbook = XLSX.read(bytes, { type: 'array' });
      }

      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        setErrorMsg('The selected file contains no worksheet.');
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        workbook.Sheets[firstSheet],
        { defval: '' }
      );
      const { parsedProducts: valid, invalidRows: invalid } = parseBulkProductRows(rawRows);
      setParsedProducts(valid);
      setInvalidRows(invalid);
      if (valid.length === 0 && invalid.length === 0) {
        setErrorMsg('No product rows found in the first sheet.');
      }
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Could not read spreadsheet file.');
    }
  };

  const handleUpload = async () => {
    if (parsedProducts.length === 0) return;
    setUploading(true);
    setErrorMsg('');
    setResultMsg('');
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        createdCount?: number;
        updatedCount?: number;
        skippedCount?: number;
        message?: string;
      }>('/api/products/bulk', {
        method: 'POST',
        body: JSON.stringify({
          products: parsedProducts,
          updateIfExists,
        }),
      });

      if (!res.ok || !data?.success) {
        setErrorMsg(data?.message ? t(data.message) : t('Bulk upload failed on server.'));
        return;
      }

      const summary = t('Imported {{created}} new, {{updated}} updated, {{skipped}} skipped.', {
        created: data.createdCount ?? 0,
        updated: data.updatedCount ?? 0,
        skipped: data.skippedCount ?? 0,
      });
      handleClose();
      onSuccess?.(summary);
    } catch (err) {
      setErrorMsg((err as Error)?.message || t('Network error while uploading products.'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            r.modalCardStyle(true),
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={t('Bulk Product Import')}
            subtitle={t('Upload Excel (.xlsx / .xls) or CSV spreadsheets')}
            onClose={handleClose}
          />

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Step 1: Download Sample */}
            <View
              style={[
                styles.sectionCard,
                { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('1. Sample Template')}
              </Text>
              <Text style={[styles.sectionSub, { color: tokens.textMuted }]}>
                {t('Download the template with Variant Name, MRP, Selling Price, GST Rate, Stock, HSN & Barcode columns.')}
              </Text>
              <View style={styles.btnRow}>
                <ThemedButton
                  title={t('Sample .XLSX')}
                  variant="secondary"
                  icon="download-outline"
                  compact
                  loading={downloading}
                  onPress={() => handleDownloadSample('xlsx')}
                  style={{ flex: 1 }}
                />
                <ThemedButton
                  title={t('Sample .CSV')}
                  variant="secondary"
                  icon="document-text-outline"
                  compact
                  loading={downloading}
                  onPress={() => handleDownloadSample('csv')}
                  style={{ flex: 1 }}
                />
              </View>
            </View>

            {/* Step 2: Pick File */}
            <TouchableOpacity
              onPress={handlePickSpreadsheet}
              activeOpacity={0.75}
              style={[
                styles.dropZone,
                {
                  borderColor: tokens.palette.accentBorder,
                  backgroundColor: tokens.palette.accentSoft,
                },
              ]}
            >
              <ReactIcon icon={LuCloudUpload} size={30} color={tokens.palette.accent} />
              <Text style={[styles.dropTitle, { color: tokens.text }]}>
                {fileName ? t('Selected: {{name}}', { name: fileName }) : t('Tap to Choose .XLSX / .CSV File')}
              </Text>
              <Text style={[styles.dropSub, { color: tokens.textMuted }]}>
                {t('Duplicate product names with Variant Name auto-group into multi-variant products')}
              </Text>
            </TouchableOpacity>

            {/* Update toggle */}
            <View
              style={[
                styles.toggleRow,
                { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[styles.toggleTitle, { color: tokens.text }]}>
                  {t('Update Existing Products')}
                </Text>
                <Text style={[styles.toggleSub, { color: tokens.textMuted }]}>
                  {t('Match by barcode, SKU, or product name and update price & stock')}
                </Text>
              </View>
              <Switch value={updateIfExists} onValueChange={setUpdateIfExists} />
            </View>

            {errorMsg ? (
              <View
                style={[
                  styles.banner,
                  { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder },
                ]}
              >
                <ReactIcon icon={LuCircleAlert} size={16} color={tokens.roseText} />
                <Text style={[styles.bannerText, { color: tokens.roseText }]}>{errorMsg}</Text>
              </View>
            ) : null}

            {resultMsg ? (
              <View
                style={[
                  styles.banner,
                  { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder },
                ]}
              >
                <ReactIcon icon={LuCircleCheck} size={16} color={tokens.emeraldText} />
                <Text style={[styles.bannerText, { color: tokens.emeraldText }]}>{resultMsg}</Text>
              </View>
            ) : null}

            {/* Parsed Preview */}
            {parsedProducts.length > 0 && (
              <View
                style={[
                  styles.previewBox,
                  { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                ]}
              >
                <Text style={[styles.sectionTitle, { color: tokens.emeraldText }]}>
                  {t('Ready to Import: {{count}} Product(s)', { count: parsedProducts.length })}
                </Text>
                {parsedProducts.slice(0, 6).map((prod, idx) => (
                  <View
                    key={`${prod.name}-${idx}`}
                    style={[styles.previewRow, { borderTopColor: tokens.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.previewName, { color: tokens.text }]} numberOfLines={1}>
                        {prod.name}
                      </Text>
                      <Text style={[styles.previewMeta, { color: tokens.textMuted }]}>
                        {t('{{category}} • Stock: {{stock}} • GST {{gst}}%', {
                          category: prod.hasVariants
                            ? t('{{count}} variants', { count: prod.variants.length })
                            : t(prod.category || 'General'),
                          stock: prod.stock,
                          gst: prod.gstRate,
                        })}
                      </Text>
                    </View>
                    <Text style={[styles.previewPrice, { color: tokens.text }]}>
                      ₹{Number(prod.sellingPrice || 0).toFixed(0)}
                    </Text>
                  </View>
                ))}
                {parsedProducts.length > 6 && (
                  <Text style={[styles.moreText, { color: tokens.textMuted }]}>
                    {t('+ {{count}} more products...', { count: parsedProducts.length - 6 })}
                  </Text>
                )}
              </View>
            )}

            {/* Invalid Rows */}
            {invalidRows.length > 0 && (
              <View
                style={[
                  styles.previewBox,
                  { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder },
                ]}
              >
                <Text style={[styles.sectionTitle, { color: tokens.amberText }]}>
                  {t('Skipped Rows ({{count}})', { count: invalidRows.length })}
                </Text>
                {invalidRows.slice(0, 4).map((inv, idx) => (
                  <Text key={idx} style={[styles.invalidLine, { color: tokens.amberText }]}>
                    {t('Row {{row}}: {{reason}}', { row: inv.rowNumber, reason: inv.reason })}
                  </Text>
                ))}
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: tokens.border }]}>
            <ThemedButton
              title={t('Close')}
              variant="secondary"
              compact
              onPress={handleClose}
              style={{ flex: 1 }}
            />
            <ThemedButton
              title={
                parsedProducts.length > 0
                  ? t('Import ({{count}})', { count: parsedProducts.length })
                  : t('Import')
              }
              variant="emerald"
              icon="cloud-done-outline"
              compact
              loading={uploading}
              disabled={parsedProducts.length === 0}
              onPress={handleUpload}
              style={{ flex: 2 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 14,
  },
  sheet: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '90%',
  },
  body: {
    padding: 14,
    gap: 12,
  },
  sectionCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  sectionSub: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dropZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 5,
  },
  dropTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  dropSub: {
    fontSize: 11,
    textAlign: 'center',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  toggleSub: {
    fontSize: 11,
    marginTop: 2,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  previewBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
  },
  previewName: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  previewMeta: {
    fontSize: 11,
  },
  previewPrice: {
    fontSize: 13,
    fontWeight: '700',
  },
  moreText: {
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 2,
  },
  invalidLine: {
    fontSize: 11.5,
  },
  footer: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
});
