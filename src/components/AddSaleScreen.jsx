import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import {
  LuSearch,
  LuCamera,
  LuTrash2,
  LuPlus,
  LuMinus,
  LuUser,
  LuUserPlus,
  LuCalendar,
  LuTruck,
  LuCreditCard,
  LuBanknote,
  LuQrCode,
  LuClock,
  LuBuilding2,
  LuPrinter,
  LuSave,
  LuFileText,
  LuLayers,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuLoaderCircle,
  LuPercent,
  LuIndianRupee,
  LuSmartphone,
  LuChevronDown
} from 'react-icons/lu';
const BarcodeScannerModal = lazy(() => import('./BarcodeScannerModal'));
import SaleUnitPickerModal from './SaleUnitPickerModal';
import Pagination, { paginate } from './Pagination';
import { VirtualizedList } from './common/VirtualizedList';
import CreditLimitApprovalModal from './CreditLimitApprovalModal';
import {
  PAYMENT_TERM_OPTIONS,
  computeDueDate,
  evaluateCustomerCreditLimit,
  formatIsoDate,
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation';
import { formatUnitPrintLines, normalizeTrackingType } from '../../shared/unitTracking';
import { getProductTypeShortLabel, isStockTrackedProduct, normalizeProductType } from '../../shared/productTypes';
import { usePageHeader } from '../utils/pageHeader';
import useDebouncedValue from '../utils/useDebouncedValue';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const formatLocalDateTimeInput = (dateVal) => {
  const d = dateVal ? new Date(dateVal) : new Date();
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const filterProductsByQuery = (list, query) => {
  const term = String(query || '').trim().toLowerCase();
  if (!term) return list;
  return list.filter(p => {
    const nameMatch = p.name?.toLowerCase().includes(term);
    const barcodeMatch = p.barcode?.toLowerCase().includes(term);
    const skuMatch = p.sku?.toLowerCase().includes(term);
    const hsnMatch = p.hsnCode?.toLowerCase().includes(term);
    const varMatch = p.hasVariants && p.variants?.some(v =>
      v.title?.toLowerCase().includes(term) ||
      v.barcode?.toLowerCase().includes(term) ||
      v.sku?.toLowerCase().includes(term)
    );
    return nameMatch || barcodeMatch || skuMatch || hsnMatch || varMatch;
  });
};

const getAnchoredDropdownStyle = (el) => {
  if (!el || typeof window === 'undefined') return null;
  const rect = el.getBoundingClientRect();
  const maxWidth = Math.min(520, window.innerWidth - 24);
  const width = Math.min(Math.max(rect.width, 320), maxWidth);
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const openAbove = spaceBelow < 180 && rect.top > spaceBelow;
  return {
    left,
    width,
    maxHeight: openAbove ? Math.min(288, Math.max(140, rect.top - 12)) : Math.min(288, Math.max(160, spaceBelow)),
    ...(openAbove ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 })
  };
};

const SALE_UNIT_OPTIONS = [
  'pcs',
  'Pieces (pcs)',
  'Packet (pkt)',
  'Kilograms (kg)',
  'Grams (g)',
  'Litres (l)',
  'Millilitres (ml)',
  'Box (box)',
  'Dozen (dz)',
  'Bottles (btl)',
  'Rolls (roll)'
];

const OPTIONAL_TABLE_COLUMNS = [
  { key: 'category', labelKey: 'Product Category' },
  { key: 'itemCode', labelKey: 'Product Code' },
  { key: 'hsnCode', labelKey: 'HSN/SAC Code' },
  { key: 'description', labelKey: 'Description' },
  { key: 'discount', labelKey: 'Discount' }
];

const DEFAULT_VISIBLE_COLUMNS = {
  category: false,
  itemCode: false,
  hsnCode: false,
  description: false,
  discount: false
};

const COLUMNS_STORAGE_KEY = 'ezo_add_sale_visible_cols';

const PRIMARY_PAYMENT_MODES = [
  { id: 'Cash', icon: LuBanknote },
  { id: 'UPI', icon: LuQrCode },
  { id: 'Card', icon: LuCreditCard },
  { id: 'Bank Transfer', icon: LuBuilding2 }
];

const PAYMENT_MODE_OPTIONS = [
  ...PRIMARY_PAYMENT_MODES,
  { id: 'Udhaar', icon: LuClock }
];

const PAYMENT_MODE_ACCOUNT_TYPE = {
  UPI: 'UPI',
  Card: 'BANK',
  'Bank Transfer': 'BANK'
};

const formatAccountOptionLabel = (acc, accountType, primaryFallback = '') => {
  if (!acc) return '';
  if (accountType === 'UPI') {
    const base = acc.name || acc.upiId || primaryFallback;
    const details = [
      acc.upiId && acc.upiId !== base ? acc.upiId : '',
      acc.upiProvider || ''
    ].filter(Boolean);
    return details.length ? `${base} (${details.join(' · ')})` : base;
  }
  const base = acc.name || acc.bankName || primaryFallback;
  const digits = String(acc.accountNumber || '').replace(/\s+/g, '');
  const maskedAcc = digits.length >= 4 ? `••••${digits.slice(-4)}` : digits;
  const details = [
    acc.bankName && acc.bankName !== base ? acc.bankName : '',
    maskedAcc
  ].filter(Boolean);
  return details.length ? `${base} (${details.join(' · ')})` : base;
};

const computeLineTotals = (row) => {
  const qty = Math.max(0, Number(row?.quantity) || 0);
  const price = Math.max(0, Number(row?.price) || 0);
  const rawGross = price * qty;
  const itemDiscount = Math.min(rawGross, Math.max(0, Number(row?.discount) || 0));
  const lineTotal = Math.max(0, rawGross - itemDiscount);
  return { qty, price, rawGross, itemDiscount, lineTotal };
};

const mapStoredItemToRow = (it, idx, products = []) => {
  const prod = products.find(p => String(p.id || p._id) === String(it.id));
  const variant = prod?.variants?.find(v => String(v.id) === String(it.variantId));
  return {
    rowKey: `${it.id || 'custom'}_${it.variantId || ''}_${idx}`,
    id: it.id || '',
    variantId: it.variantId || '',
    variantTitle: it.variantTitle || '',
    name: it.name || prod?.name || 'Item',
    category: it.category || prod?.category || '',
    itemCode: it.itemCode || it.sku || it.barcode || variant?.sku || variant?.barcode || prod?.sku || prod?.barcode || '',
    hsnCode: it.hsnCode || prod?.hsnCode || '',
    description: it.description || '',
    quantity: Number(it.quantity) || 1,
    price: Number(it.price) || 0,
    originalPrice: Number(it.originalPrice) || Number(it.price) || 0,
    costPrice: Number(it.costPrice) || 0,
    discount: Number(it.discount) || 0,
    gstRate: Number(it.gstRate) || 0,
    isTaxInclusive: it.isTaxInclusive !== undefined ? Boolean(it.isTaxInclusive) : true,
    stock: prod && isStockTrackedProduct(prod) && (!variant || variant.trackQuantity !== false)
      ? (variant ? Number(variant.stock) : Number(prod.stock))
      : null,
    unit: it.unit || prod?.unit || 'pcs',
    trackingType: normalizeTrackingType(it.trackingType || prod?.trackingType || 'none'),
    unitIds: Array.isArray(it.unitIds) ? it.unitIds.map(String) : [],
    unitSnapshots: Array.isArray(it.unitSnapshots) ? it.unitSnapshots : []
  };
};

export default function AddSaleScreen({
  products = [],
  customers = [],
  financialAccounts = [],
  settings = {},
  token,
  userRole = '',
  editingSale = null,
  onRefresh,
  onOpenReceipt,
  onClearContext,
  onInvoiceCreated,
  onInvoiceUpdated,
  onNavigateTab
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const isEditingFinalSale = Boolean(editingSale);

  usePageHeader(
    isEditingFinalSale
      ? t('Edit Sale ({{invoiceNumber}})', { invoiceNumber: editingSale.invoiceNumber })
      : t('Add Sale'),
    t('Complete sales entry with GST, shipping details, and full or partial payment support')
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerFilterTerm, setCustomerFilterTerm] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  const [saleDate, setSaleDate] = useState(() => formatLocalDateTimeInput(new Date()));
  const [paymentTerm, setPaymentTerm] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueDateManuallyEdited, setDueDateManuallyEdited] = useState(false);
  const [isInterState, setIsInterState] = useState(false);

  const [items, setItems] = useState([]);
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPageSize, setItemsPageSize] = useState(10);
  const [productSearch, setProductSearch] = useState('');
  const debouncedProductSearch = useDebouncedValue(productSearch);
  const [isProductSearchOpen, setIsProductSearchOpen] = useState(false);
  const [activeRowDropdown, setActiveRowDropdown] = useState(null);
  const [variantModalProduct, setVariantModalProduct] = useState(null);
  const [variantModalTargetRowKey, setVariantModalTargetRowKey] = useState('');
  const [unitPickerRowKey, setUnitPickerRowKey] = useState('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState(() => {
    try {
      const saved = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_VISIBLE_COLUMNS, ...JSON.parse(saved) };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_VISIBLE_COLUMNS;
  });
  const [isColumnsMenuOpen, setIsColumnsMenuOpen] = useState(false);

  // Discount & Shipping
  const [discountType, setDiscountType] = useState('flat'); // 'flat' | 'percentage'
  const [discountValue, setDiscountValue] = useState('');
  const [shippingCharges, setShippingCharges] = useState('');
  const [shippingStatus, setShippingStatus] = useState('');
  const [deliveredTo, setDeliveredTo] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingDetails, setShippingDetails] = useState('');
  const [notes, setNotes] = useState('');

  // Payment
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paidPaymentMode, setPaidPaymentMode] = useState('');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [paymentAccountNameFallback, setPaymentAccountNameFallback] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [paymentNote, setPaymentNote] = useState('');
  const [printFormat, setPrintFormat] = useState('a4');

  // UI & Modal states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showUdhaarValidation, setShowUdhaarValidation] = useState(false);
  const [toast, setToast] = useState(null);
  const [isNewCustomerModalOpen, setIsNewCustomerModalOpen] = useState(false);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [newCustForm, setNewCustForm] = useState({ name: '', phone: '', email: '', gstin: '', address: '', creditLimit: '' });
  const [createdCustomerFallback, setCreatedCustomerFallback] = useState(null);
  const [creditApprovalState, setCreditApprovalState] = useState(null);

  const productSearchContainerRef = useRef(null);
  const activeRowInputRef = useRef(null);
  const rowDropdownMenuRef = useRef(null);
  const customerDropdownRef = useRef(null);
  const columnsMenuRef = useRef(null);
  const mobileColumnsMenuRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(visibleColumns));
    } catch {
      // Ignore storage errors
    }
  }, [visibleColumns]);

  const toggleVisibleColumn = (key) => {
    setVisibleColumns(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Derive the auto due date during render instead of syncing it through an
  // effect, which would render once with the stale date and then again.
  const effectiveDueDate = dueDateManuallyEdited
    ? dueDate
    : (paymentTerm ? formatIsoDate(computeDueDate(saleDate, paymentTerm)) : '');

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (productSearchContainerRef.current && !productSearchContainerRef.current.contains(e.target)) {
        setIsProductSearchOpen(false);
      }
      const inRowInput = activeRowInputRef.current && activeRowInputRef.current.contains(e.target);
      const inRowMenu = rowDropdownMenuRef.current && rowDropdownMenuRef.current.contains(e.target);
      if (!inRowInput && !inRowMenu) {
        setActiveRowDropdown(null);
        activeRowInputRef.current = null;
      }
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target)) {
        setIsCustomerDropdownOpen(false);
        setCustomerFilterTerm('');
      }
      const inDesktopMenu = columnsMenuRef.current && columnsMenuRef.current.contains(e.target);
      const inMobileMenu = mobileColumnsMenuRef.current && mobileColumnsMenuRef.current.contains(e.target);
      if (!inDesktopMenu && !inMobileMenu) {
        setIsColumnsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeRowKey = activeRowDropdown?.rowKey || '';

  useEffect(() => {
    if (!activeRowKey) return undefined;
    const syncPosition = () => {
      const el = activeRowInputRef.current;
      if (!el || !document.body.contains(el)) {
        setActiveRowDropdown(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setActiveRowDropdown(null);
        return;
      }
      setActiveRowDropdown({ rowKey: activeRowKey, style: getAnchoredDropdownStyle(el) });
    };
    window.addEventListener('scroll', syncPosition, true);
    window.addEventListener('resize', syncPosition);
    return () => {
      window.removeEventListener('scroll', syncPosition, true);
      window.removeEventListener('resize', syncPosition);
    };
  }, [activeRowKey]);

  // Load editing Sale or fresh defaults
  useEffect(() => {
    if (editingSale) {
      const editCustId = isRegisteredCustomerId(editingSale.customer?.id) ? editingSale.customer.id : '';
      const editCustName = sanitizeCustomerName(editingSale.customer?.name);
      setSelectedCustomerId(editCustId);
      setCustomerName(editCustName);
      setCustomerFilterTerm('');
      setSaleDate(formatLocalDateTimeInput(editingSale.date || editingSale.createdAt));
      setPaymentTerm(editingSale.paymentTerm || '');
      setDueDate(
        editingSale.dueDate
          ? formatIsoDate(editingSale.dueDate)
          : (editingSale.paymentTerm
              ? formatIsoDate(computeDueDate(editingSale.date || editingSale.createdAt, editingSale.paymentTerm))
              : '')
      );
      setDueDateManuallyEdited(Boolean(editingSale.dueDate));
      setIsInterState(Boolean(editingSale.igst > 0));
      setDiscountType(editingSale.discountType || 'flat');
      setDiscountValue(editingSale.discountValue > 0 ? String(editingSale.discountValue) : (editingSale.discount > 0 ? String(editingSale.discount) : ''));
      setShippingCharges(editingSale.shippingCharges > 0 ? String(editingSale.shippingCharges) : '');
      setShippingStatus(editingSale.shippingStatus || '');
      setDeliveredTo(editingSale.deliveredTo || '');
      setShippingAddress(editingSale.shippingAddress || '');
      setShippingDetails(editingSale.shippingDetails || '');
      setNotes(editingSale.notes || '');
      setPaymentMode(editingSale.paymentMode || 'Cash');
      const firstPayMethod = editingSale.payments?.[0]?.method || '';
      setPaidPaymentMode(
        firstPayMethod && !['udhaar', 'credit'].includes(String(firstPayMethod).toLowerCase())
          ? firstPayMethod
          : ''
      );
      setPaymentAccountId(String(editingSale.payments?.[0]?.accountId || ''));
      setPaymentAccountNameFallback(String(editingSale.payments?.[0]?.accountName || ''));
      setPaidAmount(editingSale.paidAmount !== undefined ? String(editingSale.paidAmount) : String(editingSale.grandTotal || 0));
      setPaidManuallyEdited(true);
      setPaymentNote(editingSale.payments?.[0]?.note || '');
      setShowUdhaarValidation(false);
      setPrintFormat(editingSale.printFormat === 'thermal' ? 'thermal' : 'a4');

      setItems((editingSale.items || []).map((it, idx) => mapStoredItemToRow(it, idx, products)));
    } else {
      setSelectedCustomerId('');
      setCustomerName('');
      setCustomerFilterTerm('');
      setSaleDate(formatLocalDateTimeInput(new Date()));
      setPaymentTerm('');
      setDueDate('');
      setDueDateManuallyEdited(false);
      setIsInterState(false);
      setItems([]);
      setDiscountType('flat');
      setDiscountValue('');
      setShippingCharges('');
      setShippingStatus('');
      setDeliveredTo('');
      setShippingAddress('');
      setShippingDetails('');
      setNotes('');
      setPaymentMode('Cash');
      setPaidPaymentMode('');
      setPaymentAccountId('');
      setPaymentAccountNameFallback('');
      setPaidAmount('');
      setPaidManuallyEdited(false);
      setPaymentNote('');
      setShowUdhaarValidation(false);
      setPrintFormat('a4');
    }
  }, [editingSale]);

  const selectedCustomerObj = useMemo(() => {
    if (!isRegisteredCustomerId(selectedCustomerId)) return null;
    return (
      customers.find(c => String(c.id || c._id) === String(selectedCustomerId)) ||
      (createdCustomerFallback && String(createdCustomerFallback.id || createdCustomerFallback._id) === String(selectedCustomerId)
        ? createdCustomerFallback
        : null) ||
      (editingSale?.customer && String(editingSale.customer.id) === String(selectedCustomerId)
        ? editingSale.customer
        : null)
    );
  }, [selectedCustomerId, customers, createdCustomerFallback, editingSale]);

  const trimmedCustomerInput = sanitizeCustomerName(customerName);
  const customTypedCustomerName =
    trimmedCustomerInput &&
    trimmedCustomerInput !== selectedCustomerObj?.name
      ? trimmedCustomerInput
      : '';

  const handleSelectCustomer = (custId, explicitCustomer = null) => {
    const cleanCustId = isRegisteredCustomerId(custId) ? custId : '';
    setSelectedCustomerId(cleanCustId);
    setIsCustomerDropdownOpen(false);
    setCustomerFilterTerm('');
    if (!cleanCustId) {
      setCustomerName('');
      return;
    }
    const cust =
      explicitCustomer ||
      customers.find(c => String(c.id || c._id) === String(custId)) ||
      (createdCustomerFallback && String(createdCustomerFallback.id || createdCustomerFallback._id) === String(custId)
        ? createdCustomerFallback
        : null);
    if (cust) {
      setCustomerName(cust.name || '');
      if (!shippingAddress && cust.address) setShippingAddress(cust.address);
      if (!deliveredTo && cust.name) setDeliveredTo(cust.name);
    }
  };

  const filteredCustomers = useMemo(() => {
    if (!customerFilterTerm.trim()) return customers;
    const term = customerFilterTerm.trim().toLowerCase();
    return customers.filter(c =>
      (c.name && c.name.toLowerCase().includes(term)) ||
      (c.phone && c.phone.toLowerCase().includes(term))
    );
  }, [customers, customerFilterTerm]);

  const filteredProducts = useMemo(
    () => filterProductsByQuery(products, debouncedProductSearch),
    [products, debouncedProductSearch]
  );

  const activeRowItem = useMemo(
    () => (activeRowDropdown?.rowKey ? items.find(r => r.rowKey === activeRowDropdown.rowKey && r.isCustom) || null : null),
    [activeRowDropdown, items]
  );

  const activeRowFilteredProducts = useMemo(
    () => (activeRowItem ? filterProductsByQuery(products, activeRowItem.name) : []),
    [products, activeRowItem]
  );

  const openRowDropdown = (rowKey, inputEl) => {
    setIsProductSearchOpen(false);
    activeRowInputRef.current = inputEl;
    setActiveRowDropdown({ rowKey, style: getAnchoredDropdownStyle(inputEl) });
  };

  const closeRowDropdown = () => {
    setActiveRowDropdown(null);
    activeRowInputRef.current = null;
  };

  const pagedLineItems = paginate(items, itemsPage, itemsPageSize);

  const addProductRow = (product, selectedVariant = null, scannedUnit = null, targetRowKey = '') => {
    const activeVariants = product.hasVariants && Array.isArray(product.variants)
      ? product.variants.filter(v => v.isActive !== false)
      : [];
    if (product.hasVariants && product.variants?.length > 0 && !selectedVariant) {
      if (activeVariants.length === 0) {
        showToast('error', t('All variants of this product are disabled.'));
        return;
      }
      closeRowDropdown();
      setVariantModalTargetRowKey(targetRowKey);
      setVariantModalProduct(product);
      return;
    }

    const prodId = product.id || product._id;
    const varId = selectedVariant ? selectedVariant.id : '';
    const rowKey = varId ? `${prodId}_${varId}` : `${prodId}`;
    const itemName = selectedVariant ? `${product.name} (${selectedVariant.title})` : product.name;
    const unitPrice = selectedVariant ? Number(selectedVariant.sellingPrice) : Number(product.sellingPrice);
    const origPrice = selectedVariant ? (Number(selectedVariant.originalPrice) || unitPrice) : (Number(product.originalPrice) || unitPrice);
    const baseCostPrice = selectedVariant
      ? (Number(selectedVariant.costPrice) || 0)
      : ((Number(product.wholesalePrice) > 0 ? Number(product.wholesalePrice) : Number(product.costPrice)) || 0);
    const isTrackedRow = isStockTrackedProduct(product) && (!selectedVariant || selectedVariant.trackQuantity !== false);
    const stock = isTrackedRow ? (selectedVariant ? Number(selectedVariant.stock) : Number(product.stock)) : null;
    const isInc = product.isTaxInclusive !== undefined
      ? Boolean(product.isTaxInclusive)
      : (product.taxType !== undefined ? product.taxType === 'inclusive' : true);
    const tType = normalizeTrackingType(product.trackingType || 'none');
    const isTracked = tType !== 'none';

    const scannedId = scannedUnit ? String(scannedUnit.id || scannedUnit._id || '') : '';
    const scannedSnapshot = scannedUnit
      ? {
          unitId: scannedId,
          serialNumber: scannedUnit.serialNumber || '',
          imei2: scannedUnit.imei2 || '',
          srNo: scannedUnit.srNo || '',
          condition: scannedUnit.condition || 'new',
          grade: scannedUnit.grade || '',
          warrantyMonths: Number(scannedUnit.warrantyMonths) || 0,
          costPrice: Number(scannedUnit.totalCost || scannedUnit.purchaseCost || 0)
        }
      : null;

    let duplicateScanWarning = false;
    setItems(prev => {
      const existingIdx = prev.findIndex(r => r.rowKey === rowKey);
      const targetIdx = targetRowKey ? prev.findIndex(r => r.rowKey === targetRowKey) : -1;
      const targetRow = targetIdx > -1 ? prev[targetIdx] : null;
      const initCost = scannedSnapshot && scannedSnapshot.costPrice > 0 ? scannedSnapshot.costPrice : baseCostPrice;
      const preservedQty = targetRow && !isTracked ? Math.max(1, Number(targetRow.quantity) || 1) : 1;
      const nextRow = {
        rowKey,
        id: prodId,
        variantId: varId,
        variantTitle: selectedVariant ? selectedVariant.title : '',
        name: itemName,
        category: product.category || '',
        itemCode: selectedVariant
          ? (selectedVariant.sku || selectedVariant.barcode || product.sku || product.barcode || '')
          : (product.sku || product.barcode || ''),
        hsnCode: product.hsnCode || '',
        description: product.description || '',
        quantity: preservedQty,
        price: unitPrice,
        originalPrice: origPrice,
        costPrice: initCost,
        discount: targetRow ? (Number(targetRow.discount) || 0) : 0,
        gstRate: Number(product.gstRate) || 0,
        isTaxInclusive: isInc,
        stock,
        unit: product.unit || 'pcs',
        trackingType: tType,
        unitIds: scannedId ? [scannedId] : [],
        unitSnapshots: scannedSnapshot ? [scannedSnapshot] : []
      };

      if (existingIdx > -1) {
        const updated = [...prev];
        const cur = updated[existingIdx];
        if (scannedId) {
          const prevIds = Array.isArray(cur.unitIds) ? cur.unitIds : [];
          if (prevIds.includes(scannedId)) {
            duplicateScanWarning = true;
            return prev;
          }
          const nextIds = [...prevIds, scannedId];
          const nextSnaps = [...(Array.isArray(cur.unitSnapshots) ? cur.unitSnapshots : []), scannedSnapshot];
          const avgCost = Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100;
          updated[existingIdx] = {
            ...cur,
            trackingType: tType,
            unitIds: nextIds,
            unitSnapshots: nextSnaps,
            quantity: nextIds.length,
            costPrice: avgCost > 0 ? avgCost : cur.costPrice
          };
        } else {
          updated[existingIdx] = {
            ...cur,
            quantity: (Number(cur.quantity) || 0) + preservedQty
          };
        }
        return targetIdx > -1 && existingIdx !== targetIdx
          ? updated.filter((_, i) => i !== targetIdx)
          : updated;
      }

      if (targetIdx > -1) {
        const updated = [...prev];
        updated[targetIdx] = nextRow;
        return updated;
      }

      return [...prev, nextRow];
    });

    if (duplicateScanWarning) {
      showToast('error', t('Unit {{code}} is already in this bill.', { code: scannedUnit.serialNumber }));
    } else if (isTracked && !scannedUnit) {
      setUnitPickerRowKey(rowKey);
    }

    setVariantModalProduct(null);
    setVariantModalTargetRowKey('');
    setProductSearch('');
    setIsProductSearchOpen(false);
    setActiveRowDropdown(null);
    activeRowInputRef.current = null;
  };

  const addCustomRow = () => {
    const key = `custom_${Date.now()}`;
    setItems(prev => [...prev, {
      rowKey: key,
      id: '',
      variantId: '',
      variantTitle: '',
      name: '',
      category: '',
      itemCode: '',
      hsnCode: '',
      description: '',
      quantity: 1,
      price: 0,
      originalPrice: 0,
      costPrice: 0,
      discount: 0,
      gstRate: 0,
      isTaxInclusive: true,
      stock: null,
      unit: 'pcs',
      isCustom: true
    }]);
  };

  const lookupAndAddTrackedUnit = async (rawCode) => {
    const cleaned = (rawCode || '').trim();
    if (!cleaned) return false;
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.get(
        `/api/inventory-units?search=${encodeURIComponent(cleaned)}&status=in_stock&limit=10`,
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (!res.ok || !data.success || !Array.isArray(data.units) || data.units.length === 0) {
        return false;
      }
      const lower = cleaned.toLowerCase();
      const matchedUnit = data.units.find(
        (u) =>
          String(u.serialNumber || '').toLowerCase() === lower ||
          String(u.imei2 || '').toLowerCase() === lower ||
          String(u.srNo || '').toLowerCase() === lower
      ) || (data.units.length === 1 ? data.units[0] : null);
      if (!matchedUnit) return false;
      const prod = products.find((p) => String(p.id || p._id) === String(matchedUnit.productId));
      if (!prod) return false;
      const matchedVar = prod.hasVariants && Array.isArray(prod.variants)
        ? prod.variants.find((v) => String(v.id) === String(matchedUnit.variantId || '')) || null
        : null;
      addProductRow(prod, matchedVar, matchedUnit);
      return true;
    } catch {
      return false;
    }
  };

  const handleBarcodeScan = async (scannedCode) => {
    const clean = (scannedCode || '').trim().toLowerCase();
    if (!clean) return;

    for (const p of products) {
      if (p.hasVariants && Array.isArray(p.variants)) {
        const matchedVar = p.variants.find(v =>
          v.isActive !== false && (
            (v.barcode && v.barcode.toLowerCase() === clean) ||
            (v.sku && v.sku.toLowerCase() === clean)
          )
        );
        if (matchedVar) {
          addProductRow(p, matchedVar);
          return;
        }
      }
      if ((p.barcode && p.barcode.toLowerCase() === clean) || (p.sku && p.sku.toLowerCase() === clean)) {
        addProductRow(p);
        return;
      }
    }
    const foundUnit = await lookupAndAddTrackedUnit(scannedCode);
    if (foundUnit) return;
    showToast('error', t('No product or in-stock IMEI/Serial matching "{{code}}"', { code: scannedCode }));
  };

  const updateRowField = (rowKey, field, val) => {
    setItems(prev => prev.map(row => row.rowKey === rowKey ? { ...row, [field]: val } : row));
  };

  const removeRow = (rowKey) => {
    if (activeRowDropdown?.rowKey === rowKey) {
      closeRowDropdown();
    }
    setItems(prev => prev.filter(r => r.rowKey !== rowKey));
  };

  const handleRowNameKeyDown = (e, row) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      closeRowDropdown();
    } else if (e.key === 'Enter' && row.name.trim()) {
      e.preventDefault();
      const term = row.name.trim().toLowerCase();
      const exactMatch = products.find(p =>
        (p.barcode && p.barcode.toLowerCase() === term) ||
        (p.sku && p.sku.toLowerCase() === term)
      );
      if (exactMatch) {
        addProductRow(exactMatch, null, null, row.rowKey);
        return;
      }
      const rowMatches = filterProductsByQuery(products, row.name);
      if (activeRowDropdown?.rowKey === row.rowKey && rowMatches.length > 0) {
        addProductRow(rowMatches[0], null, null, row.rowKey);
      } else {
        closeRowDropdown();
      }
    }
  };

  const renderCustomRowProductInput = (row, placeholderText, className) => (
    <input
      type="text"
      value={row.name}
      onFocus={(e) => openRowDropdown(row.rowKey, e.currentTarget)}
      onChange={(e) => {
        updateRowField(row.rowKey, 'name', e.target.value);
        openRowDropdown(row.rowKey, e.currentTarget);
      }}
      onKeyDown={(e) => handleRowNameKeyDown(e, row)}
      placeholder={placeholderText}
      className={className}
    />
  );

  const renderProductDropdownContent = (matchingProducts, targetRowKey = '') => (
    <VirtualizedList
      items={matchingProducts}
      estimateSize={88}
      getItemKey={(p) => p.id || p._id}
      ariaLabel={t('Products')}
      maxHeight="18rem"
      empty={
        <div className="p-4 text-center text-xs text-gray-400">
          {t('No matching products in inventory.')}
        </div>
      }
      renderItem={(p) => {
        const pType = normalizeProductType(p.productType);
        const isTracked = isStockTrackedProduct(p);
        return (
        <div className="p-2.5 hover:bg-gray-50 transition-colors border-b border-gray-100">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => addProductRow(p, null, null, targetRowKey)}
              className="flex-1 text-left cursor-pointer flex items-center gap-2.5 min-w-0"
            >
              {p.photoUrl ? (
                <img
                  src={p.photoUrl}
                  alt={p.name}
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-lg object-cover border border-gray-200 shrink-0"
                  loading="lazy"
                  decoding="async"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-gray-900">{p.name}</span>
                  {pType !== 'physical' && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200">
                      {t(getProductTypeShortLabel(pType))}
                    </span>
                  )}
                  {p.hasVariants && p.variants?.filter(v => v.isActive !== false).length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium border border-indigo-200">
                      {t('{{count}} Variants', { count: p.variants.filter(v => v.isActive !== false).length })}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-gray-500 font-mono flex flex-wrap gap-2 mt-0.5">
                  {p.sku && <span>{t('SKU')}: {p.sku}</span>}
                  {p.barcode && <span>{t('Bar')}: {p.barcode}</span>}
                  {isTracked ? (
                    <span>{t('Stock')}: {p.stock} {t(p.unit || 'pcs')}</span>
                  ) : (
                    <span className="text-emerald-700 font-sans font-medium">
                      {pType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                    </span>
                  )}
                </div>
              </div>
            </button>
            <div className="text-right shrink-0">
              <span className="text-xs font-mono font-bold text-gray-900">₹{p.sellingPrice}</span>
              <span className="block text-[10px] text-gray-400">{t('GST')} {p.gstRate || 0}%</span>
            </div>
          </div>

          {p.hasVariants && p.variants?.filter(v => v.isActive !== false).length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2 pl-1">
              {p.variants.filter(v => v.isActive !== false).map(v => {
                const vTracked = isTracked && v.trackQuantity !== false;
                return (
                <button
                  key={v.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addProductRow(p, v, null, targetRowKey)}
                  className="px-2 py-1 text-[10px] font-medium bg-white hover:bg-gray-900 hover:text-white border border-gray-200 rounded-md transition-colors cursor-pointer flex items-center gap-1"
                >
                  <span>{v.title}</span>
                  <span className="opacity-70 font-mono">
                    ₹{v.sellingPrice}{vTracked ? ` • ${t('Stock')}: ${v.stock ?? 0}` : ''}
                  </span>
                </button>
                );
              })}
            </div>
          )}
        </div>
        );
      }}
    />
  );

  // Financial Summary Calculations (matching backend computeSaleBreakdown)
  const summary = useMemo(() => {
    let grossAmount = 0;
    let rawTax = 0;
    let rawTaxable = 0;

    items.forEach(item => {
      const { lineTotal } = computeLineTotals(item);
      grossAmount += lineTotal;

      const gstRate = Math.max(0, Number(item.gstRate) || 0);
      const isInc = Boolean(item.isTaxInclusive);

      if (isInc && gstRate > 0) {
        const taxAmt = (lineTotal * gstRate) / (100 + gstRate);
        rawTax += taxAmt;
        rawTaxable += lineTotal - taxAmt;
      } else {
        const taxAmt = lineTotal * (gstRate / 100);
        rawTax += taxAmt;
        rawTaxable += lineTotal;
      }
    });

    const rawDiscVal = Math.max(0, Number(discountValue) || 0);
    const discountAmount = discountType === 'percentage'
      ? parseFloat(((grossAmount * Math.min(100, rawDiscVal)) / 100).toFixed(2))
      : Math.min(grossAmount, rawDiscVal);

    const taxableRatio = grossAmount > 0 && discountAmount > 0
      ? Math.max(0, (grossAmount - discountAmount) / grossAmount)
      : 1;

    const taxableValue = Math.max(0, parseFloat((rawTaxable * taxableRatio).toFixed(2)));
    const taxTotal = parseFloat((rawTax * taxableRatio).toFixed(2));
    const cgst = isInterState ? 0 : parseFloat((taxTotal / 2).toFixed(2));
    const sgst = isInterState ? 0 : parseFloat((taxTotal / 2).toFixed(2));
    const igst = isInterState ? taxTotal : 0;
    const shippingFee = Math.max(0, Number(shippingCharges) || 0);

    const grandTotal = Math.max(0, parseFloat((taxableValue + taxTotal + shippingFee).toFixed(2)));
    return {
      grossAmount,
      discountAmount,
      taxableValue,
      taxTotal,
      cgst,
      sgst,
      igst,
      shippingFee,
      grandTotal
    };
  }, [items, discountType, discountValue, isInterState, shippingCharges]);

  // Auto-paid amount is derived from the grand total unless the cashier typed
  // or picked a value, so cart changes do not need a state-sync effect.
  const displayedPaidAmount = paidManuallyEdited
    ? paidAmount
    : (paymentMode === 'Udhaar' ? '' : String(summary.grandTotal));

  const effectivePaidAmount = useMemo(() => {
    if (paymentMode !== 'Udhaar') return summary.grandTotal;
    if (displayedPaidAmount === '' || displayedPaidAmount === undefined) return 0;
    return Math.max(0, Math.min(summary.grandTotal, parseFloat(Number(displayedPaidAmount).toFixed(2)) || 0));
  }, [displayedPaidAmount, paymentMode, summary.grandTotal]);

  const dueAmount = Math.max(0, parseFloat((summary.grandTotal - effectivePaidAmount).toFixed(2)));
  const isUdhaarRequired = paymentMode === 'Udhaar';
  const paidTrimmed = String(displayedPaidAmount ?? '').trim();
  const paidNumeric = Number(displayedPaidAmount);
  const isPaidAmountMissing = paidTrimmed === '' || Number.isNaN(paidNumeric) || paidNumeric < 0;
  const isPaidAmountOverLimit = !isPaidAmountMissing && paidNumeric > summary.grandTotal;
  const isPaidPaymentModeMissing = isUdhaarRequired && !isPaidAmountMissing && paidNumeric > 0 && !String(paidPaymentMode || '').trim();
  const isCustomerInvalidForUdhaar = !customerName.trim() || !isRegisteredCustomerId(selectedCustomerId);
  const isPayTermInvalid = !String(paymentTerm || '').trim();
  const isDueDateInvalid = !String(effectiveDueDate || '').trim();
  const isPaymentNoteInvalid = !paymentNote.trim();

  const activeFinancialAccounts = useMemo(() => {
    const list = Array.isArray(financialAccounts) ? financialAccounts : [];
    return list
      .filter((acc) => String(acc?.status || 'ACTIVE').toUpperCase() === 'ACTIVE')
      .sort((a, b) => Number(Boolean(b?.isDefault)) - Number(Boolean(a?.isDefault)));
  }, [financialAccounts]);

  const upiAccountOptions = useMemo(
    () => activeFinancialAccounts.filter((acc) => String(acc?.accountType || '').toUpperCase() === 'UPI'),
    [activeFinancialAccounts]
  );

  const bankAccountOptions = useMemo(
    () => activeFinancialAccounts.filter((acc) => String(acc?.accountType || '').toUpperCase() === 'BANK'),
    [activeFinancialAccounts]
  );

  const activeChannelMode = paymentMode === 'Udhaar'
    ? (isUdhaarRequired && !isPaidAmountMissing && paidNumeric > 0 ? paidPaymentMode : '')
    : paymentMode;

  const requiredAccountType = PAYMENT_MODE_ACCOUNT_TYPE[activeChannelMode] || '';

  const channelAccounts = useMemo(() => {
    if (requiredAccountType === 'UPI') return upiAccountOptions;
    if (requiredAccountType === 'BANK') return bankAccountOptions;
    return [];
  }, [requiredAccountType, upiAccountOptions, bankAccountOptions]);

  useEffect(() => {
    if (!requiredAccountType) {
      if (paymentAccountId) setPaymentAccountId('');
      return;
    }
    if (channelAccounts.length === 0) return;
    if (paymentAccountId && channelAccounts.some((acc) => String(acc._id || acc.id) === String(paymentAccountId))) {
      return;
    }
    if (!paymentAccountId) {
      const defaultAcc = channelAccounts.find((acc) => acc.isDefault) || channelAccounts[0];
      const defaultId = String(defaultAcc?._id || defaultAcc?.id || '');
      if (defaultId) setPaymentAccountId(defaultId);
    }
  }, [requiredAccountType, channelAccounts, paymentAccountId]);

  const handlePaymentModeSelect = (mode) => {
    if (mode !== paymentMode) {
      setPaymentAccountId('');
      setPaymentAccountNameFallback('');
    }
    setPaymentMode(mode);
    setPaidPaymentMode('');
    setPaidManuallyEdited(false);
    setShowUdhaarValidation(false);
    if (mode === 'Udhaar') {
      setPaidAmount('');
    } else {
      setPaidAmount(String(summary.grandTotal));
      setPaymentNote('');
    }
  };

  const handlePaidPaymentModeSelect = (mode) => {
    if (mode !== paidPaymentMode) {
      setPaymentAccountId('');
      setPaymentAccountNameFallback('');
    }
    setPaidPaymentMode(mode);
  };

  // Inline Quick Customer Creation (optimistic with rollback)
  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    const cleanName = newCustForm.name.trim();
    const cleanPhone = newCustForm.phone.trim();
    if (!cleanName || !cleanPhone) return;

    const parsedLimit = Math.max(0, Number(newCustForm.creditLimit) || 0);
    const formSnapshot = { ...newCustForm, name: cleanName, phone: cleanPhone, creditLimit: parsedLimit };
    const tempId = createOptimisticId('cust');
    const tempCustomer = {
      id: tempId,
      _id: tempId,
      ...formSnapshot,
      balance: 0,
      _optimistic: true
    };

    setIsNewCustomerModalOpen(false);
    setNewCustForm({ name: '', phone: '', email: '', gstin: '', address: '', creditLimit: '' });
    setCreatedCustomerFallback(tempCustomer);
    handleSelectCustomer(tempId, tempCustomer);

    const authToken = token || localStorage.getItem('ezo_token');
    runOptimisticDomain({
      actions: {
        type: 'create',
        domain: 'customers',
        tempItem: tempCustomer,
        resolveServerItem: (d) => d?.customer
      },
      scope: 'customers',
      errorMessage: t('Could not create customer'),
      request: async () => {
        const res = await apiClient.post('/api/customers', formSnapshot, {
          silent: true,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        });
        return { res, data: getApiData(res) };
      },
      onCommit: (data) => {
        if (data?.customer) {
          setCreatedCustomerFallback((prev) => (getEntityId(prev) === tempId ? data.customer : prev));
          setSelectedCustomerId((prev) => (prev === tempId ? getEntityId(data.customer) : prev));
          handleSelectCustomer(getEntityId(data.customer), data.customer);
        }
      },
      onRollback: () => {
        setCreatedCustomerFallback((prev) => (getEntityId(prev) === tempId ? null : prev));
        setSelectedCustomerId((prev) => {
          if (prev === tempId) {
            handleSelectCustomer('');
            return '';
          }
          return prev;
        });
      }
    });
  };

  // Submit Sale (optimistic with rollback)
  const submitSaleWithCheck = async ({
    invoicePayload,
    shouldPrint,
    isEditingFinalSale,
    invId,
    authHeaders,
    optimisticInvoice,
    cleanItems,
    customerPayload,
    dueAmount
  }) => {
    const usesCreditCheck = dueAmount > 0 && isRegisteredCustomerId(customerPayload?.id);
    if (usesCreditCheck) {
      setIsSubmitting(true);
      try {
        const url = isEditingFinalSale ? `/api/invoices/${invId}` : '/api/invoices';
        const res = isEditingFinalSale
          ? await apiClient.put(url, invoicePayload, { silent: true, headers: authHeaders })
          : await apiClient.post(url, invoicePayload, { silent: true, headers: authHeaders });
        const data = getApiData(res);
        if (res.status === 409 && data?.code === 'CREDIT_LIMIT_EXCEEDED') {
          setCreditApprovalState({
            evaluation: data,
            pending: {
              invoicePayload,
              shouldPrint,
              isEditingFinalSale,
              invId,
              authHeaders,
              optimisticInvoice,
              cleanItems,
              customerPayload,
              dueAmount
            }
          });
          return;
        }
        if (!res.ok || !data?.success) {
          showToast('error', data?.message || (isEditingFinalSale ? t('Failed to update invoice') : t('Failed to create invoice')));
          return;
        }
        onClearContext?.();
        if (shouldPrint && data?.invoice) {
          onOpenReceipt?.(data.invoice);
        }
        if (data?.invoice) {
          if (isEditingFinalSale) onInvoiceUpdated?.(data.invoice);
          else onInvoiceCreated?.(data.invoice);
        }
        onRefresh?.();
        onNavigateTab?.('all-sales');
      } catch (err) {
        showToast('error', err?.message || (isEditingFinalSale ? t('Failed to update invoice') : t('Failed to create invoice')));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    onClearContext?.();
    if (shouldPrint) onOpenReceipt?.(optimisticInvoice);
    onNavigateTab?.('all-sales');

    if (isEditingFinalSale) {
      runOptimisticDomain({
        actions: {
          type: 'update',
          domain: 'invoices',
          targetId: invId,
          patch: optimisticInvoice,
          resolveServerItem: (d) => d?.invoice
        },
        scope: 'sales',
        errorMessage: t('Failed to update invoice'),
        request: async () => {
          const res = await apiClient.put(`/api/invoices/${invId}`, invoicePayload, {
            silent: true,
            headers: authHeaders
          });
          return { res, data: getApiData(res) };
        },
        onCommit: (data) => {
          if (shouldPrint && data?.invoice) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === invId ? data.invoice : prev));
          }
        },
        onRollback: () => {
          if (shouldPrint) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === invId ? null : prev));
          }
        }
      });
    } else {
      const actions = [
        {
          type: 'create',
          domain: 'invoices',
          tempItem: optimisticInvoice,
          resolveServerItem: (d) => d?.invoice
        },
        {
          type: 'stockDelta',
          domain: 'products',
          items: cleanItems,
          direction: -1
        }
      ];

      runOptimisticDomain({
        actions,
        scope: 'sales',
        errorMessage: t('Failed to create invoice'),
        request: async () => {
          const res = await apiClient.post('/api/invoices', invoicePayload, {
            silent: true,
            headers: authHeaders
          });
          return { res, data: getApiData(res) };
        },
        onCommit: (data) => {
          if (shouldPrint && data?.invoice) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === invId ? data.invoice : prev));
          }
        },
        onRollback: () => {
          if (shouldPrint) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === invId ? null : prev));
          }
        }
      });
    }
  };

  // Submit Sale (pre-checks Khata Credit Limit, optimistic for Cash/paid)
  const handleSubmit = async (shouldPrint = false) => {
    if (items.length === 0) {
      showToast('error', t('Please add at least one product or custom item.'));
      return;
    }

    const emptyName = items.some(it => !it.name || !it.name.trim());
    if (emptyName) {
      showToast('error', t('Every item row must have a valid item name.'));
      return;
    }

    const missingUnitRow = items.find((it) => {
      const tType = normalizeTrackingType(it.trackingType || 'none');
      if (tType === 'none') return false;
      const selectedLen = Array.isArray(it.unitIds) ? it.unitIds.length : 0;
      return selectedLen !== Number(it.quantity || 0);
    });
    if (missingUnitRow) {
      const label = missingUnitRow.trackingType === 'imei'
        ? t('IMEI')
        : (missingUnitRow.trackingType === 'dual_serial' ? t('AC unit serial') : t('Serial number'));
      showToast('error', t('Select {{qty}} {{label}}(s) for "{{name}}".', { qty: missingUnitRow.quantity, label, name: missingUnitRow.name }));
      setUnitPickerRowKey(missingUnitRow.rowKey);
      return;
    }

    if (paymentMode === 'Udhaar') {
      const missingFields = [];
      if (!customerName.trim()) missingFields.push(t('Customer Name'));
      if (isPayTermInvalid) missingFields.push(t('Pay Term'));
      if (isDueDateInvalid) missingFields.push(t('Due Date'));
      if (isPaidAmountMissing) missingFields.push(t('Paid Amount (₹)'));
      if (isPaidPaymentModeMissing) missingFields.push(t('Payment Method'));
      if (isPaymentNoteInvalid) missingFields.push(t('Payment Ref / Note'));

      if (missingFields.length > 0) {
        setShowUdhaarValidation(true);
        showToast('error', t('For Udhaar, please fill: {{fields}}', { fields: missingFields.join(', ') }));
        return;
      }
      if (isPaidAmountOverLimit) {
        setShowUdhaarValidation(true);
        showToast('error', t('Paid Amount (₹) cannot exceed Total Payable.'));
        return;
      }
      if (!isRegisteredCustomerId(selectedCustomerId)) {
        setShowUdhaarValidation(true);
        showToast('error', t('Balance due / Udhaar requires selecting a registered Khata Customer. Please select or add a customer.'));
        return;
      }
    } else if (dueAmount > 0 && !isRegisteredCustomerId(selectedCustomerId)) {
      showToast('error', t('Balance due / Udhaar requires selecting a registered Khata Customer. Please select or add a customer.'));
      return;
    }

    setShowUdhaarValidation(false);

    const authToken = token || localStorage.getItem('ezo_token');
    const authHeaders = {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    };

    const customCustomerName = sanitizeCustomerName(customerName);
    const preserveCustomCustomer =
      !isRegisteredCustomerId(editingSale?.customer?.id) &&
      sanitizeCustomerName(editingSale?.customer?.name) === customCustomerName;
    const customerPayload = selectedCustomerObj
      ? {
          id: selectedCustomerObj.id || selectedCustomerObj._id,
          name: selectedCustomerObj.name,
          phone: selectedCustomerObj.phone || '',
          email: selectedCustomerObj.email || '',
          gstin: selectedCustomerObj.gstin || '',
          pan: selectedCustomerObj.pan || '',
          address: selectedCustomerObj.address || shippingAddress || ''
        }
      : {
          id: '',
          name: customCustomerName,
          phone: preserveCustomCustomer ? (editingSale?.customer?.phone || '') : '',
          email: preserveCustomCustomer ? (editingSale?.customer?.email || '') : '',
          gstin: preserveCustomCustomer ? (editingSale?.customer?.gstin || '') : '',
          pan: preserveCustomCustomer ? (editingSale?.customer?.pan || '') : '',
          address: (preserveCustomCustomer ? editingSale?.customer?.address : '') || shippingAddress || ''
        };

    const cleanItems = items.map(it => {
      const { qty, price, itemDiscount } = computeLineTotals(it);
      return {
        id: it.id || '',
        variantId: it.variantId || '',
        variantTitle: it.variantTitle || '',
        name: it.name.trim(),
        category: String(it.category || '').trim(),
        itemCode: String(it.itemCode || '').trim(),
        hsnCode: it.hsnCode || '',
        unit: it.unit || '',
        description: String(it.description || '').trim(),
        trackingType: normalizeTrackingType(it.trackingType || 'none'),
        unitIds: Array.isArray(it.unitIds) ? it.unitIds : [],
        unitSnapshots: Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [],
        quantity: qty || 1,
        price,
        originalPrice: Number(it.originalPrice) || price,
        costPrice: Number(it.costPrice) || 0,
        discount: itemDiscount,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: Boolean(it.isTaxInclusive)
      };
    });

    const commonPayload = {
      items: cleanItems,
      customer: customerPayload,
      date: saleDate,
      dueDate: effectiveDueDate || undefined,
      paymentTerm,
      isInterState,
      discount: summary.discountAmount,
      discountType,
      discountValue: Number(discountValue) || 0,
      shippingCharges: summary.shippingFee,
      shippingStatus,
      deliveredTo,
      shippingAddress,
      shippingDetails,
      notes
    };

    const resolvedSelectedAccount = requiredAccountType && effectivePaidAmount > 0
      ? channelAccounts.find((acc) => String(acc._id || acc.id) === String(paymentAccountId)) || null
      : null;
    const submittedPaymentAccountId = requiredAccountType && effectivePaidAmount > 0
      ? (resolvedSelectedAccount ? String(resolvedSelectedAccount._id || resolvedSelectedAccount.id || '') : (paymentAccountId || ''))
      : '';
    const submittedPaymentAccountName = requiredAccountType && effectivePaidAmount > 0
      ? (resolvedSelectedAccount
          ? (resolvedSelectedAccount.name || resolvedSelectedAccount.bankName || resolvedSelectedAccount.upiId || '')
          : (paymentAccountNameFallback || ''))
      : '';

    const invoicePayload = {
      ...commonPayload,
      paymentMode,
      paidPaymentMode: paymentMode === 'Udhaar' && effectivePaidAmount > 0 ? paidPaymentMode : '',
      paidAmount: effectivePaidAmount,
      paymentAccountId: submittedPaymentAccountId,
      paymentAccountName: submittedPaymentAccountName,
      paymentNote,
      source: editingSale?.source || 'add_sale',
      printFormat
    };

    const previewItems = cleanItems.map((it) => ({
      ...it,
      total: parseFloat(computeLineTotals(it).lineTotal.toFixed(2))
    }));
    const invId = isEditingFinalSale
      ? String(editingSale.id || editingSale._id || editingSale.invoiceNumber)
      : createOptimisticId('inv');

    const optimisticInvoice = {
      ...(isEditingFinalSale ? editingSale : {}),
      ...invoicePayload,
      id: invId,
      _id: invId,
      invoiceNumber: isEditingFinalSale ? editingSale.invoiceNumber : 'PENDING',
      items: previewItems,
      subTotal: summary.taxableValue,
      taxTotal: summary.taxTotal,
      cgst: summary.cgst,
      sgst: summary.sgst,
      igst: summary.igst,
      grandTotal: summary.grandTotal,
      dueAmount,
      payments: effectivePaidAmount > 0
        ? [{
            method: paymentMode === 'Udhaar' ? (paidPaymentMode || 'Cash') : paymentMode,
            amount: effectivePaidAmount,
            date: saleDate,
            note: paymentNote,
            ...(submittedPaymentAccountId ? { accountId: submittedPaymentAccountId, accountName: submittedPaymentAccountName } : {})
          }]
        : [],
      _optimistic: true
    };

    if (dueAmount > 0 && selectedCustomerObj) {
      const sameCustomerEdit =
        isEditingFinalSale &&
        isRegisteredCustomerId(editingSale?.customer?.id) &&
        String(editingSale.customer.id) === String(customerPayload.id);
      const priorDue = sameCustomerEdit &&
        ((editingSale?.dueAmount || 0) > 0 || editingSale?.paymentMode === 'Udhaar' || editingSale?.paymentMode === 'Credit')
        ? Number(editingSale?.dueAmount ?? editingSale?.grandTotal) || 0
        : 0;
      const evaluation = evaluateCustomerCreditLimit({
        customer: selectedCustomerObj,
        newDueAmount: dueAmount,
        previousInvoiceDueAmount: priorDue
      });
      if (evaluation.exceeded) {
        setCreditApprovalState({
          evaluation: {
            customerId: String(customerPayload.id),
            customerName: selectedCustomerObj.name || customerPayload.name || '',
            ...evaluation
          },
          pending: {
            invoicePayload,
            shouldPrint,
            isEditingFinalSale,
            invId,
            authHeaders,
            optimisticInvoice,
            cleanItems,
            customerPayload,
            dueAmount
          }
        });
        return;
      }
    }

    await submitSaleWithCheck({
      invoicePayload,
      shouldPrint,
      isEditingFinalSale,
      invId,
      authHeaders,
      optimisticInvoice,
      cleanItems,
      customerPayload,
      dueAmount
    });
  };

  return (
    <div className="flex flex-col gap-4 max-w-[1440px] mx-auto pb-8">
      {/* Toast Notification */}
      {toast && (
        <div className={`p-3 rounded-xl flex items-center justify-between text-xs font-medium border shadow-xs ${
          toast.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <LuCircleCheckBig className="w-[18px] h-[18px] text-emerald-600 shrink-0" /> : <LuTriangleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />}
            <span>{toast.message}</span>
          </div>
          <button onClick={() => setToast(null)} className="p-0.5 text-gray-400 hover:text-gray-600 cursor-pointer">
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* Section 1: Customer, Dates & Tax Type */}
      <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Customer Selector */}
        <div className="relative" ref={customerDropdownRef}>
          <label className="block text-[11px] font-medium text-gray-500 mb-1">
            {t('Customer')} {isUdhaarRequired && <span className="text-rose-500">*</span>}
          </label>
          <div className={`flex items-center gap-2 px-3 py-2 focus-within:bg-white border focus-within:border-gray-900 rounded-lg transition-colors ${
            isUdhaarRequired && showUdhaarValidation && isCustomerInvalidForUdhaar
              ? 'bg-rose-50/40 border-rose-400'
              : 'bg-gray-50/70 border-gray-200'
          }`}>
            <LuUser className="w-[18px] h-[18px] text-gray-400 shrink-0 pointer-events-none" />
            <input
              type="text"
              required={isUdhaarRequired}
              value={customerName}
              onFocus={() => {
                setCustomerFilterTerm('');
                setIsCustomerDropdownOpen(true);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setCustomerName(val);
                setCustomerFilterTerm(val);
                setIsCustomerDropdownOpen(true);
                if (isRegisteredCustomerId(selectedCustomerId) && val !== (selectedCustomerObj?.name || '')) {
                  setSelectedCustomerId('');
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || e.key === 'Enter') {
                  if (e.key === 'Enter') e.preventDefault();
                  setIsCustomerDropdownOpen(false);
                  setCustomerFilterTerm('');
                }
              }}
              placeholder={t('Customer Name')}
              className="w-full min-w-0 bg-transparent text-xs font-medium text-gray-900 placeholder:text-gray-400 focus:outline-hidden"
            />
            {selectedCustomerObj && Number(selectedCustomerObj.balance) > 0 && (
              <span className="text-[10px] font-mono font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 shrink-0">
                {t('Due')} ₹{selectedCustomerObj.balance}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setCustomerFilterTerm('');
                setIsCustomerDropdownOpen(prev => !prev);
              }}
              title={t('Customer')}
              className="text-gray-400 hover:text-gray-700 cursor-pointer shrink-0 flex items-center"
            >
              <LuChevronDown className={`w-4 h-4 transition-transform ${isCustomerDropdownOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {isCustomerDropdownOpen && (
            <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-40 p-2 space-y-1.5 max-h-72 overflow-hidden flex flex-col">
              <button
                type="button"
                onClick={() => {
                  setNewCustForm({
                    name: customTypedCustomerName,
                    phone: '',
                    email: '',
                    gstin: '',
                    address: '',
                    creditLimit: ''
                  });
                  setIsCustomerDropdownOpen(false);
                  setCustomerFilterTerm('');
                  setIsNewCustomerModalOpen(true);
                }}
                className="w-full text-left px-2.5 py-2 text-xs font-semibold rounded-lg bg-gray-900 hover:bg-gray-800 text-white flex items-center justify-between gap-2 cursor-pointer transition-colors shrink-0"
              >
                <span className="flex items-center gap-1.5">
                  <LuUserPlus className="w-[16px] h-[16px] shrink-0" />
                  <span>{t('Add New Customer')}</span>
                </span>
                {customTypedCustomerName && (
                  <span className="text-[10px] opacity-80 truncate max-w-[110px]">
                    “{customTypedCustomerName}”
                  </span>
                )}
              </button>
              <VirtualizedList
                items={filteredCustomers}
                estimateSize={48}
                getItemKey={(c) => c.id || c._id}
                ariaLabel={t('Customers')}
                maxHeight="13rem"
                empty={
                  <p className="px-2.5 py-2 text-[11px] text-gray-400 text-center">
                    {customerFilterTerm.trim()
                      ? t('No customer found matching "{{query}}"', { query: customerFilterTerm.trim() })
                      : t('No customers found')}
                  </p>
                }
                renderItem={(c) => (
                    <button
                      type="button"
                      onClick={() => handleSelectCustomer(c.id || c._id, c)}
                      className={`w-full text-left px-2.5 py-2 text-xs rounded-md hover:bg-gray-50 flex items-center justify-between cursor-pointer border-b border-gray-100 ${
                        String(selectedCustomerId) === String(c.id || c._id) ? 'bg-gray-100 font-semibold' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-gray-900 truncate">{c.name}</p>
                        <p className="text-[10px] font-mono text-gray-400">{c.phone}</p>
                      </div>
                      {(Number(c.balance) > 0 || Number(c.creditLimit) > 0) && (
                        <div className="text-right shrink-0">
                          {Number(c.balance) > 0 && (
                            <span className="block text-[10px] font-mono text-amber-700 font-semibold">
                              {t('Due')} ₹{c.balance}
                            </span>
                          )}
                          {Number(c.creditLimit) > 0 && (
                            <span className="block text-[9px] font-mono text-gray-500">
                              {t('Limit')}: ₹{c.creditLimit}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                )}
              />
            </div>
          )}
        </div>

        {/* Sale Date */}
        <div>
          <label className="block text-[11px] font-medium text-gray-500 mb-1">
            {t('Sale Date')} *
          </label>
          <div className="relative">
            <LuCalendar className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              type="datetime-local"
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
              className="w-full pl-8 pr-2.5 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
            />
          </div>
        </div>

        {/* Payment Term & Due Date */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-1">
              {t('Pay Term')} {isUdhaarRequired && <span className="text-rose-500">*</span>}
            </label>
            <select
              required={isUdhaarRequired}
              value={paymentTerm}
              onChange={(e) => {
                setPaymentTerm(e.target.value);
                setDueDateManuallyEdited(false);
              }}
              className={`w-full px-2.5 py-2 border rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900 ${
                isUdhaarRequired && showUdhaarValidation && isPayTermInvalid
                  ? 'bg-rose-50/40 border-rose-400'
                  : 'bg-gray-50/70 border-gray-200'
              }`}
            >
              <option value="">{t('-- Optional --')}</option>
              {PAYMENT_TERM_OPTIONS.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-1">
              {t('Due Date')} {isUdhaarRequired && <span className="text-rose-500">*</span>}
            </label>
            <input
              type="date"
              required={isUdhaarRequired}
              value={effectiveDueDate}
              onChange={(e) => {
                setDueDateManuallyEdited(true);
                setDueDate(e.target.value);
              }}
              className={`w-full px-2.5 py-2 border rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900 ${
                isUdhaarRequired && showUdhaarValidation && isDueDateInvalid
                  ? 'bg-rose-50/40 border-rose-400'
                  : 'bg-gray-50/70 border-gray-200'
              }`}
            />
          </div>
        </div>

        {/* Tax Region */}
        <div>
          <label className="block text-[11px] font-medium text-gray-500 mb-1">
            {t('Tax Supply Type')}
          </label>
          <select
            value={isInterState ? 'inter' : 'intra'}
            onChange={(e) => setIsInterState(e.target.value === 'inter')}
            className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
          >
            <option value="intra">{`${t('Intra-State (CGST + SGST)')} (${t('Inner State')})`}</option>
            <option value="inter">{`${t('Inter-State (IGST)')} (${t('Outer State')})`}</option>
          </select>
        </div>
      </div>

      {/* Section 2: Product Search & Editable Line Items Table */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-visible">
        {/* Search & Add Toolbar */}
        <div className="p-3.5 sm:p-4 border-b border-gray-100 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
          <div className="relative flex-1" ref={productSearchContainerRef}>
            <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={productSearch}
              onFocus={() => {
                setActiveRowDropdown(null);
                setIsProductSearchOpen(true);
              }}
              onChange={(e) => {
                setProductSearch(e.target.value);
                setIsProductSearchOpen(true);
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && productSearch.trim()) {
                  e.preventDefault();
                  const term = productSearch.trim().toLowerCase();
                  const exactMatch = products.find(p =>
                    (p.barcode && p.barcode.toLowerCase() === term) ||
                    (p.sku && p.sku.toLowerCase() === term)
                  );
                  if (exactMatch) {
                    addProductRow(exactMatch);
                    return;
                  }
                  const foundUnit = await lookupAndAddTrackedUnit(productSearch.trim());
                  if (foundUnit) return;
                  if (filteredProducts.length > 0) {
                    addProductRow(filteredProducts[0]);
                  }
                }
              }}
              placeholder={t('Search Product Name / SKU / Scan Barcode to add item...')}
              className="w-full pl-9 pr-14 xs:pr-24 py-2 bg-gray-50/80 border border-gray-200 rounded-lg text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:border-gray-900 focus:bg-white transition-colors"
            />
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded-md text-[11px] font-medium text-gray-700 flex items-center gap-1 cursor-pointer"
            >
              <LuCamera className="w-[18px] h-[18px] text-gray-500" />
              <span className="hidden xs:inline">{t('Scan')}</span>
            </button>

            {/* Instant Product Search Dropdown */}
            {isProductSearchOpen && (
              <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl z-40 overflow-hidden">
                {renderProductDropdownContent(filteredProducts)}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={addCustomRow}
            className="px-3 py-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
          >
            <LuPlus className="w-[18px] h-[18px] text-gray-500" />
            <span>{t('Custom Item')}</span>
          </button>
        </div>

        {/* Desktop & Tablet Table */}
        {(() => {
          const activeOptionalColCount = OPTIONAL_TABLE_COLUMNS.filter(c => visibleColumns[c.key]).length;
          const totalTableCols = 8 + activeOptionalColCount;
          const renderColumnsPopover = () => (
            <div className="bg-gray-100 border border-gray-200 rounded-lg shadow-xl p-1.5 w-48 space-y-0.5">
              {OPTIONAL_TABLE_COLUMNS.map((col) => (
                <label
                  key={col.key}
                  className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-md hover:bg-white text-xs text-gray-700 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(visibleColumns[col.key])}
                    onChange={() => toggleVisibleColumn(col.key)}
                    className="w-3.5 h-3.5 rounded border-gray-300 text-gray-900 accent-gray-900 cursor-pointer"
                  />
                  <span>{t(col.labelKey)}</span>
                </label>
              ))}
            </div>
          );
          const renderUnitSelect = (row, className) => (
            <select
              value={row.unit || 'pcs'}
              onChange={(e) => updateRowField(row.rowKey, 'unit', e.target.value)}
              className={className}
            >
              {row.unit && !SALE_UNIT_OPTIONS.includes(row.unit) && (
                <option value={row.unit}>{row.unit}</option>
              )}
              {SALE_UNIT_OPTIONS.map(unitOpt => (
                <option key={unitOpt} value={unitOpt}>{t(unitOpt)}</option>
              ))}
            </select>
          );

          return (
            <>
              <div className="hidden md:block relative" ref={columnsMenuRef}>
                {isColumnsMenuOpen && (
                  <div className="absolute right-2 top-10 z-50">
                    {renderColumnsPopover()}
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className={`w-full ${activeOptionalColCount > 0 ? 'min-w-[980px]' : 'min-w-[760px]'} text-left text-xs`}>
                    <thead className="bg-gray-50/80 border-b border-gray-200/80 text-gray-500 font-medium">
                      <tr>
                        <th className="py-2.5 px-3 w-10">#</th>
                        <th className="py-2.5 px-3">{t('Product / Item')}</th>
                        {visibleColumns.category && (
                          <th className="py-2.5 px-2.5 w-32">{t('Product Category')}</th>
                        )}
                        {visibleColumns.itemCode && (
                          <th className="py-2.5 px-2.5 w-28">{t('Product Code')}</th>
                        )}
                        {visibleColumns.hsnCode && (
                          <th className="py-2.5 px-2.5 w-28">{t('HSN/SAC Code')}</th>
                        )}
                        {visibleColumns.description && (
                          <th className="py-2.5 px-2.5 w-40">{t('Description')}</th>
                        )}
                        <th className="py-2.5 px-3 text-center w-32">{t('Quantity')}</th>
                        <th className="py-2.5 px-2.5 w-28">{t('Unit')}</th>
                        <th className="py-2.5 px-3 text-right w-28">{t('Unit Price (₹)')}</th>
                        {visibleColumns.discount && (
                          <th className="py-2.5 px-2.5 text-right w-24">{t('Discount')} (₹)</th>
                        )}
                        <th className="py-2.5 px-3 text-center w-36">{t('GST Rate & Mode')}</th>
                        <th className="py-2.5 px-3 text-right w-28">{t('Amount (₹)')}</th>
                        <th className="py-2.5 px-2 text-center w-12">
                          <button
                            type="button"
                            onClick={() => setIsColumnsMenuOpen(prev => !prev)}
                            title={t('More Columns')}
                            aria-label={t('More Columns')}
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-full border transition-colors cursor-pointer ${
                              isColumnsMenuOpen || activeOptionalColCount > 0
                                ? 'bg-gray-900 text-white border-gray-900'
                                : 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50'
                            }`}
                          >
                            <LuPlus className="w-3.5 h-3.5" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedLineItems.slice.length === 0 ? (
                        <tr>
                          <td colSpan={totalTableCols} className="py-10 text-center text-gray-400">
                            <LuLayers className="w-7 h-7 mx-auto mb-1.5 text-gray-300" />
                            <p className="text-xs font-medium text-gray-600">{t('No items added to this sale yet')}</p>
                            <p className="text-[11px] text-gray-400 mt-0.5">{t('Search products above, scan a barcode, or add a custom item.')}</p>
                          </td>
                        </tr>
                      ) : (
                        pagedLineItems.slice.map((row, idx) => {
                          const globalIdx = (pagedLineItems.safePage - 1) * itemsPageSize + idx + 1;
                          const { rawGross, itemDiscount, lineTotal } = computeLineTotals(row);
                          const lowStock = row.stock !== null && row.stock !== undefined && Number(row.quantity) > Number(row.stock);

                          return (
                            <tr key={row.rowKey} className="hover:bg-gray-50/50">
                              <td className="py-2.5 px-3 font-mono text-gray-400">{globalIdx}</td>
                              <td className="py-2.5 px-3">
                                {row.isCustom ? renderCustomRowProductInput(
                                  row,
                                  t('Enter item / service description...'),
                                  'w-full px-2.5 py-1.5 border border-gray-200 rounded-md text-xs font-medium text-gray-900 focus:outline-hidden focus:border-gray-900'
                                ) : (
                                  <div>
                                    <span className="font-semibold text-gray-900 block">{row.name}</span>
                                    <div className="flex items-center gap-2 text-[10px] font-mono text-gray-400 mt-0.5">
                                      {!visibleColumns.hsnCode && row.hsnCode && <span>{t('HSN')}: {row.hsnCode}</span>}
                                      {row.stock !== null && row.stock !== undefined && (
                                        <span className={lowStock ? 'text-amber-600 font-semibold' : ''}>
                                          {t('Avail')}: {row.stock} {t(row.unit)}
                                        </span>
                                      )}
                                    </div>
                                    {row.trackingType && row.trackingType !== 'none' && (
                                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setUnitPickerRowKey(row.rowKey)}
                                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border flex items-center gap-1 cursor-pointer ${
                                            (row.unitIds?.length || 0) === Number(row.quantity || 0)
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-amber-50 text-amber-800 border-amber-200'
                                          }`}
                                        >
                                          <LuSmartphone className="w-3 h-3" />
                                          <span>
                                            {row.trackingType === 'imei'
                                              ? t('Select IMEI ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 })
                                              : (row.trackingType === 'dual_serial'
                                                  ? t('Select AC Units ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 })
                                                  : t('Select Serial ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 }))}
                                          </span>
                                        </button>
                                        {row.unitSnapshots?.length > 0 && (
                                          <span className="text-[10px] font-mono text-gray-600 break-all">
                                            {formatUnitPrintLines(row.unitSnapshots, row.trackingType)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              {visibleColumns.category && (
                                <td className="py-2.5 px-2.5">
                                  <input
                                    type="text"
                                    value={row.category || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'category', e.target.value)}
                                    placeholder={t('Category')}
                                    className="w-28 px-2 py-1 border border-gray-200 rounded text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                </td>
                              )}
                              {visibleColumns.itemCode && (
                                <td className="py-2.5 px-2.5">
                                  <input
                                    type="text"
                                    value={row.itemCode || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'itemCode', e.target.value)}
                                    placeholder={t('Code')}
                                    className="w-24 px-2 py-1 border border-gray-200 rounded text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                </td>
                              )}
                              {visibleColumns.hsnCode && (
                                <td className="py-2.5 px-2.5">
                                  <input
                                    type="text"
                                    value={row.hsnCode || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'hsnCode', e.target.value)}
                                    placeholder={t('HSN')}
                                    className="w-24 px-2 py-1 border border-gray-200 rounded text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                </td>
                              )}
                              {visibleColumns.description && (
                                <td className="py-2.5 px-2.5">
                                  <input
                                    type="text"
                                    value={row.description || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'description', e.target.value)}
                                    placeholder={t('Description')}
                                    className="w-36 px-2 py-1 border border-gray-200 rounded text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                </td>
                              )}
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => updateRowField(row.rowKey, 'quantity', Math.max(1, (Number(row.quantity) || 1) - 1))}
                                    className="p-1 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 cursor-pointer"
                                  >
                                    <LuMinus className="w-[18px] h-[18px]" />
                                  </button>
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="any"
                                    value={row.quantity}
                                    onChange={(e) => updateRowField(row.rowKey, 'quantity', e.target.value)}
                                    className="w-14 text-center py-1 border border-gray-200 rounded text-xs font-mono font-semibold text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateRowField(row.rowKey, 'quantity', (Number(row.quantity) || 0) + 1)}
                                    className="p-1 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 cursor-pointer"
                                  >
                                    <LuPlus className="w-[18px] h-[18px]" />
                                  </button>
                                </div>
                              </td>
                              <td className="py-2.5 px-2.5">
                                {renderUnitSelect(
                                  row,
                                  'w-28 px-2 py-1 border border-gray-200 rounded text-xs bg-white text-gray-900 focus:outline-hidden focus:border-gray-900'
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.price}
                                  onChange={(e) => updateRowField(row.rowKey, 'price', e.target.value)}
                                  className="w-24 text-right px-2 py-1 border border-gray-200 rounded text-xs font-mono font-semibold text-gray-900 focus:outline-hidden focus:border-gray-900"
                                />
                              </td>
                              {visibleColumns.discount && (
                                <td className="py-2.5 px-2.5 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    max={rawGross || undefined}
                                    step="any"
                                    value={row.discount || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'discount', e.target.value)}
                                    placeholder="0"
                                    className="w-20 text-right px-2 py-1 border border-gray-200 rounded text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                                  />
                                </td>
                              )}
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-center gap-1">
                                  <select
                                    value={row.gstRate}
                                    onChange={(e) => updateRowField(row.rowKey, 'gstRate', Number(e.target.value))}
                                    className="px-1.5 py-1 border border-gray-200 rounded text-[11px] font-mono bg-white"
                                  >
                                    {[0, 5, 12, 18, 28].map(r => (
                                      <option key={r} value={r}>{r}%</option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => updateRowField(row.rowKey, 'isTaxInclusive', !row.isTaxInclusive)}
                                    className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                                      row.isTaxInclusive
                                        ? 'bg-gray-100 text-gray-700 border-gray-200'
                                        : 'bg-blue-50 text-blue-700 border-blue-200'
                                    }`}
                                    title={t('Toggle Tax Inclusive vs Exclusive')}
                                  >
                                    {row.isTaxInclusive ? t('Inc') : t('Exc')}
                                  </button>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-gray-900 tabular-nums">
                                <div>₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                {itemDiscount > 0 && (
                                  <div className="text-[10px] font-medium text-emerald-700">
                                    -₹{itemDiscount.toFixed(2)} {t('Discount')}
                                  </div>
                                )}
                                {Number(row.gstRate) > 0 && !row.isTaxInclusive && (
                                  <div className="text-[10px] font-medium text-blue-600">
                                    +{t('GST')} ₹{((lineTotal * Number(row.gstRate)) / 100).toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeRow(row.rowKey)}
                                  className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                >
                                  <LuTrash2 className="w-[18px] h-[18px]" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden">
                <div className="px-3 py-2 bg-gray-50/80 border-b border-gray-100 flex items-center justify-between relative" ref={mobileColumnsMenuRef}>
                  <span className="text-[11px] font-medium text-gray-500">
                    {t('Items')} ({items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsColumnsMenuOpen(prev => !prev)}
                    className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                      isColumnsMenuOpen || activeOptionalColCount > 0
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-700 border-gray-200'
                    }`}
                  >
                    <LuPlus className="w-3.5 h-3.5" />
                    <span>{t('Columns')}</span>
                  </button>
                  {isColumnsMenuOpen && (
                    <div className="absolute right-3 top-10 z-50">
                      {renderColumnsPopover()}
                    </div>
                  )}
                </div>
                <div className="divide-y divide-gray-100">
                  {pagedLineItems.slice.length === 0 ? (
                    <div className="py-8 text-center text-gray-400 p-4">
                      <LuLayers className="w-6 h-6 mx-auto mb-1 text-gray-300" />
                      <p className="text-xs font-medium text-gray-600">{t('No items added yet')}</p>
                    </div>
                  ) : (
                    pagedLineItems.slice.map((row, idx) => {
                      const globalIdx = (pagedLineItems.safePage - 1) * itemsPageSize + idx + 1;
                      const { rawGross, itemDiscount, lineTotal } = computeLineTotals(row);
                      const lowStock = row.stock !== null && row.stock !== undefined && Number(row.quantity) > Number(row.stock);
                      return (
                        <div key={row.rowKey} className="p-3 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              {row.isCustom ? renderCustomRowProductInput(
                                row,
                                t('Item / service description...'),
                                'w-full px-2.5 py-1.5 border border-gray-200 rounded-md text-xs font-medium'
                              ) : (
                                <div>
                                  <p className="text-xs font-semibold text-gray-900">
                                    <span className="font-mono text-gray-400 mr-1">#{globalIdx}</span>
                                    {row.name}
                                  </p>
                                  {(row.hsnCode || (row.stock !== null && row.stock !== undefined)) && (
                                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-gray-400 mt-0.5">
                                      {!visibleColumns.hsnCode && row.hsnCode && <span>{t('HSN')}: {row.hsnCode}</span>}
                                      {row.stock !== null && row.stock !== undefined && (
                                        <span className={lowStock ? 'text-amber-600 font-semibold' : ''}>
                                          {t('Avail')}: {row.stock} {t(row.unit)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  {row.trackingType && row.trackingType !== 'none' && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setUnitPickerRowKey(row.rowKey)}
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border flex items-center gap-1 cursor-pointer ${
                                          (row.unitIds?.length || 0) === Number(row.quantity || 0)
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                        }`}
                                      >
                                        <LuSmartphone className="w-3 h-3" />
                                        <span>
                                          {row.trackingType === 'imei'
                                            ? t('Select IMEI ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 })
                                            : (row.trackingType === 'dual_serial'
                                                ? t('Select AC Units ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 })
                                                : t('Select Serial ({{selected}}/{{qty}})', { selected: row.unitIds?.length || 0, qty: Number(row.quantity) || 0 }))}
                                        </span>
                                      </button>
                                      {row.unitSnapshots?.length > 0 && (
                                        <span className="text-[10px] font-mono text-gray-600 break-all">
                                          {formatUnitPrintLines(row.unitSnapshots, row.trackingType)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => removeRow(row.rowKey)}
                              className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer shrink-0"
                              title={t('Remove item')}
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </div>

                          {activeOptionalColCount > 0 && (
                            <div className="grid grid-cols-2 gap-2">
                              {visibleColumns.category && (
                                <div>
                                  <span className="text-[10px] text-gray-400 block mb-0.5">{t('Product Category')}</span>
                                  <input
                                    type="text"
                                    value={row.category || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'category', e.target.value)}
                                    placeholder={t('Category')}
                                    className="w-full px-2 py-1 border border-gray-200 rounded text-xs"
                                  />
                                </div>
                              )}
                              {visibleColumns.itemCode && (
                                <div>
                                  <span className="text-[10px] text-gray-400 block mb-0.5">{t('Product Code')}</span>
                                  <input
                                    type="text"
                                    value={row.itemCode || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'itemCode', e.target.value)}
                                    placeholder={t('Code')}
                                    className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono"
                                  />
                                </div>
                              )}
                              {visibleColumns.hsnCode && (
                                <div>
                                  <span className="text-[10px] text-gray-400 block mb-0.5">{t('HSN/SAC Code')}</span>
                                  <input
                                    type="text"
                                    value={row.hsnCode || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'hsnCode', e.target.value)}
                                    placeholder={t('HSN')}
                                    className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono"
                                  />
                                </div>
                              )}
                              {visibleColumns.discount && (
                                <div>
                                  <span className="text-[10px] text-gray-400 block mb-0.5">{t('Discount')} (₹)</span>
                                  <input
                                    type="number"
                                    min="0"
                                    max={rawGross || undefined}
                                    step="any"
                                    value={row.discount || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'discount', e.target.value)}
                                    placeholder="0"
                                    className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono"
                                  />
                                </div>
                              )}
                              {visibleColumns.description && (
                                <div className="col-span-2">
                                  <span className="text-[10px] text-gray-400 block mb-0.5">{t('Description')}</span>
                                  <input
                                    type="text"
                                    value={row.description || ''}
                                    onChange={(e) => updateRowField(row.rowKey, 'description', e.target.value)}
                                    placeholder={t('Description')}
                                    className="w-full px-2 py-1 border border-gray-200 rounded text-xs"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          <div className="grid grid-cols-2 xs:grid-cols-5 gap-2 items-end">
                            <div>
                              <span className="text-[10px] text-gray-400 block mb-0.5">{t('Qty')}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => updateRowField(row.rowKey, 'quantity', Math.max(1, (Number(row.quantity) || 1) - 1))}
                                  className="p-1.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 cursor-pointer shrink-0"
                                >
                                  <LuMinus className="w-[18px] h-[18px]" />
                                </button>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={row.quantity}
                                  onChange={(e) => updateRowField(row.rowKey, 'quantity', e.target.value)}
                                  className="w-full min-w-0 text-center px-1.5 py-1 border border-gray-200 rounded text-xs font-mono font-semibold"
                                />
                                <button
                                  type="button"
                                  onClick={() => updateRowField(row.rowKey, 'quantity', (Number(row.quantity) || 0) + 1)}
                                  className="p-1.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 cursor-pointer shrink-0"
                                >
                                  <LuPlus className="w-[18px] h-[18px]" />
                                </button>
                              </div>
                            </div>
                            <div>
                              <span className="text-[10px] text-gray-400 block mb-0.5">{t('Unit')}</span>
                              {renderUnitSelect(
                                row,
                                'w-full px-1.5 py-1 border border-gray-200 rounded text-xs bg-white'
                              )}
                            </div>
                            <div>
                              <span className="text-[10px] text-gray-400 block mb-0.5">{t('Price (₹)')}</span>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.price}
                                onChange={(e) => updateRowField(row.rowKey, 'price', e.target.value)}
                                className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono font-semibold"
                              />
                            </div>
                            <div>
                              <span className="text-[10px] text-gray-400 block mb-0.5">{t('GST')}</span>
                              <div className="flex items-center gap-1">
                                <select
                                  value={row.gstRate}
                                  onChange={(e) => updateRowField(row.rowKey, 'gstRate', Number(e.target.value))}
                                  className="flex-1 min-w-0 px-1.5 py-1 border border-gray-200 rounded text-[11px] font-mono bg-white"
                                >
                                  {[0, 5, 12, 18, 28].map(r => (
                                    <option key={r} value={r}>{r}%</option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => updateRowField(row.rowKey, 'isTaxInclusive', !row.isTaxInclusive)}
                                  className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer shrink-0 ${
                                    row.isTaxInclusive
                                      ? 'bg-gray-100 text-gray-700 border-gray-200'
                                      : 'bg-blue-50 text-blue-700 border-blue-200'
                                  }`}
                                >
                                  {row.isTaxInclusive ? t('Inc') : t('Exc')}
                                </button>
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-gray-400 block">{t('Amount')}</span>
                              <span className="text-xs font-mono font-bold text-gray-900 block">
                                ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                              {itemDiscount > 0 && (
                                <span className="text-[10px] font-medium text-emerald-700 block">
                                  -₹{itemDiscount.toFixed(2)} {t('Discount')}
                                </span>
                              )}
                              {Number(row.gstRate) > 0 && !row.isTaxInclusive && (
                                <span className="text-[10px] font-medium text-blue-600 block">
                                  +{t('GST')} ₹{((lineTotal * Number(row.gstRate)) / 100).toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          );
        })()}

        <Pagination
          currentPage={pagedLineItems.safePage}
          totalItems={items.length}
          pageSize={itemsPageSize}
          onPageChange={setItemsPage}
          onPageSizeChange={setItemsPageSize}
          label={t('line items')}
        />
      </div>

      {/* Section 3: Discount, Shipping & Payment Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Discount, Shipping & Notes */}
        <div className="lg:col-span-7 space-y-4">
          {/* Discount & Shipping */}
          <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
              <LuTruck className="w-[18px] h-[18px] text-gray-600" />
              {t('Discount & Shipping Details')}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Discount Type')}</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value)}
                  className="w-full px-2.5 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs"
                >
                  <option value="flat">{t('Fixed Amount (₹)')}</option>
                  <option value="percentage">{t('Percentage (%)')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">
                  {t('Discount Value')} {discountType === 'percentage' ? '(%)' : '(₹)'}
                </label>
                <div className="relative">
                  {discountType === 'percentage' ? (
                    <LuPercent className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  ) : (
                    <LuIndianRupee className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  )}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder="0"
                    className="w-full pl-8 pr-2.5 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs font-mono focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Shipping Charges (₹)')}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={shippingCharges}
                  onChange={(e) => setShippingCharges(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs font-mono focus:outline-hidden focus:border-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Shipping Status')}</label>
                <select
                  value={shippingStatus}
                  onChange={(e) => setShippingStatus(e.target.value)}
                  className="w-full px-2.5 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs"
                >
                  <option value="">{t('None / Counter Pickup')}</option>
                  <option value="Ordered">{t('Ordered')}</option>
                  <option value="Packed">{t('Packed')}</option>
                  <option value="Shipped">{t('Shipped')}</option>
                  <option value="Delivered">{t('Delivered')}</option>
                  <option value="Cancelled">{t('Cancelled')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Delivered To')}</label>
                <input
                  type="text"
                  value={deliveredTo}
                  onChange={(e) => setDeliveredTo(e.target.value)}
                  placeholder={t('Recipient name...')}
                  className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:border-gray-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Shipping Address')}</label>
                <textarea
                  rows="2"
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder={t('Full delivery address...')}
                  className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:border-gray-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Shipping Details / Courier')}</label>
                <textarea
                  rows="2"
                  value={shippingDetails}
                  onChange={(e) => setShippingDetails(e.target.value)}
                  placeholder={t('Courier name, AWB tracking, vehicle no...')}
                  className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:border-gray-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Sale Note / Invoice Remarks')}</label>
              <textarea
                rows="2"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('Additional payment notes, warranty terms, or delivery instructions...')}
                className="w-full px-3 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:border-gray-900"
              />
            </div>
          </div>
        </div>

        {/* Right: Payment & Totals */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
              <LuFileText className="w-[18px] h-[18px] text-gray-600" />
              {t('Bill Summary & Payment')}
            </h3>

            {/* Financial Breakdown */}
            <div className="bg-gray-50/80 rounded-xl p-3.5 border border-gray-200/70 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>{t('Items Gross')}</span>
                <span className="font-mono">₹{summary.grossAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              {summary.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>{t('Order Discount')} {discountType === 'percentage' ? `(${discountValue}%)` : ''}</span>
                  <span className="font-mono">-₹{summary.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-600">
                <span>{t('Taxable Value')}</span>
                <span className="font-mono">₹{summary.taxableValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              {isInterState ? (
                <div className="flex justify-between text-gray-600">
                  <span>{t('IGST')}</span>
                  <span className="font-mono">₹{summary.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              ) : (
                <div className="flex justify-between text-gray-600">
                  <span>{t('CGST + SGST')}</span>
                  <span className="font-mono">₹{summary.taxTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              {summary.shippingFee > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>{t('Shipping Charges')}</span>
                  <span className="font-mono">+₹{summary.shippingFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="border-t border-gray-200 pt-2 mt-1 flex justify-between items-baseline">
                <span className="font-semibold text-gray-900 text-sm">{t('Total Payable')}</span>
                <span className="font-mono font-bold text-xl text-gray-950">
                  ₹{summary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {/* Payment Section */}
            {(() => {
              const renderModeTiles = (modes, activeValue, onSelect, hasError = false) =>
                modes.map(pm => {
                  const Icon = pm.icon;
                  const active = activeValue === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => onSelect(pm.id)}
                      className={`py-2 px-1.5 rounded-lg text-[11px] font-medium border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        active
                          ? 'bg-gray-900 text-white border-gray-900 shadow-2xs'
                          : hasError
                            ? 'bg-rose-50/40 text-gray-700 border-rose-400 hover:bg-rose-50'
                            : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                      <span className="truncate">{pm.id === 'Bank Transfer' ? t('Bank') : pm.id}</span>
                    </button>
                  );
                });

              return (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-gray-500 mb-1.5">{t('Payment Mode')}</label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {renderModeTiles(PAYMENT_MODE_OPTIONS, paymentMode, handlePaymentModeSelect)}
                  </div>
                </div>

                {isUdhaarRequired && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-gray-500">
                          {t('Paid Amount (₹)')} <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => { setPaidManuallyEdited(true); setPaidAmount(String(summary.grandTotal)); }}
                            className="text-[10px] px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-medium cursor-pointer"
                          >
                            {t('Full')}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setPaidManuallyEdited(true); setPaidAmount(String((summary.grandTotal / 2).toFixed(2))); }}
                            className="text-[10px] px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-medium cursor-pointer"
                          >
                            50%
                          </button>
                          <button
                            type="button"
                            onClick={() => { setPaidManuallyEdited(true); setPaidAmount('0'); }}
                            className="text-[10px] px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-700 font-medium cursor-pointer"
                          >
                            ₹0
                          </button>
                        </div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max={summary.grandTotal}
                        step="any"
                        required
                        placeholder="0"
                        value={displayedPaidAmount}
                        onChange={(e) => {
                          setPaidManuallyEdited(true);
                          setPaidAmount(e.target.value);
                        }}
                        className={`w-full px-3 py-2 border rounded-lg text-xs font-mono font-bold text-gray-900 focus:outline-hidden focus:border-gray-900 ${
                          showUdhaarValidation && (isPaidAmountMissing || isPaidAmountOverLimit)
                            ? 'bg-rose-50/40 border-rose-400'
                            : 'bg-gray-50/70 border-gray-200'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-gray-500 mb-1">
                        {t('Payment Ref / Note')} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={paymentNote}
                        onChange={(e) => setPaymentNote(e.target.value)}
                        placeholder={t('UTR / Cheque / Ref...')}
                        className={`w-full px-3 py-2 border rounded-lg text-xs focus:outline-hidden focus:border-gray-900 ${
                          showUdhaarValidation && isPaymentNoteInvalid
                            ? 'bg-rose-50/40 border-rose-400'
                            : 'bg-gray-50/70 border-gray-200'
                        }`}
                      />
                    </div>
                  </div>
                )}

                {isUdhaarRequired && !isPaidAmountMissing && paidNumeric > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1.5">
                      {t('Payment Method')} <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {renderModeTiles(
                        PRIMARY_PAYMENT_MODES,
                        paidPaymentMode,
                        handlePaidPaymentModeSelect,
                        showUdhaarValidation && isPaidPaymentModeMissing
                      )}
                    </div>
                  </div>
                )}

                {requiredAccountType && (
                  <div>
                    <label className="block text-[11px] font-medium text-gray-500 mb-1">
                      {requiredAccountType === 'UPI'
                        ? t('UPI Account')
                        : activeChannelMode === 'Card'
                          ? t('Card Settlement Bank')
                          : t('Bank Account')}
                    </label>
                    <div className="relative">
                      <select
                        value={paymentAccountId}
                        onChange={(e) => {
                          setPaymentAccountId(e.target.value);
                          setPaymentAccountNameFallback('');
                        }}
                        className="w-full appearance-none pl-3 pr-8 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs font-medium text-gray-800 focus:outline-hidden focus:border-gray-900"
                      >
                        {channelAccounts.length === 0 ? (
                          paymentAccountId ? (
                            <option value={paymentAccountId}>
                              {paymentAccountNameFallback || t('Select account')}
                            </option>
                          ) : (
                            <option value="">
                              {requiredAccountType === 'UPI' ? t('Primary UPI') : t('Primary Bank')}
                            </option>
                          )
                        ) : (
                          <>
                            {paymentAccountId && !channelAccounts.some((acc) => String(acc._id || acc.id) === String(paymentAccountId)) && (
                              <option value={paymentAccountId}>
                                {paymentAccountNameFallback || t('Select account')}
                              </option>
                            )}
                            {channelAccounts.map((acc) => {
                              const accId = String(acc._id || acc.id || '');
                              return (
                                <option key={accId} value={accId}>
                                  {formatAccountOptionLabel(
                                    acc,
                                    requiredAccountType,
                                    requiredAccountType === 'UPI' ? t('Primary UPI') : t('Primary Bank')
                                  )}
                                </option>
                              );
                            })}
                          </>
                        )}
                      </select>
                      <LuChevronDown className="w-3.5 h-3.5 text-gray-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                )}

                {/* Live Due & Credit Limit Status */}
                <div className={`p-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-1.5 ${
                  dueAmount > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <span className="font-medium">
                    {dueAmount > 0
                      ? (!isRegisteredCustomerId(selectedCustomerId) ? t('Select Khata customer for Balance Due!') : t('Balance Due (Posts to Khata)'))
                      : t('Payment Status: Fully Paid')}
                  </span>
                  <span className="font-mono font-bold">
                    {t('Due')}: ₹{dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                {dueAmount > 0 && selectedCustomerObj && Number(selectedCustomerObj.creditLimit) > 0 && (() => {
                  const sameCustomerEdit =
                    isEditingFinalSale &&
                    isRegisteredCustomerId(editingSale?.customer?.id) &&
                    String(editingSale.customer.id) === String(selectedCustomerId);
                  const priorDue = sameCustomerEdit &&
                    ((editingSale?.dueAmount || 0) > 0 || editingSale?.paymentMode === 'Udhaar' || editingSale?.paymentMode === 'Credit')
                    ? Number(editingSale?.dueAmount ?? editingSale?.grandTotal) || 0
                    : 0;
                  const ev = evaluateCustomerCreditLimit({
                    customer: selectedCustomerObj,
                    newDueAmount: dueAmount,
                    previousInvoiceDueAmount: priorDue
                  });
                  return (
                    <div className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                      ev.exceeded
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-gray-50 border-gray-200 text-gray-700'
                    }`}>
                      <span className="font-medium">
                        {ev.exceeded
                          ? t('Limit ₹{{limit}} exceeded (Total: ₹{{projected}} — Admin required)', {
                              limit: ev.creditLimit,
                              projected: ev.projectedCredit
                            })
                          : t('Credit Limit: ₹{{limit}} (After bill: ₹{{projected}})', {
                              limit: ev.creditLimit,
                              projected: ev.projectedCredit
                            })}
                      </span>
                    </div>
                  );
                })()}
              </div>
              );
            })()}

            {/* Bill Format Preference & Submit Actions */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl">
              <span className="text-[11px] font-semibold text-gray-700">{t('Bill Print Format')}</span>
              <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setPrintFormat('a4')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    printFormat === 'a4' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {t('A4 Tax Invoice')}
                </button>
                <button
                  type="button"
                  onClick={() => setPrintFormat('thermal')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    printFormat === 'thermal' ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {t('Thermal 58/80mm')}
                </button>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmit(false)}
                  className="w-full py-2.5 px-4 bg-white hover:bg-gray-50 text-gray-900 border border-gray-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuSave className="w-[18px] h-[18px]" />}
                  <span>{isEditingFinalSale ? t('Update Sale') : t('Save Sale')}</span>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmit(true)}
                  className="w-full py-2.5 px-4 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-60"
                >
                  {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuPrinter className="w-[18px] h-[18px]" />}
                  <span>{isEditingFinalSale ? t('Update & Print') : t('Save & Print')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Row Product Search Dropdown */}
      {activeRowDropdown && activeRowItem && activeRowDropdown.style && (
        <div
          ref={rowDropdownMenuRef}
          style={activeRowDropdown.style}
          className="fixed z-50 bg-white border border-gray-200 rounded-xl shadow-xl overflow-y-auto divide-y divide-gray-100"
        >
          {renderProductDropdownContent(activeRowFilteredProducts, activeRowItem.rowKey)}
        </div>
      )}

      {/* Variant Selector Modal */}
      {variantModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-5 shadow-2xl space-y-4 my-auto max-h-[92dvh] flex flex-col">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">{variantModalProduct.name}</h3>
                <p className="text-xs text-gray-500">{t('Select variant option to add')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setVariantModalProduct(null);
                  setVariantModalTargetRowKey('');
                }}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {variantModalProduct.variants.filter(v => v.isActive !== false).map(v => {
                const vTracked = isStockTrackedProduct(variantModalProduct) && v.trackQuantity !== false;
                return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => addProductRow(variantModalProduct, v, null, variantModalTargetRowKey)}
                  className="w-full p-3 border border-gray-200 theme-card-interactive rounded-xl flex items-center justify-between text-left cursor-pointer transition-all group"
                >
                  <div>
                    <p className="text-xs font-semibold text-gray-900 theme-group-text transition-colors">{v.title}</p>
                    <p className="text-[11px] font-mono text-gray-400">
                      {vTracked ? `${t('Stock')}: ${v.stock ?? 0}` : t('No Stock Needed')}
                      {v.sku ? ` • ${t('SKU')}: ${v.sku}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-sm text-gray-900">₹{v.sellingPrice}</span>
                </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* New Customer Modal */}
      {isNewCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl my-auto max-h-[92dvh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 bg-gray-900 text-white flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <LuUserPlus className="w-[18px] h-[18px]" />
                {t('Quick Add Customer')}
              </h3>
              <button onClick={() => setIsNewCustomerModalOpen(false)} className="text-gray-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Customer Name *')}</label>
                <input
                  required
                  type="text"
                  value={newCustForm.name}
                  onChange={(e) => setNewCustForm({ ...newCustForm, name: e.target.value })}
                  placeholder={t('Full Name / Business')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Phone Number *')}</label>
                <input
                  required
                  type="tel"
                  value={newCustForm.phone}
                  onChange={(e) => setNewCustForm({ ...newCustForm, phone: e.target.value })}
                  placeholder={t('10-digit mobile')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Email (for Auto-Reminders)')}</label>
                <input
                  type="email"
                  value={newCustForm.email}
                  onChange={(e) => setNewCustForm({ ...newCustForm, email: e.target.value })}
                  placeholder={t('accounts@buyer.com')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('GSTIN (Optional)')}</label>
                <input
                  type="text"
                  value={newCustForm.gstin}
                  onChange={(e) => setNewCustForm({ ...newCustForm, gstin: e.target.value })}
                  placeholder={t('24ABCDE1234F1Z5')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs uppercase font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Address (Optional)')}</label>
                <textarea
                  rows="2"
                  value={newCustForm.address}
                  onChange={(e) => setNewCustForm({ ...newCustForm, address: e.target.value })}
                  placeholder={t('Billing / Delivery Address')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Credit Limit (₹) — 0 = No Limit')}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={newCustForm.creditLimit}
                  onChange={(e) => setNewCustForm({ ...newCustForm, creditLimit: e.target.value })}
                  placeholder="0"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs font-mono"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewCustomerModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingCustomer}
                  className="px-4 py-2 bg-gray-900 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isSavingCustomer && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{t('Save Customer')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sale Unit Picker Modal */}
      {(() => {
        const activeRow = items.find((it) => it.rowKey === unitPickerRowKey);
        if (!activeRow) return null;
        return (
          <SaleUnitPickerModal
            isOpen
            productId={activeRow.id}
            productName={activeRow.name}
            variantId={activeRow.variantId}
            variantTitle={activeRow.variantTitle}
            trackingType={activeRow.trackingType}
            requiredQty={activeRow.quantity}
            initialSelectedIds={activeRow.unitIds || []}
            initialUnitSnapshots={activeRow.unitSnapshots || []}
            token={token}
            onClose={() => setUnitPickerRowKey('')}
            onConfirm={({ unitIds, unitSnapshots, avgCostPrice, selectedCount }) => {
              setItems((prev) => prev.map((r) => (
                r.rowKey === activeRow.rowKey
                  ? {
                      ...r,
                      unitIds,
                      unitSnapshots,
                      quantity: selectedCount,
                      costPrice: avgCostPrice > 0 ? avgCostPrice : r.costPrice
                    }
                  : r
              )));
              setUnitPickerRowKey('');
            }}
          />
        );
      })()}

      {/* Barcode Scanner Modal */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            onScanSuccess={(code) => {
              setIsScannerOpen(false);
              handleBarcodeScan(code);
            }}
          />
        </Suspense>
      )}
      <CreditLimitApprovalModal
        isOpen={Boolean(creditApprovalState)}
        evaluation={creditApprovalState?.evaluation}
        userRole={userRole}
        token={token}
        onClose={() => setCreditApprovalState(null)}
        onApproved={async (approvalFields) => {
          const pending = creditApprovalState?.pending;
          if (!pending) return;
          const approvedPayload = {
            ...pending.invoicePayload,
            ...approvalFields
          };
          setCreditApprovalState(null);
          await submitSaleWithCheck({
            ...pending,
            invoicePayload: approvedPayload
          });
        }}
      />
    </div>
  );
}
