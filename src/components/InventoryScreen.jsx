import React, { useState, useEffect, lazy, Suspense } from 'react';
import {
  LuPackage,
  LuPlus,
  LuSearch,
  LuTriangleAlert,
  LuPenLine,
  LuTrash2,
  LuBarcode,
  LuTag,
  LuCheck,
  LuX,
  LuFileText,
  LuSparkles,
  LuPercent,
  LuCircleCheck,
  LuRefreshCw,
  LuInfo,
  LuLayers,
  LuArrowRight,
  LuTruck,
  LuTrendingUp,
  LuTrendingDown,
  LuSlidersVertical,
  LuChevronDown,
  LuPalette,
  LuFileSpreadsheet,
  LuLoaderCircle,
  LuPrinter,
  LuCalendar,
  LuLock,
  LuSmartphone,
  LuUpload,
  LuImage,
  LuBriefcase,
  LuKeyRound,
  LuFileDigit
} from 'react-icons/lu';
const BulkUploadModal = lazy(() => import('./BulkUploadModal'));
const BarcodePrintModal = lazy(() => import('./BarcodePrintModal'));
const UnitManagementModal = lazy(() => import('./UnitManagementModal'));
import Pagination, { paginate } from './Pagination';
import {
  buildCanonicalOptionKey,
  mergeGeneratedVariants,
  normalizeTrackingType,
  resolveDefaultTrackingType,
  WARRANTY_PRESETS
} from '../../shared/unitTracking';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import {
  PRODUCT_TYPE_OPTIONS,
  PRODUCT_UNIT_OPTIONS,
  getProductTypeMeta,
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
  productTypeRequiresStock
} from '../../shared/productTypes';
import {
  MAX_PRODUCT_PHOTOS,
  normalizeProductPhotos,
  prepareProductPhotos
} from '../utils/productPhoto';
import MultiSelectFilter from './common/MultiSelectFilter';
import { apiClient, getApiData } from '../utils/apiClient';
import VariantStockChips from './common/VariantStockChips';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';

function formatShortDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return '';
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return String(ymd);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

function getExpiryStatus(expiryDate) {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}/.test(String(expiryDate))) return null;
  const [y, m, d] = String(expiryDate).slice(0, 10).split('-').map(Number);
  const exp = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { state: 'expired', label: 'Expired', diffDays };
  if (diffDays <= 30) return { state: 'soon', label: diffDays === 0 ? 'Expires Today' : `Exp in ${diffDays}d`, diffDays };
  return { state: 'ok', label: formatShortDate(expiryDate), diffDays };
}

export default function InventoryScreen({ products, settings = null, canPrintBarcode = true, onRequestUpgrade, onRefresh, token }) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'Inventory & stock catalog',
    'Manage catalog items, tax rates, pricing and stock alerts'
  );
  const openBarcodePrint = (product = null) => {
    if (!canPrintBarcode) {
      onRequestUpgrade?.();
      return;
    }
    setBarcodePrintState({ isOpen: true, product });
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [stockStatusFilters, setStockStatusFilters] = useState([]); // 'low' | 'out' | 'in_stock' | 'expiring'
  const [productTypeFilters, setProductTypeFilters] = useState([]); // 'physical' | 'service' | 'license' | 'digital'
  const [trackingFilters, setTrackingFilters] = useState([]); // 'none' | 'imei' | 'serial'
  const [gstFilters, setGstFilters] = useState([]);
  const [variantFilter, setVariantFilter] = useState('all'); // 'all' | 'single' | 'variants'
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'name_asc' | 'stock_asc' | 'stock_desc' | 'price_desc'
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedCategories, stockStatusFilters, productTypeFilters, trackingFilters, gstFilters, variantFilter, sortBy]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [barcodePrintState, setBarcodePrintState] = useState({ isOpen: false, product: null });
  const [unitModalState, setUnitModalState] = useState({ isOpen: false, product: null, variant: null });
  const [editingProduct, setEditingProduct] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [customGstMode, setCustomGstMode] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [isPhotoDragging, setIsPhotoDragging] = useState(false);
  const [isPhotoProcessing, setIsPhotoProcessing] = useState(false);
  const photoInputRef = React.useRef(null);

  // Form State
  const defaultFormState = {
    name: '',
    productType: 'physical',
    photoUrl: '',
    photoUrls: [],
    description: '',
    keyHighlights: '',
    hasVariants: false,
    options: [
      { name: '', type: 'text', choices: [] }
    ],
    variants: [],
    excludedVariantKeys: [],
    trackingType: 'none',
    defaultWarrantyMonths: 0,
    warrantyStartsOn: 'sale_date',
    originalPrice: '',
    discount: '',
    discountType: 'percent', // Pure percentage discount
    sellingPrice: '',
    costPrice: '',
    wholesalePrice: '',
    stock: '25',
    trackQuantity: true,
    minStockAlert: 10,
    unit: 'Pieces (pcs)',
    gstRate: 5,
    isTaxInclusive: true,
    taxType: 'inclusive',
    hsnCode: '2106',
    category: '',
    badge: '',
    barcode: '',
    sku: '',
    manufactureDate: '',
    expiryDate: '',
    processingTime: '0',
    weight: '',
    length: '',
    breadth: '',
    height: ''
  };

  const colorNameToHex = {
    black: '#000000',
    white: '#FFFFFF',
    red: '#EF4444',
    green: '#10B981',
    blue: '#3B82F6',
    yellow: '#FACC15',
    orange: '#F97316',
    purple: '#A855F7',
    pink: '#EC4899',
    brown: '#78350F',
    gray: '#6B7280',
    grey: '#6B7280',
    navy: '#1E3A8A',
    teal: '#14B8A6',
    maroon: '#800000',
    olive: '#84CC16',
    cyan: '#06B6D4',
    magenta: '#D946EF',
    silver: '#D1D5DB',
    gold: '#EAB308',
    beige: '#F5F5DC',
    coral: '#FB7185',
    indigo: '#6366F1'
  };

  const resolveColorHex = (str) => {
    if (!str) return '#000000';
    const clean = str.trim().toLowerCase();
    if (clean.startsWith('#')) return clean;
    if (colorNameToHex[clean]) return colorNameToHex[clean];
    return clean;
  };

  const [formData, setFormData] = useState(defaultFormState);
  const [choiceInputs, setChoiceInputs] = useState({});
  const [colorPickers, setColorPickers] = useState({});
  const [bulkPricing, setBulkPricing] = useState({ regularPrice: '', discount: '', stock: '' });

  const serialTrackingEnabled = settings?.enableSerialTracking === true;
  const formRequiresStock = productTypeRequiresStock(formData.productType);
  const isSerialTrackingActive = formRequiresStock && serialTrackingEnabled && normalizeTrackingType(formData.trackingType) !== 'none';
  const savedTrackingType = editingProduct ? normalizeTrackingType(editingProduct.trackingType) : 'none';
  const isSerialStockActive = formRequiresStock && (isSerialTrackingActive || (!serialTrackingEnabled && savedTrackingType !== 'none'));

  const hasExpiryProducts = products.some((p) => Boolean(p.expiryDate));
  const categoryList = React.useMemo(
    () => [...new Set(products.map(p => p.category || 'General'))],
    [products]
  );
  const gstRateOptions = React.useMemo(() => {
    const rates = new Set(['0', '5', '12', '18', '28']);
    products.forEach((p) => {
      if (p.gstRate !== undefined && p.gstRate !== null) {
        rates.add(String(Number(p.gstRate) || 0));
      }
    });
    return Array.from(rates)
      .sort((a, b) => Number(a) - Number(b))
      .map((r) => ({ value: r, label: `${r}%` }));
  }, [products]);

  const inventoryStats = React.useMemo(() => {
    let lowCount = 0;
    let totalValuation = 0;
    products.forEach((p) => {
      const stk = Math.max(0, Number(p.stock) || 0);
      const isSerialTracked = p.trackingType && p.trackingType !== 'none';
      if (isSerialTracked && p.trackedValuationTotal !== undefined) {
        totalValuation += Number(p.trackedValuationTotal) || 0;
      } else {
        const unitCost = Number(p.wholesalePrice || p.costPrice || p.sellingPrice) || 0;
        totalValuation += stk * unitCost;
      }
      const isTracked = isStockTrackedProduct(p);
      if (isTracked && stk <= (p.minStockAlert ?? 10)) {
        lowCount += 1;
      }
    });
    return {
      totalProducts: products.length,
      lowCount,
      totalValuation
    };
  }, [products]);

  // Auto-calculate final selling price when originalPrice or discount (%) changes
  const calculateFinalPrice = (orig, disc) => {
    const original = parseFloat(orig);
    const discountVal = parseFloat(disc);

    if (isNaN(original) || original <= 0) return '';
    if (isNaN(discountVal) || discountVal <= 0) return original.toString();

    // Pure percentage discount calculation: Final = Original - (Original * Disc%) / 100
    const final = original - (original * discountVal) / 100;
    return Math.max(0, Math.round(final * 100) / 100).toString();
  };

  // Helper to generate Cartesian combinations of options' choices while preserving existing variant pricing/stock
  const generateVariants = (optionsList, prevVariants = [], baseState = formData) => {
    return mergeGeneratedVariants(
      optionsList,
      prevVariants,
      baseState?.excludedVariantKeys || [],
      {
        originalPrice: baseState?.originalPrice || '',
        sellingPrice: baseState?.sellingPrice || '',
        discount: baseState?.discount || '',
        costPrice: baseState?.wholesalePrice || baseState?.costPrice || 0,
        stock: normalizeTrackingType(baseState?.trackingType) !== 'none' ? '0' : '10',
        warrantyMonths: Number(baseState?.defaultWarrantyMonths) || 0,
        calculateFinalPrice
      }
    );
  };

  const handleToggleHasVariants = (checked) => {
    setFormData(prev => {
      const ensuredOptions = prev.options && prev.options.length > 0 
        ? prev.options 
        : [{ name: '', type: 'text', choices: [] }];
      const newVariants = checked && prev.variants?.length === 0 
        ? generateVariants(ensuredOptions, prev.variants, prev) 
        : (checked ? prev.variants : []);
      return {
        ...prev,
        hasVariants: checked,
        options: ensuredOptions,
        variants: newVariants
      };
    });
  };

  const handleTrackingTypeChange = (nextType) => {
    const clean = normalizeTrackingType(nextType);
    setFormData(prev => ({
      ...prev,
      trackingType: clean,
      trackQuantity: clean !== 'none' ? true : prev.trackQuantity,
      stock: clean !== 'none' && !editingProduct ? '0' : prev.stock,
      variants: (prev.variants || []).map(v => ({
        ...v,
        trackQuantity: clean !== 'none' ? true : v.trackQuantity,
        stock: clean !== 'none' && !editingProduct ? '0' : v.stock
      }))
    }));
  };

  const handleProductTypeChange = (nextTypeRaw) => {
    const nextType = normalizeProductType(nextTypeRaw);
    const requiresStock = productTypeRequiresStock(nextType);
    const meta = getProductTypeMeta(nextType);
    const defaultHsns = new Set(['2106', '9983', '9973', '9999', '']);
    const defaultUnits = new Set(['Pieces (pcs)', 'Service (srv)', 'Licenses (lic)', 'pcs', '']);
    setFormData((prev) => ({
      ...prev,
      productType: nextType,
      trackQuantity: requiresStock ? (prev.productType === 'physical' ? prev.trackQuantity : true) : false,
      trackingType: requiresStock ? prev.trackingType : 'none',
      stock: requiresStock
        ? (prev.stock === '0' && !editingProduct ? '25' : prev.stock)
        : '0',
      hsnCode: !editingProduct && defaultHsns.has(String(prev.hsnCode || '').trim())
        ? meta.defaultHsn
        : prev.hsnCode,
      unit: !editingProduct && defaultUnits.has(String(prev.unit || '').trim())
        ? meta.defaultUnit
        : prev.unit,
      variants: (prev.variants || []).map((v) => ({
        ...v,
        trackQuantity: requiresStock ? (prev.productType === 'physical' ? v.trackQuantity !== false : true) : false,
        stock: requiresStock ? (v.stock === '0' && !editingProduct ? '10' : v.stock) : '0'
      }))
    }));
  };

  const handleProductPhotoFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
    if (files.length === 0) return;

    const currentCount = Array.isArray(formData.photoUrls) ? formData.photoUrls.length : 0;
    if (currentCount >= MAX_PRODUCT_PHOTOS) {
      setPhotoError(t('You can upload at most {{count}} product images.', { count: MAX_PRODUCT_PHOTOS }));
      return;
    }

    setPhotoError('');
    setIsPhotoProcessing(true);
    try {
      const { photos, skippedExtra, error } = await prepareProductPhotos(
        files,
        currentCount,
        MAX_PRODUCT_PHOTOS,
        { token }
      );
      if (photos.length > 0) {
        setFormData((prev) => {
          const existing = Array.isArray(prev.photoUrls) ? prev.photoUrls : [];
          const nextPhotos = [...existing, ...photos].slice(0, MAX_PRODUCT_PHOTOS);
          return {
            ...prev,
            photoUrls: nextPhotos,
            photoUrl: nextPhotos[0] || ''
          };
        });
      }
      if (error) {
        setPhotoError(error);
      } else if (skippedExtra > 0) {
        setPhotoError(t('You can upload at most {{count}} product images.', { count: MAX_PRODUCT_PHOTOS }));
      }
    } catch (err) {
      setPhotoError(err?.message || t('Unable to process the selected image. Please try another file.'));
    } finally {
      setIsPhotoProcessing(false);
    }
  };

  const handleRemoveProductPhoto = (index) => {
    setFormData((prev) => {
      const existing = Array.isArray(prev.photoUrls) ? prev.photoUrls : [];
      const nextPhotos = typeof index === 'number'
        ? existing.filter((_, idx) => idx !== index)
        : [];
      return {
        ...prev,
        photoUrls: nextPhotos,
        photoUrl: nextPhotos[0] || ''
      };
    });
    setPhotoError('');
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handleApplyMobilePresetOptions = () => {
    setFormData(prev => {
      const presetOptions = [
        { name: 'RAM/Storage', type: 'text', choices: ['6GB/128GB', '8GB/256GB'] },
        { name: 'Color', type: 'color', choices: ['Black', 'Blue'] }
      ];
      return {
        ...prev,
        hasVariants: true,
        options: presetOptions,
        excludedVariantKeys: [],
        variants: generateVariants(presetOptions, prev.variants, { ...prev, excludedVariantKeys: [] })
      };
    });
  };

  const handleAddChoice = (optIndex, choiceText) => {
    const text = (choiceText || '').trim();
    if (!text) return;
    const items = text.split(',').map(s => s.trim()).filter(Boolean);
    if (!items.length) return;

    setFormData(prev => {
      const newOptions = prev.options.map((opt, i) => {
        if (i !== optIndex) return opt;
        const existingSet = new Set(opt.choices);
        items.forEach(it => existingSet.add(it));
        return { ...opt, choices: Array.from(existingSet) };
      });
      const newVariants = generateVariants(newOptions, prev.variants, prev);
      return {
        ...prev,
        options: newOptions,
        variants: newVariants
      };
    });

    setChoiceInputs(prev => ({ ...prev, [optIndex]: '' }));
  };

  const handleRemoveChoice = (optIndex, choiceToRemove) => {
    setFormData(prev => {
      const newOptions = prev.options.map((opt, i) => {
        if (i !== optIndex) return opt;
        return { ...opt, choices: opt.choices.filter(c => c !== choiceToRemove) };
      });
      const newVariants = generateVariants(newOptions, prev.variants, prev);
      return {
        ...prev,
        options: newOptions,
        variants: newVariants
      };
    });
  };

  const handleAddOption = () => {
    setFormData(prev => ({
      ...prev,
      options: [...prev.options, { name: '', type: 'text', choices: [] }]
    }));
  };

  const handleRemoveOption = (optIndex) => {
    setFormData(prev => {
      const newOptions = prev.options.filter((_, i) => i !== optIndex);
      const newVariants = generateVariants(newOptions, prev.variants, prev);
      return {
        ...prev,
        options: newOptions,
        variants: newVariants
      };
    });
  };

  const handleOptionNameOrTypeChange = (optIndex, field, value) => {
    setFormData(prev => {
      const newOptions = prev.options.map((opt, i) => {
        if (i !== optIndex) return opt;
        return { ...opt, [field]: value };
      });
      const newVariants = generateVariants(newOptions, prev.variants, prev);
      return {
        ...prev,
        options: newOptions,
        variants: newVariants
      };
    });
  };

  const handleToggleVariantActive = (varIndex) => {
    setFormData(prev => ({
      ...prev,
      variants: prev.variants.map((v, i) => (
        i === varIndex ? { ...v, isActive: v.isActive === false } : v
      ))
    }));
  };

  const handleDeleteVariant = (varIndex) => {
    const target = formData.variants[varIndex];
    if (!target) return;
    if (normalizeTrackingType(formData.trackingType) !== 'none' && editingProduct && Number(target.stock) > 0) {
      alert(t('This variant has in-stock serial/IMEI units. Disable it instead of deleting.'));
      return;
    }
    setFormData(prev => {
      const targetVar = prev.variants[varIndex];
      const key = targetVar?.optionKey || buildCanonicalOptionKey(targetVar?.options);
      const nextExcluded = key
        ? Array.from(new Set([...(prev.excludedVariantKeys || []), key]))
        : (prev.excludedVariantKeys || []);
      return {
        ...prev,
        excludedVariantKeys: nextExcluded,
        variants: prev.variants.filter((_, i) => i !== varIndex)
      };
    });
  };

  const handleRestoreExcludedVariants = () => {
    setFormData(prev => {
      const nextState = { ...prev, excludedVariantKeys: [] };
      return {
        ...nextState,
        variants: generateVariants(prev.options, prev.variants, nextState)
      };
    });
  };

  const handleVariantFieldChange = (varIndex, field, value) => {
    setFormData(prev => {
      const updatedVariants = prev.variants.map((v, i) => {
        if (i !== varIndex) return v;
        const updated = { ...v };
        if (field === 'originalPrice') {
          updated.originalPrice = value;
          const calc = calculateFinalPrice(value, updated.discount);
          updated.sellingPrice = calc || value;
        } else if (field === 'discount') {
          updated.discount = value;
          const calc = calculateFinalPrice(updated.originalPrice, value);
          updated.sellingPrice = calc || updated.originalPrice || updated.sellingPrice;
        } else {
          updated[field] = value;
        }
        return updated;
      });
      return { ...prev, variants: updatedVariants };
    });
  };

  const handleApplyBulkPricing = () => {
    if (!formData.variants.length) return;
    const isUnitTracked = normalizeTrackingType(formData.trackingType) !== 'none';
    setFormData(prev => {
      const updatedVariants = prev.variants.map(v => {
        const regPrice = bulkPricing.regularPrice !== '' ? bulkPricing.regularPrice : v.originalPrice;
        const disc = bulkPricing.discount !== '' ? bulkPricing.discount : v.discount;
        const finalPrice = calculateFinalPrice(regPrice, disc) || regPrice || v.sellingPrice;
        const st = !isUnitTracked && bulkPricing.stock !== '' ? bulkPricing.stock : v.stock;
        return {
          ...v,
          originalPrice: regPrice,
          discount: disc,
          sellingPrice: finalPrice,
          stock: st
        };
      });
      return { ...prev, variants: updatedVariants };
    });
  };

  const handleOriginalPriceChange = (value) => {
    const newFinal = calculateFinalPrice(value, formData.discount);
    setFormData(prev => ({
      ...prev,
      originalPrice: value,
      sellingPrice: newFinal || value
    }));
  };

  const handleDiscountChange = (value) => {
    const newFinal = calculateFinalPrice(formData.originalPrice, value);
    setFormData(prev => ({
      ...prev,
      discount: value,
      discountType: 'percent',
      sellingPrice: newFinal || prev.originalPrice || prev.sellingPrice
    }));
  };

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setPhotoError('');
    setIsPhotoProcessing(false);
    const initialOptions = [
      { name: '', type: 'text', choices: [] }
    ];
    const storeTrackingType = serialTrackingEnabled
      ? resolveDefaultTrackingType(settings?.businessType, settings?.businessCategory)
      : 'none';
    setFormData({
      ...defaultFormState,
      productType: 'physical',
      photoUrl: '',
      photoUrls: [],
      options: initialOptions,
      trackingType: storeTrackingType,
      stock: storeTrackingType !== 'none' ? '0' : defaultFormState.stock,
      barcode: `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`
    });
    setCustomGstMode(false);
    setChoiceInputs({});
    setIsModalOpen(true);
  };

  const handleOpenEdit = (p) => {
    setEditingProduct(p);
    setPhotoError('');
    setIsPhotoProcessing(false);
    const initialOptions = Array.isArray(p.options) && p.options.length > 0
      ? p.options
      : [{ name: '', type: 'text', choices: [] }];
    const initialGst = p.gstRate !== undefined ? Number(p.gstRate) : 5;
    setCustomGstMode(![0, 5, 12, 18, 28].includes(initialGst));
    const pType = normalizeProductType(p.productType);
    const requiresStock = productTypeRequiresStock(pType);
    const initialPhotos = normalizeProductPhotos(p);
    
    setFormData({
      name: p.name || '',
      productType: pType,
      photoUrl: initialPhotos[0] || '',
      photoUrls: initialPhotos,
      description: p.description || '',
      keyHighlights: Array.isArray(p.keyHighlights) ? p.keyHighlights.join('\n') : (p.keyHighlights || ''),
      hasVariants: Boolean(p.hasVariants),
      options: initialOptions,
      variants: Array.isArray(p.variants) ? p.variants.map(v => ({
        ...v,
        optionKey: v.optionKey || buildCanonicalOptionKey(v.options),
        originalPrice: v.originalPrice !== undefined ? v.originalPrice.toString() : '',
        discount: v.discount !== undefined ? v.discount.toString() : '',
        sellingPrice: v.sellingPrice !== undefined ? v.sellingPrice.toString() : '',
        stock: v.stock !== undefined ? v.stock.toString() : '0',
        warrantyMonths: v.warrantyMonths !== undefined ? Number(v.warrantyMonths) : (Number(p.defaultWarrantyMonths) || 0),
        isActive: v.isActive !== false
      })) : [],
      excludedVariantKeys: Array.isArray(p.excludedVariantKeys) ? p.excludedVariantKeys : [],
      trackingType: requiresStock ? normalizeTrackingType(p.trackingType) : 'none',
      defaultWarrantyMonths: Number(p.defaultWarrantyMonths) || 0,
      warrantyStartsOn: p.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date',
      originalPrice: p.originalPrice ? p.originalPrice.toString() : p.sellingPrice?.toString() || '',
      discount: p.discount ? p.discount.toString() : '',
      discountType: 'percent',
      sellingPrice: p.sellingPrice?.toString() || '',
      costPrice: (p.wholesalePrice !== undefined && p.wholesalePrice > 0 ? p.wholesalePrice : (p.costPrice || ''))?.toString(),
      wholesalePrice: (p.wholesalePrice !== undefined && p.wholesalePrice > 0 ? p.wholesalePrice : (p.costPrice || ''))?.toString(),
      stock: requiresStock && p.stock !== undefined ? p.stock.toString() : (requiresStock ? '10' : '0'),
      trackQuantity: requiresStock && (p.trackQuantity !== undefined ? p.trackQuantity : true),
      minStockAlert: p.minStockAlert !== undefined ? p.minStockAlert : 10,
      unit: p.unit || 'Pieces (pcs)',
      gstRate: p.gstRate !== undefined ? p.gstRate : 5,
      isTaxInclusive: p.isTaxInclusive !== undefined ? Boolean(p.isTaxInclusive) : (p.taxType !== undefined ? p.taxType === 'inclusive' : true),
      taxType: (p.isTaxInclusive !== undefined ? Boolean(p.isTaxInclusive) : (p.taxType !== undefined ? p.taxType === 'inclusive' : true)) ? 'inclusive' : 'exclusive',
      hsnCode: p.hsnCode || '2106',
      category: p.category || '',
      badge: p.badge || '',
      barcode: p.barcode || '',
      sku: p.sku || '',
      manufactureDate: p.manufactureDate ? String(p.manufactureDate).slice(0, 10) : '',
      expiryDate: p.expiryDate ? String(p.expiryDate).slice(0, 10) : '',
      processingTime: p.processingTime !== undefined ? p.processingTime.toString() : '0',
      weight: p.weight ? p.weight.toString() : '',
      length: p.length ? p.length.toString() : '',
      breadth: p.breadth ? p.breadth.toString() : '',
      height: p.height ? p.height.toString() : ''
    });
    setChoiceInputs({});
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const url = editingProduct ? `/api/products/${editingProduct.id || editingProduct._id}` : '/api/products';
    const method = editingProduct ? 'PUT' : 'POST';

    // Parse highlights
    const highlightsArray = formData.keyHighlights
      ? formData.keyHighlights.split('\n').map(h => h.trim().replace(/^[•\-\*]\s*/, '')).filter(Boolean)
      : [];

    const wholesaleVal = Number(formData.wholesalePrice || formData.costPrice) || 0;

    const cleanProductType = normalizeProductType(formData.productType);
    const requiresStock = productTypeRequiresStock(cleanProductType);
    const cleanTracking = requiresStock ? normalizeTrackingType(formData.trackingType) : 'none';
    const isUnitTracked = requiresStock && cleanTracking !== 'none';
    const isTrackQty = requiresStock && Boolean(formData.trackQuantity);
    let finalSellingPrice = Number(formData.sellingPrice) || Number(formData.originalPrice) || 0;
    let finalOriginalPrice = Number(formData.originalPrice) || Number(formData.sellingPrice) || 0;
    let finalStock = !requiresStock
      ? 0
      : (isUnitTracked
          ? (editingProduct ? Number(editingProduct.stock) || 0 : 0)
          : (isTrackQty ? (Number(formData.stock) || 0) : (editingProduct ? Number(editingProduct.stock) || 0 : 0)));

    let cleanVariants = [];
    if (formData.hasVariants && formData.variants?.length > 0) {
      const prevVariantById = new Map(
        (Array.isArray(editingProduct?.variants) ? editingProduct.variants : [])
          .map((pv) => [String(pv.id || ''), pv])
      );
      cleanVariants = formData.variants.map(v => {
        const vTrackQty = requiresStock ? (isUnitTracked ? true : v.trackQuantity !== false) : false;
        const vStock = requiresStock ? (Number(v.stock) || 0) : 0;
        const prevVar = editingProduct ? prevVariantById.get(String(v.id || '')) : null;
        const prevOpening = prevVar ? Math.max(0, Number(prevVar.openingStock) || 0) : 0;
        const computedVarOpening = !requiresStock
          ? 0
          : (editingProduct
              ? (prevVar
                  ? (prevOpening > 0 ? prevOpening : Math.max(0, Number(v.openingStock) || 0))
                  : (!isUnitTracked && vTrackQty ? Math.max(0, vStock) : 0))
              : (!isUnitTracked && vTrackQty ? Math.max(0, vStock) : 0));
        return {
          id: v.id,
          title: v.title,
          options: v.options,
          optionKey: v.optionKey || buildCanonicalOptionKey(v.options),
          barcode: v.barcode || `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`,
          sku: v.sku || '',
          originalPrice: Number(v.originalPrice) || Number(v.sellingPrice) || 0,
          discount: Number(v.discount) || 0,
          discountType: 'percent',
          sellingPrice: Number(v.sellingPrice) || Number(v.originalPrice) || 0,
          stock: vStock,
          openingStock: computedVarOpening,
          trackQuantity: vTrackQty,
          costPrice: Number(v.costPrice) || wholesaleVal || 0,
          warrantyMonths: Math.max(0, Math.floor(Number(v.warrantyMonths) || 0)),
          isActive: v.isActive !== false
        };
      });

      finalStock = cleanVariants.reduce((sum, v) => sum + (v.stock || 0), 0);
      const minPrice = Math.min(...cleanVariants.map(v => v.sellingPrice));
      if (!isNaN(minPrice) && minPrice > 0) {
        finalSellingPrice = minPrice;
        const matching = cleanVariants.find(v => v.sellingPrice === minPrice);
        if (matching && matching.originalPrice) {
          finalOriginalPrice = matching.originalPrice;
        }
      }
    }

    const parsedGst = formData.gstRate === '' ? 0 : Number(formData.gstRate);
    if (!Number.isFinite(parsedGst) || parsedGst < 0 || parsedGst > 100) {
      alert(t('Please enter a valid GST rate between 0 and 100.'));
      return;
    }

    const cleanMfg = formData.manufactureDate ? String(formData.manufactureDate).trim().slice(0, 10) : '';
    const cleanExp = formData.expiryDate ? String(formData.expiryDate).trim().slice(0, 10) : '';
    if (cleanMfg && cleanExp && cleanExp < cleanMfg) {
      alert(t('Expiry Date cannot be earlier than Manufacture Date.'));
      return;
    }

    const cleanPhotos = (Array.isArray(formData.photoUrls) ? formData.photoUrls : [])
      .map((u) => String(u || '').trim())
      .filter(Boolean)
      .slice(0, MAX_PRODUCT_PHOTOS);

    const payload = {
      ...formData,
      productType: cleanProductType,
      photoUrl: cleanPhotos[0] || '',
      photoUrls: cleanPhotos,
      trackQuantity: isTrackQty,
      hasVariants: Boolean(formData.hasVariants),
      options: formData.hasVariants ? formData.options : [],
      variants: formData.hasVariants ? cleanVariants : [],
      excludedVariantKeys: formData.hasVariants ? (formData.excludedVariantKeys || []) : [],
      trackingType: cleanTracking,
      defaultWarrantyMonths: Math.max(0, Math.floor(Number(formData.defaultWarrantyMonths) || 0)),
      warrantyStartsOn: formData.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date',
      costPrice: wholesaleVal,
      wholesalePrice: wholesaleVal,
      originalPrice: finalOriginalPrice,
      discount: Number(formData.discount) || 0,
      discountType: 'percent',
      sellingPrice: finalSellingPrice,
      stock: finalStock,
      minStockAlert: requiresStock ? (Number(formData.minStockAlert) || 10) : 0,
      gstRate: parsedGst,
      isTaxInclusive: Boolean(formData.isTaxInclusive),
      taxType: formData.isTaxInclusive ? 'inclusive' : 'exclusive',
      keyHighlights: highlightsArray,
      manufactureDate: cleanMfg,
      expiryDate: cleanExp,
      processingTime: requiresStock ? (Number(formData.processingTime) || 0) : 0,
      weight: requiresStock ? (Number(formData.weight) || 0) : 0,
      length: requiresStock ? (Number(formData.length) || 0) : 0,
      breadth: requiresStock ? (Number(formData.breadth) || 0) : 0,
      height: requiresStock ? (Number(formData.height) || 0) : 0
    };

    const authToken = token || localStorage.getItem('ezo_token');
    const authHeaders = {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    };

    const editingTarget = editingProduct;
    const targetId = editingTarget ? getEntityId(editingTarget) : '';
    const nextVariantOpeningSum = formData.hasVariants && cleanVariants.length > 0
      ? cleanVariants.reduce((sum, v) => sum + (Number(v.openingStock) || 0), 0)
      : 0;
    const tempOpeningStock = editingTarget
      ? (formData.hasVariants && cleanVariants.length > 0
          ? Math.max(Math.max(0, Number(editingTarget.openingStock) || 0), nextVariantOpeningSum)
          : Math.max(0, Number(editingTarget.openingStock) || 0))
      : (isUnitTracked
          ? 0
          : (formData.hasVariants && cleanVariants.length > 0
              ? nextVariantOpeningSum
              : (isTrackQty ? Math.max(0, finalStock) : 0)));
    const tempOpeningStockDate = editingTarget
      ? (editingTarget.openingStockDate || (tempOpeningStock > 0 ? new Date().toISOString() : null))
      : (tempOpeningStock > 0 ? new Date().toISOString() : null);

    const tempProduct = editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id: targetId,
          _id: editingTarget._id || targetId,
          openingStock: tempOpeningStock,
          openingStockDate: tempOpeningStockDate,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('prod'),
          openingStock: tempOpeningStock,
          openingStockDate: tempOpeningStockDate,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setIsModalOpen(false);
    setEditingProduct(null);
    setIsSaving(false);

    void runOptimisticDomain({
      actions: [
        editingTarget
          ? {
              type: 'update',
              domain: 'products',
              targetId,
              patch: tempProduct,
              resolveServerItem: (d) => d?.product
            }
          : {
              type: 'create',
              domain: 'products',
              tempItem: tempProduct,
              resolveServerItem: (d) => d?.product
            }
      ],
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          headers: authHeaders,
          data: payload,
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'products',
      errorMessage: t('Error saving product')
    });
  };

  const handleDelete = async (id) => {
    if (!confirm(t('Are you sure you want to delete this product?'))) return;
    setDeletingId(id);
    const authToken = token || localStorage.getItem('ezo_token');
    const authHeaders = authToken ? { 'Authorization': `Bearer ${authToken}` } : {};

    try {
      const res = await apiClient.delete(`/api/products/${id}`, {
        headers: authHeaders
      });
      const data = getApiData(res);
      if (data.success) {
        if (onRefresh) await onRefresh();
      } else if (data.message) {
        alert(data.message);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = React.useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const res = products.filter(p => {
      if (!matchesMultiFilter(selectedCategories, p.category || 'General')) return false;
      if (productTypeFilters.length > 0 && !matchesMultiFilter(productTypeFilters, normalizeProductType(p.productType))) {
        return false;
      }

      const isTracked = isStockTrackedProduct(p);
      const stk = Number(p.stock) || 0;
      const isLow = isTracked && stk <= (p.minStockAlert ?? 10);
      const isOut = isTracked && stk <= 0;
      const expInfo = getExpiryStatus(p.expiryDate);
      const isExpiring = Boolean(expInfo && (expInfo.state === 'expired' || expInfo.state === 'soon'));

      if (stockStatusFilters.length > 0) {
        const matchesStock = stockStatusFilters.some((st) => {
          if (st === 'in_stock') return !isTracked || stk > 0;
          if (st === 'low') return isLow;
          if (st === 'out') return isOut;
          if (st === 'expiring') return isExpiring;
          return false;
        });
        if (!matchesStock) return false;
      }

      if (trackingFilters.length > 0) {
        if (!matchesMultiFilter(trackingFilters, normalizeTrackingType(p.trackingType || 'none'))) {
          return false;
        }
      }

      if (gstFilters.length > 0) {
        const rateStr = String(Number(p.gstRate) || 0);
        if (!matchesMultiFilter(gstFilters, rateStr)) return false;
      }

      if (variantFilter === 'variants' && !p.hasVariants) return false;
      if (variantFilter === 'single' && p.hasVariants) return false;

      if (!term) return true;
      const matchSearch = (p.name && p.name.toLowerCase().includes(term)) || 
                          (p.barcode && p.barcode.toLowerCase().includes(term)) || 
                          (p.sku && p.sku.toLowerCase().includes(term)) || 
                          (p.hsnCode && p.hsnCode.toLowerCase().includes(term)) ||
                          (p.category && p.category.toLowerCase().includes(term)) ||
                          (p.badge && p.badge.toLowerCase().includes(term)) ||
                          (p.hasVariants && p.variants?.some(v => 
                            (v.title && v.title.toLowerCase().includes(term)) ||
                            (v.barcode && v.barcode.toLowerCase().includes(term)) ||
                            (v.sku && v.sku.toLowerCase().includes(term))
                          ));
      return matchSearch;
    });

    if (sortBy === 'default') return res;
    const sorted = [...res];
    if (sortBy === 'name_asc') sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    else if (sortBy === 'stock_asc') sorted.sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));
    else if (sortBy === 'stock_desc') sorted.sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0));
    else if (sortBy === 'price_desc') sorted.sort((a, b) => (Number(b.sellingPrice) || 0) - (Number(a.sellingPrice) || 0));
    return sorted;
  }, [products, searchTerm, selectedCategories, stockStatusFilters, productTypeFilters, trackingFilters, gstFilters, variantFilter, sortBy]);

  const pagedInventory = paginate(filtered, page, pageSize);

  return (
    <div className="flex flex-col gap-4">
      
      {/* Top Action Toolbar */}
      <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => openBarcodePrint(null)}
          className="flex-1 sm:flex-none bg-white hover:bg-gray-50 text-gray-800 border border-gray-200 font-medium text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          title={canPrintBarcode ? t('Print Barcode Labels') : t('Barcode printing requires Standard or Enterprise Plan')}
        >
          <LuPrinter className="w-[18px] h-[18px] theme-text" />
          {t('Print barcodes')}
          {!canPrintBarcode && <LuLock className="w-[18px] h-[18px] text-amber-500" />}
        </button>
        <button
          type="button"
          onClick={() => setIsBulkUploadOpen(true)}
          className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-medium text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
        >
          <LuFileSpreadsheet className="w-[18px] h-[18px]" />
          {t('Bulk upload sheet')}
        </button>
        <button
          onClick={handleOpenAdd}
          className="flex-1 sm:flex-none bg-gray-900 hover:bg-gray-800 active:bg-black text-white font-medium text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
        >
          <LuPlus className="w-[18px] h-[18px]" />
          {t('Add product')}
        </button>
      </div>

      {/* Inventory KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => {
            setSelectedCategories([]);
            setStockStatusFilters([]);
            setProductTypeFilters([]);
            setTrackingFilters([]);
            setGstFilters([]);
            setVariantFilter('all');
          }}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-gray-300 transition-colors cursor-pointer"
        >
          <span className="text-[11px] font-medium text-gray-500 block">{t('Products')}</span>
          <span className="text-base sm:text-lg font-bold font-mono text-gray-900 mt-0.5 block">
            {inventoryStats.totalProducts}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStockStatusFilters(prev => toggleMultiFilterValue(prev, 'low'))}
          className={`text-left bg-white p-3 sm:p-3.5 rounded-xl border shadow-2xs transition-colors cursor-pointer ${
            stockStatusFilters.includes('low')
              ? 'border-rose-400 bg-rose-50/40'
              : 'border-gray-200/80 hover:border-rose-200'
          }`}
        >
          <span className="text-[11px] font-medium text-gray-500 block">{t('Low Stock')}</span>
          <span className="text-base sm:text-lg font-bold font-mono text-rose-600 mt-0.5 block">
            {inventoryStats.lowCount}
          </span>
        </button>

        <div className="col-span-2 sm:col-span-1 bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-gray-500 block">{t('Valuation')}</span>
          <span className="text-base sm:text-lg font-bold font-mono text-emerald-700 mt-0.5 block truncate">
            ₹{Math.round(inventoryStats.totalValuation).toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-0 w-full">
            <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search by name, SKU, barcode, HSN...')}
              className="w-full pl-8 pr-7 py-1.5 bg-gray-50/70 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder:text-gray-400 focus:bg-white focus:outline-hidden focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs cursor-pointer p-1"
                title={t('Clear')}
              >
                ✕
              </button>
            )}
          </div>

          {/* Stock Status Quick Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <button
              type="button"
              onClick={() => setStockStatusFilters([])}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                stockStatusFilters.length === 0
                  ? 'bg-gray-900 text-white shadow-2xs'
                  : 'bg-gray-50 text-gray-600 border border-gray-200/80 theme-hover-item'
              }`}
            >
              {t('All Stock')}
            </button>
            {[
              { id: 'in_stock', label: t('In Stock') },
              { id: 'low', label: t('Low Stock') },
              { id: 'out', label: t('Out of Stock') },
              ...(hasExpiryProducts ? [{ id: 'expiring', label: t('Expiring / Expired') }] : [])
            ].map((st) => {
              const active = stockStatusFilters.includes(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStockStatusFilters(prev => toggleMultiFilterValue(prev, st.id))}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white shadow-2xs'
                      : 'bg-gray-50 text-gray-600 border border-gray-200/80 theme-hover-item'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <MultiSelectFilter
            label={t('Category')}
            allLabel={t('All Categories')}
            searchable
            selected={selectedCategories}
            onChange={setSelectedCategories}
            options={categoryList.map((cat) => ({ value: cat, label: cat }))}
          />
          <MultiSelectFilter
            label={t('Product Type')}
            allLabel={t('All Item Types')}
            selected={productTypeFilters}
            onChange={setProductTypeFilters}
            options={PRODUCT_TYPE_OPTIONS.map((opt) => ({ value: opt.value, label: t(opt.label) }))}
          />
          <MultiSelectFilter
            label={t('Tracking')}
            allLabel={t('All Tracking')}
            selected={trackingFilters}
            onChange={setTrackingFilters}
            options={[
              { value: 'none', label: t('Standard') },
              { value: 'imei', label: t('Mobile IMEI') },
              { value: 'dual_serial', label: t('AC Dual Serial') },
              { value: 'serial', label: t('TV / Serial') }
            ]}
          />
          <MultiSelectFilter
            label={t('GST %')}
            allLabel={t('All GST')}
            selected={gstFilters}
            onChange={setGstFilters}
            options={gstRateOptions}
          />
          <select
            value={variantFilter}
            onChange={(e) => setVariantFilter(e.target.value)}
            className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-medium text-gray-700"
          >
            <option value="all">{t('All Types')}</option>
            <option value="single">{t('Single Product')}</option>
            <option value="variants">{t('Has Variants')}</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-medium text-gray-700"
          >
            <option value="default">{t('Sort: Default')}</option>
            <option value="name_asc">{t('Name (A-Z)')}</option>
            <option value="stock_asc">{t('Stock (Low-High)')}</option>
            <option value="stock_desc">{t('Stock (High-Low)')}</option>
            <option value="price_desc">{t('Price (High-Low)')}</option>
          </select>
          {(searchTerm || selectedCategories.length > 0 || stockStatusFilters.length > 0 || productTypeFilters.length > 0 || trackingFilters.length > 0 || gstFilters.length > 0 || variantFilter !== 'all' || sortBy !== 'default') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedCategories([]);
                setStockStatusFilters([]);
                setProductTypeFilters([]);
                setTrackingFilters([]);
                setGstFilters([]);
                setVariantFilter('all');
                setSortBy('default');
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      </div>

      {/* Products Table & Mobile Cards */}
      <div className="bg-white rounded-xl shadow-2xs border border-gray-200/80 overflow-hidden">
        
        {/* Mobile Responsive Cards (< md) */}
        <div className="md:hidden divide-y divide-gray-100">
          {pagedInventory.slice.length === 0 ? (
            <div className="py-12 text-center text-gray-400 p-4">
              <LuPackage className="w-8 h-8 mx-auto mb-1 text-gray-300" />
              <p className="text-xs font-medium text-gray-600">{t('No products found')}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{t('Click "Add product" to start adding items to your store.')}</p>
            </div>
          ) : (
            pagedInventory.slice.map(product => {
              const pType = normalizeProductType(product.productType);
              const isTracked = isStockTrackedProduct(product);
              const isLowStock = isTracked && product.stock <= (product.minStockAlert || 10);
              const hasDiscount = product.originalPrice && product.originalPrice > product.sellingPrice;

              return (
                <div key={product.id} className="p-3.5 space-y-2 hover:bg-gray-50/60 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200/80 flex items-center justify-center text-gray-600 shrink-0 mt-0.5 overflow-hidden">
                        {(product.photoUrl || product.photoUrls?.[0]) ? (
                          <img
                            src={product.photoUrl || product.photoUrls?.[0]}
                            alt={product.name}
                            width={40}
                            height={40}
                            className="w-full h-full object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : pType === 'service' ? (
                          <LuBriefcase className="w-[18px] h-[18px] text-indigo-600" />
                        ) : pType === 'license' ? (
                          <LuKeyRound className="w-[18px] h-[18px] text-amber-600" />
                        ) : pType === 'digital' ? (
                          <LuFileDigit className="w-[18px] h-[18px] text-cyan-600" />
                        ) : (
                          <LuPackage className="w-[18px] h-[18px]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="font-semibold text-xs text-gray-900 leading-tight">{product.name}</h4>
                          {pType !== 'physical' && (
                            <span className="bg-indigo-50 text-indigo-700 text-[9px] font-bold px-1.5 py-0.2 rounded border border-indigo-200 uppercase">
                              {t(getProductTypeShortLabel(pType))}
                            </span>
                          )}
                          {product.badge && (
                            <span className="bg-gray-100 text-gray-700 text-[9px] font-mono px-1 py-0.2 rounded border border-gray-200">
                              {product.badge}
                            </span>
                          )}
                          {product.hasVariants && product.variants?.length > 0 && (
                            <span className="bg-purple-50 text-purple-700 text-[9px] font-semibold px-1.5 py-0.2 rounded border border-purple-200 flex items-center gap-0.5">
                              <LuLayers className="w-2.5 h-2.5" />
                              {t('{{count}} var', { count: product.variants.length })}
                            </span>
                          )}
                          {serialTrackingEnabled && product.trackingType && product.trackingType !== 'none' && (
                            <span className="bg-sky-50 text-sky-700 text-[9px] font-bold px-1.5 py-0.2 rounded border border-sky-200 uppercase">
                              {product.trackingType === 'imei'
                                ? t('IMEI')
                                : (product.trackingType === 'dual_serial' ? t('AC S/N') : t('Serial'))}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-gray-400 font-mono mt-1 flex-wrap">
                          <span className="bg-gray-100 text-gray-600 px-1.5 py-0.2 rounded text-[10px]">
                            {t(product.category || 'General')}
                          </span>
                          {product.sku && (
                            <span>{t('SKU')}: {product.sku}</span>
                          )}
                          <span className="flex items-center gap-0.5">
                            <LuBarcode className="w-2.5 h-2.5 text-gray-400" />
                            {product.barcode}
                          </span>
                          {product.hsnCode && (
                            <span>{t('HSN')}: {product.hsnCode}</span>
                          )}
                          {product.manufactureDate && (
                            <span>{t('Mfg')}: {formatShortDate(product.manufactureDate)}</span>
                          )}
                          {product.expiryDate && (() => {
                            const exp = getExpiryStatus(product.expiryDate);
                            return (
                              <span className={`px-1 py-0.2 rounded font-semibold ${
                                exp?.state === 'expired'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : exp?.state === 'soon'
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'text-gray-500'
                              }`}>
                                {t('Exp')}: {formatShortDate(product.expiryDate)}{exp?.state === 'expired' ? ` ${t('(Expired)')}` : ''}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    {/* Mobile Actions */}
                    <div className="flex items-center gap-1 shrink-0">
                      {serialTrackingEnabled && product.trackingType && product.trackingType !== 'none' && (
                        <button
                          type="button"
                          onClick={() => setUnitModalState({ isOpen: true, product, variant: null })}
                          className="p-1.5 text-sky-700 bg-sky-50 border border-sky-200 rounded-lg transition-colors cursor-pointer"
                          title={
                            product.trackingType === 'imei'
                              ? t('Manage IMEI')
                              : (product.trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))
                          }
                          aria-label={
                            product.trackingType === 'imei'
                              ? t('Manage IMEI')
                              : (product.trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))
                          }
                        >
                          <LuSmartphone className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      {canPrintBarcode && (
                        <button
                          type="button"
                          onClick={() => openBarcodePrint(product)}
                          className="p-1.5 text-gray-600 theme-icon-hover border border-gray-200 rounded-lg transition-colors cursor-pointer"
                          title={t('Print Barcode Labels')}
                          aria-label={t('Print Barcode Labels')}
                        >
                          <LuPrinter className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <button
                        onClick={() => handleOpenEdit(product)}
                        className="p-1.5 text-gray-600 theme-icon-hover border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title={t('Edit Product')}
                        aria-label={t('Edit Product')}
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        onClick={() => handleDelete(product.id)}
                        disabled={deletingId === product.id}
                        className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-60 border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title={t('Delete Product')}
                        aria-label={t('Delete Product')}
                      >
                        {deletingId === product.id ? (
                          <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                        ) : (
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Pricing & Stock Details Row on Mobile */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-gray-100 text-xs">
                    <div className="flex items-baseline gap-1.5 font-mono">
                      {product.hasVariants && product.variants?.length > 0 ? (
                        (() => {
                          const prices = product.variants.map(v => Number(v.sellingPrice) || 0).filter(v => v > 0);
                          const minP = prices.length > 0 ? Math.min(...prices) : (Number(product.sellingPrice) || 0);
                          const maxP = prices.length > 0 ? Math.max(...prices) : (Number(product.sellingPrice) || 0);
                          return (
                            <span className="font-bold text-gray-900">
                              {minP === maxP ? `₹${minP}` : `₹${minP} – ₹${maxP}`}
                            </span>
                          );
                        })()
                      ) : (
                        <>
                          <span className="font-bold text-gray-900">₹{product.sellingPrice}</span>
                          {hasDiscount && (
                            <span className="text-[10px] text-gray-400 line-through">₹{product.originalPrice}</span>
                          )}
                        </>
                      )}
                      <span className="text-[10px] text-blue-600 bg-blue-50 px-1 py-0.2 rounded font-sans font-medium">
                        {t('GST')} {product.gstRate}% {(product.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : product.taxType !== 'exclusive') ? t('(Inc)') : t('(Exc)')}
                      </span>
                    </div>

                    <div>
                      {isTracked ? (
                        <span className={`text-[11px] font-mono font-medium px-2 py-0.5 rounded-md ${
                          isLowStock ? 'text-rose-700 bg-rose-50 border border-rose-200' : 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                        }`}>
                          {product.stock} {product.unit || 'pcs'}
                          {isLowStock ? t('(Low)') : ''}
                        </span>
                      ) : (
                        <span className="text-slate-600 text-[10px] font-medium bg-slate-100 px-1.5 py-0.5 rounded">
                          {pType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                        </span>
                      )}
                    </div>
                  </div>
                  <VariantStockChips product={product} limit={4} className="pt-0.5" />
                </div>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-gray-50/80 border-b border-gray-200/80 text-gray-500 font-medium">
              <tr>
                <th className="py-2.5 px-3.5">{t('Product item')}</th>
                <th className="py-2.5 px-3.5">{t('Category')}</th>
                <th className="py-2.5 px-3.5">{t('HSN / SAC')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Pricing')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Tax rate')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Stock status')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-normal">
              {pagedInventory.slice.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-gray-400">
                    <LuPackage className="w-8 h-8 mx-auto mb-1 text-gray-300" />
                    <p className="text-xs font-medium text-gray-600">{t('No products found')}</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">{t('Click "Add product" to start adding items to your store.')}</p>
                  </td>
                </tr>
              ) : (
                pagedInventory.slice.map(product => {
                  const pType = normalizeProductType(product.productType);
                  const isTracked = isStockTrackedProduct(product);
                  const isLowStock = isTracked && product.stock <= (product.minStockAlert || 10);
                  const hasDiscount = product.originalPrice && product.originalPrice > product.sellingPrice;
                  
                  return (
                    <tr key={product.id} className="hover:bg-gray-50/60 transition-colors">
                      
                      {/* Item Details */}
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-lg bg-gray-100 border border-gray-200/60 flex items-center justify-center text-gray-500 font-medium shrink-0 overflow-hidden">
                            {(product.photoUrl || product.photoUrls?.[0]) ? (
                              <img
                                src={product.photoUrl || product.photoUrls?.[0]}
                                alt={product.name}
                                width={40}
                                height={40}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : pType === 'service' ? (
                              <LuBriefcase className="w-[18px] h-[18px] text-indigo-600" />
                            ) : pType === 'license' ? (
                              <LuKeyRound className="w-[18px] h-[18px] text-amber-600" />
                            ) : pType === 'digital' ? (
                              <LuFileDigit className="w-[18px] h-[18px] text-cyan-600" />
                            ) : (
                              <LuPackage className="w-[18px] h-[18px]" />
                            )}
                          </div>

                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-gray-900 text-xs">{product.name}</span>
                              {pType !== 'physical' && (
                                <span className="bg-indigo-50 text-indigo-700 text-[9px] font-bold px-1.5 py-0.5 rounded-md border border-indigo-200 uppercase">
                                  {t(getProductTypeShortLabel(pType))}
                                </span>
                              )}
                              {product.badge && (
                                <span className="bg-gray-100 text-gray-700 text-[10px] font-mono px-1.5 py-0.2 rounded border border-gray-200">
                                  {product.badge}
                                </span>
                              )}
                              {product.hasVariants && product.variants?.length > 0 && (
                                <span className="bg-purple-100 text-purple-700 text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 border border-purple-200">
                                  <LuLayers className="w-[18px] h-[18px] text-purple-600" />
                                  {t('{{count}} Variants', { count: product.variants.length })}
                                </span>
                              )}
                              {serialTrackingEnabled && product.trackingType && product.trackingType !== 'none' && (
                                <span className="bg-sky-50 text-sky-700 text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 border border-sky-200 uppercase">
                                  <LuSmartphone className="w-[14px] h-[14px]" />
                                  {product.trackingType === 'imei'
                                    ? t('IMEI')
                                    : (product.trackingType === 'dual_serial' ? t('AC S/N') : t('Serial'))}
                                </span>
                              )}
                            </div>

                            {product.description && (
                              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-xs mt-0.5">
                                {product.description}
                              </p>
                            )}

                            <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2 mt-0.5 flex-wrap">
                              {product.sku && (
                                <span className="bg-slate-100 text-slate-700 font-semibold px-1.5 py-0.5 rounded text-[10px]">
                                  {t('SKU')}: {product.sku}
                                </span>
                              )}
                              <span className="flex items-center gap-1">
                                <LuBarcode className="w-[18px] h-[18px] text-slate-400" />
                                {product.barcode}
                              </span>
                              {product.keyHighlights && product.keyHighlights.length > 0 && (
                                <span className="text-emerald-600 font-sans font-medium">
                                  • {product.keyHighlights.slice(0, 2).join(', ')}
                                </span>
                              )}
                              {(product.manufactureDate || product.expiryDate) && (
                                <span className="flex items-center gap-1.5 font-mono text-[10px]">
                                  {product.manufactureDate && (
                                    <span className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                      {t('Mfg')}: {formatShortDate(product.manufactureDate)}
                                    </span>
                                  )}
                                  {product.expiryDate && (() => {
                                    const exp = getExpiryStatus(product.expiryDate);
                                    const soonText = exp?.state === 'soon'
                                      ? (exp.diffDays === 0 ? t('Expires Today') : t('Exp in {{days}}d', { days: exp.diffDays }))
                                      : '';
                                    return (
                                      <span className={`px-1.5 py-0.5 rounded font-semibold ${
                                        exp?.state === 'expired'
                                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                          : exp?.state === 'soon'
                                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                          : 'bg-slate-100 text-slate-600'
                                      }`}>
                                        {t('Exp')}: {formatShortDate(product.expiryDate)}
                                        {exp?.state === 'expired' ? ` ${t('(Expired)')}` : exp?.state === 'soon' ? ` (${soonText})` : ''}
                                      </span>
                                    );
                                  })()}
                                </span>
                              )}
                            </div>
                            <VariantStockChips product={product} limit={4} className="mt-1.5" />
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3.5 px-4">
                        <span className="bg-slate-100 text-slate-700 text-xs px-2.5 py-1 rounded-lg font-semibold">
                          {product.category || 'General'}
                        </span>
                      </td>

                      {/* HSN */}
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                        {product.hsnCode || '—'}
                      </td>

                      {/* Pricing */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-mono">
                          {product.hasVariants && product.variants?.length > 0 ? (
                            <div>
                              {(() => {
                                const prices = product.variants.map(v => Number(v.sellingPrice) || 0).filter(v => v > 0);
                                const minP = prices.length > 0 ? Math.min(...prices) : (Number(product.sellingPrice) || 0);
                                const maxP = prices.length > 0 ? Math.max(...prices) : (Number(product.sellingPrice) || 0);
                                if (minP === maxP) {
                                  return <span className="font-bold text-sm text-slate-900">₹{minP}</span>;
                                }
                                return <span className="font-bold text-sm text-slate-900">₹{minP} – ₹{maxP}</span>;
                              })()}
                              <div className="text-[10px] text-purple-600 font-semibold">{t('{{count}} prices', { count: product.variants.length })}</div>
                            </div>
                          ) : (
                            <>
                              <span className="font-bold text-sm text-slate-900">
                                ₹{product.sellingPrice}
                              </span>
                              {hasDiscount && (
                                <div className="text-[11px] text-slate-400 line-through">
                                  ₹{product.originalPrice}
                                </div>
                              )}
                              {product.discount > 0 && (
                                <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1 rounded-md">
                                  {product.discountType === 'percent' ? t('{{pct}}% OFF', { pct: product.discount }) : t('₹{{amount}} OFF', { amount: product.discount })}
                                </span>
                              )}
                            </>
                          )}
                          {/* Wholesale & Profit Display */}
                          {(() => {
                            const wPrice = Number(product.wholesalePrice) > 0 
                              ? Number(product.wholesalePrice) 
                              : (Number(product.costPrice) > 0 ? Number(product.costPrice) : 0);
                            if (wPrice <= 0) return null;
                            const diff = Number(product.sellingPrice) - wPrice;
                            const isProf = diff >= 0;
                            return (
                              <div className="mt-1 pt-1 border-t border-slate-100 flex flex-col items-end text-[10px]">
                                <span className="text-slate-400">
                                  {t('Wholesale')}: ₹{wPrice}
                                </span>
                                {isProf ? (
                                  <span className="font-bold text-emerald-600">
                                    {t('Profit')}: +₹{diff.toFixed(2)}
                                  </span>
                                ) : (
                                  <span className="font-bold text-rose-600">
                                    {t('Loss')}: -₹{Math.abs(diff).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </td>

                      {/* GST Rate */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span className="bg-blue-50 text-blue-700 text-xs px-2 py-0.5 rounded-md font-bold font-mono">
                            {product.gstRate}% {t('GST')}
                          </span>
                          <span className={`text-[9px] font-medium px-1.5 py-0.2 rounded ${
                            (product.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : product.taxType !== 'exclusive')
                              ? 'bg-purple-50 text-purple-700 border border-purple-200 font-semibold'
                              : 'bg-blue-50 text-blue-700 border border-blue-200 font-semibold'
                          }`}>
                            {(product.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : product.taxType !== 'exclusive') ? t('Inclusive') : t('Exclusive')}
                          </span>
                        </div>
                      </td>

                      {/* Stock status */}
                      <td className="py-3.5 px-4 text-center">
                        {isTracked ? (
                          <div className="inline-flex flex-col items-center font-mono">
                            <span className={`text-xs font-bold flex items-center gap-1 ${
                              isLowStock ? 'text-red-600 bg-red-50 px-2 py-0.5 rounded-md' : 'text-emerald-700'
                            }`}>
                              {isLowStock && <LuTriangleAlert className="w-[18px] h-[18px] text-red-500" />}
                              {product.stock} {t(product.unit || 'pcs')}
                            </span>
                            {product.hasVariants && product.variants?.length > 0 && (
                              <span className="text-[10px] text-purple-600 font-sans mt-0.5">
                                {t('in {{count}} variants', { count: product.variants.length })}
                              </span>
                            )}
                            {isLowStock && (
                              <span className="text-[10px] text-red-500 font-sans mt-0.5">
                                {t('Alert')}: &le; {product.minStockAlert || 10}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600 text-[11px] font-medium bg-slate-100 px-2 py-0.5 rounded-md">
                            {pType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {serialTrackingEnabled && product.trackingType && product.trackingType !== 'none' && (
                            <button
                              type="button"
                              onClick={() => setUnitModalState({ isOpen: true, product, variant: null })}
                              className="px-2 py-1 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                              title={
                                product.trackingType === 'imei'
                                  ? t('Manage IMEI')
                                  : (product.trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))
                              }
                            >
                              <LuSmartphone className="w-[15px] h-[15px]" />
                              <span>
                                {product.trackingType === 'imei'
                                  ? t('IMEI')
                                  : (product.trackingType === 'dual_serial' ? t('AC S/N') : t('Serials'))}
                              </span>
                            </button>
                          )}
                          {canPrintBarcode && (
                            <button
                              type="button"
                              onClick={() => openBarcodePrint(product)}
                              className="p-1.5 text-slate-500 theme-icon-hover border border-transparent rounded-lg transition-colors cursor-pointer"
                              title={t('Print Barcode Labels')}
                              aria-label={t('Print Barcode Labels')}
                            >
                              <LuPrinter className="w-[18px] h-[18px]" />
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenEdit(product)}
                            className="p-1.5 text-slate-500 theme-icon-hover border border-transparent rounded-lg transition-colors cursor-pointer"
                            title={t('Edit Product')}
                          >
                            <LuPenLine className="w-[18px] h-[18px]" />
                          </button>
                          <button
                            onClick={() => handleDelete(product.id)}
                            disabled={deletingId === product.id}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                            title={t('Delete Product')}
                          >
                            {deletingId === product.id ? (
                              <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-red-600" />
                            ) : (
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            )}
                          </button>
                        </div>
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={pagedInventory.safePage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          label={t('products')}
        />
      </div>

      {/* Add / Edit Product Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[94dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden animate-scaleIn my-auto border border-slate-200">
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                  <LuPackage className="w-[18px] h-[18px] text-blue-400" />
                  {editingProduct ? t('Edit Inventory Item') : t('Add New Inventory Item')}
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                  {t('Fill in product specifications, pricing, tax rates, and inventory rules.')}
                </p>
              </div>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Modal Form Scrollable Area */}
            <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 sm:space-y-6 overflow-y-auto text-xs">
              
              {/* SECTION 1: PRODUCT IDENTITY */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <LuTag className="w-[18px] h-[18px] theme-text" />
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    {t('1. Product Title & Classification')}
                  </span>
                </div>

                {/* Product Type Selector */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1.5">
                    {t('Product Type')}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PRODUCT_TYPE_OPTIONS.map((opt) => {
                      const active = normalizeProductType(formData.productType) === opt.value;
                      const TypeIcon = opt.value === 'service'
                        ? LuBriefcase
                        : opt.value === 'license'
                          ? LuKeyRound
                          : opt.value === 'digital'
                            ? LuFileDigit
                            : LuPackage;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleProductTypeChange(opt.value)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                            active
                              ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <TypeIcon className={`w-4 h-4 ${active ? 'text-blue-600' : 'text-slate-500'}`} />
                            {!opt.maintainsStock && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {t('No Stock')}
                              </span>
                            )}
                          </div>
                          <span className={`font-bold text-[11px] leading-tight ${active ? 'text-blue-900' : 'text-slate-800'}`}>
                            {t(opt.label)}
                          </span>
                          <span className="text-[10px] text-slate-500 leading-tight">
                            {t(opt.description)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Product Photo Upload (max 5 images) */}
                {(() => {
                  const uploadedPhotos = Array.isArray(formData.photoUrls) ? formData.photoUrls : [];
                  const atPhotoLimit = uploadedPhotos.length >= MAX_PRODUCT_PHOTOS;
                  return (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-bold text-slate-700">
                          {t('Product Photos')} <span className="font-normal text-slate-400">({t('Optional')})</span>
                        </label>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {uploadedPhotos.length}/{MAX_PRODUCT_PHOTOS}
                        </span>
                      </div>
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsPhotoDragging(true);
                        }}
                        onDragLeave={() => setIsPhotoDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsPhotoDragging(false);
                          const files = e.dataTransfer?.files;
                          if (files && files.length > 0) handleProductPhotoFiles(files);
                        }}
                        className={`rounded-xl border border-dashed p-3 transition-colors space-y-3 ${
                          isPhotoDragging
                            ? 'border-blue-500 bg-blue-50/60'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          {uploadedPhotos.length > 0 ? (
                            uploadedPhotos.map((url, idx) => (
                              <div
                                key={`product-photo-${idx}`}
                                className="relative w-16 h-16 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0"
                              >
                                <img
                                  src={url}
                                  alt={formData.name || t('Product Photo')}
                                  width={64}
                                  height={64}
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                  decoding="async"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveProductPhoto(idx)}
                                  title={t('Remove photo')}
                                  aria-label={t('Remove photo')}
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-rose-600 transition-colors cursor-pointer"
                                >
                                  <LuX className="w-3 h-3" />
                                </button>
                              </div>
                            ))
                          ) : (
                            <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                              <LuImage className="w-6 h-6 text-slate-300" />
                            </div>
                          )}
                          <div className="flex-1 min-w-[200px]">
                            <p className="font-semibold text-slate-700 text-xs">
                              {isPhotoProcessing
                                ? t('Optimizing photo...')
                                : atPhotoLimit
                                  ? t('Maximum {{count}} product images uploaded.', { count: MAX_PRODUCT_PHOTOS })
                                  : uploadedPhotos.length > 0
                                    ? t('{{count}} of {{max}} photos attached', {
                                        count: uploadedPhotos.length,
                                        max: MAX_PRODUCT_PHOTOS
                                      })
                                    : t('Upload or drag up to {{count}} product photos', {
                                        count: MAX_PRODUCT_PHOTOS
                                      })}
                            </p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {t('PNG, JPG or WebP, automatically resized for fast sync')}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-2">
                              <input
                                ref={photoInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                  const files = e.target.files;
                                  if (files && files.length > 0) handleProductPhotoFiles(files);
                                }}
                              />
                              <button
                                type="button"
                                disabled={isPhotoProcessing || atPhotoLimit}
                                onClick={() => photoInputRef.current?.click()}
                                className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <LuUpload className="w-3.5 h-3.5" />
                                {uploadedPhotos.length > 0 ? t('Add photos') : t('Choose photos')}
                              </button>
                              {uploadedPhotos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveProductPhoto()}
                                  className="px-2.5 py-1.5 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg text-[11px] font-semibold text-rose-600 flex items-center gap-1 cursor-pointer"
                                >
                                  <LuTrash2 className="w-3.5 h-3.5" />
                                  {t('Clear all')}
                                </button>
                              )}
                            </div>
                            {photoError && (
                              <p className="text-[11px] text-rose-600 font-medium mt-1.5">{photoError}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Product Title */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    {t('Product Title *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder={t('e.g. Amul Pure Ghee 1L Tin')}
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  
                  {/* Category */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('Category *')}</label>
                    <input
                      type="text"
                      required
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      placeholder={t('e.g. Grocery, Clothing, Electronics')}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                    />
                  </div>

                  {/* Badge */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('Badge')}</label>
                    <input
                      type="text"
                      list="badge-options"
                      value={formData.badge}
                      onChange={(e) => setFormData({ ...formData, badge: e.target.value })}
                      placeholder={t('e.g. Bestseller, Trending')}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                    <datalist id="badge-options">
                      <option value="Bestseller" />
                      <option value="Trending" />
                      <option value="New Arrival" />
                      <option value="Hot Deal" />
                      <option value="Featured" />
                      <option value="Sale" />
                    </datalist>
                  </div>

                  {/* Barcode & SKU */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:col-span-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1 flex items-center justify-between">
                        <span>{t('Barcode')}</span>
                        <div className="flex items-center gap-2.5">
                          {canPrintBarcode && formData.barcode?.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                openBarcodePrint({
                                  ...(editingProduct || {}),
                                  id: editingProduct?.id || editingProduct?._id || 'draft-item',
                                  name: formData.name || 'Product',
                                  barcode: formData.barcode.trim(),
                                  sku: formData.sku || '',
                                  sellingPrice: Number(formData.sellingPrice) || 0,
                                  originalPrice: Number(formData.originalPrice) || 0,
                                  gstRate: Number(formData.gstRate) || 0,
                                  isTaxInclusive: formData.isTaxInclusive,
                                  stock: Number(formData.stock) || 0,
                                  manufactureDate: formData.manufactureDate || '',
                                  expiryDate: formData.expiryDate || '',
                                  hasVariants: formData.hasVariants,
                                  variants: formData.hasVariants ? formData.variants : [],
                                })
                              }
                              className="text-[10px] theme-text hover:underline flex items-center gap-0.5 cursor-pointer"
                            >
                              <LuPrinter className="w-2.5 h-2.5" /> {t('Print Label')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setFormData(p => ({ ...p, barcode: `${Math.floor(1000000000000 + Math.random() * 9000000000000)}` }))}
                            className="text-[10px] theme-text hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            <LuRefreshCw className="w-2.5 h-2.5" /> {t('Auto')}
                          </button>
                        </div>
                      </label>
                      <input
                        type="text"
                        value={formData.barcode}
                        onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                        placeholder={t('Scan or enter barcode')}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                      />
                      {canPrintBarcode && (
                        <p className="text-[10px] text-slate-400 mt-1">
                          {t('Tip: choose QR Code in Print Label to print this value as a QR.')}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">
                        <span>{t('SKU (Stock Keeping Unit)')}</span>
                      </label>
                      <input
                        type="text"
                        value={formData.sku || ''}
                        onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                        placeholder={t('e.g. SKU-SHIRT-001')}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  {/* Manufacture Date & Expiry Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:col-span-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <LuCalendar className="w-[18px] h-[18px] text-slate-400" />
                          {t('Manufacture Date (Mfg)')}
                        </span>
                        {formData.manufactureDate && (
                          <button
                            type="button"
                            onClick={() => setFormData((p) => ({ ...p, manufactureDate: '' }))}
                            className="text-[10px] text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            {t('Clear')}
                          </button>
                        )}
                      </label>
                      <input
                        type="date"
                        value={formData.manufactureDate || ''}
                        onChange={(e) => setFormData({ ...formData, manufactureDate: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1 flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <LuCalendar className="w-[18px] h-[18px] text-slate-400" />
                          {t('Expiry Date (Exp)')}
                        </span>
                        {formData.expiryDate && (
                          <button
                            type="button"
                            onClick={() => setFormData((p) => ({ ...p, expiryDate: '' }))}
                            className="text-[10px] text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            {t('Clear')}
                          </button>
                        )}
                      </label>
                      <input
                        type="date"
                        min={formData.manufactureDate || undefined}
                        value={formData.expiryDate || ''}
                        onChange={(e) => setFormData({ ...formData, expiryDate: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                      />
                    </div>
                  </div>

                </div>
              </div>

              {/* SECTION 2: DESCRIPTION & HIGHLIGHTS */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <LuFileText className="w-[18px] h-[18px] theme-text" />
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    {t('2. Description & Key Highlights')}
                  </span>
                </div>

                {/* Product Description */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    {t('Product Description')}
                  </label>
                  <textarea
                    rows={2}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder={t('Provide detailed description, specifications, nutritional details or ingredients...')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                {/* Key Highlights */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1 flex items-center justify-between">
                    <span>{t('Key Highlights')}</span>
                    <span className="text-[10px] text-slate-400 font-normal">{t('Enter 1 highlight per line')}</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formData.keyHighlights}
                    onChange={(e) => setFormData({ ...formData, keyHighlights: e.target.value })}
                    placeholder={t('• 100% Pure & Natural&#10;• Rich in Vitamin A & D&#10;• Zero Preservatives')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* SECTION 3: PRICING & TAXATION */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <LuPercent className="w-[18px] h-[18px] theme-text" />
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    {t('3. Pricing, Discount & Taxation')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  
                  {/* Customer Original Price */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      {t('Customer Original Price (₹, MRP) *')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder={t('e.g. 27 (Customer MRP)')}
                      value={formData.originalPrice}
                      onChange={(e) => handleOriginalPriceChange(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>

                  {/* Customer Discount (%) */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      {t('Customer Discount (%)')}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        placeholder={t('e.g. 5')}
                        value={formData.discount}
                        onChange={(e) => handleDiscountChange(e.target.value)}
                        className="w-full pl-3 pr-8 py-2 border border-slate-200 rounded-xl text-sm font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 font-mono text-sm pointer-events-none">
                        %
                      </span>
                    </div>
                  </div>

                  {/* Customer Final Price */}
                  <div className="theme-soft-bg p-2.5 rounded-xl border">
                    <label className="font-bold theme-text block mb-1">
                      {t('Customer Final Price (₹) *')}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold theme-text">₹</span>
                      <input
                        type="number"
                        step="any"
                        required
                        value={formData.sellingPrice}
                        onChange={(e) => setFormData({ ...formData, sellingPrice: e.target.value })}
                        className="w-full pl-7 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm font-bold theme-text font-mono focus:ring-2 focus:outline-hidden"
                      />
                    </div>
                  </div>

                </div>

                {/* Wholesale / Manufacturing Cost & Live Profit / Loss Analytics */}
                <div className="bg-slate-50/90 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1">
                    <div>
                      <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <LuTag className="w-[18px] h-[18px] theme-text" />
                        {t('Wholesale / Manufacturing Cost Price (₹)')}
                      </span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {t('Aapko ye product kitne me pada ya manufacture hua (e.g. ₹14)')}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    {/* Input for Wholesale Price */}
                    <div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">₹</span>
                        <input
                          type="number"
                          step="any"
                          placeholder={t('e.g. 14 (Your Cost / Wholesale Price)')}
                          value={formData.wholesalePrice}
                          onChange={(e) => setFormData({ 
                            ...formData, 
                            wholesalePrice: e.target.value,
                            costPrice: e.target.value 
                          })}
                          className="w-full pl-7 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                        />
                      </div>
                    </div>

                    {/* Live Profit / Loss Outcome Indicator */}
                    {(() => {
                      const cost = parseFloat(formData.wholesalePrice || formData.costPrice);
                      const sell = parseFloat(formData.sellingPrice);
                      const hasCost = !isNaN(cost) && cost > 0;
                      const hasSell = !isNaN(sell) && sell > 0;

                      if (!hasCost) {
                        return (
                          <div className="flex items-center gap-2 p-2 bg-white rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                            <LuInfo className="w-[18px] h-[18px] shrink-0 text-slate-400" />
                            <span>{t('Wholesale price daalo taaki profit/loss calculate ho sake.')}</span>
                          </div>
                        );
                      }

                      if (!hasSell) {
                        return (
                          <div className="flex items-center gap-2 p-2 bg-white rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                            <LuInfo className="w-[18px] h-[18px] shrink-0 text-slate-400" />
                            <span>{t('Final selling price set karein to see profit.')}</span>
                          </div>
                        );
                      }

                      const diff = sell - cost;
                      const isProfit = diff > 0.001;
                      const isLoss = diff < -0.001;
                      const markupPercent = cost > 0 ? ((diff / cost) * 100).toFixed(1) : 0;
                      const marginPercent = sell > 0 ? ((diff / sell) * 100).toFixed(1) : 0;

                      if (isProfit) {
                        return (
                          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
                            <div>
                              <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-xs">
                                <LuTrendingUp className="w-[18px] h-[18px] text-emerald-600" />
                                <span>{t('Profit (Munafa): +₹{{diff}} / unit', { diff: diff.toFixed(2) })}</span>
                              </div>
                              <p className="text-[10px] text-emerald-700 mt-0.5">
                                {t('Purchase ₹{{cost}} → Selling ₹{{sell}} ({{margin}}% profit margin)', { cost, sell, margin: marginPercent })}
                              </p>
                            </div>
                            <span className="bg-emerald-600 text-white font-mono font-bold text-xs px-2 py-1 rounded-lg shrink-0">
                              +{markupPercent}%
                            </span>
                          </div>
                        );
                      }

                      if (isLoss) {
                        return (
                          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between">
                            <div>
                              <div className="flex items-center gap-1.5 text-rose-800 font-bold text-xs">
                                <LuTrendingDown className="w-[18px] h-[18px] text-rose-600" />
                                <span>{t('Loss (Nuksan): -₹{{diff}} / unit', { diff: Math.abs(diff).toFixed(2) })}</span>
                              </div>
                              <p className="text-[10px] text-rose-600 mt-0.5">
                                {t('Warning: Selling price is below cost price!')}
                              </p>
                            </div>
                            <span className="bg-rose-600 text-white font-mono font-bold text-xs px-2 py-1 rounded-lg shrink-0">
                              {markupPercent}%
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-700 font-bold text-xs text-center">
                          {t('Break-Even: ₹0.00 (No Profit, No Loss)')}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  
                  {/* Default Tax Rate */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('GST Tax Rate')}</label>
                    <select
                      value={customGstMode ? 'custom' : String(Number(formData.gstRate) || 0)}
                      onChange={(e) => {
                        if (e.target.value === 'custom') {
                          setCustomGstMode(true);
                        } else {
                          setCustomGstMode(false);
                          setFormData({ ...formData, gstRate: Number(e.target.value) });
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                    >
                      <option value={0}>{t('0% (Exempt / Nil)')}</option>
                      <option value={5}>{t('5% GST')}</option>
                      <option value={12}>{t('12% GST')}</option>
                      <option value={18}>{t('18% GST')}</option>
                      <option value={28}>{t('28% GST')}</option>
                      <option value="custom">{t('Custom GST %')}</option>
                    </select>
                    {customGstMode && (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={formData.gstRate === '' ? '' : formData.gstRate}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            gstRate: e.target.value === '' ? '' : e.target.value
                          })
                        }
                        placeholder={t('Enter custom GST % (e.g. 3 or 0.25)')}
                        className="mt-2 w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white"
                      />
                    )}
                  </div>

                  {/* HSN / SAC Code */}
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('HSN / SAC Code')}</label>
                    <input
                      type="text"
                      value={formData.hsnCode}
                      onChange={(e) => setFormData({ ...formData, hsnCode: e.target.value })}
                      placeholder={t('e.g. 2106')}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>

                </div>

                {/* Radio Button Options: Inclusive vs Exclusive */}
                <div className="flex flex-wrap items-center gap-3 sm:gap-6 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs sm:text-sm text-slate-700 hover:text-slate-900">
                    <input
                      type="radio"
                      name="taxCalculationType"
                      checked={Boolean(formData.isTaxInclusive)}
                      onChange={() => setFormData({ ...formData, isTaxInclusive: true, taxType: 'inclusive' })}
                      className="w-4 h-4 text-indigo-600 accent-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className={formData.isTaxInclusive ? 'font-medium text-slate-900' : 'text-slate-700'}>
                      {t('Inclusive (tax in price)')}
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer select-none text-xs sm:text-sm text-slate-700 hover:text-slate-900">
                    <input
                      type="radio"
                      name="taxCalculationType"
                      checked={!formData.isTaxInclusive}
                      onChange={() => setFormData({ ...formData, isTaxInclusive: false, taxType: 'exclusive' })}
                      className="w-4 h-4 text-indigo-600 accent-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className={!formData.isTaxInclusive ? 'font-medium text-slate-900' : 'text-slate-700'}>
                      {t('Exclusive (added at checkout)')}
                    </span>
                  </label>
                </div>

                {/* Helpful live preview banner explaining what this means */}
                {Number(formData.gstRate) > 0 && (
                  <div className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    formData.isTaxInclusive
                      ? 'bg-purple-50/70 border-purple-200 text-purple-900'
                      : 'bg-blue-50/70 border-blue-200 text-blue-900'
                  }`}>
                    <div>
                      <span className="font-bold">
                        {formData.isTaxInclusive ? t('Inclusive of GST:') : t('Exclusive of GST:')}
                      </span>{' '}
                      {formData.isTaxInclusive ? (
                        <span>
                          {t('Customer Final Price ₹{{sell}} already includes {{rate}}% GST (Taxable: ₹{{taxable}} + GST: ₹{{gst}}). No extra tax will be added.', {
                            sell: Number(formData.sellingPrice || 0).toFixed(2),
                            rate: formData.gstRate,
                            taxable: (Number(formData.sellingPrice || 0) * 100 / (100 + Number(formData.gstRate))).toFixed(2),
                            gst: (Number(formData.sellingPrice || 0) * Number(formData.gstRate) / (100 + Number(formData.gstRate))).toFixed(2)
                          })}
                        </span>
                      ) : (
                        <span>
                          {t('During billing, {{rate}}% GST (₹{{gst}}) will be added on top of ₹{{sell}} (Total: ₹{{total}}).', {
                            rate: formData.gstRate,
                            gst: (Number(formData.sellingPrice || 0) * Number(formData.gstRate) / 100).toFixed(2),
                            sell: Number(formData.sellingPrice || 0).toFixed(2),
                            total: (Number(formData.sellingPrice || 0) * (1 + Number(formData.gstRate) / 100)).toFixed(2)
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                )}

              </div>

              {/* SECTION 4: OPTIONS, VARIANTS & INVENTORY TRACKING */}
              <div className="space-y-4">
                <div className="flex flex-col gap-2.5 pb-2 border-b border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <LuSlidersVertical className="w-[18px] h-[18px] text-purple-600" />
                      <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                        {t('4. Options, Variants & Quantity Tracking')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Enable Options / Variants Toggle */}
                      <label className="flex items-center gap-2 cursor-pointer bg-purple-50 px-3 py-1.5 rounded-xl border border-purple-200 hover:bg-purple-100/70 transition-colors">
                        <input
                          type="checkbox"
                          checked={formData.hasVariants}
                          onChange={(e) => handleToggleHasVariants(e.target.checked)}
                          className="w-4 h-4 text-purple-600 rounded-sm focus:ring-purple-500 border-purple-300 cursor-pointer"
                        />
                        <span className="font-bold text-purple-900 text-xs">
                          {t('This product has multiple options (e.g. Size, Color)')}
                        </span>
                      </label>

                      {/* Track Serial / IMEI Toggle */}
                      {formRequiresStock && serialTrackingEnabled && (
                        <label className="flex items-center gap-2 cursor-pointer bg-sky-50 px-3 py-1.5 rounded-xl border border-sky-200 hover:bg-sky-100/70 transition-colors">
                          <input
                            type="checkbox"
                            checked={isSerialTrackingActive}
                            onChange={(e) => handleTrackingTypeChange(e.target.checked ? 'imei' : 'none')}
                            className="w-4 h-4 text-sky-600 rounded-sm focus:ring-sky-500 border-sky-300 cursor-pointer"
                          />
                          <span className="font-bold text-sky-900 text-xs">
                            {t('Track Serial / IMEI')}
                          </span>
                        </label>
                      )}
                    </div>
                  </div>

                  {isSerialTrackingActive && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-sky-50/70 p-3 rounded-xl border border-sky-200">
                      <div>
                        <label className="block text-[11px] font-semibold text-sky-900 mb-1">
                          {t('Tracking Mode')}
                        </label>
                        <select
                          value={formData.trackingType}
                          onChange={(e) => handleTrackingTypeChange(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-sky-200 rounded-lg text-xs font-semibold"
                        >
                          <option value="imei">{t('Mobile (SR No. / IMEI 1 / IMEI 2)')}</option>
                          <option value="dual_serial">{t('AC (Srno-Indoor & Srno-Outdoor)')}</option>
                          <option value="serial">{t('TV / Electronics (Serial No.)')}</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-sky-900 mb-1">
                          {t('Default Warranty')}
                        </label>
                        <select
                          value={formData.defaultWarrantyMonths}
                          onChange={(e) => setFormData((prev) => ({
                            ...prev,
                            defaultWarrantyMonths: Number(e.target.value) || 0
                          }))}
                          className="w-full px-2.5 py-1.5 bg-white border border-sky-200 rounded-lg text-xs font-semibold"
                        >
                          {WARRANTY_PRESETS.map((w) => (
                            <option key={w.months} value={w.months}>{t(w.label)}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-sky-900 mb-1">
                          {t('Warranty Starts On')}
                        </label>
                        <select
                          value={formData.warrantyStartsOn}
                          onChange={(e) => setFormData((prev) => ({
                            ...prev,
                            warrantyStartsOn: e.target.value
                          }))}
                          className="w-full px-2.5 py-1.5 bg-white border border-sky-200 rounded-lg text-xs font-semibold"
                        >
                          <option value="sale_date">{t('Sale Date')}</option>
                          <option value="purchase_date">{t('Purchase Date')}</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* WHEN HAS VARIANTS IS ENABLED */}
                {formData.hasVariants ? (
                  <div className="space-y-5 bg-purple-50/30 p-4 rounded-2xl border border-purple-100">
                    
                    {/* SUB-SECTION A: DEFINE OPTIONS (Screenshot 1) */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                          <LuTag className="w-[18px] h-[18px] text-purple-600" />
                          {t('Product Options (e.g. Size, Color)')}
                        </span>
                        <div className="flex items-center gap-3">
                          {isSerialTrackingActive && formData.trackingType === 'imei' && (
                            <button
                              type="button"
                              onClick={handleApplyMobilePresetOptions}
                              className="text-xs text-sky-700 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded-lg font-bold hover:bg-sky-100 cursor-pointer"
                            >
                              {t('Preset: RAM/Storage + Color')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleAddOption}
                            className="text-xs text-purple-600 font-bold hover:text-purple-700 flex items-center gap-1 cursor-pointer"
                          >
                            <LuPlus className="w-[18px] h-[18px]" />
                            {t('Add Option')}
                          </button>
                        </div>
                      </div>

                      {formData.options.map((opt, optIdx) => (
                        <div key={optIdx} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
                          
                          {/* Option Name & Field Type Grid (Screenshot 1) */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                            
                            {/* Option Name */}
                            <div className="sm:col-span-6">
                              <label className="text-xs font-semibold text-slate-700 block mb-1">
                                {t('Option name *')}
                              </label>
                              <input
                                type="text"
                                value={opt.name}
                                onChange={(e) => handleOptionNameOrTypeChange(optIdx, 'name', e.target.value)}
                                placeholder={t('Size, Color, Material...')}
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                              />
                            </div>

                            {/* Field Type (Screenshot 1) */}
                            <div className="sm:col-span-5">
                              <label className="text-xs font-semibold text-slate-700 block mb-1">
                                {t('Field type')}
                              </label>
                              <select
                                value={opt.type || 'text'}
                                onChange={(e) => handleOptionNameOrTypeChange(optIdx, 'type', e.target.value)}
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                              >
                                <option value="text">{t('Text Choices')}</option>
                                <option value="color">{t('Color Swatches')}</option>
                              </select>
                            </div>

                            {/* Delete Option */}
                            <div className="sm:col-span-1 flex justify-end">
                              {formData.options.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOption(optIdx)}
                                  className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                  title={t('Delete Option')}
                                >
                                  <LuTrash2 className="w-[18px] h-[18px]" />
                                </button>
                              )}
                            </div>

                          </div>

                          {/* Choices (Screenshot 1 & Color Swatch) */}
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                              {t('Choices *')}
                            </label>

                            {/* Existing Choice Tags */}
                            {opt.choices && opt.choices.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mb-2">
                                {opt.choices.map((choice, cIdx) => (
                                  <span 
                                    key={cIdx} 
                                    className="bg-purple-100 text-purple-800 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1.5 border border-purple-200 shadow-2xs"
                                  >
                                    {opt.type === 'color' && (
                                      <span 
                                        className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0 shadow-2xs" 
                                        style={{ backgroundColor: resolveColorHex(choice) }}
                                      />
                                    )}
                                    <span>{choice}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveChoice(optIdx, choice)}
                                      className="text-purple-500 hover:text-purple-800 cursor-pointer"
                                    >
                                      <LuX className="w-[18px] h-[18px]" />
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Choice Input & Add Button */}
                            {opt.type === 'color' ? (
                              <div className="flex gap-2">
                                <div className="relative flex-1">
                                  <input
                                    type="text"
                                    value={choiceInputs[optIdx] || ''}
                                    onChange={(e) => setChoiceInputs(p => ({ ...p, [optIdx]: e.target.value }))}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ',') {
                                        e.preventDefault();
                                        handleAddChoice(optIdx, choiceInputs[optIdx]);
                                      }
                                    }}
                                    placeholder={t('e.g., red, #FF0000')}
                                    className="w-full pl-3.5 pr-11 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                  />

                                  {/* Circular Color Swatch with Interactive Color Picker on the right */}
                                  <label 
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer p-0.5 rounded-full hover:scale-110 active:scale-95 transition-transform"
                                    title={t('Click to pick a color')}
                                  >
                                    <div 
                                      className="w-5 h-5 rounded-full border-2 border-white shadow-xs ring-1 ring-slate-300" 
                                      style={{ backgroundColor: resolveColorHex(choiceInputs[optIdx] || colorPickers[optIdx] || '#000000') }}
                                    />
                                    <input
                                      type="color"
                                      value={(() => {
                                        const hex = resolveColorHex(choiceInputs[optIdx] || colorPickers[optIdx] || '#000000');
                                        return hex.startsWith('#') && hex.length === 7 ? hex : '#000000';
                                      })()}
                                      onChange={(e) => {
                                        const hex = e.target.value.toUpperCase();
                                        setColorPickers(p => ({ ...p, [optIdx]: hex }));
                                        setChoiceInputs(p => ({ ...p, [optIdx]: hex }));
                                      }}
                                      className="sr-only"
                                    />
                                  </label>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleAddChoice(optIdx, choiceInputs[optIdx])}
                                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer shrink-0"
                                >
                                  Add
                                </button>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={choiceInputs[optIdx] || ''}
                                  onChange={(e) => setChoiceInputs(p => ({ ...p, [optIdx]: e.target.value }))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ',') {
                                      e.preventDefault();
                                      handleAddChoice(optIdx, choiceInputs[optIdx]);
                                    }
                                  }}
                                  placeholder={t('e.g., S, M, L')}
                                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddChoice(optIdx, choiceInputs[optIdx])}
                                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer shrink-0"
                                >
                                  Add
                                </button>
                              </div>
                            )}

                            <p className="text-[11px] text-slate-400 mt-1">
                              {t('Press Enter or comma to add a choice.')}
                            </p>
                          </div>

                        </div>
                      ))}
                    </div>

                    {/* SUB-SECTION B: VARIANTS (COMBINATIONS) TABLE / CARDS (Screenshot 2) */}
                    <div className="space-y-3 pt-2 border-t border-purple-200">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                            <LuLayers className="w-[18px] h-[18px] text-purple-600" />
                            {t('Variants (Combinations) — {{count}} combinations generated', { count: formData.variants.length })}
                          </span>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {isSerialTrackingActive
                              ? t('Set pricing and warranty per combination. Stock updates automatically from IMEI/Serial units.')
                              : t('Set individual pricing, discount, and stock for each combination.')}
                          </p>
                        </div>
                        {(formData.excludedVariantKeys?.length || 0) > 0 && (
                          <button
                            type="button"
                            onClick={handleRestoreExcludedVariants}
                            className="text-[11px] font-semibold text-purple-700 hover:underline cursor-pointer"
                          >
                            {t('Restore {{count}} deleted combination(s)', { count: formData.excludedVariantKeys.length })}
                          </button>
                        )}
                      </div>

                      {/* Quick Bulk Pricing Fill Bar */}
                      {formData.variants.length > 1 && (
                        <div className="bg-white p-3 rounded-xl border border-purple-200 flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-slate-700 shrink-0 flex items-center gap-1 w-full sm:w-auto">
                            <LuSparkles className="w-[18px] h-[18px] text-purple-600" />
                            {t('Bulk Apply to All:')}
                          </span>
                          <input
                            type="number"
                            placeholder={t('Price (₹)')}
                            value={bulkPricing.regularPrice}
                            onChange={(e) => setBulkPricing(p => ({ ...p, regularPrice: e.target.value }))}
                            className="flex-1 min-w-[80px] sm:flex-none sm:w-24 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                          />
                          <input
                            type="number"
                            placeholder={t('Disc (%)')}
                            value={bulkPricing.discount}
                            onChange={(e) => setBulkPricing(p => ({ ...p, discount: e.target.value }))}
                            className="flex-1 min-w-[70px] sm:flex-none sm:w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                          />
                          {formRequiresStock && !isSerialStockActive && (
                            <input
                              type="number"
                              placeholder={t('Qty')}
                              value={bulkPricing.stock}
                              onChange={(e) => setBulkPricing(p => ({ ...p, stock: e.target.value }))}
                              className="flex-1 min-w-[70px] sm:flex-none sm:w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                            />
                          )}
                          <button
                            type="button"
                            onClick={handleApplyBulkPricing}
                            className="w-full sm:w-auto bg-slate-900 hover:bg-slate-800 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer"
                          >
                            {t('Apply to All Variants')}
                          </button>
                        </div>
                      )}

                      {/* Combinations List */}
                      {formData.variants.length === 0 ? (
                        <div className="bg-white p-6 rounded-xl border border-dashed border-slate-300 text-center text-slate-400 text-xs">
                          {t('Add choices to your options above to generate variant combinations.')}
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                          {formData.variants.map((v, vIdx) => (
                            <div key={v.id || vIdx} className={`bg-white p-4 rounded-xl border shadow-xs space-y-3 ${v.isActive === false ? 'border-slate-200 opacity-65' : 'border-slate-200'}`}>
                              
                              {/* Variant Title & Barcode Header */}
                              <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-slate-900 text-xs bg-purple-100 text-purple-800 px-2.5 py-1 rounded-md border border-purple-200 flex items-center gap-1.5">
                                    {v.options && Object.keys(v.options).length > 0 ? (
                                      Object.entries(v.options).map(([optName, optVal], i) => {
                                        const isColorOpt = formData.options.some(o => o.name?.toLowerCase() === optName?.toLowerCase() && o.type === 'color');
                                        return (
                                          <span key={i} className="flex items-center gap-1">
                                            {isColorOpt && (
                                              <span 
                                                className="w-2.5 h-2.5 rounded-full border border-black/20 inline-block shrink-0 shadow-2xs" 
                                                style={{ backgroundColor: resolveColorHex(optVal) }} 
                                              />
                                            )}
                                            <span>{optVal}</span>
                                            {i < Object.entries(v.options).length - 1 && <span className="text-purple-400">/</span>}
                                          </span>
                                        );
                                      })
                                    ) : (
                                      v.title
                                    )}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleVariantActive(vIdx)}
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                                      v.isActive === false
                                        ? 'bg-slate-100 text-slate-600 border-slate-300'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}
                                  >
                                    {v.isActive === false ? t('Disabled') : t('Active')}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteVariant(vIdx)}
                                    className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                    title={t('Delete Combination')}
                                  >
                                    <LuTrash2 className="w-[15px] h-[15px]" />
                                  </button>
                                </div>

                                <div className="flex items-center gap-2 text-xs text-slate-500 font-mono flex-wrap w-full sm:w-auto">
                                  <div className="flex items-center gap-1 flex-1 sm:flex-none min-w-[130px]">
                                    <span className="text-[11px] text-slate-400">{t('Barcode:')}</span>
                                    <input
                                      type="text"
                                      value={v.barcode || ''}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'barcode', e.target.value)}
                                      placeholder={t('Variant Barcode')}
                                      className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono w-full sm:w-32"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1 flex-1 sm:flex-none min-w-[120px]">
                                    <span className="text-[11px] text-slate-400">{t('SKU:')}</span>
                                    <input
                                      type="text"
                                      value={v.sku || ''}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'sku', e.target.value)}
                                      placeholder={t('Variant SKU')}
                                      className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono w-full sm:w-32"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Row 1: Regular Price, Discount, Final Price (Screenshot 2) */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                
                                {/* Regular Price */}
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                                    {t('Regular Price')}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                                    <input
                                      type="number"
                                      step="any"
                                      placeholder="₹"
                                      value={v.originalPrice}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'originalPrice', e.target.value)}
                                      className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                    />
                                  </div>
                                </div>

                                {/* Discount */}
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                                    {t('Discount')}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
                                    <input
                                      type="number"
                                      step="any"
                                      placeholder="%"
                                      value={v.discount}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'discount', e.target.value)}
                                      className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                    />
                                  </div>
                                </div>

                                {/* Final Price */}
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                                    {t('Final Price')}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 theme-text font-bold">₹</span>
                                    <input
                                      type="number"
                                      step="any"
                                      required
                                      placeholder="₹"
                                      value={v.sellingPrice}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'sellingPrice', e.target.value)}
                                      className="w-full pl-7 pr-3 py-2 theme-soft-bg border rounded-xl text-xs font-mono font-bold theme-text focus:bg-white focus:ring-2 focus:outline-hidden"
                                    />
                                  </div>
                                </div>

                              </div>

                              {/* Row 2: Quantity / Auto Serial Stock & Warranty */}
                              {isSerialStockActive ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end pt-1">
                                  <div>
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                      {t('Warranty')}
                                    </label>
                                    <select
                                      value={v.warrantyMonths ?? formData.defaultWarrantyMonths ?? 0}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'warrantyMonths', Number(e.target.value) || 0)}
                                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                                    >
                                      {WARRANTY_PRESETS.map((w) => (
                                        <option key={w.months} value={w.months}>{t(w.label)}</option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200">
                                    <div>
                                      <p className="text-[10px] font-semibold text-sky-700 uppercase">
                                        {t('Stock (Auto)')}
                                      </p>
                                      <p className="text-xs font-mono font-bold text-sky-950">
                                        {t('Stock: {{count}}', { count: Number(v.stock) || 0 })}
                                      </p>
                                    </div>
                                    {editingProduct && serialTrackingEnabled ? (
                                      <button
                                        type="button"
                                        onClick={() => setUnitModalState({ isOpen: true, product: editingProduct, variant: v })}
                                        className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                      >
                                        <LuSmartphone className="w-[14px] h-[14px]" />
                                        <span>
                                          {formData.trackingType === 'imei'
                                            ? t('Manage IMEI')
                                            : (formData.trackingType === 'dual_serial' ? t('Manage AC Units') : t('Manage Serials'))}
                                        </span>
                                      </button>
                                    ) : !editingProduct ? (
                                      <span className="text-[10px] text-sky-700 font-medium">
                                        {t('Save product first to add units')}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              ) : formRequiresStock ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
                                  
                                  {/* Quantity */}
                                  <div>
                                    <div className="flex items-center justify-between mb-1">
                                      <label className="text-xs font-semibold text-slate-600">
                                        {t('Quantity *')}
                                      </label>
                                    </div>
                                    <input
                                      type="number"
                                      required={v.trackQuantity !== false}
                                      placeholder="0"
                                      value={v.stock}
                                      onChange={(e) => handleVariantFieldChange(vIdx, 'stock', e.target.value)}
                                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                                    />
                                  </div>

                                  {/* Track Quantity Toggle (Screenshot 2) */}
                                  <div className="flex items-center gap-3 sm:mt-5">
                                    <button
                                      type="button"
                                      onClick={() => handleVariantFieldChange(vIdx, 'trackQuantity', !(v.trackQuantity !== false))}
                                      className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                                        v.trackQuantity !== false ? 'theme-accent' : 'bg-slate-200'
                                      }`}
                                    >
                                      <span
                                        className={`block w-5 h-5 bg-white rounded-full shadow-xs transition-transform transform ${
                                          v.trackQuantity !== false ? 'translate-x-5' : 'translate-x-0.5'
                                        }`}
                                      />
                                    </button>
                                    <span className="text-xs text-slate-500 font-medium">{t('Track Quantity')}</span>
                                  </div>

                                </div>
                              ) : (
                                <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 font-medium">
                                  {t('No Stock Needed')} — {t('Stock tracking is not required for Service, License, or Digital products.')}
                                </div>
                              )}

                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Unit & Low Stock Alert for product with variants */}
                    <div className={`grid grid-cols-1 ${formRequiresStock ? 'sm:grid-cols-2' : ''} gap-3 pt-3 border-t border-purple-200`}>
                      {formRequiresStock && (
                        <div>
                          <label className="font-semibold text-slate-600 block mb-1">{t('Low Stock Alert Threshold')}</label>
                          <input
                            type="number"
                            value={formData.minStockAlert}
                            onChange={(e) => setFormData({ ...formData, minStockAlert: e.target.value })}
                            placeholder="10"
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-purple-500 focus:outline-hidden"
                          />
                        </div>
                      )}
                      <div>
                        <label className="font-semibold text-slate-600 block mb-1">{t('Unit')}</label>
                        <select
                          value={formData.unit}
                          onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 focus:outline-hidden font-medium"
                        >
                          {PRODUCT_UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>{t(u)}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                  </div>
                ) : (
                  /* STANDARD SINGLE-ITEM QUANTITY TRACKING */
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="font-semibold text-slate-600 text-xs">
                        {t('Single Item Inventory')}
                      </span>

                      {formRequiresStock ? (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formData.trackQuantity}
                            onChange={(e) => setFormData({ ...formData, trackQuantity: e.target.checked })}
                            className="w-4 h-4 text-blue-600 rounded-sm focus:ring-blue-500 border-slate-300"
                          />
                          <span className="font-bold text-slate-700 text-xs">{t('Track quantity')}</span>
                        </label>
                      ) : (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          {t('No Stock Needed')}
                        </span>
                      )}
                    </div>

                    {!formRequiresStock ? (
                      <div className="space-y-3">
                        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-blue-800 text-xs">
                          <LuInfo className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
                          <span>{t('Stock tracking is not required for Service, License, or Digital products.')}</span>
                        </div>
                        <div>
                          <label className="font-semibold text-slate-600 block mb-1">{t('Unit')}</label>
                          <select
                            value={formData.unit}
                            onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white font-medium"
                          >
                            {PRODUCT_UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>{t(u)}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ) : formData.trackQuantity && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        
                        {/* Quantity */}
                        {isSerialStockActive ? (
                          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200">
                            <div>
                              <p className="text-[10px] font-semibold text-sky-700 uppercase">
                                {t('Stock (Auto)')}
                              </p>
                              <p className="text-sm font-mono font-bold text-sky-950">
                                {t('Stock: {{count}}', { count: Number(formData.stock) || 0 })}
                              </p>
                            </div>
                            {editingProduct && serialTrackingEnabled ? (
                              <button
                                type="button"
                                onClick={() => setUnitModalState({ isOpen: true, product: editingProduct, variant: null })}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <LuSmartphone className="w-[14px] h-[14px]" />
                                <span>{formData.trackingType === 'imei' ? t('Manage IMEI') : t('Manage Serials')}</span>
                              </button>
                            ) : !editingProduct ? (
                              <span className="text-[10px] text-sky-700 font-medium">
                                {t('Save product first to add units')}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <div>
                            <label className="font-bold text-slate-700 block mb-1">{t('Quantity')}</label>
                            <input
                              type="number"
                              required={formData.trackQuantity}
                              value={formData.stock}
                              onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
                              placeholder={t('e.g. 25')}
                              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono font-bold focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                            />
                          </div>
                        )}

                        {/* Low Stock Alert (Screenshot 2) */}
                        <div>
                          <label className="font-semibold text-slate-600 block mb-1">{t('Low Stock Alert')}</label>
                          <input
                            type="number"
                            value={formData.minStockAlert}
                            onChange={(e) => setFormData({ ...formData, minStockAlert: e.target.value })}
                            placeholder="10"
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                          />
                        </div>

                        {/* Unit (Screenshot 2) */}
                        <div>
                          <label className="font-semibold text-slate-600 block mb-1">{t('Unit')}</label>
                          <select
                            value={formData.unit}
                            onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:outline-hidden bg-white font-medium"
                          >
                            {PRODUCT_UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>{t(u)}</option>
                            ))}
                          </select>
                        </div>

                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* SECTION 5: PROCESSING TIME & PACKAGE DIMENSIONS (Screenshot) */}
              {formRequiresStock && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <LuTruck className="w-[18px] h-[18px] theme-text" />
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    {t('5. Processing Time & Package Dimensions')}
                  </span>
                </div>

                {/* Processing Time (Days) */}
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    {t('Processing Time (Days)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.processingTime}
                    onChange={(e) => setFormData({ ...formData, processingTime: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                {/* 2x2 Grid for Dimensions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      {t('Weight (grams)')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={formData.weight}
                      onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
                      placeholder={t('e.g. 500')}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      {t('Length (cm)')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={formData.length}
                      onChange={(e) => setFormData({ ...formData, length: e.target.value })}
                      placeholder={t('e.g. 20')}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      {t('Breadth (cm)')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={formData.breadth}
                      onChange={(e) => setFormData({ ...formData, breadth: e.target.value })}
                      placeholder={t('e.g. 15')}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      {t('Height (cm)')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={formData.height}
                      onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                      placeholder={t('e.g. 10')}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>
                </div>

              </div>
              )}

              {/* Modal Footer Buttons - Sticky at bottom */}
              <div className="sticky bottom-0 bg-white/95 backdrop-blur-xs pt-3 pb-1 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 -mx-4 sm:-mx-6 px-4 sm:px-6 mt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 theme-btn disabled:opacity-75 rounded-xl text-xs font-bold shadow-md transition-all cursor-pointer flex items-center gap-1.5"
                >
                  {isSaving ? (
                    <>
                      <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                      <span>{editingProduct ? t('Updating item...') : t('Saving item...')}</span>
                    </>
                  ) : (
                    <>
                      <LuCheck className="w-[18px] h-[18px]" />
                      <span>{editingProduct ? t('Update Inventory Item') : t('Save Inventory Item')}</span>
                    </>
                  )}
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* Bulk Upload Modal (Excel / CSV) */}
      {isBulkUploadOpen && (
        <Suspense fallback={null}>
          <BulkUploadModal
            isOpen={isBulkUploadOpen}
            onClose={() => setIsBulkUploadOpen(false)}
            onRefresh={onRefresh}
            token={token}
          />
        </Suspense>
      )}

      {/* Barcode Label Print Studio Modal */}
      {canPrintBarcode && barcodePrintState.isOpen && (
        <Suspense fallback={null}>
          <BarcodePrintModal
            isOpen={barcodePrintState.isOpen}
            onClose={() => setBarcodePrintState({ isOpen: false, product: null })}
            products={products}
            initialProduct={barcodePrintState.product}
            settings={settings}
          />
        </Suspense>
      )}

      {/* IMEI / Serial Unit Management Modal */}
      {unitModalState.isOpen && (
        <Suspense fallback={null}>
          <UnitManagementModal
            isOpen={unitModalState.isOpen}
            product={unitModalState.product}
            variant={unitModalState.variant}
            token={token}
            onClose={() => setUnitModalState({ isOpen: false, product: null, variant: null })}
            onChanged={async (latestUnits) => {
              if (Array.isArray(latestUnits) && unitModalState.product) {
                const inStockList = latestUnits.filter((u) => u.status === 'in_stock');
                const targetPid = String(unitModalState.product.id || unitModalState.product._id || '');
                if (editingProduct && String(editingProduct.id || editingProduct._id || '') === targetPid) {
                  if (unitModalState.variant) {
                    const targetVid = String(unitModalState.variant.id || '');
                    setFormData((prev) => ({
                      ...prev,
                      variants: (prev.variants || []).map((v) =>
                        String(v.id || '') === targetVid ? { ...v, stock: String(inStockList.length) } : v
                      )
                    }));
                  } else {
                    setFormData((prev) => ({ ...prev, stock: String(inStockList.length) }));
                  }
                }
              }
              if (onRefresh) await onRefresh();
            }}
          />
        </Suspense>
      )}

    </div>
  );
}
