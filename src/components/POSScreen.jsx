import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuBarcode,
  LuSearch,
  LuPlus,
  LuMinus,
  LuTrash2,
  LuUser,
  LuCreditCard,
  LuQrCode,
  LuBanknote,
  LuClock,
  LuSparkles,
  LuShoppingBag,
  LuPercent,
  LuPackage,
  LuTag,
  LuCamera,
  LuLayers,
  LuX,
  LuCheck,
  LuBookOpen,
  LuPhone,
  LuMessageSquare,
  LuArrowUpRight,
  LuArrowDownLeft,
  LuChevronRight,
  LuChevronUp,
  LuPenLine,
  LuLoaderCircle,
  LuSmartphone
} from 'react-icons/lu';
const BarcodeScannerModal = lazy(() => import('./BarcodeScannerModal'));
import SaleUnitPickerModal from './SaleUnitPickerModal';
import Pagination, { paginate } from './Pagination';
import CreditLimitApprovalModal from './CreditLimitApprovalModal';
import {
  evaluateCustomerCreditLimit,
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import VariantStockChips from './common/VariantStockChips';
import { formatUnitPrintLines, normalizeTrackingType } from '../../shared/unitTracking';
import {
  PRODUCT_TYPE_OPTIONS,
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType
} from '../../shared/productTypes';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';
import { SkeletonLedgerEntries } from './common/Skeleton';
import useDebouncedValue from '../utils/useDebouncedValue';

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

export default function POSScreen({ 
  products, 
  customers, 
  settings, 
  userRole = '',
  onInvoiceCreated, 
  onInvoiceUpdated,
  onOpenReceipt,
  editingInvoice,
  onCancelEdit,
  token, 
  onNavigateTab, 
  onRefresh 
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebouncedValue(searchTerm);
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [trackingFilters, setTrackingFilters] = useState([]);
  const [cart, setCart] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [variantModalProduct, setVariantModalProduct] = useState(null);
  const [unitPickerCartKey, setUnitPickerCartKey] = useState('');
  const [mobileTab, setMobileTab] = useState('catalog'); // 'catalog' | 'bill'
  const [isSummaryHovered, setIsSummaryHovered] = useState(false);
  const [isDiscountFocused, setIsDiscountFocused] = useState(false);
  const [isSummaryPinned, setIsSummaryPinned] = useState(false);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogPageSize, setCatalogPageSize] = useState(10);
  const [customerListPage, setCustomerListPage] = useState(1);
  const [khataHistoryPage, setKhataHistoryPage] = useState(1);
  const searchInputRef = useRef(null);
  const loadedInvoiceIdRef = useRef(null);

  const showBillBreakdown = isSummaryHovered || isDiscountFocused || isSummaryPinned;

  useEffect(() => {
    if (cart.length === 0) {
      setIsSummaryHovered(false);
      setIsDiscountFocused(false);
      setIsSummaryPinned(false);
    }
  }, [cart.length]);

  useEffect(() => {
    setCatalogPage(1);
  }, [searchTerm, selectedCategories, inStockOnly, trackingFilters]);

  // Load editing invoice details into cart, customer, payment mode, and discount
  useEffect(() => {
    if (editingInvoice) {
      const currentInvoiceId = editingInvoice.id || editingInvoice._id || editingInvoice.invoiceNumber;
      if (loadedInvoiceIdRef.current !== currentInvoiceId) {
        loadedInvoiceIdRef.current = currentInvoiceId;

        // Populate cart items
        if (Array.isArray(editingInvoice.items) && editingInvoice.items.length > 0) {
          const loadedCart = editingInvoice.items.map(item => {
            const prod = products.find(p => String(p.id || p._id) === String(item.id));
            const variant = prod?.variants?.find(v => String(v.id) === String(item.variantId));
            const prodId = prod ? (prod.id || prod._id) : (item.id || item._id);
            const cartKey = item.variantId ? `${prodId}_${item.variantId}` : prodId;

            const sellingPrice = Number(item.price !== undefined ? item.price : item.sellingPrice) || 0;
            const originalPrice = Number(item.originalPrice) || sellingPrice;
            const stock = variant ? Number(variant.stock) : (prod ? Number(prod.stock) : 999);
            const trackQuantity = prod ? (isStockTrackedProduct(prod) && (variant ? variant.trackQuantity !== false : true)) : false;

            const isInc = item.isTaxInclusive !== undefined 
              ? Boolean(item.isTaxInclusive) 
              : (prod?.isTaxInclusive !== undefined 
                  ? Boolean(prod.isTaxInclusive) 
                  : (prod?.taxType !== undefined ? prod.taxType === 'inclusive' : true));

            return {
              id: prodId || item.id || '',
              cartKey,
              variantId: item.variantId || '',
              variantTitle: item.variantTitle || (variant ? variant.title : ''),
              name: item.name || prod?.name || 'Item',
              sellingPrice,
              originalPrice,
              costPrice: Number(item.costPrice) || 0,
              stock,
              trackQuantity,
              gstRate: Number(item.gstRate !== undefined ? item.gstRate : (prod?.gstRate || 0)),
              isTaxInclusive: isInc,
              hsnCode: item.hsnCode || prod?.hsnCode || '',
              unit: prod?.unit || 'pcs',
              quantity: Number(item.quantity) || 1,
              trackingType: normalizeTrackingType(item.trackingType || prod?.trackingType || 'none'),
              unitIds: Array.isArray(item.unitIds) ? item.unitIds.map(String) : [],
              unitSnapshots: Array.isArray(item.unitSnapshots) ? item.unitSnapshots : []
            };
          });
          setCart(loadedCart);
        } else {
          setCart([]);
        }

        // Set customer
        setSelectedCustomerId(isRegisteredCustomerId(editingInvoice.customer?.id) ? editingInvoice.customer.id : '');

        // Set payment mode
        setPaymentMode(editingInvoice.paymentMode || 'Cash');

        // Set discount
        setDiscount(Number(editingInvoice.discount) || 0);
      }
    } else {
      loadedInvoiceIdRef.current = null;
    }
  }, [editingInvoice, products]);

  // Khata Account Modal & State (Unified Khata management right inside POS)
  const [isKhataModalOpen, setIsKhataModalOpen] = useState(false);
  const [khataTab, setKhataTab] = useState('list'); // 'list' | 'create' | 'ledger'
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({
    name: '',
    phone: '',
    address: '',
    creditLimit: '',
    openingBalance: ''
  });
  const [creditApprovalState, setCreditApprovalState] = useState(null);

  const [khataCustomer, setKhataCustomer] = useState(null);
  const [khataHistory, setKhataHistory] = useState([]);
  const [loadingKhataHistory, setLoadingKhataHistory] = useState(false);
  const [deletingKhataEntryId, setDeletingKhataEntryId] = useState(null);
  const [createdCustomerFallback, setCreatedCustomerFallback] = useState(null);

  // Sync cart items' stock & tracking flags silently whenever products refresh
  useEffect(() => {
    if (!Array.isArray(products) || products.length === 0) return;
    setCart(prevCart => {
      if (!prevCart.length) return prevCart;
      let changed = false;
      const nextCart = prevCart.map(item => {
        const prod = products.find(p => String(p.id || p._id) === String(item.id));
        if (!prod) return item;
        const variant = item.variantId && Array.isArray(prod.variants)
          ? prod.variants.find(v => String(v.id) === String(item.variantId))
          : null;
        const latestStock = variant ? Number(variant.stock) : Number(prod.stock);
        const latestTrack = isStockTrackedProduct(prod) && (variant ? variant.trackQuantity !== false : true);
        if (item.stock !== latestStock || item.trackQuantity !== latestTrack) {
          changed = true;
          return { ...item, stock: latestStock, trackQuantity: latestTrack };
        }
        return item;
      });
      return changed ? nextCart : prevCart;
    });
  }, [products]);

  // Clear temporary newly-created customer fallback once main customers list contains them
  useEffect(() => {
    if (!createdCustomerFallback) return;
    const fbId = String(createdCustomerFallback.id || createdCustomerFallback._id || '');
    if (customers.some(c => String(c.id || c._id) === fbId)) {
      setCreatedCustomerFallback(null);
    }
  }, [customers, createdCustomerFallback]);

  // Keep open POS Khata passbook synced if customer balance updates in background
  useEffect(() => {
    if (!khataCustomer) return;
    const targetId = String(khataCustomer.id || khataCustomer._id || '');
    const latest = customers.find(c => String(c.id || c._id) === targetId);
    if (!latest) return;
    const prevBal = Number(khataCustomer.balance) || 0;
    const nextBal = Number(latest.balance) || 0;
    const prevDate = khataCustomer.lastTransactionDate || '';
    const nextDate = latest.lastTransactionDate || '';
    if (prevBal !== nextBal || prevDate !== nextDate) {
      setKhataCustomer(latest);
      if (isKhataModalOpen && khataTab === 'ledger') {
        fetchAllPages(`/api/customers/${targetId}/khata`, 'history', {
          headers: getAuthHeaders()
        })
          .then(({ ok, data }) => {
            if (ok && data.success) setKhataHistory(data.history || []);
          })
          .catch(() => {});
      }
    }
  }, [customers, isKhataModalOpen, khataTab]);

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    };
  };

  // Create new Khata Customer directly from POS (optimistic with rollback)
  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    const cleanName = newCustomerForm.name.trim();
    const cleanPhone = newCustomerForm.phone.trim();
    if (!cleanName || !cleanPhone) {
      alert(t('Please provide both Customer Name and Phone Number'));
      return;
    }

    const parsedLimit = Math.max(0, Number(newCustomerForm.creditLimit) || 0);
    const tempId = createOptimisticId('cust');
    const tempCustomer = {
      id: tempId,
      _id: tempId,
      name: cleanName,
      phone: cleanPhone,
      address: newCustomerForm.address?.trim() || '',
      creditLimit: parsedLimit,
      openingBalance: Number(newCustomerForm.openingBalance) || 0,
      balance: Number(newCustomerForm.openingBalance) || 0,
      _optimistic: true
    };

    setIsKhataModalOpen(false);
    setNewCustomerForm({ name: '', phone: '', address: '', creditLimit: '', openingBalance: '' });
    setCreatedCustomerFallback(tempCustomer);
    setSelectedCustomerId(tempId);

    runOptimisticDomain({
      actions: {
        type: 'create',
        domain: 'customers',
        tempItem: tempCustomer,
        resolveServerItem: (d) => d?.customer
      },
      scope: 'customers',
      errorMessage: t('Failed to create Khata account'),
      request: async () => {
        const res = await apiClient.post(
          '/api/customers',
          {
            name: cleanName,
            phone: cleanPhone,
            address: tempCustomer.address,
            creditLimit: parsedLimit,
            openingBalance: tempCustomer.openingBalance
          },
          { silent: true, headers: getAuthHeaders() }
        );
        return { res, data: getApiData(res) };
      },
      onCommit: (data) => {
        if (data?.customer) {
          const realId = getEntityId(data.customer);
          setCreatedCustomerFallback((prev) => (getEntityId(prev) === tempId ? data.customer : prev));
          setSelectedCustomerId((prev) => (prev === tempId ? realId : prev));
        }
      },
      onRollback: () => {
        setCreatedCustomerFallback((prev) => (getEntityId(prev) === tempId ? null : prev));
        setSelectedCustomerId((prev) => (prev === tempId ? '' : prev));
      }
    });
  };

  // Load Customer Passbook & Ledger
  const loadKhataHistory = async (cust) => {
    if (!cust) return;
    setKhataCustomer(cust);
    setLoadingKhataHistory(true);
    try {
      const { ok, data } = await fetchAllPages(`/api/customers/${cust.id || cust._id}/khata`, 'history', {
        headers: getAuthHeaders()
      });
      if (ok && data.success) {
        setKhataHistory(data.history || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingKhataHistory(false);
    }
  };

  // Delete Khata passbook entry (Naame / Jama) from POS
  const handleDeleteKhataEntry = async (entry, e) => {
    if (e) e.stopPropagation();
    if (!khataCustomer || !entry) return;
    const entryId = entry.id || entry._id;

    // Protect invoice entries from being deleted directly from khata ledger
    if (entry.referenceInvoice) {
      alert(
        t("This entry belongs to invoice {{invoiceNumber}} in the Sales Register.\n\nPlease edit or delete that invoice from the 'Invoices' screen to remove this entry.", {
          invoiceNumber: entry.referenceInvoice
        })
      );
      return;
    }

    const isDebit = entry.type === 'DEBIT';
    const typeLabel = isDebit ? t('Naame (Udhaar)') : t('Jama (Payment)');

    const confirmDelete = window.confirm(
      t("Delete this passbook entry?\nType: {{type}}\nAmount: ₹{{amount}}\n\nThe customer's balance will be adjusted automatically.", {
        type: typeLabel,
        amount: entry.amount
      })
    );
    if (!confirmDelete) return;

    setDeletingKhataEntryId(entryId);
    try {
      const res = await apiClient.delete(`/api/customers/${khataCustomer.id || khataCustomer._id}/khata/${entryId}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (data.success) {
        if (data.history) {
          setKhataHistory(data.history);
        } else {
          setKhataHistory(prev => prev.filter(item => (item.id || item._id) !== entryId));
        }
        if (data.customer) {
          setKhataCustomer(data.customer);
        }
        if (onRefresh) await onRefresh();
      } else {
        alert(data.message || t('Error deleting passbook entry'));
      }
    } catch (err) {
      console.error(err);
      alert(t('Failed to delete passbook entry'));
    } finally {
      setDeletingKhataEntryId(null);
    }
  };

  // Open Khata Passbook & Ledger for a customer
  const handleOpenKhataLedger = (cust) => {
    const target = cust || customers.find(c => (c.id || c._id) === selectedCustomerId);
    if (!target) {
      setKhataTab('list');
      setIsKhataModalOpen(true);
      return;
    }
    setKhataCustomer(target);
    setKhataTab('ledger');
    setIsKhataModalOpen(true);
    loadKhataHistory(target);
  };

  // WhatsApp payment reminder
  const handleSendReminder = (customer) => {
    if (!customer || !customer.phone) return;
    const text = `Namaste ${customer.name} ji,\nThis is a friendly payment reminder${settings?.storeName ? ` from *${settings.storeName}*` : ''}.\nYour pending balance is *₹${customer.balance || 0}*.\n${settings?.upiVpa ? `Please pay via UPI to: *${settings.upiVpa}*.\n` : ''}Thank you!`;
    const cleanPhone = customer.phone.replace(/[^0-9]/g, '');
    const url = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const categories = useMemo(
    () => ['All', ...new Set(products.map(p => p.category || 'General').filter(Boolean))],
    [products]
  );

  // O(1) lookup indexes for barcode / SKU / name / variant scanning
  const { variantCodeMap, productCodeMap, productNameMap, variantTitleMap } = useMemo(() => {
    const vCodeMap = new Map();
    const pCodeMap = new Map();
    const pNameMap = new Map();
    const vTitleMap = new Map();

    for (const p of products) {
      if (p.barcode) pCodeMap.set(p.barcode.toLowerCase(), p);
      if (p.sku) pCodeMap.set(p.sku.toLowerCase(), p);
      if (p.id) pCodeMap.set(String(p.id), p);
      if (p._id) pCodeMap.set(String(p._id), p);
      if (p.name) pNameMap.set(p.name.toLowerCase(), p);

      if (p.hasVariants && Array.isArray(p.variants)) {
        for (const v of p.variants) {
          if (v.isActive === false) continue;
          if (v.barcode) vCodeMap.set(v.barcode.toLowerCase(), { product: p, variant: v });
          if (v.sku) vCodeMap.set(v.sku.toLowerCase(), { product: p, variant: v });
          if (v.title) vTitleMap.set(v.title.toLowerCase(), { product: p, variant: v });
        }
      }
    }

    return {
      variantCodeMap: vCodeMap,
      productCodeMap: pCodeMap,
      productNameMap: pNameMap,
      variantTitleMap: vTitleMap,
    };
  }, [products]);

  // Auto-focus search input
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const lookupAndAddTrackedUnit = async (rawInput) => {
    const cleaned = (rawInput || '').trim();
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
      addToCart(prod, matchedVar, matchedUnit);
      return true;
    } catch {
      return false;
    }
  };

  // Enter key handler on search input (handles direct barcode scanner / SKU / IMEI / Serial matches)
  const handleSearchKeyDown = async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const rawInput = searchTerm.trim();
      if (!rawInput) return;
      const lowerInput = rawInput.toLowerCase();

      // 1. Direct variant barcode or SKU match
      const matchedVariantHit = variantCodeMap.get(lowerInput);
      if (matchedVariantHit) {
        addToCart(matchedVariantHit.product, matchedVariantHit.variant);
        setSearchTerm('');
        return;
      }

      // 2. Direct product barcode or SKU match
      const matchedByCode = productCodeMap.get(lowerInput);
      if (matchedByCode) {
        if (matchedByCode.hasVariants && matchedByCode.variants?.some(v => v.isActive !== false)) {
          setVariantModalProduct(matchedByCode);
        } else {
          addToCart(matchedByCode);
        }
        setSearchTerm('');
        return;
      }

      // 3. Exact product name match
      const matchedByName = productNameMap.get(lowerInput);
      if (matchedByName) {
        if (matchedByName.hasVariants && matchedByName.variants?.some(v => v.isActive !== false)) {
          setVariantModalProduct(matchedByName);
        } else {
          addToCart(matchedByName);
        }
        setSearchTerm('');
        return;
      }

      // 4. Exact variant title match
      const matchedTitleHit = variantTitleMap.get(lowerInput);
      if (matchedTitleHit) {
        addToCart(matchedTitleHit.product, matchedTitleHit.variant);
        setSearchTerm('');
        return;
      }

      // 5. Tracked IMEI / Serial in-stock lookup
      const foundUnit = await lookupAndAddTrackedUnit(rawInput);
      if (foundUnit) {
        setSearchTerm('');
        return;
      }

      // 6. If filtered list has exactly 1 match
      if (filteredProducts.length === 1) {
        const singleMatch = filteredProducts[0];
        if (singleMatch.hasVariants && singleMatch.variants?.some(v => v.isActive !== false)) {
          setVariantModalProduct(singleMatch);
        } else {
          addToCart(singleMatch);
        }
        setSearchTerm('');
      }
    }
  };

  // Camera QR / Barcode / IMEI / Serial scanner success handler
  const handleScanSuccess = async (code, matchedProduct) => {
    const rawInput = (code || '').trim();
    if (!rawInput) return;
    const lowerInput = rawInput.toLowerCase();

    if (matchedProduct) {
      if (matchedProduct.hasVariants && matchedProduct.variants?.some(v => v.isActive !== false)) {
        setVariantModalProduct(matchedProduct);
      } else {
        addToCart(matchedProduct);
      }
      return;
    }

    // 1. Direct variant barcode or SKU match (case-insensitive)
    const matchedVariantHit = variantCodeMap.get(lowerInput);
    if (matchedVariantHit) {
      addToCart(matchedVariantHit.product, matchedVariantHit.variant);
      return;
    }

    // 2. Direct product barcode, SKU, ID, or name match (case-insensitive)
    const found =
      productCodeMap.get(lowerInput) ||
      productCodeMap.get(rawInput) ||
      productNameMap.get(lowerInput);
    if (found) {
      if (found.hasVariants && found.variants?.some(v => v.isActive !== false)) {
        setVariantModalProduct(found);
      } else {
        addToCart(found);
      }
      return;
    }

    // 3. In-stock IMEI / Serial lookup
    const foundUnit = await lookupAndAddTrackedUnit(rawInput);
    if (foundUnit) return;

    alert(t('No product or in-stock IMEI/Serial found matching: {{code}}', { code: rawInput }));
  };

  const addToCart = (product, selectedVariant = null, scannedUnit = null) => {
    const activeVariants = product.hasVariants && Array.isArray(product.variants)
      ? product.variants.filter(v => v.isActive !== false)
      : [];
    if (product.hasVariants && product.variants?.length > 0 && !selectedVariant) {
      if (activeVariants.length === 0) {
        alert(t('All variants of this product are disabled.'));
        return;
      }
      setVariantModalProduct(product);
      return;
    }

    const prodId = product.id || product._id;
    const cartKey = selectedVariant ? `${prodId}_${selectedVariant.id}` : prodId;
    const itemName = selectedVariant ? `${product.name} (${selectedVariant.title})` : product.name;
    const itemPrice = selectedVariant ? Number(selectedVariant.sellingPrice) : Number(product.sellingPrice);
    const itemOrig = selectedVariant ? (Number(selectedVariant.originalPrice) || itemPrice) : (Number(product.originalPrice) || itemPrice);
    const baseItemCost = selectedVariant 
      ? (Number(selectedVariant.costPrice) || 0) 
      : ((Number(product.wholesalePrice) > 0 ? Number(product.wholesalePrice) : Number(product.costPrice)) || 0);
    const itemStock = selectedVariant ? Number(selectedVariant.stock) : Number(product.stock);
    const itemTrack = isStockTrackedProduct(product) && (selectedVariant ? selectedVariant.trackQuantity !== false : true);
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
    setCart(prevCart => {
      const existing = prevCart.find(item => item.cartKey === cartKey);
      if (existing) {
        if (scannedId) {
          const prevIds = Array.isArray(existing.unitIds) ? existing.unitIds : [];
          if (prevIds.includes(scannedId)) {
            duplicateScanWarning = true;
            return prevCart;
          }
          const nextIds = [...prevIds, scannedId];
          const nextSnaps = [...(Array.isArray(existing.unitSnapshots) ? existing.unitSnapshots : []), scannedSnapshot];
          const avgCost = Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100;
          return prevCart.map(item =>
            item.cartKey === cartKey
              ? {
                  ...item,
                  trackingType: tType,
                  unitIds: nextIds,
                  unitSnapshots: nextSnaps,
                  quantity: nextIds.length,
                  costPrice: avgCost > 0 ? avgCost : item.costPrice
                }
              : item
          );
        }
        return prevCart.map(item => 
          item.cartKey === cartKey 
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      const initCost = scannedSnapshot && scannedSnapshot.costPrice > 0 ? scannedSnapshot.costPrice : baseItemCost;
      return [...prevCart, {
        id: prodId,
        cartKey,
        variantId: selectedVariant ? selectedVariant.id : '',
        variantTitle: selectedVariant ? selectedVariant.title : '',
        name: itemName,
        sellingPrice: itemPrice,
        originalPrice: itemOrig,
        costPrice: initCost,
        stock: itemStock,
        trackQuantity: itemTrack,
        gstRate: Number(product.gstRate) || 0,
        isTaxInclusive: product.isTaxInclusive !== undefined 
          ? Boolean(product.isTaxInclusive) 
          : (product.taxType !== undefined ? product.taxType === 'inclusive' : true),
        hsnCode: product.hsnCode || '',
        unit: product.unit || 'pcs',
        quantity: 1,
        trackingType: tType,
        unitIds: scannedId ? [scannedId] : [],
        unitSnapshots: scannedSnapshot ? [scannedSnapshot] : []
      }];
    });

    if (duplicateScanWarning) {
      alert(t('Unit {{code}} is already in the cart.', { code: scannedUnit.serialNumber }));
    } else if (isTracked && !scannedUnit) {
      setUnitPickerCartKey(cartKey);
    }

    if (variantModalProduct) {
      setVariantModalProduct(null);
    }
  };

  const updateQuantity = (cartKey, delta) => {
    setCart(prevCart => {
      return prevCart.map(item => {
        if (item.cartKey === cartKey || item.id === cartKey) {
          const newQty = item.quantity + delta;
          return newQty > 0 ? { ...item, quantity: newQty } : null;
        }
        return item;
      }).filter(Boolean);
    });
  };

  const removeFromCart = (cartKey) => {
    setCart(prevCart => prevCart.filter(item => (item.cartKey || item.id) !== cartKey));
  };

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
    setPaymentMode('Cash');
    setSelectedCustomerId('');
    loadedInvoiceIdRef.current = null;
    if (editingInvoice && onCancelEdit) {
      onCancelEdit();
    }
  };

  const handleCancelEdit = () => {
    if (window.confirm(t('Discard invoice editing and start a new bill?'))) {
      clearCart();
    }
  };

  // Filter products by category, stock, tracking and rich search (Name/Title, SKU, Barcode, HSN, Variant)
  const filteredProducts = useMemo(() => {
    const term = debouncedSearchTerm.trim().toLowerCase();
    return products.filter(p => {
      const cat = p.category || 'General';
      if (!matchesMultiFilter(selectedCategories, cat)) return false;
      if (inStockOnly && isStockTrackedProduct(p) && (Number(p.stock) || 0) <= 0) return false;
      if (trackingFilters.length > 0 && !matchesMultiFilter(trackingFilters, normalizeTrackingType(p.trackingType || 'none'))) {
        return false;
      }
      if (!term) return true;

      const nameMatch = p.name?.toLowerCase().includes(term);
      const barcodeMatch = p.barcode?.toLowerCase().includes(term);
      const skuMatch = p.sku?.toLowerCase().includes(term);
      const hsnMatch = p.hsnCode?.toLowerCase().includes(term);
      const badgeMatch = p.badge?.toLowerCase().includes(term);
      const categoryMatch = p.category?.toLowerCase().includes(term);
      const variantMatch = p.hasVariants && p.variants?.some(v => 
        v.title?.toLowerCase().includes(term) || 
        (v.barcode && v.barcode.toLowerCase().includes(term)) || 
        (v.sku && v.sku.toLowerCase().includes(term))
      );

      return nameMatch || barcodeMatch || skuMatch || hsnMatch || badgeMatch || categoryMatch || variantMatch;
    });
  }, [products, selectedCategories, inStockOnly, trackingFilters, debouncedSearchTerm]);

  // Cart Calculations
  const mrpSubTotal = cart.reduce((sum, item) => {
    const orig = Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.sellingPrice);
    return sum + (orig * item.quantity);
  }, 0);

  const grossSubTotal = cart.reduce((sum, item) => sum + (Number(item.sellingPrice) * item.quantity), 0);
  const itemDiscounts = Math.max(0, mrpSubTotal - grossSubTotal);
  const extraDiscount = Number(discount) || 0;
  const totalSavings = itemDiscounts + extraDiscount;

  // Tax calculations (Supporting both Inclusive & Exclusive GST)
  let rawTax = 0;
  let rawTaxable = 0;

  cart.forEach(item => {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.sellingPrice) || 0;
    const lineTotal = price * qty;
    const gstRate = Number(item.gstRate) || 0;
    const isInc = Boolean(item.isTaxInclusive);

    if (isInc && gstRate > 0) {
      const taxPart = (lineTotal * gstRate) / (100 + gstRate);
      const taxablePart = lineTotal - taxPart;
      rawTax += taxPart;
      rawTaxable += taxablePart;
    } else {
      const taxPart = lineTotal * (gstRate / 100);
      rawTax += taxPart;
      rawTaxable += lineTotal;
    }
  });

  const taxableRatio = grossSubTotal > 0 && extraDiscount > 0
    ? Math.max(0, (grossSubTotal - extraDiscount) / grossSubTotal)
    : 1;

  const taxableAmount = Math.max(0, rawTaxable * taxableRatio);
  const calculatedTax = rawTax * taxableRatio;
  const grandTotal = Math.max(0, parseFloat((taxableAmount + calculatedTax).toFixed(2)));

  const selectedCustomerObj = isRegisteredCustomerId(selectedCustomerId)
    ? (
        customers.find(c => String(c.id || c._id) === String(selectedCustomerId)) ||
        (createdCustomerFallback && String(createdCustomerFallback.id || createdCustomerFallback._id) === String(selectedCustomerId)
          ? createdCustomerFallback
          : null)
      )
    : null;

  const filteredCustomers = customers.filter(c => {
    if (!customerSearchTerm.trim()) return true;
    const term = customerSearchTerm.trim().toLowerCase();
    return (c.name && c.name.toLowerCase().includes(term)) ||
           (c.phone && c.phone.toLowerCase().includes(term)) ||
           (c.address && c.address.toLowerCase().includes(term));
  });

  useEffect(() => {
    setCustomerListPage(1);
  }, [customerSearchTerm]);

  useEffect(() => {
    setKhataHistoryPage(1);
  }, [khataCustomer]);

  const pagedCatalog = paginate(filteredProducts, catalogPage, catalogPageSize);
  const pagedModalCustomers = paginate(filteredCustomers, customerListPage, 10);
  const pagedModalKhata = paginate(khataHistory, khataHistoryPage, 10);

  const submitInvoiceWithCheck = async ({
    payload,
    isEdit,
    invoiceId,
    authHeaders,
    customerObj,
    dueVal,
    optimisticInvoice
  }) => {
    const usesCreditCheck = dueVal > 0 && isRegisteredCustomerId(customerObj?.id);
    if (usesCreditCheck) {
      setIsSubmitting(true);
      try {
        const url = isEdit ? `/api/invoices/${invoiceId}` : '/api/invoices';
        const res = isEdit
          ? await apiClient.put(url, payload, { silent: true, headers: authHeaders })
          : await apiClient.post(url, payload, { silent: true, headers: authHeaders });
        const data = getApiData(res);
        if (res.status === 409 && data?.code === 'CREDIT_LIMIT_EXCEEDED') {
          setCreditApprovalState({
            evaluation: data,
            pending: { payload, isEdit, invoiceId, authHeaders, customerObj, dueVal, optimisticInvoice }
          });
          return;
        }
        if (!res.ok || !data?.success) {
          alert(data?.message || (isEdit ? t('Error updating invoice') : t('Error creating invoice')));
          return;
        }
        clearCart();
        onCancelEdit?.();
        if (data?.invoice) {
          if (isEdit) onInvoiceUpdated?.(data.invoice);
          else onInvoiceCreated?.(data.invoice);
          onOpenReceipt?.(data.invoice);
        }
        onRefresh?.();
      } catch (err) {
        alert(err?.message || (isEdit ? t('Error updating invoice') : t('Error creating invoice')));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    clearCart();
    onCancelEdit?.();
    onOpenReceipt?.(optimisticInvoice);

    if (isEdit) {
      runOptimisticDomain({
        actions: {
          type: 'update',
          domain: 'invoices',
          targetId: String(invoiceId),
          patch: optimisticInvoice,
          resolveServerItem: (d) => d?.invoice
        },
        scope: 'pos',
        errorMessage: t('Error updating invoice'),
        request: async () => {
          const res = await apiClient.put(`/api/invoices/${invoiceId}`, payload, {
            silent: true,
            headers: authHeaders
          });
          return { res, data: getApiData(res) };
        },
        onCommit: (data) => {
          if (data?.invoice) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === String(invoiceId) ? data.invoice : prev));
          }
        },
        onRollback: () => {
          onOpenReceipt?.((prev) => (getEntityId(prev) === String(invoiceId) ? null : prev));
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
          items: payload.items,
          direction: -1
        }
      ];

      runOptimisticDomain({
        actions,
        scope: 'pos',
        errorMessage: t('Error creating invoice'),
        request: async () => {
          const res = await apiClient.post('/api/invoices', payload, {
            silent: true,
            headers: authHeaders
          });
          return { res, data: getApiData(res) };
        },
        onCommit: (data) => {
          if (data?.invoice) {
            onOpenReceipt?.((prev) => (getEntityId(prev) === String(invoiceId) ? data.invoice : prev));
          }
        },
        onRollback: () => {
          onOpenReceipt?.((prev) => (getEntityId(prev) === String(invoiceId) ? null : prev));
        }
      });
    }
  };

  // Submit invoice to backend (pre-checks Khata Credit Limit, optimistic for Cash/UPI/Card)
  const handleCheckout = async () => {
    if (!cart.length) return;

    if ((paymentMode === 'Udhaar' || paymentMode === 'Credit') && !isRegisteredCustomerId(selectedCustomerId)) {
      alert(t('Udhaar (Credit) billing requires a registered Khata Customer. Please select an existing customer or open a new Khata.'));
      setKhataTab('create');
      setIsKhataModalOpen(true);
      return;
    }

    const missingUnitItem = cart.find((item) => {
      const tType = normalizeTrackingType(item.trackingType || 'none');
      if (tType === 'none') return false;
      const selCount = Array.isArray(item.unitIds) ? item.unitIds.length : 0;
      return selCount !== Number(item.quantity || 0);
    });
    if (missingUnitItem) {
      const label = missingUnitItem.trackingType === 'imei'
        ? t('IMEI')
        : (missingUnitItem.trackingType === 'dual_serial' ? t('AC unit serial') : t('Serial number'));
      alert(t('Select {{qty}} {{label}}(s) for "{{name}}".', { qty: missingUnitItem.quantity, label, name: missingUnitItem.name }));
      setUnitPickerCartKey(missingUnitItem.cartKey || missingUnitItem.id);
      return;
    }

    const customerObj = selectedCustomerObj
      ? { id: selectedCustomerObj.id || selectedCustomerObj._id, name: selectedCustomerObj.name, phone: selectedCustomerObj.phone || '' }
      : (editingInvoice && editingInvoice.customer && isRegisteredCustomerId(editingInvoice.customer.id)
          ? { id: editingInvoice.customer.id, name: sanitizeCustomerName(editingInvoice.customer.name), phone: editingInvoice.customer.phone || '' }
          : { id: '', name: '', phone: '' });

    const payload = {
      items: cart.map(item => ({
        id: item.id,
        variantId: item.variantId || '',
        variantTitle: item.variantTitle || '',
        name: item.name,
        quantity: item.quantity,
        price: item.sellingPrice,
        originalPrice: item.originalPrice || item.sellingPrice,
        costPrice: item.costPrice || 0,
        gstRate: item.gstRate,
        isTaxInclusive: Boolean(item.isTaxInclusive),
        hsnCode: item.hsnCode || '',
        trackingType: normalizeTrackingType(item.trackingType || 'none'),
        unitIds: Array.isArray(item.unitIds) ? item.unitIds : [],
        unitSnapshots: Array.isArray(item.unitSnapshots) ? item.unitSnapshots : []
      })),
      customer: customerObj,
      paymentMode,
      discount: Number(discount)
    };

    const authToken = token || localStorage.getItem('ezo_token');
    const authHeaders = {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    };

    const isEdit = Boolean(editingInvoice);
    const invoiceId = editingInvoice ? (editingInvoice.id || editingInvoice._id || editingInvoice.invoiceNumber) : createOptimisticId('inv');
    const paidVal = paymentMode === 'Udhaar' || paymentMode === 'Credit' ? 0 : grandTotal;
    const dueVal = Math.max(0, parseFloat((grandTotal - paidVal).toFixed(2)));
    const previewSubTotal = parseFloat(taxableAmount.toFixed(2));
    const previewTaxTotal = parseFloat(calculatedTax.toFixed(2));

    const optimisticInvoice = {
      ...(editingInvoice || {}),
      id: invoiceId,
      _id: invoiceId,
      invoiceNumber: editingInvoice?.invoiceNumber || 'PENDING',
      date: editingInvoice?.date || new Date().toISOString(),
      customer: customerObj,
      items: payload.items.map((it) => ({
        ...it,
        total: parseFloat(((Number(it.price) || 0) * (Number(it.quantity) || 1)).toFixed(2))
      })),
      subTotal: previewSubTotal,
      taxTotal: previewTaxTotal,
      cgst: parseFloat((previewTaxTotal / 2).toFixed(2)),
      sgst: parseFloat((previewTaxTotal / 2).toFixed(2)),
      igst: 0,
      discount: Number(discount) || 0,
      grandTotal,
      paymentMode,
      paidAmount: isEdit ? (Number(editingInvoice?.paidAmount) ?? paidVal) : paidVal,
      dueAmount: dueVal,
      source: editingInvoice?.source || 'POS',
      _optimistic: true
    };

    if (dueVal > 0 && selectedCustomerObj) {
      const sameCustomerEdit =
        isEdit &&
        isRegisteredCustomerId(editingInvoice?.customer?.id) &&
        String(editingInvoice.customer.id) === String(customerObj.id);
      const priorDue = sameCustomerEdit &&
        ((editingInvoice?.dueAmount || 0) > 0 || editingInvoice?.paymentMode === 'Udhaar' || editingInvoice?.paymentMode === 'Credit')
        ? Number(editingInvoice?.dueAmount ?? editingInvoice?.grandTotal) || 0
        : 0;
      const evaluation = evaluateCustomerCreditLimit({
        customer: selectedCustomerObj,
        newDueAmount: dueVal,
        previousInvoiceDueAmount: priorDue
      });
      if (evaluation.exceeded) {
        setCreditApprovalState({
          evaluation: {
            customerId: String(customerObj.id),
            customerName: selectedCustomerObj.name || '',
            ...evaluation
          },
          pending: { payload, isEdit, invoiceId, authHeaders, customerObj, dueVal, optimisticInvoice }
        });
        return;
      }
    }

    await submitInvoiceWithCheck({
      payload,
      isEdit,
      invoiceId,
      authHeaders,
      customerObj,
      dueVal,
      optimisticInvoice
    });
  };

  return (
    <div className="flex flex-col md:grid md:grid-cols-12 gap-2.5 sm:gap-3 h-full min-h-0 relative">
      
      {/* Mobile View Switcher (< md) */}
      <div className="md:hidden flex items-center bg-gray-200/70 p-1 rounded-xl shrink-0 gap-1 select-none">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileTab === 'catalog'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuPackage className="w-[18px] h-[18px]" />
          <span>{t('Catalog ({{count}})', { count: filteredProducts.length })}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('bill')}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileTab === 'bill'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuShoppingBag className="w-[18px] h-[18px]" />
          <span>{t('Current Bill')}</span>
          {cart.length > 0 && (
            <span className="theme-accent bg-gray-900 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono">
              {cart.reduce((c, i) => c + i.quantity, 0)}
            </span>
          )}
        </button>
      </div>

      {/* Left 8 Cols (6 cols on md, 7 cols on lg, 8 cols on xl): Product Catalog & Barcode Fast Scanner */}
      <div className={`${mobileTab === 'bill' ? 'hidden md:flex' : 'flex'} md:col-span-6 lg:col-span-7 xl:col-span-8 flex-col gap-2.5 sm:gap-3 overflow-hidden h-full min-h-0 ${cart.length > 0 ? 'pb-16 md:pb-0' : ''}`}>
        
        {/* Active Edit Mode Top Notification */}
        {editingInvoice && (
          <div className="bg-amber-50 border border-amber-200/90 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-amber-900 shadow-2xs shrink-0">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
              <span className="truncate">
                {t('Editing Invoice:')}{' '}<strong className="font-mono text-gray-900">{editingInvoice.invoiceNumber}</strong>
                <span className="text-gray-500 ml-1.5 hidden md:inline">{t('• Make changes in cart and save.')}</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="text-xs font-semibold text-amber-800 hover:text-amber-950 underline cursor-pointer"
              >
                {t('Discard & New Bill')}
              </button>
              <button
                type="button"
                onClick={handleCheckout}
                disabled={isSubmitting || !cart.length}
                className="theme-btn font-semibold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                <LuCheck className="w-[18px] h-[18px]" />
                <span>{isSubmitting ? t('Saving...') : t('Save Invoice (₹{{amount}})', { amount: grandTotal.toFixed(2) })}</span>
              </button>
            </div>
          </div>
        )}

        {/* Search & Camera Scan Header */}
        <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200/80 shadow-2xs flex gap-2 sm:gap-2.5 items-center shrink-0">
          {/* Camera QR & Barcode Scanner Button */}
          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="bg-white hover:bg-gray-50 active:bg-gray-100 text-gray-700 px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-200 flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer shrink-0"
            title={t('Scan product QR or barcode using camera')}
          >
            <LuCamera className="w-[18px] h-[18px] text-gray-500" />
            <span className="hidden sm:inline">{t('Camera scan')}</span>
            <span className="sm:hidden">{t('Scan')}</span>
          </button>

          {/* Name / Title / SKU / Barcode Search */}
          <div className="relative flex-1 min-w-0">
            <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('Search items by name, barcode, SKU...')}
              className="w-full pl-9 pr-7 py-2 bg-gray-50/70 border border-gray-200 rounded-lg text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:bg-white focus:outline-hidden focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs cursor-pointer p-1"
                title={t('Clear')}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Categories & Stock/Tracking Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1 shrink-0">
          <div className="flex gap-1.5 overflow-x-auto max-w-full scrollbar-none">
            {categories.map(cat => {
              const isAll = cat === 'All';
              const active = isAll ? selectedCategories.length === 0 : selectedCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategories(prev => isAll ? [] : toggleMultiFilterValue(prev, cat))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white shadow-2xs'
                      : 'bg-white text-gray-600 border border-gray-200/80 theme-hover-item'
                  }`}
                >
                  {isAll ? t('All') : cat}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setInStockOnly(prev => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer border ${
              inStockOnly
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                : 'bg-white text-gray-600 border-gray-200/80 theme-hover-item'
            }`}
          >
            {t('In Stock Only')}
          </button>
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
        </div>

        {/* Products Grid */}
        <div className="flex-1 overflow-y-auto pr-0.5 sm:pr-1 min-h-0">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2 sm:gap-3.5 pb-4 md:pb-2">
            {pagedCatalog.slice.length === 0 ? (
              <div className="col-span-full py-16 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
                <LuPackage className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                <p className="text-sm font-medium text-slate-600">{t('No products available')}</p>
                <p className="text-xs text-slate-400 mt-1">{t('Add items in the Inventory tab to start billing.')}</p>
              </div>
            ) : (
              pagedCatalog.slice.map(product => {
                const pType = normalizeProductType(product.productType);
                const isTracked = isStockTrackedProduct(product);
                const isLowStock = isTracked && product.stock <= (product.minStockAlert || 10);
                const hasDiscount = product.originalPrice && product.originalPrice > product.sellingPrice;

                return (
                  <div
                    key={product.id}
                    onClick={() => addToCart(product)}
                    className="bg-white p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200 theme-card-interactive hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group relative overflow-hidden"
                  >
                    <div>
                      <div className="flex flex-wrap justify-between items-start gap-1 mb-1.5">
                        <div className="flex items-center gap-1 flex-wrap max-w-full">
                          <span className="text-[10px] uppercase font-bold text-slate-400 bg-slate-100 px-1.5 sm:px-2 py-0.5 rounded-md truncate max-w-full">
                            {t(product.category || 'General')}
                          </span>
                          {pType !== 'physical' && (
                            <span className="text-[9px] font-bold uppercase text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-md">
                              {t(getProductTypeShortLabel(pType))}
                            </span>
                          )}
                        </div>
                        
                        {product.badge ? (
                          <span className="text-[9px] font-black uppercase text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            {t(product.badge)}
                          </span>
                        ) : (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            (product.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : product.taxType !== 'exclusive')
                              ? 'text-purple-700 bg-purple-50'
                              : 'text-blue-600 bg-blue-50'
                          }`}>
                            {t('GST')} {product.gstRate}% {(product.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : product.taxType !== 'exclusive') ? t('(Inc)') : t('(Exc)')}
                          </span>
                        )}
                      </div>

                      <div className="flex items-start gap-2.5">
                        {product.photoUrl ? (
                          <img
                            src={product.photoUrl}
                            alt={product.name}
                            width={44}
                            height={44}
                            className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl object-cover border border-slate-200 bg-slate-50 shrink-0"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs sm:text-sm font-semibold text-slate-800 line-clamp-2 theme-group-text transition-colors">
                            {product.name}
                          </h4>

                          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono mt-1 flex-wrap">
                            {product.sku && (
                              <span className="bg-slate-100 px-1 py-0.2 rounded text-slate-600 font-medium">
                                {t('SKU')}: {product.sku}
                              </span>
                            )}
                            <span className="flex items-center gap-0.5 truncate max-w-full">
                              <LuBarcode className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                              <span className="truncate">{product.barcode}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 sm:mt-3 pt-2 sm:pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        {product.hasVariants && product.variants?.filter(v => v.isActive !== false).length > 0 ? (
                          <div className="flex flex-col">
                            {(() => {
                              const activeVars = product.variants.filter(v => v.isActive !== false);
                              const prices = activeVars.map(v => Number(v.sellingPrice) || 0).filter(Boolean);
                              const minP = prices.length ? Math.min(...prices) : (Number(product.sellingPrice) || 0);
                              const maxP = prices.length ? Math.max(...prices) : (Number(product.sellingPrice) || 0);
                              return (
                                <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                  {minP === maxP ? `₹${minP}` : `₹${minP} – ₹${maxP}`}
                                </span>
                              );
                            })()}
                            <span className="text-[10px] text-purple-600 font-semibold flex items-center gap-0.5">
                              <LuLayers className="w-2.5 h-2.5 shrink-0" />
                              {t('{{count}} Options', { count: product.variants.filter(v => v.isActive !== false).length })}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-baseline gap-1 sm:gap-1.5 flex-wrap">
                            <span className="text-sm sm:text-base font-bold text-slate-900">₹{product.sellingPrice}</span>
                            {hasDiscount && (
                              <span className="text-[10px] text-slate-400 line-through">₹{product.originalPrice}</span>
                            )}
                          </div>
                        )}
                        {isTracked ? (
                          <p className={`text-[10px] font-medium ${isLowStock ? 'text-red-500 font-semibold' : 'text-slate-400'} mt-0.5`}>
                            {t('{{stock}} {{unit}} left', { stock: product.stock, unit: t(product.unit || 'pcs') })}
                          </p>
                        ) : (
                          <p className="text-[10px] font-medium text-emerald-600 mt-0.5">
                            {pType !== 'physical' ? t('No Stock Needed') : t('In Stock')}
                          </p>
                        )}
                        <VariantStockChips
                          product={product}
                          limit={3}
                          onlyActive
                          stopPropagation
                          compact
                          className="mt-1"
                        />
                      </div>
                      <button 
                        className="p-1.5 theme-soft-btn rounded-lg transition-colors cursor-pointer"
                        title={product.hasVariants ? t('Choose Variant') : t('Add to Bill')}
                      >
                        {product.hasVariants ? <LuLayers className="w-[18px] h-[18px]" /> : <LuPlus className="w-[18px] h-[18px]" />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Catalog Pagination */}
        <Pagination
          currentPage={pagedCatalog.safePage}
          totalItems={filteredProducts.length}
          pageSize={catalogPageSize}
          onPageChange={setCatalogPage}
          onPageSizeChange={setCatalogPageSize}
          pageSizeOptions={[10, 12, 20, 40]}
          label={t('products')}
          className="bg-white rounded-xl border border-gray-200/80 shadow-2xs shrink-0"
        />

      </div>

      {/* Right 4/5 Cols: Live Billing Cart & Checkout Bar */}
      <div className={`${mobileTab === 'catalog' ? 'hidden md:flex' : 'flex'} md:col-span-6 lg:col-span-5 xl:col-span-4 bg-white rounded-xl shadow-2xs border border-gray-200/80 flex flex-col h-full min-h-0 overflow-hidden`}>
        
        {/* Active Edit Mode Banner */}
        {editingInvoice && (
          <div className="bg-amber-50 border-b border-amber-200/90 px-3.5 py-2 flex items-center justify-between text-amber-900 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-amber-100 flex items-center justify-center text-amber-700 shrink-0">
                <LuPenLine className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-amber-950 font-mono truncate">
                    {t('Editing')}: {editingInvoice.invoiceNumber}
                  </span>
                  <span className="bg-amber-200/80 text-amber-800 text-[9px] font-semibold px-1 py-0.2 rounded shrink-0">
                    {t('Edit Mode')}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="text-[11px] font-medium text-amber-800 hover:text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 px-2 py-0.5 rounded transition-colors cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleCheckout}
                disabled={isSubmitting || !cart.length}
                className="text-xs font-semibold theme-btn px-2.5 py-1 rounded-md shadow-2xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
              >
                <LuCheck className="w-[18px] h-[18px]" />
                <span>{t('Save')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Cart Top Header */}
        <div className="p-2.5 sm:p-3.5 border-b border-gray-200/80 flex items-center justify-between bg-gray-50/75 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileTab('catalog')}
              className="md:hidden text-[11px] font-medium text-gray-600 hover:text-gray-900 bg-white border border-gray-200 px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer"
            >
              {t('← Items')}
            </button>
            <LuShoppingBag className="w-[18px] h-[18px] text-gray-700 hidden sm:block" />
            <h3 className="font-semibold text-gray-900 text-xs sm:text-sm tracking-tight">{t('Current bill')}</h3>
            <span className="bg-gray-100 text-gray-700 text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-md font-mono border border-gray-200">
              {t('{{count}} items', { count: cart.reduce((c, i) => c + i.quantity, 0) })}
            </span>
          </div>
          {cart.length > 0 && (
            <button 
              onClick={clearCart}
              className="text-xs text-gray-400 hover:text-rose-600 font-medium flex items-center gap-1 transition-colors cursor-pointer"
            >
              <LuTrash2 className="w-[18px] h-[18px]" />
              {t('Clear')}
            </button>
          )}
        </div>

        {/* Customer / Khata Account (Click to Open Khata - No native dropdown) */}
        <div className="p-2.5 sm:p-3 border-b border-gray-200/80 bg-white shrink-0">
          <label className="text-xs font-medium text-gray-700 block mb-1.5">
            {t('Customer or khata account')}
          </label>

          {/* Clickable Customer Bar - Opens Khata directly on click (No dropdown) */}
          <div
            onClick={() => {
              setKhataTab('list');
              setIsKhataModalOpen(true);
            }}
            className="w-full flex items-center justify-between px-3 py-2 bg-gray-50/70 border border-gray-200/80 theme-card-interactive rounded-lg cursor-pointer transition-colors group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-md bg-white border border-gray-200 flex items-center justify-center text-gray-500 theme-group-text shrink-0">
                <LuUser className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-gray-900 truncate">
                    {selectedCustomerObj ? selectedCustomerObj.name : (editingInvoice && editingInvoice.customer && isRegisteredCustomerId(editingInvoice.customer.id) ? sanitizeCustomerName(editingInvoice.customer.name) : t('Select Customer'))}
                  </span>
                  {selectedCustomerObj && (
                    <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded shrink-0 ${
                      selectedCustomerObj.balance > 0 
                        ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}>
                      {selectedCustomerObj.balance > 0 ? t('₹{{amount}} due', { amount: selectedCustomerObj.balance }) : t('Settled (₹0)')}
                    </span>
                  )}
                  {selectedCustomerObj && Number(selectedCustomerObj.creditLimit) > 0 && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded shrink-0 bg-amber-50 text-amber-800 border border-amber-200">
                      {t('Limit')}: ₹{selectedCustomerObj.creditLimit}
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-gray-400 truncate">
                  {selectedCustomerObj 
                    ? t('{{phone}} • Click to view ledger or change', { phone: selectedCustomerObj.phone || t('No phone') })
                    : t('Click to select registered customer or ledger')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 text-gray-400 theme-group-text font-medium text-xs shrink-0 ml-2">
              <span className="text-[11px]">{selectedCustomerObj ? t('Change') : t('Select')}</span>
              <LuChevronRight className="w-[18px] h-[18px]" />
            </div>
          </div>

          {/* If a registered customer is selected, quick View Khata link */}
          {selectedCustomerObj && (
            <div className="mt-2 flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenKhataLedger(selectedCustomerObj);
                }}
                className="text-xs text-gray-700 hover:text-gray-900 font-medium flex items-center gap-1 cursor-pointer"
              >
                <LuBookOpen className="w-[18px] h-[18px] text-gray-500" /> {t('View ledger entries')}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedCustomerId('');
                }}
                className="text-[11px] text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                {t('Clear')}
              </button>
            </div>
          )}

          {/* Warning banner if Udhaar mode is chosen without registered customer */}
          {paymentMode === 'Udhaar' && !isRegisteredCustomerId(selectedCustomerId) && (
            <div className="mt-2 p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium">{t('Udhaar billing requires a registered customer account')}</span>
              <button
                type="button"
                onClick={() => {
                  setKhataTab('create');
                  setIsKhataModalOpen(true);
                }}
                className="bg-gray-900 hover:bg-gray-800 text-white font-medium px-2 py-1 rounded text-[10px] cursor-pointer"
              >
                {t('Select account')}
              </button>
            </div>
          )}
        </div>

        {/* Cart Items List - Min height & Smooth scrolling */}
        <div className="flex-1 min-h-[50px] overflow-y-auto p-2.5 space-y-1.5">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 text-center py-8">
              <LuShoppingBag className="w-8 h-8 stroke-[1.2] mb-1.5 text-gray-300" />
              <p className="text-xs font-medium text-gray-600">{t('Cart is empty')}</p>
              <p className="text-[11px] text-gray-400">{t('Scan barcode or click items to add to bill')}</p>
            </div>
          ) : (
            cart.map(item => {
              const origPrice = Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.sellingPrice);
              const sellPrice = Number(item.sellingPrice);
              const hasItemDiscount = origPrice > sellPrice;
              const lineTotal = (sellPrice * item.quantity).toFixed(2);
              const lineSavings = hasItemDiscount ? ((origPrice - sellPrice) * item.quantity).toFixed(2) : null;

              return (
                <div 
                  key={item.cartKey || item.id} 
                  className="p-2 bg-gray-50/70 rounded-lg border border-gray-200/70 hover:border-gray-300 transition-colors"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h5 className="text-xs font-medium text-gray-900 truncate">{item.name}</h5>
                        {item.variantTitle && (
                          <span className="text-[9px] bg-gray-100 text-gray-700 font-medium px-1.5 py-0.5 rounded border border-gray-200 shrink-0">
                            {item.variantTitle}
                          </span>
                        )}
                        {hasItemDiscount && (
                          <span className="text-[9px] bg-emerald-50 text-emerald-700 font-medium px-1.5 py-0.5 rounded border border-emerald-200 shrink-0">
                            {item.discountType === 'flat' ? t('₹{{amount}} off', { amount: item.discount }) : t('{{pct}}% off', { pct: item.discount })}
                          </span>
                        )}
                        {item.gstRate > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCart(prev => prev.map(c => 
                                (c.cartKey === item.cartKey || c.id === item.cartKey) 
                                  ? { ...c, isTaxInclusive: !c.isTaxInclusive } 
                                  : c
                              ));
                            }}
                            title={item.isTaxInclusive ? t('Click to switch to Exclusive Tax') : t('Click to switch to Inclusive Tax')}
                            className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 cursor-pointer transition-all hover:scale-105 ${
                              item.isTaxInclusive 
                                ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' 
                                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                            }`}
                          >
                            {item.gstRate}% {item.isTaxInclusive ? t('Inc') : t('Exc')}
                          </button>
                        )}
                      </div>
                      
                      <div className="text-[11px] text-gray-500 font-mono flex items-baseline gap-1 mt-0.5">
                        {hasItemDiscount && (
                          <span className="line-through text-gray-400 text-[10px]">₹{origPrice}</span>
                        )}
                        <span className="font-semibold text-gray-900">₹{sellPrice}</span>
                        <span>× {item.quantity} =</span>
                        <b className="text-gray-900 font-semibold">₹{lineTotal}</b>
                        {hasItemDiscount && (
                          <span className="text-[10px] text-emerald-600 font-sans font-medium ml-1">
                            ({t('Save')} ₹{lineSavings})
                          </span>
                        )}
                      </div>
                      {item.trackingType && item.trackingType !== 'none' && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setUnitPickerCartKey(item.cartKey || item.id)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border flex items-center gap-1 cursor-pointer ${
                              (item.unitIds?.length || 0) === Number(item.quantity || 0)
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            <LuSmartphone className="w-3 h-3" />
                            <span>
                              {item.trackingType === 'imei'
                                ? t('Select IMEI ({{selected}}/{{qty}})', { selected: item.unitIds?.length || 0, qty: Number(item.quantity) || 0 })
                                : (item.trackingType === 'dual_serial'
                                    ? t('Select AC Units ({{selected}}/{{qty}})', { selected: item.unitIds?.length || 0, qty: Number(item.quantity) || 0 })
                                    : t('Select Serial ({{selected}}/{{qty}})', { selected: item.unitIds?.length || 0, qty: Number(item.quantity) || 0 }))}
                            </span>
                          </button>
                          {item.unitSnapshots?.length > 0 && (
                            <span className="text-[10px] font-mono text-gray-600 break-all">
                              {formatUnitPrintLines(item.unitSnapshots, item.trackingType)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => updateQuantity(item.cartKey || item.id, -1)}
                        className="p-1 rounded-md bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 transition-colors cursor-pointer"
                      >
                        <LuMinus className="w-[18px] h-[18px]" />
                      </button>
                      <span className="font-mono text-xs font-semibold w-5 text-center text-gray-800">{item.quantity}</span>
                      <button
                        onClick={() => updateQuantity(item.cartKey || item.id, 1)}
                        className="p-1 rounded-md bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 transition-colors cursor-pointer"
                      >
                        <LuPlus className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        onClick={() => removeFromCart(item.cartKey || item.id)}
                        className="p-1 text-gray-400 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bill Summary & Payment Modes - Compact Section with Hover Breakdown */}
        {cart.length > 0 && (
          <div className="p-2.5 sm:p-3 border-t border-gray-200/80 bg-gray-50/75 space-y-2 shrink-0 relative">

            {/* Total Payable + Hover / Focus / Tap Breakdown Popover */}
            <div
              className="relative"
              onMouseEnter={() => setIsSummaryHovered(true)}
              onMouseLeave={() => setIsSummaryHovered(false)}
            >
              {showBillBreakdown && (
                <div className="absolute bottom-full left-0 right-0 pb-2 z-30">
                  <div className="bg-white border border-gray-200 rounded-xl shadow-xl p-3 space-y-2 max-h-[55dvh] overflow-y-auto">
                    <div className="flex items-center justify-between border-b border-gray-100 pb-1.5">
                      <span className="text-[11px] font-semibold text-gray-700">{t('Bill details & discount')}</span>
                      {isSummaryPinned && (
                        <button
                          type="button"
                          onClick={() => setIsSummaryPinned(false)}
                          className="text-[10px] text-gray-400 hover:text-gray-700 cursor-pointer"
                        >
                          {t('Close')}
                        </button>
                      )}
                    </div>

                    {/* Price & Discount Breakdown */}
                    <div className="space-y-1 text-xs text-gray-600 pb-1.5 border-b border-gray-200/80">
                      {itemDiscounts > 0 && (
                        <div className="flex justify-between text-gray-400 text-[11px]">
                          <span>{t('Items MRP total:')}</span>
                          <span className="font-mono line-through">₹{mrpSubTotal.toFixed(2)}</span>
                        </div>
                      )}
                      {itemDiscounts > 0 && (
                        <div className="flex justify-between text-emerald-600 font-medium text-[11px]">
                          <span className="flex items-center gap-1">
                            <LuTag className="w-[18px] h-[18px]" /> {t('Inventory discount:')}
                          </span>
                          <span className="font-mono">-₹{itemDiscounts.toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>{t('Items subtotal:')}</span>
                        <span className="font-mono font-medium text-gray-900">₹{grossSubTotal.toFixed(2)}</span>
                      </div>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="text-gray-500 flex items-center gap-1 text-[11px]">
                          <LuPercent className="w-[18px] h-[18px] text-gray-400" /> {t('Extra bill discount (₹):')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          value={discount}
                          onFocus={() => setIsDiscountFocused(true)}
                          onBlur={() => setIsDiscountFocused(false)}
                          onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))}
                          placeholder="0"
                          className="w-16 px-1.5 py-0.5 bg-white border border-gray-200 rounded-md text-right font-mono text-xs font-semibold text-gray-900 focus:border-gray-900 focus:outline-hidden"
                        />
                      </div>
                    </div>

                    {/* Savings Banner */}
                    {totalSavings > 0 && (
                      <div className="bg-emerald-50/80 border border-emerald-200/80 text-emerald-800 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center justify-between">
                        <span>{t('Total bill savings:')}</span>
                        <span className="font-mono tabular-nums font-semibold">₹{totalSavings.toFixed(2)}</span>
                      </div>
                    )}

                    {/* Tax Breakdown Compact Row */}
                    <div className="flex justify-between text-[11px] text-gray-500">
                      <span>Taxable subtotal: <b className="font-mono text-gray-700">₹{taxableAmount.toFixed(2)}</b></span>
                      <span>GST: <b className="font-mono text-gray-700">₹{calculatedTax.toFixed(2)}</b></span>
                    </div>
                  </div>
                </div>
              )}

              {/* Total Display */}
              <div className="bg-gray-900 text-white p-2.5 rounded-lg flex items-center justify-between border border-gray-800 shadow-xs">
                <div>
                  <span className="text-[10px] text-gray-400 font-medium block">{t('Total payable')}</span>
                  <span className="text-xl font-semibold font-mono tabular-nums leading-tight">₹{grandTotal.toFixed(2)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsSummaryPinned(prev => !prev)}
                    title={t('Hover or click to view MRP, discounts, GST & edit extra bill discount')}
                    className="no-theme-accent text-[10px] font-medium text-gray-300 hover:text-white bg-gray-800 hover:bg-gray-700 border border-gray-700 px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <LuChevronUp className={`w-[18px] h-[18px] transition-transform ${showBillBreakdown ? 'rotate-180' : ''}`} />
                    <span>{t('Details')}</span>
                  </button>
                  <span className="text-[11px] font-mono text-gray-300 bg-gray-800 border border-gray-700 px-2 py-0.5 rounded">
                    {cart.length} {cart.length === 1 ? t('item') : t('items')}
                  </span>
                </div>
              </div>
            </div>

            {/* Payment Mode Selector */}
            <div>
              <div className="grid grid-cols-2 xs:grid-cols-4 gap-1.5">
                {[
                  { id: 'Cash', icon: LuBanknote },
                  { id: 'UPI', icon: LuQrCode },
                  { id: 'Card', icon: LuCreditCard },
                  { id: 'Udhaar', icon: LuClock }
                ].map(mode => {
                  const Icon = mode.icon;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setPaymentMode(mode.id)}
                      className={`py-1.5 px-1 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        paymentMode === mode.id
                          ? 'bg-gray-900 text-white shadow-2xs'
                          : 'bg-white text-gray-600 border border-gray-200 theme-hover-item'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
                      <span>{mode.id}</span>
                    </button>
                  );
                })}
              </div>
            </div>

          </div>
        )}

        {/* Pinned Bottom Checkout/Update Action Button - ALWAYS VISIBLE */}
        {cart.length > 0 && (
          <div className="p-2.5 sm:p-3 bg-white border-t border-gray-200 shrink-0 z-10 shadow-xs">
            <button
              type="button"
              onClick={handleCheckout}
              disabled={isSubmitting}
              className={`w-full text-white font-medium py-2.5 px-3 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer disabled:opacity-50 ${
                editingInvoice 
                  ? 'theme-btn' 
                  : 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800'
              }`}
            >
              <LuCheck className="w-[18px] h-[18px]" />
              {isSubmitting 
                ? (editingInvoice ? t('Updating invoice...') : t('Generating receipt...')) 
                : (editingInvoice
                    ? t('Save & Update {{invoiceNumber}} (₹{{amount}})', { invoiceNumber: editingInvoice.invoiceNumber, amount: grandTotal.toFixed(2) })
                    : t('Charge ₹{{amount}} & print', { amount: grandTotal.toFixed(2) }))
              }
            </button>
          </div>
        )}

      </div>

      {/* Mobile Floating Cart Summary Drawer (< md) */}
      {cart.length > 0 && mobileTab === 'catalog' && (
        <div className="md:hidden fixed bottom-16 left-2.5 right-2.5 z-20">
          <div 
            onClick={() => setMobileTab('bill')}
            className="bg-gray-950/95 backdrop-blur-md text-white p-3 rounded-xl shadow-2xl flex items-center justify-between cursor-pointer border border-gray-800 transition-transform active:scale-[0.98]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gray-800 flex items-center justify-center text-white shrink-0">
                <LuShoppingBag className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold block truncate">
                  {t('{{count}} items in bill', { count: cart.reduce((c, i) => c + i.quantity, 0) })}
                </span>
                <span className="text-[11px] text-gray-400 font-mono truncate">
                  {t('Total')}: ₹{grandTotal.toFixed(2)}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 text-xs font-semibold text-emerald-400 bg-gray-800/90 px-3 py-1.5 rounded-lg border border-gray-700 shrink-0">
              <span>{t('View Bill & Pay')}</span>
              <LuChevronRight className="w-[18px] h-[18px]" />
            </div>
          </div>
        </div>
      )}

      {/* Sale Unit Picker Modal */}
      {(() => {
        const activeCartItem = cart.find((c) => (c.cartKey || c.id) === unitPickerCartKey);
        if (!activeCartItem) return null;
        return (
          <SaleUnitPickerModal
            isOpen
            productId={activeCartItem.id}
            productName={activeCartItem.name}
            variantId={activeCartItem.variantId}
            variantTitle={activeCartItem.variantTitle}
            trackingType={activeCartItem.trackingType}
            requiredQty={activeCartItem.quantity}
            initialSelectedIds={activeCartItem.unitIds || []}
            initialUnitSnapshots={activeCartItem.unitSnapshots || []}
            token={token}
            onClose={() => setUnitPickerCartKey('')}
            onConfirm={({ unitIds, unitSnapshots, avgCostPrice, selectedCount }) => {
              setCart((prev) => prev.map((c) => (
                (c.cartKey || c.id) === (activeCartItem.cartKey || activeCartItem.id)
                  ? {
                      ...c,
                      unitIds,
                      unitSnapshots,
                      quantity: selectedCount,
                      costPrice: avgCostPrice > 0 ? avgCostPrice : c.costPrice
                    }
                  : c
              )));
              setUnitPickerCartKey('');
            }}
          />
        );
      })()}

      {/* Camera QR & Barcode Scanner Modal */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            onScanSuccess={handleScanSuccess}
            products={products}
          />
        </Suspense>
      )}

      {/* Variant Selection Modal (When clicking a product with options/variants in POS) */}
      {variantModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full overflow-hidden flex flex-col my-auto border border-gray-200/80 max-h-[92vh] animate-scaleIn">
            
            {/* Modal Header */}
            <div className="bg-gray-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono text-gray-300 bg-gray-800 px-2 py-0.5 rounded border border-gray-700">
                  {t('Select variant')}
                </span>
                <h3 className="font-semibold text-sm mt-1 flex items-center gap-2 text-white">
                  <LuLayers className="w-[18px] h-[18px] text-gray-400" />
                  {variantModalProduct.name}
                </h3>
              </div>
              <button 
                onClick={() => setVariantModalProduct(null)} 
                className="text-gray-400 hover:text-white p-1 rounded-md transition-colors cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Modal Body: Available Combinations */}
            <div className="p-4 space-y-3 max-h-[65vh] overflow-y-auto">
              <p className="text-xs text-gray-500 font-medium">
                {t('Choose size, color, or option to add to the bill:')}
              </p>

              <div className="space-y-2">
                {variantModalProduct.variants?.filter(v => v.isActive !== false).map((v, idx) => {
                  const isTracked = isStockTrackedProduct(variantModalProduct) && v.trackQuantity !== false;
                  const vStock = Number.isFinite(Number(v.stock)) ? Number(v.stock) : 0;
                  const isOutOfStock = isTracked && vStock <= 0;
                  const hasDiscount = v.originalPrice && Number(v.originalPrice) > Number(v.sellingPrice);

                  return (
                    <div 
                      key={v.id || idx}
                      className={`p-3 rounded-lg border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 ${
                        isOutOfStock 
                          ? 'bg-gray-50 border-gray-200 opacity-60' 
                          : 'bg-white border-gray-200/80 theme-card-interactive'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-xs text-gray-900 flex items-center gap-1.5">
                            {v.options && Object.keys(v.options).length > 0 ? (
                              Object.entries(v.options).map(([optName, optVal], i) => {
                                const isColorOpt = variantModalProduct.options?.some(o => o.name?.toLowerCase() === optName?.toLowerCase() && o.type === 'color');
                                return (
                                  <span key={i} className="flex items-center gap-1">
                                    {isColorOpt && (
                                      <span 
                                        className="w-3 h-3 rounded-full border border-black/20 inline-block shrink-0 shadow-2xs" 
                                        style={{ backgroundColor: resolveColorHex(optVal) }} 
                                      />
                                    )}
                                    <span>{optVal}</span>
                                    {i < Object.entries(v.options).length - 1 && <span className="text-gray-400">/</span>}
                                  </span>
                                );
                              })
                            ) : (
                              v.title
                            )}
                          </span>
                          {(v.sku || v.barcode) && (
                            <span className="text-[10px] font-mono text-gray-400">
                              {v.sku ? `${t('SKU')}: ${v.sku}` : ''}
                              {v.sku && v.barcode ? ' • ' : ''}
                              {v.barcode ? `${t('Barcode')}: ${v.barcode}` : ''}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="font-semibold font-mono text-xs text-gray-900">
                            ₹{v.sellingPrice}
                          </span>
                          {hasDiscount && (
                            <span className="text-xs text-gray-400 line-through font-mono">
                              ₹{v.originalPrice}
                            </span>
                          )}
                          {v.discount > 0 && (
                            <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 rounded">
                              {t('{{pct}}% off', { pct: v.discount })}
                            </span>
                          )}
                          <span className="text-gray-300">•</span>
                          {isTracked ? (
                            <span className={`text-[11px] font-medium ${isOutOfStock ? 'text-rose-600 font-semibold' : 'text-gray-500'}`}>
                              {isOutOfStock ? `${vStock} • ${t('Out of stock')}` : t('{{stock}} in stock', { stock: vStock })}
                            </span>
                          ) : (
                            <span className="text-[11px] text-emerald-700 font-medium">{t('In stock')}</span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => addToCart(variantModalProduct, v)}
                        disabled={isOutOfStock}
                        className={`w-full sm:w-auto justify-center px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                          isOutOfStock
                            ? 'bg-gray-100 text-gray-400 cursor-not-allowed border border-gray-200'
                            : 'bg-gray-900 hover:bg-gray-800 text-white shadow-xs'
                        }`}
                      >
                        <LuPlus className="w-[18px] h-[18px]" />
                        {t('Add to bill')}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-gray-50/75 px-5 py-2.5 border-t border-gray-200/80 flex justify-end">
              <button
                type="button"
                onClick={() => setVariantModalProduct(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200/70 border border-gray-200 rounded-md transition-colors cursor-pointer"
              >
                {t('Close')}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Interactive Khata Management Modal (Opened directly by clicking Customer box or Open Khata) */}
      {isKhataModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-xl overflow-hidden max-h-[92vh] flex flex-col border border-gray-200/80 animate-scaleIn my-auto">
            {/* Modal Header */}
            <div className="bg-gray-900 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-gray-800 text-gray-300 flex items-center justify-center">
                  <LuBookOpen className="w-[18px] h-[18px] text-gray-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-sm">
                    {t('Customer khata ledger')}
                  </h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {t('Select customer, track udhaar balances, or open a new account')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsKhataModalOpen(false)}
                className="text-gray-400 hover:text-white p-1 rounded-md transition-colors cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex items-center border-b border-gray-200/80 bg-gray-50/75 px-3 sm:px-5 pt-2 gap-1.5 shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setKhataTab('list')}
                className={`pb-2 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  khataTab === 'list'
                    ? 'border-gray-900 text-gray-900 bg-white rounded-t-md -mb-px'
                    : 'border-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                <LuUser className="w-[18px] h-[18px]" /> {t('Select customer ({{count}})', { count: customers.length })}
              </button>
              <button
                type="button"
                onClick={() => setKhataTab('create')}
                className={`pb-2 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  khataTab === 'create'
                    ? 'border-gray-900 text-gray-900 bg-white rounded-t-md -mb-px'
                    : 'border-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                <LuPlus className="w-[18px] h-[18px]" /> {t('New account')}
              </button>
              {khataCustomer && (
                <button
                  type="button"
                  onClick={() => setKhataTab('ledger')}
                  className={`pb-2 px-3 text-xs font-medium border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                    khataTab === 'ledger'
                      ? 'border-gray-900 text-gray-900 bg-white rounded-t-md -mb-px'
                      : 'border-transparent text-gray-500 hover:text-gray-900'
                  }`}
                >
                  <LuBookOpen className="w-[18px] h-[18px]" /> {t('Passbook ({{name}})', { name: khataCustomer.name })}
                </button>
              )}
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5">
              {/* TAB 1: CUSTOMER LIST */}
              {khataTab === 'list' && (
                <div className="space-y-3">
                  {/* Search Bar & Fast Add Button */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        value={customerSearchTerm}
                        onChange={(e) => setCustomerSearchTerm(e.target.value)}
                        placeholder={t('Search name or phone number...')}
                        className="w-full pl-9 pr-7 py-1.5 bg-gray-50/50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:bg-white focus:border-gray-900 focus:outline-hidden"
                        autoFocus
                      />
                      {customerSearchTerm && (
                        <button
                          type="button"
                          onClick={() => setCustomerSearchTerm('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs cursor-pointer"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewCustomerForm(prev => ({ ...prev, name: customerSearchTerm }));
                        setKhataTab('create');
                      }}
                      className="bg-gray-900 hover:bg-gray-800 text-white font-medium text-xs px-3 py-1.5 rounded-lg flex items-center gap-1 shrink-0 cursor-pointer shadow-xs transition-colors"
                    >
                      <LuPlus className="w-[18px] h-[18px]" /> {t('New account')}
                    </button>
                  </div>

                  {/* Clear customer selection button if selected */}
                  {isRegisteredCustomerId(selectedCustomerId) && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId('');
                          setIsKhataModalOpen(false);
                        }}
                        className="text-xs font-medium text-gray-600 hover:text-gray-900 border border-gray-200 px-2.5 py-1 rounded-lg bg-gray-50 hover:bg-gray-100 cursor-pointer"
                      >
                        {t('Clear')}
                      </button>
                    </div>
                  )}

                  {/* Registered Khata Customers List */}
                  <div className="space-y-2 pt-1">
                    <p className="text-xs font-medium text-gray-500">
                      {t('Registered customer accounts ({{count}})', { count: filteredCustomers.length })}
                    </p>

                    {pagedModalCustomers.slice.length === 0 ? (
                      <div className="py-8 text-center bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
                        <LuUser className="w-7 h-7 mx-auto mb-1.5 text-gray-300" />
                        <p className="text-xs font-medium text-gray-600">
                          {customerSearchTerm ? t('No customer found matching "{{query}}"', { query: customerSearchTerm }) : t('No registered customer accounts yet')}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setNewCustomerForm(prev => ({ ...prev, name: customerSearchTerm }));
                            setKhataTab('create');
                          }}
                          className="mt-2.5 text-xs bg-gray-900 hover:bg-gray-800 text-white font-medium px-3 py-1.5 rounded-lg cursor-pointer shadow-xs inline-flex items-center gap-1"
                        >
                          <LuPlus className="w-[18px] h-[18px]" /> {t('Open new account')}
                        </button>
                      </div>
                    ) : (
                      <>
                        {pagedModalCustomers.slice.map(cust => {
                          const isSelected = (selectedCustomerId === cust.id || selectedCustomerId === cust._id);
                          return (
                            <div
                              key={cust.id || cust._id}
                              className={`p-3 rounded-lg border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 ${
                                isSelected
                                  ? 'theme-card-selected shadow-2xs'
                                  : 'border-gray-200/80 theme-card-interactive bg-white'
                              }`}
                            >
                              <div 
                                onClick={() => {
                                  setSelectedCustomerId(cust.id || cust._id);
                                  setIsKhataModalOpen(false);
                                }}
                                className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                              >
                                <div className="w-7 h-7 rounded-md bg-gray-100 border border-gray-200 text-gray-700 flex items-center justify-center font-medium text-xs shrink-0">
                                  {cust.name?.[0]?.toUpperCase() || 'C'}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="font-medium text-xs text-gray-900 truncate">{cust.name}</p>
                                    <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded shrink-0 ${
                                      cust.balance > 0 
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    }`}>
                                      {cust.balance > 0 ? t('₹{{amount}} udhaar', { amount: cust.balance }) : t('Settled (₹0)')}
                                    </span>
                                    {Number(cust.creditLimit) > 0 && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded shrink-0 bg-amber-50 text-amber-800 border border-amber-200">
                                        {t('Limit')}: ₹{cust.creditLimit}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-gray-400 font-mono flex items-center gap-1 mt-0.5">
                                    <LuPhone className="w-2.5 h-2.5 text-gray-400" /> {cust.phone || t('No phone')}
                                    {cust.address && ` • ${cust.address}`}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setKhataCustomer(cust);
                                    setKhataTab('ledger');
                                    loadKhataHistory(cust);
                                  }}
                                  className="text-[11px] text-gray-700 hover:bg-gray-100 border border-gray-200 px-2 py-1 rounded-md font-medium flex items-center gap-1 cursor-pointer transition-colors"
                                  title={t('View passbook history')}
                                >
                                  <LuBookOpen className="w-[18px] h-[18px] text-gray-500" /> {t('Ledger')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomerId(cust.id || cust._id);
                                    setIsKhataModalOpen(false);
                                  }}
                                  className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                                    isSelected 
                                      ? 'bg-gray-900 text-white' 
                                      : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
                                  }`}
                                >
                                  {isSelected ? t('Selected') : t('Select')}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        <Pagination
                          compact
                          currentPage={pagedModalCustomers.safePage}
                          totalItems={filteredCustomers.length}
                          pageSize={10}
                          onPageChange={setCustomerListPage}
                          label={t('customers')}
                          className="rounded-lg"
                        />
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: CREATE NEW KHATA ACCOUNT */}
              {khataTab === 'create' && (
                <form onSubmit={handleCreateCustomer} className="space-y-3.5 text-xs max-w-md mx-auto">
                  <div className="text-center pb-2">
                    <h4 className="font-semibold text-sm text-gray-900">{t('New khata account')}</h4>
                    <p className="text-[11px] text-gray-500 mt-0.5">{t('Enter customer details to open a dedicated credit ledger')}</p>
                  </div>

                  <div>
                    <label className="font-medium text-gray-700 block mb-1">
                      Customer name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={newCustomerForm.name}
                      onChange={(e) => setNewCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder={t('e.g. Ramesh Kumar')}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs text-gray-900 focus:border-gray-900 focus:outline-hidden"
                      autoFocus
                    />
                  </div>

                  <div>
                    <label className="font-medium text-gray-700 block mb-1">
                      Mobile phone number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={newCustomerForm.phone}
                      onChange={(e) => setNewCustomerForm(prev => ({ ...prev, phone: e.target.value }))}
                      placeholder={t('e.g. 9876543210')}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg font-mono text-xs text-gray-900 focus:border-gray-900 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="font-medium text-gray-700 block mb-1">
                      {t('Address (Optional)')}
                    </label>
                    <input
                      type="text"
                      value={newCustomerForm.address}
                      onChange={(e) => setNewCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                      placeholder={t('e.g. Main Market, Shop #4')}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs text-gray-900 focus:border-gray-900 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="font-medium text-gray-700 block mb-1 flex items-center justify-between">
                      <span>{t('Previous udhaar / opening balance')}</span>
                      <span className="text-[10px] text-gray-400 font-normal">{t('Optional')}</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-medium text-gray-400">₹</span>
                      <input
                        type="number"
                        step="any"
                        value={newCustomerForm.openingBalance}
                        onChange={(e) => setNewCustomerForm(prev => ({ ...prev, openingBalance: e.target.value }))}
                        placeholder="0"
                        className="w-full pl-7 pr-3 py-2 border border-gray-200 rounded-lg font-mono text-xs text-gray-900 focus:border-gray-900 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-medium text-gray-700 block mb-1 flex items-center justify-between">
                      <span>{t('Credit Limit (₹)')}</span>
                      <span className="text-[10px] text-gray-400 font-normal">{t('0 = No Limit')}</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-medium text-gray-400">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={newCustomerForm.creditLimit}
                        onChange={(e) => setNewCustomerForm(prev => ({ ...prev, creditLimit: e.target.value }))}
                        placeholder="0"
                        className="w-full pl-7 pr-3 py-2 border border-gray-200 rounded-lg font-mono text-xs text-gray-900 focus:border-gray-900 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setKhataTab('list')}
                      className="px-3 py-1.5 rounded-lg text-gray-700 font-medium hover:bg-gray-100 cursor-pointer text-xs transition-colors"
                    >
                      {t('Back to list')}
                    </button>
                    <button
                      type="submit"
                      disabled={isCreatingCustomer}
                      className="bg-gray-900 hover:bg-gray-800 text-white font-medium px-4 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs flex items-center gap-1.5 text-xs"
                    >
                      {isCreatingCustomer ? t('Opening khata...') : t('Save & select for bill')}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: CUSTOMER PASSBOOK LEDGER */}
              {khataTab === 'ledger' && khataCustomer && (
                <div className="space-y-4">
                  {/* Customer Banner */}
                  <div className="bg-gray-50 p-3.5 sm:p-4 rounded-xl border border-gray-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-medium text-gray-500">
                        {t('Total outstanding udhaar')}
                      </span>
                      <p className={`text-2xl font-semibold font-mono tabular-nums mt-0.5 ${khataCustomer.balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        ₹{khataCustomer.balance || 0}
                      </p>
                      <p className="text-xs font-medium text-gray-700 mt-1">
                        {khataCustomer.name} ({khataCustomer.phone || 'No phone'})
                      </p>
                    </div>

                    <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                      {khataCustomer.balance > 0 && khataCustomer.phone && (
                        <button
                          type="button"
                          onClick={() => handleSendReminder(khataCustomer)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                        >
                          <LuMessageSquare className="w-[18px] h-[18px]" /> {t('WhatsApp reminder')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(khataCustomer.id || khataCustomer._id);
                          setIsKhataModalOpen(false);
                        }}
                        className="bg-gray-900 hover:bg-gray-800 text-white px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer shadow-xs text-center transition-colors"
                      >
                        {t('Select for current bill')}
                      </button>
                    </div>
                  </div>

                  {/* Passbook Entries */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between pb-1 border-b border-gray-100">
                      <span className="text-xs font-medium text-gray-700">
                        {t('Passbook ledger entries ({{count}})', { count: khataHistory.length })}
                      </span>
                      <button
                        type="button"
                        onClick={() => setKhataTab('list')}
                        className="text-xs text-gray-600 hover:text-gray-900 hover:underline font-medium cursor-pointer"
                      >
                        {t('← Back to customer list')}
                      </button>
                    </div>

                    {loadingKhataHistory ? (
                      <SkeletonLedgerEntries count={4} />
                    ) : khataHistory.length === 0 ? (
                      <div className="py-8 text-center text-gray-400 text-xs bg-gray-50 rounded-xl">
                        {t('No previous transactions recorded in this khata account.')}
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {pagedModalKhata.slice.map((item, idx) => {
                          const isDebit = item.type === 'DEBIT';
                          return (
                            <div
                              key={item._id || item.id || idx}
                              className="p-2.5 rounded-lg border border-gray-200/80 bg-gray-50/60 flex items-center justify-between gap-3 text-xs hover:border-gray-300 transition-colors group"
                            >
                              <div className="flex items-center gap-2">
                                <div className={`p-1.5 rounded-md ${isDebit ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                  {isDebit ? <LuArrowUpRight className="w-[18px] h-[18px]" /> : <LuArrowDownLeft className="w-[18px] h-[18px]" />}
                                </div>
                                <div>
                                  <p className="font-medium text-gray-900">
                                    {item.note || (isDebit ? t('Udhaar bill (Naame)') : t('Payment received (Jama)'))}
                                  </p>
                                  <p className="text-[10px] text-gray-400">
                                    {new Date(item.date).toLocaleDateString()} {new Date(item.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    {item.referenceInvoice && ` • ${t('Ref')}: ${item.referenceInvoice}`}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <span className={`font-mono tabular-nums font-semibold text-sm ${isDebit ? 'text-rose-600' : 'text-emerald-700'}`}>
                                  {isDebit ? '+' : '-'}₹{item.amount}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteKhataEntry(item, e)}
                                  disabled={deletingKhataEntryId === (item.id || item._id)}
                                  className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-60 rounded transition-colors cursor-pointer"
                                  title={t('Delete entry (Naame/Jama entry delete karein)')}
                                >
                                  {deletingKhataEntryId === (item.id || item._id) ? (
                                    <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                                  ) : (
                                    <LuTrash2 className="w-[18px] h-[18px]" />
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        <Pagination
                          compact
                          currentPage={pagedModalKhata.safePage}
                          totalItems={khataHistory.length}
                          pageSize={10}
                          onPageChange={setKhataHistoryPage}
                          label={t('entries')}
                          className="rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-gray-50/75 px-4 sm:px-5 py-2.5 border-t border-gray-200/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
              {onNavigateTab ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsKhataModalOpen(false);
                    onNavigateTab('khata');
                  }}
                  className="text-xs text-gray-700 hover:text-gray-900 font-medium flex items-center gap-1 cursor-pointer hover:underline"
                >
                  <LuBookOpen className="w-[18px] h-[18px] text-gray-500" /> {t('Open full khata ledger screen →')}
                </button>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setIsKhataModalOpen(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200/70 border border-gray-200 rounded-md transition-colors cursor-pointer"
              >
                {t('Close')}
              </button>
            </div>
          </div>
        </div>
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
            ...pending.payload,
            ...approvalFields
          };
          setCreditApprovalState(null);
          await submitInvoiceWithCheck({
            ...pending,
            payload: approvedPayload
          });
        }}
      />

    </div>
  );
}
