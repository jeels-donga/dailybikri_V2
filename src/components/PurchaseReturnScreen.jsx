import React, { useState, useMemo, useEffect } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuPlus,
  LuSearch,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuLoaderCircle,
  LuSave,
  LuEye,
  LuHash
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import {
  PURCHASE_RETURN_MODES,
  PURCHASE_RETURN_REASONS,
  computePurchaseReturnBreakdown
} from '../../shared/purchaseAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId } from '../utils/liveSync';
import { formatWarrantyLabel, normalizeTrackingType } from '../../shared/unitTracking';
import { SkeletonUnitChips } from './common/Skeleton';
import { apiClient, getApiData } from '../utils/apiClient';

export default function PurchaseReturnScreen({
  purchaseReturns = [],
  purchases = [],
  products = [],
  suppliers = [],
  token,
  initialPurchase = null,
  onClearInitialPurchase,
  onPreviewDoc,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Purchase Return (Debit Note)', 'Return stock to suppliers, reverse Input GST, and adjust supplier payable balances');
  const nextReturnPreview = useMemo(() => {
    const n = (purchaseReturns?.length || 0) + 1;
    return `PR-${String(n).padStart(5, '0')}`;
  }, [purchaseReturns]);

  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [originalPurchaseId, setOriginalPurchaseId] = useState('');
  const [originalPurchaseNo, setOriginalPurchaseNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [supplierId, setSupplierId] = useState('walk-in');
  const [supplierName, setSupplierName] = useState('Walk-in Supplier');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');

  const [rows, setRows] = useState([]);
  const [returnReason, setReturnReason] = useState(PURCHASE_RETURN_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [refundMode, setRefundMode] = useState('Adjust Payable');
  const [adjustLedger, setAdjustLedger] = useState(true);
  const [isInterState, setIsInterState] = useState(false);

  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerPage, setPickerPage] = useState(1);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  const [historySearch, setHistorySearch] = useState('');
  const [historyDateRange, setHistoryDateRange] = useState('all');
  const [historyCustomStartDate, setHistoryCustomStartDate] = useState('');
  const [historyCustomEndDate, setHistoryCustomEndDate] = useState('');
  const [historySupplierFilters, setHistorySupplierFilters] = useState([]);
  const [historyRefundModes, setHistoryRefundModes] = useState([]);
  const [historyReasonFilters, setHistoryReasonFilters] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  const [deletingReturn, setDeletingReturn] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  };

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  useEffect(() => {
    setHistoryPage(1);
  }, [historySearch]);

  useEffect(() => {
    setPickerPage(1);
  }, [pickerSearch]);

  const getPreviousReturnQty = (purNum, itemId, variantId, itemName) => {
    if (!purNum) return 0;
    let total = 0;
    (purchaseReturns || []).forEach((ret) => {
      if ((ret.originalPurchaseNumber || '').toLowerCase() === purNum.toLowerCase()) {
        (ret.items || []).forEach((ri) => {
          const sameId = itemId && ri.id && String(ri.id) === String(itemId);
          const sameVar = String(ri.variantId || '') === String(variantId || '');
          const sameName = !itemId && (ri.name || '').toLowerCase() === (itemName || '').toLowerCase();
          if ((sameId && sameVar) || sameName) {
            total += Number(ri.quantity) || 0;
          }
        });
      }
    });
    return total;
  };

  const getAuthTokenHeaders = () => {
    const authToken = localStorage.getItem('ezo_token');
    return authToken ? { Authorization: `Bearer ${authToken}` } : {};
  };

  const fetchReturnableUnitsForRow = async (rowKey, productId, variantId = '', purchaseId = '', purchaseUnitRefs = []) => {
    if (!productId) return;
    setRows((prev) => prev.map((row) => (row.rowKey === rowKey ? { ...row, unitsLoading: true } : row)));
    try {
      const params = new URLSearchParams({
        productId: String(productId),
        status: 'in_stock'
      });
      if (variantId) params.set('variantId', String(variantId));
      const { ok, data } = await fetchAllPages(`/api/inventory-units?${params.toString()}`, 'units', {
        headers: getAuthTokenHeaders()
      });
      let list = ok && data.success && Array.isArray(data.units) ? data.units : [];
      if (purchaseId) {
        const refIdSet = new Set((purchaseUnitRefs || []).map((u) => String(u?.unitId || '')).filter(Boolean));
        const refSerialSet = new Set((purchaseUnitRefs || []).map((u) => String(u?.serialNumber || '')).filter(Boolean));
        const fromPurchase = list.filter(
          (u) => String(u.purchaseId || '') === String(purchaseId) || refIdSet.has(String(u.id || u._id || '')) || refSerialSet.has(String(u.serialNumber || ''))
        );
        if (fromPurchase.length > 0) list = fromPurchase;
      }
      setRows((prev) => prev.map((row) => (
        row.rowKey === rowKey ? { ...row, availableUnits: list, unitsLoading: false } : row
      )));
    } catch {
      setRows((prev) => prev.map((row) => (row.rowKey === rowKey ? { ...row, unitsLoading: false } : row)));
    }
  };

  const toggleReturnUnit = (rowKey, unitObj) => {
    const uid = String(unitObj?.id || unitObj?._id || '');
    if (!uid) return;
    setRows((prev) => prev.map((row) => {
      if (row.rowKey !== rowKey) return row;
      const maxRet = row.purchasedQty > 0 ? Math.max(0, row.purchasedQty - row.previousReturn) : Infinity;
      const currentIds = Array.isArray(row.selectedUnitIds) ? row.selectedUnitIds : [];
      const exists = currentIds.includes(uid);
      if (!exists && currentIds.length >= maxRet) return row;
      const nextIds = exists ? currentIds.filter((id) => id !== uid) : [...currentIds, uid];
      const unitMap = new Map((row.availableUnits || []).map((u) => [String(u.id || u._id || ''), u]));
      const nextSnapshots = nextIds
        .map((id) => unitMap.get(id))
        .filter(Boolean)
        .map((u) => ({
          unitId: String(u.id || u._id),
          serialNumber: u.serialNumber,
          imei2: u.imei2 || '',
          srNo: u.srNo || '',
          condition: u.condition || 'new',
          grade: u.grade || '',
          warrantyMonths: Number(u.warrantyMonths) || 0
        }));
      return {
        ...row,
        selectedUnitIds: nextIds,
        unitSnapshots: nextSnapshots,
        returnQty: nextIds.length
      };
    }));
  };

  const handleCatalogSelectWithTracking = (rowKey, prodId) => {
    handleSelectCatalogProduct(rowKey, prodId);
    const pMatch = (products || []).find((p) => String(p.id || p._id || '') === String(prodId));
    const tType = normalizeTrackingType(pMatch?.trackingType || 'none');
    const isTracked = tType === 'imei' || tType === 'serial';
    const activeVars = pMatch?.hasVariants && Array.isArray(pMatch.variants)
      ? pMatch.variants.filter((v) => v.isActive !== false)
      : [];
    const firstVar = activeVars[0] || null;
    setRows((prev) => prev.map((row) => {
      if (row.rowKey !== rowKey) return row;
      return {
        ...row,
        trackingType: tType,
        isTracked,
        variantId: firstVar ? String(firstVar.id || '') : '',
        variantTitle: firstVar ? String(firstVar.title || '') : '',
        rate: firstVar && Number(firstVar.costPrice) > 0 ? Number(firstVar.costPrice) : row.rate,
        availableUnits: [],
        selectedUnitIds: [],
        unitSnapshots: [],
        returnQty: isTracked ? 0 : row.returnQty,
        unitsLoading: isTracked
      };
    }));
    if (isTracked && prodId) {
      fetchReturnableUnitsForRow(rowKey, prodId, firstVar ? String(firstVar.id || '') : '', '', []);
    }
  };

  const handleManualVariantChange = (rowKey, prodId, newVarId) => {
    const pMatch = (products || []).find((p) => String(p.id || p._id || '') === String(prodId));
    const vMatch = pMatch?.variants?.find((v) => String(v.id || '') === String(newVarId));
    const tType = normalizeTrackingType(pMatch?.trackingType || 'none');
    const isTracked = tType === 'imei' || tType === 'serial';
    setRows((prev) => prev.map((row) => (
      row.rowKey === rowKey
        ? {
            ...row,
            variantId: newVarId,
            variantTitle: vMatch ? vMatch.title : '',
            rate: vMatch && Number(vMatch.costPrice) > 0 ? Number(vMatch.costPrice) : row.rate,
            availableUnits: [],
            selectedUnitIds: [],
            unitSnapshots: [],
            returnQty: isTracked ? 0 : row.returnQty,
            unitsLoading: isTracked
          }
        : row
    )));
    if (isTracked && prodId) {
      fetchReturnableUnitsForRow(rowKey, prodId, newVarId, '', []);
    }
  };

  const loadPurchaseIntoForm = (pur) => {
    if (!pur) return;
    const purId = String(pur.id || pur._id || '');
    setOriginalPurchaseId(purId);
    setOriginalPurchaseNo(pur.purchaseNumber || '');
    setPurchaseDate(pur.date ? new Date(pur.date).toISOString().split('T')[0] : '');
    setSupplierId(pur.supplier?.id || 'walk-in');
    setSupplierName(pur.supplier?.name || 'Walk-in Supplier');
    setSupplierPhone(pur.supplier?.phone || '');
    setSupplierGstin(pur.supplier?.gstin || '');
    setIsInterState(Boolean(pur.isInterState || pur.igst > 0));

    const loadedRows = (pur.items || []).map((it, idx) => {
      const purchasedQty = Number(it.quantity) || 1;
      const prevRet = getPreviousReturnQty(pur.purchaseNumber, it.id, it.variantId, it.name);
      const remainingQty = Math.max(0, purchasedQty - prevRet);
      const prodMatch = (products || []).find((p) => String(p.id || p._id || '') === String(it.id || ''));
      const tType = normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none');
      const isTracked = tType === 'imei' || tType === 'serial';
      return {
        rowKey: `${it.id || 'item'}_${it.variantId || ''}_${idx}_${Date.now()}`,
        id: it.id || '',
        variantId: it.variantId || '',
        variantTitle: it.variantTitle || '',
        name: it.name || '',
        hsnCode: it.hsnCode || '',
        trackingType: tType,
        isTracked,
        purchaseUnitRefs: Array.isArray(it.units) ? it.units : [],
        availableUnits: [],
        selectedUnitIds: [],
        unitSnapshots: [],
        unitsLoading: isTracked,
        purchasedQty,
        previousReturn: prevRet,
        returnQty: isTracked ? 0 : (remainingQty > 0 ? remainingQty : 0),
        rate: Number(it.price) || 0,
        discount: 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: it.isTaxInclusive !== undefined ? Boolean(it.isTaxInclusive) : false
      };
    });
    setRows(loadedRows);
    setRefundMode((Number(pur.dueAmount) > 0 && pur.supplier?.id && pur.supplier.id !== 'walk-in') ? 'Adjust Payable' : 'Debit Note');
    setAdjustLedger(Boolean(pur.supplier?.id && pur.supplier.id !== 'walk-in'));
    setIsPickerOpen(false);
    loadedRows.forEach((row) => {
      if (row.isTracked && row.id) {
        fetchReturnableUnitsForRow(row.rowKey, row.id, row.variantId, purId, row.purchaseUnitRefs);
      }
    });
  };

  useEffect(() => {
    if (initialPurchase) {
      loadPurchaseIntoForm(initialPurchase);
    }
  }, [initialPurchase]);

  const handleResetForm = () => {
    setReturnDate(new Date().toISOString().split('T')[0]);
    setOriginalPurchaseId('');
    setOriginalPurchaseNo('');
    setPurchaseDate('');
    setSupplierId('walk-in');
    setSupplierName('Walk-in Supplier');
    setSupplierPhone('');
    setSupplierGstin('');
    setRows([]);
    setReturnReason(PURCHASE_RETURN_REASONS[0]);
    setCustomReason('');
    setRemarks('');
    setRefundMode('Adjust Payable');
    setAdjustLedger(true);
    setIsInterState(false);
    if (onClearInitialPurchase) onClearInitialPurchase();
  };

  const handleLookupPurchase = () => {
    const q = originalPurchaseNo.trim().toLowerCase();
    if (!q) {
      setIsPickerOpen(true);
      return;
    }
    const found = purchases.find(
      (p) =>
        (p.purchaseNumber || '').toLowerCase() === q ||
        (p.supplierInvoiceNumber || '').toLowerCase() === q
    );
    if (found) {
      loadPurchaseIntoForm(found);
      showToast('success', t('Loaded {{purchaseNumber}}', { purchaseNumber: found.purchaseNumber }));
    } else {
      setPickerSearch(originalPurchaseNo);
      setIsPickerOpen(true);
    }
  };

  const handleAddProductRow = () => {
    const firstProd = products[0];
    setRows((prev) => [
      ...prev,
      {
        rowKey: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        id: firstProd ? (firstProd.id || firstProd._id) : '',
        variantId: '',
        variantTitle: '',
        name: firstProd ? firstProd.name : '',
        hsnCode: firstProd?.hsnCode || '',
        purchasedQty: 0,
        previousReturn: 0,
        returnQty: 1,
        rate: firstProd ? (Number(firstProd.costPrice) || Number(firstProd.wholesalePrice) || 0) : 0,
        discount: 0,
        gstRate: firstProd ? Number(firstProd.gstRate) || 0 : 0,
        isTaxInclusive: false
      }
    ]);
  };

  const updateRowField = (rowKey, field, val) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, [field]: val } : r))
    );
  };

  const handleSelectCatalogProduct = (rowKey, productId) => {
    const prod = products.find((p) => String(p.id || p._id) === String(productId));
    if (!prod) return;
    setRows((prev) =>
      prev.map((r) =>
        r.rowKey === rowKey
          ? {
              ...r,
              id: prod.id || prod._id,
              variantId: '',
              variantTitle: '',
              name: prod.name,
              hsnCode: prod.hsnCode || '',
              rate: Number(prod.costPrice) || Number(prod.wholesalePrice) || 0,
              gstRate: Number(prod.gstRate) || 0
            }
          : r
      )
    );
  };

  const handleSelectSupplier = (supId) => {
    if (supId === 'walk-in') {
      setSupplierId('walk-in');
      setSupplierName('Walk-in Supplier');
      setSupplierPhone('');
      setSupplierGstin('');
      return;
    }
    const sup = suppliers.find((s) => String(s.id || s._id) === String(supId));
    if (sup) {
      setSupplierId(sup.id || sup._id);
      setSupplierName(sup.name);
      setSupplierPhone(sup.phone || '');
      setSupplierGstin(sup.gstin || '');
    }
  };

  const breakdown = useMemo(() => {
    const activeItems = rows
      .filter((r) => Number(r.returnQty) > 0)
      .map((r) => ({
        ...r,
        quantity: Number(r.returnQty) || 0,
        price: Number(r.rate) || 0
      }));
    return computePurchaseReturnBreakdown({ items: activeItems, isInterState });
  }, [rows, isInterState]);

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    const validRows = rows.filter((r) => Number(r.returnQty) > 0 && String(r.name || '').trim());
    if (validRows.length === 0) {
      showToast('error', t('Enter at least one item with return quantity > 0.'));
      return;
    }

    const payload = {
      originalPurchaseId,
      originalPurchaseNumber: originalPurchaseNo,
      purchaseDate,
      date: returnDate,
      supplier: {
        id: supplierId,
        name: supplierName,
        phone: supplierPhone,
        gstin: supplierGstin
      },
      items: validRows.map((r) => ({
        id: r.id,
        variantId: r.variantId,
        variantTitle: r.variantTitle,
        name: r.name,
        hsnCode: r.hsnCode,
        trackingType: r.trackingType || 'none',
        unitIds: Array.isArray(r.selectedUnitIds) ? r.selectedUnitIds : [],
        unitSnapshots: Array.isArray(r.unitSnapshots) ? r.unitSnapshots : [],
        purchasedQty: r.purchasedQty,
        previousReturn: r.previousReturn,
        quantity: Number(r.returnQty),
        price: Number(r.rate) || 0,
        discount: Number(r.discount) || 0,
        gstRate: Number(r.gstRate) || 0,
        isTaxInclusive: Boolean(r.isTaxInclusive)
      })),
      refundMode,
      adjustLedger,
      isInterState,
      reason: returnReason === 'Other' ? (customReason || 'Other') : returnReason,
      notes: remarks.trim()
    };

    const tempId = createOptimisticId('pret');
    const tempReturn = {
      ...payload,
      id: tempId,
      returnNumber: 'PR-PENDING',
      subtotal: breakdown.subtotal,
      cgst: breakdown.cgst,
      sgst: breakdown.sgst,
      igst: breakdown.igst,
      taxAmount: breakdown.totalTax,
      grandTotal: breakdown.grandTotal,
      createdAt: new Date().toISOString()
    };

    const stockItems = payload.items
      .filter((it) => it.id && !isOptimisticId(it.id) && Number(it.quantity) > 0)
      .map((it) => ({ id: it.id, variantId: it.variantId || '', quantity: Number(it.quantity) || 0 }));

    const actions = [
      {
        type: 'create',
        domain: 'purchaseReturns',
        tempItem: tempReturn,
        resolveServerItem: (d) => d?.purchaseReturn
      }
    ];
    if (stockItems.length > 0) {
      actions.push({
        type: 'stockDelta',
        domain: 'products',
        items: stockItems,
        direction: -1
      });
    }
    if (adjustLedger && supplierId && supplierId !== 'walk-in' && !isOptimisticId(supplierId) && breakdown.grandTotal > 0) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supplierId,
        delta: -breakdown.grandTotal
      });
    }

    setIsSubmitting(false);
    showToast('success', t('Purchase Return {{returnNumber}} created & stock deducted!', { returnNumber: tempReturn.returnNumber }));
    handleResetForm();
    if (onPreviewDoc) {
      onPreviewDoc({ ...tempReturn, _docKind: 'return' });
    }

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post('/api/purchase-returns', payload, {
          headers: getAuthHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not save purchase return'),
      silentGlobalError: true,
      onCommit: (data) => {
        if (data?.purchaseReturn && onPreviewDoc) {
          onPreviewDoc((prev) =>
            prev && getEntityId(prev) === tempId ? { ...data.purchaseReturn, _docKind: 'return' } : prev
          );
        }
      },
      onRollback: (msg) => {
        if (onPreviewDoc) {
          onPreviewDoc((prev) => (prev && getEntityId(prev) === tempId ? null : prev));
        }
        showToast('error', msg || t('Network error saving purchase return'));
      }
    });
  };

  const handleDeleteReturn = async () => {
    if (!deletingReturn) return;
    setIsDeleting(true);
    try {
      const res = await apiClient.delete(`/api/purchase-returns/${deletingReturn.id || deletingReturn._id}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Return {{returnNumber}} deleted & stock restored.', { returnNumber: deletingReturn.returnNumber }));
        setDeletingReturn(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Failed to delete return'));
      }
    } catch {
      showToast('error', t('Network error deleting return'));
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredPickerPurchases = useMemo(() => {
    const q = pickerSearch.toLowerCase().trim();
    const eligible = purchases.filter((p) => p.status !== 'DRAFT');
    if (!q) return eligible;
    return eligible.filter(
      (p) =>
        (p.purchaseNumber || '').toLowerCase().includes(q) ||
        (p.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
        (p.supplier?.name || '').toLowerCase().includes(q)
    );
  }, [purchases, pickerSearch]);

  const historySupplierOptions = useMemo(() => {
    const map = new Map();
    purchaseReturns.forEach((r) => {
      const name = (r.supplier?.name || 'Walk-in Supplier').trim();
      if (name && !map.has(name)) {
        map.set(name, { value: name, label: name });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [purchaseReturns]);

  const historyReasonOptions = useMemo(() => {
    const reasons = new Set(PURCHASE_RETURN_REASONS);
    purchaseReturns.forEach((r) => {
      if (r.reason) reasons.add(r.reason);
    });
    return Array.from(reasons).map((rs) => ({ value: rs, label: t(rs) }));
  }, [purchaseReturns, t]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.toLowerCase().trim();
    return purchaseReturns.filter((r) => {
      if (!isDateInFilterRange(r.date || r.createdAt, historyDateRange, historyCustomStartDate, historyCustomEndDate)) {
        return false;
      }
      if (!matchesMultiFilter(historySupplierFilters, (r.supplier?.name || 'Walk-in Supplier').trim())) {
        return false;
      }
      if (!matchesMultiFilter(historyRefundModes, r.refundMode || 'Adjust Payable')) {
        return false;
      }
      if (!matchesMultiFilter(historyReasonFilters, r.reason || '')) {
        return false;
      }
      if (!q) return true;
      return (
        (r.returnNumber || '').toLowerCase().includes(q) ||
        (r.originalPurchaseNumber || '').toLowerCase().includes(q) ||
        (r.supplier?.name || '').toLowerCase().includes(q)
      );
    });
  }, [
    purchaseReturns,
    historySearch,
    historyDateRange,
    historyCustomStartDate,
    historyCustomEndDate,
    historySupplierFilters,
    historyRefundModes,
    historyReasonFilters
  ]);

  const { slice: pagedHistory, safePage: safeHistoryPage } = paginate(filteredHistory, historyPage, historyPageSize);
  const pagedPicker = paginate(filteredPickerPurchases, pickerPage, 8);

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {toast && (
        <div className={`fixed top-16 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2 text-xs font-semibold ${
          toast.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {toast.type === 'error' ? <LuTriangleAlert className="w-[18px] h-[18px]" /> : <LuCircleCheckBig className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <span className="px-3 py-1.5 rounded-xl bg-gray-100 border border-gray-200 text-xs font-mono font-bold text-gray-800">
            {t('Next')}: {nextReturnPreview}
          </span>
          <button
            type="button"
            onClick={handleResetForm}
            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            {t('Reset Form')}
          </button>
      </div>

      {/* Purchase Return Form */}
      <form onSubmit={handleSubmitReturn} className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Original Purchase # (Optional)')}
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <LuHash className="w-[18px] h-[18px] text-gray-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={originalPurchaseNo}
                  onChange={(e) => setOriginalPurchaseNo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleLookupPurchase();
                    }
                  }}
                  placeholder={t('PUR-1001')}
                  className="w-full pl-8 pr-2 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={handleLookupPurchase}
                className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-xs font-semibold cursor-pointer"
              >
                {t('Pick')}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Return Date')}
            </label>
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">
              {t('Supplier')}
            </label>
            <select
              value={supplierId}
              onChange={(e) => handleSelectSupplier(e.target.value)}
              disabled={Boolean(originalPurchaseId)}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs disabled:opacity-70"
            >
              <option value="walk-in">{t('Walk-in Supplier')}</option>
              {suppliers.map((s) => (
                <option key={s.id || s._id} value={s.id || s._id}>
                  {s.name} {s.phone ? `(${s.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl cursor-pointer">
              <span className="text-xs font-medium text-gray-700">{t('Inter-State (IGST)')}</span>
              <input
                type="checkbox"
                checked={isInterState}
                onChange={(e) => setIsInterState(e.target.checked)}
                className="w-4 h-4 accent-gray-900 rounded"
              />
            </label>
          </div>
        </div>

        {/* Return Rows */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
              {t('Items to Return')}
            </h3>
            <button
              type="button"
              onClick={handleAddProductRow}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white theme-hover-item text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <LuPlus className="w-[18px] h-[18px]" />
              <span>{t('Add Item Row')}</span>
            </button>
          </div>

          {rows.length === 0 ? (
            <div className="border-2 border-dashed border-gray-200 rounded-xl p-6 text-center text-xs text-gray-500">
              {t('Pick a Purchase Invoice above or click "Add Item Row" to return items manually.')}
            </div>
          ) : (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="md:hidden divide-y divide-gray-100 text-xs">
                {rows.map((r, idx) => {
                  const qty = Math.max(0, Number(r.returnQty) || 0);
                  const rate = Math.max(0, Number(r.rate) || 0);
                  const net = Math.max(0, qty * rate - (Number(r.discount) || 0));
                  const tax = r.gstRate > 0
                    ? (r.isTaxInclusive ? (net * r.gstRate) / (100 + r.gstRate) : net * (r.gstRate / 100))
                    : 0;
                  const lineTotal = r.isTaxInclusive ? net : net + tax;
                  const maxReturnable = r.purchasedQty > 0 ? Math.max(0, r.purchasedQty - r.previousReturn) : undefined;
                  return (
                    <div key={r.rowKey} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[10px] text-gray-400">{t('Item #{{num}}', { num: idx + 1 })}</span>
                          {originalPurchaseId ? (
                            <div>
                              <p className="font-semibold text-gray-900">
                                {r.name}{r.variantTitle ? ` (${r.variantTitle})` : ''}
                              </p>
                              <p className="text-[10px] font-mono text-gray-500">
                                {t('HSN')}: {r.hsnCode || '-'} • {t('Pur/Ret')}: {r.purchasedQty} / {r.previousReturn}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1.5 mt-1">
                              <select
                                value={r.id || ''}
                                onChange={(e) => handleCatalogSelectWithTracking(r.rowKey, e.target.value)}
                                className="w-full px-2 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
                              >
                                <option value="">{t('-- Select Product --')}</option>
                                {products.map((p) => (
                                  <option key={p.id || p._id} value={p.id || p._id}>{p.name}</option>
                                ))}
                              </select>
                              {(() => {
                                const pm = products.find((p) => String(p.id || p._id || '') === String(r.id || ''));
                                const av = pm?.hasVariants && Array.isArray(pm.variants) ? pm.variants.filter((v) => v.isActive !== false) : [];
                                if (av.length === 0) return null;
                                return (
                                  <select
                                    value={r.variantId || ''}
                                    onChange={(e) => handleManualVariantChange(r.rowKey, r.id, e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-gray-200 rounded-lg text-[11px]"
                                  >
                                    {av.map((v) => (
                                      <option key={v.id} value={v.id}>{v.title} ({t('Stock')}: {v.stock ?? 0})</option>
                                    ))}
                                  </select>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono font-bold text-gray-900">
                            ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <button
                            type="button"
                            onClick={() => setRows((prev) => prev.filter((item) => item.rowKey !== r.rowKey))}
                            className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                          >
                            <LuTrash2 className="w-[18px] h-[18px]" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-gray-500 mb-1">{t('Return Qty')}</label>
                          <input
                            type="number"
                            min="0"
                            max={maxReturnable}
                            step="any"
                            readOnly={Boolean(r.isTracked)}
                            value={r.returnQty}
                            onChange={(e) => updateRowField(r.rowKey, 'returnQty', e.target.value)}
                            className={`w-full px-2 py-1 border border-gray-200 rounded-lg font-mono font-bold text-right ${r.isTracked ? 'bg-gray-100 text-gray-700' : 'bg-gray-50'}`}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500 mb-1">{t('Cost Rate (₹)')}</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={r.rate}
                            onChange={(e) => updateRowField(r.rowKey, 'rate', e.target.value)}
                            className="w-full px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg font-mono text-right"
                          />
                        </div>
                      </div>
                      <div className="text-[11px] font-mono text-gray-500">
                        {t('GST')}: {r.gstRate}% ({r.isTaxInclusive ? t('Inc') : t('Exc')})
                      </div>
                      {r.isTracked && (
                        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-amber-900">
                              {r.trackingType === 'imei'
  ? t('Select IMEIs to Return')
  : (r.trackingType === 'dual_serial' ? t('Select AC Units to Return') : t('Select Serials to Return'))}
                            </span>
                            <span className="font-mono font-bold text-amber-800">
                              {(r.selectedUnitIds || []).length} {t('Selected')}
                            </span>
                          </div>
                          {r.unitsLoading ? (
                            <SkeletonUnitChips count={4} />
                          ) : (r.availableUnits || []).length === 0 ? (
                            <p className="text-[11px] text-rose-600">{t('No in-stock units available to return.')}</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                              {(r.availableUnits || []).map((u) => {
                                const uid = String(u.id || u._id || '');
                                const checked = (r.selectedUnitIds || []).includes(uid);
                                return (
                                  <button
                                    key={uid}
                                    type="button"
                                    onClick={() => toggleReturnUnit(r.rowKey, u)}
                                    className={`px-2 py-1 rounded-md text-[11px] font-mono border text-left cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-gray-900 text-white border-gray-900'
                                        : 'bg-white text-gray-800 border-gray-200 hover:border-gray-400'
                                    }`}
                                  >
                                    {r.trackingType === 'dual_serial' && u.imei2 ? `In:${u.serialNumber} / Out:${u.imei2}` : `${u.serialNumber}${u.imei2 ? `/${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                                    {u.condition === 'used' ? ` [${t('Used')}${u.grade ? ` ${u.grade}` : ''}]` : ''}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2 min-w-[180px]">{t('Item')}</th>
                    {originalPurchaseId && <th className="px-3 py-2 text-right">{t('Purchased / Prev Ret')}</th>}
                    <th className="px-3 py-2 w-24">{t('Return Qty')}</th>
                    <th className="px-3 py-2 w-28">{t('Cost Rate (₹)')}</th>
                    <th className="px-3 py-2 w-24">{t('GST %')}</th>
                    <th className="px-3 py-2 text-right">{t('Return Total')}</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map((r, idx) => {
                    const qty = Math.max(0, Number(r.returnQty) || 0);
                    const rate = Math.max(0, Number(r.rate) || 0);
                    const net = Math.max(0, qty * rate - (Number(r.discount) || 0));
                    const tax = r.gstRate > 0
                      ? (r.isTaxInclusive ? (net * r.gstRate) / (100 + r.gstRate) : net * (r.gstRate / 100))
                      : 0;
                    const lineTotal = r.isTaxInclusive ? net : net + tax;
                    const maxReturnable = r.purchasedQty > 0 ? Math.max(0, r.purchasedQty - r.previousReturn) : undefined;

                    return (
                      <React.Fragment key={r.rowKey}>
                      <tr>
                        <td className="px-3 py-2 font-mono text-gray-400">{idx + 1}</td>
                        <td className="px-3 py-2">
                          {originalPurchaseId ? (
                            <div>
                              <p className="font-semibold text-gray-900">
                                {r.name}{r.variantTitle ? ` (${r.variantTitle})` : ''}
                              </p>
                              <p className="text-[10px] font-mono text-gray-500">{t('HSN')}: {r.hsnCode || '-'}</p>
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <select
                                value={r.id || ''}
                                onChange={(e) => handleCatalogSelectWithTracking(r.rowKey, e.target.value)}
                                className="w-full px-2 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
                              >
                                <option value="">{t('-- Select Product --')}</option>
                                {products.map((p) => (
                                  <option key={p.id || p._id} value={p.id || p._id}>{p.name}</option>
                                ))}
                              </select>
                              {(() => {
                                const pm = products.find((p) => String(p.id || p._id || '') === String(r.id || ''));
                                const av = pm?.hasVariants && Array.isArray(pm.variants) ? pm.variants.filter((v) => v.isActive !== false) : [];
                                if (av.length === 0) return null;
                                return (
                                  <select
                                    value={r.variantId || ''}
                                    onChange={(e) => handleManualVariantChange(r.rowKey, r.id, e.target.value)}
                                    className="w-full px-2 py-1 bg-white border border-gray-200 rounded-lg text-[11px]"
                                  >
                                    {av.map((v) => (
                                      <option key={v.id} value={v.id}>{v.title} ({t('Stock')}: {v.stock ?? 0})</option>
                                    ))}
                                  </select>
                                );
                              })()}
                            </div>
                          )}
                        </td>
                        {originalPurchaseId && (
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-gray-500">
                            {r.purchasedQty} / {r.previousReturn}
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            max={maxReturnable}
                            step="any"
                            readOnly={Boolean(r.isTracked)}
                            value={r.returnQty}
                            onChange={(e) => updateRowField(r.rowKey, 'returnQty', e.target.value)}
                            className={`w-20 px-2 py-1 border border-gray-200 rounded-lg font-mono font-bold text-right ${r.isTracked ? 'bg-gray-100 text-gray-700' : 'bg-gray-50'}`}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={r.rate}
                            onChange={(e) => updateRowField(r.rowKey, 'rate', e.target.value)}
                            className="w-24 px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg font-mono text-right"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {r.gstRate}% ({r.isTaxInclusive ? t('Inc') : t('Exc')})
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-gray-900">
                          ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => setRows((prev) => prev.filter((item) => item.rowKey !== r.rowKey))}
                            className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                          >
                            <LuTrash2 className="w-[18px] h-[18px]" />
                          </button>
                        </td>
                      </tr>
                      {r.isTracked && (
                        <tr className="bg-amber-50/40">
                          <td></td>
                          <td colSpan={originalPurchaseId ? 7 : 6} className="px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                              <span className="text-[11px] font-semibold text-amber-900">
                                {r.trackingType === 'imei'
  ? t('Select IMEIs to Return')
  : (r.trackingType === 'dual_serial' ? t('Select AC Units to Return') : t('Select Serials to Return'))}
                                {r.warrantyMonths > 0 ? ` • ${formatWarrantyLabel(r.warrantyMonths)}` : ''}
                              </span>
                              <span className="text-[11px] font-mono font-bold text-amber-800">
                                {(r.selectedUnitIds || []).length} {t('Selected')} / {(r.availableUnits || []).length} {t('In Stock')}
                              </span>
                            </div>
                            {r.unitsLoading ? (
                              <SkeletonUnitChips count={4} />
                            ) : (r.availableUnits || []).length === 0 ? (
                              <p className="text-[11px] text-rose-600">{t('No in-stock units available to return.')}</p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                {(r.availableUnits || []).map((u) => {
                                  const uid = String(u.id || u._id || '');
                                  const checked = (r.selectedUnitIds || []).includes(uid);
                                  return (
                                    <button
                                      key={uid}
                                      type="button"
                                      onClick={() => toggleReturnUnit(r.rowKey, u)}
                                      className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-gray-900 text-white border-gray-900'
                                          : 'bg-white text-gray-800 border-gray-200 hover:border-gray-400'
                                      }`}
                                    >
                                      {r.trackingType === 'dual_serial' && u.imei2 ? `In:${u.serialNumber} / Out:${u.imei2}` : `${u.serialNumber}${u.imei2 ? `/${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                                      {u.condition === 'used' ? ` [${t('Used')}${u.grade ? ` ${u.grade}` : ''}]` : ''}
                                      {` • ₹${Number(u.totalCost || u.purchaseCost || 0).toLocaleString('en-IN')}`}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>

        {/* Settlement & Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-gray-100">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">{t('Return Reason')}</label>
              <select
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
              >
                {PURCHASE_RETURN_REASONS.map((rs) => (
                  <option key={rs} value={rs}>{rs}</option>
                ))}
              </select>
              {returnReason === 'Other' && (
                <input
                  type="text"
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder={t('Specify reason')}
                  className="w-full mt-2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">{t('Settlement / Refund Mode')}</label>
              <select
                value={refundMode}
                onChange={(e) => setRefundMode(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
              >
                {PURCHASE_RETURN_MODES.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              {supplierId !== 'walk-in' && (
                <label className="flex items-center gap-2 mt-2 text-[11px] text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adjustLedger}
                    onChange={(e) => setAdjustLedger(e.target.checked)}
                    className="w-3.5 h-3.5 accent-gray-900 rounded"
                  />
                  <span>{t('Reduce Supplier Payable Balance')}</span>
                </label>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">{t('Remarks')}</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={t('Optional debit note remarks...')}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
              />
            </div>
          </div>

          <div className="lg:col-span-5 bg-gray-50 border border-gray-200 rounded-xl p-4 flex flex-col justify-between space-y-3">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>{t('Taxable Value')}</span>
                <span className="font-mono">₹{breakdown.subTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>{t('GST Reversal ({{taxType}})', { taxType: isInterState ? t('IGST') : t('CGST+SGST') })}</span>
                <span className="font-mono">₹{breakdown.taxTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-gray-950 border-t border-gray-200 pt-2">
                <span>{t('Debit Note Total')}</span>
                <span className="font-mono">₹{breakdown.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuSave className="w-[18px] h-[18px]" />}
              <span>{t('Save Purchase Return')}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Purchase Returns History */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h3 className="text-sm font-bold text-gray-900">{t('Purchase Returns History')}</h3>
          <div className="relative w-full sm:w-72">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => {
                setHistorySearch(e.target.value);
                setHistoryPage(1);
              }}
              placeholder={t('Search PR #, Purchase #, Supplier...')}
              className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <DateRangeFilterBar
            range={historyDateRange}
            onRangeChange={(v) => { setHistoryDateRange(v); setHistoryPage(1); }}
            customStartDate={historyCustomStartDate}
            customEndDate={historyCustomEndDate}
            onCustomStartChange={(v) => { setHistoryCustomStartDate(v); setHistoryPage(1); }}
            onCustomEndChange={(v) => { setHistoryCustomEndDate(v); setHistoryPage(1); }}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <MultiSelectFilter
            label={t('Supplier')}
            allLabel={t('All Suppliers')}
            searchable
            selected={historySupplierFilters}
            onChange={(v) => { setHistorySupplierFilters(v); setHistoryPage(1); }}
            options={historySupplierOptions}
          />
          <MultiSelectFilter
            label={t('Refund Mode')}
            allLabel={t('All Modes')}
            selected={historyRefundModes}
            onChange={(v) => { setHistoryRefundModes(v); setHistoryPage(1); }}
            options={PURCHASE_RETURN_MODES.map((m) => ({ value: m, label: t(m) }))}
          />
          <MultiSelectFilter
            label={t('Reason')}
            allLabel={t('All Reasons')}
            selected={historyReasonFilters}
            onChange={(v) => { setHistoryReasonFilters(v); setHistoryPage(1); }}
            options={historyReasonOptions}
          />
          {(historySearch || historyDateRange !== 'all' || historySupplierFilters.length > 0 || historyRefundModes.length > 0 || historyReasonFilters.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setHistorySearch('');
                setHistoryDateRange('all');
                setHistoryCustomStartDate('');
                setHistoryCustomEndDate('');
                setHistorySupplierFilters([]);
                setHistoryRefundModes([]);
                setHistoryReasonFilters([]);
                setHistoryPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>

        {pagedHistory.length === 0 ? (
          <p className="py-8 text-center text-xs text-gray-400">{t('No purchase returns recorded yet.')}</p>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedHistory.map((ret) => {
                const rid = ret.id || ret._id;
                return (
                  <div key={rid} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-gray-900">{ret.returnNumber}</span>
                          <span className="font-mono text-[11px] text-gray-400">{formatDisplayDateIN(ret.date || ret.createdAt)}</span>
                        </div>
                        <p className="font-semibold text-gray-800 mt-0.5 truncate">{ret.supplier?.name || t('Walk-in Supplier')}</p>
                        <p className="text-[11px] font-mono text-gray-500">
                          {t('Against')}: {ret.originalPurchaseNumber || t('Manual')} • {t(ret.refundMode)}
                        </p>
                        {ret.reason && <p className="text-[10px] text-gray-400 mt-0.5 break-words">{t(ret.reason)}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-amber-700">
                          ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-gray-100">
                      {onPreviewDoc && (
                        <button
                          type="button"
                          onClick={() => onPreviewDoc({ ...ret, _docKind: 'return' })}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                          title={t('View Debit Note')}
                        >
                          <LuEye className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeletingReturn(ret)}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 cursor-pointer"
                        title={t('Delete Return')}
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('Return #')}</th>
                    <th className="px-3.5 py-2.5">{t('Date')}</th>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5">{t('Against Bill')}</th>
                    <th className="px-3.5 py-2.5">{t('Mode / Reason')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Amount')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedHistory.map((ret) => {
                    const rid = ret.id || ret._id;
                    return (
                      <tr key={rid} className="hover:bg-gray-50/70">
                        <td className="px-3.5 py-2.5 font-mono font-bold text-gray-900">{ret.returnNumber}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px]">{formatDisplayDateIN(ret.date || ret.createdAt)}</td>
                        <td className="px-3.5 py-2.5 font-semibold text-gray-800">{ret.supplier?.name || 'Walk-in Supplier'}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-gray-600">{ret.originalPurchaseNumber || 'Manual'}</td>
                        <td className="px-3.5 py-2.5 text-[11px]">
                          <span className="font-semibold text-gray-700">{ret.refundMode}</span>
                          {ret.reason && <p className="text-[10px] text-gray-400 truncate max-w-[180px]">{ret.reason}</p>}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-amber-700">
                          ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {onPreviewDoc && (
                              <button
                                type="button"
                                onClick={() => onPreviewDoc({ ...ret, _docKind: 'return' })}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                                title={t('View Debit Note')}
                              >
                                <LuEye className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeletingReturn(ret)}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title={t('Delete Return')}
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safeHistoryPage}
              totalItems={filteredHistory.length}
              pageSize={historyPageSize}
              onPageChange={setHistoryPage}
              onPageSizeChange={setHistoryPageSize}
              label={t('returns')}
            />
          </div>
        )}
      </div>

      {/* Purchase Picker Modal */}
      {isPickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-xl w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">{t('Select Purchase Invoice to Return')}</h3>
              <button
                type="button"
                onClick={() => setIsPickerOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-3 border-b border-gray-100">
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder={t('Search Purchase #, Supplier Bill #, or Supplier name...')}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                autoFocus
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
              {pagedPicker.slice.map((p) => (
                <button
                  key={p.id || p._id}
                  type="button"
                  onClick={() => loadPurchaseIntoForm(p)}
                  className="w-full px-4 py-3 text-left hover:bg-gray-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-bold font-mono text-gray-900">
                      {p.purchaseNumber} {p.supplierInvoiceNumber ? `• ${t('Bill #{{num}}', { num: p.supplierInvoiceNumber })}` : ''}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {p.supplier?.name || t('Walk-in Supplier')} • {formatDisplayDateIN(p.date || p.createdAt)}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-xs text-gray-900">
                    ₹{(Number(p.grandTotal) || 0).toLocaleString('en-IN')}
                  </span>
                </button>
              ))}
            </div>
            {filteredPickerPurchases.length > 8 && (
              <Pagination
                compact
                currentPage={pagedPicker.safePage}
                totalItems={filteredPickerPurchases.length}
                pageSize={8}
                onPageChange={setPickerPage}
                label={t('bills')}
              />
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deletingReturn && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Purchase Return {{returnNumber}}?', { returnNumber: deletingReturn.returnNumber })}</h3>
            <p className="text-xs text-gray-600">
              {t('This will restore returned item quantities back into stock and revert any supplier payable adjustment.')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingReturn(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteReturn}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? t('Deleting...') : t('Delete Return')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
