import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  LuBarcode,
  LuBriefcase,
  LuCircle,
  LuCircleDot,
  LuFileDigit,
  LuImage,
  LuInfo,
  LuKeyRound,
  LuLock,
  LuPackage,
  LuPalette,
  LuPrinter,
  LuRefreshCw,
  LuTrendingDown,
  LuTrendingUp,
  LuX,
} from 'react-icons/lu';
import { AppIconName, ReactIcon } from '../components/ReactIcon';
import { Product, ProductOption, ProductVariant, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import useDebouncedValue from '../utils/useDebouncedValue';
import { apiFetch } from '../services/api';
import {
  getProductUnitCost,
  getProductValuationUnitCost,
  isLowStockProduct,
} from '../utils/analytics';
import { formatIndianCurrency, paginate, resolveColorHex } from '../utils/formatters';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import BarcodePrintModal from '../components/BarcodePrintModal';
import BulkUploadModal from '../components/BulkUploadModal';
import UnitManagementModal from '../components/UnitManagementModal';
import {
  TRACKING_TYPES,
  WARRANTY_PRESETS,
  WARRANTY_STARTS_ON,
  buildCanonicalOptionKey,
  formatWarrantyLabel,
  mergeGeneratedVariants,
  normalizeTrackingType,
  resolveDefaultTrackingType,
  type TrackingType,
  type WarrantyStartsOn,
} from '../utils/unitTracking';
import {
  Badge,
  Card,
  ColorPickerModal,
  ConfirmDialog,
  DatePickerField,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
  VariantStockChips,
} from '../components/UIPrimitives';
import { matchesMultiFilter, toggleMultiFilterValue } from '../utils/filterUtils';
import {
  PRODUCT_TYPE_OPTIONS,
  PRODUCT_UNIT_OPTIONS,
  getProductTypeMeta,
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
  productTypeRequiresStock,
  type ProductType,
} from '../utils/productTypes';
import {
  MAX_PRODUCT_PHOTOS,
  normalizeProductPhotos,
  pickProductPhotos,
} from '../utils/productPhoto';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';

export interface InventoryScreenProps {
  products: Product[];
  settings?: StoreSettings | null;
  canPrintBarcode?: boolean;
  onRequestUpgrade?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface VariantDraft {
  id: string;
  title: string;
  options: Record<string, string>;
  optionKey?: string;
  barcode: string;
  sku: string;
  originalPrice: string;
  discount: string;
  sellingPrice: string;
  stock: string;
  trackQuantity: boolean;
  costPrice: number;
  warrantyMonths: number;
  isActive: boolean;
}

const GST_RATES = [0, 5, 12, 18, 28];
const BADGE_OPTIONS = ['Bestseller', 'Trending', 'New Arrival', 'Hot Deal', 'Featured', 'Sale'];

function generateRandomBarcode(): string {
  return `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`;
}

function formatShortDate(ymd?: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return '';
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return String(ymd);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[dt.getMonth()]} ${String(y).slice(-2)}`;
}

function getExpiryStatus(expiryDate?: string): { state: 'expired' | 'soon' | 'ok'; label: string; diffDays?: number } | null {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}/.test(String(expiryDate))) return null;
  const [y, m, d] = String(expiryDate).slice(0, 10).split('-').map(Number);
  const exp = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { state: 'expired', label: 'Expired' };
  if (diffDays <= 30) {
    return { state: 'soon', diffDays, label: diffDays === 0 ? 'Exp Today' : `Exp ${diffDays}d` };
  }
  return { state: 'ok', label: formatShortDate(expiryDate) };
}

function calculateFinalPrice(orig: string, disc: string): string {
  const original = parseFloat(orig);
  const discountVal = parseFloat(disc);
  if (Number.isNaN(original) || original <= 0) return '';
  if (Number.isNaN(discountVal) || discountVal <= 0) return original.toString();
  const final = original - (original * discountVal) / 100;
  return Math.max(0, Math.round(final * 100) / 100).toString();
}

function generateVariants(
  optionsList: ProductOption[],
  prevVariants: VariantDraft[],
  defaultOrig: string,
  defaultSell: string,
  defaultDisc: string,
  defaultCost: string
): VariantDraft[] {
  const validOptions = optionsList.filter((o) => o.name.trim() && o.choices.length > 0);
  if (validOptions.length === 0) return [];

  let combinations: Array<Record<string, string>> = [{}];
  for (const opt of validOptions) {
    const nextComb: Array<Record<string, string>> = [];
    for (const existing of combinations) {
      for (const choice of opt.choices) {
        nextComb.push({
          ...existing,
          [opt.name.trim()]: choice,
        });
      }
    }
    combinations = nextComb;
  }

  return combinations.map((comb, idx) => {
    const title = Object.values(comb).join(' / ');
    const existing = prevVariants.find((v) => v.title === title);
    if (existing) {
      return { ...existing, options: comb };
    }
    const regPrice = defaultOrig || defaultSell || '';
    const finalPrice = calculateFinalPrice(regPrice, defaultDisc) || regPrice || '';
    return {
      id: `var_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      title,
      options: comb,
      barcode: generateRandomBarcode(),
      sku: '',
      originalPrice: regPrice,
      discount: defaultDisc,
      sellingPrice: finalPrice,
      stock: '10',
      trackQuantity: true,
      costPrice: Number(defaultCost) || 0,
      warrantyMonths: 0,
      isActive: true,
    };
  });
}

function SectionTitle({
  icon,
  title,
  accentColor,
  borderColor,
  textColor,
}: {
  icon: AppIconName;
  title: string;
  accentColor: string;
  borderColor: string;
  textColor: string;
}) {
  return (
    <View style={[styles.sectionHead, { borderBottomColor: borderColor }]}>
      <ReactIcon icon={icon} size={15} color={accentColor} />
      <Text style={[styles.sectionHeadText, { color: textColor }]}>{title}</Text>
    </View>
  );
}

export default function InventoryScreen({
  products,
  settings = null,
  canPrintBarcode = true,
  onRequestUpgrade,
  onRefresh,
  onShowToast,
}: InventoryScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const openBarcodePrint = (product: Product | null = null) => {
    if (!canPrintBarcode) {
      onShowToast('info', t('Barcode printing requires Standard or Enterprise Plan.'));
      onRequestUpgrade?.();
      return;
    }
    setBarcodePrintTarget({ open: true, product });
  };
  const { tokens } = useTheme();
  const r = useResponsive();
  const prodCols = r.colsFor(1, 2, 2, 3);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [stockStatusFilters, setStockStatusFilters] = useState<string[]>([]);
  const [productTypeFilters, setProductTypeFilters] = useState<string[]>([]);
  const [trackingFilters, setTrackingFilters] = useState<string[]>([]);
  const [gstFilters, setGstFilters] = useState<string[]>([]);
  const [variantFilter, setVariantFilter] = useState<'all' | 'single' | 'variants'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'name_asc' | 'stock_asc' | 'stock_desc'>('default');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'search' | 'form'>('search');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [barcodePrintTarget, setBarcodePrintTarget] = useState<{
    open: boolean;
    product: Product | null;
  }>({ open: false, product: null });

  // Add/Edit Product Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  // Section 1: Product Title & Classification
  const [name, setName] = useState('');
  const [productType, setProductType] = useState<ProductType>('physical');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [category, setCategory] = useState('');
  const [badge, setBadge] = useState('');
  const [barcode, setBarcode] = useState('');
  const [sku, setSku] = useState('');
  const [manufactureDate, setManufactureDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // Section 2: Description & Highlights
  const [description, setDescription] = useState('');
  const [keyHighlights, setKeyHighlights] = useState('');

  // Section 3: Pricing, Discount & Taxation
  const [originalPrice, setOriginalPrice] = useState('');
  const [discount, setDiscount] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [gstRateInput, setGstRateInput] = useState('5');
  const [hsnCode, setHsnCode] = useState('2106');
  const [isTaxInclusive, setIsTaxInclusive] = useState(true);

  // Section 4: Options, Variants & Quantity Tracking
  const [hasVariants, setHasVariants] = useState(false);
  const [options, setOptions] = useState<ProductOption[]>([{ name: '', type: 'text', choices: [] }]);
  const [choiceInputs, setChoiceInputs] = useState<Record<number, string>>({});
  const [colorPickerOptIdx, setColorPickerOptIdx] = useState<number | null>(null);
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [excludedVariantKeys, setExcludedVariantKeys] = useState<string[]>([]);
  const [trackingType, setTrackingType] = useState<TrackingType>('none');
  const serialTrackingEnabled = settings?.enableSerialTracking === true;
  const formRequiresStock = productTypeRequiresStock(productType);
  const isSerialTrackingActive = formRequiresStock && serialTrackingEnabled && trackingType !== 'none';
  const savedTrackingType = editingProd ? normalizeTrackingType(editingProd.trackingType) : 'none';
  const isSerialStockActive = formRequiresStock && (isSerialTrackingActive || (!serialTrackingEnabled && savedTrackingType !== 'none'));
  const [defaultWarrantyMonths, setDefaultWarrantyMonths] = useState('0');
  const [warrantyStartsOn, setWarrantyStartsOn] = useState<WarrantyStartsOn>('sale_date');
  const [unitMgmtTarget, setUnitMgmtTarget] = useState<{
    open: boolean;
    product: Product | null;
    variant: ProductVariant | null;
  }>({ open: false, product: null, variant: null });
  const [bulkPrice, setBulkPrice] = useState('');
  const [bulkDiscount, setBulkDiscount] = useState('');
  const [bulkStock, setBulkStock] = useState('');
  const [trackQuantity, setTrackQuantity] = useState(true);
  const [stock, setStock] = useState('25');
  const [minStockAlert, setMinStockAlert] = useState('10');
  const [unit, setUnit] = useState('Pieces (pcs)');

  // Section 5: Processing Time & Package Dimensions
  const [processingTime, setProcessingTime] = useState('0');
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [breadth, setBreadth] = useState('');
  const [height, setHeight] = useState('');

  const [deletingProd, setDeletingProd] = useState<Product | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const { categoryList, hasExpiryProducts, gstRateOptions } = useMemo(() => {
    const s = new Set<string>();
    const gRates = new Set<string>(['0', '5', '12', '18', '28']);
    let hasExp = false;
    products.forEach((p) => {
      s.add((p.category || 'General').trim() || 'General');
      if (p.expiryDate) hasExp = true;
      if (p.gstRate !== undefined && p.gstRate !== null) {
        gRates.add(String(Number(p.gstRate) || 0));
      }
    });
    return {
      categoryList: Array.from(s).sort(),
      hasExpiryProducts: hasExp,
      gstRateOptions: Array.from(gRates)
        .sort((a, b) => Number(a) - Number(b))
        .map((rVal) => ({ id: rVal, label: `${rVal}%` })),
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    const res = products.filter((p) => {
      if (!matchesMultiFilter(selectedCategories, (p.category || 'General').trim() || 'General')) {
        return false;
      }

      if (productTypeFilters.length > 0 && !matchesMultiFilter(productTypeFilters, normalizeProductType(p.productType))) {
        return false;
      }

      if (stockStatusFilters.length > 0) {
        const isTracked = isStockTrackedProduct(p);
        const stk = Number(p.stock) || 0;
        const isLow = isLowStockProduct(p);
        const isOut = isTracked && stk <= 0;
        const exp = getExpiryStatus(p.expiryDate);
        const isExp = Boolean(exp && exp.state !== 'ok');
        const okStock = stockStatusFilters.some((st) => {
          if (st === 'in_stock') return !isTracked || stk > 0;
          if (st === 'low') return isLow;
          if (st === 'out') return isOut;
          if (st === 'expiring') return isExp;
          return false;
        });
        if (!okStock) return false;
      }

      if (trackingFilters.length > 0 && !matchesMultiFilter(trackingFilters, normalizeTrackingType(p.trackingType || 'none'))) {
        return false;
      }

      if (gstFilters.length > 0 && !matchesMultiFilter(gstFilters, String(Number(p.gstRate) || 0))) {
        return false;
      }

      if (variantFilter === 'variants' && !p.hasVariants) return false;
      if (variantFilter === 'single' && p.hasVariants) return false;

      if (!q) return true;
      if (
        p.name?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q)
      ) {
        return true;
      }
      return p.variants?.some(
        (v) =>
          v.barcode?.toLowerCase().includes(q) ||
          v.sku?.toLowerCase().includes(q) ||
          v.title?.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'default') return res;
    const sorted = [...res];
    if (sortBy === 'name_asc') sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    else if (sortBy === 'stock_asc') sorted.sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));
    else if (sortBy === 'stock_desc') sorted.sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0));
    return sorted;
  }, [products, debouncedSearchQuery, selectedCategories, productTypeFilters, stockStatusFilters, trackingFilters, gstFilters, variantFilter, sortBy]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let totalValuation = 0;
    let lowCount = 0;
    products.forEach((p) => {
      const stk = Math.max(0, Number(p.stock) || 0);
      totalUnits += stk;
      if (p.trackingType && p.trackingType !== 'none' && p.trackedValuationTotal !== undefined && p.trackedValuationTotal !== null) {
        totalValuation += Math.max(0, Number(p.trackedValuationTotal) || 0);
      } else {
        totalValuation += stk * getProductValuationUnitCost(p);
      }
      if (isLowStockProduct(p)) lowCount += 1;
    });
    return { totalUnits, totalValuation, lowCount };
  }, [products]);

  const paged = useMemo(() => paginate(filtered, page, 12), [filtered, page]);

  const openAddForm = () => {
    setEditingProd(null);
    setName('');
    setProductType('physical');
    setPhotoUrls([]);
    setPhotoBusy(false);
    setCategory('');
    setBadge('');
    setBarcode(generateRandomBarcode());
    setSku('');
    setManufactureDate('');
    setExpiryDate('');
    setDescription('');
    setKeyHighlights('');
    setOriginalPrice('');
    setDiscount('');
    setSellingPrice('');
    setWholesalePrice('');
    setGstRateInput('5');
    setHsnCode('2106');
    setIsTaxInclusive(true);
    setHasVariants(false);
    setOptions([{ name: '', type: 'text', choices: [] }]);
    setChoiceInputs({});
    setVariants([]);
    setExcludedVariantKeys([]);
    const storeTrackingType = serialTrackingEnabled
      ? resolveDefaultTrackingType(settings?.businessType, settings?.businessCategory)
      : 'none';
    setTrackingType(storeTrackingType);
    setDefaultWarrantyMonths('0');
    setWarrantyStartsOn('sale_date');
    setBulkPrice('');
    setBulkDiscount('');
    setBulkStock('');
    setTrackQuantity(true);
    setStock(storeTrackingType !== 'none' ? '0' : '25');
    setMinStockAlert('10');
    setUnit('Pieces (pcs)');
    setProcessingTime('0');
    setWeight('');
    setLength('');
    setBreadth('');
    setHeight('');
    setFormOpen(true);
  };

  const openEditForm = (p: Product) => {
    const initialOptions: ProductOption[] =
      Array.isArray(p.options) && p.options.length > 0
        ? p.options.map((o) => ({
            name: o.name || '',
            type: o.type === 'color' ? 'color' : 'text',
            choices: Array.isArray(o.choices) ? [...o.choices] : [],
          }))
        : [{ name: '', type: 'text', choices: [] }];

    const initialCost =
      p.wholesalePrice !== undefined && p.wholesalePrice > 0
        ? String(p.wholesalePrice)
        : p.costPrice
        ? String(p.costPrice)
        : '';

    const initialVariants: VariantDraft[] = Array.isArray(p.variants)
      ? p.variants.map((v) => ({
          id: v.id,
          title: v.title,
          options: v.options || {},
          optionKey: v.optionKey || buildCanonicalOptionKey(v.options || {}),
          barcode: v.barcode || '',
          sku: v.sku || '',
          originalPrice: v.originalPrice !== undefined ? String(v.originalPrice) : '',
          discount: v.discount !== undefined ? String(v.discount) : '',
          sellingPrice: v.sellingPrice !== undefined ? String(v.sellingPrice) : '',
          stock: v.stock !== undefined ? String(v.stock) : '0',
          trackQuantity: v.trackQuantity !== false,
          costPrice: Number(v.costPrice) || 0,
          warrantyMonths: Number(v.warrantyMonths) || 0,
          isActive: v.isActive !== false,
        }))
      : [];

    const pType = normalizeProductType(p.productType);
    const requiresStock = productTypeRequiresStock(pType);

    setEditingProd(p);
    setName(p.name || '');
    setProductType(pType);
    setPhotoUrls(normalizeProductPhotos(p));
    setPhotoBusy(false);
    setCategory(p.category || '');
    setBadge(p.badge || '');
    setBarcode(p.barcode || '');
    setSku(p.sku || '');
    setManufactureDate(p.manufactureDate ? String(p.manufactureDate).slice(0, 10) : '');
    setExpiryDate(p.expiryDate ? String(p.expiryDate).slice(0, 10) : '');
    setDescription(p.description || '');
    setKeyHighlights(
      Array.isArray(p.keyHighlights) ? p.keyHighlights.join('\n') : String(p.keyHighlights || '')
    );
    setOriginalPrice(p.originalPrice ? String(p.originalPrice) : p.sellingPrice ? String(p.sellingPrice) : '');
    setDiscount(p.discount ? String(p.discount) : '');
    setSellingPrice(p.sellingPrice !== undefined ? String(p.sellingPrice) : '');
    setWholesalePrice(initialCost);
    setGstRateInput(String(p.gstRate !== undefined ? Number(p.gstRate) || 0 : 5));
    setHsnCode(p.hsnCode || '2106');
    setIsTaxInclusive(p.isTaxInclusive !== false && p.taxType !== 'exclusive');
    setHasVariants(Boolean(p.hasVariants && initialVariants.length > 0));
    setOptions(initialOptions);
    setChoiceInputs({});
    setVariants(initialVariants);
    setExcludedVariantKeys(Array.isArray(p.excludedVariantKeys) ? [...p.excludedVariantKeys] : []);
    setTrackingType(requiresStock ? normalizeTrackingType(p.trackingType) : 'none');
    setDefaultWarrantyMonths(String(p.defaultWarrantyMonths ?? 0));
    setWarrantyStartsOn(p.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date');
    setBulkPrice('');
    setBulkDiscount('');
    setBulkStock('');
    setTrackQuantity(requiresStock && p.trackQuantity !== false);
    setStock(requiresStock && p.stock !== undefined ? String(p.stock) : requiresStock ? '10' : '0');
    setMinStockAlert(p.minStockAlert !== undefined ? String(p.minStockAlert) : '10');
    setUnit(p.unit || 'Pieces (pcs)');
    setProcessingTime(p.processingTime !== undefined ? String(p.processingTime) : '0');
    setWeight(p.weight ? String(p.weight) : '');
    setLength(p.length ? String(p.length) : '');
    setBreadth(p.breadth ? String(p.breadth) : '');
    setHeight(p.height ? String(p.height) : '');
    setFormOpen(true);
  };

  const handleOriginalPriceChange = (value: string) => {
    setOriginalPrice(value);
    const nextFinal = calculateFinalPrice(value, discount);
    setSellingPrice(nextFinal || value);
  };

  const handleDiscountChange = (value: string) => {
    setDiscount(value);
    const nextFinal = calculateFinalPrice(originalPrice, value);
    if (nextFinal || originalPrice) {
      setSellingPrice(nextFinal || originalPrice);
    }
  };

  const rebuildVariantsWithMerge = (
    nextOptions: ProductOption[],
    nextExcluded: string[] = excludedVariantKeys,
    nextTrackType: TrackingType = trackingType,
    nextDefWarranty: string = defaultWarrantyMonths
  ): VariantDraft[] => {
    const tracked = nextTrackType !== 'none';
    return mergeGeneratedVariants(nextOptions, variants, nextExcluded, {
      originalPrice,
      sellingPrice,
      discount,
      costPrice: Number(wholesalePrice) || 0,
      stock: tracked ? '0' : '10',
      warrantyMonths: Math.max(0, Number(nextDefWarranty) || 0),
      calculateFinalPrice: (o, d) => calculateFinalPrice(String(o), String(d)),
      generateBarcode: generateRandomBarcode,
    }).map((v) => ({
      id: v.id,
      title: v.title,
      options: v.options,
      optionKey: v.optionKey,
      barcode: String(v.barcode || ''),
      sku: String(v.sku || ''),
      originalPrice: String(v.originalPrice ?? ''),
      discount: String(v.discount ?? ''),
      sellingPrice: String(v.sellingPrice ?? ''),
      stock: String(v.stock ?? '0'),
      trackQuantity: v.trackQuantity !== false,
      costPrice: Number(v.costPrice) || 0,
      warrantyMonths: Number(v.warrantyMonths) || 0,
      isActive: v.isActive !== false,
    }));
  };

  const handleToggleHasVariants = (checked: boolean) => {
    setHasVariants(checked);
    const ensured = options.length > 0 ? options : [{ name: '', type: 'text' as const, choices: [] }];
    setOptions(ensured);
    if (checked && variants.length === 0) {
      setVariants(rebuildVariantsWithMerge(ensured));
    } else if (!checked) {
      setVariants([]);
    }
  };

  const handleApplyMobilePreset = () => {
    const presetOpts: ProductOption[] = [
      { name: 'RAM/Storage', type: 'text', choices: ['6GB/128GB', '8GB/256GB'] },
      { name: 'Color', type: 'color', choices: ['Black', 'Blue'] },
    ];
    setHasVariants(true);
    setOptions(presetOpts);
    setExcludedVariantKeys([]);
    setVariants(rebuildVariantsWithMerge(presetOpts, []));
  };

  const handleDeleteVariantRow = (varIdx: number) => {
    const target = variants[varIdx];
    if (!target) return;
    if (trackingType !== 'none' && editingProd && Number(target.stock) > 0) {
      onShowToast('error', t('Cannot delete variant with in-stock IMEI/Serial units. Disable it instead.'));
      return;
    }
    const key = target.optionKey || buildCanonicalOptionKey(target.options);
    const nextExcl = key && !excludedVariantKeys.includes(key) ? [...excludedVariantKeys, key] : excludedVariantKeys;
    setExcludedVariantKeys(nextExcl);
    setVariants((prev) => prev.filter((_, i) => i !== varIdx));
  };

  const handleRestoreExcludedVariants = () => {
    setExcludedVariantKeys([]);
    setVariants(rebuildVariantsWithMerge(options, []));
  };

  const handleOptionFieldChange = (
    optIdx: number,
    field: 'name' | 'type',
    value: string
  ) => {
    const nextOptions: ProductOption[] = options.map((o, i) =>
      i === optIdx
        ? { ...o, [field]: field === 'type' ? (value === 'color' ? 'color' : 'text') : value }
        : o
    );
    setOptions(nextOptions);
    setVariants(rebuildVariantsWithMerge(nextOptions));
  };

  const handleAddOption = () => {
    setOptions((prev) => [...prev, { name: '', type: 'text', choices: [] }]);
  };

  const handleRemoveOption = (optIdx: number) => {
    const nextOptions = options.filter((_, i) => i !== optIdx);
    setOptions(nextOptions);
    setVariants(rebuildVariantsWithMerge(nextOptions));
  };

  const handleAddChoice = (optIdx: number, rawText: string) => {
    const items = (rawText || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;

    const nextOptions = options.map((opt, i) => {
      if (i !== optIdx) return opt;
      const merged = new Set(opt.choices);
      items.forEach((it) => merged.add(it));
      return { ...opt, choices: Array.from(merged) };
    });
    setOptions(nextOptions);
    setVariants(rebuildVariantsWithMerge(nextOptions));
    setChoiceInputs((prev) => ({ ...prev, [optIdx]: '' }));
  };

  const handleRemoveChoice = (optIdx: number, choiceToRemove: string) => {
    const nextOptions = options.map((opt, i) =>
      i === optIdx ? { ...opt, choices: opt.choices.filter((c) => c !== choiceToRemove) } : opt
    );
    setOptions(nextOptions);
    setVariants(rebuildVariantsWithMerge(nextOptions));
  };

  const handleVariantFieldChange = (
    varIdx: number,
    field: keyof VariantDraft,
    value: string | boolean | number
  ) => {
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== varIdx) return v;
        if (field === 'originalPrice' && typeof value === 'string') {
          const calc = calculateFinalPrice(value, v.discount);
          return { ...v, originalPrice: value, sellingPrice: calc || value };
        }
        if (field === 'discount' && typeof value === 'string') {
          const calc = calculateFinalPrice(v.originalPrice, value);
          return {
            ...v,
            discount: value,
            sellingPrice: calc || v.originalPrice || v.sellingPrice,
          };
        }
        return { ...v, [field]: value };
      })
    );
  };

  const handleSelectProductType = (nextRaw: string) => {
    const nextType = normalizeProductType(nextRaw);
    const requiresStock = productTypeRequiresStock(nextType);
    const meta = getProductTypeMeta(nextType);
    const defaultHsns = new Set(['2106', '9983', '9973', '9999', '']);
    const defaultUnits = new Set(['Pieces (pcs)', 'Service (srv)', 'Licenses (lic)', 'pcs', '']);
    setProductType(nextType);
    if (!requiresStock) {
      setTrackQuantity(false);
      setTrackingType('none');
      setStock('0');
      setVariants((prev) => prev.map((v) => ({ ...v, trackQuantity: false, stock: '0' })));
    } else if (productType !== 'physical') {
      setTrackQuantity(true);
      if (stock === '0' && !editingProd) setStock('25');
      setVariants((prev) =>
        prev.map((v) => ({
          ...v,
          trackQuantity: true,
          stock: v.stock === '0' && !editingProd ? '10' : v.stock,
        }))
      );
    }
    if (!editingProd) {
      if (defaultHsns.has(hsnCode.trim())) setHsnCode(meta.defaultHsn);
      if (defaultUnits.has(unit.trim())) setUnit(meta.defaultUnit);
    }
  };

  const handlePickProductPhoto = async (source: 'gallery' | 'camera') => {
    if (photoBusy) return;
    const remaining = MAX_PRODUCT_PHOTOS - photoUrls.length;
    if (remaining <= 0) {
      onShowToast(
        'error',
        t('You can upload at most {{count}} product images.', { count: MAX_PRODUCT_PHOTOS })
      );
      return;
    }
    setPhotoBusy(true);
    try {
      const { photos, skippedExtra, errors } = await pickProductPhotos(source, remaining);
      if (photos.length > 0) {
        setPhotoUrls((prev) => [...prev, ...photos].slice(0, MAX_PRODUCT_PHOTOS));
      }
      if (errors.length > 0) {
        onShowToast('error', errors[0]);
      } else if (skippedExtra > 0) {
        onShowToast(
          'error',
          t('You can upload at most {{count}} product images.', { count: MAX_PRODUCT_PHOTOS })
        );
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : '';
      onShowToast(
        'error',
        msg || t('Unable to process the selected image. Please try another file.')
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemoveProductPhoto = (index?: number) => {
    setPhotoUrls((prev) =>
      typeof index === 'number' ? prev.filter((_, idx) => idx !== index) : []
    );
  };

  const handleApplyBulkPricing = () => {
    if (variants.length === 0) return;
    setVariants((prev) =>
      prev.map((v) => {
        const regPrice = bulkPrice !== '' ? bulkPrice : v.originalPrice;
        const disc = bulkDiscount !== '' ? bulkDiscount : v.discount;
        const finalPrice = calculateFinalPrice(regPrice, disc) || regPrice || v.sellingPrice;
        const st = formRequiresStock && bulkStock !== '' ? bulkStock : v.stock;
        return {
          ...v,
          originalPrice: regPrice,
          discount: disc,
          sellingPrice: finalPrice,
          stock: st,
        };
      })
    );
  };

  const handleSaveProduct = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      onShowToast('error', t('Product Title is required.'));
      return;
    }

    const trimmedGst = gstRateInput.trim();
    const parsedGst = trimmedGst === '' ? 0 : Number(trimmedGst);
    if (!Number.isFinite(parsedGst) || parsedGst < 0 || parsedGst > 100) {
      onShowToast('error', t('Enter a valid GST rate between 0 and 100.'));
      return;
    }

    const highlightsArray = keyHighlights
      ? keyHighlights
          .split('\n')
          .map((h) => h.trim().replace(/^[•\-*]\s*/, ''))
          .filter(Boolean)
      : [];

    const requiresStock = productTypeRequiresStock(productType);
    const effectiveTrackingType: TrackingType = requiresStock ? trackingType : 'none';
    const effectiveTrackQuantity = requiresStock && (effectiveTrackingType !== 'none' ? true : trackQuantity);
    const wholesaleVal = Number(wholesalePrice) || 0;
    let finalSelling = Number(sellingPrice) || Number(originalPrice) || 0;
    let finalOrig = Number(originalPrice) || Number(sellingPrice) || 0;
    let finalStock = effectiveTrackQuantity
      ? (Number(stock) || 0)
      : (requiresStock && editingProd ? Number(editingProd.stock || 0) : 0);

    const isTrackedType = effectiveTrackingType !== 'none';
    let cleanVariants: ProductVariant[] = [];
    if (hasVariants && variants.length > 0) {
      cleanVariants = variants.map((v) => {
        const vTrackQty = requiresStock && (isTrackedType ? true : v.trackQuantity !== false);
        const vStock = requiresStock ? (Number(v.stock) || 0) : 0;
        const prevVar = editingProd?.variants?.find((pv) => pv.id === v.id);
        const prevOpening = prevVar ? Math.max(0, Number(prevVar.openingStock) || 0) : 0;
        const computedVarOpening = editingProd
          ? (prevVar
              ? prevOpening
              : (requiresStock && !isTrackedType && vTrackQty ? Math.max(0, vStock) : 0))
          : (requiresStock && !isTrackedType && vTrackQty ? Math.max(0, vStock) : 0);
        return {
          id: v.id,
          title: v.title,
          options: v.options,
          optionKey: v.optionKey || buildCanonicalOptionKey(v.options),
          barcode: v.barcode.trim() || generateRandomBarcode(),
          sku: v.sku.trim(),
          originalPrice: Number(v.originalPrice) || Number(v.sellingPrice) || 0,
          discount: Number(v.discount) || 0,
          discountType: 'percent',
          sellingPrice: Number(v.sellingPrice) || Number(v.originalPrice) || 0,
          stock: vStock,
          openingStock: computedVarOpening,
          trackQuantity: vTrackQty,
          costPrice: Number(v.costPrice) || wholesaleVal || 0,
          warrantyMonths: Math.max(0, Number(v.warrantyMonths ?? defaultWarrantyMonths) || 0),
          isActive: v.isActive !== false,
        };
      });
      finalStock = requiresStock ? cleanVariants.reduce((sum, v) => sum + (v.stock || 0), 0) : 0;
      const activeForMin = cleanVariants.filter((v) => v.isActive !== false);
      const pricePool = activeForMin.length > 0 ? activeForMin : cleanVariants;
      const minVariantPrice = Math.min(...pricePool.map((v) => v.sellingPrice));
      if (!Number.isNaN(minVariantPrice) && minVariantPrice > 0) {
        finalSelling = minVariantPrice;
        const matching = pricePool.find((v) => v.sellingPrice === minVariantPrice);
        if (matching && matching.originalPrice) {
          finalOrig = matching.originalPrice;
        }
      }
    } else if (!requiresStock) {
      finalStock = 0;
    } else if (isTrackedType) {
      finalStock = editingProd ? Number(editingProd.stock || 0) : 0;
    }

    if (finalSelling <= 0 && (!hasVariants || cleanVariants.length === 0)) {
      onShowToast('error', t('Please enter a valid Customer Final Price.'));
      return;
    }

    const cleanMfg = manufactureDate ? manufactureDate.trim().slice(0, 10) : '';
    const cleanExp = expiryDate ? expiryDate.trim().slice(0, 10) : '';
    if (cleanMfg && cleanExp && cleanExp < cleanMfg) {
      onShowToast('error', t('Expiry Date cannot be earlier than Manufacture Date.'));
      return;
    }

    const cleanPhotos = photoUrls.map((u) => u.trim()).filter(Boolean).slice(0, MAX_PRODUCT_PHOTOS);

    const payload = {
      name: cleanName,
      productType,
      photoUrl: cleanPhotos[0] || '',
      photoUrls: cleanPhotos,
      category: category.trim() || 'General',
      badge: badge.trim(),
      barcode: barcode.trim() || generateRandomBarcode(),
      sku: sku.trim(),
      manufactureDate: cleanMfg,
      expiryDate: cleanExp,
      description: description.trim(),
      keyHighlights: highlightsArray,
      hasVariants: Boolean(hasVariants && cleanVariants.length > 0),
      options: hasVariants ? options.filter((o) => o.name.trim()) : [],
      variants: hasVariants ? cleanVariants : [],
      excludedVariantKeys: hasVariants ? excludedVariantKeys : [],
      trackingType: effectiveTrackingType,
      defaultWarrantyMonths: Math.max(0, Number(defaultWarrantyMonths) || 0),
      warrantyStartsOn,
      originalPrice: finalOrig,
      discount: Number(discount) || 0,
      discountType: 'percent' as const,
      sellingPrice: finalSelling,
      costPrice: wholesaleVal,
      wholesalePrice: wholesaleVal,
      stock: finalStock,
      trackQuantity: effectiveTrackQuantity,
      minStockAlert: Number(minStockAlert) || 10,
      unit,
      gstRate: parsedGst,
      isTaxInclusive,
      taxType: (isTaxInclusive ? 'inclusive' : 'exclusive') as 'inclusive' | 'exclusive',
      hsnCode: hsnCode.trim() || '9999',
      processingTime: requiresStock ? Number(processingTime) || 0 : 0,
      weight: requiresStock ? Number(weight) || 0 : 0,
      length: requiresStock ? Number(length) || 0 : 0,
      breadth: requiresStock ? Number(breadth) || 0 : 0,
      height: requiresStock ? Number(height) || 0 : 0,
    };

    const editingTarget = editingProd;
    const targetId = editingTarget ? getEntityId(editingTarget) : '';
    const nextVariantOpeningSum = hasVariants && cleanVariants.length > 0
      ? cleanVariants.reduce((sum, v) => sum + (Number(v.openingStock) || 0), 0)
      : 0;
    const tempOpeningStock = editingTarget
      ? (hasVariants && cleanVariants.length > 0
          ? Math.max(Math.max(0, Number(editingTarget.openingStock) || 0), nextVariantOpeningSum)
          : Math.max(0, Number(editingTarget.openingStock) || 0))
      : (isTrackedType
          ? 0
          : (hasVariants && cleanVariants.length > 0
              ? nextVariantOpeningSum
              : (trackQuantity ? Math.max(0, finalStock) : 0)));
    const tempOpeningStockDate = editingTarget
      ? (editingTarget.openingStockDate || (tempOpeningStock > 0 ? new Date().toISOString() : undefined))
      : (tempOpeningStock > 0 ? new Date().toISOString() : undefined);

    const tempProduct: Product = editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id: targetId,
          _id: editingTarget._id || targetId,
          openingStock: tempOpeningStock,
          openingStockDate: tempOpeningStockDate,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...(payload as unknown as Product),
          id: createOptimisticId('prod'),
          openingStock: tempOpeningStock,
          openingStockDate: tempOpeningStockDate,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    const endpoint = editingTarget ? `/api/products/${targetId}` : '/api/products';
    const method = editingTarget ? 'PUT' : 'POST';

    setFormOpen(false);
    setSaving(false);
    onShowToast('success', editingTarget ? t('Product updated!') : t('Product added!'));

    void runOptimisticDomain({
      actions: [
        editingTarget
          ? {
              type: 'update',
              domain: 'products',
              targetId,
              patch: tempProduct as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { product?: Product } | undefined)?.product,
            }
          : {
              type: 'create',
              domain: 'products',
              tempItem: tempProduct as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { product?: Product } | undefined)?.product,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; product?: Product; message?: string }>(endpoint, {
          method,
          silent: true,
          body: JSON.stringify(payload),
        }),
      scope: 'products',
      errorMessage: t('Could not save product.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Save failed.'));
      },
    });
  };

  const handleConfirmDelete = async () => {
    if (!deletingProd) return;
    setDelBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/products/${deletingProd.id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Delete failed.'));
        return;
      }
      setDeletingProd(null);
      await onRefresh();
      onShowToast('success', t('Deleted {{name}}', { name: deletingProd.name }));
    } finally {
      setDelBusy(false);
    }
  };

  const costNum = parseFloat(wholesalePrice);
  const sellNum = parseFloat(sellingPrice);
  const hasCost = !Number.isNaN(costNum) && costNum > 0;
  const hasSell = !Number.isNaN(sellNum) && sellNum > 0;
  const profitDiff = hasCost && hasSell ? sellNum - costNum : 0;
  const isProfit = profitDiff > 0.001;
  const isLoss = profitDiff < -0.001;
  const markupPct = hasCost && costNum > 0 ? ((profitDiff / costNum) * 100).toFixed(1) : '0';
  const marginPct = hasSell && sellNum > 0 ? ((profitDiff / sellNum) * 100).toFixed(1) : '0';

  const parsedGstPreview = Number(gstRateInput) || 0;
  const sellPreview = Number(sellingPrice) || 0;

  return (
    <View style={{ flex: 1 }}>
      {/* Top Action Controls */}
      <View style={[styles.top, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <ThemedButton
            title={t('Add Product')}
            icon="add-outline"
            compact
            onPress={openAddForm}
            style={{ flex: 1, minWidth: 120 }}
          />
          <ThemedButton
            title={t('Bulk Import')}
            variant="secondary"
            icon="cloud-upload-outline"
            compact
            onPress={() => setBulkOpen(true)}
            style={{ flex: 1, minWidth: 120 }}
          />
          <TouchableOpacity
            onPress={() => openBarcodePrint(null)}
            accessibilityLabel={canPrintBarcode ? t('Print Barcode Labels') : t('Barcode printing locked')}
            style={[
              styles.scanBtn,
              { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
            ]}
          >
            <ReactIcon
              icon={canPrintBarcode ? LuPrinter : LuLock}
              size={20}
              color={canPrintBarcode ? tokens.palette.accent : tokens.amberText}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setScannerTarget('search');
              setScannerOpen(true);
            }}
            accessibilityLabel={t('Scan Barcode')}
            style={[
              styles.scanBtn,
              { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
            ]}
          >
            <ReactIcon icon={LuBarcode} size={20} color={tokens.text} />
          </TouchableOpacity>
        </View>

        <LabeledInput
          value={searchQuery}
          onChangeText={(v) => {
            setSearchQuery(v);
            setPage(1);
          }}
          leftIcon="search-outline"
          placeholder={t('Search product name, SKU, barcode...')}
        />

        <HorizontalChips
          multiple
          allId="all"
          options={[
            { id: 'all', label: t('All Stock') },
            { id: 'in_stock', label: t('In Stock') },
            { id: 'low', label: t('Low Stock') },
            { id: 'out', label: t('Out of Stock') },
            ...(hasExpiryProducts ? [{ id: 'expiring', label: t('Expiring / Expired') }] : []),
          ]}
          selectedValues={stockStatusFilters}
          onSelectValues={(next) => {
            setStockStatusFilters(next);
            setPage(1);
          }}
        />

        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Category')}
              allLabel={t('All Categories')}
              searchable
              selected={selectedCategories}
              onChange={(next) => {
                setSelectedCategories(next);
                setPage(1);
              }}
              options={categoryList.map((c) => ({ id: c, label: c }))}
            />
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Tracking')}
              allLabel={t('All Tracking')}
              selected={trackingFilters}
              onChange={(next) => {
                setTrackingFilters(next);
                setPage(1);
              }}
              options={[
                { id: 'none', label: t('Standard') },
                { id: 'imei', label: t('Mobile IMEI') },
                { id: 'dual_serial', label: t('AC Dual Serial') },
                { id: 'serial', label: t('TV / Serial') },
              ]}
            />
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Product Type')}
              allLabel={t('All Product Types')}
              selected={productTypeFilters}
              onChange={(next) => {
                setProductTypeFilters(next);
                setPage(1);
              }}
              options={PRODUCT_TYPE_OPTIONS.map((opt) => ({ id: opt.value, label: t(opt.label) }))}
            />
          </View>
          <View style={{ flex: 1, minWidth: 115 }}>
            <MultiSelectFilterField
              label={t('GST %')}
              allLabel={t('All GST')}
              selected={gstFilters}
              onChange={(next) => {
                setGstFilters(next);
                setPage(1);
              }}
              options={gstRateOptions}
            />
          </View>
        </View>

        <HorizontalChips
          options={[
            { id: 'all', label: t('All Types') },
            { id: 'single', label: t('Single Product') },
            { id: 'variants', label: t('Has Variants') },
          ]}
          selected={variantFilter}
          onSelect={(v) => {
            setVariantFilter(v as typeof variantFilter);
            setPage(1);
          }}
        />

        <HorizontalChips
          options={[
            { id: 'default', label: t('Sort: Default') },
            { id: 'name_asc', label: t('Name (A-Z)') },
            { id: 'stock_asc', label: t('Stock (Low-High)') },
            { id: 'stock_desc', label: t('Stock (High-Low)') },
          ]}
          selected={sortBy}
          onSelect={(v) => {
            setSortBy(v as typeof sortBy);
            setPage(1);
          }}
        />

        <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => {
              setSelectedCategories([]);
              setProductTypeFilters([]);
              setStockStatusFilters([]);
              setTrackingFilters([]);
              setGstFilters([]);
              setVariantFilter('all');
              setPage(1);
            }}
            style={[
              styles.kpiBox,
              {
                minWidth: 96,
                backgroundColor: tokens.card,
                borderColor:
                  selectedCategories.length === 0 && stockStatusFilters.length === 0
                    ? tokens.palette.accent
                    : tokens.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Products')}</Text>
            <Text style={[styles.kpiVal, { color: tokens.text }]}>{products.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.78}
            onPress={() => {
              setStockStatusFilters((prev) => toggleMultiFilterValue(prev, 'low'));
              setPage(1);
            }}
            style={[
              styles.kpiBox,
              {
                minWidth: 96,
                backgroundColor: stockStatusFilters.includes('low') ? tokens.roseBg : tokens.card,
                borderColor: stockStatusFilters.includes('low') ? tokens.roseText : tokens.border,
              },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Low Stock')}</Text>
            <Text style={[styles.kpiVal, { color: tokens.roseText }]}>{stats.lowCount}</Text>
          </TouchableOpacity>
          <View
            style={[
              styles.kpiBox,
              { minWidth: 110, backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Valuation')}</Text>
            <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
              ₹{formatIndianCurrency(stats.totalValuation, 0)}
            </Text>
          </View>
        </View>
      </View>

      <FlatList
        key={`inv-${prodCols}`}
        numColumns={prodCols}
        data={paged.slice}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        columnWrapperStyle={prodCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          { padding: 12, paddingTop: 4, gap: 10, paddingBottom: 24 },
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
        ListEmptyComponent={
          <EmptyState
            icon="cube-outline"
            title={t('No matching products')}
            subtitle={t('Tap Add Product or Bulk Import to build inventory')}
          />
        }
        ListFooterComponent={
          <PaginationBar
            currentPage={paged.safePage}
            totalItems={paged.totalItems}
            pageSize={12}
            onPageChange={setPage}
            label={t('products')}
          />
        }
        renderItem={({ item }) => {
          const isLow = isLowStockProduct(item);
          const isTracked = isStockTrackedProduct(item);
          const pType = normalizeProductType(item.productType);
          const expInfo = getExpiryStatus(item.expiryDate);
          const margin = (Number(item.sellingPrice) || 0) - getProductUnitCost(item);
          return (
            <View style={{ flex: 1, maxWidth: prodCols > 1 ? `${100 / prodCols}%` : '100%', minWidth: 0 }}>
              <Card style={{ gap: 8, height: prodCols > 1 ? '100%' : undefined }}>
                <View style={styles.rowBetween}>
                  {(item.photoUrl || item.photoUrls?.[0]) ? (
                    <View
                      style={[
                        styles.thumbBox,
                        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                      ]}
                    >
                      <Image
                        source={{ uri: item.photoUrl || item.photoUrls?.[0] }}
                        style={styles.thumbImage}
                        resizeMode="cover"
                      />
                    </View>
                  ) : null}
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={[styles.prodName, { color: tokens.text }]}>{item.name}</Text>
                      {pType !== 'physical' ? (
                        <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                      ) : null}
                      {item.trackingType === 'imei' ? (
                        <Badge label={t('IMEI')} tone="blue" />
                      ) : item.trackingType === 'dual_serial' ? (
                        <Badge label={t('AC S/N')} tone="blue" />
                      ) : item.trackingType === 'serial' ? (
                        <Badge label={t('Serial')} tone="blue" />
                      ) : null}
                      {item.badge ? <Badge label={item.badge} tone="accent" /> : null}
                      {expInfo && expInfo.state !== 'ok' ? (
                        <Badge
                          label={
                            expInfo.state === 'expired'
                              ? t('Expired')
                              : expInfo.diffDays === 0
                                ? t('Exp Today')
                                : t('Exp {{days}}d', { days: expInfo.diffDays })
                          }
                          tone={expInfo.state === 'expired' ? 'rose' : 'amber'}
                        />
                      ) : null}
                    </View>
                    <Text style={[styles.prodMeta, { color: tokens.textMuted }]}>
                      {t('{{category}} • GST {{rate}}% ({{mode}})', {
                        category: t(item.category || 'General'),
                        rate: item.gstRate || 0,
                        mode: item.isTaxInclusive !== false ? t('Inc') : t('Exc'),
                      })}
                      {item.barcode ? ` • ${item.barcode}` : ''}
                    </Text>
                    {(item.manufactureDate || item.expiryDate) ? (
                      <Text style={[styles.prodMeta, { color: tokens.textMuted }]}>
                        {item.manufactureDate
                          ? t('Mfg: {{date}}', { date: formatShortDate(item.manufactureDate) })
                          : ''}
                        {item.manufactureDate && item.expiryDate ? ' • ' : ''}
                        {item.expiryDate
                          ? t('Exp: {{date}}', { date: formatShortDate(item.expiryDate) })
                          : ''}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={[styles.price, { color: tokens.text }]}>
                      ₹{Number(item.sellingPrice || 0).toFixed(2)}
                    </Text>
                    {isTracked ? (
                      <Badge
                        label={t('Stock: {{stock}} {{unit}}', {
                          stock: item.stock || 0,
                          unit: t(item.unit || 'pcs'),
                        })}
                        tone={isLow ? 'rose' : 'emerald'}
                      />
                    ) : (
                      <Badge label={t('No Stock Needed')} tone="blue" />
                    )}
                  </View>
                </View>

                <VariantStockChips product={item} limit={4} />

                <View style={[styles.footerRow, { borderTopColor: tokens.border, flexWrap: 'wrap', gap: 6 }]}>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    {item.hasVariants && item.variants?.length
                      ? t('{{count}} Variants', { count: item.variants.length })
                      : t('Margin: ₹{{amount}}', { amount: margin.toFixed(0) })}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {serialTrackingEnabled && item.trackingType && item.trackingType !== 'none' ? (
                      <ThemedButton
                        title={
                          item.trackingType === 'imei'
                            ? t('Manage IMEI')
                            : (item.trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))
                        }
                        variant="secondary"
                        compact
                        onPress={() => setUnitMgmtTarget({ open: true, product: item, variant: null })}
                      />
                    ) : null}
                    {canPrintBarcode ? (
                      <ThemedButton
                        title={t('Print')}
                        variant="secondary"
                        icon="print-outline"
                        compact
                        onPress={() => openBarcodePrint(item)}
                      />
                    ) : null}
                    <ThemedButton
                      title={t('Edit')}
                      variant="secondary"
                      compact
                      onPress={() => openEditForm(item)}
                    />
                    <ThemedButton
                      title={t('Delete')}
                      variant="danger"
                      compact
                      onPress={() => setDeletingProd(item)}
                    />
                  </View>
                </View>
              </Card>
            </View>
          );
        }}
        showsVerticalScrollIndicator={false}
      />

      {/* Add/Edit Product Modal (Matches Desktop InventoryScreen 5-Section Structure) */}
      <Modal
        visible={formOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFormOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(true),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={editingProd ? t('Edit {{name}}', { name: editingProd.name }) : t('Add New Product')}
              subtitle={t('Complete product identity, pricing, GST, variants & dimensions')}
              onClose={() => setFormOpen(false)}
            />

            <KeyboardAwareScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ padding: 14, gap: 14 }}
            >
              {/* SECTION 1: PRODUCT TITLE & CLASSIFICATION */}
              <View style={styles.sectionBlock}>
                <SectionTitle
                  icon="pricetag-outline"
                  title={t('1. Product Title & Classification')}
                  accentColor={tokens.palette.accent}
                  borderColor={tokens.border}
                  textColor={tokens.text}
                />

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
                    {t('Product Type')}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {PRODUCT_TYPE_OPTIONS.map((opt) => {
                      const active = productType === opt.value;
                      const TypeIcon =
                        opt.value === 'service'
                          ? LuBriefcase
                          : opt.value === 'license'
                            ? LuKeyRound
                            : opt.value === 'digital'
                              ? LuFileDigit
                              : LuPackage;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          activeOpacity={0.8}
                          onPress={() => handleSelectProductType(opt.value)}
                          style={[
                            styles.typeCard,
                            {
                              backgroundColor: active ? tokens.cardSecondary : tokens.card,
                              borderColor: active ? tokens.palette.accent : tokens.borderStrong,
                            },
                          ]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                            <ReactIcon
                              icon={TypeIcon}
                              size={16}
                              color={active ? tokens.palette.accent : tokens.textMuted}
                            />
                            {!opt.maintainsStock ? (
                              <Text
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: '700',
                                  color: tokens.palette.accent,
                                }}
                              >
                                {t('No Stock')}
                              </Text>
                            ) : null}
                          </View>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                            {t(opt.label)}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                            {t(opt.description)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
                      {t('Product Photos')} ({t('Optional')})
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textMuted }}>
                      {photoUrls.length}/{MAX_PRODUCT_PHOTOS}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.photoCard,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {photoUrls.length > 0 ? (
                        photoUrls.map((uri, idx) => (
                          <View
                            key={`mob-photo-${idx}`}
                            style={[
                              styles.photoPreviewBox,
                              { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
                            ]}
                          >
                            <Image source={{ uri }} style={styles.thumbImage} resizeMode="cover" />
                            <TouchableOpacity
                              onPress={() => handleRemoveProductPhoto(idx)}
                              accessibilityLabel={t('Remove photo')}
                              style={styles.removePhotoBtn}
                            >
                              <ReactIcon icon={LuX} size={11} color="#ffffff" />
                            </TouchableOpacity>
                          </View>
                        ))
                      ) : (
                        <View
                          style={[
                            styles.photoPreviewBox,
                            { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
                          ]}
                        >
                          <ReactIcon icon={LuImage} size={22} color={tokens.textMuted} />
                        </View>
                      )}
                    </View>
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
                        {photoBusy
                          ? t('Optimizing photo...')
                          : photoUrls.length >= MAX_PRODUCT_PHOTOS
                            ? t('Maximum {{count}} product images uploaded.', { count: MAX_PRODUCT_PHOTOS })
                            : photoUrls.length > 0
                              ? t('{{count}} of {{max}} photos attached', {
                                  count: photoUrls.length,
                                  max: MAX_PRODUCT_PHOTOS,
                                })
                              : t('PNG, JPG or WebP, automatically resized for fast sync')}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <ThemedButton
                          title={photoUrls.length > 0 ? t('Add photos') : t('Choose photos')}
                          variant="secondary"
                          compact
                          disabled={photoBusy || photoUrls.length >= MAX_PRODUCT_PHOTOS}
                          onPress={() => handlePickProductPhoto('gallery')}
                        />
                        <ThemedButton
                          title={t('Camera')}
                          variant="secondary"
                          compact
                          disabled={photoBusy || photoUrls.length >= MAX_PRODUCT_PHOTOS}
                          onPress={() => handlePickProductPhoto('camera')}
                        />
                        {photoUrls.length > 0 ? (
                          <ThemedButton
                            title={t('Clear all')}
                            variant="secondary"
                            compact
                            disabled={photoBusy}
                            onPress={() => handleRemoveProductPhoto()}
                          />
                        ) : null}
                      </View>
                    </View>
                  </View>
                </View>

                <LabeledInput
                  label={t('Product Title')}
                  required
                  value={name}
                  onChangeText={setName}
                  placeholder={t('e.g. Amul Pure Ghee 1L Tin')}
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Category')}
                      required
                      value={category}
                      onChangeText={setCategory}
                      placeholder={t('e.g. Grocery, Clothing')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Badge')}
                      value={badge}
                      onChangeText={setBadge}
                      placeholder={t('e.g. Bestseller')}
                    />
                  </View>
                </View>

                <HorizontalChips
                  options={BADGE_OPTIONS.map((b) => ({ id: b, label: b }))}
                  selected={badge}
                  onSelect={(b) => setBadge(badge === b ? '' : b)}
                />

                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Barcode')}
                      value={barcode}
                      onChangeText={setBarcode}
                      placeholder={t('Scan or enter barcode')}
                    />
                  </View>
                  <TouchableOpacity
                    onPress={() => setBarcode(generateRandomBarcode())}
                    style={[
                      styles.inlineActionBtn,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong },
                    ]}
                  >
                    <ReactIcon icon={LuRefreshCw} size={14} color={tokens.palette.accent} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                      {t('Auto')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setScannerTarget('form');
                      setScannerOpen(true);
                    }}
                    style={[styles.inlineScanBtn, { backgroundColor: tokens.palette.accent }]}
                  >
                    <ReactIcon icon={LuBarcode} size={18} color={tokens.palette.accentFg} />
                  </TouchableOpacity>
                </View>

                <LabeledInput
                  label={t('SKU (Stock Keeping Unit)')}
                  value={sku}
                  onChangeText={setSku}
                  placeholder={t('e.g. SKU-SHIRT-001')}
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <DatePickerField
                    label={t('Mfg Date')}
                    value={manufactureDate}
                    onChange={setManufactureDate}
                    placeholder={t('Select Mfg')}
                    allowClear
                    compact
                    containerStyle={{ flex: 1 }}
                  />
                  <DatePickerField
                    label={t('Expiry Date')}
                    value={expiryDate}
                    onChange={setExpiryDate}
                    placeholder={t('Select Exp')}
                    allowClear
                    compact
                    containerStyle={{ flex: 1 }}
                  />
                </View>
              </View>

              {/* SECTION 2: DESCRIPTION & KEY HIGHLIGHTS */}
              <View style={styles.sectionBlock}>
                <SectionTitle
                  icon="document-text-outline"
                  title={t('2. Description & Key Highlights')}
                  accentColor={tokens.palette.accent}
                  borderColor={tokens.border}
                  textColor={tokens.text}
                />

                <LabeledInput
                  label={t('Product Description')}
                  multiline
                  value={description}
                  onChangeText={setDescription}
                  placeholder={t('Provide detailed description, specifications, or ingredients...')}
                />

                <LabeledInput
                  label={t('Key Highlights')}
                  multiline
                  value={keyHighlights}
                  onChangeText={setKeyHighlights}
                  placeholder={'• 100% Pure & Natural\n• Rich in Vitamin A & D'}
                  helper="Enter 1 highlight per line"
                />
              </View>

              {/* SECTION 3: PRICING, DISCOUNT & TAXATION */}
              <View style={styles.sectionBlock}>
                <SectionTitle
                  icon="cash-outline"
                  title={t('3. Pricing, Discount & Taxation')}
                  accentColor={tokens.palette.accent}
                  borderColor={tokens.border}
                  textColor={tokens.text}
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Original Price (MRP ₹)')}
                      required
                      keyboardType="decimal-pad"
                      value={originalPrice}
                      onChangeText={handleOriginalPriceChange}
                      placeholder={t('e.g. 27')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Discount (%)')}
                      keyboardType="decimal-pad"
                      value={discount}
                      onChangeText={handleDiscountChange}
                      placeholder={t('e.g. 5')}
                    />
                  </View>
                </View>

                <View
                  style={[
                    styles.highlightPriceCard,
                    {
                      backgroundColor: tokens.palette.accentSoft,
                      borderColor: tokens.palette.accentBorder,
                    },
                  ]}
                >
                  <LabeledInput
                    label={t('Customer Final Price (₹)')}
                    required
                    keyboardType="decimal-pad"
                    value={sellingPrice}
                    onChangeText={setSellingPrice}
                    placeholder={t('e.g. 25')}
                  />
                </View>

                {/* Wholesale Cost & Live Profit/Loss Indicator */}
                <View
                  style={[
                    styles.subBox,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <LabeledInput
                    label={t('Wholesale / Manufacturing Cost Price (₹)')}
                    keyboardType="decimal-pad"
                    value={wholesalePrice}
                    onChangeText={setWholesalePrice}
                    placeholder={t('e.g. 14 (Your Cost / Wholesale Price)')}
                    helper="Aapko ye product kitne me pada ya manufacture hua"
                  />

                  {!hasCost ? (
                    <View
                      style={[
                        styles.profitBanner,
                        { backgroundColor: tokens.card, borderColor: tokens.border },
                      ]}
                    >
                      <ReactIcon icon={LuInfo} size={16} color={tokens.textMuted} />
                      <Text style={{ flex: 1, fontSize: 11.5, color: tokens.textMuted }}>
                        {t('Wholesale price daalo taaki profit/loss calculate ho sake.')}
                      </Text>
                    </View>
                  ) : !hasSell ? (
                    <View
                      style={[
                        styles.profitBanner,
                        { backgroundColor: tokens.card, borderColor: tokens.border },
                      ]}
                    >
                      <ReactIcon icon={LuInfo} size={16} color={tokens.textMuted} />
                      <Text style={{ flex: 1, fontSize: 11.5, color: tokens.textMuted }}>
                        {t('Set final selling price to see profit.')}
                      </Text>
                    </View>
                  ) : isProfit ? (
                    <View
                      style={[
                        styles.profitBanner,
                        { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder },
                      ]}
                    >
                      <ReactIcon icon={LuTrendingUp} size={17} color={tokens.emeraldText} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.emeraldText }}>
                          {t('Profit: +₹{{amount}} / unit', { amount: profitDiff.toFixed(2) })}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: tokens.emeraldText }}>
                          {t('Cost ₹{{cost}} → Sell ₹{{sell}} ({{margin}}% margin)', {
                            cost: costNum,
                            sell: sellNum,
                            margin: marginPct,
                          })}
                        </Text>
                      </View>
                      <Badge label={`+${markupPct}%`} tone="emerald" />
                    </View>
                  ) : isLoss ? (
                    <View
                      style={[
                        styles.profitBanner,
                        { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder },
                      ]}
                    >
                      <ReactIcon icon={LuTrendingDown} size={17} color={tokens.roseText} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.roseText }}>
                          {t('Loss: -₹{{amount}} / unit', { amount: Math.abs(profitDiff).toFixed(2) })}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: tokens.roseText }}>
                          {t('Warning: Selling price is lower than cost price!')}
                        </Text>
                      </View>
                      <Badge label={`${markupPct}%`} tone="rose" />
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.profitBanner,
                        { backgroundColor: tokens.mutedBg, borderColor: tokens.border },
                      ]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
                        {t('Break-Even: ₹0.00 (No Profit, No Loss)')}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                  {t('GST Tax Rate (%)')}
                </Text>
                <HorizontalChips
                  options={GST_RATES.map((r) => ({ id: String(r), label: t('{{rate}}% GST', { rate: r }) }))}
                  selected={
                    gstRateInput.trim() !== '' && GST_RATES.includes(Number(gstRateInput))
                      ? String(Number(gstRateInput))
                      : ''
                  }
                  onSelect={(id) => setGstRateInput(id)}
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Custom GST Rate (%)')}
                      keyboardType="decimal-pad"
                      value={gstRateInput}
                      onChangeText={(val) => {
                        const clean = val.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
                        setGstRateInput(clean);
                      }}
                      placeholder={t('e.g. 3 or 0.25')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('HSN / SAC Code')}
                      value={hsnCode}
                      onChangeText={setHsnCode}
                      placeholder={t('e.g. 2106')}
                    />
                  </View>
                </View>

                {/* Inclusive vs Exclusive Radio Chips */}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { id: true, label: 'Inclusive (tax in price)' },
                    { id: false, label: 'Exclusive (added at bill)' },
                  ].map((opt) => {
                    const active = isTaxInclusive === opt.id;
                    return (
                      <TouchableOpacity
                        key={String(opt.id)}
                        onPress={() => setIsTaxInclusive(opt.id)}
                        style={[
                          styles.taxRadioBtn,
                          {
                            backgroundColor: active ? tokens.palette.accentSoft : tokens.cardSecondary,
                            borderColor: active ? tokens.palette.accent : tokens.border,
                          },
                        ]}
                      >
                        <ReactIcon
                          icon={active ? LuCircleDot : LuCircle}
                          size={16}
                          color={active ? tokens.palette.accent : tokens.textMuted}
                        />
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 11.5,
                            fontWeight: active ? '700' : '500',
                            color: active ? tokens.palette.accent : tokens.textSecondary,
                          }}
                        >
                          {t(opt.label)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Live GST Preview Banner */}
                {parsedGstPreview > 0 && (
                  <View
                    style={[
                      styles.gstPreviewBox,
                      {
                        backgroundColor: isTaxInclusive ? tokens.purpleBg : tokens.blueBg,
                        borderColor: isTaxInclusive ? tokens.purpleBorder : tokens.blueBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        lineHeight: 16,
                        color: isTaxInclusive ? tokens.purpleText : tokens.blueText,
                      }}
                    >
                      <Text style={{ fontWeight: '700' }}>
                        {isTaxInclusive ? t('Inclusive of GST:') : t('Exclusive of GST:')}
                      </Text>
                      {' '}
                      {isTaxInclusive
                        ? t(
                            'Final price ₹{{price}} already includes {{gst}}% GST (Taxable: ₹{{taxable}} + GST: ₹{{tax}}).',
                            {
                              price: sellPreview.toFixed(2),
                              gst: parsedGstPreview,
                              taxable: ((sellPreview * 100) / (100 + parsedGstPreview)).toFixed(2),
                              tax: ((sellPreview * parsedGstPreview) / (100 + parsedGstPreview)).toFixed(2),
                            }
                          )
                        : t(
                            'Billing adds {{gst}}% GST (₹{{tax}}) on top of final price ₹{{price}} (Total: ₹{{total}}).',
                            {
                              gst: parsedGstPreview,
                              price: sellPreview.toFixed(2),
                              tax: ((sellPreview * parsedGstPreview) / 100).toFixed(2),
                              total: (sellPreview * (1 + parsedGstPreview / 100)).toFixed(2),
                            }
                          )}
                    </Text>
                  </View>
                )}
              </View>

              {/* SECTION 4: OPTIONS, VARIANTS & QUANTITY TRACKING */}
              <View style={styles.sectionBlock}>
                <SectionTitle
                  icon="options-outline"
                  title={t('4. Options, Variants & Quantity Tracking')}
                  accentColor={tokens.palette.accent}
                  borderColor={tokens.border}
                  textColor={tokens.text}
                />

                <View style={styles.switchRow}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text, flex: 1 }}>
                    {t('This product has multiple options (Size, Color)')}
                  </Text>
                  <Switch value={hasVariants} onValueChange={handleToggleHasVariants} />
                </View>

                {formRequiresStock && serialTrackingEnabled && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>
                      {t('Track Serial / IMEI')}
                    </Text>
                    <HorizontalChips
                      options={[
                        { id: 'none', label: t('None (Regular Stock)') },
                        { id: 'imei', label: t('Mobile (SR No. / IMEI 1 / IMEI 2)') },
                        { id: 'dual_serial', label: t('AC (Srno-Indoor & Srno-Outdoor)') },
                        { id: 'serial', label: t('TV / Electronics (Serial No.)') },
                      ]}
                      selected={trackingType}
                      onSelect={(val) => setTrackingType(val as TrackingType)}
                    />
                    {isSerialTrackingActive && (
                      <View style={[styles.subBox, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                        <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
                          {t('Stock auto-calculates from individual IMEI/Serial units added via Purchase or Opening Stock.')}
                        </Text>
                        <HorizontalChips
                          options={WARRANTY_PRESETS.map((w) => ({ id: String(w.months), label: t(w.label) }))}
                          selected={defaultWarrantyMonths}
                          onSelect={setDefaultWarrantyMonths}
                        />
                        <HorizontalChips
                          options={[
                            { id: 'sale_date', label: t('Warranty Starts: Sale Date') },
                            { id: 'purchase_date', label: t('Warranty Starts: Purchase Date') },
                          ]}
                          selected={warrantyStartsOn}
                          onSelect={(val) => setWarrantyStartsOn(val as WarrantyStartsOn)}
                        />
                      </View>
                    )}
                  </View>
                )}

                {hasVariants ? (
                  <View
                    style={[
                      styles.subBox,
                      { backgroundColor: tokens.purpleBg, borderColor: tokens.purpleBorder },
                    ]}
                  >
                    <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
                      <Text style={{ fontWeight: '700', fontSize: 13, color: tokens.text }}>
                        {t('Product Options')}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        {isSerialTrackingActive && trackingType === 'imei' && (
                          <ThemedButton
                            title={t('Preset: RAM/Storage + Color')}
                            variant="secondary"
                            compact
                            onPress={handleApplyMobilePreset}
                          />
                        )}
                        <ThemedButton
                          title={t('+ Add Option')}
                          variant="secondary"
                          compact
                          onPress={handleAddOption}
                        />
                      </View>
                    </View>

                    {options.map((opt, optIdx) => (
                      <View
                        key={optIdx}
                        style={[
                          styles.varRow,
                          { backgroundColor: tokens.card, borderColor: tokens.border },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                            {t('Option #{{num}}', { num: optIdx + 1 })}
                          </Text>
                          {options.length > 1 && (
                            <TouchableOpacity onPress={() => handleRemoveOption(optIdx)}>
                              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.roseText }}>
                                {t('Remove')}
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>

                        <LabeledInput
                          label={t('Option name')}
                          required
                          value={opt.name}
                          onChangeText={(v) => handleOptionFieldChange(optIdx, 'name', v)}
                          placeholder={t('Size, Color, Material...')}
                        />

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {(['text', 'color'] as const).map((optType) => {
                            const active = (opt.type || 'text') === optType;
                            return (
                              <TouchableOpacity
                                key={optType}
                                onPress={() => handleOptionFieldChange(optIdx, 'type', optType)}
                                style={[
                                  styles.taxRadioBtn,
                                  {
                                    backgroundColor: active
                                      ? tokens.palette.accentSoft
                                      : tokens.cardSecondary,
                                    borderColor: active ? tokens.palette.accent : tokens.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: active ? '700' : '500',
                                    color: active ? tokens.palette.accent : tokens.textSecondary,
                                  }}
                                >
                                  {optType === 'text' ? t('Text Choices') : t('Color Swatches')}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        {opt.choices.length > 0 && (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {opt.choices.map((ch) => (
                              <TouchableOpacity
                                key={ch}
                                onPress={() => handleRemoveChoice(optIdx, ch)}
                                style={[
                                  styles.choiceTag,
                                  { backgroundColor: tokens.purpleBg, borderColor: tokens.purpleBorder },
                                ]}
                              >
                                {opt.type === 'color' && (
                                  <View
                                    style={[
                                      styles.colorDot,
                                      { backgroundColor: resolveColorHex(ch), borderColor: tokens.borderStrong },
                                    ]}
                                  />
                                )}
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.purpleText }}>
                                  {ch}
                                </Text>
                                <ReactIcon icon={LuX} size={12} color={tokens.purpleText} />
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}

                        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                          <View style={{ flex: 1 }}>
                            <LabeledInput
                              label={t('Choices (comma separated)')}
                              value={choiceInputs[optIdx] || ''}
                              onChangeText={(val) =>
                                setChoiceInputs((prev) => ({ ...prev, [optIdx]: val }))
                              }
                              onSubmitEditing={() =>
                                handleAddChoice(optIdx, choiceInputs[optIdx] || '')
                              }
                              placeholder={
                                opt.type === 'color' ? t('e.g. Red, #FF0000') : t('e.g. S, M, L')
                              }
                            />
                          </View>
                          {opt.type === 'color' && (
                            <TouchableOpacity
                              onPress={() => setColorPickerOptIdx(optIdx)}
                              accessibilityLabel={t('Pick color visually')}
                              style={{
                                width: 42,
                                height: 42,
                                borderRadius: 10,
                                borderWidth: 1.5,
                                borderColor: tokens.borderStrong,
                                backgroundColor: resolveColorHex(choiceInputs[optIdx] || '#000000'),
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <ReactIcon
                                icon={LuPalette}
                                size={18}
                                color="#ffffff"
                              />
                            </TouchableOpacity>
                          )}
                          <ThemedButton
                            title="Add"
                            compact
                            onPress={() => handleAddChoice(optIdx, choiceInputs[optIdx] || '')}
                          />
                        </View>
                      </View>
                    ))}

                    <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
                      <Text style={{ fontWeight: '700', fontSize: 12.5, color: tokens.text }}>
                        {t('Variants ({{count}} combinations)', { count: variants.length })}
                      </Text>
                      {excludedVariantKeys.length > 0 && (
                        <TouchableOpacity onPress={handleRestoreExcludedVariants}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.palette.accent }}>
                            {t('Restore {{count}} deleted', { count: excludedVariantKeys.length })}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {variants.length > 1 && (
                      <View
                        style={[
                          styles.varRow,
                          { backgroundColor: tokens.card, borderColor: tokens.border },
                        ]}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.textSecondary }}>
                          {t('Bulk Apply to All Variants')}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end' }}>
                          <View style={{ flex: 1 }}>
                            <LabeledInput
                              label={t('Price (₹)')}
                              keyboardType="decimal-pad"
                              value={bulkPrice}
                              onChangeText={setBulkPrice}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <LabeledInput
                              label={t('Disc (%)')}
                              keyboardType="decimal-pad"
                              value={bulkDiscount}
                              onChangeText={setBulkDiscount}
                            />
                          </View>
                          {formRequiresStock && !isSerialStockActive && (
                            <View style={{ flex: 1 }}>
                              <LabeledInput
                                label={t('Qty')}
                                keyboardType="numeric"
                                value={bulkStock}
                                onChangeText={setBulkStock}
                              />
                            </View>
                          )}
                          <ThemedButton title={t('Apply')} compact onPress={handleApplyBulkPricing} />
                        </View>
                      </View>
                    )}

                    {variants.length === 0 ? (
                      <Text style={{ fontSize: 12, color: tokens.textMuted, textAlign: 'center', paddingVertical: 8 }}>
                        {t('Add option name & choices above to generate variant combinations.')}
                      </Text>
                    ) : (
                      variants.map((v, idx) => (
                        <View
                          key={v.id}
                          style={[
                            styles.varRow,
                            { borderColor: tokens.border, backgroundColor: tokens.card },
                          ]}
                        >
                          <View style={styles.rowBetween}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                              <View
                                style={[
                                  styles.colorDot,
                                  {
                                    backgroundColor: resolveColorHex(v.title),
                                    borderColor: tokens.borderStrong,
                                  },
                                ]}
                              />
                              <Text style={{ fontWeight: '700', color: tokens.text, flex: 1 }}>
                                {v.title}
                              </Text>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Active')}</Text>
                              <Switch
                                value={v.isActive !== false}
                                onValueChange={(val) =>
                                  handleVariantFieldChange(idx, 'isActive', val)
                                }
                              />
                              <TouchableOpacity onPress={() => handleDeleteVariantRow(idx)}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>
                                  {t('Delete')}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>

                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <View style={{ flex: 1 }}>
                              <LabeledInput
                                label={t('Barcode')}
                                value={v.barcode}
                                onChangeText={(val) =>
                                  handleVariantFieldChange(idx, 'barcode', val)
                                }
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <LabeledInput
                                label={t('SKU')}
                                value={v.sku}
                                onChangeText={(val) => handleVariantFieldChange(idx, 'sku', val)}
                              />
                            </View>
                          </View>

                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            <View style={{ flex: 1 }}>
                              <LabeledInput
                                label={t('Regular (₹)')}
                                keyboardType="decimal-pad"
                                value={v.originalPrice}
                                onChangeText={(val) =>
                                  handleVariantFieldChange(idx, 'originalPrice', val)
                                }
                              />
                            </View>
                            <View style={{ flex: 0.9 }}>
                              <LabeledInput
                                label={t('Disc (%)')}
                                keyboardType="decimal-pad"
                                value={v.discount}
                                onChangeText={(val) =>
                                  handleVariantFieldChange(idx, 'discount', val)
                                }
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <LabeledInput
                                label={t('Final (₹)')}
                                keyboardType="decimal-pad"
                                value={v.sellingPrice}
                                onChangeText={(val) =>
                                  handleVariantFieldChange(idx, 'sellingPrice', val)
                                }
                              />
                            </View>
                            {formRequiresStock && (
                              <View style={{ flex: 0.85 }}>
                                <LabeledInput
                                  label={isSerialStockActive ? t('Stock (Auto)') : t('Qty')}
                                  keyboardType="numeric"
                                  editable={!isSerialStockActive}
                                  value={v.stock}
                                  onChangeText={(val) => handleVariantFieldChange(idx, 'stock', val)}
                                />
                              </View>
                            )}
                          </View>
                          {!formRequiresStock && (
                            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                              {t('No Stock Needed')} — {t('Stock tracking is not required for Service, License, or Digital products.')}
                            </Text>
                          )}
                          {formRequiresStock && isSerialStockActive && (
                            <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
                              <View style={{ flex: 1, minWidth: 110 }}>
                                <LabeledInput
                                  label={t('Warranty (Months)')}
                                  keyboardType="numeric"
                                  value={String(v.warrantyMonths ?? defaultWarrantyMonths)}
                                  onChangeText={(val) =>
                                    handleVariantFieldChange(idx, 'warrantyMonths', Number(val) || 0)
                                  }
                                />
                              </View>
                              {editingProd && serialTrackingEnabled ? (
                                <ThemedButton
                                  title={trackingType === 'imei' ? t('Manage IMEI') : (trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))}
                                  variant="secondary"
                                  compact
                                  onPress={() => {
                                    setFormOpen(false);
                                    setUnitMgmtTarget({
                                      open: true,
                                      product: editingProd,
                                      variant: editingProd.variants?.find((pv) => pv.id === v.id) || {
                                        ...v,
                                        originalPrice: Number(v.originalPrice) || 0,
                                        discount: Number(v.discount) || 0,
                                        sellingPrice: Number(v.sellingPrice) || 0,
                                        stock: Number(v.stock) || 0,
                                      },
                                    });
                                  }}
                                />
                              ) : null}
                            </View>
                          )}
                        </View>
                      ))
                    )}

                    {formRequiresStock && (
                      <LabeledInput
                        label={t('Low Stock Alert Threshold')}
                        keyboardType="numeric"
                        value={minStockAlert}
                        onChangeText={setMinStockAlert}
                        placeholder="10"
                      />
                    )}
                  </View>
                ) : !formRequiresStock ? (
                  <View
                    style={[
                      styles.subBox,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.palette.accent }}>
                      {t('No Stock Needed')}
                    </Text>
                    <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                      {t('Stock tracking is not required for Service, License, or Digital products.')}
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={styles.switchRow}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
                        {t('Track Inventory Quantity')}
                      </Text>
                      <Switch value={trackQuantity} onValueChange={setTrackQuantity} />
                    </View>

                    {isSerialStockActive ? (
                      <View style={[styles.subBox, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                        <View style={styles.rowBetween}>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                            {t('Auto Stock from Units')}: {editingProd ? Number(editingProd.stock || 0) : 0}
                          </Text>
                          {editingProd && serialTrackingEnabled ? (
                            <ThemedButton
                              title={trackingType === 'imei' ? t('Manage IMEI') : (trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))}
                              variant="secondary"
                              compact
                              onPress={() => {
                                setFormOpen(false);
                                setUnitMgmtTarget({ open: true, product: editingProd, variant: null });
                              }}
                            />
                          ) : null}
                        </View>
                        <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                          {t('Add IMEI/Serial units via Purchase Entry or after saving via Manage Units.')}
                        </Text>
                      </View>
                    ) : trackQuantity && (
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <LabeledInput
                            label={t('Quantity')}
                            required
                            keyboardType="numeric"
                            value={stock}
                            onChangeText={setStock}
                            placeholder={t('e.g. 25')}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <LabeledInput
                            label={t('Low Stock Alert')}
                            keyboardType="numeric"
                            value={minStockAlert}
                            onChangeText={setMinStockAlert}
                            placeholder="10"
                          />
                        </View>
                      </View>
                    )}
                  </View>
                )}

                <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                  {t('Unit')}
                </Text>
                <HorizontalChips
                  options={PRODUCT_UNIT_OPTIONS.map((u) => ({ id: u, label: t(u) }))}
                  selected={unit}
                  onSelect={setUnit}
                />
              </View>

              {/* SECTION 5: PROCESSING TIME & PACKAGE DIMENSIONS */}
              {formRequiresStock && (
              <View style={styles.sectionBlock}>
                <SectionTitle
                  icon="cube-outline"
                  title={t('5. Processing Time & Package Dimensions')}
                  accentColor={tokens.palette.accent}
                  borderColor={tokens.border}
                  textColor={tokens.text}
                />

                <LabeledInput
                  label={t('Processing Time (Days)')}
                  keyboardType="numeric"
                  value={processingTime}
                  onChangeText={setProcessingTime}
                  placeholder="0"
                />

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Weight (grams)')}
                      keyboardType="decimal-pad"
                      value={weight}
                      onChangeText={setWeight}
                      placeholder={t('e.g. 500')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Length (cm)')}
                      keyboardType="decimal-pad"
                      value={length}
                      onChangeText={setLength}
                      placeholder={t('e.g. 20')}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Breadth (cm)')}
                      keyboardType="decimal-pad"
                      value={breadth}
                      onChangeText={setBreadth}
                      placeholder={t('e.g. 15')}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Height (cm)')}
                      keyboardType="decimal-pad"
                      value={height}
                      onChangeText={setHeight}
                      placeholder={t('e.g. 10')}
                    />
                  </View>
                </View>
              </View>
              )}
            </KeyboardAwareScrollView>

            {/* Modal Sticky Footer */}
            <View
              style={[
                styles.modalFooter,
                { backgroundColor: tokens.card, borderTopColor: tokens.border },
              ]}
            >
              <ThemedButton
                title={t('Cancel')}
                variant="secondary"
                compact
                onPress={() => setFormOpen(false)}
                style={{ flex: 1 }}
              />
              <ThemedButton
                title={editingProd ? t('Save Changes') : t('Save Product')}
                variant="emerald"
                icon="checkmark-circle-outline"
                compact
                loading={saving}
                onPress={handleSaveProduct}
                style={{ flex: 1.5 }}
              />
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <BarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        products={products}
        onScanResult={(code) => {
          if (scannerTarget === 'form') {
            setBarcode(code);
          } else {
            setSearchQuery(code);
            setPage(1);
          }
        }}
      />

      <BulkUploadModal
        visible={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onSuccess={(summary) => {
          onShowToast('success', summary || t('Products imported successfully!'));
          onRefresh();
        }}
      />

      {canPrintBarcode ? (
        <BarcodePrintModal
          visible={barcodePrintTarget.open}
          onClose={() => setBarcodePrintTarget({ open: false, product: null })}
          products={products}
          initialProduct={barcodePrintTarget.product}
          settings={settings}
        />
      ) : null}

      <ConfirmDialog
        visible={Boolean(deletingProd)}
        title={t('Delete Product?')}
        message={t('Remove "{{name}}" from inventory?', { name: deletingProd?.name || '' })}
        confirmLabel={t('Delete Product')}
        loading={delBusy}
        onCancel={() => setDeletingProd(null)}
        onConfirm={handleConfirmDelete}
      />

      <ColorPickerModal
        visible={colorPickerOptIdx !== null}
        initialColor={colorPickerOptIdx !== null ? choiceInputs[colorPickerOptIdx] || '#000000' : '#000000'}
        title={t('Pick Variant Color Swatch')}
        onClose={() => setColorPickerOptIdx(null)}
        onSelect={(hex) => {
          if (colorPickerOptIdx !== null) {
            setChoiceInputs((prev) => ({ ...prev, [colorPickerOptIdx]: hex }));
          }
        }}
      />
      <UnitManagementModal
        visible={unitMgmtTarget.open}
        product={unitMgmtTarget.product}
        variant={unitMgmtTarget.variant}
        onClose={() => setUnitMgmtTarget({ open: false, product: null, variant: null })}
        onChanged={onRefresh}
        onShowToast={onShowToast}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { padding: 12, paddingBottom: 6, gap: 8 },
  scanBtn: {
    width: 40,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineScanBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineActionBtn: {
    height: 42,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiBox: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  kpiLabel: { fontSize: 10.5, fontWeight: '600' },
  kpiVal: { fontSize: 13.5, fontWeight: '800', marginTop: 2 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  prodName: { fontSize: 14, fontWeight: '700' },
  prodMeta: { fontSize: 11.5, marginTop: 2 },
  price: { fontSize: 15, fontWeight: '800' },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 12,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '95%',
    flexShrink: 1,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
  },
  sectionHeadText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  highlightPriceCard: {
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  subBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  profitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  taxRadioBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  gstPreviewBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  varRow: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  choiceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  colorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
  },
  thumbBox: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  typeCard: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    gap: 3,
  },
  photoCard: {
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  photoPreviewBox: {
    width: 58,
    height: 58,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  removePhotoBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(15,23,42,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
