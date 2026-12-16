import React, { useState, useMemo, useEffect } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuRotateCcw,
  LuPlus,
  LuSearch,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuLoaderCircle,
  LuCalendar,
  LuSave,
  LuPrinter,
  LuInfo,
  LuHash
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter
} from '../../shared/filterUtils';
import { isRegisteredCustomerId, sanitizeCustomerName } from '../../shared/invoiceAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import { SkeletonUnitChips } from './common/Skeleton';
import { formatWarrantyLabel, normalizeTrackingType } from '../../shared/unitTracking';
import { apiClient, getApiData } from '../utils/apiClient';

const RETURN_REASONS = [
  'Wrong size / Product damaged',
  'Defective / Not working',
  'Wrong product delivered',
  'Quality not as expected',
  'Customer changed mind',
  'Expired product',
  'Other'
];

const formatDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
};

const formatDisplayDate = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function SellReturnScreen({
  sellReturns = [],
  invoices = [],
  products = [],
  customers = [],
  token,
  initialInvoice = null,
  onClearInitialInvoice,
  onPreviewDoc,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'POS Sales Return',
    'Process customer sales returns, refunds & stock restocking'
  );
  // Next Return Number preview (SR-00001 style)
  const nextReturnNumberPreview = useMemo(() => {
    const nextNum = (sellReturns?.length || 0) + 1;
    return `SR-${String(nextNum).padStart(5, '0')}`;
  }, [sellReturns]);

  // Top Header / Meta State
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [originalInvoiceId, setOriginalInvoiceId] = useState('');
  const [originalInvoiceNo, setOriginalInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Return Line Items
  const [rows, setRows] = useState([]);
  const [activeRowIndex, setActiveRowIndex] = useState(null);

  // Reason, Remarks & Refund Mode
  const [returnReason, setReturnReason] = useState(RETURN_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [refundMode, setRefundMode] = useState('Cash'); // 'Cash' | 'UPI' | 'Card' | 'Credit Note'
  const [adjustKhata, setAdjustKhata] = useState(true);
  const [isInterState, setIsInterState] = useState(false);

  // Invoice Search Modal
  const [isInvoicePickerOpen, setIsInvoicePickerOpen] = useState(false);
  const [invoicePickerSearch, setInvoicePickerSearch] = useState('');
  const [invoicePickerPage, setInvoicePickerPage] = useState(1);

  // Submitting & Toast
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  // Returns History Table & Pagination
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateRange, setHistoryDateRange] = useState('all');
  const [historyCustomStartDate, setHistoryCustomStartDate] = useState('');
  const [historyCustomEndDate, setHistoryCustomEndDate] = useState('');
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

  useEffect(() => {
    setHistoryPage(1);
  }, [
    historySearch,
    historyDateRange,
    historyCustomStartDate,
    historyCustomEndDate,
    historyRefundModes,
    historyReasonFilters
  ]);

  useEffect(() => {
    setInvoicePickerPage(1);
  }, [invoicePickerSearch]);

  // Helper: compute previously returned quantity for an item on a given invoice
  const getPreviousReturnQty = (invoiceNum, itemId, variantId, itemName) => {
    if (!invoiceNum) return 0;
    let totalPrev = 0;
    (sellReturns || []).forEach(ret => {
      if ((ret.originalInvoiceNumber || '').toLowerCase() === invoiceNum.toLowerCase()) {
        (ret.items || []).forEach(ri => {
          const sameId = itemId && ri.id && String(ri.id) === String(itemId);
          const sameVar = String(ri.variantId || '') === String(variantId || '');
          const sameName = !itemId && (ri.name || '').toLowerCase() === (itemName || '').toLowerCase();
          if ((sameId && sameVar) || sameName) {
            totalPrev += Number(ri.quantity) || 0;
          }
        });
      }
    });
    return totalPrev;
  };

  // Load an Invoice into the POS Sales Return Form
  const loadInvoiceIntoForm = (inv) => {
    if (!inv) return;
    setOriginalInvoiceId(inv.id || inv._id || '');
    setOriginalInvoiceNo(inv.invoiceNumber || '');
    setInvoiceDate(formatDateInput(inv.date || inv.createdAt));
    setCustomerId(isRegisteredCustomerId(inv.customer?.id) ? inv.customer.id : '');
    setCustomerName(sanitizeCustomerName(inv.customer?.name));
    setCustomerPhone(inv.customer?.phone || '');
    setIsInterState(Boolean(inv.igst > 0));

    const invNo = String(inv.invoiceNumber || '');
    const returnedUnitIds = new Set();
    (sellReturns || []).forEach((sr) => {
      if (String(sr.originalInvoiceNumber || '') !== invNo) return;
      (sr.items || []).forEach((sItem) => {
        (sItem.unitIds || []).forEach((uid) => returnedUnitIds.add(String(uid)));
      });
    });

    const loadedRows = (inv.items || []).map((it, idx) => {
      const soldQty = Number(it.quantity) || 1;
      const prevRet = getPreviousReturnQty(inv.invoiceNumber, it.id, it.variantId, it.name);
      const remainingQty = Math.max(0, soldQty - prevRet);
      const prodMatch = (products || []).find((p) => String(p.id || p._id || '') === String(it.id || ''));
      const tType = normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none');
      const isTracked = tType === 'imei' || tType === 'serial';
      const availableSoldUnits = (Array.isArray(it.unitSnapshots) ? it.unitSnapshots : []).filter(
        (u) => u?.unitId && !returnedUnitIds.has(String(u.unitId))
      );
      return {
        rowKey: `${it.id || 'item'}_${it.variantId || ''}_${idx}_${Date.now()}`,
        id: it.id || '',
        variantId: it.variantId || '',
        variantTitle: it.variantTitle || '',
        name: it.name || '',
        hsnCode: it.hsnCode || '',
        trackingType: tType,
        isTracked,
        availableUnits: availableSoldUnits,
        selectedUnitIds: [],
        unitSnapshots: [],
        soldQty,
        previousReturn: prevRet,
        returnQty: isTracked ? 0 : (remainingQty > 0 ? remainingQty : 0),
        rate: Number(it.price) || 0,
        discount: 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: it.isTaxInclusive !== undefined ? Boolean(it.isTaxInclusive) : false,
        costPrice: Number(it.costPrice) || 0
      };
    });

    setRows(loadedRows);
    setActiveRowIndex(loadedRows.length > 0 ? 0 : null);

    if ((inv.dueAmount > 0 || inv.paymentMode === 'Udhaar') && isRegisteredCustomerId(inv.customer?.id)) {
      setRefundMode('Credit Note');
      setAdjustKhata(true);
    } else {
      setRefundMode('Cash');
    }
    setIsInvoicePickerOpen(false);
  };

  // Preload invoice if triggered from All Sales -> Return button
  useEffect(() => {
    if (initialInvoice) {
      loadInvoiceIntoForm(initialInvoice);
    }
  }, [initialInvoice]);

  const handleResetNewReturn = () => {
    setReturnDate(new Date().toISOString().split('T')[0]);
    setOriginalInvoiceId('');
    setOriginalInvoiceNo('');
    setInvoiceDate('');
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setRows([]);
    setActiveRowIndex(null);
    setReturnReason(RETURN_REASONS[0]);
    setCustomReason('');
    setRemarks('');
    setRefundMode('Cash');
    setIsInterState(false);
    if (onClearInitialInvoice) onClearInitialInvoice();
  };

  // Lookup invoice manually by typing Invoice No + Enter
  const handleLookupInvoiceByNumber = () => {
    const q = originalInvoiceNo.trim().toLowerCase();
    if (!q) {
      setIsInvoicePickerOpen(true);
      return;
    }
    const found = invoices.find(i => (i.invoiceNumber || '').toLowerCase() === q);
    if (found) {
      loadInvoiceIntoForm(found);
      showToast('success', t('Loaded invoice {{invoiceNumber}}', { invoiceNumber: found.invoiceNumber }));
    } else {
      setInvoicePickerSearch(originalInvoiceNo);
      setIsInvoicePickerOpen(true);
    }
  };

  // Add a blank/product row
  const handleAddProductRow = () => {
    const firstCatalogProd = products[0];
    const isInc = firstCatalogProd
      ? (firstCatalogProd.isTaxInclusive !== undefined
        ? Boolean(firstCatalogProd.isTaxInclusive)
        : firstCatalogProd.taxType !== 'exclusive')
      : false;
    const newRow = {
      rowKey: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      id: firstCatalogProd ? (firstCatalogProd.id || firstCatalogProd._id) : '',
      variantId: '',
      variantTitle: '',
      name: firstCatalogProd ? firstCatalogProd.name : '',
      hsnCode: firstCatalogProd?.hsnCode || '',
      soldQty: 0,
      previousReturn: 0,
      returnQty: 1,
      rate: firstCatalogProd ? Number(firstCatalogProd.sellingPrice) : 0,
      discount: 0,
      gstRate: firstCatalogProd ? Number(firstCatalogProd.gstRate) || 0 : 0,
      isTaxInclusive: isInc,
      costPrice: firstCatalogProd ? Number(firstCatalogProd.costPrice) || 0 : 0
    };
    setRows(prev => {
      const updated = [...prev, newRow];
      setActiveRowIndex(updated.length - 1);
      return updated;
    });
  };

  // Remove specific row directly from table action button
  const handleRemoveRow = (idxToRemove) => {
    setRows(prev => prev.filter((_, idx) => idx !== idxToRemove));
    setActiveRowIndex(null);
  };

  const handleRowProductChange = (idx, productId) => {
    const selectedProd = products.find(p => String(p.id || p._id) === String(productId));
    if (!selectedProd) return;
    setRows(prev => prev.map((r, i) => {
      if (i !== idx) return r;
      const prevRet = originalInvoiceNo ? getPreviousReturnQty(originalInvoiceNo, selectedProd.id || selectedProd._id, '', selectedProd.name) : 0;
      const origItem = originalInvoiceId
        ? invoices.find(inv => (inv.id || inv._id) === originalInvoiceId)?.items?.find(it => String(it.id) === String(selectedProd.id || selectedProd._id))
        : null;
      const prodIsInc = selectedProd.isTaxInclusive !== undefined
        ? Boolean(selectedProd.isTaxInclusive)
        : selectedProd.taxType !== 'exclusive';
      return {
        ...r,
        id: selectedProd.id || selectedProd._id,
        variantId: '',
        variantTitle: '',
        name: selectedProd.name,
        hsnCode: selectedProd.hsnCode || '',
        soldQty: origItem ? Number(origItem.quantity) : 0,
        previousReturn: prevRet,
        rate: origItem ? Number(origItem.price) : Number(selectedProd.sellingPrice) || 0,
        gstRate: origItem ? (Number(origItem.gstRate) || 0) : (Number(selectedProd.gstRate) || 0),
        isTaxInclusive: origItem && origItem.isTaxInclusive !== undefined ? Boolean(origItem.isTaxInclusive) : prodIsInc,
        costPrice: Number(selectedProd.costPrice) || 0
      };
    }));
  };

  const updateRowField = (idx, field, val) => {
    setRows(prev => prev.map((r, i) => i === idx ? { ...r, [field]: val } : r));
  };

  // Compute row breakdown & overall Return Summary (matching reference image exactly!)
  const calcResult = useMemo(() => {
    let subtotalGross = 0;
    let totalDiscount = 0;
    let totalTaxable = 0;
    let totalTax = 0;

    const rowCalculations = rows.map(r => {
      const qty = Math.max(0, Number(r.returnQty) || 0);
      const rate = Math.max(0, Number(r.rate) || 0);
      const lineGross = qty * rate;
      const disc = Math.min(lineGross, Math.max(0, Number(r.discount) || 0));
      const netLine = Math.max(0, lineGross - disc);
      const gstRate = Math.max(0, Number(r.gstRate) || 0);

      let taxAmt = 0;
      let taxableAmt = netLine;
      let lineTotal = netLine;

      if (gstRate > 0) {
        if (r.isTaxInclusive) {
          taxAmt = (netLine * gstRate) / (100 + gstRate);
          taxableAmt = netLine - taxAmt;
          lineTotal = netLine;
        } else {
          taxAmt = netLine * (gstRate / 100);
          taxableAmt = netLine;
          lineTotal = netLine + taxAmt;
        }
      }

      subtotalGross += lineGross;
      totalDiscount += disc;
      totalTaxable += taxableAmt;
      totalTax += taxAmt;

      return {
        lineTotal: parseFloat(lineTotal.toFixed(2)),
        taxAmt: parseFloat(taxAmt.toFixed(2))
      };
    });

    const cgst = isInterState ? 0 : parseFloat((totalTax / 2).toFixed(2));
    const sgst = isInterState ? 0 : parseFloat((totalTax / 2).toFixed(2));
    const igst = isInterState ? parseFloat(totalTax.toFixed(2)) : 0;
    const totalRefundAmount = parseFloat((totalTaxable + totalTax).toFixed(2));

    return {
      rowCalculations,
      subtotalGross: parseFloat(subtotalGross.toFixed(2)),
      totalDiscount: parseFloat(totalDiscount.toFixed(2)),
      totalTaxable: parseFloat(totalTaxable.toFixed(2)),
      totalTax: parseFloat(totalTax.toFixed(2)),
      cgst,
      sgst,
      igst,
      totalRefundAmount
    };
  }, [rows, isInterState]);

  const convertReturnToReceiptDoc = (ret) => ({
    ...ret,
    isReturn: true,
    documentTitle: 'Sales Return / Credit Note',
    invoiceNumber: ret.returnNumber,
    paymentMode: ret.refundMode || 'Cash',
    paidAmount: ret.grandTotal,
    dueAmount: 0
  });

  const toggleSellReturnUnit = (rowIdx, unitObj) => {
    const uid = String(unitObj?.unitId || unitObj?.id || unitObj?._id || '');
    if (!uid) return;
    setRows((prev) => prev.map((r, idx) => {
      if (idx !== rowIdx) return r;
      const maxRet = r.soldQty > 0 ? Math.max(0, r.soldQty - (r.previousReturn || 0)) : Infinity;
      const currentIds = Array.isArray(r.selectedUnitIds) ? r.selectedUnitIds : [];
      const exists = currentIds.includes(uid);
      if (!exists && currentIds.length >= maxRet) return r;
      const nextIds = exists ? currentIds.filter((id) => id !== uid) : [...currentIds, uid];
      const unitMap = new Map(
        (r.availableUnits || []).map((u) => [String(u.unitId || u.id || u._id || ''), u])
      );
      const nextSnaps = nextIds
        .map((id) => unitMap.get(id))
        .filter(Boolean)
        .map((u) => ({
          unitId: String(u.unitId || u.id || u._id),
          serialNumber: u.serialNumber || '',
          imei2: u.imei2 || '',
          srNo: u.srNo || '',
          condition: u.condition || 'new',
          grade: u.grade || '',
          warrantyMonths: Number(u.warrantyMonths) || 0,
          costPrice: Number(u.costPrice || u.totalCost || 0)
        }));
      const avgCost = nextSnaps.length > 0
        ? Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100
        : r.costPrice;
      return {
        ...r,
        selectedUnitIds: nextIds,
        unitSnapshots: nextSnaps,
        returnQty: nextIds.length,
        costPrice: avgCost > 0 ? avgCost : r.costPrice
      };
    }));
  };

  const fetchSoldUnitsForManualReturn = async (rowIdx, prodId, variantId = '') => {
    if (!prodId) return;
    setRows((prev) => prev.map((r, idx) => (idx === rowIdx ? { ...r, unitsLoading: true } : r)));
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const params = new URLSearchParams({
        productId: String(prodId),
        status: 'sold'
      });
      if (variantId) params.set('variantId', String(variantId));
      const { ok, data } = await fetchAllPages(`/api/inventory-units?${params.toString()}`, 'units', {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
      });
      const fetched = ok && data.success && Array.isArray(data.units)
        ? data.units.map((u) => ({
            unitId: String(u.id || u._id),
            serialNumber: u.serialNumber,
            imei2: u.imei2 || '',
            srNo: u.srNo || '',
            condition: u.condition || 'new',
            grade: u.grade || '',
            warrantyMonths: Number(u.warrantyMonths) || 0,
            costPrice: Number(u.totalCost || u.purchaseCost || 0)
          }))
        : [];
      setRows((prev) => prev.map((r, idx) => (idx === rowIdx ? { ...r, availableUnits: fetched, unitsLoading: false } : r)));
    } catch {
      setRows((prev) => prev.map((r, idx) => (idx === rowIdx ? { ...r, unitsLoading: false } : r)));
    }
  };

  const handleManualProductSelectWithUnits = (rowIdx, prodId) => {
    handleRowProductChange(rowIdx, prodId);
    const prodMatch = (products || []).find((p) => String(p.id || p._id || '') === String(prodId));
    const tType = normalizeTrackingType(prodMatch?.trackingType || 'none');
    const isTracked = tType === 'imei' || tType === 'serial';
    setRows((prev) => prev.map((r, idx) => (
      idx === rowIdx
        ? {
            ...r,
            trackingType: tType,
            isTracked,
            availableUnits: [],
            selectedUnitIds: [],
            unitSnapshots: [],
            returnQty: isTracked ? 0 : r.returnQty,
            unitsLoading: isTracked
          }
        : r
    )));
    if (isTracked && prodId) {
      fetchSoldUnitsForManualReturn(rowIdx, prodId, '');
    }
  };

  const handleSaveReturn = async (shouldPrint = false) => {
    const activeItems = rows
      .filter(r => (Number(r.returnQty) || 0) > 0 && r.name)
      .map(r => ({
        id: r.id || '',
        variantId: r.variantId || '',
        variantTitle: r.variantTitle || '',
        name: r.name,
        hsnCode: r.hsnCode || '',
        trackingType: r.trackingType || 'none',
        unitIds: Array.isArray(r.selectedUnitIds) ? r.selectedUnitIds : [],
        unitSnapshots: Array.isArray(r.unitSnapshots) ? r.unitSnapshots : [],
        soldQty: Number(r.soldQty) || 0,
        previousReturn: Number(r.previousReturn) || 0,
        quantity: Number(r.returnQty) || 0,
        price: Number(r.rate) || 0,
        discount: Number(r.discount) || 0,
        costPrice: Number(r.costPrice) || 0,
        gstRate: Number(r.gstRate) || 0,
        isTaxInclusive: Boolean(r.isTaxInclusive)
      }));

    if (activeItems.length === 0) {
      showToast('error', t('Please add at least one product with Return Qty > 0.'));
      return;
    }

    // Check remaining returnable cap when linked to original invoice
    for (const r of rows) {
      if (r.soldQty > 0) {
        const maxAllowed = Math.max(0, r.soldQty - (r.previousReturn || 0));
        if ((Number(r.returnQty) || 0) > maxAllowed) {
          showToast('error', t('Return Qty for "{{name}}" exceeds remaining returnable qty ({{max}}).', { name: r.name, max: maxAllowed }));
          return;
        }
      }
    }

    const authToken = token || localStorage.getItem('ezo_token');
    const finalReason = returnReason === 'Other' ? (customReason || 'Other') : returnReason;
    const tempId = createOptimisticId('sret');
    const custPayload = {
      id: isRegisteredCustomerId(customerId) ? customerId : '',
      name: sanitizeCustomerName(customerName),
      phone: customerPhone || ''
    };
    const bodyPayload = {
      originalInvoiceId,
      originalInvoiceNumber: originalInvoiceNo,
      invoiceDate,
      date: returnDate,
      customer: custPayload,
      items: activeItems,
      refundMode,
      adjustKhata: refundMode === 'Credit Note' && adjustKhata,
      isInterState,
      reason: finalReason,
      notes: remarks
    };
    const tempReturn = {
      ...bodyPayload,
      id: tempId,
      _id: tempId,
      returnNumber: 'PENDING',
      subTotal: returnSummary.totalTaxable,
      taxTotal: returnSummary.totalTax,
      cgst: returnSummary.cgst,
      sgst: returnSummary.sgst,
      igst: returnSummary.igst,
      grandTotal: returnSummary.totalRefundAmount,
      _optimistic: true
    };

    handleResetNewReturn();
    if (shouldPrint && onPreviewDoc) {
      onPreviewDoc(convertReturnToReceiptDoc(tempReturn));
    }

    const actions = [
      {
        type: 'create',
        domain: 'sellReturns',
        tempItem: tempReturn,
        resolveServerItem: (d) => d?.sellReturn
      },
      {
        type: 'stockDelta',
        domain: 'products',
        items: activeItems,
        direction: 1
      }
    ];
    if (bodyPayload.adjustKhata && isRegisteredCustomerId(custPayload.id) && returnSummary.totalRefundAmount > 0) {
      actions.push({
        type: 'balanceDelta',
        domain: 'customers',
        targetId: String(custPayload.id),
        delta: -returnSummary.totalRefundAmount
      });
    }

    runOptimisticDomain({
      actions,
      scope: 'returns',
      errorMessage: t('Failed to save sell return'),
      request: async () => {
        const res = await apiClient.post('/api/sell-returns', bodyPayload, {
          silent: true,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        });
        return { res, data: getApiData(res) };
      },
      onCommit: (data) => {
        if (shouldPrint && data?.sellReturn && onPreviewDoc) {
          onPreviewDoc((prev) =>
            getEntityId(prev) === tempId ? convertReturnToReceiptDoc(data.sellReturn) : prev
          );
        }
      },
      onRollback: () => {
        if (shouldPrint && onPreviewDoc) {
          onPreviewDoc((prev) => (getEntityId(prev) === tempId ? null : prev));
        }
      }
    });
  };

  const handleDeleteReturn = async () => {
    if (!deletingReturn) return;
    setIsDeleting(true);
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.delete(`/api/sell-returns/${deletingReturn.id || deletingReturn._id}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('{{returnNumber}} deleted & stock adjusted back.', { returnNumber: deletingReturn.returnNumber }));
        setDeletingReturn(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Failed to delete return'));
      }
    } catch (err) {
      showToast('error', t('Network error while deleting return'));
    } finally {
      setIsDeleting(false);
    }
  };

  // Filtered Invoice List for Search Modal
  const pickerInvoices = useMemo(() => {
    const q = invoicePickerSearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(inv =>
      (inv.invoiceNumber || '').toLowerCase().includes(q) ||
      (inv.customer?.name || '').toLowerCase().includes(q) ||
      (inv.customer?.phone || '').toLowerCase().includes(q)
    );
  }, [invoices, invoicePickerSearch]);

  const pagedPickerInvoices = paginate(pickerInvoices, invoicePickerPage, 10);

  const returnReasonOptions = useMemo(() => {
    const reasons = new Set(RETURN_REASONS);
    sellReturns.forEach((r) => {
      if (r.reason) reasons.add(r.reason);
    });
    return Array.from(reasons).map((reason) => ({ value: reason, label: t(reason) }));
  }, [sellReturns, t]);

  // Filtered Returns History Table
  const filteredReturns = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sellReturns.filter((r) => {
      if (!isDateInFilterRange(r.date || r.createdAt, historyDateRange, historyCustomStartDate, historyCustomEndDate)) {
        return false;
      }
      if (!matchesMultiFilter(historyRefundModes, r.refundMode || 'Cash')) return false;
      if (!matchesMultiFilter(historyReasonFilters, r.reason || 'Other')) return false;
      if (!q) return true;
      return (
        (r.returnNumber || '').toLowerCase().includes(q) ||
        (r.originalInvoiceNumber || '').toLowerCase().includes(q) ||
        (r.customer?.name || '').toLowerCase().includes(q) ||
        (r.customer?.phone || '').toLowerCase().includes(q)
      );
    });
  }, [
    sellReturns,
    historySearch,
    historyDateRange,
    historyCustomStartDate,
    historyCustomEndDate,
    historyRefundModes,
    historyReasonFilters
  ]);

  const pagedReturns = paginate(filteredReturns, historyPage, historyPageSize);
  const totalRefunded = filteredReturns.reduce((s, r) => s + (Number(r.grandTotal) || 0), 0);

  return (
    <div className="flex flex-col gap-5 max-w-[1440px] mx-auto pb-8">
      {/* Toast Notification */}
      {toast && (
        <div className={`p-3 rounded-xl flex items-center justify-between text-xs font-medium border shadow-xs ${toast.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}>
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <LuCircleCheckBig className="w-[18px] h-[18px] text-emerald-600 shrink-0" /> : <LuTriangleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />}
            <span>{toast.message}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* POS SALES RETURN CARD (Exact Reference Layout)                        */}
      {/* ===================================================================== */}
      <div className="bg-white rounded-xl border border-gray-200/90 shadow-sm overflow-hidden">

        {/* Form Body */}
        <div className="p-3 sm:p-5 space-y-4 bg-slate-50/40">

          {/* Top 3-Column Header Meta Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-3 bg-white p-3.5 rounded-xl border border-gray-200/80">

            {/* Col 1: Return No & Original Invoice No */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-5 text-xs font-medium text-gray-700">{t('Return No.')}</label>
                <div className="sm:col-span-7 flex w-full">
                  <input
                    type="text"
                    readOnly
                    value={nextReturnNumberPreview}
                    className="w-full px-2.5 py-1.5 bg-blue-50/70 border border-gray-200 rounded-l-md text-xs font-mono font-bold text-gray-900 focus:outline-hidden"
                  />
                  <span className="px-2 py-1.5 bg-gray-100 border border-l-0 border-gray-200 rounded-r-md text-gray-500 flex items-center">
                    <LuHash className="w-[18px] h-[18px]" />
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-5 text-xs font-medium text-gray-700">{t('Original Invoice No.')}</label>
                <div className="sm:col-span-7 flex w-full">
                  <input
                    type="text"
                    value={originalInvoiceNo}
                    onChange={(e) => setOriginalInvoiceNo(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleLookupInvoiceByNumber())}
                    placeholder={t('Pick or type INV...')}
                    className="w-full px-2.5 py-1.5 bg-blue-50/60 border border-gray-200 rounded-l-md text-xs font-mono font-semibold text-gray-900 focus:bg-white focus:outline-hidden focus:border-gray-900"
                  />
                  <button
                    type="button"
                    onClick={() => setIsInvoicePickerOpen(true)}
                    title={t('Browse Invoices')}
                    className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 border border-l-0 border-gray-200 rounded-r-md text-gray-700 flex items-center cursor-pointer transition-colors"
                  >
                    <LuSearch className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            </div>

            {/* Col 2: Return Date & Invoice Date */}
            <div className="space-y-2.5 xl:border-r xl:border-gray-200 xl:pr-6">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-5 text-xs font-medium text-gray-700">{t('Return Date')}</label>
                <div className="sm:col-span-7 relative w-full">
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-md text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-5 text-xs font-medium text-gray-700">{t('Invoice Date')}</label>
                <div className="sm:col-span-7 relative w-full">
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-md text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>
            </div>

            {/* Col 3: Customer Name & Mobile No */}
            <div className="space-y-2.5 md:col-span-2 xl:col-span-1">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-4 text-xs font-medium text-gray-700">{t('Customer Name')}</label>
                <div className="sm:col-span-8 w-full">
                  <input
                    type="text"
                    list="return-customer-list"
                    value={customerName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerName(val);
                      const matched = customers.find(c => c.name === val);
                      if (matched) {
                        setCustomerId(matched.id || matched._id);
                        setCustomerPhone(matched.phone || '');
                      } else {
                        setCustomerId('');
                      }
                    }}
                    placeholder={t('Customer name...')}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-md text-xs font-medium text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                  <datalist id="return-customer-list">
                    {customers.map(c => (
                      <option key={c.id || c._id} value={c.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
                <label className="sm:col-span-4 text-xs font-medium text-gray-700">{t('Mobile No.')}</label>
                <div className="sm:col-span-8 w-full">
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={t('Phone number...')}
                    className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-md text-xs font-mono text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>
            </div>

          </div>

          {/* Product Return Table (Desktop/Tablet) & Mobile Cards */}
          <div className="bg-white rounded-xl border border-gray-200/90 overflow-hidden shadow-2xs">
            {/* Mobile Return Item Cards (< md) */}
            <div className="md:hidden divide-y divide-gray-200">
              {rows.length === 0 ? (
                <div className="py-8 px-4 text-center text-gray-400">
                  <p className="text-xs font-medium text-gray-600">{t('No items loaded for return')}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Pick an <b>{t('Original Invoice No.')}</b> above or tap <b>{t('+ Add Product')}</b> below.
                  </p>
                </div>
              ) : (
                rows.map((r, idx) => {
                  const lineCalc = calcResult.rowCalculations[idx] || { lineTotal: 0 };
                  const maxReturnable = r.soldQty > 0 ? Math.max(0, r.soldQty - (r.previousReturn || 0)) : undefined;
                  return (
                    <div key={r.rowKey} className="p-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          {originalInvoiceId && r.soldQty > 0 ? (
                            <div>
                              <span className="font-semibold text-xs text-gray-900 block">{r.name}</span>
                              <div className="flex flex-wrap gap-2 text-[10px] font-mono text-gray-500 mt-0.5">
                                <span>{t('Sold')}: {r.soldQty}</span>
                                <span>{t('Prev Ret')}: {r.previousReturn || 0}</span>
                                <span>{r.isTaxInclusive ? t('Tax Inc') : t('Tax Exc')}</span>
                              </div>
                            </div>
                          ) : (
                            <select
                              value={r.id || ''}
                              onChange={(e) => handleManualProductSelectWithUnits(idx, e.target.value)}
                              className="w-full px-2 py-1.5 border border-gray-200 rounded-md bg-white text-xs font-medium text-gray-900 focus:outline-hidden focus:border-gray-900"
                            >
                              <option value="">{t('-- Select Product --')}</option>
                              {products.map(p => (
                                <option key={p.id || p._id} value={p.id || p._id}>
                                  {p.name} (₹{p.sellingPrice})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer shrink-0"
                          title={t('Remove product row')}
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 xs:grid-cols-4 gap-2 items-end text-xs">
                        <div>
                          <label className="text-[10px] font-medium text-blue-700 block mb-0.5">{t('Return Qty')}</label>
                          <input
                            type="number"
                            min="0"
                            max={maxReturnable}
                            step="any"
                            readOnly={Boolean(r.isTracked)}
                            value={r.returnQty}
                            onChange={(e) => updateRowField(idx, 'returnQty', e.target.value)}
                            className={`w-full text-center px-2 py-1 border border-blue-200 rounded text-xs font-mono font-bold text-gray-900 ${r.isTracked ? 'bg-gray-100' : 'bg-blue-50/60'}`}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 block mb-0.5">{t('Rate (₹)')}</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={r.rate}
                            onChange={(e) => updateRowField(idx, 'rate', e.target.value)}
                            className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 block mb-0.5">{t('Discount (₹)')}</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={r.discount}
                            onChange={(e) => updateRowField(idx, 'discount', e.target.value)}
                            className="w-full px-2 py-1 border border-gray-200 rounded text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 block mb-0.5">{t('GST')}</label>
                          <div className="flex items-center gap-1">
                            <select
                              value={r.gstRate}
                              onChange={(e) => updateRowField(idx, 'gstRate', Number(e.target.value))}
                              className="flex-1 min-w-0 px-1 py-1 border border-gray-200 rounded text-[11px] font-mono bg-white"
                            >
                              {[0, 5, 12, 18, 28].map(g => (
                                <option key={g} value={g}>{g}%</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => updateRowField(idx, 'isTaxInclusive', !r.isTaxInclusive)}
                              className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer shrink-0 ${r.isTaxInclusive ? 'bg-gray-100 text-gray-600 border-gray-200' : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                            >
                              {r.isTaxInclusive ? t('Inc') : t('Exc')}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-gray-100 text-xs">
                        <span className="text-[11px] text-gray-500">{t('Return Amount')}</span>
                        <span className="font-mono font-bold text-gray-900">
                          ₹ {lineCalc.lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      {r.isTracked && (
                        <div className="bg-blue-50/60 border border-blue-200 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-blue-900">
                              {r.trackingType === 'imei'
  ? t('Select Sold IMEIs to Restock')
  : (r.trackingType === 'dual_serial' ? t('Select Sold AC Units to Restock') : t('Select Sold Serials to Restock'))}
                            </span>
                            <span className="font-mono font-bold text-blue-800">
                              {(r.selectedUnitIds || []).length} {t('Selected')}
                            </span>
                          </div>
                          {r.unitsLoading ? (
                            <SkeletonUnitChips count={4} />
                          ) : (r.availableUnits || []).length === 0 ? (
                            <p className="text-[11px] text-rose-600">{t('No eligible sold units left to return.')}</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                              {(r.availableUnits || []).map((u) => {
                                const uid = String(u.unitId || u.id || u._id || '');
                                const checked = (r.selectedUnitIds || []).includes(uid);
                                return (
                                  <button
                                    key={uid}
                                    type="button"
                                    onClick={() => toggleSellReturnUnit(idx, u)}
                                    className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                                      checked
                                        ? 'bg-gray-900 text-white border-gray-900'
                                        : 'bg-white text-gray-800 border-gray-200'
                                    }`}
                                  >
                                    {r.trackingType === 'dual_serial' && u.imei2 ? `In:${u.serialNumber} / Out:${u.imei2}` : `${u.serialNumber}${u.imei2 ? `/${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#163a63] text-white font-semibold text-xs">
                    <th className="py-2.5 px-3 min-w-[200px] border-r border-white/15">{t('Product')}</th>
                    <th className="py-2.5 px-3 text-center w-24 border-r border-white/15">{t('Sold Qty')}</th>
                    <th className="py-2.5 px-3 text-center w-32 border-r border-white/15">{t('Previous Return')}</th>
                    <th className="py-2.5 px-3 text-center w-28 border-r border-white/15">{t('Return Qty')}</th>
                    <th className="py-2.5 px-3 text-right w-28 border-r border-white/15">{t('Rate (₹)')}</th>
                    <th className="py-2.5 px-3 text-right w-28 border-r border-white/15">{t('Discount (₹)')}</th>
                    <th className="py-2.5 px-3 text-center w-32 border-r border-white/15">{t('GST %')}</th>
                    <th className="py-2.5 px-3 text-right w-36 border-r border-white/15">{t('Return Amount (₹)')}</th>
                    <th className="py-2.5 px-2 text-center w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="py-8 text-center text-gray-400">
                        <p className="text-xs font-medium text-gray-600">{t('No items loaded for return')}</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Search/pick an <b>{t('Original Invoice No.')}</b> above or click <b>{t('+ Add Product')}</b> below.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    rows.map((r, idx) => {
                      const isRowActive = activeRowIndex === idx;
                      const lineCalc = calcResult.rowCalculations[idx] || { lineTotal: 0 };
                      const maxReturnable = r.soldQty > 0 ? Math.max(0, r.soldQty - (r.previousReturn || 0)) : undefined;

                      return (
                        <React.Fragment key={r.rowKey}>
                        <tr
                          onClick={() => setActiveRowIndex(idx)}
                          className={`transition-colors ${isRowActive ? 'bg-blue-50/40' : 'hover:bg-gray-50/60'
                            }`}
                        >
                          {/* Product Selector */}
                          <td className="py-2 px-3 border-r border-gray-200">
                            {originalInvoiceId && r.soldQty > 0 ? (
                              <div className="font-medium text-gray-900 flex items-center justify-between gap-2">
                                <span>{r.name}</span>
                                <span className="text-[10px] font-mono text-gray-400">{r.isTaxInclusive ? t('Inc') : t('Exc')}</span>
                              </div>
                            ) : (
                              <select
                                value={r.id || ''}
                                onChange={(e) => handleManualProductSelectWithUnits(idx, e.target.value)}
                                className="w-full px-2 py-1 border border-gray-200 rounded bg-white text-xs font-medium text-gray-900 focus:outline-hidden focus:border-gray-900"
                              >
                                <option value="">{t('-- Select Product --')}</option>
                                {products.map(p => (
                                  <option key={p.id || p._id} value={p.id || p._id}>
                                    {p.name} (₹{p.sellingPrice})
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>

                          {/* Sold Qty */}
                          <td className="py-2 px-3 text-center font-mono text-gray-700 border-r border-gray-200">
                            {r.soldQty > 0 ? r.soldQty : '-'}
                          </td>

                          {/* Previous Return */}
                          <td className="py-2 px-3 text-center font-mono text-gray-600 border-r border-gray-200">
                            {r.previousReturn || 0}
                          </td>

                          {/* Return Qty (Highlighted Light Blue like reference) */}
                          <td className="py-1.5 px-2.5 bg-blue-50/60 border-r border-gray-200 text-center">
                            <input
                              type="number"
                              min="0"
                              max={maxReturnable}
                              step="any"
                              readOnly={Boolean(r.isTracked)}
                              value={r.returnQty}
                              onChange={(e) => updateRowField(idx, 'returnQty', e.target.value)}
                              className={`w-20 mx-auto block text-center px-2 py-1 border border-blue-200 rounded text-xs font-mono font-bold text-gray-900 focus:outline-hidden focus:border-blue-600 ${r.isTracked ? 'bg-gray-100' : 'bg-white'}`}
                            />
                          </td>

                          {/* Rate */}
                          <td className="py-1.5 px-2.5 border-r border-gray-200 text-right">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={r.rate}
                              onChange={(e) => updateRowField(idx, 'rate', e.target.value)}
                              className="w-24 ml-auto block text-right px-2 py-1 border border-transparent hover:border-gray-200 focus:border-gray-900 rounded text-xs font-mono text-gray-900 bg-transparent focus:bg-white focus:outline-hidden"
                            />
                          </td>

                          {/* Discount */}
                          <td className="py-1.5 px-2.5 border-r border-gray-200 text-right">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={r.discount}
                              onChange={(e) => updateRowField(idx, 'discount', e.target.value)}
                              className="w-20 ml-auto block text-right px-2 py-1 border border-transparent hover:border-gray-200 focus:border-gray-900 rounded text-xs font-mono text-gray-900 bg-transparent focus:bg-white focus:outline-hidden"
                            />
                          </td>

                          {/* GST % & Mode */}
                          <td className="py-1.5 px-2.5 border-r border-gray-200">
                            <div className="flex items-center justify-center gap-1">
                              <select
                                value={r.gstRate}
                                onChange={(e) => updateRowField(idx, 'gstRate', Number(e.target.value))}
                                className="px-1.5 py-1 border border-gray-200 rounded text-xs font-mono bg-white"
                              >
                                {[0, 5, 12, 18, 28].map(g => (
                                  <option key={g} value={g}>{g}%</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateRowField(idx, 'isTaxInclusive', !r.isTaxInclusive);
                                }}
                                title={t('Toggle Exclusive vs Inclusive GST')}
                                className={`px-1 py-0.5 rounded text-[9px] font-semibold border cursor-pointer ${r.isTaxInclusive
                                    ? 'bg-gray-100 text-gray-600 border-gray-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                  }`}
                              >
                                {r.isTaxInclusive ? t('Inc') : t('Exc')}
                              </button>
                            </div>
                          </td>

                          {/* Return Amount */}
                          <td className="py-2 px-3 bg-blue-50/70 text-right font-mono font-bold text-gray-900 tabular-nums border-r border-gray-200">
                            {lineCalc.lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>

                          {/* Inline Row Remove Button */}
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveRow(idx);
                              }}
                              title={t('Remove product row')}
                              className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer inline-flex items-center justify-center"
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </td>
                        </tr>
                        {r.isTracked && (
                          <tr className="bg-blue-50/30">
                            <td colSpan="9" className="px-3 py-2 border-b border-gray-200">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                                <span className="text-[11px] font-semibold text-blue-900">
                                  {r.trackingType === 'imei'
  ? t('Select Sold IMEIs to Restock')
  : (r.trackingType === 'dual_serial' ? t('Select Sold AC Units to Restock') : t('Select Sold Serials to Restock'))}
                                  {r.unitSnapshots?.[0]?.warrantyMonths ? ` • ${formatWarrantyLabel(r.unitSnapshots[0].warrantyMonths)}` : ''}
                                </span>
                                <span className="text-[11px] font-mono font-bold text-blue-800">
                                  {(r.selectedUnitIds || []).length} {t('Selected')} / {(r.availableUnits || []).length} {t('Available')}
                                </span>
                              </div>
                              {r.unitsLoading ? (
                                <SkeletonUnitChips count={4} />
                              ) : (r.availableUnits || []).length === 0 ? (
                                <p className="text-[11px] text-rose-600">{t('No eligible sold units left to return.')}</p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                  {(r.availableUnits || []).map((u) => {
                                    const uid = String(u.unitId || u.id || u._id || '');
                                    const checked = (r.selectedUnitIds || []).includes(uid);
                                    return (
                                      <button
                                        key={uid}
                                        type="button"
                                        onClick={() => toggleSellReturnUnit(idx, u)}
                                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer transition-colors ${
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
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add Product Action Button */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleAddProductRow}
              className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 rounded-md text-xs font-semibold text-gray-800 flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <span className="w-4 h-4 rounded bg-emerald-600 text-white flex items-center justify-center">
                <LuPlus className="w-[18px] h-[18px]" />
              </span>
              <span>{t('Add Product')}</span>
            </button>
          </div>

          {/* Bottom Split Section: Reason & Remarks + Refund Mode (Left) | Return Summary (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-1">

            {/* Left 7 Cols: Return Reason, Remarks, Refund Mode */}
            <div className="lg:col-span-7 space-y-3.5">
              <div className="grid grid-cols-12 items-center gap-2">
                <label className="col-span-12 sm:col-span-3 text-xs font-medium text-gray-700">{t('Return Reason')}</label>
                <div className="col-span-12 sm:col-span-9 space-y-2">
                  <select
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
                  >
                    {RETURN_REASONS.map(rs => (
                      <option key={rs} value={rs}>{rs}</option>
                    ))}
                  </select>
                  {returnReason === 'Other' && (
                    <input
                      type="text"
                      value={customReason}
                      onChange={(e) => setCustomReason(e.target.value)}
                      placeholder={t('Specify custom return reason...')}
                      className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-12 items-start gap-2">
                <label className="col-span-12 sm:col-span-3 text-xs font-medium text-gray-700 pt-1.5">{t('Remarks')}</label>
                <div className="col-span-12 sm:col-span-9">
                  <textarea
                    rows="3"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder={t('Optional internal notes or condition of returned items...')}
                    className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
                  />
                </div>
              </div>

              {/* Refund Mode Radio Buttons */}
              <div className="grid grid-cols-12 items-center gap-2 pt-1">
                <label className="col-span-12 sm:col-span-3 text-xs font-bold text-gray-800">{t('Refund Mode')}</label>
                <div className="col-span-12 sm:col-span-9 space-y-2">
                  <div className="flex flex-wrap items-center gap-4">
                    {['Cash', 'UPI', 'Card', 'Credit Note'].map(mode => (
                      <label key={mode} className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-800 cursor-pointer">
                        <input
                          type="radio"
                          name="refundMode"
                          checked={refundMode === mode}
                          onChange={() => setRefundMode(mode)}
                          className="w-3.5 h-3.5 accent-[#163a63] cursor-pointer"
                        />
                        <span>{mode}</span>
                      </label>
                    ))}
                  </div>

                  {refundMode === 'Credit Note' && isRegisteredCustomerId(customerId) && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={adjustKhata}
                        onChange={(e) => setAdjustKhata(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      <span>{t("Credit ₹{{amount}} directly in {{customer}}'s Khata Passbook", { amount: calcResult.totalRefundAmount.toFixed(2), customer: customerName })}</span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Right 5 Cols: Return Summary Box */}
            <div className="lg:col-span-5">
              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden shadow-2xs">
                <div className="bg-[#163a63] text-white px-3.5 py-2 flex items-center justify-between">
                  <span className="text-xs font-bold tracking-wide">{t('Return Summary')}</span>
                  <button
                    type="button"
                    onClick={() => setIsInterState(p => !p)}
                    className="text-[10px] bg-white/15 hover:bg-white/25 px-2 py-0.5 rounded font-medium cursor-pointer"
                  >
                    {isInterState ? t('IGST Mode') : t('CGST + SGST')}
                  </button>
                </div>

                <div className="divide-y divide-gray-200 text-xs">
                  <div className="px-3.5 py-2 flex justify-between items-center">
                    <span className="text-gray-600">{t('Subtotal')}</span>
                    <span className="font-mono font-medium text-gray-900">
                      ₹ {calcResult.subtotalGross.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="px-3.5 py-2 flex justify-between items-center">
                    <span className="text-gray-600">{t('Discount')}</span>
                    <span className="font-mono font-medium text-gray-900">
                      ₹ {calcResult.totalDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {isInterState ? (
                    <div className="px-3.5 py-2 flex justify-between items-center">
                      <span className="text-gray-600">{t('IGST')}</span>
                      <span className="font-mono font-medium text-gray-900">
                        ₹ {calcResult.igst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="px-3.5 py-2 flex justify-between items-center">
                        <span className="text-gray-600">{t('CGST')}</span>
                        <span className="font-mono font-medium text-gray-900">
                          ₹ {calcResult.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="px-3.5 py-2 flex justify-between items-center">
                        <span className="text-gray-600">{t('SGST')}</span>
                        <span className="font-mono font-medium text-gray-900">
                          ₹ {calcResult.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="px-3.5 py-2.5 bg-emerald-50/90 flex justify-between items-center">
                    <span className="font-bold text-gray-900 text-sm">{t('Total Refund Amount')}</span>
                    <span className="font-mono font-bold text-lg text-gray-950">
                      ₹ {calcResult.totalRefundAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

          </div>

          {/* Bottom Footer Strip */}
          <div className="pt-3 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <LuInfo className="w-[18px] h-[18px] theme-text shrink-0" />
              <span>{t('Stock will be updated after successful return saving.')}</span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end">
              <button
                type="button"
                onClick={handleResetNewReturn}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
              >
                <LuX className="w-[18px] h-[18px]" />
                <span>{t('Cancel')}</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting || calcResult.totalRefundAmount <= 0}
                onClick={() => handleSaveReturn(false)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuSave className="w-[18px] h-[18px]" />}
                <span>{t('Save Return')}</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting || calcResult.totalRefundAmount <= 0}
                onClick={() => handleSaveReturn(true)}
                className="col-span-2 sm:col-span-1 px-4 py-2 bg-[#1e60a8] hover:bg-[#174e8b] text-white rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isSubmitting ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuPrinter className="w-[18px] h-[18px]" />}
                <span>{t('Save & Print')}</span>
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* ===================================================================== */}
      {/* SAVED RETURNS REGISTER (With Search & 10-Slot Pagination)             */}
      {/* ===================================================================== */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-gray-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <LuRotateCcw className="w-[18px] h-[18px] text-gray-700" />
                {t('Sell Returns & Credit Notes History')}
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Total Refunds: <span className="font-mono font-semibold text-gray-900">₹{totalRefunded.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t('Search return no, invoice, customer...')}
                className="w-full pl-8 pr-3 py-1.5 bg-gray-50/70 border border-gray-200 rounded-lg text-xs focus:bg-white focus:outline-hidden focus:border-gray-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
            <DateRangeFilterBar
              range={historyDateRange}
              onRangeChange={setHistoryDateRange}
              customStartDate={historyCustomStartDate}
              customEndDate={historyCustomEndDate}
              onCustomStartChange={setHistoryCustomStartDate}
              onCustomEndChange={setHistoryCustomEndDate}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
            <MultiSelectFilter
              label={t('Refund Mode')}
              allLabel={t('All Modes')}
              selected={historyRefundModes}
              onChange={setHistoryRefundModes}
              options={[
                { value: 'Cash', label: t('Cash') },
                { value: 'UPI', label: t('UPI') },
                { value: 'Credit Note', label: t('Credit Note') },
                { value: 'Bank Transfer', label: t('Bank Transfer') }
              ]}
            />
            <MultiSelectFilter
              label={t('Reason')}
              allLabel={t('All Reasons')}
              selected={historyReasonFilters}
              onChange={setHistoryReasonFilters}
              options={returnReasonOptions}
            />
            {(historySearch || historyDateRange !== 'all' || historyRefundModes.length > 0 || historyReasonFilters.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setHistorySearch('');
                  setHistoryDateRange('all');
                  setHistoryCustomStartDate('');
                  setHistoryCustomEndDate('');
                  setHistoryRefundModes([]);
                  setHistoryReasonFilters([]);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
              >
                {t('Clear Filters')}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-gray-100">
          {pagedReturns.slice.length === 0 ? (
            <div className="py-10 text-center text-gray-400 p-4">
              <LuRotateCcw className="w-7 h-7 mx-auto mb-1 text-gray-300" />
              <p className="text-xs font-medium text-gray-600">{t('No sell returns recorded yet')}</p>
            </div>
          ) : (
            pagedReturns.slice.map(r => (
              <div key={r.id || r._id} className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-gray-900">{r.returnNumber}</span>
                    {r.originalInvoiceNumber && (
                      <span className="text-[10px] font-mono text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                        {t('vs {{invoiceNumber}}', { invoiceNumber: r.originalInvoiceNumber })}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-gray-400">{formatDisplayDate(r.date)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{sanitizeCustomerName(r.customer?.name) || '-'}</p>
                    {r.reason && <p className="text-[10px] text-gray-400 truncate">{t(r.reason)}</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono font-bold text-rose-700 text-sm block">₹{r.grandTotal}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded border border-gray-200 bg-gray-50 text-gray-700 font-medium">
                      {t(r.refundMode)} • {t('{{count}} item(s)', { count: r.items?.length || 0 })}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-gray-100">
                  {onPreviewDoc && (
                    <button
                      type="button"
                      onClick={() => onPreviewDoc(convertReturnToReceiptDoc(r))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg text-xs font-medium cursor-pointer"
                    >
                      <LuPrinter className="w-[18px] h-[18px] text-gray-500" />
                      <span>{t('Print')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeletingReturn(r)}
                    className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 rounded-lg cursor-pointer"
                    title={t('Delete Return')}
                  >
                    <LuTrash2 className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="bg-gray-50/80 border-b border-gray-200/80 text-gray-500 font-medium">
              <tr>
                <th className="py-2.5 px-3.5">{t('Return No')}</th>
                <th className="py-2.5 px-3.5">{t('Return Date')}</th>
                <th className="py-2.5 px-3.5">{t('Original Invoice')}</th>
                <th className="py-2.5 px-3.5">{t('Customer')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Items')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Refund Mode')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Refund Total (₹)')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedReturns.slice.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-gray-400">
                    <LuRotateCcw className="w-7 h-7 mx-auto mb-1 text-gray-300" />
                    <p className="text-xs font-medium text-gray-600">{t('No sell returns recorded yet')}</p>
                  </td>
                </tr>
              ) : (
                pagedReturns.slice.map(r => (
                  <tr key={r.id || r._id} className="hover:bg-gray-50/60">
                    <td className="py-2.5 px-3.5 font-mono font-bold text-gray-900">{r.returnNumber}</td>
                    <td className="py-2.5 px-3.5 font-mono text-gray-500">{formatDisplayDate(r.date)}</td>
                    <td className="py-2.5 px-3.5 font-mono text-gray-700">{r.originalInvoiceNumber || '-'}</td>
                    <td className="py-2.5 px-3.5">
                      <span className="font-medium text-gray-900 block">{sanitizeCustomerName(r.customer?.name) || '-'}</span>
                      {r.reason && <span className="text-[10px] text-gray-400">{r.reason}</span>}
                    </td>
                    <td className="py-2.5 px-3.5 text-center">
                      <span className="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded font-mono text-[11px]">{r.items?.length || 0}</span>
                    </td>
                    <td className="py-2.5 px-3.5 text-center">
                      <span className="text-[10px] px-2 py-0.5 rounded border border-gray-200 bg-gray-50 text-gray-700 font-medium">
                        {r.refundMode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono font-bold text-rose-700">₹{r.grandTotal}</td>
                    <td className="py-2.5 px-3.5">
                      <div className="flex items-center justify-center gap-1">
                        {onPreviewDoc && (
                          <button
                            type="button"
                            onClick={() => onPreviewDoc(convertReturnToReceiptDoc(r))}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded text-[11px] font-medium cursor-pointer"
                            title={t('Print Return Slip')}
                          >
                            <LuPrinter className="w-[18px] h-[18px] text-gray-500" />
                            <span>{t('Print')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeletingReturn(r)}
                          className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          title={t('Delete Return')}
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={pagedReturns.safePage}
          totalItems={filteredReturns.length}
          pageSize={historyPageSize}
          onPageChange={setHistoryPage}
          onPageSizeChange={setHistoryPageSize}
          label={t('sell returns')}
        />
      </div>

      {/* ===================================================================== */}
      {/* INVOICE LOOKUP PICKER MODAL (Paginated)                               */}
      {/* ===================================================================== */}
      {isInvoicePickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90dvh]">
            <div className="bg-[#163a63] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold">{t('Select Original Invoice')}</h3>
              <button onClick={() => setIsInvoicePickerOpen(false)} className="text-white/70 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <div className="p-3.5 border-b border-gray-100">
              <div className="relative">
                <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  autoFocus
                  value={invoicePickerSearch}
                  onChange={(e) => setInvoicePickerSearch(e.target.value)}
                  placeholder={t('Search by invoice no, customer name, or mobile...')}
                  className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:border-gray-900"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
              {pagedPickerInvoices.slice.length === 0 ? (
                <div className="py-10 text-center text-xs text-gray-400">{t('No matching invoices found.')}</div>
              ) : (
                pagedPickerInvoices.slice.map(inv => (
                  <button
                    key={inv.id || inv._id}
                    type="button"
                    onClick={() => loadInvoiceIntoForm(inv)}
                    className="w-full px-4 py-2.5 text-left theme-hover-item flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-gray-900">{inv.invoiceNumber}</span>
                        <span className="text-[10px] font-mono text-gray-400">{formatDisplayDate(inv.date)}</span>
                      </div>
                      <p className="text-gray-700 font-medium mt-0.5">
                        {sanitizeCustomerName(inv.customer?.name) || '-'} {inv.customer?.phone ? `(${inv.customer.phone})` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-bold text-gray-900 block">₹{inv.grandTotal}</span>
                      <span className="text-[10px] text-gray-400">{t('{{count}} item(s)', { count: inv.items?.length || 0 })}</span>
                    </div>
                  </button>
                ))
              )}
            </div>

            <Pagination
              compact
              currentPage={pagedPickerInvoices.safePage}
              totalItems={pickerInvoices.length}
              pageSize={10}
              onPageChange={setInvoicePickerPage}
              label={t('invoices')}
            />
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* DELETE CONFIRM MODAL                                                  */}
      {/* ===================================================================== */}
      {deletingReturn && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-rose-50 text-rose-600 rounded-lg">
                <LuTriangleAlert className="w-[18px] h-[18px]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900">{t('Delete Return {{returnNumber}}?', { returnNumber: deletingReturn.returnNumber })}</h3>
                <p className="text-xs text-gray-500 mt-1">
                  {t('Deleting this return will deduct the restored quantities back from stock and revert any Khata credit.')}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeletingReturn(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={handleDeleteReturn}
                disabled={isDeleting}
                className="px-3.5 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isDeleting && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                <span>{t('Delete Return')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
