import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuCircleAlert,
  LuBarcode,
  LuCheck,
  LuChevronLeft,
  LuChevronRight,
  LuDownload,
  LuLayers,
  LuMinus,
  LuPlus,
  LuPrinter,
  LuSearch,
  LuSettings2,
  LuSparkles,
  LuTrash2,
  LuX
} from 'react-icons/lu';
import {
  BARCODE_SYMBOLOGIES,
  DEFAULT_CUSTOM_CONFIG,
  DEFAULT_PRINT_OPTIONS,
  FORMAT_CATEGORIES,
  LABEL_FORMATS,
  QR_MIN_RECOMMENDED_MM,
  buildQrSvgMarkup,
  buildTrackedUnitQueueItems,
  encodeBarcodeData,
  expandPrintItems,
  formatLabelDate,
  generateBarcodePdfWeb,
  mapInventoryUnitsToBarcodeRecords,
  mergeTrackedUnitRecords,
  printBarcodeLabelsWeb,
  replaceProductsWithTrackedUnitItems,
  resolveAdaptiveLabelMetrics,
  resolveBarcodeLabelDisplay,
  resolveLabelLayout,
  resolveQrSizeMm,
} from '../utils/barcodePrint';
import { matchesMultiFilter } from '../../shared/filterUtils';
import { normalizeTrackingType } from '../../shared/unitTracking';
import { isStockTrackedProduct } from '../../shared/productTypes';
import MultiSelectFilter from './common/MultiSelectFilter';
import { VirtualizedList } from './common/VirtualizedList';
import { useTranslation } from '../context/LanguageContext';

const STORAGE_KEY = 'ezo_barcode_print_prefs_v1';

function buildEntriesFromProduct(product, defaultQty = 1) {
  if (!product) return [];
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

function formatPrice(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(2);
}

const MM_TO_PX = 3.7795;

function BarcodePreviewCard({ label, layout, options, storeName, scaleFactor = 1, exactSize = false }) {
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
  const isQr = encoded.kind === '2d' && Boolean(encoded.qr);
  const qrSvg = useMemo(() => (isQr ? buildQrSvgMarkup(encoded) : ''), [encoded, isQr]);
  const qrSizeMm = useMemo(() => (isQr ? resolveQrSizeMm(layout, m) : 0), [isQr, layout, m]);
  const productName = label.name || t('Product');
  const variantText = String(label.variantTitle || '').trim();
  const showVariant = Boolean(options.showVariant !== false && variantText);
  const sellingPrice = Number(label.sellingPrice) || 0;
  const originalPrice = Number(label.originalPrice) || 0;
  const showMrp = Boolean(options.showMrp && originalPrice > sellingPrice);
  const gstRate = Number(label.gstRate) || 0;
  const gstTag = label.isTaxInclusive !== false ? t('Incl. GST') : t('+{{rate}}% GST', { rate: gstRate });

  const mmToPx = MM_TO_PX * scaleFactor;
  const widthPx = exactSize
    ? layout.labelWidthMm * mmToPx
    : Math.round(layout.labelWidthMm * mmToPx);
  const heightPx = exactSize
    ? layout.labelHeightMm * mmToPx
    : Math.round(layout.labelHeightMm * mmToPx);
  const ptToPx = 1.3333 * scaleFactor;

  return (
    <div
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        padding: `${m.padYMm * mmToPx}px ${m.padXMm * mmToPx}px`,
        backgroundColor: '#ffffff',
        color: '#000000',
        border: options.showBorder ? '1.5px dashed #64748b' : '1px solid #cbd5e1',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        overflow: 'hidden',
        fontFamily: "'Roboto', sans-serif",
      }}
    >
      <div style={{ textAlign: 'center', flexShrink: 0, marginBottom: `${m.topGapMm * mmToPx}px` }}>
        {options.showStoreName && storeName && (
          <div
            style={{
              fontSize: `${(m.storePt * ptToPx).toFixed(2)}px`,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.15,
            }}
          >
            {storeName}
          </div>
        )}
        {options.showProductName && (
          <div
            style={{
              fontSize: `${(m.titlePt * ptToPx).toFixed(2)}px`,
              fontWeight: 700,
              color: '#000000',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.15,
              marginTop: `${m.lineGapMm * mmToPx}px`,
            }}
          >
            {productName}
          </div>
        )}
        {showVariant && (
          <div
            style={{
              fontSize: `${(m.variantPt * ptToPx).toFixed(2)}px`,
              fontWeight: 600,
              color: '#1e293b',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              lineHeight: 1.15,
              marginTop: `${m.lineGapMm * mmToPx}px`,
            }}
          >
            {variantText}
          </div>
        )}
      </div>

      <div
        style={{
          flex: '1 1 0%',
          minHeight: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: `${m.wrapPadYMm * mmToPx}px ${1 * mmToPx}px`,
        }}
      >
        {isQr && qrSvg ? (
          <div
            style={{
              width: `${(qrSizeMm * mmToPx).toFixed(2)}px`,
              height: `${(qrSizeMm * mmToPx).toFixed(2)}px`,
              maxWidth: '100%',
              flexShrink: 0,
              overflow: 'hidden',
            }}
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
        ) : encoded.runs.length > 0 ? (
          <div
            style={{
              position: 'relative',
              width: '100%',
              flex: '1 1 0%',
              minHeight: `${(m.minBarMm * mmToPx).toFixed(2)}px`,
              maxHeight: '100%',
              overflow: 'hidden',
            }}
          >
            <svg
              viewBox={`0 0 ${encoded.totalModules} 100`}
              preserveAspectRatio="none"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                display: 'block',
              }}
              fill="#000000"
            >
              {encoded.runs.map((r, idx) => (
                <rect key={idx} x={r.x} y={0} width={r.width} height={100} />
              ))}
            </svg>
          </div>
        ) : (
          <div
            style={{
              fontSize: `${Math.max(6, 7 * ptToPx).toFixed(2)}px`,
              color: '#64748b',
              border: '1px dashed #cbd5e1',
              padding: '2px 6px',
            }}
          >
            {t('No Barcode')}
          </div>
        )}
        {options.showBarcodeText && (
          <div
            style={{
              flexShrink: 0,
              fontFamily: "'Roboto', sans-serif",
              fontWeight: 700,
              fontSize: `${(m.digitsPt * ptToPx).toFixed(2)}px`,
              letterSpacing: '0.06em',
              lineHeight: 1.1,
              marginTop: `${m.lineGapMm * mmToPx}px`,
              whiteSpace: 'nowrap',
            }}
          >
            {encoded.displayCode}
          </div>
        )}
      </div>

      <div style={{ textAlign: 'center', flexShrink: 0, marginTop: `${m.bottomGapMm * mmToPx}px` }}>
        {(options.showSellingPrice || showMrp) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'center',
              gap: `${1.5 * mmToPx}px`,
              lineHeight: 1.15,
            }}
          >
            {showMrp && (
              <span
                style={{
                  fontSize: `${(m.mrpPt * ptToPx).toFixed(2)}px`,
                  textDecoration: 'line-through',
                  color: '#475569',
                }}
              >
                {t('MRP')} ₹{formatPrice(originalPrice)}
              </span>
            )}
            {options.showSellingPrice && (
              <span
                style={{
                  fontSize: `${(m.pricePt * ptToPx).toFixed(2)}px`,
                  fontWeight: 800,
                }}
              >
                ₹{formatPrice(sellingPrice)}
              </span>
            )}
          </div>
        )}
        {((options.showSku && label.sku) || options.showGst) && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: `${2 * mmToPx}px`,
              fontSize: `${(m.metaPt * ptToPx).toFixed(2)}px`,
              color: '#334155',
              lineHeight: 1.1,
              marginTop: `${m.lineGapMm * mmToPx}px`,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {options.showSku && label.sku && <span>{t('SKU')}: {label.sku}</span>}
            {options.showGst && <span>{gstTag}</span>}
          </div>
        )}
        {unitInfoText && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              fontSize: `${(m.metaPt * ptToPx).toFixed(2)}px`,
              fontWeight: 700,
              color: '#0f172a',
              lineHeight: 1.1,
              marginTop: `${m.lineGapMm * mmToPx}px`,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <span>{unitInfoText}</span>
          </div>
        )}
        {options.showDates !== false && (label.manufactureDate || label.expiryDate) && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: `${2 * mmToPx}px`,
              fontSize: `${(m.metaPt * ptToPx).toFixed(2)}px`,
              color: '#334155',
              lineHeight: 1.1,
              marginTop: `${m.lineGapMm * mmToPx}px`,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {label.manufactureDate && <span>{t('MFG')}: {formatLabelDate(label.manufactureDate)}</span>}
            {label.expiryDate && <span>{t('EXP')}: {formatLabelDate(label.expiryDate)}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export default function BarcodePrintModal({
  isOpen,
  onClose,
  products = [],
  initialProduct = null,
  settings = null,
}) {
  const { t } = useTranslation();
  const serialTrackingEnabled = settings?.enableSerialTracking === true;
  const [options, setOptions] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_PRINT_OPTIONS, ...(parsed.options || {}) };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_PRINT_OPTIONS;
  });

  const [customConfig, setCustomConfig] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_CUSTOM_CONFIG, ...(parsed.customConfig || {}) };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_CUSTOM_CONFIG;
  });

  const [formatCategory, setFormatCategory] = useState('all');
  const [queueItems, setQueueItems] = useState([]);
  const [previewKey, setPreviewKey] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategories, setCatalogCategories] = useState([]);
  const [catalogTrackingFilters, setCatalogTrackingFilters] = useState([]);
  const [catalogInStockOnly, setCatalogInStockOnly] = useState(false);
  const [previewMode, setPreviewMode] = useState('single'); // 'single' | 'sheet'
  const [previewPage, setPreviewPage] = useState(0);
  const [statusMsg, setStatusMsg] = useState(null);
  const [loadingUnitLabels, setLoadingUnitLabels] = useState(false);
  const [loadedUnitRecords, setLoadedUnitRecords] = useState([]);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const queueItemsRef = useRef(queueItems);
  queueItemsRef.current = queueItems;
  const loadedUnitRecordsRef = useRef(loadedUnitRecords);
  loadedUnitRecordsRef.current = loadedUnitRecords;
  const sessionIdRef = useRef(0);
  const fetchedUnitsByProductRef = useRef(new Map());
  const failedProductIdsRef = useRef(new Set());
  const loadingProductIdsRef = useRef(new Set());

  const trackedProductMap = useMemo(() => {
    const map = new Map();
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
    if (!isOpen) {
      sessionIdRef.current += 1;
      loadingProductIdsRef.current.clear();
      setLoadingUnitLabels(false);
      return;
    }
    sessionIdRef.current += 1;
    fetchedUnitsByProductRef.current.clear();
    failedProductIdsRef.current.clear();
    loadingProductIdsRef.current.clear();
    setLoadingUnitLabels(false);
    setStatusMsg(null);
    setPreviewPage(0);
    loadedUnitRecordsRef.current = [];
    setLoadedUnitRecords([]);
    if (initialProduct) {
      const entries = buildEntriesFromProduct(initialProduct, 1);
      queueItemsRef.current = entries;
      setQueueItems(entries);
      setPreviewKey(entries[0]?.key || '');
    } else if (products.length > 0) {
      const entries = buildEntriesFromProduct(products[0], 1);
      queueItemsRef.current = entries;
      setQueueItems(entries);
      setPreviewKey(entries[0]?.key || '');
    } else {
      queueItemsRef.current = [];
      setQueueItems([]);
      setPreviewKey('');
    }

    const activePreset = LABEL_FORMATS.find((f) => f.id === options.formatId);
    if (activePreset) {
      setFormatCategory('all');
    }
  }, [isOpen, initialProduct]);

  useEffect(() => {
    return () => {
      sessionIdRef.current += 1;
    };
  }, []);

  const applyTrackedUnitRecords = (records, targetProductIds) => {
    if (!records || records.length === 0) return;
    const nextLoaded = mergeTrackedUnitRecords(loadedUnitRecordsRef.current, records);
    loadedUnitRecordsRef.current = nextLoaded;
    setLoadedUnitRecords(nextLoaded);

    const activeOptions = optionsRef.current;
    const built = buildTrackedUnitQueueItems(records, activeOptions);
    const prevQueue = queueItemsRef.current;
    const targetIdSet = new Set((targetProductIds || []).map((id) => String(id || '')));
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
      setStatusMsg({
        type: 'error',
        text: t('Select at least one identifier (SR No., IMEI 1, or IMEI 2).'),
      });
    } else {
      setStatusMsg({
        type: 'error',
        text: t('No matching SR No. / IMEI / Serial identifiers found for the selected options.'),
      });
    }
  };

  useEffect(() => {
    if (!isOpen || !serialTrackingEnabled) return;

    const pendingIds = [];
    const seenIds = new Set();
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

    const cachedWithUnitsIds = [];
    const cachedRecords = [];
    const idsToFetch = [];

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
        const authToken = localStorage.getItem('ezo_token');
        const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};
        const usedLabel = t('Used');
        const fetchableIds = idsToFetch.filter((pid) => trackedProductMap.get(pid));
        let batchOk = true;
        let unitsByProduct = new Map();
        if (fetchableIds.length > 0) {
          try {
            const { ok, data } = await fetchAllPages(
              `/api/inventory-units?productIds=${encodeURIComponent(fetchableIds.join(','))}&status=in_stock`,
              'units',
              { headers }
            );
            if (!ok || !data?.success || !Array.isArray(data.units)) {
              batchOk = false;
            } else {
              for (const unit of data.units) {
                const key = String(unit?.productId || '');
                if (!key) continue;
                if (!unitsByProduct.has(key)) unitsByProduct.set(key, []);
                unitsByProduct.get(key).push(unit);
              }
            }
          } catch {
            batchOk = false;
          }
        }
        const results = idsToFetch.map((pid) => {
          const prod = trackedProductMap.get(pid);
          if (!prod) return { pid, ok: true, records: [] };
          if (!batchOk) return { pid, ok: false, records: [] };
          return {
            pid,
            ok: true,
            records: mapInventoryUnitsToBarcodeRecords(prod, unitsByProduct.get(pid) || [], usedLabel),
          };
        });

        if (sessionIdRef.current !== reqSession) return;

        const loadedIds = [];
        const newRecords = [];
        let anyFailed = false;

        for (const res of results) {
          if (res.ok) {
            fetchedUnitsByProductRef.current.set(res.pid, res.records);
            if (res.records.length > 0) {
              loadedIds.push(res.pid);
              newRecords.push(...res.records);
            }
          } else {
            failedProductIdsRef.current.add(res.pid);
            anyFailed = true;
          }
        }

        if (loadedIds.length > 0) {
          applyTrackedUnitRecords(newRecords, loadedIds);
        } else if (anyFailed) {
          setStatusMsg({ type: 'error', text: t('Network error loading IMEI/Serial stickers.') });
        }
      } finally {
        idsToFetch.forEach((pid) => loadingProductIdsRef.current.delete(pid));
        if (sessionIdRef.current === reqSession) {
          setLoadingUnitLabels(loadingProductIdsRef.current.size > 0);
        }
      }
    })();
  }, [isOpen, serialTrackingEnabled, queueItems, trackedProductMap]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ options, customConfig }));
    } catch {
      // Ignore storage errors
    }
  }, [options, customConfig]);

  const layout = useMemo(
    () => resolveLabelLayout(options.formatId, customConfig),
    [options.formatId, customConfig]
  );

  const storeName = (options.storeNameOverride || settings?.storeName || '').trim();

  const visibleFormats = useMemo(() => {
    if (formatCategory === 'all') return LABEL_FORMATS;
    return LABEL_FORMATS.filter((f) => f.category === formatCategory);
  }, [formatCategory]);

  const expandedLabels = useMemo(() => expandPrintItems(queueItems), [queueItems]);

  const fallbackNotices = useMemo(() => {
    const notices = [];
    const seen = new Set();
    for (const item of queueItems) {
      if ((Number(item.quantity) || 0) <= 0) continue;
      const code = resolveBarcodeLabelDisplay(item, options).effectiveBarcode;
      const res = encodeBarcodeData(code, options.symbology);
      if (res.fallbackUsed && res.fallbackReason && !seen.has(res.fallbackReason)) {
        seen.add(res.fallbackReason);
        notices.push(res.fallbackReason);
      }
    }
    return notices;
  }, [queueItems, options]);

  const catalogCategoryOptions = useMemo(() => {
    const cats = new Set();
    products.forEach((p) => cats.add(p.category || 'General'));
    return Array.from(cats).sort().map((c) => ({ value: c, label: c }));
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

  if (!isOpen) return null;

  const updateItemQty = (key, nextQty) => {
    const clamped = Math.max(0, Math.min(500, Math.floor(Number(nextQty) || 0)));
    setQueueItems((prev) => prev.map((it) => (it.key === key ? { ...it, quantity: clamped } : it)));
  };

  const updateItemBarcode = (key, nextBarcode) => {
    setQueueItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, barcode: nextBarcode } : it))
    );
  };

  const removeItem = (key) => {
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

  const addProductToQueue = (product) => {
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
      const existingKeys = new Set(prev.map((i) => i.key));
      const next = [...prev];
      let changed = false;
      for (const entry of entries) {
        if (existingKeys.has(entry.key)) {
          const idx = next.findIndex((i) => i.key === entry.key);
          if (idx >= 0) {
            next[idx] = { ...next[idx], quantity: Math.min(500, (next[idx].quantity || 0) + 1) };
            changed = true;
          }
        } else {
          next.push(entry);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const handleAddAllFiltered = () => {
    const additions = filteredCatalog.flatMap((p) => buildEntriesFromProduct(p, 1));
    setQueueItems((prev) => {
      const map = new Map(prev.map((item) => [item.key, item]));
      const unitProductIds = new Set(
        prev
          .filter((item) => String(item.key || '').startsWith('unit_') && item.productId)
          .map((item) => String(item.productId))
      );
      for (const entry of additions) {
        if (unitProductIds.has(String(entry.productId || ''))) continue;
        if (!map.has(entry.key)) {
          map.set(entry.key, entry);
        }
      }
      return Array.from(map.values());
    });
  };

  const handleMatchStockQty = () => {
    setQueueItems((prev) =>
      prev.map((it) => ({
        ...it,
        quantity: it.stock > 0 ? Math.min(500, it.stock) : 1,
      }))
    );
  };

  const handleSetAllOne = () => {
    setQueueItems((prev) => prev.map((it) => ({ ...it, quantity: 1 })));
  };

  const rebuildTrackedUnitQueue = (records, nextOptions) => {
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

  const updateUnitBarcodeOption = (patch) => {
    const nextOptions = { ...optionsRef.current, ...patch };
    optionsRef.current = nextOptions;
    setOptions(nextOptions);
    const currentRecords = loadedUnitRecordsRef.current;
    if (currentRecords.length > 0) {
      const count = rebuildTrackedUnitQueue(currentRecords, nextOptions);
      if (count > 0) {
        setStatusMsg((prev) => (prev?.type === 'error' ? null : prev));
      } else if (
        nextOptions.showSrNo === false &&
        nextOptions.showImei1 === false &&
        nextOptions.showImei2 === false
      ) {
        setStatusMsg({
          type: 'error',
          text: t('Select at least one identifier (SR No., IMEI 1, or IMEI 2).'),
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: t('No matching SR No. / IMEI / Serial identifiers found for the selected options.'),
        });
      }
    }
  };

  const handlePrint = () => {
    if (expandedLabels.length === 0) {
      setStatusMsg({ type: 'error', text: 'Select at least 1 label copy to print.' });
      return;
    }
    try {
      printBarcodeLabelsWeb(queueItems, options, customConfig, settings?.storeName);
      setStatusMsg({
        type: 'success',
        text: t('Opened print dialog for {{count}} barcode label(s) ({{layout}}).', {
          count: expandedLabels.length,
          layout: t(layout.shortName)
        }),
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.message ? t(err.message) : t('Failed to open print dialog.') });
    }
  };

  const handleDownloadPdf = async () => {
    if (expandedLabels.length === 0) {
      setStatusMsg({ type: 'error', text: t('Select at least 1 label copy to export PDF.') });
      return;
    }
    try {
      const fileName = await generateBarcodePdfWeb(
        queueItems,
        options,
        customConfig,
        settings?.storeName
      );
      setStatusMsg({
        type: 'success',
        text: t('Downloaded {{fileName}} ({{count}} labels).', {
          fileName,
          count: expandedLabels.length
        }),
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.message ? t(err.message) : t('Could not generate PDF.') });
    }
  };

  const perPage = layout.pageType === 'sheet' ? layout.cols * layout.rows : layout.cols;
  const pageCount =
    expandedLabels.length === 0
      ? 0
      : layout.pageType === 'roll'
      ? 1
      : Math.ceil(expandedLabels.length / Math.max(1, perPage));

  const firstSampleLabel =
    queueItems.find((it) => it.key === previewKey) ||
    expandedLabels[0] ||
    queueItems[0] ||
    null;

  // Compute comfortable zoom scale for single sticker preview
  const singleScale = Math.min(2.3, Math.max(1.05, 220 / (layout.labelWidthMm * MM_TO_PX)));
  const previewQrSizeMm =
    options.symbology === 'QRCODE' && firstSampleLabel
      ? resolveQrSizeMm(
          layout,
          resolveAdaptiveLabelMetrics(layout, firstSampleLabel, options, storeName)
        )
      : 0;
  // Compute sheet preview scale so A4 (210mm) or 104mm roll fits cleanly inside preview pane
  const sheetScale =
    layout.pageType === 'sheet'
      ? Math.min(0.46, 320 / (layout.pageWidthMm * MM_TO_PX))
      : Math.min(1.0, 300 / (layout.pageWidthMm * MM_TO_PX));

  const allPreviewLabels = expandedLabels.length > 0 ? expandedLabels : (firstSampleLabel ? [firstSampleLabel] : []);
  const previewPerPage =
    layout.pageType === 'sheet'
      ? Math.max(1, layout.cols * layout.rows)
      : layout.pageType === 'label-row'
      ? Math.max(1, layout.cols * 8)
      : layout.pageType === 'roll'
      ? Math.max(1, layout.cols * 10)
      : 8;
  const totalPreviewPages = Math.max(1, Math.ceil(allPreviewLabels.length / previewPerPage));
  const activePreviewPage = Math.min(previewPage, totalPreviewPages - 1);
  const pagePreviewLabels = allPreviewLabels.slice(
    activePreviewPage * previewPerPage,
    (activePreviewPage + 1) * previewPerPage
  );
  const previewRowCount = Math.max(1, Math.ceil(pagePreviewLabels.length / Math.max(1, layout.cols)));
  const previewRowGapMm =
    layout.pageType === 'sheet' || layout.pageType === 'roll' ? layout.gapYMm : 2;
  const previewPadYMm =
    layout.pageType === 'sheet' || layout.pageType === 'roll' ? layout.marginYMm : 1.5;
  const previewPadXMm = layout.marginXMm;
  const basePageWidthPx = layout.pageWidthMm * MM_TO_PX;
  const basePageHeightPx =
    layout.pageType === 'sheet'
      ? layout.pageHeightMm * MM_TO_PX
      : (previewPadYMm * 2 +
          previewRowCount * layout.labelHeightMm +
          Math.max(0, previewRowCount - 1) * previewRowGapMm) *
        MM_TO_PX;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 max-w-6xl w-full overflow-hidden flex flex-col my-auto max-h-[94dvh] animate-scaleIn">
        {/* Header */}
        <div className="bg-gray-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
              <LuBarcode className="w-[18px] h-[18px] text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm sm:text-base truncate">
                {t('Barcode Label Print Studio')}
              </h3>
              <p className="text-[11px] text-gray-400 truncate">
                {t('Thermal Sticker Rolls • 58mm/80mm POS Rolls • A4 Sticker Sheets • All Symbologies')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white p-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label={t('Close Barcode Print Studio')}
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Top Summary & Action Bar */}
        <div className="bg-gray-50 border-b border-gray-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="bg-gray-900 text-white font-mono font-semibold px-2.5 py-1 rounded-md">
              {expandedLabels.length === 1 ? t('1 label') : t('{{count}} labels', { count: expandedLabels.length })}
            </span>
            <span className="bg-white border border-gray-200 text-gray-700 font-medium px-2.5 py-1 rounded-md">
              {t(layout.name)}
            </span>
            <span className="bg-white border border-gray-200 text-gray-600 font-mono px-2 py-1 rounded-md">
              {t(BARCODE_SYMBOLOGIES.find((s) => s.id === options.symbology)?.label || options.symbology)}
            </span>
            {pageCount > 0 && (
              <span className="text-gray-500 font-medium">
                {layout.pageType === 'roll'
                  ? t('Continuous roll')
                  : layout.pageType === 'sheet'
                    ? t('{{count}} sheet(s)', { count: pageCount })
                    : t('{{count}} page(s)', { count: pageCount })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={expandedLabels.length === 0}
              className="px-3 py-2 bg-white hover:bg-gray-100 disabled:opacity-50 text-gray-800 border border-gray-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <LuDownload className="w-[18px] h-[18px] theme-text" />
              <span>{t('Download PDF')}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={expandedLabels.length === 0}
              className="px-3.5 py-2 bg-gray-900 hover:bg-gray-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
            >
              <LuPrinter className="w-[18px] h-[18px]" />
              <span>{t('Print Labels')}</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`px-4 sm:px-6 py-2 text-xs font-medium border-b flex items-center gap-2 shrink-0 ${
              statusMsg.type === 'error'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {statusMsg.type === 'error' ? (
              <LuCircleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />
            ) : (
              <LuCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Main 2-Column Body */}
        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-gray-200">
          {/* Left Configuration & Product Queue */}
          <div className="lg:col-span-7 p-4 sm:p-5 space-y-5 lg:min-h-0 lg:overflow-y-auto">
            {/* 1. Paper / Label Format Selector */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                  <LuSettings2 className="w-[18px] h-[18px] theme-text" />
                  {t('1. Paper / Label Print Format')}
                </h4>
                <span className="text-[11px] font-mono text-gray-500">
                  {layout.labelWidthMm} × {layout.labelHeightMm} mm
                </span>
              </div>

              {/* Category Filter Tabs */}
              <div className="flex flex-wrap gap-1.5">
                {FORMAT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setFormatCategory(cat.id);
                      if (cat.id === 'custom') {
                        setOptions((prev) => ({ ...prev, formatId: 'custom' }));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer border ${
                      formatCategory === cat.id
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {t(cat.label)}
                  </button>
                ))}
              </div>

              {/* Format Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-0.5">
                {visibleFormats.map((fmt) => {
                  const active = options.formatId === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() =>
                        setOptions((prev) => ({
                          ...prev,
                          formatId: fmt.id,
                          // Default border ON for plain thermal rolls, keep user choice otherwise
                          showBorder: fmt.category === 'thermal-roll' ? true : prev.showBorder,
                        }))
                      }
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'theme-card-selected border-gray-900 ring-1 ring-gray-900/20'
                          : 'bg-white border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-900 truncate">
                          {t(fmt.name)}
                        </span>
                        {active && <LuCheck className="w-[18px] h-[18px] theme-text shrink-0" />}
                      </div>
                      <p className="text-[10px] text-gray-500 mt-0.5 line-clamp-1">{t(fmt.desc)}</p>
                    </button>
                  );
                })}
              </div>

              {/* Custom Dimensions Editor */}
              {options.formatId === 'custom' && (
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-gray-700">
                      {t('Custom Size Settings (mm)')}
                    </span>
                    <div className="flex gap-1">
                      {[
                        { id: 'label', label: 'Thermal Roll' },
                        { id: 'a4', label: 'A4 Sheet Grid' },
                      ].map((target) => (
                        <button
                          key={target.id}
                          type="button"
                          onClick={() => setCustomConfig((c) => ({ ...c, pageTarget: target.id }))}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                            customConfig.pageTarget === target.id
                              ? 'bg-gray-900 text-white border-gray-900'
                              : 'bg-white text-gray-600 border-gray-200'
                          }`}
                        >
                          {t(target.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="text-[10px] text-gray-500 block mb-0.5">{t('Width (mm)')}</label>
                      <input
                        type="number"
                        min={20}
                        max={200}
                        value={customConfig.labelWidthMm}
                        onChange={(e) =>
                          setCustomConfig((c) => ({ ...c, labelWidthMm: e.target.value }))
                        }
                        className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 block mb-0.5">{t('Height (mm)')}</label>
                      <input
                        type="number"
                        min={15}
                        max={150}
                        value={customConfig.labelHeightMm}
                        onChange={(e) =>
                          setCustomConfig((c) => ({ ...c, labelHeightMm: e.target.value }))
                        }
                        className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 block mb-0.5">{t('Columns')}</label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={customConfig.cols}
                        onChange={(e) => setCustomConfig((c) => ({ ...c, cols: e.target.value }))}
                        className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 block mb-0.5">{t('Gap X (mm)')}</label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        step={0.5}
                        value={customConfig.gapXMm}
                        onChange={(e) => setCustomConfig((c) => ({ ...c, gapXMm: e.target.value }))}
                        className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-500 block mb-0.5">{t('Gap Y (mm)')}</label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        step={0.5}
                        value={customConfig.gapYMm}
                        onChange={(e) => setCustomConfig((c) => ({ ...c, gapYMm: e.target.value }))}
                        className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-mono bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 2. Barcode Symbology & Content Fields */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-gray-100">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                  <LuSparkles className="w-[18px] h-[18px] theme-text" />
                  {t('2. Barcode Format (Symbology)')}
                </h4>
                <select
                  value={options.symbology}
                  onChange={(e) => setOptions((prev) => ({ ...prev, symbology: e.target.value }))}
                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-xs font-medium bg-white text-gray-900 focus:outline-hidden focus:border-gray-900"
                >
                  {BARCODE_SYMBOLOGIES.map((sym) => (
                    <option key={sym.id} value={sym.id}>
                      {t(sym.label)} — {t(sym.desc)}
                    </option>
                  ))}
                </select>
                {options.symbology === 'QRCODE' &&
                  previewQrSizeMm > 0 &&
                  previewQrSizeMm < QR_MIN_RECOMMENDED_MM && (
                    <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                      {t(
                        'QR code area is {{size}} mm. Use a larger label or hide extra fields for reliable scanning.',
                        { size: previewQrSizeMm }
                      )}
                    </p>
                  )}
                {fallbackNotices.length > 0 && (
                  <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                    {fallbackNotices[0]}
                  </p>
                )}
                <div>
                  <label className="text-[10px] font-medium text-gray-500 block mb-0.5">
                    {t('Label Header (Store Name)')}
                  </label>
                  <input
                    type="text"
                    value={options.storeNameOverride}
                    onChange={(e) =>
                      setOptions((prev) => ({ ...prev, storeNameOverride: e.target.value }))
                    }
                    placeholder={settings?.storeName || t('Store Name')}
                    className="w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs bg-white text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                  {t('3. Label Details Toggle')}
                </h4>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {[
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
                  ].map((toggle) => (
                    <label
                      key={toggle.key}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={
                          toggle.key === 'showVariant' || toggle.key === 'showDates'
                            ? options[toggle.key] !== false
                            : Boolean(options[toggle.key])
                        }
                        onChange={(e) =>
                          setOptions((prev) => ({ ...prev, [toggle.key]: e.target.checked }))
                        }
                        className="rounded accent-gray-900"
                      />
                      <span className="text-[11px] font-medium text-gray-700">{t(toggle.label)}</span>
                    </label>
                  ))}
                </div>
              </div>
            </section>

              {serialTrackingEnabled && (loadingUnitLabels || loadedUnitRecords.length > 0) && (
                <div className="p-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-900">
                      {t('SR No. / IMEI / AC Sticker Mode')}
                    </span>
                    {loadingUnitLabels && (
                      <span className="text-[10px] font-semibold text-indigo-700">
                        {t('Loading Units...')}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => updateUnitBarcodeOption({ unitBarcodeMode: 'combined' })}
                      className={`px-2 py-1.5 rounded-lg border text-left font-semibold cursor-pointer transition-colors ${
                        (options.unitBarcodeMode || 'combined') === 'combined'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div>{t('Combined (1 Sticker)')}</div>
                      <div className="text-[9.5px] font-normal opacity-80">
                        {t('All checked codes on 1 label')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateUnitBarcodeOption({ unitBarcodeMode: 'separate' })}
                      className={`px-2 py-1.5 rounded-lg border text-left font-semibold cursor-pointer transition-colors ${
                        options.unitBarcodeMode === 'separate'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div>{t('Separate Barcodes')}</div>
                      <div className="text-[9.5px] font-normal opacity-80">
                        {t('Different sticker per SRNo / IMEI 1 / IMEI 2')}
                      </div>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    {[
                      { key: 'showSrNo', label: 'SR No.' },
                      { key: 'showImei1', label: 'IMEI 1 / Indoor' },
                      { key: 'showImei2', label: 'IMEI 2 / Outdoor' },
                    ].map((fieldToggle) => (
                      <label
                        key={fieldToggle.key}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-indigo-200/80 bg-white cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={options[fieldToggle.key] !== false}
                          onChange={(e) => updateUnitBarcodeOption({ [fieldToggle.key]: e.target.checked })}
                          className="rounded accent-indigo-600"
                        />
                        <span className="text-[10.5px] font-medium text-gray-800 truncate">{t(fieldToggle.label)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Selected Products & Copies Queue */}
            <section className="space-y-2.5 pt-3 border-t border-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                  <LuLayers className="w-[18px] h-[18px] theme-text" />
                  {t('4. Products & Label Copies ({{count}})', { count: queueItems.length })}
                </h4>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleMatchStockQty}
                    disabled={queueItems.length === 0}
                    className="text-[10px] font-semibold px-2 py-1 rounded border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 disabled:opacity-50 cursor-pointer"
                  >
                    {t('Match Stock Qty')}
                  </button>
                  <button
                    type="button"
                    onClick={handleSetAllOne}
                    disabled={queueItems.length === 0}
                    className="text-[10px] font-semibold px-2 py-1 rounded border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 disabled:opacity-50 cursor-pointer"
                  >
                    {t('All = 1')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      queueItemsRef.current = [];
                      setQueueItems([]);
                      loadedUnitRecordsRef.current = [];
                      setLoadedUnitRecords([]);
                    }}
                    disabled={queueItems.length === 0}
                    className="text-[10px] font-semibold px-2 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    {t('Clear')}
                  </button>
                </div>
              </div>

              {queueItems.length === 0 ? (
                <div className="p-4 text-center rounded-xl border border-dashed border-gray-300 bg-gray-50 text-xs text-gray-500">
                  {t('No products in print queue. Add products below.')}
                </div>
              ) : (
                <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
                  <VirtualizedList
                    items={queueItems}
                    estimateSize={88}
                    getItemKey={(item) => item.key}
                    ariaLabel={t('Print Queue')}
                    maxHeight="12rem"
                    renderItem={(item) => {
                      const isPreviewed = firstSampleLabel?.key === item.key;
                      return (
                        <div
                          onClick={() => setPreviewKey(item.key)}
                          className={`px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 cursor-pointer transition-colors border-b border-gray-100 ${
                            isPreviewed ? 'bg-gray-50' : 'hover:bg-gray-50/70'
                          }`}
                        >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-gray-900 truncate">
                            {item.name}
                          </span>
                          {item.variantTitle ? (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                              {item.variantTitle}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={item.barcode}
                            onChange={(e) => updateItemBarcode(item.key, e.target.value)}
                            placeholder={t('Enter barcode')}
                            className="text-[11px] font-mono px-1.5 py-0.5 border border-gray-200 rounded bg-gray-50 text-gray-800 w-36"
                          />
                          <span className="text-[11px] font-mono text-gray-500">
                            ₹{formatPrice(item.sellingPrice)}
                            {item.stock > 0 ? ` • ${t('Stock')}: ${item.stock}` : ''}
                          </span>
                        </div>
                        {resolveBarcodeLabelDisplay(item, options).unitInfoText && (
                          <div className="text-[10px] font-mono text-indigo-700 mt-0.5 truncate">
                            {resolveBarcodeLabelDisplay(item, options).unitInfoText}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => updateItemQty(item.key, (item.quantity || 0) - 1)}
                          className="w-6 h-6 rounded border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-100 cursor-pointer"
                          aria-label={t('Decrease copies')}
                        >
                          <LuMinus className="w-[18px] h-[18px]" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={item.quantity}
                          onChange={(e) => updateItemQty(item.key, e.target.value)}
                          className="w-12 text-center text-xs font-mono font-bold py-0.5 border border-gray-200 rounded bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => updateItemQty(item.key, (item.quantity || 0) + 1)}
                          className="w-6 h-6 rounded border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-100 cursor-pointer"
                          aria-label={t('Increase copies')}
                        >
                          <LuPlus className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(item.key)}
                          className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                          title={t('Remove from queue')}
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                        </div>
                      );
                    }}
                  />
                </div>
              )}

              {/* Add More Products from Inventory */}
              <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-200 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder={t('Add more products by name, barcode or SKU...')}
                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddAllFiltered}
                    disabled={filteredCatalog.length === 0}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-[11px] font-semibold text-gray-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    + {t('Add All')} ({filteredCatalog.length})
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <MultiSelectFilter
                    label={t('Category')}
                    allLabel={t('All Categories')}
                    searchable
                    selected={catalogCategories}
                    onChange={setCatalogCategories}
                    options={catalogCategoryOptions}
                  />
                  <MultiSelectFilter
                    label={t('Tracking')}
                    allLabel={t('All Tracking')}
                    selected={catalogTrackingFilters}
                    onChange={setCatalogTrackingFilters}
                    options={[
                      { value: 'none', label: t('Standard') },
                      { value: 'imei', label: t('Mobile IMEI') },
                      { value: 'dual_serial', label: t('AC Dual Serial') },
                      { value: 'serial', label: t('TV / Serial') }
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => setCatalogInStockOnly((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      catalogInStockOnly
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-gray-600 border-gray-200 theme-hover-item'
                    }`}
                  >
                    {t('In Stock Only')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {filteredCatalog.slice(0, 20).map((p) => (
                    <button
                      key={p.id || p._id}
                      type="button"
                      onClick={() => addProductToQueue(p)}
                      className="px-2 py-1 rounded-md bg-white border border-gray-200 hover:border-gray-900 text-[11px] text-gray-700 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <LuPlus className="w-[18px] h-[18px] theme-text" />
                      <span className="truncate max-w-[160px]">{p.name}</span>
                      {p.hasVariants && p.variants?.length ? (
                        <span className="text-[9px] text-purple-600 font-semibold">
                          ({p.variants.length}{t('v')})
                        </span>
                      ) : null}
                    </button>
                  ))}
                  {filteredCatalog.length > 20 && (
                    <span className="text-[10px] text-gray-400 self-center px-1">
                      {t('+{{count}} more (type to search)', { count: filteredCatalog.length - 20 })}
                    </span>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Right Live Preview Pane */}
          <div className="lg:col-span-5 bg-gray-100 p-4 sm:p-5 flex flex-col gap-3 min-h-[340px] lg:min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                {t('Live Label Preview')}
              </h4>
              <div className="flex items-center gap-2">
                {previewMode === 'sheet' && totalPreviewPages > 1 && (
                  <div className="flex items-center rounded-lg border border-gray-300 bg-white text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setPreviewPage((p) => Math.max(0, Math.min(p, totalPreviewPages - 1) - 1))}
                      disabled={activePreviewPage === 0}
                      className="p-1 text-gray-600 hover:text-gray-900 disabled:opacity-35 cursor-pointer"
                      aria-label={t('Previous preview page')}
                    >
                      <LuChevronLeft className="w-[18px] h-[18px]" />
                    </button>
                    <span className="px-1.5 font-mono text-[10.5px] text-gray-700">
                      {activePreviewPage + 1}/{totalPreviewPages}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewPage((p) =>
                          Math.min(totalPreviewPages - 1, Math.min(p, totalPreviewPages - 1) + 1)
                        )
                      }
                      disabled={activePreviewPage >= totalPreviewPages - 1}
                      className="p-1 text-gray-600 hover:text-gray-900 disabled:opacity-35 cursor-pointer"
                      aria-label={t('Next preview page')}
                    >
                      <LuChevronRight className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                )}
                <div className="flex rounded-lg border border-gray-300 bg-white p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('single')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                      previewMode === 'single' ? 'bg-gray-900 text-white' : 'text-gray-600'
                    }`}
                  >
                    {t('Single Label')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('sheet')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                      previewMode === 'sheet' ? 'bg-gray-900 text-white' : 'text-gray-600'
                    }`}
                  >
                    {t('Page Layout')}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-[260px] rounded-xl border border-gray-300/80 bg-gray-200/70 p-4 flex overflow-auto">
              {!firstSampleLabel ? (
                <div className="m-auto text-center text-xs text-gray-500 px-4">
                  {t('No products in print queue. Add products below.')}
                </div>
              ) : previewMode === 'single' ? (
                <div className="m-auto shrink-0 preserve-light shadow-lg rounded-xs overflow-hidden bg-white">
                  <BarcodePreviewCard
                    label={firstSampleLabel}
                    layout={layout}
                    options={options}
                    storeName={storeName}
                    scaleFactor={singleScale}
                  />
                </div>
              ) : (
                <div
                  className="m-auto shrink-0 preserve-light bg-white shadow-lg border border-gray-300 relative overflow-hidden"
                  style={{
                    width: `${Math.round(basePageWidthPx * sheetScale)}px`,
                    height: `${Math.round(basePageHeightPx * sheetScale)}px`,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: `${basePageWidthPx}px`,
                      height: `${basePageHeightPx}px`,
                      padding: `${previewPadYMm * MM_TO_PX}px ${previewPadXMm * MM_TO_PX}px`,
                      boxSizing: 'border-box',
                      transform: `scale(${sheetScale})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${layout.cols}, ${layout.labelWidthMm * MM_TO_PX}px)`,
                        columnGap: `${layout.gapXMm * MM_TO_PX}px`,
                        rowGap: `${previewRowGapMm * MM_TO_PX}px`,
                      }}
                    >
                      {pagePreviewLabels.map((lbl, idx) => (
                        <BarcodePreviewCard
                          key={`${lbl.key || 'sample'}-${activePreviewPage}-${idx}`}
                          label={lbl}
                          layout={layout}
                          options={options}
                          storeName={storeName}
                          scaleFactor={1}
                          exactSize
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="text-[11px] text-gray-600 bg-white border border-gray-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 shrink-0">
              <span>
                {t('Size')}: <b>{layout.labelWidthMm} × {layout.labelHeightMm} {t('mm')}</b> ({layout.cols}{' '}
                {layout.cols === 1 ? t('col') : t('cols')})
              </span>
              <span className="text-gray-400">
                {previewMode === 'sheet' && allPreviewLabels.length > previewPerPage
                  ? t('Showing {{from}}–{{to}} of {{total}}', {
                      from: activePreviewPage * previewPerPage + 1,
                      to: Math.min(allPreviewLabels.length, (activePreviewPage + 1) * previewPerPage),
                      total: allPreviewLabels.length
                    })
                  : t('100% scale • Black-on-white vector')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
