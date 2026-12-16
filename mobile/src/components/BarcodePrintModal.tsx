import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import Svg, { Rect } from 'react-native-svg';
import {
  LuChevronLeft,
  LuChevronRight,
  LuCircleCheck,
  LuCirclePlus,
  LuInfo,
  LuMinus,
  LuPlus,
  LuTrash2,
  LuTriangleAlert,
} from 'react-icons/lu';
import { ReactIcon } from './ReactIcon';
import { InventoryUnit, Product, StoreSettings } from '../types';
import { apiFetch } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { useResponsive } from '../utils/responsive';
import {
  BARCODE_SYMBOLOGIES,
  BarcodeSymbology,
  QR_MIN_RECOMMENDED_MM,
  buildQrModuleRuns,
  encodeBarcodeData,
} from '../utils/barcodeEncoder';
import {
  BarcodePrintOptions,
  BarcodeQueueItem,
  CustomLabelConfig,
  DEFAULT_CUSTOM_CONFIG,
  DEFAULT_PRINT_OPTIONS,
  FORMAT_CATEGORIES,
  FormatCategoryId,
  LABEL_FORMATS,
  LabelFormatPreset,
  TrackedUnitBarcodeRecord,
  buildBarcodePrintHtml,
  buildTrackedUnitQueueItems,
  expandPrintItems,
  formatLabelDate,
  getExpoPrintPageSizePt,
  mapInventoryUnitsToBarcodeRecords,
  mergeTrackedUnitRecords,
  replaceProductsWithTrackedUnitItems,
  resolveAdaptiveLabelMetrics,
  resolveBarcodeLabelDisplay,
  resolveLabelLayout,
  resolveQrSizeMm,
} from '../utils/barcodePrintHtml';
import {
  Badge,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  ThemedButton,
} from './UIPrimitives';
import { matchesMultiFilter } from '../utils/filterUtils';
import { normalizeTrackingType } from '../utils/unitTracking';
import { isStockTrackedProduct } from '../utils/productTypes';
import { useTranslation } from '../context/LanguageContext';

const STORAGE_KEY = 'ezo_barcode_print_prefs_v1';

export interface BarcodePrintModalProps {
  visible: boolean;
  onClose: () => void;
  products: Product[];
  initialProduct?: Product | null;
  settings?: StoreSettings | null;
}

function buildEntriesFromProduct(product: Product, defaultQty = 1): BarcodeQueueItem[] {
  const prodId = String(product.id || product._id || '');
  if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
    return product.variants.map((v, idx) => ({
      key: `${prodId}::${v.id || idx}`,
      productId: prodId,
      variantId: v.id || String(idx),
      name: product.name || 'Product',
      variantTitle: v.title || Object.values(v.options || {}).filter(Boolean).join(' / '),
      barcode: v.barcode || product.barcode || '',
      sku: v.sku || product.sku || '',
      sellingPrice: Number(v.sellingPrice ?? product.sellingPrice) || 0,
      originalPrice: Number(v.originalPrice ?? product.originalPrice) || 0,
      gstRate: Number(product.gstRate) || 0,
      isTaxInclusive:
        product.isTaxInclusive !== undefined
          ? Boolean(product.isTaxInclusive)
          : product.taxType !== 'exclusive',
      manufactureDate: product.manufactureDate || '',
      expiryDate: product.expiryDate || '',
      stock: Math.max(0, Number(v.stock) || 0),
      quantity: defaultQty,
    }));
  }

  return [
    {
      key: prodId,
      productId: prodId,
      variantId: '',
      name: product.name || 'Product',
      variantTitle: '',
      barcode: product.barcode || '',
      sku: product.sku || '',
      sellingPrice: Number(product.sellingPrice) || 0,
      originalPrice: Number(product.originalPrice) || 0,
      gstRate: Number(product.gstRate) || 0,
      isTaxInclusive:
        product.isTaxInclusive !== undefined
          ? Boolean(product.isTaxInclusive)
          : product.taxType !== 'exclusive',
      manufactureDate: product.manufactureDate || '',
      expiryDate: product.expiryDate || '',
      stock: Math.max(0, Number(product.stock) || 0),
      quantity: defaultQty,
    },
  ];
}

function formatPrice(val: number): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(2);
}

function printHtmlOnWeb(html: string) {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    const w = window.open('', '_blank', 'width=800,height=600');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 250);
    }
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 180);
}

function NativeLabelPreview({
  label,
  layout,
  options,
  storeName,
  scaleFactor = 1,
  cardWidthDp,
  cardHeightDp,
}: {
  label: BarcodeQueueItem;
  layout: LabelFormatPreset;
  options: BarcodePrintOptions;
  storeName: string;
  scaleFactor?: number;
  cardWidthDp?: number;
  cardHeightDp?: number;
}) {
  const { t } = useTranslation();
  const { effectiveBarcode, unitInfoText } = useMemo(
    () => resolveBarcodeLabelDisplay(label, options),
    [label, options]
  );
  const encoded = useMemo(
    () => encodeBarcodeData(effectiveBarcode, options.symbology),
    [effectiveBarcode, options.symbology]
  );
  const m = useMemo(
    () => resolveAdaptiveLabelMetrics(layout, label, options, storeName),
    [layout, label, options, storeName]
  );
  const mmToDp = 3.6 * scaleFactor;
  const widthDp = cardWidthDp ?? Math.max(36, Math.round(layout.labelWidthMm * mmToDp));
  const heightDp = cardHeightDp ?? Math.max(24, Math.round(layout.labelHeightMm * mmToDp));
  const padX = m.padXMm * mmToDp;
  const padY = m.padYMm * mmToDp;
  const ptToDp = 1.25 * scaleFactor;
  const lineGap = Math.max(0.5, m.lineGapMm * mmToDp);
  const isQr = encoded.kind === '2d' && Boolean(encoded.qr);
  const qrSizeDp = isQr ? resolveQrSizeMm(layout, m) * mmToDp : 0;
  const qrRuns = isQr ? buildQrModuleRuns(encoded) : [];
  const qrSpan = encoded.qr ? encoded.qr.size + encoded.qr.quietZone * 2 : 0;

  const productName = label.name || t('Product');
  const variantText = String(label.variantTitle || '').trim();
  const showVariant = Boolean(options.showVariant !== false && variantText);
  const sellingPrice = Number(label.sellingPrice) || 0;
  const originalPrice = Number(label.originalPrice) || 0;
  const showMrp = Boolean(options.showMrp && originalPrice > sellingPrice);
  const gstRate = Number(label.gstRate) || 0;
  const gstTag = label.isTaxInclusive !== false ? t('Incl. GST') : t('+{{rate}}% GST', { rate: gstRate });

  const storeSize = Math.max(2.5, m.storePt * ptToDp);
  const titleSize = Math.max(2.8, m.titlePt * ptToDp);
  const variantSize = Math.max(2.5, m.variantPt * ptToDp);
  const digitsSize = Math.max(2.8, m.digitsPt * ptToDp);
  const mrpSize = Math.max(2.5, m.mrpPt * ptToDp);
  const priceSize = Math.max(3.0, m.pricePt * ptToDp);
  const metaSize = Math.max(2.3, m.metaPt * ptToDp);
  const noFontPad = Platform.OS === 'android' ? ({ includeFontPadding: false } as const) : {};

  return (
    <View
      style={{
        width: widthDp,
        height: heightDp,
        paddingHorizontal: padX,
        paddingVertical: padY,
        backgroundColor: '#ffffff',
        borderWidth: scaleFactor < 0.7 ? 0.75 : 1,
        borderStyle: options.showBorder ? 'dashed' : 'solid',
        borderColor: options.showBorder ? '#64748b' : '#cbd5e1',
        justifyContent: 'space-between',
        overflow: 'hidden',
      }}
    >
      <View style={{ alignItems: 'center', flexShrink: 0, marginBottom: Math.max(0.5, m.topGapMm * mmToDp) }}>
        {options.showStoreName && storeName ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#000000',
              fontSize: storeSize,
              lineHeight: storeSize * 1.15,
              fontWeight: '700',
              textTransform: 'uppercase',
              letterSpacing: 0.3 * scaleFactor,
            }}
          >
            {storeName}
          </Text>
        ) : null}
        {options.showProductName ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#000000',
              fontSize: titleSize,
              lineHeight: titleSize * 1.15,
              fontWeight: '700',
              marginTop: lineGap,
            }}
          >
            {productName}
          </Text>
        ) : null}
        {showVariant ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#1e293b',
              fontSize: variantSize,
              lineHeight: variantSize * 1.15,
              fontWeight: '600',
              marginTop: lineGap,
            }}
          >
            {variantText}
          </Text>
        ) : null}
      </View>

      <View
        style={{
          flex: 1,
          minHeight: 0,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: Math.max(1, 1 * mmToDp),
          paddingVertical: Math.max(0.5, m.wrapPadYMm * mmToDp),
          overflow: 'hidden',
        }}
      >
        {isQr && encoded.qr ? (
          <View
            style={{
              width: qrSizeDp,
              height: qrSizeDp,
              flexShrink: 0,
            }}
          >
            <Svg width={qrSizeDp} height={qrSizeDp} viewBox={`0 0 ${qrSpan} ${qrSpan}`}>
              <Rect x={0} y={0} width={qrSpan} height={qrSpan} fill="#ffffff" />
              {qrRuns.map((r, idx) => (
                <Rect
                  key={idx}
                  x={r.x}
                  y={r.y}
                  width={r.width}
                  height={r.height}
                  fill="#000000"
                />
              ))}
            </Svg>
          </View>
        ) : encoded.runs.length > 0 ? (
          <View
            style={{
              width: '100%',
              flex: 1,
              minHeight: Math.max(6, Math.round(m.minBarMm * mmToDp)),
            }}
          >
            <Svg
              width="100%"
              height="100%"
              viewBox={`0 0 ${encoded.totalModules} 100`}
              preserveAspectRatio="none"
            >
              {encoded.runs.map((r, idx) => (
                <Rect key={idx} x={r.x} y={0} width={r.width} height={100} fill="#000000" />
              ))}
            </Svg>
          </View>
        ) : (
          <Text allowFontScaling={false} style={{ fontSize: Math.max(5, 7 * ptToDp), color: '#64748b' }}>
            {t('No Barcode')}
          </Text>
        )}
        {options.showBarcodeText ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#000000',
              fontSize: digitsSize,
              lineHeight: digitsSize * 1.12,
              fontWeight: '700',
              fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
              fontVariant: ['tabular-nums'],
              letterSpacing: 0.6 * scaleFactor,
              marginTop: lineGap,
              flexShrink: 0,
            }}
          >
            {encoded.displayCode}
          </Text>
        ) : null}
      </View>

      <View style={{ alignItems: 'center', flexShrink: 0, marginTop: Math.max(0.5, m.bottomGapMm * mmToDp) }}>
        {(options.showSellingPrice || showMrp) && (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: Math.max(2, 1.5 * mmToDp) }}>
            {showMrp ? (
              <Text
                allowFontScaling={false}
                style={{
                  ...noFontPad,
                  color: '#475569',
                  fontSize: mrpSize,
                  lineHeight: mrpSize * 1.15,
                  textDecorationLine: 'line-through',
                }}
              >
                {t('MRP ₹{{price}}', { price: formatPrice(originalPrice) })}
              </Text>
            ) : null}
            {options.showSellingPrice ? (
              <Text
                allowFontScaling={false}
                style={{
                  ...noFontPad,
                  color: '#000000',
                  fontSize: priceSize,
                  lineHeight: priceSize * 1.15,
                  fontWeight: '800',
                }}
              >
                ₹{formatPrice(sellingPrice)}
              </Text>
            ) : null}
          </View>
        )}
        {((options.showSku && label.sku) || options.showGst) && (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#334155',
              fontSize: metaSize,
              lineHeight: metaSize * 1.12,
              marginTop: lineGap,
            }}
          >
            {[
              options.showSku && label.sku ? t('SKU: {{sku}}', { sku: label.sku }) : '',
              options.showGst ? gstTag : '',
            ]
              .filter(Boolean)
              .join(' • ')}
          </Text>
        )}
        {unitInfoText ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#0f172a',
              fontSize: metaSize,
              lineHeight: metaSize * 1.12,
              fontWeight: '700',
              marginTop: lineGap,
            }}
          >
            {unitInfoText}
          </Text>
        ) : null}
        {options.showDates !== false && (label.manufactureDate || label.expiryDate) ? (
          <Text
            numberOfLines={1}
            allowFontScaling={false}
            style={{
              ...noFontPad,
              color: '#334155',
              fontSize: metaSize,
              lineHeight: metaSize * 1.12,
              marginTop: lineGap,
            }}
          >
            {[
              label.manufactureDate ? t('MFG: {{date}}', { date: formatLabelDate(label.manufactureDate) }) : '',
              label.expiryDate ? t('EXP: {{date}}', { date: formatLabelDate(label.expiryDate) }) : '',
            ]
              .filter(Boolean)
              .join('  ')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export default function BarcodePrintModal({
  visible,
  onClose,
  products,
  initialProduct = null,
  settings = null,
}: BarcodePrintModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const serialTrackingEnabled = settings?.enableSerialTracking === true;
  const [options, setOptions] = useState<BarcodePrintOptions>(DEFAULT_PRINT_OPTIONS);
  const [customConfig, setCustomConfig] = useState<CustomLabelConfig>(DEFAULT_CUSTOM_CONFIG);
  const [formatCategory, setFormatCategory] = useState<FormatCategoryId>('all');
  const [queueItems, setQueueItems] = useState<BarcodeQueueItem[]>([]);
  const [previewKey, setPreviewKey] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategories, setCatalogCategories] = useState<string[]>([]);
  const [catalogTrackingFilters, setCatalogTrackingFilters] = useState<string[]>([]);
  const [catalogInStockOnly, setCatalogInStockOnly] = useState(false);
  const [previewMode, setPreviewMode] = useState<'single' | 'sheet'>('single');
  const [previewPage, setPreviewPage] = useState(0);
  const [busyAction, setBusyAction] = useState<'print' | 'share' | 'save' | null>(null);
  const [feedback, setFeedback] = useState('');
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [loadingUnitLabels, setLoadingUnitLabels] = useState(false);
  const [loadedUnitRecords, setLoadedUnitRecords] = useState<TrackedUnitBarcodeRecord[]>([]);
  const wasVisibleRef = useRef(false);
  const productsRef = useRef(products);
  productsRef.current = products;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const queueItemsRef = useRef(queueItems);
  queueItemsRef.current = queueItems;
  const loadedUnitRecordsRef = useRef(loadedUnitRecords);
  loadedUnitRecordsRef.current = loadedUnitRecords;
  const sessionIdRef = useRef(0);
  const fetchedUnitsByProductRef = useRef<Map<string, TrackedUnitBarcodeRecord[]>>(new Map());
  const failedProductIdsRef = useRef<Set<string>>(new Set());
  const loadingProductIdsRef = useRef<Set<string>>(new Set());

  const trackedProductMap = useMemo(() => {
    const map = new Map<string, Product>();
    if (!serialTrackingEnabled) return map;
    for (const p of products || []) {
      if (p?.trackingType && p.trackingType !== 'none') {
        const pid = String(p.id || p._id || '');
        if (pid) map.set(pid, p);
      }
    }
    if (initialProduct?.trackingType && initialProduct.trackingType !== 'none') {
      const pid = String(initialProduct.id || initialProduct._id || '');
      if (pid) map.set(pid, initialProduct);
    }
    return map;
  }, [products, initialProduct, serialTrackingEnabled]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.options) setOptions((prev) => ({ ...prev, ...parsed.options }));
        if (parsed?.customConfig) setCustomConfig((prev) => ({ ...prev, ...parsed.customConfig }));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPrefsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ options, customConfig })).catch(() => {});
  }, [options, customConfig, prefsLoaded]);

  useEffect(() => {
    if (!visible) {
      wasVisibleRef.current = false;
      sessionIdRef.current += 1;
      loadingProductIdsRef.current.clear();
      setLoadingUnitLabels(false);
      return;
    }
    const justOpened = !wasVisibleRef.current;
    wasVisibleRef.current = true;
    if (!justOpened && !initialProduct) return;

    sessionIdRef.current += 1;
    fetchedUnitsByProductRef.current.clear();
    failedProductIdsRef.current.clear();
    loadingProductIdsRef.current.clear();
    setLoadingUnitLabels(false);
    loadedUnitRecordsRef.current = [];
    setLoadedUnitRecords([]);

    setFeedback('');
    setPreviewPage(0);
    const currentProducts = productsRef.current;
    if (initialProduct) {
      const entries = buildEntriesFromProduct(initialProduct, 1);
      queueItemsRef.current = entries;
      setQueueItems(entries);
      setPreviewKey(entries[0]?.key || '');
    } else if (currentProducts.length > 0) {
      const entries = buildEntriesFromProduct(currentProducts[0], 1);
      queueItemsRef.current = entries;
      setQueueItems(entries);
      setPreviewKey(entries[0]?.key || '');
    } else {
      queueItemsRef.current = [];
      setQueueItems([]);
      setPreviewKey('');
    }
  }, [visible, initialProduct]);

  useEffect(() => {
    return () => {
      sessionIdRef.current += 1;
    };
  }, []);

  const applyTrackedUnitRecords = (
    records: TrackedUnitBarcodeRecord[],
    targetProductIds: string[]
  ) => {
    if (!records || records.length === 0) return;
    const nextLoaded = mergeTrackedUnitRecords(loadedUnitRecordsRef.current, records);
    loadedUnitRecordsRef.current = nextLoaded;
    setLoadedUnitRecords(nextLoaded);

    const activeOptions = optionsRef.current;
    const built = buildTrackedUnitQueueItems(records, activeOptions);
    const prevQueue = queueItemsRef.current;
    const targetIdSet = new Set(targetProductIds.map((id) => String(id || '')));
    setQueueItems((prev) => {
      const next = replaceProductsWithTrackedUnitItems(prev, targetProductIds, built);
      queueItemsRef.current = next;
      return next;
    });

    if (built.length > 0) {
      setPreviewKey((prevKey) => {
        const existsInPrev = prevQueue.some((it) => it.key === prevKey);
        const wasReplaced = prevQueue.some(
          (it) =>
            it.key === prevKey &&
            !String(it.key || '').startsWith('unit_') &&
            targetIdSet.has(String(it.productId || ''))
        );
        if (!prevKey || !existsInPrev || wasReplaced) {
          return built[0].key;
        }
        return prevKey;
      });
      if (activeOptions.symbology === 'EAN13') {
        setOptions((prev) => (prev.symbology === 'EAN13' ? { ...prev, symbology: 'CODE128' } : prev));
      }
    } else if (
      activeOptions.showSrNo === false &&
      activeOptions.showImei1 === false &&
      activeOptions.showImei2 === false
    ) {
      setFeedback(t('Select at least one identifier (SR No., IMEI 1, or IMEI 2).'));
    } else {
      setFeedback(t('No matching SR No. / IMEI / Serial identifiers found for the selected options.'));
    }
  };

  useEffect(() => {
    if (!visible || !prefsLoaded || !serialTrackingEnabled) return;

    const pendingIds: string[] = [];
    const seenIds = new Set<string>();
    for (const item of queueItems) {
      const key = String(item?.key || '');
      if (key.startsWith('unit_')) continue;
      const pid = String(item?.productId || '');
      if (!pid || pid === 'draft-item' || seenIds.has(pid)) continue;
      if (!trackedProductMap.has(pid)) continue;
      seenIds.add(pid);
      pendingIds.push(pid);
    }

    if (pendingIds.length === 0) return;

    const cachedWithUnitsIds: string[] = [];
    const cachedRecords: TrackedUnitBarcodeRecord[] = [];
    const idsToFetch: string[] = [];

    for (const pid of pendingIds) {
      if (fetchedUnitsByProductRef.current.has(pid)) {
        const recs = fetchedUnitsByProductRef.current.get(pid) || [];
        if (recs.length > 0) {
          cachedWithUnitsIds.push(pid);
          cachedRecords.push(...recs);
        }
      } else if (!loadingProductIdsRef.current.has(pid) && !failedProductIdsRef.current.has(pid)) {
        idsToFetch.push(pid);
      }
    }

    if (cachedWithUnitsIds.length > 0) {
      applyTrackedUnitRecords(cachedRecords, cachedWithUnitsIds);
    }

    if (idsToFetch.length === 0) return;

    const reqSession = sessionIdRef.current;
    idsToFetch.forEach((pid) => loadingProductIdsRef.current.add(pid));
    setLoadingUnitLabels(true);

    (async () => {
      try {
        const usedLabel = t('Used');
        const fetchableIds = idsToFetch.filter((pid) => trackedProductMap.get(pid));
        let batchOk = true;
        const unitsByProduct = new Map<string, InventoryUnit[]>();
        if (fetchableIds.length > 0) {
          try {
            const { res, data } = await fetchAllPages<{ success?: boolean; units?: InventoryUnit[] }>(
              `/api/inventory-units?productIds=${encodeURIComponent(fetchableIds.join(','))}&status=in_stock`,
              'units'
            );
            if (!res.ok || !data?.success || !Array.isArray(data.units)) {
              batchOk = false;
            } else {
              for (const unit of data.units) {
                const key = String(unit?.productId || '');
                if (!key) continue;
                if (!unitsByProduct.has(key)) unitsByProduct.set(key, []);
                unitsByProduct.get(key)!.push(unit);
              }
            }
          } catch {
            batchOk = false;
          }
        }
        const results = idsToFetch.map((pid) => {
          const prod = trackedProductMap.get(pid);
          if (!prod) return { pid, ok: true, records: [] as TrackedUnitBarcodeRecord[] };
          if (!batchOk) return { pid, ok: false, records: [] as TrackedUnitBarcodeRecord[] };
          return {
            pid,
            ok: true,
            records: mapInventoryUnitsToBarcodeRecords(prod, unitsByProduct.get(pid) || [], usedLabel),
          };
        });

        if (sessionIdRef.current !== reqSession) return;

        const loadedIds: string[] = [];
        const newRecords: TrackedUnitBarcodeRecord[] = [];
        let anyFailed = false;

        for (const result of results) {
          if (result.ok) {
            fetchedUnitsByProductRef.current.set(result.pid, result.records);
            if (result.records.length > 0) {
              loadedIds.push(result.pid);
              newRecords.push(...result.records);
            }
          } else {
            failedProductIdsRef.current.add(result.pid);
            anyFailed = true;
          }
        }

        if (loadedIds.length > 0) {
          applyTrackedUnitRecords(newRecords, loadedIds);
        } else if (anyFailed) {
          setFeedback(t('Network error loading IMEI/Serial stickers.'));
        }
      } finally {
        idsToFetch.forEach((pid) => loadingProductIdsRef.current.delete(pid));
        if (sessionIdRef.current === reqSession) {
          setLoadingUnitLabels(loadingProductIdsRef.current.size > 0);
        }
      }
    })();
  }, [visible, prefsLoaded, serialTrackingEnabled, queueItems, trackedProductMap]);

  const layout = useMemo(
    () => resolveLabelLayout(options.formatId, customConfig),
    [options.formatId, customConfig]
  );

  const visibleFormats = useMemo(() => {
    if (formatCategory === 'all') return LABEL_FORMATS;
    return LABEL_FORMATS.filter((f) => f.category === formatCategory);
  }, [formatCategory]);

  const expandedLabels = useMemo(() => expandPrintItems(queueItems), [queueItems]);
  const storeName = (options.storeNameOverride || settings?.storeName || '').trim();

  const fallbackNotice = useMemo(() => {
    for (const item of queueItems) {
      if ((Number(item.quantity) || 0) <= 0) continue;
      const res = encodeBarcodeData(item.barcode, options.symbology);
      if (res.fallbackUsed && res.fallbackReason) return res.fallbackReason;
    }
    return '';
  }, [queueItems, options.symbology]);

  const catalogCategoryOptions = useMemo(() => {
    const cats = new Set<string>();
    products.forEach((p) => cats.add(p.category || 'General'));
    return Array.from(cats).sort().map((c) => ({ id: c, label: c }));
  }, [products]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!matchesMultiFilter(catalogCategories, p.category || 'General')) return false;
      if (catalogInStockOnly && isStockTrackedProduct(p) && (Number(p.stock) || 0) <= 0) return false;
      if (catalogTrackingFilters.length > 0 && !matchesMultiFilter(catalogTrackingFilters, normalizeTrackingType(p.trackingType || 'none'))) {
        return false;
      }
      if (!q) return true;
      const inProd =
        p.name?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q);
      const inVar =
        p.hasVariants &&
        p.variants?.some(
          (v) =>
            v.title?.toLowerCase().includes(q) ||
            v.barcode?.toLowerCase().includes(q) ||
            v.sku?.toLowerCase().includes(q)
        );
      return inProd || inVar;
    });
  }, [products, catalogSearch, catalogCategories, catalogInStockOnly, catalogTrackingFilters]);

  const updateItemQty = (key: string, nextQty: number) => {
    const clamped = Math.max(0, Math.min(500, Math.floor(Number(nextQty) || 0)));
    setQueueItems((prev) => prev.map((it) => (it.key === key ? { ...it, quantity: clamped } : it)));
  };

  const updateItemBarcode = (key: string, nextBarcode: string) => {
    setQueueItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, barcode: nextBarcode } : it))
    );
  };

  const removeItem = (key: string) => {
    const nextQueue = queueItemsRef.current.filter((it) => it.key !== key);
    queueItemsRef.current = nextQueue;
    setQueueItems(nextQueue);
    if (String(key || '').startsWith('unit_') && loadedUnitRecordsRef.current.length > 0) {
      const lastUnderscore = key.lastIndexOf('_');
      const unitPrefix = lastUnderscore > 0 ? key.slice(0, lastUnderscore + 1) : '';
      const unitBase = unitPrefix ? unitPrefix.slice('unit_'.length, -1) : '';
      if (unitPrefix && !nextQueue.some((it) => String(it.key || '').startsWith(unitPrefix))) {
        const filteredRecords = loadedUnitRecordsRef.current.filter(
          (rec) => String(rec?.unitId || rec?.serialNumber || rec?.srNo || rec?.imei2 || '') !== unitBase
        );
        loadedUnitRecordsRef.current = filteredRecords;
        setLoadedUnitRecords(filteredRecords);
      }
    }
  };

  const addProductToQueue = (product: Product) => {
    const prodId = String(product?.id || product?._id || '');
    const entries = buildEntriesFromProduct(product, 1);
    setQueueItems((prev) => {
      const hasUnitItems = Boolean(
        prodId && prev.some((i) => i.productId === prodId && String(i.key || '').startsWith('unit_'))
      );
      if (hasUnitItems) {
        return prev.map((i) =>
          i.productId === prodId && String(i.key || '').startsWith('unit_')
            ? { ...i, quantity: Math.min(500, (i.quantity || 0) + 1) }
            : i
        );
      }
      const next = [...prev];
      for (const entry of entries) {
        const idx = next.findIndex((i) => i.key === entry.key);
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: Math.min(500, (next[idx].quantity || 0) + 1) };
        } else {
          next.push(entry);
        }
      }
      return next;
    });
  };

  const handleAddAllFiltered = () => {
    const entries = filteredCatalog.flatMap((p) => buildEntriesFromProduct(p, 1));
    setQueueItems((prev) => {
      const map = new Map(prev.map((it) => [it.key, it]));
      const unitProductIds = new Set(
        prev
          .filter((it) => String(it.key || '').startsWith('unit_') && it.productId)
          .map((it) => String(it.productId))
      );
      for (const entry of entries) {
        if (unitProductIds.has(String(entry.productId || ''))) continue;
        if (!map.has(entry.key)) map.set(entry.key, entry);
      }
      return Array.from(map.values());
    });
  };

  const rebuildTrackedUnitQueue = (
    records: TrackedUnitBarcodeRecord[],
    nextOptions: BarcodePrintOptions
  ): number => {
    const currentQueue = queueItemsRef.current;
    const qtyByKey = new Map(currentQueue.map((it) => [it.key, Number(it.quantity) || 1]));
    const unitItems = buildTrackedUnitQueueItems(records, nextOptions, qtyByKey);
    const loadedProductIds = new Set(
      records.map((r) => String(r?.productId || '')).filter(Boolean)
    );
    const nonUnitItems = currentQueue.filter(
      (it) =>
        !String(it.key || '').startsWith('unit_') &&
        !loadedProductIds.has(String(it.productId || ''))
    );
    const nextQueue = [...unitItems, ...nonUnitItems];
    queueItemsRef.current = nextQueue;
    setQueueItems(nextQueue);
    if (nextQueue.length > 0 && !nextQueue.some((it) => it.key === previewKey)) {
      setPreviewKey(nextQueue[0].key);
    }
    return unitItems.length;
  };

  const updateUnitBarcodeOption = (patch: Partial<BarcodePrintOptions>) => {
    const nextOptions = { ...optionsRef.current, ...patch };
    optionsRef.current = nextOptions;
    setOptions(nextOptions);
    const currentRecords = loadedUnitRecordsRef.current;
    if (currentRecords.length > 0) {
      const count = rebuildTrackedUnitQueue(currentRecords, nextOptions);
      if (count > 0) {
        setFeedback((prev) =>
          prev === t('Select at least one identifier (SR No., IMEI 1, or IMEI 2).') ||
          prev === t('No matching SR No. / IMEI / Serial identifiers found for the selected options.')
            ? ''
            : prev
        );
      } else if (
        nextOptions.showSrNo === false &&
        nextOptions.showImei1 === false &&
        nextOptions.showImei2 === false
      ) {
        setFeedback(t('Select at least one identifier (SR No., IMEI 1, or IMEI 2).'));
      } else {
        setFeedback(t('No matching SR No. / IMEI / Serial identifiers found for the selected options.'));
      }
    }
  };

  const handleMatchStock = () => {
    setQueueItems((prev) =>
      prev.map((it) => ({
        ...it,
        quantity: it.stock > 0 ? Math.min(500, it.stock) : 1,
      }))
    );
  };

  const handlePrint = async () => {
    if (expandedLabels.length === 0) {
      setFeedback(t('Add at least 1 label copy to print.'));
      return;
    }
    setBusyAction('print');
    setFeedback('');
    try {
      const html = buildBarcodePrintHtml(queueItems, options, customConfig, settings?.storeName);
      if (Platform.OS === 'web') {
        printHtmlOnWeb(html);
        setFeedback(t('Opened print dialog for {{count}} label(s).', { count: expandedLabels.length }));
        return;
      }
      const { width, height } = getExpoPrintPageSizePt(layout, expandedLabels.length);
      await Print.printAsync({
        html,
        width,
        height,
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
      });
    } catch (err) {
      setFeedback((err as Error)?.message || t('Printing failed on this device.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePdf = async () => {
    if (expandedLabels.length === 0) {
      setFeedback(t('Add at least 1 label copy to share PDF.'));
      return;
    }
    setBusyAction('share');
    setFeedback('');
    try {
      const html = buildBarcodePrintHtml(queueItems, options, customConfig, settings?.storeName);
      if (Platform.OS === 'web') {
        printHtmlOnWeb(html);
        setFeedback(t('Use browser Print -> Save as PDF to export on web.'));
        return;
      }
      const { width, height } = getExpoPrintPageSizePt(layout, expandedLabels.length);
      const { uri } = await Print.printToFileAsync({
        html,
        width,
        height,
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
      });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: t('Share {{count}} Barcode Labels PDF', { count: expandedLabels.length }),
          UTI: 'com.adobe.pdf',
        });
        setFeedback(t('Barcode PDF shared.'));
      } else {
        setFeedback(t('PDF generated: {{uri}}', { uri }));
      }
    } catch (err) {
      setFeedback((err as Error)?.message || t('Failed to share PDF.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePdf = async () => {
    if (expandedLabels.length === 0) {
      setFeedback(t('Add at least 1 label copy to save PDF.'));
      return;
    }
    setBusyAction('save');
    setFeedback('');
    try {
      const html = buildBarcodePrintHtml(queueItems, options, customConfig, settings?.storeName);
      if (Platform.OS === 'web') {
        printHtmlOnWeb(html);
        setFeedback(t('Opened printable PDF view.'));
        return;
      }
      const { width, height } = getExpoPrintPageSizePt(layout, expandedLabels.length);
      const { uri } = await Print.printToFileAsync({
        html,
        width,
        height,
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
      });
      const safeTag = layout.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `Barcodes_${safeTag}_${expandedLabels.length}pcs.pdf`;
      const dest = new File(Paths.document, fileName);
      const src = new File(uri);
      await src.copy(dest);
      setFeedback(t('Saved PDF: {{fileName}}', { fileName }));
    } catch (err) {
      setFeedback((err as Error)?.message || t('Could not save PDF.'));
    } finally {
      setBusyAction(null);
    }
  };

  const firstSample: BarcodeQueueItem | null =
    queueItems.find((it) => it.key === previewKey) ||
    expandedLabels[0] ||
    queueItems[0] ||
    null;

  const singleScale = Math.min(1.85, Math.max(0.95, 210 / (layout.labelWidthMm * 3.6)));
  const previewQrSizeMm =
    options.symbology === 'QRCODE' && firstSample
      ? resolveQrSizeMm(
          layout,
          resolveAdaptiveLabelMetrics(layout, firstSample, options, storeName)
        )
      : 0;
  const sheetScale =
    layout.pageType === 'sheet'
      ? Math.min(0.42, 290 / (layout.pageWidthMm * 3.6))
      : Math.min(1.0, 260 / (layout.pageWidthMm * 3.6));

  const allPreviewLabels = expandedLabels.length > 0 ? expandedLabels : (firstSample ? [firstSample] : []);
  const previewPerPage =
    layout.pageType === 'sheet'
      ? Math.max(1, layout.cols * layout.rows)
      : layout.pageType === 'label-row'
      ? Math.max(1, layout.cols * 8)
      : 8;
  const totalPreviewPages = Math.max(1, Math.ceil(allPreviewLabels.length / previewPerPage));
  const activePreviewPage = Math.min(previewPage, totalPreviewPages - 1);
  const pagePreviewLabels = allPreviewLabels.slice(
    activePreviewPage * previewPerPage,
    (activePreviewPage + 1) * previewPerPage
  );
  const sheetCardW = Math.max(36, Math.round(layout.labelWidthMm * 3.6 * sheetScale));
  const sheetCardH = Math.max(24, Math.round(layout.labelHeightMm * 3.6 * sheetScale));
  const sheetGapX = Math.max(1.5, Math.round(layout.gapXMm * 3.6 * sheetScale));
  const sheetGapY = Math.max(
    1.5,
    Math.round(
      (layout.pageType === 'sheet' || layout.pageType === 'roll' ? layout.gapYMm : 2) *
        3.6 *
        sheetScale
    )
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardModalOverlay style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            r.modalCardStyle(true),
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={t('Barcode Label Print Studio')}
            subtitle={t('Thermal Stickers • 58mm/80mm Roll • A4 Sheet • All Formats')}
            onClose={onClose}
          />

          {/* Action Toolbar */}
          <View
            style={[
              styles.toolbar,
              { backgroundColor: tokens.cardSecondary, borderBottomColor: tokens.border },
            ]}
          >
            <ThemedButton
              title={t('Print')}
              variant="primary"
              icon="print-outline"
              compact
              loading={busyAction === 'print'}
              disabled={expandedLabels.length === 0}
              onPress={handlePrint}
            />
            <ThemedButton
              title={t('Share PDF')}
              variant="emerald"
              icon="share-outline"
              compact
              loading={busyAction === 'share'}
              disabled={expandedLabels.length === 0}
              onPress={handleSharePdf}
            />
            <ThemedButton
              title={t('Save PDF')}
              variant="secondary"
              icon="download-outline"
              compact
              loading={busyAction === 'save'}
              disabled={expandedLabels.length === 0}
              onPress={handleSavePdf}
            />
            <View style={{ marginLeft: 'auto' }}>
              <Badge label={t('{{count}} Labels', { count: expandedLabels.length })} tone="accent" />
            </View>
          </View>

          {feedback ? (
            <View
              style={[
                styles.feedbackBanner,
                { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder },
              ]}
            >
              <ReactIcon icon={LuInfo} size={15} color={tokens.blueText} />
              <Text style={[styles.feedbackText, { color: tokens.blueText }]}>{feedback}</Text>
            </View>
          ) : null}

          <KeyboardAwareScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ padding: 14, gap: 14 }}
          >
            {/* 1. Live Preview */}
            <View
              style={[
                styles.previewSection,
                { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
              ]}
            >
              <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
                <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                  {t('Live Label Preview ({{name}})', { name: layout.shortName })}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {previewMode === 'sheet' && totalPreviewPages > 1 ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: tokens.borderStrong,
                        backgroundColor: tokens.card,
                        paddingHorizontal: 2,
                      }}
                    >
                      <TouchableOpacity
                        disabled={activePreviewPage === 0}
                        onPress={() =>
                          setPreviewPage((p) =>
                            Math.max(0, Math.min(p, totalPreviewPages - 1) - 1)
                          )
                        }
                        style={{ padding: 4, opacity: activePreviewPage === 0 ? 0.35 : 1 }}
                      >
                        <ReactIcon icon={LuChevronLeft} size={12} color={tokens.text} />
                      </TouchableOpacity>
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '700',
                          color: tokens.text,
                          paddingHorizontal: 3,
                        }}
                      >
                        {activePreviewPage + 1}/{totalPreviewPages}
                      </Text>
                      <TouchableOpacity
                        disabled={activePreviewPage >= totalPreviewPages - 1}
                        onPress={() =>
                          setPreviewPage((p) =>
                            Math.min(
                              totalPreviewPages - 1,
                              Math.min(p, totalPreviewPages - 1) + 1
                            )
                          )
                        }
                        style={{
                          padding: 4,
                          opacity: activePreviewPage >= totalPreviewPages - 1 ? 0.35 : 1,
                        }}
                      >
                        <ReactIcon icon={LuChevronRight} size={12} color={tokens.text} />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  {(['single', 'sheet'] as const).map((mode) => (
                    <TouchableOpacity
                      key={mode}
                      onPress={() => setPreviewMode(mode)}
                      style={[
                        styles.miniTab,
                        {
                          backgroundColor:
                            previewMode === mode ? tokens.palette.accent : tokens.card,
                          borderColor:
                            previewMode === mode ? tokens.palette.accent : tokens.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: '700',
                          color: previewMode === mode ? tokens.palette.accentFg : tokens.text,
                        }}
                      >
                        {mode === 'single' ? t('Single') : t('Page')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.previewCanvas}
              >
                {!firstSample ? (
                  <Text style={{ fontSize: 12, color: tokens.textMuted, textAlign: 'center', padding: 16 }}>
                    {t('No products in print queue. Add products below.')}
                  </Text>
                ) : previewMode === 'single' ? (
                  <NativeLabelPreview
                    label={firstSample}
                    layout={layout}
                    options={options}
                    storeName={storeName}
                    scaleFactor={singleScale}
                  />
                ) : (
                  <View
                    style={{
                      backgroundColor: '#ffffff',
                      paddingHorizontal: Math.max(4, Math.round(layout.marginXMm * 3.6 * sheetScale)),
                      paddingVertical: Math.max(4, Math.round(layout.marginYMm * 3.6 * sheetScale)),
                      borderWidth: 1,
                      borderColor: '#cbd5e1',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        width:
                          layout.cols * sheetCardW +
                          Math.max(0, layout.cols - 1) * sheetGapX,
                        columnGap: sheetGapX,
                        rowGap: sheetGapY,
                      }}
                    >
                      {pagePreviewLabels.map((lbl, idx) => (
                        <NativeLabelPreview
                          key={`${lbl.key}-${activePreviewPage}-${idx}`}
                          label={lbl}
                          layout={layout}
                          options={options}
                          storeName={storeName}
                          scaleFactor={sheetScale}
                          cardWidthDp={sheetCardW}
                          cardHeightDp={sheetCardH}
                        />
                      ))}
                    </View>
                  </View>
                )}
              </ScrollView>
            </View>

            {/* 2. Paper / Label Format */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('1. Paper / Label Format')}
              </Text>
              <HorizontalChips
                options={FORMAT_CATEGORIES}
                selected={formatCategory}
                onSelect={(id) => {
                  const cat = id as FormatCategoryId;
                  setFormatCategory(cat);
                  if (cat === 'custom') {
                    setOptions((prev) => ({ ...prev, formatId: 'custom' }));
                  }
                }}
              />
              <View style={{ gap: 6 }}>
                {visibleFormats.map((fmt) => {
                  const active = options.formatId === fmt.id;
                  return (
                    <TouchableOpacity
                      key={fmt.id}
                      onPress={() =>
                        setOptions((prev) => ({
                          ...prev,
                          formatId: fmt.id,
                          showBorder: fmt.category === 'thermal-roll' ? true : prev.showBorder,
                        }))
                      }
                      style={[
                        styles.formatCard,
                        {
                          backgroundColor: active ? tokens.palette.accentSoft : tokens.card,
                          borderColor: active ? tokens.palette.accent : tokens.border,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: '700',
                            color: active ? tokens.palette.accent : tokens.text,
                          }}
                        >
                          {fmt.name}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: tokens.textMuted, marginTop: 1 }}>
                          {fmt.desc}
                        </Text>
                      </View>
                      {active ? (
                        <ReactIcon icon={LuCircleCheck} size={18} color={tokens.palette.accent} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {options.formatId === 'custom' && (
                <View
                  style={[
                    styles.customBox,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <HorizontalChips
                    options={[
                      { id: 'label', label: t('Direct Thermal Roll') },
                      { id: 'a4', label: t('Fit on A4 Sheet') },
                    ]}
                    selected={customConfig.pageTarget}
                    onSelect={(id) =>
                      setCustomConfig((c) => ({ ...c, pageTarget: id === 'a4' ? 'a4' : 'label' }))
                    }
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <LabeledInput
                      label={t('Width (mm)')}
                      keyboardType="numeric"
                      value={String(customConfig.labelWidthMm)}
                      onChangeText={(v) =>
                        setCustomConfig((c) => ({ ...c, labelWidthMm: Number(v) || 0 }))
                      }
                      containerStyle={{ flex: 1 }}
                    />
                    <LabeledInput
                      label={t('Height (mm)')}
                      keyboardType="numeric"
                      value={String(customConfig.labelHeightMm)}
                      onChangeText={(v) =>
                        setCustomConfig((c) => ({ ...c, labelHeightMm: Number(v) || 0 }))
                      }
                      containerStyle={{ flex: 1 }}
                    />
                    <LabeledInput
                      label={t('Cols')}
                      keyboardType="numeric"
                      value={String(customConfig.cols)}
                      onChangeText={(v) =>
                        setCustomConfig((c) => ({ ...c, cols: Number(v) || 1 }))
                      }
                      containerStyle={{ flex: 0.7 }}
                    />
                  </View>
                </View>
              )}
            </View>

            {/* 3. Barcode Symbology */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('2. Barcode Symbology Format')}
              </Text>
              <HorizontalChips
                options={BARCODE_SYMBOLOGIES.map((s) => ({ id: s.id, label: s.label }))}
                selected={options.symbology}
                onSelect={(id) =>
                  setOptions((prev) => ({ ...prev, symbology: id as BarcodeSymbology }))
                }
              />
              {options.symbology === 'QRCODE' &&
              previewQrSizeMm > 0 &&
              previewQrSizeMm < QR_MIN_RECOMMENDED_MM ? (
                <View
                  style={[
                    styles.warnBanner,
                    { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder },
                  ]}
                >
                  <ReactIcon icon={LuTriangleAlert} size={14} color={tokens.amberText} />
                  <Text style={{ fontSize: 11, color: tokens.amberText, flex: 1 }}>
                    {t(
                      'QR code area is {{size}} mm. Use a larger label or hide extra fields for reliable scanning.',
                      { size: previewQrSizeMm }
                    )}
                  </Text>
                </View>
              ) : null}
              {fallbackNotice ? (
                <View
                  style={[
                    styles.warnBanner,
                    { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder },
                  ]}
                >
                  <ReactIcon icon={LuTriangleAlert} size={14} color={tokens.amberText} />
                  <Text style={{ fontSize: 11, color: tokens.amberText, flex: 1 }}>
                    {fallbackNotice}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* 4. Label Fields & Store Header */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('3. Label Content Options')}
              </Text>
              <LabeledInput
                label={t('Label Header (Store Name)')}
                value={options.storeNameOverride}
                onChangeText={(v) => setOptions((prev) => ({ ...prev, storeNameOverride: v }))}
                placeholder={settings?.storeName || t('Store Name')}
              />
              <View style={styles.toggleGrid}>
                {(
                  [
                    { key: 'showStoreName', label: 'Store Name' },
                    { key: 'showProductName', label: 'Product Name' },
                    { key: 'showVariant', label: 'Variant Name' },
                    { key: 'showSellingPrice', label: 'Selling Price' },
                    { key: 'showMrp', label: 'MRP (Strike)' },
                    { key: 'showBarcodeText', label: 'Barcode Digits' },
                    { key: 'showSku', label: 'SKU Code' },
                    { key: 'showGst', label: 'GST Tag' },
                    { key: 'showDates', label: 'Mfg / Exp Dates' },
                    { key: 'showBorder', label: 'Cut Border' },
                  ] as const
                ).map((item) => (
                  <View
                    key={item.key}
                    style={[
                      styles.toggleItem,
                      {
                        width: r.isSmallPhone ? '100%' : r.isTabletOrDesktop ? '32%' : '48%',
                        backgroundColor: tokens.cardSecondary,
                        borderColor: tokens.border,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.text, flex: 1 }}>
                      {t(item.label)}
                    </Text>
                    <Switch
                      value={
                        item.key === 'showVariant' || item.key === 'showDates'
                          ? options[item.key] !== false
                          : Boolean(options[item.key])
                      }
                      onValueChange={(val) => setOptions((prev) => ({ ...prev, [item.key]: val }))}
                    />
                  </View>
                ))}
              </View>

              {serialTrackingEnabled && (loadingUnitLabels || loadedUnitRecords.length > 0) && (
                <View
                  style={{
                    gap: 8,
                    padding: 10,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: tokens.borderStrong,
                    backgroundColor: tokens.cardSecondary,
                    marginTop: 4,
                  }}
                >
                  <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.text }}>
                      {t('SR No. / IMEI / AC Sticker Mode')}
                    </Text>
                    {loadingUnitLabels ? (
                      <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.palette.accent }}>
                        {t('Loading Units...')}
                      </Text>
                    ) : null}
                  </View>
                  <HorizontalChips
                    options={[
                      { id: 'combined', label: t('Combined (1 Sticker)') },
                      { id: 'separate', label: t('Separate Barcodes') },
                    ]}
                    selected={options.unitBarcodeMode || 'combined'}
                    onSelect={(val) =>
                      updateUnitBarcodeOption({
                        unitBarcodeMode: val === 'separate' ? 'separate' : 'combined',
                      })
                    }
                  />
                  <View style={styles.toggleGrid}>
                    {(
                      [
                        { key: 'showSrNo', label: 'SR No.' },
                        { key: 'showImei1', label: 'IMEI 1 / Indoor' },
                        { key: 'showImei2', label: 'IMEI 2 / Outdoor' },
                      ] as const
                    ).map((fieldToggle) => (
                      <View
                        key={fieldToggle.key}
                        style={[
                          styles.toggleItem,
                          {
                            width: r.isSmallPhone ? '100%' : '32%',
                            backgroundColor: tokens.card,
                            borderColor: tokens.border,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.text, flex: 1 }}>
                          {t(fieldToggle.label)}
                        </Text>
                        <Switch
                          value={options[fieldToggle.key] !== false}
                          onValueChange={(val) => updateUnitBarcodeOption({ [fieldToggle.key]: val })}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>

            {/* 5. Selected Products & Copies Queue */}
            <View style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                  {t('4. Products & Copies ({{count}})', { count: queueItems.length })}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <ThemedButton
                    title={t('Match Stock')}
                    variant="secondary"
                    compact
                    onPress={handleMatchStock}
                    disabled={queueItems.length === 0}
                  />
                  <ThemedButton
                    title={t('Clear')}
                    variant="danger"
                    compact
                    onPress={() => {
                      queueItemsRef.current = [];
                      setQueueItems([]);
                      loadedUnitRecordsRef.current = [];
                      setLoadedUnitRecords([]);
                    }}
                    disabled={queueItems.length === 0}
                  />
                </View>
              </View>

              {queueItems.length === 0 ? (
                <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
                  {t('Queue is empty. Tap any product below to add labels.')}
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {queueItems.map((item) => (
                    <TouchableOpacity
                      key={item.key}
                      activeOpacity={0.85}
                      onPress={() => setPreviewKey(item.key)}
                      style={[
                        styles.queueRow,
                        {
                          backgroundColor: tokens.cardSecondary,
                          borderColor:
                            firstSample?.key === item.key ? tokens.palette.accent : tokens.border,
                        },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}
                          >
                            {item.name}
                          </Text>
                          {item.variantTitle ? <Badge label={item.variantTitle} tone="purple" /> : null}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <TextInput
                            value={item.barcode}
                            onChangeText={(val) => updateItemBarcode(item.key, val)}
                            placeholder={t('Barcode')}
                            placeholderTextColor={tokens.textMuted}
                            style={[
                              styles.barcodeInlineInput,
                              {
                                color: tokens.text,
                                backgroundColor: tokens.inputBg,
                                borderColor: tokens.borderStrong,
                              },
                            ]}
                          />
                          <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                            ₹{formatPrice(item.sellingPrice)}
                          </Text>
                        </View>
                        {resolveBarcodeLabelDisplay(item, options).unitInfoText ? (
                          <Text numberOfLines={1} style={{ fontSize: 10.5, color: tokens.palette.accent, fontWeight: '600' }}>
                            {resolveBarcodeLabelDisplay(item, options).unitInfoText}
                          </Text>
                        ) : null}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => updateItemQty(item.key, (item.quantity || 0) - 1)}
                          style={[styles.qtyBtn, { borderColor: tokens.borderStrong }]}
                        >
                          <ReactIcon icon={LuMinus} size={14} color={tokens.text} />
                        </TouchableOpacity>
                        <TextInput
                          keyboardType="numeric"
                          value={String(item.quantity)}
                          onChangeText={(v) => updateItemQty(item.key, Number(v) || 0)}
                          style={[
                            styles.qtyInput,
                            {
                              color: tokens.text,
                              backgroundColor: tokens.inputBg,
                              borderColor: tokens.borderStrong,
                            },
                          ]}
                        />
                        <TouchableOpacity
                          onPress={() => updateItemQty(item.key, (item.quantity || 0) + 1)}
                          style={[styles.qtyBtn, { borderColor: tokens.borderStrong }]}
                        >
                          <ReactIcon icon={LuPlus} size={14} color={tokens.text} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => removeItem(item.key)} style={{ padding: 4 }}>
                          <ReactIcon icon={LuTrash2} size={16} color={tokens.roseText} />
                        </TouchableOpacity>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Add More Products */}
              <View style={{ gap: 6, marginTop: 4 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      value={catalogSearch}
                      onChangeText={setCatalogSearch}
                      leftIcon="search-outline"
                      placeholder={t('Add more products by name or barcode...')}
                    />
                  </View>
                  <ThemedButton
                    title={t('+ All ({{count}})', { count: filteredCatalog.length })}
                    variant="secondary"
                    compact
                    onPress={handleAddAllFiltered}
                    disabled={filteredCatalog.length === 0}
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <View style={{ flex: 1, minWidth: 130 }}>
                    <MultiSelectFilterField
                      label={t('Category')}
                      allLabel={t('All Categories')}
                      searchable
                      selected={catalogCategories}
                      onChange={setCatalogCategories}
                      options={catalogCategoryOptions}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 120 }}>
                    <MultiSelectFilterField
                      label={t('Tracking')}
                      allLabel={t('All Tracking')}
                      selected={catalogTrackingFilters}
                      onChange={setCatalogTrackingFilters}
                      options={[
                        { id: 'none', label: t('Standard') },
                        { id: 'imei', label: t('Mobile IMEI') },
                        { id: 'dual_serial', label: t('AC Dual Serial') },
                        { id: 'serial', label: t('TV / Serial') },
                      ]}
                    />
                  </View>
                  <TouchableOpacity
                    onPress={() => setCatalogInStockOnly((v) => !v)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 9,
                      borderWidth: 1,
                      backgroundColor: catalogInStockOnly ? tokens.emeraldBg : tokens.card,
                      borderColor: catalogInStockOnly ? tokens.emeraldBorder : tokens.border,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: catalogInStockOnly ? tokens.emeraldText : tokens.textSecondary }}>
                      {t('In Stock Only')}
                    </Text>
                  </TouchableOpacity>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
                >
                  {filteredCatalog.slice(0, 20).map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => addProductToQueue(p)}
                      style={[
                        styles.addChip,
                        { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
                      ]}
                    >
                      <ReactIcon icon={LuCirclePlus} size={14} color={tokens.palette.accent} />
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 11.5, fontWeight: '600', color: tokens.text, maxWidth: 140 }}
                      >
                        {p.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 10,
  },
  sheet: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '94%',
    flexShrink: 1,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  feedbackText: { fontSize: 11.5, fontWeight: '600', flex: 1 },
  previewSection: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  previewCanvas: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: { fontSize: 12.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  miniTab: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  formatCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  customBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 10,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  toggleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleItem: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  queueRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  barcodeInlineInput: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    fontSize: 11,
    minWidth: 112,
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  qtyBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    width: 38,
    height: 26,
    borderWidth: 1,
    borderRadius: 6,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    paddingVertical: 0,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
});
