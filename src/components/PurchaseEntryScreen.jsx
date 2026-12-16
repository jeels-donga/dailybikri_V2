import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import {
  LuSearch,
  LuCamera,
  LuTrash2,
  LuPlus,
  LuMinus,
  LuBuilding2,
  LuUserPlus,
  LuCalendar,
  LuTruck,
  LuCreditCard,
  LuBanknote,
  LuQrCode,
  LuClock,
  LuSave,
  LuLayers,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuLoaderCircle,
  LuPercent,
  LuIndianRupee,
  LuTag
} from 'react-icons/lu';
const BarcodeScannerModal = lazy(() => import('./BarcodeScannerModal'));
import Pagination, { paginate } from './Pagination';
import PurchaseUnitEntryPanel from './PurchaseUnitEntryPanel';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { VirtualizedList } from './common/VirtualizedList';
const AttachmentManager = lazy(() => import('./AttachmentManager'));
import { uploadPendingAttachments } from '../utils/attachments';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { PAYMENT_TERM_OPTIONS, computeDueDate, formatIsoDate } from '../../shared/invoiceAutomation';
import { PURCHASE_PAYMENT_MODES, computePurchaseBreakdown, resolvePurchaseDueDateOnEdit } from '../../shared/purchaseAutomation';
import {
  ID_PROOF_TYPES,
  WARRANTY_PRESETS,
  normalizeTrackingType,
  parseBulkIdentifierInput,
  resolveDefaultTrackingType,
  validateUnitIdentifiers
} from '../../shared/unitTracking';
import {
  PRODUCT_TYPE_OPTIONS,
  getProductTypeMeta,
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
  productTypeRequiresStock
} from '../../shared/productTypes';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const formatLocalDateTimeInput = (dateVal) => {
  const d = dateVal ? new Date(dateVal) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function PurchaseEntryScreen({
  products = [],
  suppliers = [],
  financialAccounts = [],
  settings = {},
  token,
  editingPurchase = null,
  onClearEdit,
  onRefresh,
  onPurchaseCreated,
  onPurchaseUpdated,
  onOpenPurchaseDoc,
  onSupplierCreated
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const isEditing = Boolean(editingPurchase);
  usePageHeader(
    isEditing ? t('Edit Purchase • {{purchaseNumber}}', { purchaseNumber: editingPurchase.purchaseNumber }) : t('New Purchase Entry'),
    t('Record supplier bills, update stock & cost price, and track Input GST & payables')
  );

  const [selectedSupplierId, setSelectedSupplierId] = useState('walk-in');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);

  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => formatLocalDateTimeInput(new Date()));
  const [paymentTerm, setPaymentTerm] = useState('Due on Receipt');
  const [dueDate, setDueDate] = useState(() => formatIsoDate(new Date()));
  const [dueDateManuallyEdited, setDueDateManuallyEdited] = useState(false);
  const [isInterState, setIsInterState] = useState(false);
  const [updateProductCost, setUpdateProductCost] = useState(true);

  const [items, setItems] = useState([]);
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPageSize, setItemsPageSize] = useState(10);
  const [productSearch, setProductSearch] = useState('');
  const [isProductSearchOpen, setIsProductSearchOpen] = useState(false);
  const [variantModalProduct, setVariantModalProduct] = useState(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerTargetRowKey, setScannerTargetRowKey] = useState('');

  // Discount & Freight
  const [discountType, setDiscountType] = useState('flat');
  const [discountValue, setDiscountValue] = useState('');
  const [shippingCharges, setShippingCharges] = useState('');
  const [shippingDetails, setShippingDetails] = useState('');
  const [notes, setNotes] = useState('');

  // Payment
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [utr, setUtr] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);

  // Modals & UI
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [isNewSupplierModalOpen, setIsNewSupplierModalOpen] = useState(false);
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [newSupForm, setNewSupForm] = useState({ name: '', companyName: '', phone: '', email: '', gstin: '', address: '' });
  const [createdSupplierFallback, setCreatedSupplierFallback] = useState(null);

  // Quick Add Product Modal
  const [isQuickProductOpen, setIsQuickProductOpen] = useState(false);
  const [isSavingQuickProduct, setIsSavingQuickProduct] = useState(false);
  const [quickProdForm, setQuickProdForm] = useState({
    name: '',
    productType: 'physical',
    barcode: '',
    hsnCode: '2106',
    category: 'General',
    unit: 'pcs',
    costPrice: '',
    sellingPrice: '',
    gstRate: 5,
    isTaxInclusive: false,
    trackingType: resolveDefaultTrackingType(settings?.businessType, settings?.businessCategory),
    defaultWarrantyMonths: 0
  });

  const productSearchContainerRef = useRef(null);
  const supplierDropdownRef = useRef(null);
  const purchaseDateInputRef = useRef(null);
  const dueDateInputRef = useRef(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    if (!dueDateManuallyEdited) {
      setDueDate(formatIsoDate(computeDueDate(purchaseDate, paymentTerm)));
    }
  }, [purchaseDate, paymentTerm, dueDateManuallyEdited]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (productSearchContainerRef.current && !productSearchContainerRef.current.contains(e.target)) {
        setIsProductSearchOpen(false);
      }
      if (supplierDropdownRef.current && !supplierDropdownRef.current.contains(e.target)) {
        setIsSupplierDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load editingPurchase or reset
  useEffect(() => {
    if (editingPurchase) {
      setSelectedSupplierId(editingPurchase.supplier?.id || 'walk-in');
      setSupplierInvoiceNumber(editingPurchase.supplierInvoiceNumber || '');
      setPurchaseDate(formatLocalDateTimeInput(editingPurchase.date || editingPurchase.createdAt));
      setPaymentTerm(editingPurchase.paymentTerm || 'Due on Receipt');
      const dueMeta = resolvePurchaseDueDateOnEdit({
        date: editingPurchase.date || editingPurchase.createdAt,
        paymentTerm: editingPurchase.paymentTerm || 'Due on Receipt',
        dueDate: editingPurchase.dueDate
      });
      setDueDate(dueMeta.dueDate);
      setDueDateManuallyEdited(dueMeta.isManual);
      setIsInterState(Boolean(editingPurchase.isInterState || editingPurchase.igst > 0));
      setUpdateProductCost(editingPurchase.updateProductCost !== false);
      setDiscountType(editingPurchase.discountType || 'flat');
      setDiscountValue(
        editingPurchase.discountValue > 0
          ? String(editingPurchase.discountValue)
          : (editingPurchase.discount > 0 ? String(editingPurchase.discount) : '')
      );
      setShippingCharges(editingPurchase.shippingCharges > 0 ? String(editingPurchase.shippingCharges) : '');
      setShippingDetails(editingPurchase.shippingDetails || '');
      setNotes(editingPurchase.notes || '');
      setPendingAttachments([]);
      setPaymentMode(editingPurchase.paymentMode || 'Cash');
      setPaymentAccountId(editingPurchase.paymentAccountId || editingPurchase.payments?.[0]?.accountId || '');
      setPaidAmount(editingPurchase.paidAmount !== undefined ? String(editingPurchase.paidAmount) : String(editingPurchase.grandTotal || 0));
      setPaidManuallyEdited(true);
      setUtr('');
      setPaymentNote('');

      setItems((editingPurchase.items || []).map((it, idx) => {
        const prod = products.find((p) => String(p.id || p._id) === String(it.id));
        const tType = normalizeTrackingType(prod?.trackingType || it.trackingType);
        const unitRows = Array.isArray(it.units) ? it.units : [];
        const bulkText = unitRows
          .map((u) => {
            if (tType === 'imei' && u?.srNo) {
              return [u.srNo, u.serialNumber || '', u.imei2 || ''].filter(Boolean).join(' | ');
            }
            return u?.imei2 ? `${u.serialNumber || ''} | ${u.imei2}` : (u?.serialNumber || '');
          })
          .filter(Boolean)
          .join('\n');
        return {
          rowKey: `${it.id || 'custom'}_${it.variantId || ''}_${idx}_${Date.now()}`,
          id: it.id || '',
          variantId: it.variantId || '',
          variantTitle: it.variantTitle || '',
          name: it.name || prod?.name || 'Item',
          hsnCode: it.hsnCode || prod?.hsnCode || '',
          sku: it.sku || prod?.sku || '',
          barcode: it.barcode || prod?.barcode || '',
          unit: it.unit || prod?.unit || 'pcs',
          quantity: Number(it.quantity) || 1,
          price: Number(it.price) || 0,
          mrp: Number(it.mrp) || Number(prod?.originalPrice) || 0,
          sellingPrice: Number(it.sellingPrice) || Number(prod?.sellingPrice) || 0,
          discount: Number(it.discount) || 0,
          gstRate: Number(it.gstRate) || 0,
          isTaxInclusive: it.isTaxInclusive !== undefined ? Boolean(it.isTaxInclusive) : false,
          batchNumber: it.batchNumber || '',
          expiryDate: it.expiryDate || '',
          trackingType: tType,
          condition: it.condition === 'used' ? 'used' : 'new',
          warrantyMonths: Number(it.warrantyMonths ?? prod?.defaultWarrantyMonths) || 0,
          units: unitRows,
          bulkText,
          showUnitPanel: tType !== 'none',
          updateCostPrice: it.updateCostPrice !== false,
          updateSellingPrice: Boolean(it.updateSellingPrice)
        };
      }));
    } else {
      resetForm();
    }
  }, [editingPurchase]);

  const resetForm = () => {
    setSelectedSupplierId('walk-in');
    setSupplierInvoiceNumber('');
    setPurchaseDate(formatLocalDateTimeInput(new Date()));
    setPaymentTerm('Due on Receipt');
    setDueDate(formatIsoDate(new Date()));
    setDueDateManuallyEdited(false);
    setIsInterState(false);
    setUpdateProductCost(true);
    setItems([]);
    setDiscountType('flat');
    setDiscountValue('');
    setShippingCharges('');
    setShippingDetails('');
    setNotes('');
    setPendingAttachments([]);
    setPaymentMode('Cash');
    setPaymentAccountId('');
    setPaidAmount('');
    setPaidManuallyEdited(false);
    setUtr('');
    setPaymentNote('');
  };

  const selectedSupplierObj = useMemo(() => {
    if (selectedSupplierId === 'walk-in') return null;
    return (
      suppliers.find((s) => String(s.id || s._id) === String(selectedSupplierId)) ||
      (createdSupplierFallback && String(createdSupplierFallback.id || createdSupplierFallback._id) === String(selectedSupplierId)
        ? createdSupplierFallback
        : null)
    );
  }, [selectedSupplierId, suppliers, createdSupplierFallback]);

  // Auto-detect inter-state when supplier GSTIN state code differs from store GSTIN state code
  useEffect(() => {
    if (editingPurchase) return;
    const storeState = String(settings?.gstin || '').trim().slice(0, 2);
    const supState = String(selectedSupplierObj?.gstin || '').trim().slice(0, 2);
    if (storeState.length === 2 && supState.length === 2) {
      setIsInterState(storeState !== supState);
    }
  }, [selectedSupplierObj?.gstin, settings?.gstin, editingPurchase]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.toLowerCase().trim();
    if (!q) return suppliers;
    return suppliers.filter((s) =>
      (s.name || '').toLowerCase().includes(q) ||
      (s.companyName || '').toLowerCase().includes(q) ||
      (s.phone || '').includes(q) ||
      (s.gstin || '').toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.toLowerCase().trim();
    if (!q) return products;
    return products.filter((p) => {
      const inMain =
        (p.name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q);
      const inVariants = (p.variants || []).some(
        (v) =>
          (v.title || '').toLowerCase().includes(q) ||
          (v.barcode || '').toLowerCase().includes(q) ||
          (v.sku || '').toLowerCase().includes(q)
      );
      return inMain || inVariants;
    });
  }, [products, productSearch]);

  const breakdown = useMemo(() => {
    return computePurchaseBreakdown({
      items,
      discount: discountType === 'flat' ? (Number(discountValue) || 0) : 0,
      discountType,
      discountValue: Number(discountValue) || 0,
      isInterState,
      shippingCharges: Number(shippingCharges) || 0
    });
  }, [items, discountType, discountValue, isInterState, shippingCharges]);

  useEffect(() => {
    if (!paidManuallyEdited) {
      const modeLower = paymentMode.toLowerCase();
      if (modeLower === 'credit' || modeLower === 'udhaar') {
        setPaidAmount('0');
      } else {
        setPaidAmount(String(breakdown.grandTotal));
      }
    }
  }, [breakdown.grandTotal, paymentMode, paidManuallyEdited]);

  const effectivePaidAmount = useMemo(() => {
    if (paidAmount === '') return paymentMode.toLowerCase() === 'credit' ? 0 : breakdown.grandTotal;
    return Math.max(0, Math.min(breakdown.grandTotal, Number(paidAmount) || 0));
  }, [paidAmount, breakdown.grandTotal, paymentMode]);

  const balanceDue = Math.max(0, Math.round((breakdown.grandTotal - effectivePaidAmount) * 100) / 100);

  const productsById = useMemo(() => {
    const map = new Map();
    (products || []).forEach((p) => {
      const pid = String(p.id || p._id || '');
      if (pid) map.set(pid, p);
    });
    return map;
  }, [products]);

  const addProductItem = (prod, variant = null, options = {}) => {
    const prodId = String(prod.id || prod._id || '');
    const activeVariants = Array.isArray(prod.variants)
      ? prod.variants.filter((v) => v.isActive !== false)
      : [];
    const effectiveVariant = variant || (prod.hasVariants && activeVariants.length > 0 ? activeVariants[0] : (prod.hasVariants && prod.variants?.length > 0 ? prod.variants[0] : null));
    const varId = effectiveVariant ? String(effectiveVariant.id || '') : '';
    const tType = normalizeTrackingType(prod.trackingType);
    const cost = effectiveVariant
      ? (Number(effectiveVariant.costPrice) > 0 ? Number(effectiveVariant.costPrice) : (Number(prod.costPrice) || Number(prod.wholesalePrice) || 0))
      : (Number(prod.costPrice) > 0 ? Number(prod.costPrice) : (Number(prod.wholesalePrice) || 0));
    const sellPrice = effectiveVariant ? (Number(effectiveVariant.sellingPrice) || 0) : (Number(prod.sellingPrice) || 0);
    const mrp = effectiveVariant ? (Number(effectiveVariant.originalPrice) || sellPrice) : (Number(prod.originalPrice) || sellPrice);
    const isInc = prod.isTaxInclusive !== undefined ? Boolean(prod.isTaxInclusive) : false;
    const defaultWarranty = Math.max(0, Number(effectiveVariant?.warrantyMonths ?? prod.defaultWarrantyMonths) || 0);

    setItems((prev) => {
      const allowMerge = tType === 'none' && !options.forceNewRow;
      const existingIdx = allowMerge
        ? prev.findIndex((it) => it.id === prodId && String(it.variantId || '') === varId)
        : -1;
      if (existingIdx >= 0) {
        return prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: (Number(it.quantity) || 0) + 1 } : it
        );
      }
      return [
        ...prev,
        {
          rowKey: `${prodId}_${varId}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          id: prodId,
          variantId: varId,
          variantTitle: effectiveVariant?.title || '',
          name: prod.name,
          hsnCode: prod.hsnCode || '',
          sku: effectiveVariant?.sku || prod.sku || '',
          barcode: effectiveVariant?.barcode || prod.barcode || '',
          unit: prod.unit || 'pcs',
          quantity: 1,
          price: cost,
          mrp,
          sellingPrice: sellPrice,
          discount: 0,
          gstRate: Number(prod.gstRate) || 0,
          isTaxInclusive: isInc,
          batchNumber: '',
          expiryDate: prod.expiryDate || '',
          trackingType: tType,
          condition: options.condition === 'used' ? 'used' : 'new',
          warrantyMonths: defaultWarranty,
          units: options.condition === 'used'
            ? [{ serialNumber: '', imei2: '', srNo: '', batteryHealth: '', grade: 'A', sellerName: '', sellerPhone: '', sellerIdProofType: ID_PROOF_TYPES[0], sellerIdProofNumber: '' }]
            : [],
          bulkText: '',
          showUnitPanel: tType !== 'none',
          updateCostPrice: true,
          updateSellingPrice: false
        }
      ];
    });
    setIsProductSearchOpen(false);
    setProductSearch('');
    setVariantModalProduct(null);
  };

  const handleSelectProductClick = (prod) => {
    if (prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 1) {
      setVariantModalProduct(prod);
      setIsProductSearchOpen(false);
    } else {
      addProductItem(prod, null);
    }
  };

  const handleBarcodeScan = (code) => {
    const clean = String(code || '').trim();
    if (!clean) return;

    if (scannerTargetRowKey) {
      setItems((prev) =>
        prev.map((it) => {
          if (it.rowKey !== scannerTargetRowKey) return it;
          const prod = productsById.get(String(it.id || ''));
          const tType = normalizeTrackingType(prod?.trackingType || it.trackingType);
          if (it.condition === 'used') {
            const first = (it.units && it.units[0]) || { serialNumber: '', imei2: '', srNo: '', batteryHealth: '', grade: 'A', sellerName: '', sellerPhone: '', sellerIdProofType: ID_PROOF_TYPES[0], sellerIdProofNumber: '' };
            const updatedFirst = !first.serialNumber
              ? { ...first, serialNumber: clean }
              : (tType === 'imei' && first.imei2 && !first.srNo ? { ...first, srNo: clean } : { ...first, imei2: clean });
            return {
              ...it,
              quantity: 1,
              units: [updatedFirst],
              bulkText: [updatedFirst.srNo, updatedFirst.serialNumber, updatedFirst.imei2].filter(Boolean).join(' | ')
            };
          }
          const nextText = it.bulkText ? `${it.bulkText.trim()}\n${clean}` : clean;
          const parsed = parseBulkIdentifierInput(nextText, tType);
          return {
            ...it,
            bulkText: nextText,
            units: parsed.entries.map((e) => ({
              serialNumber: e.serialNumber,
              imei2: e.imei2,
              srNo: e.srNo || '',
              batteryHealth: null,
              grade: '',
              sellerName: '',
              sellerPhone: '',
              sellerIdProofType: '',
              sellerIdProofNumber: ''
            })),
            showUnitPanel: true
          };
        })
      );
      showToast('success', t('Scanned "{{code}}" into row', { code: clean }));
      return;
    }

    const cleanLower = clean.toLowerCase();
    for (const p of products) {
      if ((p.barcode || '').toLowerCase() === cleanLower || (p.sku || '').toLowerCase() === cleanLower) {
        handleSelectProductClick(p);
        showToast('success', t('Added {{name}}', { name: p.name }));
        return;
      }
      const matchedVar = (p.variants || []).find(
        (v) => (v.barcode || '').toLowerCase() === cleanLower || (v.sku || '').toLowerCase() === cleanLower
      );
      if (matchedVar) {
        addProductItem(p, matchedVar);
        showToast('success', t('Added {{name}} ({{variant}})', { name: p.name, variant: matchedVar.title }));
        return;
      }
    }
    setQuickProdForm((prev) => ({ ...prev, barcode: code }));
    showToast('info', t('Barcode "{{code}}" not in catalog. You can quick-add it below.', { code }));
  };

  const handleAddCustomRow = () => {
    setItems((prev) => [
      ...prev,
      {
        rowKey: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        id: '',
        variantId: '',
        variantTitle: '',
        name: '',
        hsnCode: '',
        sku: '',
        barcode: '',
        unit: 'pcs',
        quantity: 1,
        price: 0,
        mrp: 0,
        sellingPrice: 0,
        discount: 0,
        gstRate: 0,
        isTaxInclusive: false,
        batchNumber: '',
        expiryDate: '',
        trackingType: 'none',
        condition: 'new',
        warrantyMonths: 0,
        units: [],
        bulkText: '',
        showUnitPanel: false,
        updateCostPrice: false,
        updateSellingPrice: false
      }
    ]);
  };

  const updateRowField = (rowKey, field, value) => {
    setItems((prev) =>
      prev.map((it) => (it.rowKey === rowKey ? { ...it, [field]: value } : it))
    );
  };

  const patchRow = (rowKey, patchObj) => {
    setItems((prev) =>
      prev.map((it) => (it.rowKey === rowKey ? { ...it, ...patchObj } : it))
    );
  };

  const handleVariantSwitch = (rowKey, nextVariantId) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.rowKey !== rowKey) return it;
        const prod = productsById.get(String(it.id || ''));
        const variant = (prod?.variants || []).find((v) => String(v.id) === String(nextVariantId));
        if (!variant) return it;
        const cost = Number(variant.costPrice) > 0
          ? Number(variant.costPrice)
          : (Number(prod?.costPrice) || Number(prod?.wholesalePrice) || it.price || 0);
        const sellPrice = Number(variant.sellingPrice) || it.sellingPrice || 0;
        const mrp = Number(variant.originalPrice) || sellPrice;
        return {
          ...it,
          variantId: String(variant.id),
          variantTitle: variant.title || '',
          sku: variant.sku || prod?.sku || '',
          barcode: variant.barcode || prod?.barcode || '',
          price: cost,
          sellingPrice: sellPrice,
          mrp,
          warrantyMonths: Number(variant.warrantyMonths ?? prod?.defaultWarrantyMonths ?? it.warrantyMonths) || 0
        };
      })
    );
  };

  const handleConditionChange = (rowKey, nextCond) => {
    const clean = nextCond === 'used' ? 'used' : 'new';
    setItems((prev) =>
      prev.map((it) => {
        if (it.rowKey !== rowKey) return it;
        if (clean === 'used') {
          const existingFirst = (it.units && it.units[0]) || {};
          const usedUnit = {
            serialNumber: existingFirst.serialNumber || '',
            imei2: existingFirst.imei2 || '',
            srNo: existingFirst.srNo || '',
            batteryHealth: existingFirst.batteryHealth ?? '',
            grade: existingFirst.grade || 'A',
            sellerName: existingFirst.sellerName || '',
            sellerPhone: existingFirst.sellerPhone || '',
            sellerIdProofType: existingFirst.sellerIdProofType || ID_PROOF_TYPES[0],
            sellerIdProofNumber: existingFirst.sellerIdProofNumber || ''
          };
          return {
            ...it,
            condition: 'used',
            quantity: 1,
            units: [usedUnit],
            bulkText: [usedUnit.srNo, usedUnit.serialNumber, usedUnit.imei2].filter(Boolean).join(' | '),
            showUnitPanel: true
          };
        }
        return {
          ...it,
          condition: 'new',
          showUnitPanel: true
        };
      })
    );
  };

  const handleCloneUsedRow = (sourceRow) => {
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.rowKey === sourceRow.rowKey);
      const clone = {
        ...sourceRow,
        rowKey: `${sourceRow.id || 'item'}_${sourceRow.variantId || ''}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        quantity: 1,
        condition: 'used',
        units: [{
          serialNumber: '',
          imei2: '',
          srNo: '',
          batteryHealth: '',
          grade: 'A',
          sellerName: '',
          sellerPhone: '',
          sellerIdProofType: ID_PROOF_TYPES[0],
          sellerIdProofNumber: ''
        }],
        bulkText: '',
        showUnitPanel: true
      };
      if (idx === -1) return [...prev, clone];
      return [...prev.slice(0, idx + 1), clone, ...prev.slice(idx + 1)];
    });
  };

  // Adds one used row per pasted/scanned line. An empty source row is replaced
  // by the pasted list so the user never ends up with a blank used line.
  const handleAddUsedRowsBulk = (sourceRow, entries) => {
    const validEntries = Array.isArray(entries) ? entries : [];
    if (validEntries.length === 0) return;
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.rowKey === sourceRow.rowKey);
      const sourceFirst = (sourceRow.units && sourceRow.units[0]) || {};
      const sourceEmpty = !String(sourceFirst.serialNumber || '').trim()
        && !String(sourceFirst.imei2 || '').trim()
        && !String(sourceFirst.srNo || '').trim();
      const stamp = Date.now();
      const newRows = validEntries.map((entry, i) => ({
        ...sourceRow,
        rowKey: `${sourceRow.id || 'item'}_${sourceRow.variantId || ''}_${stamp}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        quantity: 1,
        condition: 'used',
        units: [{
          serialNumber: entry.serialNumber,
          imei2: entry.imei2 || '',
          srNo: entry.srNo || '',
          batteryHealth: '',
          grade: 'A',
          sellerName: '',
          sellerPhone: '',
          sellerIdProofType: ID_PROOF_TYPES[0],
          sellerIdProofNumber: ''
        }],
        bulkText: [entry.srNo, entry.serialNumber, entry.imei2].filter(Boolean).join(' | '),
        showUnitPanel: true
      }));
      if (idx === -1) return [...prev, ...newRows];
      const before = sourceEmpty ? prev.slice(0, idx) : prev.slice(0, idx + 1);
      return [...before, ...newRows, ...prev.slice(idx + 1)];
    });
    showToast('success', t('Added {{count}} used phone(s)', { count: validEntries.length }));
  };

  const removeRow = (rowKey) => {
    setItems((prev) => prev.filter((it) => it.rowKey !== rowKey));
  };

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const handleCreateQuickSupplier = async (e) => {
    e.preventDefault();
    if (!newSupForm.name.trim()) {
      showToast('error', t('Supplier name is required'));
      return;
    }

    const supPayload = { ...newSupForm };
    const tempId = createOptimisticId('sup');
    const tempSup = {
      ...supPayload,
      id: tempId,
      balance: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setCreatedSupplierFallback(tempSup);
    setSelectedSupplierId(tempId);
    setIsNewSupplierModalOpen(false);
    setNewSupForm({ name: '', companyName: '', phone: '', email: '', gstin: '', address: '' });
    setIsSavingSupplier(false);
    showToast('success', t('Supplier "{{name}}" added', { name: tempSup.name }));
    if (onSupplierCreated) onSupplierCreated(tempSup);

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'suppliers',
          tempItem: tempSup,
          resolveServerItem: (d) => d?.supplier
        }
      ],
      request: async () => {
        const res = await apiClient.post('/api/suppliers', supPayload, {
          headers: getAuthHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'suppliers',
      errorMessage: t('Could not create supplier'),
      silentGlobalError: true,
      onCommit: (data) => {
        if (data?.supplier) {
          const realId = getEntityId(data.supplier);
          setCreatedSupplierFallback(data.supplier);
          setSelectedSupplierId((prev) => (prev === tempId ? realId : prev));
        }
      },
      onRollback: (msg) => {
        setCreatedSupplierFallback((prev) => (getEntityId(prev) === tempId ? null : prev));
        setSelectedSupplierId((prev) => (prev === tempId ? 'walk-in' : prev));
        showToast('error', msg || t('Could not create supplier'));
      }
    });
  };

  const handleCreateQuickProduct = async (e) => {
    e.preventDefault();
    if (!quickProdForm.name.trim()) {
      showToast('error', t('Product name is required'));
      return;
    }

    const costNum = Math.max(0, Number(quickProdForm.costPrice) || 0);
    const sellNum = Math.max(costNum, Number(quickProdForm.sellingPrice) || costNum);
    const qProdType = normalizeProductType(quickProdForm.productType);
    const qRequiresStock = productTypeRequiresStock(qProdType);
    const prodPayload = {
      name: quickProdForm.name.trim(),
      productType: qProdType,
      trackQuantity: qRequiresStock,
      barcode: quickProdForm.barcode.trim() || `DBP${Date.now().toString().slice(-8)}`,
      hsnCode: quickProdForm.hsnCode.trim() || getProductTypeMeta(qProdType).defaultHsn,
      category: quickProdForm.category.trim() || 'General',
      unit: quickProdForm.unit.trim() || 'pcs',
      costPrice: costNum,
      wholesalePrice: costNum,
      sellingPrice: sellNum,
      originalPrice: sellNum,
      gstRate: Number(quickProdForm.gstRate) || 0,
      isTaxInclusive: Boolean(quickProdForm.isTaxInclusive),
      taxType: quickProdForm.isTaxInclusive ? 'inclusive' : 'exclusive',
      trackingType: qRequiresStock ? normalizeTrackingType(quickProdForm.trackingType) : 'none',
      defaultWarrantyMonths: Number(quickProdForm.defaultWarrantyMonths) || 0,
      stock: 0
    };
    const tempId = createOptimisticId('prod');
    const tempProd = {
      ...prodPayload,
      id: tempId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    addProductItem(tempProd, null);
    setIsQuickProductOpen(false);
    setQuickProdForm({
      name: '',
      productType: 'physical',
      barcode: '',
      hsnCode: '2106',
      category: 'General',
      unit: 'pcs',
      costPrice: '',
      sellingPrice: '',
      gstRate: 5,
      isTaxInclusive: false,
      trackingType: resolveDefaultTrackingType(settings?.businessType, settings?.businessCategory),
      defaultWarrantyMonths: 0
    });
    setIsSavingQuickProduct(false);
    showToast('success', t('"{{name}}" added to catalog & purchase items', { name: tempProd.name }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'products',
          tempItem: tempProd,
          resolveServerItem: (d) => d?.product
        }
      ],
      request: async () => {
        const res = await apiClient.post('/api/products', prodPayload, {
          headers: getAuthHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'products',
      errorMessage: t('Failed to add product'),
      silentGlobalError: true,
      onCommit: (data) => {
        if (data?.product) {
          const realId = getEntityId(data.product);
          setItems((prev) =>
            prev.map((it) => (String(it.id || '') === tempId ? { ...it, id: realId } : it))
          );
        }
      },
      onRollback: (msg) => {
        setItems((prev) => prev.filter((it) => String(it.id || '') !== tempId));
        showToast('error', msg || t('Failed to add product'));
      }
    });
  };

  const handleSubmitPurchase = async (targetStatus = 'final') => {
    if (items.length === 0) {
      showToast('error', t('Add at least one item to save the purchase.'));
      return;
    }
    if (items.some((it) => !String(it.name || '').trim() || Number(it.quantity) <= 0)) {
      showToast('error', t('Every item must have a valid name and quantity > 0.'));
      return;
    }

    if (targetStatus !== 'DRAFT') {
      const seenIdentifiers = new Set();
      for (const it of items) {
        const prod = it.id ? productsById.get(String(it.id)) : null;
        const tType = normalizeTrackingType(prod?.trackingType || it.trackingType);
        if (tType === 'none') continue;

        const qty = Number(it.quantity);
        if (!Number.isInteger(qty) || qty <= 0) {
          showToast('error', t('Quantity for "{{name}}" must be a whole number.', { name: it.name }));
          return;
        }
        const unitEntries = Array.isArray(it.units) ? it.units : [];
        if (unitEntries.length !== qty) {
          showToast('error', t('Enter {{qty}} {{type}} number(s) for "{{name}}" before saving.', {
            qty,
            type: tType === 'imei' ? 'IMEI' : (tType === 'dual_serial' ? 'AC Serial' : 'Serial'),
            name: it.name
          }));
          return;
        }

        for (let idx = 0; idx < unitEntries.length; idx += 1) {
          const u = unitEntries[idx] || {};
          const check = validateUnitIdentifiers({
            trackingType: tType,
            serialNumber: u.serialNumber,
            imei2: u.imei2,
            srNo: u.srNo
          });
          if (!check.ok) {
            showToast('error', `${it.name} (#${idx + 1}): ${check.error}`);
            return;
          }
          if (seenIdentifiers.has(check.serialNumber) || (check.imei2 && seenIdentifiers.has(check.imei2)) || (check.srNo && seenIdentifiers.has(check.srNo))) {
            const dupCode = seenIdentifiers.has(check.serialNumber)
              ? check.serialNumber
              : (check.imei2 && seenIdentifiers.has(check.imei2) ? check.imei2 : check.srNo);
            showToast('error', t('Duplicate {{type}} "{{code}}" found across purchase rows.', {
              type: tType === 'imei' ? 'IMEI' : 'Serial',
              code: dupCode
            }));
            return;
          }
          seenIdentifiers.add(check.serialNumber);
          if (check.imei2) seenIdentifiers.add(check.imei2);
          if (check.srNo) seenIdentifiers.add(check.srNo);
        }
      }
    }

    if (isEditing && isOptimisticRecord(editingPurchase)) {
      showToast('error', t('Failed to save purchase'));
      return;
    }

    const isDraft = targetStatus === 'DRAFT';
    const editingTarget = editingPurchase;
    const editingId = editingTarget ? getEntityId(editingTarget) : '';
    const supplierPayload = selectedSupplierObj
      ? {
          id: getEntityId(selectedSupplierObj),
          name: selectedSupplierObj.name,
          phone: selectedSupplierObj.phone || '',
          email: selectedSupplierObj.email || '',
          gstin: selectedSupplierObj.gstin || '',
          address: selectedSupplierObj.address || ''
        }
      : {
          id: 'walk-in',
          name: 'Walk-in Supplier',
          phone: '',
          email: '',
          gstin: '',
          address: ''
        };

    const payloadItems = items.map((it) => {
      const prod = it.id ? productsById.get(String(it.id)) : null;
      const tType = normalizeTrackingType(prod?.trackingType || it.trackingType);
      return {
        id: it.id || '',
        variantId: it.variantId || '',
        variantTitle: it.variantTitle || '',
        name: it.name.trim(),
        hsnCode: it.hsnCode || '',
        sku: it.sku || '',
        barcode: it.barcode || '',
        unit: it.unit || 'pcs',
        quantity: Number(it.quantity) || 1,
        price: Number(it.price) || 0,
        mrp: Number(it.mrp) || 0,
        sellingPrice: Number(it.sellingPrice) || 0,
        discount: Number(it.discount) || 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: Boolean(it.isTaxInclusive),
        batchNumber: it.batchNumber || '',
        expiryDate: it.expiryDate || '',
        trackingType: tType,
        condition: it.condition === 'used' ? 'used' : 'new',
        warrantyMonths: Math.max(0, Math.floor(Number(it.warrantyMonths) || 0)),
        units: tType === 'none' ? [] : (Array.isArray(it.units) ? it.units : []),
        updateCostPrice: it.updateCostPrice !== false,
        updateSellingPrice: Boolean(it.updateSellingPrice)
      };
    });

    const resolvedAcc =
      !isDraft && effectivePaidAmount > 0 && paymentMode !== 'Credit'
        ? resolveSelectedAccountPayload(financialAccounts, paymentMode, paymentAccountId)
        : { paymentAccountId: '', paymentAccountName: '' };

    // Read the visible inputs too: some browsers update a date control without
    // emitting a React change event, which previously saved the old date.
    const domPurchaseDate = purchaseDateInputRef.current ? purchaseDateInputRef.current.value : null;
    const effectivePurchaseDate = domPurchaseDate !== null ? domPurchaseDate : purchaseDate;
    if (!effectivePurchaseDate) {
      showToast('error', t('Select a valid purchase date.'));
      return;
    }
    const domDueDate = dueDateInputRef.current ? dueDateInputRef.current.value : null;
    const effectiveDueDate = (domDueDate !== null ? domDueDate : dueDate)
      || formatIsoDate(computeDueDate(effectivePurchaseDate, paymentTerm));

    const payload = {
      supplier: supplierPayload,
      supplierInvoiceNumber: supplierInvoiceNumber.trim(),
      date: effectivePurchaseDate,
      dueDate: effectiveDueDate,
      paymentTerm,
      isInterState,
      updateProductCost,
      items: payloadItems,
      discountType,
      discountValue: Number(discountValue) || 0,
      discount: breakdown.discountAmount,
      shippingCharges: Number(shippingCharges) || 0,
      shippingDetails: shippingDetails.trim(),
      notes: notes.trim(),
      paymentMode,
      paymentAccountId: resolvedAcc.paymentAccountId,
      paymentAccountName: resolvedAcc.paymentAccountName,
      paidAmount: isDraft ? 0 : effectivePaidAmount,
      utr: utr.trim(),
      paymentNote: paymentNote.trim(),
      status: isDraft ? 'DRAFT' : undefined
    };

    const paidVal = isDraft ? 0 : effectivePaidAmount;
    const dueVal = isDraft ? breakdown.grandTotal : Math.max(0, breakdown.grandTotal - paidVal);
    const tempId = isEditing ? editingId : createOptimisticId('pur');
    const tempPurchase = isEditing
      ? {
          ...editingTarget,
          ...payload,
          id: tempId,
          _id: editingTarget._id || tempId,
          subtotal: breakdown.subtotal,
          cgst: breakdown.cgst,
          sgst: breakdown.sgst,
          igst: breakdown.igst,
          taxAmount: breakdown.totalTax,
          grandTotal: breakdown.grandTotal,
          paidAmount: paidVal,
          dueAmount: dueVal,
          status: isDraft ? 'DRAFT' : 'COMPLETED',
          paymentStatus: isDraft ? 'UNPAID' : dueVal <= 0 ? 'PAID' : paidVal > 0 ? 'PARTIAL' : 'UNPAID',
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: tempId,
          purchaseNumber: isDraft ? 'DRAFT-PENDING' : 'PO-PENDING',
          subtotal: breakdown.subtotal,
          cgst: breakdown.cgst,
          sgst: breakdown.sgst,
          igst: breakdown.igst,
          taxAmount: breakdown.totalTax,
          grandTotal: breakdown.grandTotal,
          paidAmount: paidVal,
          dueAmount: dueVal,
          status: isDraft ? 'DRAFT' : 'COMPLETED',
          paymentStatus: isDraft ? 'UNPAID' : dueVal <= 0 ? 'PAID' : paidVal > 0 ? 'PARTIAL' : 'UNPAID',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    const actions = [
      isEditing
        ? {
            type: 'update',
            domain: 'purchases',
            targetId: tempId,
            patch: tempPurchase,
            resolveServerItem: (d) => d?.purchase
          }
        : {
            type: 'create',
            domain: 'purchases',
            tempItem: tempPurchase,
            resolveServerItem: (d) => d?.purchase
          }
    ];

    if (!isDraft) {
      const oldMap = new Map();
      if (isEditing && editingTarget?.status !== 'DRAFT' && Array.isArray(editingTarget.items)) {
        editingTarget.items.forEach((it) => {
          if (!it.id || isOptimisticId(it.id)) return;
          const k = `${it.id}::${it.variantId || ''}`;
          oldMap.set(k, (oldMap.get(k) || 0) + (Number(it.quantity) || 0));
        });
      }
      const newMap = new Map();
      payloadItems.forEach((it) => {
        if (!it.id || isOptimisticId(it.id)) return;
        const k = `${it.id}::${it.variantId || ''}`;
        newMap.set(k, (newMap.get(k) || 0) + (Number(it.quantity) || 0));
      });
      const incItems = [];
      const decItems = [];
      new Set([...oldMap.keys(), ...newMap.keys()]).forEach((k) => {
        const diff = (newMap.get(k) || 0) - (oldMap.get(k) || 0);
        if (diff === 0) return;
        const [id, variantId] = k.split('::');
        if (diff > 0) incItems.push({ id, variantId, quantity: diff });
        else decItems.push({ id, variantId, quantity: Math.abs(diff) });
      });
      if (incItems.length > 0) {
        actions.push({ type: 'stockDelta', domain: 'products', items: incItems, direction: 1 });
      }
      if (decItems.length > 0) {
        actions.push({ type: 'stockDelta', domain: 'products', items: decItems, direction: -1 });
      }
    }

    const supId = String(supplierPayload.id || '');
    if (supId && supId !== 'walk-in' && !isOptimisticId(supId)) {
      const prevDue = isEditing && editingTarget?.status !== 'DRAFT' ? Number(editingTarget?.dueAmount) || 0 : 0;
      const nextDue = isDraft ? 0 : dueVal;
      const dueDelta = nextDue - prevDue;
      if (Math.abs(dueDelta) > 0.001) {
        actions.push({
          type: 'balanceDelta',
          domain: 'suppliers',
          targetId: supId,
          delta: dueDelta
        });
      }
    }

    const url = isEditing ? `/api/purchases/${editingId}` : '/api/purchases';
    const method = isEditing ? 'PUT' : 'POST';

    setIsSubmitting(false);
    if (isEditing) {
      showToast('success', t('Purchase {{purchaseNumber}} updated!', { purchaseNumber: tempPurchase.purchaseNumber || '' }));
      if (!isDraft) onOpenPurchaseDoc?.({ ...tempPurchase, _docKind: 'purchase' });
      if (onPurchaseUpdated) onPurchaseUpdated(tempPurchase);
      if (onClearEdit) onClearEdit();
    } else {
      showToast(
        'success',
        isDraft
          ? t('Purchase Draft {{purchaseNumber}} saved', { purchaseNumber: tempPurchase.purchaseNumber })
          : t('Purchase {{purchaseNumber}} saved & stock updated!', { purchaseNumber: tempPurchase.purchaseNumber })
      );
      resetForm();
      if (!isDraft) onOpenPurchaseDoc?.({ ...tempPurchase, _docKind: 'purchase' });
      if (onPurchaseCreated) onPurchaseCreated(tempPurchase);
    }

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          headers: getAuthHeaders(),
          data: payload,
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Failed to save purchase'),
      silentGlobalError: true,
      onCommit: (data) => {
        if (data?.purchase && !isDraft) {
          onOpenPurchaseDoc?.((prev) =>
            prev && getEntityId(prev) === tempId ? { ...data.purchase, _docKind: 'purchase' } : prev
          );
        }
        const savedId = getEntityId(data?.purchase || null) || (isEditing ? editingId : '');
        if (savedId && pendingAttachments.length > 0) {
          void uploadPendingAttachments({
            parentType: 'PURCHASE',
            parentId: savedId,
            token,
            items: pendingAttachments
          });
        }
      },
      onRollback: (msg) => {
        onOpenPurchaseDoc?.((prev) => (prev && getEntityId(prev) === tempId ? null : prev));
        showToast('error', msg || t('Failed to save purchase'));
      }
    });
  };

  const { slice: pagedItems, safePage: safeItemsPage } = paginate(items, itemsPage, itemsPageSize);

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-16 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2 text-xs font-semibold ${
          toast.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : toast.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {toast.type === 'error' ? <LuTriangleAlert className="w-[18px] h-[18px]" /> : <LuCircleCheckBig className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Action Bar */}
      {isEditing && onClearEdit && (
        <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={() => {
              onClearEdit();
              resetForm();
            }}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            {t('Cancel Edit')}
          </button>
        </div>
      )}

      {/* Supplier & Bill Meta Card */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Supplier Picker */}
          <div ref={supplierDropdownRef} className="relative lg:col-span-2">
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Supplier / Vendor')}
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsSupplierDropdownOpen((prev) => !prev)}
                className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-left flex items-center justify-between gap-2 hover:border-gray-300 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <LuBuilding2 className="w-[18px] h-[18px] text-gray-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-900 truncate">
                      {selectedSupplierObj ? selectedSupplierObj.name : t('Walk-in / Cash Supplier')}
                    </p>
                    <p className="text-[10px] text-gray-500 truncate font-mono">
                      {selectedSupplierObj
                        ? `${selectedSupplierObj.phone || t('No Phone')}${selectedSupplierObj.gstin ? ` • ${t('GSTIN')}: ${selectedSupplierObj.gstin}` : ''}`
                        : t('Select registered supplier for credit & GST ITC')}
                    </p>
                  </div>
                </div>
                {selectedSupplierObj && Number(selectedSupplierObj.balance) > 0 && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                    {t('Due')} ₹{Number(selectedSupplierObj.balance).toLocaleString('en-IN')}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsNewSupplierModalOpen(true)}
                title={t('Quick Add Supplier')}
                className="px-3 py-2.5 rounded-xl border border-gray-200 bg-white theme-hover-item text-gray-700 flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0"
              >
                <LuUserPlus className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">Add</span>
              </button>
            </div>

            {isSupplierDropdownOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-gray-200 rounded-xl shadow-xl z-30 overflow-hidden">
                <div className="p-2 border-b border-gray-100">
                  <div className="relative">
                    <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={supplierSearch}
                      onChange={(e) => setSupplierSearch(e.target.value)}
                      placeholder={t('Search supplier name, phone, GSTIN...')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-hidden"
                      autoFocus
                    />
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSupplierId('walk-in');
                      setIsSupplierDropdownOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs hover:bg-gray-50 flex items-center justify-between cursor-pointer border-b border-gray-100 ${
                      selectedSupplierId === 'walk-in' ? 'bg-gray-100 font-semibold' : ''
                    }`}
                  >
                    <span>{t('Walk-in / Cash Supplier')}</span>
                    <span className="text-[10px] text-gray-400">{t('Default')}</span>
                  </button>
                  <VirtualizedList
                    items={filteredSuppliers}
                    estimateSize={48}
                    getItemKey={(sup) => sup.id || sup._id}
                    ariaLabel={t('Suppliers')}
                    maxHeight="13rem"
                    renderItem={(sup) => {
                      const sid = String(sup.id || sup._id);
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSupplierId(sid);
                            setIsSupplierDropdownOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left text-xs hover:bg-gray-50 flex items-center justify-between gap-2 cursor-pointer border-b border-gray-100 ${
                            selectedSupplierId === sid ? 'bg-gray-100 font-semibold' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 truncate">{sup.name}</p>
                            <p className="text-[10px] text-gray-500 font-mono truncate">
                              {sup.phone || 'No Phone'}{sup.gstin ? ` • ${sup.gstin}` : ''}
                            </p>
                          </div>
                          {Number(sup.balance) > 0 && (
                            <span className="text-[10px] font-mono text-rose-600 font-semibold shrink-0">
                              ₹{Number(sup.balance).toLocaleString('en-IN')}
                            </span>
                          )}
                        </button>
                      );
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Supplier Bill No */}
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Supplier Bill / Challan No.')}
            </label>
            <input
              type="text"
              value={supplierInvoiceNumber}
              onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
              placeholder={t('e.g. SUP-2026-089')}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono focus:outline-hidden"
            />
          </div>

          {/* Purchase Date */}
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1 flex items-center gap-1">
              <LuCalendar className="w-[18px] h-[18px]" /> {t('Purchase Date')}
            </label>
            <input
              ref={purchaseDateInputRef}
              type="datetime-local"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              onInput={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono focus:outline-hidden"
            />
          </div>
        </div>

        {/* Second Row: Payment Term, Due Date, GST Mode, Update Cost Toggle */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2 border-t border-gray-100">
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1 flex items-center gap-1">
              <LuClock className="w-[18px] h-[18px]" /> {t('Payment Term')}
            </label>
            <select
              value={paymentTerm}
              onChange={(e) => {
                setPaymentTerm(e.target.value);
                setDueDateManuallyEdited(false);
              }}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
            >
              {PAYMENT_TERM_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Due Date')}
            </label>
            <input
              ref={dueDateInputRef}
              type="date"
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                setDueDateManuallyEdited(true);
              }}
              onInput={(e) => {
                setDueDate(e.target.value);
                setDueDateManuallyEdited(true);
              }}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono focus:outline-hidden"
            />
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl cursor-pointer">
              <span className="text-xs font-medium text-gray-700">{t('Inter-State Supply (IGST)')}</span>
              <input
                type="checkbox"
                checked={isInterState}
                onChange={(e) => setIsInterState(e.target.checked)}
                className="w-4 h-4 accent-gray-900 rounded cursor-pointer"
              />
            </label>
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl cursor-pointer">
              <span className="text-xs font-medium text-gray-700">{t('Update Catalog Cost Price')}</span>
              <input
                type="checkbox"
                checked={updateProductCost}
                onChange={(e) => setUpdateProductCost(e.target.checked)}
                className="w-4 h-4 accent-gray-900 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Add Items & Line Items Table */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div ref={productSearchContainerRef} className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={productSearch}
                  onFocus={() => setIsProductSearchOpen(true)}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setIsProductSearchOpen(true);
                  }}
                  placeholder={t('Search catalog product by name, barcode, or SKU...')}
                  className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setScannerTargetRowKey('');
                  setIsScannerOpen(true);
                }}
                title={t('Scan Barcode')}
                className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-gray-700 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              >
                <LuCamera className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">{t('Scan')}</span>
              </button>
            </div>

            {isProductSearchOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-gray-200 rounded-xl shadow-xl z-30 overflow-hidden">
                <div>
                  {filteredProducts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-gray-500">
                      {t('No matching products found. Use "Quick Add Product" or "Custom Item".')}
                    </div>
                  ) : (
                    <VirtualizedList
                      items={filteredProducts}
                      estimateSize={92}
                      getItemKey={(p) => String(p.id || p._id)}
                      ariaLabel={t('Products')}
                      maxHeight="16rem"
                      renderItem={(p) => {
                      const pid = String(p.id || p._id);
                      const pType = normalizeProductType(p.productType);
                      const isTracked = isStockTrackedProduct(p);
                      const cost = Number(p.costPrice) > 0 ? Number(p.costPrice) : (Number(p.wholesalePrice) || 0);
                      const activeVars = p.hasVariants && Array.isArray(p.variants)
                        ? p.variants.filter((v) => v.isActive !== false)
                        : [];
                      return (
                        <div className="px-3.5 py-2.5 hover:bg-gray-50 border-b border-gray-100">
                          <button
                            type="button"
                            onClick={() => handleSelectProductClick(p)}
                            className="w-full text-left flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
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
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-gray-900 truncate">
                                  {p.name}
                                  {pType !== 'physical' && (
                                    <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold">
                                      {t(getProductTypeShortLabel(pType))}
                                    </span>
                                  )}
                                  {p.hasVariants && (
                                    <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-blue-50 text-blue-700 border border-blue-200">
                                      {t('{{count}} variants', { count: p.variants?.length || 0 })}
                                    </span>
                                  )}
                                  {p.trackingType && p.trackingType !== 'none' && (
                                    <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-sky-50 text-sky-700 border border-sky-200 uppercase font-bold">
                                      {p.trackingType === 'imei'
                                        ? t('IMEI')
                                        : (p.trackingType === 'dual_serial' ? t('AC S/N') : t('Serial'))}
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10px] text-gray-500 font-mono truncate">
                                  {p.barcode || p.sku || t('No SKU')} • {isTracked ? `${t('Stock')}: ${p.stock || 0} ${t(p.unit || 'pcs')}` : t('No Stock Needed')} • {t('GST')} {p.gstRate || 0}%
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-mono font-bold text-gray-900">{t('Cost')} ₹{cost}</p>
                              <p className="text-[10px] font-mono text-gray-400">{t('Sell')} ₹{p.sellingPrice || 0}</p>
                            </div>
                          </button>
                          {activeVars.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {activeVars.map((v) => {
                                const vCost = Number(v.costPrice) > 0 ? Number(v.costPrice) : cost;
                                const vTracked = isTracked && v.trackQuantity !== false;
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => addProductItem(p, v)}
                                    className="px-2 py-0.5 text-[10px] font-medium bg-white hover:bg-gray-900 hover:text-white border border-gray-200 rounded-md transition-colors cursor-pointer flex items-center gap-1"
                                  >
                                    <span>{v.title}</span>
                                    <span className="opacity-75 font-mono">
                                      ₹{vCost}{vTracked ? ` • ${t('Stock')}: ${v.stock ?? 0}` : ''}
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
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsQuickProductOpen(true)}
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-gray-700 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
            >
              <LuTag className="w-[18px] h-[18px]" />
              <span>{t('Quick Add Product')}</span>
            </button>
            <button
              type="button"
              onClick={handleAddCustomRow}
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-gray-700 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
            >
              <LuPlus className="w-[18px] h-[18px]" />
              <span>{t('Custom Item')}</span>
            </button>
          </div>
        </div>

        {/* Items Table */}
        {items.length === 0 ? (
          <div className="border-2 border-dashed border-gray-200 rounded-2xl p-8 text-center text-gray-400 space-y-2">
            <LuLayers className="w-8 h-8 mx-auto opacity-60" />
            <p className="text-xs font-semibold text-gray-600">{t('No purchase items added yet')}</p>
            <p className="text-[11px]">{t('Search products above, scan a barcode, or add a custom purchase line item.')}</p>
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedItems.map((it, idx) => {
                const globalIdx = (safeItemsPage - 1) * itemsPageSize + idx;
                const prod = it.id ? productsById.get(String(it.id)) : null;
                const rowTracking = normalizeTrackingType(prod?.trackingType || it.trackingType);
                const isUnitTracked = rowTracking !== 'none';
                const isUsedRow = rowTracking === 'imei' && it.condition === 'used';
                const qty = Math.max(0, Number(it.quantity) || 0);
                const rate = Math.max(0, Number(it.price) || 0);
                const rawGross = qty * rate;
                const disc = Math.min(rawGross, Math.max(0, Number(it.discount) || 0));
                const net = Math.max(0, rawGross - disc);
                const gstRate = Math.max(0, Number(it.gstRate) || 0);
                const lineTax = gstRate > 0
                  ? (it.isTaxInclusive ? (net * gstRate) / (100 + gstRate) : net * (gstRate / 100))
                  : 0;
                const lineTotal = it.isTaxInclusive ? net : net + lineTax;
                const prodVariants = Array.isArray(prod?.variants)
                  ? prod.variants.filter((v) => v.isActive !== false || String(v.id) === String(it.variantId))
                  : [];
                return (
                  <div key={it.rowKey} className="p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-[11px] text-gray-400">{t('Item #{{num}}', { num: globalIdx + 1 })}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-gray-900">
                          ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeRow(it.rowKey)}
                          className="p-1 text-gray-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={it.name}
                      onChange={(e) => updateRowField(it.rowKey, 'name', e.target.value)}
                      placeholder={t('Item name')}
                      className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold"
                    />
                    {prod?.hasVariants && prodVariants.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={it.variantId || ''}
                          onChange={(e) => handleVariantSwitch(it.rowKey, e.target.value)}
                          className="flex-1 px-2 py-1.5 bg-purple-50 border border-purple-200 rounded-lg text-xs font-semibold text-purple-900"
                        >
                          {prodVariants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.title} ({t('Stock')}: {v.stock ?? 0}){v.isActive === false ? ` (${t('Disabled')})` : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => addProductItem(prod, null, { forceNewRow: true })}
                          className="px-2 py-1.5 rounded-lg border border-purple-200 bg-white text-purple-700 text-[11px] font-semibold cursor-pointer"
                          title={t('Add another variant row')}
                        >
                          <LuPlus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {isUnitTracked && (
                      <div className="flex flex-wrap items-center gap-2">
                        {rowTracking === 'imei' && (
                          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                            <button
                              type="button"
                              onClick={() => handleConditionChange(it.rowKey, 'new')}
                              className={`px-2.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                !isUsedRow ? 'bg-gray-900 text-white' : 'text-gray-600'
                              }`}
                            >
                              {t('New')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConditionChange(it.rowKey, 'used')}
                              className={`px-2.5 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                isUsedRow ? 'bg-amber-600 text-white' : 'text-gray-600'
                              }`}
                            >
                              {t('Used')}
                            </button>
                          </div>
                        )}
                        <select
                          value={it.warrantyMonths || 0}
                          onChange={(e) => updateRowField(it.rowKey, 'warrantyMonths', Number(e.target.value) || 0)}
                          className="px-2 py-1 bg-sky-50 border border-sky-200 rounded-lg text-[11px] font-semibold text-sky-900"
                        >
                          {WARRANTY_PRESETS.map((w) => (
                            <option key={w.months} value={w.months}>{t(w.label)}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    {!isUnitTracked && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="text"
                          value={it.hsnCode}
                          onChange={(e) => updateRowField(it.rowKey, 'hsnCode', e.target.value)}
                          placeholder={t('HSN')}
                          className="flex-1 min-w-[70px] px-2 py-1 bg-gray-50 border border-gray-200 rounded text-[11px] font-mono"
                        />
                        <input
                          type="text"
                          value={it.batchNumber}
                          onChange={(e) => updateRowField(it.rowKey, 'batchNumber', e.target.value)}
                          placeholder={t('Batch #')}
                          className="flex-1 min-w-[70px] px-2 py-1 bg-gray-50 border border-gray-200 rounded text-[11px] font-mono"
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-1">{t('Qty')}</label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isUsedRow}
                            onClick={() => updateRowField(it.rowKey, 'quantity', Math.max(1, qty - 1))}
                            className="p-1 rounded border border-gray-200 bg-white cursor-pointer disabled:opacity-40"
                          >
                            <LuMinus className="w-[18px] h-[18px]" />
                          </button>
                          <input
                            type="number"
                            min={isUnitTracked ? '1' : '0.01'}
                            step={isUnitTracked ? '1' : 'any'}
                            disabled={isUsedRow}
                            value={isUsedRow ? 1 : it.quantity}
                            onChange={(e) => updateRowField(it.rowKey, 'quantity', e.target.value)}
                            className="w-full px-1.5 py-1 text-center bg-gray-50 border border-gray-200 rounded font-mono font-semibold disabled:opacity-60"
                          />
                          <button
                            type="button"
                            disabled={isUsedRow}
                            onClick={() => updateRowField(it.rowKey, 'quantity', qty + 1)}
                            className="p-1 rounded border border-gray-200 bg-white cursor-pointer disabled:opacity-40"
                          >
                            <LuPlus className="w-[18px] h-[18px]" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-1">{t('Cost Rate (₹)')}</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={it.price}
                          onChange={(e) => updateRowField(it.rowKey, 'price', e.target.value)}
                          className="w-full px-2 py-1 bg-gray-50 border border-gray-200 rounded font-mono font-semibold text-right"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-1">{t('Disc (₹)')}</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={it.discount}
                          onChange={(e) => updateRowField(it.rowKey, 'discount', e.target.value)}
                          className="w-full px-2 py-1 bg-gray-50 border border-gray-200 rounded font-mono text-right"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-gray-500 mb-1">{t('Sell Price (₹)')}</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={it.sellingPrice}
                          onChange={(e) => {
                            updateRowField(it.rowKey, 'sellingPrice', e.target.value);
                            updateRowField(it.rowKey, 'updateSellingPrice', true);
                          }}
                          className="w-full px-2 py-1 bg-gray-50 border border-gray-200 rounded font-mono text-right"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-gray-500">{t('GST:')}</span>
                        <select
                          value={it.gstRate}
                          onChange={(e) => updateRowField(it.rowKey, 'gstRate', Number(e.target.value))}
                          className="px-1.5 py-1 bg-gray-50 border border-gray-200 rounded font-mono text-[11px]"
                        >
                          {[0, 5, 12, 18, 28].map((r) => (
                            <option key={r} value={r}>{r}%</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => updateRowField(it.rowKey, 'isTaxInclusive', !it.isTaxInclusive)}
                          className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                            it.isTaxInclusive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {it.isTaxInclusive ? t('Inc') : t('Exc')}
                        </button>
                      </div>
                      {lineTax > 0 && (
                        <span className="text-[10px] text-gray-400 font-mono">{t('Tax')} ₹{lineTax.toFixed(2)}</span>
                      )}
                    </div>
                    {isUnitTracked && (
                      <PurchaseUnitEntryPanel
                        row={it}
                        trackingType={rowTracking}
                        onUpdateRow={patchRow}
                        onOpenRowScanner={(rKey) => {
                          setScannerTargetRowKey(rKey);
                          setIsScannerOpen(true);
                        }}
                        onCloneUsedRow={handleCloneUsedRow}
                        onAddUsedRowsBulk={handleAddUsedRowsBulk}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5 min-w-[180px]">{t('Product / Description')}</th>
                    <th className="px-3 py-2.5 w-28">{t('Qty')}</th>
                    <th className="px-3 py-2.5 w-28">{t('Cost Rate (₹)')}</th>
                    <th className="px-3 py-2.5 w-24">{t('Disc (₹)')}</th>
                    <th className="px-3 py-2.5 w-32">{t('GST % & Mode')}</th>
                    <th className="px-3 py-2.5 w-24">{t('Sell Price (₹)')}</th>
                    <th className="px-3 py-2.5 text-right w-28">{t('Line Total')}</th>
                    <th className="px-2 py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedItems.map((it, idx) => {
                    const globalIdx = (safeItemsPage - 1) * itemsPageSize + idx;
                    const prod = it.id ? productsById.get(String(it.id)) : null;
                    const rowTracking = normalizeTrackingType(prod?.trackingType || it.trackingType);
                    const isUnitTracked = rowTracking !== 'none';
                    const isUsedRow = rowTracking === 'imei' && it.condition === 'used';
                    const qty = Math.max(0, Number(it.quantity) || 0);
                    const rate = Math.max(0, Number(it.price) || 0);
                    const rawGross = qty * rate;
                    const disc = Math.min(rawGross, Math.max(0, Number(it.discount) || 0));
                    const net = Math.max(0, rawGross - disc);
                    const gstRate = Math.max(0, Number(it.gstRate) || 0);
                    const lineTax = gstRate > 0
                      ? (it.isTaxInclusive ? (net * gstRate) / (100 + gstRate) : net * (gstRate / 100))
                      : 0;
                    const lineTotal = it.isTaxInclusive ? net : net + lineTax;
                    const prodVariants = Array.isArray(prod?.variants)
                      ? prod.variants.filter((v) => v.isActive !== false || String(v.id) === String(it.variantId))
                      : [];

                    return (
                      <React.Fragment key={it.rowKey}>
                        <tr className="hover:bg-gray-50/50">
                          <td className="px-3 py-2.5 font-mono text-gray-400">{globalIdx + 1}</td>
                          <td className="px-3 py-2.5 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={it.name}
                                onChange={(e) => updateRowField(it.rowKey, 'name', e.target.value)}
                                placeholder={t('Item name')}
                                className="w-full px-2 py-1 bg-gray-50 border border-gray-200 rounded-md text-xs font-semibold"
                              />
                              {isUnitTracked && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold uppercase shrink-0">
                                  {rowTracking === 'imei' ? t('IMEI') : t('Serial')}
                                </span>
                              )}
                            </div>

                            {prod?.hasVariants && prodVariants.length > 0 && (
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={it.variantId || ''}
                                  onChange={(e) => handleVariantSwitch(it.rowKey, e.target.value)}
                                  className="flex-1 px-2 py-1 bg-purple-50 border border-purple-200 rounded-md text-[11px] font-semibold text-purple-900"
                                >
                                  {prodVariants.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {v.title} ({t('Stock')}: {v.stock ?? 0}){v.isActive === false ? ` (${t('Disabled')})` : ''}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => addProductItem(prod, null, { forceNewRow: true })}
                                  className="px-1.5 py-1 rounded border border-purple-200 bg-white text-purple-700 hover:bg-purple-50 text-[10px] font-semibold cursor-pointer"
                                  title={t('Add another variant row')}
                                >
                                  <LuPlus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isUnitTracked ? (
                                <>
                                  {rowTracking === 'imei' && (
                                    <div className="inline-flex rounded-md border border-gray-200 bg-gray-50 p-0.5">
                                      <button
                                        type="button"
                                        onClick={() => handleConditionChange(it.rowKey, 'new')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                          !isUsedRow ? 'bg-gray-900 text-white' : 'text-gray-600'
                                        }`}
                                      >
                                        {t('New')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleConditionChange(it.rowKey, 'used')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                          isUsedRow ? 'bg-amber-600 text-white' : 'text-gray-600'
                                        }`}
                                      >
                                        {t('Used')}
                                      </button>
                                    </div>
                                  )}
                                  <select
                                    value={it.warrantyMonths || 0}
                                    onChange={(e) => updateRowField(it.rowKey, 'warrantyMonths', Number(e.target.value) || 0)}
                                    className="px-1.5 py-0.5 bg-sky-50 border border-sky-200 rounded text-[10px] font-semibold text-sky-900"
                                  >
                                    {WARRANTY_PRESETS.map((w) => (
                                      <option key={w.months} value={w.months}>{t(w.label)}</option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => updateRowField(it.rowKey, 'showUnitPanel', !it.showUnitPanel)}
                                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                                  >
                                    {it.showUnitPanel
                                      ? t('Hide Units')
                                      : (rowTracking === 'imei' ? t('Enter IMEI ({{count}})', { count: it.units?.length || 0 }) : t('Enter Serials ({{count}})', { count: it.units?.length || 0 }))}
                                  </button>
                                </>
                              ) : (
                                <>
                                  <input
                                    type="text"
                                    value={it.hsnCode}
                                    onChange={(e) => updateRowField(it.rowKey, 'hsnCode', e.target.value)}
                                    placeholder={t('HSN')}
                                    className="w-20 px-1.5 py-0.5 bg-gray-50 border border-gray-200 rounded text-[10px] font-mono"
                                  />
                                  <input
                                    type="text"
                                    value={it.batchNumber}
                                    onChange={(e) => updateRowField(it.rowKey, 'batchNumber', e.target.value)}
                                    placeholder={t('Batch #')}
                                    className="w-20 px-1.5 py-0.5 bg-gray-50 border border-gray-200 rounded text-[10px] font-mono"
                                  />
                                  {it.variantTitle && !prod?.hasVariants && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">
                                      {it.variantTitle}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isUsedRow}
                                onClick={() => updateRowField(it.rowKey, 'quantity', Math.max(1, qty - 1))}
                                className="p-1 rounded border border-gray-200 bg-white hover:bg-gray-100 cursor-pointer disabled:opacity-40"
                              >
                                <LuMinus className="w-[18px] h-[18px]" />
                              </button>
                              <input
                                type="number"
                                min={isUnitTracked ? '1' : '0.01'}
                                step={isUnitTracked ? '1' : 'any'}
                                disabled={isUsedRow}
                                value={isUsedRow ? 1 : it.quantity}
                                onChange={(e) => updateRowField(it.rowKey, 'quantity', e.target.value)}
                                className="w-14 px-1.5 py-1 text-center bg-gray-50 border border-gray-200 rounded font-mono font-semibold disabled:opacity-60"
                              />
                              <button
                                type="button"
                                disabled={isUsedRow}
                                onClick={() => updateRowField(it.rowKey, 'quantity', qty + 1)}
                                className="p-1 rounded border border-gray-200 bg-white hover:bg-gray-100 cursor-pointer disabled:opacity-40"
                              >
                                <LuPlus className="w-[18px] h-[18px]" />
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={it.price}
                              onChange={(e) => updateRowField(it.rowKey, 'price', e.target.value)}
                              className="w-24 px-2 py-1 bg-gray-50 border border-gray-200 rounded-md font-mono font-semibold text-right"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={it.discount}
                              onChange={(e) => updateRowField(it.rowKey, 'discount', e.target.value)}
                              className="w-20 px-2 py-1 bg-gray-50 border border-gray-200 rounded-md font-mono text-right"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1">
                              <select
                                value={it.gstRate}
                                onChange={(e) => updateRowField(it.rowKey, 'gstRate', Number(e.target.value))}
                                className="w-16 px-1.5 py-1 bg-gray-50 border border-gray-200 rounded font-mono text-[11px]"
                              >
                                {[0, 5, 12, 18, 28].map((r) => (
                                  <option key={r} value={r}>{r}%</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => updateRowField(it.rowKey, 'isTaxInclusive', !it.isTaxInclusive)}
                                className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                                  it.isTaxInclusive
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {it.isTaxInclusive ? t('Inc') : t('Exc')}
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={it.sellingPrice}
                              onChange={(e) => {
                                updateRowField(it.rowKey, 'sellingPrice', e.target.value);
                                updateRowField(it.rowKey, 'updateSellingPrice', true);
                              }}
                              title={t('Catalog selling price')}
                              className="w-20 px-2 py-1 bg-gray-50 border border-gray-200 rounded-md font-mono text-right"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-gray-900">
                            ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            {lineTax > 0 && (
                              <div className="text-[10px] font-normal text-gray-400">
                                {t('Tax')} ₹{lineTax.toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(it.rowKey)}
                              className="p-1.5 text-gray-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </td>
                        </tr>
                        {isUnitTracked && it.showUnitPanel !== false && (
                          <tr className="bg-slate-50/60">
                            <td colSpan={9} className="px-3 pb-3 pt-1">
                              <PurchaseUnitEntryPanel
                                row={it}
                                trackingType={rowTracking}
                                onUpdateRow={patchRow}
                                onOpenRowScanner={(rKey) => {
                                  setScannerTargetRowKey(rKey);
                                  setIsScannerOpen(true);
                                }}
                                onCloneUsedRow={handleCloneUsedRow}
                                onAddUsedRowsBulk={handleAddUsedRowsBulk}
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {items.length > itemsPageSize && (
              <Pagination
                currentPage={safeItemsPage}
                totalItems={items.length}
                pageSize={itemsPageSize}
                onPageChange={setItemsPage}
                onPageSizeChange={setItemsPageSize}
                label={t('items')}
              />
            )}
          </div>
        )}
      </div>

      {/* Bottom Grid: Charges & Payment Settlement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Discounts, Freight & Notes */}
        <div className="lg:col-span-7 bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
            {t('Discount, Freight & Remarks')}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                {t('Bill Discount')}
              </label>
              <div className="flex">
                <button
                  type="button"
                  onClick={() => setDiscountType(discountType === 'flat' ? 'percentage' : 'flat')}
                  className="px-2.5 py-2 bg-gray-100 border border-r-0 border-gray-200 rounded-l-xl text-xs font-semibold text-gray-700 cursor-pointer"
                >
                  {discountType === 'flat' ? <LuIndianRupee className="w-[18px] h-[18px]" /> : <LuPercent className="w-[18px] h-[18px]" />}
                </button>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-r-xl text-xs font-mono focus:outline-hidden"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1 flex items-center gap-1">
                <LuTruck className="w-[18px] h-[18px]" /> {t('Freight / Shipping (₹)')}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={shippingCharges}
                onChange={(e) => setShippingCharges(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                {t('LR / Transport Ref')}
              </label>
              <input
                type="text"
                value={shippingDetails}
                onChange={(e) => setShippingDetails(e.target.value)}
                placeholder={t('Vehicle / Courier / LR #')}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Purchase Notes')}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('Optional notes regarding stock quality, warranty, or supplier terms...')}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
            />
          </div>

          <Suspense fallback={null}>
            <AttachmentManager
              parentType="PURCHASE"
              parentId={isEditing ? getEntityId(editingPurchase) : ''}
              token={token}
              pending={pendingAttachments}
              onPendingChange={setPendingAttachments}
              onError={(msg) => showToast('error', msg)}
            />
          </Suspense>
        </div>

        {/* Right: Payment & Totals */}
        <div className="lg:col-span-5 bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="space-y-1.5 text-xs bg-gray-50 p-3.5 rounded-xl border border-gray-200">
            <div className="flex justify-between text-gray-600">
              <span>{t('Taxable Subtotal')}</span>
              <span className="font-mono font-semibold">₹{breakdown.subTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            {isInterState ? (
              <div className="flex justify-between text-gray-600">
                <span>{t('IGST (Input Tax Credit)')}</span>
                <span className="font-mono">₹{breakdown.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-gray-600">
                  <span>{t('CGST (Input Tax Credit)')}</span>
                  <span className="font-mono">₹{breakdown.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>{t('SGST (Input Tax Credit)')}</span>
                  <span className="font-mono">₹{breakdown.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              </>
            )}
            {breakdown.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>{t('Discount')}</span>
                <span className="font-mono">-₹{breakdown.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {breakdown.shippingFee > 0 && (
              <div className="flex justify-between text-gray-600">
                <span>{t('Freight / Shipping')}</span>
                <span className="font-mono">₹{breakdown.shippingFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-gray-200 pt-2 mt-1 text-base font-bold text-gray-950">
              <span>{t('Net Purchase Total')}</span>
              <span className="font-mono">₹{breakdown.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
          </div>

          {/* Payment Mode & Paid Amount */}
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                {t('Payment Mode')}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {PURCHASE_PAYMENT_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode);
                      setPaidManuallyEdited(false);
                    }}
                    className={`px-2 py-2 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                      paymentMode === mode
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-gray-50 text-gray-700 border-gray-200 theme-hover-item'
                    }`}
                  >
                    {mode === 'Cash' && <LuBanknote className="w-[18px] h-[18px]" />}
                    {mode === 'UPI' && <LuQrCode className="w-[18px] h-[18px]" />}
                    {mode === 'Card' && <LuCreditCard className="w-[18px] h-[18px]" />}
                    <span>{mode}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  {t('Paid Now (₹)')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={paidAmount}
                  onChange={(e) => {
                    setPaidAmount(e.target.value);
                    setPaidManuallyEdited(true);
                  }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono font-bold focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  {t('Balance Payable')}
                </label>
                <div className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold ${
                  balanceDue > 0 ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}>
                  ₹{balanceDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {effectivePaidAmount > 0 && paymentMode !== 'Credit' && (
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={paymentMode}
                accountId={paymentAccountId}
                onChangeAccountId={setPaymentAccountId}
              />
            )}

            {effectivePaidAmount > 0 && paymentMode !== 'Cash' && paymentMode !== 'Credit' && (
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={utr}
                  onChange={(e) => setUtr(e.target.value)}
                  placeholder={t('UTR / Cheque / Txn Ref')}
                  className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono"
                />
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder={t('Payment note')}
                  className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {!isEditing && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmitPurchase('DRAFT')}
                className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('Save as Draft / PO')}
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSubmitPurchase('final')}
              className="flex-1 py-2.5 px-4 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuSave className="w-[18px] h-[18px]" />}
              <span>{isEditing ? t('Update Purchase Invoice') : t('Save Purchase Invoice')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Variant Picker Modal */}
      {variantModalProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">{variantModalProduct.name}</h3>
                <p className="text-[11px] text-gray-500">{t('Select variant to purchase')}</p>
              </div>
              <button
                type="button"
                onClick={() => setVariantModalProduct(null)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-4 max-h-80 overflow-y-auto space-y-2">
              {(variantModalProduct.variants || []).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => addProductItem(variantModalProduct, v)}
                  className="w-full p-3 rounded-xl border border-gray-200 hover:border-gray-900 bg-gray-50/60 flex items-center justify-between text-left cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-bold text-gray-900">{v.title}</p>
                    <p className="text-[10px] text-gray-500 font-mono">
                      {t('Stock')}: {v.stock || 0} {v.barcode ? `• ${v.barcode}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-mono font-bold text-gray-900">
                      {t('Cost')} ₹{Number(v.costPrice) > 0 ? v.costPrice : (variantModalProduct.costPrice || 0)}
                    </p>
                    <p className="text-[10px] font-mono text-gray-400">{t('Sell')} ₹{v.sellingPrice}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Supplier Modal */}
      {isNewSupplierModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateQuickSupplier}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">{t('Quick Add Supplier')}</h3>
              <button
                type="button"
                onClick={() => setIsNewSupplierModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Supplier Name *')}</label>
                <input
                  type="text"
                  required
                  value={newSupForm.name}
                  onChange={(e) => setNewSupForm({ ...newSupForm, name: e.target.value })}
                  placeholder={t('e.g. Patel Wholesale Traders')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Phone')}</label>
                  <input
                    type="tel"
                    value={newSupForm.phone}
                    onChange={(e) => setNewSupForm({ ...newSupForm, phone: e.target.value })}
                    placeholder="9876543210"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('GSTIN')}</label>
                  <input
                    type="text"
                    value={newSupForm.gstin}
                    onChange={(e) => setNewSupForm({ ...newSupForm, gstin: e.target.value.toUpperCase() })}
                    placeholder={t('24AAAAA0000A1Z5')}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Address')}</label>
                <input
                  type="text"
                  value={newSupForm.address}
                  onChange={(e) => setNewSupForm({ ...newSupForm, address: e.target.value })}
                  placeholder={t('City / Market address')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsNewSupplierModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingSupplier}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingSupplier ? t('Saving...') : t('Save Supplier')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Add Product Modal */}
      {isQuickProductOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateQuickProduct}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">{t('Quick Add Catalog Product')}</h3>
                <p className="text-[11px] text-gray-500">{t('Creates item with 0 stock; Purchase Entry adds purchased qty.')}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickProductOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Product Type')}</label>
                <select
                  value={quickProdForm.productType}
                  onChange={(e) => {
                    const nextType = normalizeProductType(e.target.value);
                    const nextMeta = getProductTypeMeta(nextType);
                    setQuickProdForm((prev) => ({
                      ...prev,
                      productType: nextType,
                      trackingType: productTypeRequiresStock(nextType) ? prev.trackingType : 'none',
                      hsnCode: prev.hsnCode === '2106' || prev.hsnCode === '9983' || prev.hsnCode === '9973'
                        ? nextMeta.defaultHsn
                        : prev.hsnCode
                    }));
                  }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium"
                >
                  {PRODUCT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {t(opt.label)} ({t(opt.description)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Product Name *')}</label>
                <input
                  type="text"
                  required
                  value={quickProdForm.name}
                  onChange={(e) => setQuickProdForm({ ...quickProdForm, name: e.target.value })}
                  placeholder={t('e.g. Organic Almonds 500g')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Barcode')}</label>
                  <input
                    type="text"
                    value={quickProdForm.barcode}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, barcode: e.target.value })}
                    placeholder={t('Auto if empty')}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('HSN Code')}</label>
                  <input
                    type="text"
                    value={quickProdForm.hsnCode}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, hsnCode: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Cost Price (₹) *')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={quickProdForm.costPrice}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, costPrice: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Selling Price (₹) *')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={quickProdForm.sellingPrice}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, sellingPrice: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Category')}</label>
                  <input
                    type="text"
                    value={quickProdForm.category}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, category: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Unit')}</label>
                  <input
                    type="text"
                    value={quickProdForm.unit}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, unit: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('GST %')}</label>
                  <select
                    value={quickProdForm.gstRate}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, gstRate: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  >
                    {[0, 5, 12, 18, 28].map((r) => (
                      <option key={r} value={r}>{r}%</option>
                    ))}
                  </select>
                </div>
              </div>
              {productTypeRequiresStock(quickProdForm.productType) && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Track Serial / IMEI')}</label>
                  <select
                    value={quickProdForm.trackingType}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, trackingType: e.target.value })}
                    className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    <option value="none">{t('None (Standard)')}</option>
                    <option value="imei">{t('Mobile (SR No. / IMEI 1 / IMEI 2)')}</option>
                    <option value="dual_serial">{t('AC (Srno-Indoor & Srno-Outdoor)')}</option>
                    <option value="serial">{t('TV / Electronics (Serial No.)')}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Warranty')}</label>
                  <select
                    value={quickProdForm.defaultWarrantyMonths}
                    onChange={(e) => setQuickProdForm({ ...quickProdForm, defaultWarrantyMonths: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    {WARRANTY_PRESETS.map((w) => (
                      <option key={w.months} value={w.months}>{t(w.label)}</option>
                    ))}
                  </select>
                </div>
              </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsQuickProductOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingQuickProduct}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingQuickProduct ? t('Adding...') : t('Create & Add')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Barcode Scanner Modal */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            isOpen={isScannerOpen}
            onScanSuccess={handleBarcodeScan}
            products={products}
            onClose={() => {
              setIsScannerOpen(false);
              setScannerTargetRowKey('');
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
