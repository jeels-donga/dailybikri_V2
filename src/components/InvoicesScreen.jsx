import React, { useState, useMemo, useEffect, lazy, Suspense } from 'react';
import {
  LuFileText,
  LuSearch,
  LuPrinter,
  LuPenLine,
  LuTrash2,
  LuEye,
  LuCalendar,
  LuCircleCheckBig,
  LuClock,
  LuPlus,
  LuMinus,
  LuX,
  LuTriangleAlert,
  LuLoaderCircle,
  LuSave,
  LuUser,
  LuPhone,
  LuShoppingBag,
  LuIndianRupee,
  LuRefreshCw,
  LuRotateCcw,
  LuWallet,
  LuBell,
  LuRepeat,
  LuFileSpreadsheet,
  LuMessageSquare
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
const BankReconciliationPanel = lazy(() => import('./BankReconciliationPanel'));
const RecurringInvoicesPanel = lazy(() => import('./RecurringInvoicesPanel'));
import {
  computeAgingSummary,
  computeInvoiceAging,
  formatDisplayDateIN,
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { usePageHeader } from '../utils/pageHeader';
import useDebouncedValue from '../utils/useDebouncedValue';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { getEntityId } from '../utils/liveSync';
import { BankReconciliationSkeleton, RecurringInvoicesSkeleton } from './common/ScreenSkeletons';
import { apiClient, getApiData } from '../utils/apiClient';

export default function InvoicesScreen({ 
  invoices = [], 
  products = [], 
  customers = [], 
  settings = {},
  token, 
  userRole = 'admin',
  onRefresh, 
  onSelectInvoice,
  onEditInvoice,
  onAddSale,
  onReturnSale
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const canReconcileAndRecur = ['superAdmin', 'admin', 'manager', 'accountant'].includes(userRole);
  const canDeleteInvoices = ['superAdmin', 'admin', 'manager'].includes(userRole);
  const [activeSubTab, setActiveSubTab] = useState('register'); // 'register' | 'reconcile' | 'recurring'
  usePageHeader(
    'All Sales, Aging & Invoice Automation',
    'Track dues & aging, auto-reconcile Bank/UPI settlements, and run recurring B2B billing'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebouncedValue(searchTerm);
  const [paymentModeFilters, setPaymentModeFilters] = useState([]);
  const [statusFilters, setStatusFilters] = useState([]);
  const [agingBucketFilter, setAgingBucketFilter] = useState('all'); // 'all' | 'Current' | '1-7 Days' | '8-15 Days' | '16-30 Days' | '30+ Days'
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [shippingFilters, setShippingFilters] = useState([]);
  const [supplyFilters, setSupplyFilters] = useState([]);
  const [sourceFilters, setSourceFilters] = useState([]);
  const [itemSearchTerm, setItemSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [runningReminders, setRunningReminders] = useState(false);
  const [remindingId, setRemindingId] = useState('');
  const [reminderRunSummary, setReminderRunSummary] = useState(null);

  useEffect(() => {
    setPage(1);
  }, [
    searchTerm,
    paymentModeFilters,
    statusFilters,
    agingBucketFilter,
    dateRange,
    customStartDate,
    customEndDate,
    shippingFilters,
    supplyFilters,
    sourceFilters
  ]);
  
  // Notification toast
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: '' }

  // Modals state
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [deletingInvoice, setDeletingInvoice] = useState(null);
  const [payingInvoice, setPayingInvoice] = useState(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethodInput, setPayMethodInput] = useState('Cash');
  const [payNoteInput, setPayNoteInput] = useState('');
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Edit form state
  const [editForm, setEditForm] = useState({
    id: '',
    invoiceNumber: '',
    customerId: '',
    customerName: '',
    customerPhone: '',
    paymentMode: 'Cash',
    discount: 0,
    notes: '',
    items: []
  });

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const agingSummary = useMemo(() => computeAgingSummary(invoices), [invoices]);

  const filtered = invoices.filter(inv => {
    const q = debouncedSearchTerm.trim().toLowerCase();
    const matchSearch = !q ||
      (inv.invoiceNumber || '').toLowerCase().includes(q) ||
      (inv.customer?.name || '').toLowerCase().includes(q) ||
      (inv.customer?.phone || '').toLowerCase().includes(q);
    if (!matchSearch) return false;
    if (!isDateInFilterRange(inv.date || inv.createdAt, dateRange, customStartDate, customEndDate)) return false;

    const aging = computeInvoiceAging(inv);
    if (paymentModeFilters.length > 0 && !matchesMultiFilter(paymentModeFilters, inv.paymentMode || 'Cash', (v) => String(v).trim().toLowerCase())) {
      return false;
    }

    if (statusFilters.length > 0) {
      const dueAmt = Number(inv.dueAmount) || 0;
      const isDue = dueAmt > 0.01 || inv.status === 'PAID_PARTIAL' || inv.status === 'UNPAID';
      const isPartial = inv.status === 'PAID_PARTIAL';
      const isPaid = !isDue;
      const matchesAnyStatus = statusFilters.some((st) => {
        if (st === 'Paid') return isPaid;
        if (st === 'Partial') return isPartial;
        if (st === 'Due') return isDue;
        if (st === 'Overdue') return aging.isOverdue;
        return false;
      });
      if (!matchesAnyStatus) return false;
    }

    if (agingBucketFilter !== 'all' && aging.bucket !== agingBucketFilter) return false;

    if (shippingFilters.length > 0) {
      const shipVal = inv.shippingStatus || 'None';
      if (!matchesMultiFilter(shippingFilters, shipVal)) return false;
    }

    if (supplyFilters.length > 0) {
      const hasGstin = Boolean(String(inv.customer?.gstin || '').trim());
      const isInterState = Number(inv.igst) > 0;
      const matchesSupply = supplyFilters.some((sf) => {
        if (sf === 'B2B') return hasGstin;
        if (sf === 'B2C') return !hasGstin;
        if (sf === 'Inter-State') return isInterState;
        if (sf === 'Intra-State') return !isInterState;
        return false;
      });
      if (!matchesSupply) return false;
    }

    if (sourceFilters.length > 0) {
      if (!matchesMultiFilter(sourceFilters, inv.source || 'pos')) return false;
    }

    return true;
  });

  const hasActiveInvoiceFilters = Boolean(
    searchTerm.trim() ||
    paymentModeFilters.length > 0 ||
    statusFilters.length > 0 ||
    agingBucketFilter !== 'all' ||
    dateRange !== 'all' ||
    shippingFilters.length > 0 ||
    supplyFilters.length > 0 ||
    sourceFilters.length > 0
  );

  const clearInvoiceFilters = () => {
    setSearchTerm('');
    setPaymentModeFilters([]);
    setStatusFilters([]);
    setAgingBucketFilter('all');
    setDateRange('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setShippingFilters([]);
    setSupplyFilters([]);
    setSourceFilters([]);
  };

  const handleRemindInvoice = async (inv) => {
    const invId = inv.id || inv._id;
    setRemindingId(invId);
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.post(
        `/api/invoices/${invId}/remind`,
        { channel: 'auto' },
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', data.message || t('Reminder sent for {{invoiceNumber}}', { invoiceNumber: inv.invoiceNumber }));
        if (data.whatsappUrl && (!data.emailResult?.sent || inv.customer?.phone)) {
          window.open(data.whatsappUrl, '_blank', 'noopener,noreferrer');
        }
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Failed to send reminder'));
      }
    } catch {
      showToast('error', t('Network error sending reminder'));
    } finally {
      setRemindingId('');
    }
  };

  const handleRunAutoReminders = async () => {
    setRunningReminders(true);
    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.post(
        '/api/reminders/run',
        { force: false },
        {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        setReminderRunSummary(data);
        showToast(
          'success',
          data.processed > 0
            ? t('Auto-Reminders: {{emails}} email(s) sent, {{wa}} WhatsApp reminder(s) queued.', { emails: data.emailsSent, wa: data.whatsappQueued })
            : (data.reason || t('No overdue invoices currently eligible for reminders.'))
        );
        if (data.processed > 0 && onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Could not run auto-reminders'));
      }
    } catch {
      showToast('error', t('Network error running auto-reminders'));
    } finally {
      setRunningReminders(false);
    }
  };

  const handleOpenReceivePayment = (inv) => {
    const due = Number(inv.dueAmount) > 0 ? Number(inv.dueAmount) : Math.max(0, (Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0));
    setPayingInvoice(inv);
    setPayAmountInput(String(due));
    setPayMethodInput('Cash');
    setPayNoteInput('');
  };

  const handleConfirmReceivePayment = async (e) => {
    e.preventDefault();
    const payAmt = Number(payAmountInput);
    if (!payingInvoice || !payAmt || payAmt <= 0) return;

    const targetInvoice = payingInvoice;
    const invId = String(getEntityId(targetInvoice));
    const curPaid = Number(targetInvoice.paidAmount) || 0;
    const curDue = Number(targetInvoice.dueAmount) > 0
      ? Number(targetInvoice.dueAmount)
      : Math.max(0, (Number(targetInvoice.grandTotal) || 0) - curPaid);
    const applied = Math.min(curDue > 0 ? curDue : payAmt, payAmt);
    const nextPaid = parseFloat((curPaid + applied).toFixed(2));
    const nextDue = Math.max(0, parseFloat(((Number(targetInvoice.grandTotal) || 0) - nextPaid).toFixed(2)));
    const noteText = payNoteInput || 'Balance Payment Received';
    const payMethod = payMethodInput;
    const custId = String(targetInvoice.customer?.id || '');

    setPayingInvoice(null);

    const actions = [
      {
        type: 'update',
        domain: 'invoices',
        targetId: invId,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          payments: [
            ...(Array.isArray(targetInvoice.payments) ? targetInvoice.payments : []),
            { method: payMethod, amount: applied, date: new Date().toISOString(), note: noteText }
          ]
        },
        resolveServerItem: (d) => d?.invoice
      }
    ];
    if (isRegisteredCustomerId(custId)) {
      actions.push({
        type: 'balanceDelta',
        domain: 'customers',
        targetId: custId,
        delta: -applied
      });
    }

    const authToken = token || localStorage.getItem('ezo_token');
    runOptimisticDomain({
      actions,
      scope: 'invoices',
      errorMessage: t('Failed to record payment'),
      request: async () => {
        const res = await apiClient.post(
          `/api/invoices/${invId}/payment`,
          {
            amount: payAmt,
            method: payMethod,
            note: noteText
          },
          {
            silent: true,
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
          }
        );
        return { res, data: getApiData(res) };
      }
    });
  };

  const totalFilteredSales = filtered.reduce((acc, inv) => acc + (Number(inv.grandTotal) || 0), 0);
  const { slice: pagedInvoices, safePage } = paginate(filtered, page, pageSize);

  // --- DELETE HANDLER ---
  const handleDeleteInvoice = async () => {
    if (!deletingInvoice) return;
    setIsDeleting(true);

    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.delete(`/api/invoices/${deletingInvoice.id || deletingInvoice._id}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
      });

      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Invoice {{invoiceNumber}} deleted! Items returned to stock.', { invoiceNumber: deletingInvoice.invoiceNumber }));
        setDeletingInvoice(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Failed to delete invoice'));
      }
    } catch (err) {
      console.error('Delete invoice error:', err);
      showToast('error', t('Network error while deleting invoice'));
    } finally {
      setIsDeleting(false);
    }
  };

  // --- OPEN EDIT MODAL ---
  const handleOpenEdit = (inv) => {
    setEditingInvoice(inv);
    setEditForm({
      id: inv.id || inv._id,
      invoiceNumber: inv.invoiceNumber,
      customerId: isRegisteredCustomerId(inv.customer?.id) ? inv.customer.id : '',
      customerName: sanitizeCustomerName(inv.customer?.name),
      customerPhone: inv.customer?.phone || '',
      paymentMode: inv.paymentMode || 'Cash',
      discount: Number(inv.discount) || 0,
      notes: inv.notes || '',
      items: (inv.items || []).map(item => ({
        id: item.id || '',
        variantId: item.variantId || '',
        variantTitle: item.variantTitle || '',
        name: item.name || '',
        price: Number(item.price) || 0,
        originalPrice: item.originalPrice ? Number(item.originalPrice) : Number(item.price) || 0,
        quantity: Number(item.quantity) || 1,
        gstRate: Number(item.gstRate) || 0,
        isTaxInclusive: item.isTaxInclusive !== undefined ? Boolean(item.isTaxInclusive) : true,
        total: (Number(item.price) || 0) * (Number(item.quantity) || 1)
      }))
    });
  };

  // --- EDIT ITEM HELPERS ---
  const handleItemQuantityChange = (index, delta) => {
    setEditForm(prev => {
      const updated = [...prev.items];
      const newQty = Math.max(1, (Number(updated[index].quantity) || 1) + delta);
      updated[index] = {
        ...updated[index],
        quantity: newQty,
        total: parseFloat((updated[index].price * newQty).toFixed(2))
      };
      return { ...prev, items: updated };
    });
  };

  const handleItemPriceChange = (index, newPrice) => {
    setEditForm(prev => {
      const updated = [...prev.items];
      const priceVal = Math.max(0, Number(newPrice) || 0);
      updated[index] = {
        ...updated[index],
        price: priceVal,
        total: parseFloat((priceVal * (updated[index].quantity || 1)).toFixed(2))
      };
      return { ...prev, items: updated };
    });
  };

  const handleItemGstChange = (index, newGst) => {
    setEditForm(prev => {
      const updated = [...prev.items];
      updated[index] = {
        ...updated[index],
        gstRate: Math.max(0, Number(newGst) || 0)
      };
      return { ...prev, items: updated };
    });
  };

  const handleItemTaxModeToggle = (index) => {
    setEditForm(prev => {
      const updated = [...prev.items];
      updated[index] = {
        ...updated[index],
        isTaxInclusive: !updated[index].isTaxInclusive
      };
      return { ...prev, items: updated };
    });
  };

  const handleRemoveItem = (index) => {
    if (editForm.items.length <= 1) {
      alert(t('An invoice must contain at least one item.'));
      return;
    }
    setEditForm(prev => ({
      ...prev,
      items: prev.items.filter((_, idx) => idx !== index)
    }));
  };

  // Filter products for adding into invoice by name/title, SKU or barcode
  const searchedProducts = useMemo(() => {
    if (!itemSearchTerm.trim()) return products;
    const term = itemSearchTerm.trim().toLowerCase();
    return products.filter(p => 
      (p.name && p.name.toLowerCase().includes(term)) ||
      (p.barcode && p.barcode.toLowerCase().includes(term)) ||
      (p.sku && p.sku.toLowerCase().includes(term)) ||
      (p.hsnCode && p.hsnCode.toLowerCase().includes(term)) ||
      (p.hasVariants && p.variants?.some(v => 
        (v.title && v.title.toLowerCase().includes(term)) ||
        (v.barcode && v.barcode.toLowerCase().includes(term)) ||
        (v.sku && v.sku.toLowerCase().includes(term))
      ))
    );
  }, [products, itemSearchTerm]);

  const handleAddProductToInvoice = (productId, selectedVariant = null) => {
    if (!productId) return;
    const prod = products.find(p => p.id === productId || p._id === productId);
    if (!prod) return;

    const variantId = selectedVariant?.id || '';
    const variantTitle = selectedVariant?.title || '';
    const price = selectedVariant ? (Number(selectedVariant.sellingPrice) || 0) : (Number(prod.sellingPrice) || 0);
    const originalPrice = selectedVariant ? (Number(selectedVariant.originalPrice || selectedVariant.sellingPrice) || 0) : (Number(prod.originalPrice || prod.sellingPrice) || 0);

    setEditForm(prev => {
      const existingIdx = prev.items.findIndex(it => 
        (it.id === prod.id || it.id === prod._id) && 
        (variantId ? it.variantId === variantId : !it.variantId)
      );
      if (existingIdx >= 0) {
        // Increment quantity
        const updated = [...prev.items];
        const newQty = (Number(updated[existingIdx].quantity) || 1) + 1;
        updated[existingIdx] = {
          ...updated[existingIdx],
          quantity: newQty,
          total: parseFloat((updated[existingIdx].price * newQty).toFixed(2))
        };
        return { ...prev, items: updated };
      }

      // Add new item
      const newItem = {
        id: prod.id || prod._id,
        variantId,
        variantTitle,
        name: variantTitle ? `${prod.name} (${variantTitle})` : prod.name,
        price,
        originalPrice,
        quantity: 1,
        gstRate: Number(prod.gstRate) || 0,
        isTaxInclusive: prod.isTaxInclusive !== undefined ? Boolean(prod.isTaxInclusive) : (prod.taxType ? prod.taxType === 'inclusive' : true),
        total: price
      };
      return { ...prev, items: [...prev.items, newItem] };
    });
  };

  const handleSelectCustomer = (customerId) => {
    if (!isRegisteredCustomerId(customerId)) {
      setEditForm(prev => ({
        ...prev,
        customerId: '',
        customerName: '',
        customerPhone: ''
      }));
    } else {
      const cust = customers.find(c => c.id === customerId || c._id === customerId);
      if (cust) {
        setEditForm(prev => ({
          ...prev,
          customerId: cust.id || cust._id,
          customerName: cust.name,
          customerPhone: cust.phone || ''
        }));
      }
    }
  };

  // Dynamic calculations for Edit Modal
  let editTotalTax = 0;
  let editTotalTaxable = 0;
  const editGrossAmount = editForm.items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  
  editForm.items.forEach(item => {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price) || 0;
    const lineTotal = price * qty;
    const gstRate = Number(item.gstRate) || 0;
    const isInc = Boolean(item.isTaxInclusive);

    if (isInc && gstRate > 0) {
      const taxPart = (lineTotal * gstRate) / (100 + gstRate);
      editTotalTax += taxPart;
      editTotalTaxable += (lineTotal - taxPart);
    } else {
      const taxPart = lineTotal * (gstRate / 100);
      editTotalTax += taxPart;
      editTotalTaxable += lineTotal;
    }
  });

  const editDiscountAmount = Math.max(0, Number(editForm.discount) || 0);
  const editTaxableRatio = editGrossAmount > 0 && editDiscountAmount > 0 
    ? Math.max(0, (editGrossAmount - editDiscountAmount) / editGrossAmount) 
    : 1;
  const editEffectiveTaxable = editTotalTaxable * editTaxableRatio;
  const editEffectiveTax = editTotalTax * editTaxableRatio;
  const editGrandTotal = Math.max(0, parseFloat((editEffectiveTaxable + editEffectiveTax).toFixed(2)));

  // --- SAVE EDIT HANDLER (optimistic with rollback) ---
  const handleSaveInvoice = async (e) => {
    e.preventDefault();
    if (!editForm.items.length) {
      alert(t('Invoice must have at least 1 item'));
      return;
    }

    const invId = String(editForm.id);
    const payload = {
      customer: {
        id: isRegisteredCustomerId(editForm.customerId) ? editForm.customerId : '',
        name: sanitizeCustomerName(editForm.customerName),
        phone: editForm.customerPhone.trim()
      },
      paymentMode: editForm.paymentMode,
      discount: editDiscountAmount,
      notes: editForm.notes.trim(),
      items: editForm.items.map(item => ({
        id: item.id,
        variantId: item.variantId || '',
        variantTitle: item.variantTitle || '',
        name: item.name,
        quantity: Number(item.quantity) || 1,
        price: Number(item.price) || 0,
        originalPrice: item.originalPrice ? Number(item.originalPrice) : Number(item.price) || 0,
        gstRate: Number(item.gstRate) || 0,
        isTaxInclusive: item.isTaxInclusive !== undefined ? Boolean(item.isTaxInclusive) : true,
        total: parseFloat(((Number(item.price) || 0) * (Number(item.quantity) || 1)).toFixed(2))
      }))
    };

    const existingPaid = Number(editingInvoice?.paidAmount) || 0;
    const optimisticPaid = editForm.paymentMode === 'Udhaar' ? 0 : editGrandTotal;
    const optimisticDue = editForm.paymentMode === 'Udhaar'
      ? editGrandTotal
      : Math.max(0, parseFloat((editGrandTotal - Math.max(existingPaid, optimisticPaid)).toFixed(2)));

    setEditingInvoice(null);

    const authToken = token || localStorage.getItem('ezo_token');
    runOptimisticDomain({
      actions: {
        type: 'update',
        domain: 'invoices',
        targetId: invId,
        patch: {
          ...payload,
          subTotal: parseFloat(editEffectiveTaxable.toFixed(2)),
          taxTotal: parseFloat(editEffectiveTax.toFixed(2)),
          grandTotal: editGrandTotal,
          paidAmount: editForm.paymentMode === 'Udhaar' ? existingPaid : optimisticPaid,
          dueAmount: optimisticDue
        },
        resolveServerItem: (d) => d?.invoice
      },
      scope: 'invoices',
      errorMessage: t('Failed to update invoice'),
      request: async () => {
        const res = await apiClient.put(`/api/invoices/${invId}`, payload, {
          silent: true,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        });
        return { res, data: getApiData(res) };
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      
      {/* Toast Notification */}
      {toast && (
        <div className={`p-3 rounded-lg flex items-center justify-between text-xs font-medium border shadow-2xs transition-colors ${
          toast.type === 'success' 
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <LuCircleCheckBig className="w-[18px] h-[18px] text-emerald-600" /> : <LuTriangleAlert className="w-[18px] h-[18px] text-rose-600" />}
            <span>{toast.message}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-gray-400 hover:text-gray-600 p-0.5">
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* Sub-Module Switcher & Actions */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveSubTab('register')}
              className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeSubTab === 'register' ? 'bg-white text-gray-900 shadow-2xs font-semibold' : 'text-gray-600'
              }`}
            >
              <LuFileText className="w-[18px] h-[18px]" />
              <span>{t('Register & Aging')}</span>
            </button>
            {canReconcileAndRecur && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('reconcile')}
                  className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
                    activeSubTab === 'reconcile' ? 'bg-white text-gray-900 shadow-2xs font-semibold' : 'text-gray-600'
                  }`}
                >
                  <LuFileSpreadsheet className="w-[18px] h-[18px] text-emerald-600" />
                  <span>{t('Bank / UPI Reconcile')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('recurring')}
                  className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
                    activeSubTab === 'recurring' ? 'bg-white text-gray-900 shadow-2xs font-semibold' : 'text-gray-600'
                  }`}
                >
                  <LuRepeat className="w-[18px] h-[18px] text-blue-600" />
                  <span>{t('Recurring')}</span>
                </button>
              </>
            )}
          </div>

          {onAddSale && (
            <button
              onClick={onAddSale}
              className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer shadow-xs"
            >
              <LuPlus className="w-[18px] h-[18px]" />
              <span>{t('Add Sale')}</span>
            </button>
          )}
        </div>

        {activeSubTab === 'register' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-gray-100">
            <div className="flex flex-wrap items-center gap-2">
              <div className="bg-gray-50 border border-gray-200/80 px-2.5 py-1 rounded-md text-xs font-medium text-gray-600">
                Bills: <span className="font-semibold text-gray-900 font-mono">{filtered.length}</span>
              </div>
              <div className="bg-gray-50 border border-gray-200/80 px-2.5 py-1 rounded-md text-xs font-medium text-gray-600">
                Sales: <span className="font-semibold text-gray-900 font-mono tabular-nums">₹{totalFilteredSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRunAutoReminders}
              disabled={runningReminders}
              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {runningReminders ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuBell className="w-[18px] h-[18px] text-amber-700" />}
              <span>{t('Run Auto-Reminders')}</span>
            </button>
          </div>
        )}
      </div>

      {activeSubTab === 'register' && (
        <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs flex flex-wrap items-center gap-2">
          <DateRangeFilterBar
            range={dateRange}
            onRangeChange={setDateRange}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            onCustomStartChange={setCustomStartDate}
            onCustomEndChange={setCustomEndDate}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <MultiSelectFilter
            label={t('Payment Mode')}
            allLabel={t('All Payment Modes')}
            selected={paymentModeFilters}
            onChange={setPaymentModeFilters}
            options={[
              { value: 'Cash', label: 'Cash' },
              { value: 'UPI', label: 'UPI' },
              { value: 'Udhaar', label: 'Udhaar' },
              { value: 'Card', label: 'Card' },
              { value: 'Bank Transfer', label: 'Bank Transfer' }
            ]}
          />
          <MultiSelectFilter
            label={t('Status')}
            allLabel={t('All Statuses')}
            selected={statusFilters}
            onChange={setStatusFilters}
            options={['Paid', 'Partial', 'Due', 'Overdue']}
          />
          <MultiSelectFilter
            label={t('Shipping')}
            allLabel={t('All Shipping')}
            selected={shippingFilters}
            onChange={setShippingFilters}
            options={[
              { value: 'None', label: t('None / Counter') },
              { value: 'Ordered', label: t('Ordered') },
              { value: 'Packed', label: t('Packed') },
              { value: 'Shipped', label: t('Shipped') },
              { value: 'Delivered', label: t('Delivered') },
              { value: 'Cancelled', label: t('Cancelled') }
            ]}
          />
          <MultiSelectFilter
            label={t('GST / Supply')}
            allLabel={t('All Supply')}
            selected={supplyFilters}
            onChange={setSupplyFilters}
            options={[
              { value: 'B2B', label: t('B2B (GSTIN)') },
              { value: 'B2C', label: t('B2C') },
              { value: 'Intra-State', label: t('Intra-State') },
              { value: 'Inter-State', label: t('Inter-State') }
            ]}
          />
          <MultiSelectFilter
            label={t('Source')}
            allLabel={t('All Sources')}
            selected={sourceFilters}
            onChange={setSourceFilters}
            options={[
              { value: 'pos', label: t('POS') },
              { value: 'add_sale', label: t('Add Sale') },
              { value: 'recurring', label: t('Recurring') },
              { value: 'import', label: t('Imported') }
            ]}
          />
          {hasActiveInvoiceFilters && (
            <button
              type="button"
              onClick={clearInvoiceFilters}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      )}

      {canReconcileAndRecur && activeSubTab === 'reconcile' && (
        <Suspense fallback={<BankReconciliationSkeleton />}>
          <BankReconciliationPanel
            invoices={invoices}
            token={token}
            onRefreshInvoices={onRefresh}
            onToast={showToast}
          />
        </Suspense>
      )}

      {canReconcileAndRecur && activeSubTab === 'recurring' && (
        <Suspense fallback={<RecurringInvoicesSkeleton />}>
          <RecurringInvoicesPanel
            products={products}
            customers={customers}
            token={token}
            onInvoiceGenerated={async () => {
              if (onRefresh) await onRefresh();
            }}
            onToast={showToast}
          />
        </Suspense>
      )}

      {(activeSubTab === 'register' || !canReconcileAndRecur) && (
        <>
          {/* Overdue Aging Strip */}
          {agingSummary.totalDueCount > 0 && (
            <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-gray-800 flex items-center gap-1.5">
                  <LuClock className="w-[18px] h-[18px] text-amber-600" />
                  {t('Receivables Aging Breakdown ({{count}} open bills • Due ₹{{amount}})', {
                    count: agingSummary.totalDueCount,
                    amount: agingSummary.totalDueAmount.toLocaleString('en-IN')
                  })}
                </span>
                {agingBucketFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setAgingBucketFilter('all')}
                    className="text-[11px] text-blue-600 hover:underline font-medium cursor-pointer"
                  >
                    {t('Show All Buckets')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { key: 'Current', data: agingSummary.buckets.current, color: 'border-gray-200 bg-gray-50 text-gray-800' },
                  { key: '1-7 Days', data: agingSummary.buckets.d1_7, color: 'border-amber-200 bg-amber-50/70 text-amber-900' },
                  { key: '8-15 Days', data: agingSummary.buckets.d8_15, color: 'border-orange-200 bg-orange-50/80 text-orange-900' },
                  { key: '16-30 Days', data: agingSummary.buckets.d16_30, color: 'border-rose-200 bg-rose-50/70 text-rose-900' },
                  { key: '30+ Days', data: agingSummary.buckets.d30Plus, color: 'border-red-300 bg-red-50 text-red-900' }
                ].map((b) => {
                  const active = agingBucketFilter === b.key;
                  return (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => setAgingBucketFilter(active ? 'all' : b.key)}
                      className={`p-2 rounded-lg border text-left cursor-pointer transition-all ${b.color} ${
                        active ? 'ring-2 ring-gray-900' : 'hover:opacity-90'
                      }`}
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wide">{t(b.key)}</div>
                      <div className="text-xs font-mono font-bold mt-0.5">
                        ₹{b.data.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </div>
                      <div className="text-[10px] opacity-75">{t('{{count}} invoice(s)', { count: b.data.count })}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Auto-Reminder Run Result Drawer */}
          {reminderRunSummary && reminderRunSummary.processed > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-900">
                  {t('Auto-Reminder Queue ({{emails}} Email sent, {{wa}} WhatsApp ready)', {
                    emails: reminderRunSummary.emailsSent,
                    wa: reminderRunSummary.whatsappQueued
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => setReminderRunSummary(null)}
                  className="text-amber-700 hover:text-amber-950 cursor-pointer"
                >
                  <LuX className="w-[18px] h-[18px]" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {reminderRunSummary.items.slice(0, 8).map((item) => (
                  <a
                    key={item.invoiceId}
                    href={item.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-amber-200 rounded-lg text-[11px] font-medium text-gray-800 hover:bg-emerald-50"
                  >
                    <LuMessageSquare className="w-[18px] h-[18px] text-emerald-600" />
                    <span>{item.invoiceNumber} ({item.customerName}) • ₹{item.dueAmount}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

      {/* Search Bar */}
      <div className="relative">
        <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={t('Search invoice number, customer name or phone...')}
          className="w-full pl-8 pr-12 py-2 bg-white border border-gray-200 rounded-lg text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:outline-hidden focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition-colors shadow-2xs"
        />
        {searchTerm && (
          <button 
            onClick={() => setSearchTerm('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs font-medium cursor-pointer"
          >
            {t('Clear')}
          </button>
        )}
      </div>

      {/* Invoices Table & Mobile Cards */}
      <div className="bg-white rounded-xl shadow-2xs border border-gray-200/80 overflow-hidden">
        
        {/* Mobile Responsive Invoices List (< md) */}
        <div className="md:hidden divide-y divide-gray-100">
          {pagedInvoices.length === 0 ? (
            <div className="py-12 text-center text-gray-400 p-4">
              <LuFileText className="w-8 h-8 mx-auto mb-1 text-gray-300" />
              <p className="text-xs font-medium text-gray-600">{t('No invoices found')}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{t('Completed bills from POS will appear here.')}</p>
            </div>
          ) : (
            pagedInvoices.map(inv => {
              const aging = computeInvoiceAging(inv);
              const invId = inv.id || inv._id;
              return (
              <div key={invId} className="p-3.5 space-y-2.5 hover:bg-gray-50/60 transition-colors">
                {/* Header: Inv Number + Date */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-gray-900">{inv.invoiceNumber}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded-sm font-mono border border-gray-200/80 bg-gray-50 text-gray-700">
                      {t(inv.paymentMode)}
                    </span>
                    {Number(inv.dueAmount) > 0 && (
                      <span className="text-[9px] font-mono font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                        {t('Due')} ₹{inv.dueAmount}
                      </span>
                    )}
                    {aging.isOverdue && (
                      <span className="text-[9px] font-mono font-bold text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                        {t('Overdue {{days}}d', { days: aging.daysOverdue })}
                      </span>
                    )}
                    {inv.source === 'recurring' && (
                      <span className="text-[9px] font-medium text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                        {t('Recurring')}
                      </span>
                    )}
                    {inv.returnStatus && (
                      <span className="text-[9px] font-medium text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                        {inv.returnStatus === 'FULL_RETURN' ? t('Returned') : t('Partial Ret')}
                      </span>
                    )}
                  </div>
                  <span className="text-gray-400 font-mono text-[11px]">
                    {new Date(inv.date).toLocaleDateString()} {new Date(inv.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                {/* Customer & Items count */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-gray-900 block truncate">
                      {sanitizeCustomerName(inv.customer?.name) || '-'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-gray-400 font-mono">
                      {inv.customer?.phone && <span>{inv.customer.phone}</span>}
                      {aging.isDue && <span>{t('Due')}: {formatDisplayDateIN(aging.dueDate)}</span>}
                      {Number(inv.reminderCount) > 0 && (
                        <span className="text-amber-700">• {t('{{count}}x reminded', { count: inv.reminderCount })}</span>
                      )}
                    </div>
                  </div>
                  <span className="bg-gray-100 text-gray-600 px-2 py-0.5 rounded font-mono text-[11px] shrink-0">
                    {inv.items?.length || 0} {inv.items?.length === 1 ? t('item') : t('items')}
                  </span>
                </div>

                {/* Amount & Quick Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-gray-100">
                  <div>
                    <span className="text-[10px] text-gray-400 block">{t('Grand Total')}</span>
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono font-bold text-base text-gray-900">₹{inv.grandTotal}</span>
                      {inv.taxTotal > 0 && (
                        <span className="text-[10px] text-gray-400 font-mono">{t('Tax')}: ₹{inv.taxTotal}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => onSelectInvoice(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white text-gray-700 border border-gray-200 theme-hover-item rounded-lg text-xs font-medium transition-colors shadow-2xs cursor-pointer"
                      title={t('View & print receipt')}
                    >
                      <LuPrinter className="w-[18px] h-[18px]" />
                      <span>{t('View')}</span>
                    </button>

                    {(Number(inv.dueAmount) > 0) && (
                      <>
                        <button
                          onClick={() => handleOpenReceivePayment(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          <LuWallet className="w-[18px] h-[18px]" />
                          <span>{t('Pay Due')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={remindingId === invId}
                          onClick={() => handleRemindInvoice(inv)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-60"
                          title={t('Send Email / WhatsApp payment reminder')}
                        >
                          {remindingId === invId ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuBell className="w-[18px] h-[18px]" />}
                          <span>{t('Remind')}</span>
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => {
                        if (onEditInvoice) {
                          onEditInvoice(inv);
                        } else {
                          handleOpenEdit(inv);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white text-gray-700 border border-gray-200 theme-hover-item rounded-lg text-xs font-medium transition-colors shadow-2xs cursor-pointer"
                      title={t('Edit invoice')}
                    >
                      <LuPenLine className="w-[18px] h-[18px]" />
                      <span>{t('Edit')}</span>
                    </button>

                    {onReturnSale && (
                      <button
                        onClick={() => onReturnSale(inv)}
                        className="p-1.5 text-gray-500 hover:text-amber-700 hover:bg-amber-50 border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title={t('Sell Return')}
                      >
                        <LuRotateCcw className="w-[18px] h-[18px]" />
                      </button>
                    )}

                    {canDeleteInvoices && (
                      <button
                        onClick={() => setDeletingInvoice(inv)}
                        className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        title={t('Delete invoice')}
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-gray-50/80 border-b border-gray-200/80 text-gray-500 font-medium">
              <tr>
                <th className="py-2.5 px-3.5">{t('Invoice no')}</th>
                <th className="py-2.5 px-3.5">{t('Date & Due')}</th>
                <th className="py-2.5 px-3.5">{t('Customer')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Items')}</th>
                <th className="py-2.5 px-3.5 text-center">{t('Payment / Aging')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Tax (GST)')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Grand total')}</th>
                <th className="py-2.5 px-3.5 text-center min-w-[170px]">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-normal">
              {pagedInvoices.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-gray-400">
                    <LuFileText className="w-8 h-8 mx-auto mb-1 text-gray-300" />
                    <p className="text-xs font-medium text-gray-600">{t('No invoices found')}</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">{t('Completed bills from POS will appear here.')}</p>
                  </td>
                </tr>
              ) : (
                pagedInvoices.map(inv => {
                  const aging = computeInvoiceAging(inv);
                  const invId = inv.id || inv._id;
                  return (
                  <tr key={invId} className="hover:bg-gray-50/60 transition-colors">
                  
                    {/* Invoice No */}
                    <td className="py-2.5 px-3.5 font-mono font-medium text-gray-900">
                      <div>{inv.invoiceNumber}</div>
                      {inv.source === 'recurring' && (
                        <span className="text-[9px] font-sans font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                          {t('Recurring')}
                        </span>
                      )}
                    </td>

                    {/* Date & Due */}
                    <td className="py-2.5 px-3.5 text-gray-500 font-mono">
                      <div>{new Date(inv.date).toLocaleDateString()} {new Date(inv.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                      {aging.isDue && (
                        <div className={`text-[10px] ${aging.isOverdue ? 'text-rose-600 font-semibold' : 'text-gray-400'}`}>
                          {t('Due')}: {formatDisplayDateIN(aging.dueDate)}
                        </div>
                      )}
                    </td>

                    {/* Customer */}
                    <td className="py-2.5 px-3.5">
                      <span className="font-medium text-gray-900 block">
                        {sanitizeCustomerName(inv.customer?.name) || '-'}
                      </span>
                      {inv.customer?.phone && (
                        <span className="text-[10px] text-gray-400 font-mono">{inv.customer.phone}</span>
                      )}
                    </td>

                    {/* Items count */}
                    <td className="py-2.5 px-3.5 text-center">
                      <span className="bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded font-mono text-[11px]">
                        {inv.items?.length || 0}
                      </span>
                    </td>

                    {/* Payment Mode & Due / Aging Status */}
                    <td className="py-2.5 px-3.5 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded-sm font-mono border border-gray-200/80 bg-white text-gray-700">
                          {t(inv.paymentMode)}
                        </span>
                        {Number(inv.dueAmount) > 0 && (
                          <span className="text-[9px] font-mono font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                            {t('Due')} ₹{inv.dueAmount}
                          </span>
                        )}
                        {aging.isOverdue && (
                          <span className="text-[9px] font-mono font-bold text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                            {t('Overdue {{days}}d', { days: aging.daysOverdue })}
                          </span>
                        )}
                        {Number(inv.reminderCount) > 0 && (
                          <span className="text-[9px] text-gray-500">
                            {t('Reminded {{count}}x', { count: inv.reminderCount })}
                          </span>
                        )}
                        {inv.returnStatus && (
                          <span className="text-[9px] font-medium text-rose-700 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                            {inv.returnStatus === 'FULL_RETURN' ? t('Returned') : t('Partial Ret')}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Tax */}
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-gray-500">
                      ₹{inv.taxTotal}
                    </td>

                    {/* Grand Total */}
                    <td className="py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums text-gray-900 text-sm">
                      ₹{inv.grandTotal}
                    </td>

                    {/* Actions: View, Pay Due, Remind, Edit, Return, Delete */}
                    <td className="py-2.5 px-3.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        
                        {/* View / Print Bill */}
                        <button
                          onClick={() => onSelectInvoice(inv)}
                          title={t('View & print receipt')}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-white text-gray-700 border border-gray-200 theme-hover-item rounded-md text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          <LuPrinter className="w-[18px] h-[18px]" />
                          <span>{t('View')}</span>
                        </button>

                        {/* Receive Due Payment & Remind */}
                        {(Number(inv.dueAmount) > 0) && (
                          <>
                            <button
                              onClick={() => handleOpenReceivePayment(inv)}
                              title={t('Receive Balance Payment')}
                              className="p-1 text-amber-700 hover:bg-amber-50 border border-amber-200 rounded-md transition-colors cursor-pointer"
                            >
                              <LuWallet className="w-[18px] h-[18px]" />
                            </button>
                            <button
                              type="button"
                              disabled={remindingId === invId}
                              onClick={() => handleRemindInvoice(inv)}
                              title={t('Send Payment Reminder (Email / WhatsApp)')}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md transition-colors cursor-pointer disabled:opacity-60"
                            >
                              {remindingId === invId ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuBell className="w-[18px] h-[18px]" />}
                            </button>
                          </>
                        )}

                        {/* Edit Invoice */}
                        <button
                          onClick={() => {
                            if (onEditInvoice) {
                              onEditInvoice(inv);
                            } else {
                              handleOpenEdit(inv);
                            }
                          }}
                          title={t('Edit sale / invoice')}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-white text-gray-700 border border-gray-200 theme-hover-item rounded-md text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          <LuPenLine className="w-[18px] h-[18px]" />
                          <span>{t('Edit')}</span>
                        </button>

                        {/* Sell Return */}
                        {onReturnSale && (
                          <button
                            onClick={() => onReturnSale(inv)}
                            title={t('Create Sell Return')}
                            className="p-1 text-gray-400 hover:text-amber-700 hover:bg-amber-50 border border-transparent hover:border-amber-200 rounded-md transition-colors cursor-pointer"
                          >
                            <LuRotateCcw className="w-[18px] h-[18px]" />
                          </button>
                        )}

                        {/* Delete Invoice */}
                        {canDeleteInvoices && (
                          <button
                            onClick={() => setDeletingInvoice(inv)}
                            title={t('Delete invoice (restores stock)')}
                            className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-100 rounded-md transition-colors cursor-pointer"
                          >
                            <LuTrash2 className="w-[18px] h-[18px]" />
                          </button>
                        )}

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
          currentPage={safePage}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          label={t('sales')}
        />
      </div>
      </>
      )}

      {/* --- RECEIVE DUE PAYMENT MODAL --- */}
      {payingInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col">
            <div className="bg-gray-900 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <LuWallet className="w-[18px] h-[18px] text-emerald-400" />
                {t('Receive Payment ({{invoiceNumber}})', { invoiceNumber: payingInvoice.invoiceNumber })}
              </h3>
              <button onClick={() => setPayingInvoice(null)} className="text-gray-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleConfirmReceivePayment} className="p-4 sm:p-5 space-y-3 text-xs overflow-y-auto">
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 flex flex-wrap justify-between items-center gap-2">
                <div>
                  <p className="font-semibold text-gray-900">{payingInvoice.customer?.name || t('Customer')}</p>
                  <p className="text-[11px] text-gray-500">{t('Grand Total')}: ₹{payingInvoice.grandTotal} • {t('Paid')}: ₹{payingInvoice.paidAmount || 0}</p>
                </div>
                <span className="font-mono font-bold text-amber-700 text-sm">{t('Due')}: ₹{payingInvoice.dueAmount}</span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Amount Received (₹) *')}</label>
                <input
                  required
                  type="number"
                  min="0.01"
                  max={payingInvoice.dueAmount || payingInvoice.grandTotal}
                  step="any"
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg font-mono font-bold text-gray-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Payment Method')}</label>
                <select
                  value={payMethodInput}
                  onChange={(e) => setPayMethodInput(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                >
                  <option value="Cash">{t('Cash')}</option>
                  <option value="UPI">{t('UPI')}</option>
                  <option value="Card">{t('Card')}</option>
                  <option value="Bank Transfer">{t('Bank Transfer')}</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-500 mb-1">{t('Payment Note / Reference')}</label>
                <input
                  type="text"
                  value={payNoteInput}
                  onChange={(e) => setPayNoteInput(e.target.value)}
                  placeholder={t('Optional UTR / reference...')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg font-medium cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isRecordingPayment}
                  className="px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isRecordingPayment && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{t('Save Payment')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- DELETE CONFIRMATION MODAL --- */}
      {deletingInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden my-auto max-h-[92dvh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
            
            {/* Header */}
            <div className="bg-rose-50 border-b border-rose-100 p-5 flex items-start gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl">
                <LuTriangleAlert className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-rose-900">{t('Delete Invoice?')}</h3>
                <p className="text-xs text-rose-700 mt-0.5">
                  Invoice <span className="font-mono font-bold">{deletingInvoice.invoiceNumber}</span> will be permanently removed.
                </p>
              </div>
              <button 
                onClick={() => setDeletingInvoice(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Bill Summary */}
            <div className="p-5 space-y-4">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('Customer:')}</span>
                  <span className="font-semibold text-slate-800">{sanitizeCustomerName(deletingInvoice.customer?.name) || '-'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('Amount:')}</span>
                  <span className="font-mono font-bold text-slate-900">₹{deletingInvoice.grandTotal} ({t(deletingInvoice.paymentMode)})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('Items:')}</span>
                  <span className="font-medium text-slate-700">{t('{{count}} product(s)', { count: deletingInvoice.items?.length || 0 })}</span>
                </div>
              </div>

              {/* Stock and Khata restoration notice */}
              <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200 text-xs text-amber-800 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-amber-900">
                  <LuRefreshCw className="w-[18px] h-[18px]" />
                  {t('Automatic Adjustments:')}
                </p>
                <p>{t('• All sold quantities will be automatically restored back to product inventory stock.')}</p>
                {deletingInvoice.paymentMode === 'Udhaar' && (
                  <p>{t("• Customer's Khata balance will be reduced by ₹{{amount}}.", { amount: deletingInvoice.grandTotal })}</p>
                )}
              </div>
            </div>

            {/* Modal Buttons */}
            <div className="bg-slate-50 px-5 py-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingInvoice(null)}
                disabled={isDeleting}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold transition-all cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleDeleteInvoice}
                disabled={isDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm shadow-rose-600/20 transition-all cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                    <span>{t('Deleting & Restoring Stock...')}</span>
                  </>
                ) : (
                  <>
                    <LuTrash2 className="w-[18px] h-[18px]" />
                    <span>{t('Confirm Delete')}</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* --- EDIT INVOICE MODAL --- */}
      {editingInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 max-h-[92dvh]">
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                  <LuPenLine className="w-[18px] h-[18px] text-blue-400 shrink-0" />
                  <span className="truncate">{t('Edit Invoice: {{invoiceNumber}}', { invoiceNumber: editForm.invoiceNumber })}</span>
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
                  {t('Update customer, payment mode, items, quantities, and discount. Inventory stock will adjust accordingly.')}
                </p>
              </div>
              <button 
                onClick={() => setEditingInvoice(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form onSubmit={handleSaveInvoice} className="overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5 flex-1">
              
              {/* Row 1: Customer Details */}
              <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <LuUser className="w-[18px] h-[18px] theme-text" />
                    {t('Customer Details')}
                  </h4>
                  {customers.length > 0 && (
                    <select
                      value={editForm.customerId}
                      onChange={(e) => handleSelectCustomer(e.target.value)}
                      className="w-full sm:w-auto text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1 font-medium text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="">{t('Select Customer')}</option>
                      {customers.map(c => (
                        <option key={c.id || c._id} value={c.id || c._id}>
                          {c.name} ({c.phone || 'No Phone'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">{t('Customer Name')}</label>
                    <input
                      type="text"
                      value={editForm.customerName}
                      onChange={(e) => setEditForm(prev => ({ ...prev, customerName: e.target.value }))}
                      required
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">{t('Mobile Phone')}</label>
                    <input
                      type="text"
                      value={editForm.customerPhone}
                      onChange={(e) => setEditForm(prev => ({ ...prev, customerPhone: e.target.value }))}
                      placeholder={t('e.g. 9876543210')}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Row 2: Payment Mode & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-2">{t('Payment Mode')}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {['Cash', 'UPI', 'Udhaar', 'Card'].map(mode => (
                      <button
                        type="button"
                        key={mode}
                        onClick={() => setEditForm(prev => ({ ...prev, paymentMode: mode }))}
                        className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          editForm.paymentMode === mode
                            ? 'theme-accent shadow-xs'
                            : 'bg-white text-slate-600 border border-slate-200 theme-hover-item'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-2">{t('Invoice Notes / Remarks')}</label>
                  <input
                    type="text"
                    value={editForm.notes}
                    onChange={(e) => setEditForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder={t('e.g. Returned 1 pc, exchange bill, etc.')}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Row 3: Items Table & Add Product */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 p-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <LuShoppingBag className="w-[18px] h-[18px] theme-text" />
                    {t('Bill Items ({{count}})', { count: editForm.items.length })}
                  </span>

                  {/* Add product from store with search by name/title or SKU/Barcode */}
                  {products.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                      <div className="relative flex-1 sm:flex-none min-w-[180px]">
                        <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={itemSearchTerm}
                          onChange={(e) => setItemSearchTerm(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (searchedProducts.length > 0) {
                                handleAddProductToInvoice(searchedProducts[0].id || searchedProducts[0]._id);
                                setItemSearchTerm('');
                              }
                            }
                          }}
                          placeholder={t('Search product by title, SKU or barcode...')}
                          className="w-full sm:w-64 pl-8 pr-7 py-1 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-sans"
                        />
                        {itemSearchTerm && (
                          <button
                            type="button"
                            onClick={() => setItemSearchTerm('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      <select
                        onChange={(e) => {
                          if (e.target.value) {
                            handleAddProductToInvoice(e.target.value);
                            e.target.value = '';
                            setItemSearchTerm('');
                          }
                        }}
                        defaultValue=""
                        className="w-full sm:w-auto sm:max-w-[200px] text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 font-medium cursor-pointer"
                      >
                        <option value="" disabled>
                          {itemSearchTerm ? t('Filtered ({{count}} items)...', { count: searchedProducts.length }) : t('+ Select from Catalog...')}
                        </option>
                        {searchedProducts.map(p => (
                          <option key={p.id || p._id} value={p.id || p._id}>
                            {p.name} {p.sku ? `[${t('SKU')}: ${p.sku}]` : `[${p.barcode}]`} (₹{p.sellingPrice})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[580px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">{t('Item Name')}</th>
                        <th className="py-2.5 px-3 w-28">{t('Rate (₹)')}</th>
                        <th className="py-2.5 px-3 w-32 text-center">{t('Qty')}</th>
                        <th className="py-2.5 px-3 w-24">{t('GST %')}</th>
                        <th className="py-2.5 px-3 text-right">{t('Total (₹)')}</th>
                        <th className="py-2.5 px-3 w-10 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {editForm.items.map((item, idx) => (
                        <tr key={`${item.id || item.name}::${item.variantId || ''}`} className="hover:bg-slate-50/50">
                          
                          {/* Name */}
                          <td className="py-2.5 px-3 font-medium text-slate-800">
                            {item.name}
                            {item.variantTitle && (
                              <span className="text-[10px] text-slate-400 block">{item.variantTitle}</span>
                            )}
                          </td>

                          {/* Price */}
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.price}
                              onChange={(e) => handleItemPriceChange(idx, e.target.value)}
                              className="w-24 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                            />
                          </td>

                          {/* Quantity */}
                          <td className="py-2.5 px-3 text-center">
                            <div className="inline-flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                              <button
                                type="button"
                                onClick={() => handleItemQuantityChange(idx, -1)}
                                className="w-6 h-6 flex items-center justify-center rounded bg-white text-slate-700 hover:bg-slate-200 font-bold cursor-pointer"
                              >
                                <LuMinus className="w-[18px] h-[18px]" />
                              </button>
                              <span className="w-8 text-center font-mono font-bold">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => handleItemQuantityChange(idx, 1)}
                                className="w-6 h-6 flex items-center justify-center rounded bg-white text-slate-700 hover:bg-slate-200 font-bold cursor-pointer"
                              >
                                <LuPlus className="w-[18px] h-[18px]" />
                              </button>
                            </div>
                          </td>

                          {/* GST Rate & Mode */}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1">
                              <select
                                value={item.gstRate}
                                onChange={(e) => handleItemGstChange(idx, e.target.value)}
                                className="w-16 bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-xs font-mono"
                              >
                                {[0, 5, 12, 18, 28].map(r => (
                                  <option key={r} value={r}>{r}%</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleItemTaxModeToggle(idx)}
                                title={item.isTaxInclusive ? t('Click to switch to Exclusive GST') : t('Click to switch to Inclusive GST')}
                                className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                                  item.isTaxInclusive
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {item.isTaxInclusive ? t('Inc') : t('Exc')}
                              </button>
                            </div>
                          </td>

                          {/* Line Total */}
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            ₹{item.total}
                          </td>

                          {/* Delete Item */}
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors cursor-pointer"
                              title={t('Remove item')}
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </td>

                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Row 4: Summary Breakdown */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                
                {/* Discount Input */}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">{t('Extra Discount (₹):')}</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editForm.discount}
                    onChange={(e) => setEditForm(prev => ({ ...prev, discount: e.target.value }))}
                    className="w-24 bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-emerald-600 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>

                {/* Totals Breakdown */}
                <div className="w-full sm:w-auto text-left sm:text-right text-xs space-y-1">
                  <div className="text-slate-500">
                    Taxable Value: <span className="font-mono text-slate-800">₹{editEffectiveTaxable.toFixed(2)}</span>
                  </div>
                  {editDiscountAmount > 0 && (
                    <div className="text-emerald-600">
                      Discount: <span className="font-mono">-₹{editDiscountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="text-slate-500">
                    GST Tax: <span className="font-mono text-slate-800">₹{editEffectiveTax.toFixed(2)}</span>
                  </div>
                  <div className="text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                    Grand Total: <span className="font-mono theme-text">₹{editGrandTotal.toFixed(2)}</span>
                  </div>
                </div>

              </div>

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingInvoice(null)}
                  disabled={isSaving}
                  className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 theme-btn rounded-xl text-xs font-semibold flex items-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                      <span>{t('Saving Changes...')}</span>
                    </>
                  ) : (
                    <>
                      <LuSave className="w-[18px] h-[18px]" />
                      <span>{t('Save & Update Invoice')}</span>
                    </>
                  )}
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

    </div>
  );
}