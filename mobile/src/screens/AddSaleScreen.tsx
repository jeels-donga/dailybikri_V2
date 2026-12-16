import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AddSaleContext,
  Customer,
  InventoryUnit,
  Invoice,
  InvoiceItem,
  Product,
  UnitSnapshot,
  UserRole,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import useDebouncedValue from '../utils/useDebouncedValue';
import { apiFetch } from '../services/api';
import { getVariantUnitCost } from '../utils/analytics';
import { formatDateInput, formatIndianCurrency, getTodayStr } from '../utils/formatters';
import {
  PAYMENT_TERM_OPTIONS,
  computeDueDate,
  evaluateCustomerCreditLimit,
  formatIsoDate,
  isRegisteredCustomerId,
  sanitizeCustomerName,
} from '../utils/invoiceAutomation';
import { formatUnitPrintLines, normalizeTrackingType } from '../utils/unitTracking';
import {
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
} from '../utils/productTypes';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import SaleUnitPickerModal from '../components/SaleUnitPickerModal';
import CreditLimitApprovalModal, {
  CreditLimitModalEvaluation,
  CreditOverrideApprovalPayload,
} from '../components/CreditLimitApprovalModal';
import {
  Badge,
  Card,
  DatePickerField,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';

interface SaleLineRow {
  rowKey: string;
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode: string;
  unit?: string;
  quantity: number;
  price: number;
  discount: number;
  costPrice: number;
  gstRate: number;
  isTaxInclusive: boolean;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  unitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
}

export interface AddSaleScreenProps {
  products: Product[];
  customers: Customer[];
  userRole?: UserRole;
  context: AddSaleContext;
  onSuccess: (payload: {
    kind: 'invoice';
    invoice?: Invoice;
    isEdit: boolean;
    items: InvoiceItem[];
  }) => void;
  onOpenReceipt?: (invOrUpdater: React.SetStateAction<Invoice | null>) => void;
  onClearContext?: () => void;
  onNavigateTab?: (tab: 'all-sales') => void;
  onCustomerCreated?: (cust: Customer) => void;
  onCancel: () => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function AddSaleScreen({
  products,
  customers,
  userRole,
  context,
  onSuccess,
  onOpenReceipt,
  onClearContext,
  onNavigateTab,
  onCustomerCreated,
  onCancel,
  onShowToast,
}: AddSaleScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [saleDate, setSaleDate] = useState(getTodayStr());
  const [dueDate, setDueDate] = useState(getTodayStr());
  const [dueManuallyEdited, setDueManuallyEdited] = useState(false);
  const [paymentTerm, setPaymentTerm] = useState('Due on Receipt');
  const [isInterState, setIsInterState] = useState(false);

  const [lines, setLines] = useState<SaleLineRow[]>([]);
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState('');
  const [shippingCharges, setShippingCharges] = useState('');
  const [shippingStatus, setShippingStatus] = useState('Delivered');
  const [deliveredTo, setDeliveredTo] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingDetails, setShippingDetails] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [notes, setNotes] = useState('');
  const [printFormat, setPrintFormat] = useState<'a4' | 'thermal'>('a4');
  const [saving, setSaving] = useState(false);

  // Pickers & Quick New Customer
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCreditLimit, setNewCustCreditLimit] = useState('');
  const [newCustOpening, setNewCustOpening] = useState('');
  const [savingNewCust, setSavingNewCust] = useState(false);
  const [creditApprovalState, setCreditApprovalState] = useState<{
    evaluation: CreditLimitModalEvaluation;
    pending: {
      invoiceBody: Record<string, unknown>;
      isEdit: boolean;
      invId: string;
      endpoint: string;
      optimisticInvoice: Invoice & { _optimistic?: boolean };
      dueAmount: number;
      customerId: string;
    };
  } | null>(null);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const debouncedProductSearch = useDebouncedValue(productSearch);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [unitPickerRowKey, setUnitPickerRowKey] = useState('');

  useEffect(() => {
    if (!dueManuallyEdited) {
      setDueDate(formatIsoDate(computeDueDate(saleDate, paymentTerm)));
    }
  }, [saleDate, paymentTerm, dueManuallyEdited]);

  useEffect(() => {
    const src = context.editingSale;
    if (src) {
      setCustomerId(isRegisteredCustomerId(src.customer?.id) ? src.customer!.id : '');
      setCustomerName(sanitizeCustomerName(src.customer?.name));
      setCustomerPhone(src.customer?.phone || '');
      setCustomerEmail(src.customer?.email || '');
      setCustomerGstin(src.customer?.gstin || '');
      setCustomerAddress(src.customer?.address || '');
      setSaleDate(formatDateInput(src.date) || getTodayStr());
      setPaymentTerm(src.paymentTerm || 'Due on Receipt');
      const existingDue = src.dueDate;
      setDueDate(formatIsoDate(existingDue || computeDueDate(src.date, src.paymentTerm || 'Due on Receipt')));
      setDueManuallyEdited(Boolean(existingDue));
      setIsInterState(Number(src.igst) > 0);
      setDiscountType((src.discountType as 'flat' | 'percent') || 'flat');
      setDiscountValue(src.discountValue ? String(src.discountValue) : '');
      setShippingCharges(src.shippingCharges ? String(src.shippingCharges) : '');
      setShippingStatus(src.shippingStatus || 'Delivered');
      setDeliveredTo(src.deliveredTo || '');
      setShippingAddress(src.shippingAddress || '');
      setShippingDetails(src.shippingDetails || '');
      setNotes(src.notes || '');
      setPaymentMode(src.paymentMode || 'Cash');
      setPaidAmount(String(src.paidAmount || 0));
      setPrintFormat(src.printFormat === 'thermal' ? 'thermal' : 'a4');
      setLines(
        (src.items || []).map((it, idx) => {
          const prodMatch = products.find((p) => String(p.id || p._id) === String(it.id));
          return {
            rowKey: `${idx}_${it.id || 'custom'}`,
            id: it.id,
            variantId: it.variantId,
            variantTitle: it.variantTitle,
            name: it.name,
            hsnCode: it.hsnCode || '',
            unit: it.unit || '',
            quantity: Number(it.quantity) || 1,
            price: Number(it.price) || 0,
            discount: Number(it.discount) || 0,
            costPrice: Number(it.costPrice) || 0,
            gstRate: Number(it.gstRate) || 0,
            isTaxInclusive: it.isTaxInclusive !== false,
            trackingType: normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none'),
            unitIds: Array.isArray(it.unitIds) ? it.unitIds.map(String) : [],
            unitSnapshots: Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [],
          };
        })
      );
    } else {
      setLines([]);
      setCustomerId('');
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setCustomerGstin('');
      setCustomerAddress('');
      setSaleDate(getTodayStr());
      setPaymentTerm('Due on Receipt');
      setDueDate(getTodayStr());
      setDueManuallyEdited(false);
      setDiscountValue('');
      setShippingCharges('');
      setShippingStatus('Delivered');
      setDeliveredTo('');
      setShippingAddress('');
      setShippingDetails('');
      setPaymentNote('');
      setNotes('');
      setPaymentMode('Cash');
      setPaidAmount('');
    }
  }, [context]);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q)
    );
  }, [customers, custSearch]);

  const handleBarcodeLookup = async (code: string) => {
    const raw = code.trim();
    const clean = raw.toLowerCase();
    for (const prod of products) {
      if (prod.hasVariants && prod.variants?.length) {
        const vIdx = prod.variants.findIndex(
          (v) => v.isActive !== false && (v.barcode?.toLowerCase() === clean || v.sku?.toLowerCase() === clean)
        );
        if (vIdx >= 0) {
          addLineFromProduct(prod, vIdx);
          onShowToast(
            'success',
            t('Added {{name}} ({{variant}})', { name: prod.name, variant: prod.variants[vIdx].title })
          );
          return;
        }
      }
      if (prod.barcode?.toLowerCase() === clean || prod.sku?.toLowerCase() === clean) {
        const activeIdx = prod.hasVariants && prod.variants?.length
          ? prod.variants.findIndex((v) => v.isActive !== false)
          : -1;
        addLineFromProduct(prod, activeIdx >= 0 ? activeIdx : undefined);
        onShowToast('success', t('Added {{name}}', { name: prod.name }));
        return;
      }
    }
    try {
      const { res, data } = await apiFetch<{ success?: boolean; units?: InventoryUnit[] }>(
        `/api/inventory-units?search=${encodeURIComponent(raw)}&status=in_stock&limit=10`
      );
      if (res.ok && data.success && Array.isArray(data.units) && data.units.length > 0) {
        const unit =
          data.units.find(
            (u) =>
              String(u.serialNumber || '').toLowerCase() === clean ||
              String(u.imei2 || '').toLowerCase() === clean ||
              String(u.srNo || '').toLowerCase() === clean
          ) || (data.units.length === 1 ? data.units[0] : null);
        if (unit) {
          const prod = products.find((p) => String(p.id || p._id) === String(unit.productId));
          if (prod) {
            const vIdx = prod.hasVariants && Array.isArray(prod.variants)
              ? prod.variants.findIndex((v) => String(v.id) === String(unit.variantId || ''))
              : -1;
            addLineFromProduct(prod, vIdx >= 0 ? vIdx : undefined, unit);
            onShowToast('success', t('Added {{name}} ({{serial}})', { name: prod.name, serial: unit.serialNumber }));
            return;
          }
        }
      }
    } catch {
      // Ignore network errors and show error toast below
    }
    onShowToast('error', t('No product or in-stock IMEI/Serial found for "{{code}}".', { code }));
  };

  const handleCreateQuickCustomer = async () => {
    const cleanName = newCustName.trim();
    const cleanPhone = newCustPhone.trim();
    if (!cleanName || !cleanPhone) {
      onShowToast('error', t('Customer name and phone are required.'));
      return;
    }

    const tempId = createOptimisticId('cust');
    const cleanAddr = newCustAddress.trim();
    const opening = Number(newCustOpening) || 0;
    const creditLim = Math.max(0, Number(newCustCreditLimit) || 0);
    const tempCustomer: Customer & { _optimistic?: boolean } = {
      id: tempId,
      _id: tempId,
      name: cleanName,
      phone: cleanPhone,
      address: cleanAddr,
      creditLimit: creditLim,
      balance: opening,
      _optimistic: true,
    };

    const prevSelection = { customerId, customerName, customerPhone, customerAddress };
    setCustomerId(tempId);
    setCustomerName(cleanName);
    setCustomerPhone(cleanPhone);
    setCustomerAddress(cleanAddr);
    setAddCustOpen(false);
    setCustomerModalOpen(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustCreditLimit('');
    setNewCustOpening('');

    runOptimisticDomain({
      actions: {
        type: 'create',
        domain: 'customers',
        tempItem: tempCustomer,
        resolveServerItem: (d: { customer?: Customer }) => d?.customer,
      },
      scope: ['customers'],
      errorMessage: t('Could not create customer.'),
      request: () =>
        apiFetch<{ success?: boolean; customer?: Customer; message?: string }>('/api/customers', {
          method: 'POST',
          silent: true,
          body: JSON.stringify({
            name: cleanName,
            phone: cleanPhone,
            address: cleanAddr,
            creditLimit: creditLim,
            openingBalance: opening,
          }),
        }),
      onCommit: (data) => {
        if (data?.customer) {
          setCustomerId((prev) => (prev === tempId ? getEntityId(data.customer) : prev));
        }
      },
      onRollback: () => {
        setCustomerId((prev) => {
          if (prev === tempId) {
            setCustomerName(prevSelection.customerName);
            setCustomerPhone(prevSelection.customerPhone);
            setCustomerAddress(prevSelection.customerAddress);
            return prevSelection.customerId;
          }
          return prev;
        });
      },
    });
  };

  const filteredProducts = useMemo(() => {
    const q = debouncedProductSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q)
    );
  }, [products, debouncedProductSearch]);

  const addLineFromProduct = (prod: Product, variantIdx?: number, scannedUnit?: InventoryUnit | null) => {
    const v = variantIdx !== undefined ? prod.variants?.[variantIdx] : undefined;
    const isInc = prod.isTaxInclusive !== false && prod.taxType !== 'exclusive';
    const tType = isStockTrackedProduct(prod) ? normalizeTrackingType(prod.trackingType) : 'none';
    const isTracked = tType !== 'none';
    const scannedId = scannedUnit ? String(scannedUnit.id || scannedUnit._id || '') : '';
    const scannedSnap: UnitSnapshot | null = scannedUnit
      ? {
          unitId: scannedId,
          serialNumber: scannedUnit.serialNumber || '',
          imei2: scannedUnit.imei2 || '',
          srNo: scannedUnit.srNo || '',
          condition: scannedUnit.condition || 'new',
          grade: scannedUnit.grade || '',
          warrantyMonths: Number(scannedUnit.warrantyMonths) || 0,
          costPrice: Number(scannedUnit.totalCost || scannedUnit.purchaseCost || 0),
        }
      : null;

    const newKey = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let dupScan = false;
    setLines((prev) => {
      if (scannedId) {
        const matchIdx = prev.findIndex(
          (l) => String(l.id || '') === String(prod.id || prod._id) && String(l.variantId || '') === String(v?.id || '')
        );
        if (matchIdx >= 0) {
          const cur = prev[matchIdx];
          const prevIds = Array.isArray(cur.unitIds) ? cur.unitIds : [];
          if (prevIds.includes(scannedId)) {
            dupScan = true;
            return prev;
          }
          const nextIds = [...prevIds, scannedId];
          const nextSnaps = [...(Array.isArray(cur.unitSnapshots) ? cur.unitSnapshots : []), scannedSnap!];
          const avgCost = Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100;
          return prev.map((r, i) =>
            i === matchIdx
              ? {
                  ...r,
                  trackingType: tType,
                  unitIds: nextIds,
                  unitSnapshots: nextSnaps,
                  quantity: nextIds.length,
                  costPrice: avgCost > 0 ? avgCost : r.costPrice,
                }
              : r
          );
        }
      }
      const initCost = scannedSnap && (scannedSnap.costPrice || 0) > 0 ? Number(scannedSnap.costPrice) : getVariantUnitCost(v, prod);
      return [
        ...prev,
        {
          rowKey: newKey,
          id: prod.id,
          variantId: v?.id,
          variantTitle: v?.title,
          name: v ? `${prod.name} (${v.title})` : prod.name,
          hsnCode: prod.hsnCode || '',
          unit: prod.unit || 'Pcs',
          quantity: 1,
          price: v ? Number(v.sellingPrice) : Number(prod.sellingPrice),
          discount: 0,
          costPrice: initCost,
          gstRate: Number(prod.gstRate) || 0,
          isTaxInclusive: isInc,
          trackingType: tType,
          unitIds: scannedId ? [scannedId] : [],
          unitSnapshots: scannedSnap ? [scannedSnap] : [],
        },
      ];
    });
    if (dupScan) {
      onShowToast('error', t('Unit {{code}} is already in this bill.', { code: scannedUnit?.serialNumber || '' }));
    } else if (isTracked && !scannedUnit) {
      setUnitPickerRowKey(newKey);
    }
    setProductModalOpen(false);
  };

  const addCustomRow = () => {
    setLines((prev) => [
      ...prev,
      {
        rowKey: `custom_${Date.now()}`,
        name: '',
        hsnCode: '',
        quantity: 1,
        price: 0,
        discount: 0,
        costPrice: 0,
        gstRate: 0,
        isTaxInclusive: true,
      },
    ]);
  };

  const updateRow = (rowKey: string, patch: Partial<SaleLineRow>) => {
    setLines((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)));
  };

  const totals = useMemo(() => {
    let subTotal = 0;
    let taxTotal = 0;
    let grossWithTax = 0;

    const invoiceItems: InvoiceItem[] = lines.map((line) => {
      const qty = Math.max(0, Number(line.quantity) || 0);
      const rate = Math.max(0, Number(line.price) || 0);
      const disc = Math.max(0, Number(line.discount) || 0);
      const lineNet = Math.max(0, rate * qty - disc);
      const gst = Number(line.gstRate) || 0;

      let taxable = lineNet;
      let tax = 0;
      let finalRow = lineNet;
      if (gst > 0) {
        if (line.isTaxInclusive) {
          taxable = lineNet / (1 + gst / 100);
          tax = lineNet - taxable;
          finalRow = lineNet;
        } else {
          taxable = lineNet;
          tax = (lineNet * gst) / 100;
          finalRow = lineNet + tax;
        }
      }

      subTotal += taxable;
      taxTotal += tax;
      grossWithTax += finalRow;

      return {
        id: line.id,
        variantId: line.variantId,
        variantTitle: line.variantTitle,
        name: line.name.trim() || 'Custom Item',
        hsnCode: line.hsnCode,
        unit: line.unit || '',
        quantity: qty || 1,
        price: rate,
        discount: disc,
        costPrice: line.costPrice,
        gstRate: gst,
        isTaxInclusive: line.isTaxInclusive,
        taxAmount: Math.round(tax * 100) / 100,
        total: Math.round(lineNet * 100) / 100,
        trackingType: line.trackingType || 'none',
        unitIds: Array.isArray(line.unitIds) ? line.unitIds : [],
        unitSnapshots: Array.isArray(line.unitSnapshots) ? line.unitSnapshots : [],
      };
    });

    const dVal = Math.max(0, Number(discountValue) || 0);
    const discountAmt = discountType === 'percent' ? (grossWithTax * dVal) / 100 : dVal;
    const ship = Math.max(0, Number(shippingCharges) || 0);
    const grandTotal = Math.max(0, Math.round((grossWithTax - discountAmt + ship) * 100) / 100);
    const roundedTax = Math.round(taxTotal * 100) / 100;

    return {
      invoiceItems,
      subTotal: Math.round(subTotal * 100) / 100,
      taxTotal: roundedTax,
      cgst: isInterState ? 0 : Math.round((roundedTax / 2) * 100) / 100,
      sgst: isInterState ? 0 : Math.round((roundedTax / 2) * 100) / 100,
      igst: isInterState ? roundedTax : 0,
      discountAmt: Math.round(discountAmt * 100) / 100,
      shipping: ship,
      grandTotal,
    };
  }, [lines, discountType, discountValue, shippingCharges, isInterState]);

  const submitSaleWithCheck = async ({
    invoiceBody,
    isEdit,
    invId,
    endpoint,
    optimisticInvoice,
    dueAmount,
    customerId: targetCustId,
  }: {
    invoiceBody: Record<string, unknown>;
    isEdit: boolean;
    invId: string;
    endpoint: string;
    optimisticInvoice: Invoice & { _optimistic?: boolean };
    dueAmount: number;
    customerId: string;
  }) => {
    const usesCreditCheck = dueAmount > 0 && isRegisteredCustomerId(targetCustId);
    if (usesCreditCheck) {
      setSaving(true);
      try {
        const { res, data } = await apiFetch<{
          success?: boolean;
          invoice?: Invoice;
          message?: string;
          code?: string;
          customerId?: string;
          customerName?: string;
          creditLimit?: number;
          previousCredit?: number;
          newDueAmount?: number;
          projectedCredit?: number;
          exceededBy?: number;
        }>(endpoint, {
          method: isEdit ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(invoiceBody),
        });
        if (res.status === 409 && data?.code === 'CREDIT_LIMIT_EXCEEDED') {
          setCreditApprovalState({
            evaluation: {
              customerId: data.customerId || targetCustId,
              customerName: data.customerName || customerName || '',
              creditLimit: Number(data.creditLimit) || 0,
              previousCredit: Number(data.previousCredit) || 0,
              newDueAmount: Number(data.newDueAmount) || dueAmount,
              projectedCredit: Number(data.projectedCredit) || 0,
              exceededBy: Number(data.exceededBy) || 0,
            },
            pending: {
              invoiceBody,
              isEdit,
              invId,
              endpoint,
              optimisticInvoice,
              dueAmount,
              customerId: targetCustId,
            },
          });
          return;
        }
        if (!res.ok || !data?.success) {
          onShowToast('error', data?.message || t('Could not save invoice.'));
          return;
        }
        const savedInvoice = data.invoice || optimisticInvoice;
        onClearContext?.();
        onSuccess({
          kind: 'invoice',
          invoice: savedInvoice,
          isEdit,
          items: totals.invoiceItems,
        });
        onOpenReceipt?.(savedInvoice);
        if (onNavigateTab) onNavigateTab('all-sales');
      } catch (err) {
        onShowToast('error', (err as Error)?.message || t('Could not save invoice.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    onClearContext?.();
    onOpenReceipt?.(optimisticInvoice);
    if (onNavigateTab) onNavigateTab('all-sales');

    const actions: Parameters<typeof runOptimisticDomain>[0]['actions'] = isEdit
      ? [
          {
            type: 'update',
            domain: 'invoices',
            targetId: invId,
            patch: optimisticInvoice,
            resolveServerItem: (d: { invoice?: Invoice }) => d?.invoice,
          },
        ]
      : [
          {
            type: 'create',
            domain: 'invoices',
            tempItem: optimisticInvoice,
            resolveServerItem: (d: { invoice?: Invoice }) => d?.invoice,
          },
          {
            type: 'stockDelta',
            domain: 'products',
            items: totals.invoiceItems,
            direction: -1,
          },
        ];

    runOptimisticDomain({
      actions,
      scope: ['invoices', 'products', 'customers'],
      errorMessage: t('Could not save invoice.'),
      request: () =>
        apiFetch<{ success?: boolean; invoice?: Invoice; message?: string }>(endpoint, {
          method: isEdit ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(invoiceBody),
        }),
      onCommit: (data) => {
        if (data?.invoice) {
          onOpenReceipt?.((prev) => (prev && getEntityId(prev) === invId ? data.invoice! : prev));
        }
      },
      onRollback: () => {
        onOpenReceipt?.((prev) => (prev && getEntityId(prev) === invId ? null : prev));
      },
    });
  };

  const handleSubmit = async () => {
    if (lines.length === 0) {
      onShowToast('error', t('Add at least one item.'));
      return;
    }
    const missingRow = lines.find((l) => {
      const tType = normalizeTrackingType(l.trackingType || 'none');
      if (tType === 'none') return false;
      return (Array.isArray(l.unitIds) ? l.unitIds.length : 0) !== Number(l.quantity || 0);
    });
    if (missingRow) {
      const label = missingRow.trackingType === 'imei'
        ? t('IMEI')
        : (missingRow.trackingType === 'dual_serial' ? t('AC unit serial') : t('Serial number'));
      onShowToast(
        'error',
        t('Select {{qty}} {{label}}(s) for "{{name}}".', {
          qty: missingRow.quantity,
          label,
          name: missingRow.name,
        })
      );
      setUnitPickerRowKey(missingRow.rowKey);
      return;
    }

    const paid =
      paymentMode === 'Udhaar'
        ? 0
        : paymentMode === 'Partial'
        ? Math.min(totals.grandTotal, Math.max(0, Number(paidAmount) || 0))
        : totals.grandTotal;
    const due = Math.max(0, Math.round((totals.grandTotal - paid) * 100) / 100);
    if ((paymentMode === 'Udhaar' || due > 0) && !isRegisteredCustomerId(customerId)) {
      onShowToast('error', t('Select or add a Khata customer for Udhaar / Partial credit bills.'));
      return;
    }

    const basePayload = {
      date: saleDate,
      dueDate,
      customer: {
        id: isRegisteredCustomerId(customerId) ? customerId : '',
        name: sanitizeCustomerName(customerName),
        phone: customerPhone.trim(),
        email: customerEmail.trim(),
        gstin: customerGstin.trim().toUpperCase(),
        address: customerAddress.trim(),
      },
      items: totals.invoiceItems,
      subTotal: totals.subTotal,
      taxTotal: totals.taxTotal,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      isInterState,
      discountType,
      discountValue: Number(discountValue) || 0,
      discount: totals.discountAmt,
      shippingCharges: totals.shipping,
      shippingStatus,
      deliveredTo: deliveredTo.trim(),
      shippingAddress: shippingAddress.trim(),
      shippingDetails: shippingDetails.trim(),
      paymentTerm,
      grandTotal: totals.grandTotal,
      notes: notes.trim(),
    };

    const isEdit = Boolean(context.editingSale?.id);
    const invId = isEdit ? String(context.editingSale!.id) : createOptimisticId('inv');
    const invoiceBody = {
      ...basePayload,
      paymentMode,
      paidAmount: paid,
      dueAmount: due,
      paymentNote: paymentNote.trim(),
      source: 'add_sale',
      printFormat,
    };
    const optimisticInvoice: Invoice & { _optimistic?: boolean } = {
      ...(isEdit ? context.editingSale! : {}),
      ...invoiceBody,
      id: invId,
      _id: invId,
      invoiceNumber: isEdit ? context.editingSale!.invoiceNumber : 'PENDING',
      _optimistic: true,
    };
    const endpoint = isEdit ? `/api/invoices/${invId}` : '/api/invoices';

    const selectedCustObj = isRegisteredCustomerId(customerId)
      ? customers.find((c) => String(c.id || c._id) === String(customerId)) || null
      : null;

    if (due > 0 && selectedCustObj) {
      const sameCustomerEdit =
        isEdit &&
        isRegisteredCustomerId(context.editingSale?.customer?.id) &&
        String(context.editingSale!.customer.id) === String(customerId);
      const priorDue = sameCustomerEdit &&
        ((context.editingSale?.dueAmount || 0) > 0 || context.editingSale?.paymentMode === 'Udhaar' || context.editingSale?.paymentMode === 'Credit')
        ? Number(context.editingSale?.dueAmount ?? context.editingSale?.grandTotal) || 0
        : 0;
      const evaluation = evaluateCustomerCreditLimit({
        customer: selectedCustObj,
        newDueAmount: due,
        previousInvoiceDueAmount: priorDue,
      });
      if (evaluation.exceeded) {
        setCreditApprovalState({
          evaluation: {
            customerId: String(customerId),
            customerName: selectedCustObj.name || customerName,
            ...evaluation,
          },
          pending: {
            invoiceBody,
            isEdit,
            invId,
            endpoint,
            optimisticInvoice,
            dueAmount: due,
            customerId: String(customerId),
          },
        });
        return;
      }
    }

    await submitSaleWithCheck({
      invoiceBody,
      isEdit,
      invId,
      endpoint,
      optimisticInvoice,
      dueAmount: due,
      customerId: isRegisteredCustomerId(customerId) ? String(customerId) : '',
    });
  };

  return (
    <KeyboardAwareScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <Card style={{ gap: 10 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <Text style={[styles.heading, { color: tokens.text }]}>
            {context.editingSale
              ? t('Edit {{number}}', { number: context.editingSale.invoiceNumber })
              : t('Detailed GST Sale')}
          </Text>
          <TouchableOpacity onPress={onCancel}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: tokens.textMuted }}>
              {t('Cancel')}
            </Text>
          </TouchableOpacity>
        </View>

        <ThemedButton
          title={customerName ? t('Customer: {{name}}', { name: customerName }) : t('Select Customer')}
          variant="secondary"
          icon="person-outline"
          compact
          onPress={() => setCustomerModalOpen(true)}
        />

        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={t('Customer Name')}
              value={customerName}
              onChangeText={setCustomerName}
            />
          </View>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={t('Phone')}
              keyboardType="phone-pad"
              value={customerPhone}
              onChangeText={setCustomerPhone}
            />
          </View>
        </View>

        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('Bill Date')}
              value={saleDate}
              onChange={setSaleDate}
            />
          </View>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('Due Date')}
              value={dueDate}
              onChange={(v) => {
                setDueManuallyEdited(true);
                setDueDate(v);
              }}
            />
          </View>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
            {t('Payment Term')}
          </Text>
          <HorizontalChips
            options={PAYMENT_TERM_OPTIONS.map((term) => ({ id: term, label: t(term) }))}
            selected={paymentTerm}
            onSelect={(term) => {
              setPaymentTerm(term);
              setDueManuallyEdited(false);
            }}
          />
        </View>

        <View style={styles.switchRow}>
          <View>
            <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
              {t('Inter-State Supply (IGST)')}
            </Text>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
              {t('Off = CGST + SGST • On = IGST')}
            </Text>
          </View>
          <Switch value={isInterState} onValueChange={setIsInterState} />
        </View>
      </Card>

      {/* Line Items */}
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <Text style={[styles.heading, { color: tokens.text }]}>
            {t('Line Items ({{count}})', { count: lines.length })}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <ThemedButton
              title={t('Scan')}
              variant="secondary"
              icon="barcode-outline"
              compact
              onPress={() => setScannerOpen(true)}
            />
            <ThemedButton
              title={t('+ Product')}
              compact
              onPress={() => setProductModalOpen(true)}
            />
            <ThemedButton
              title={t('+ Custom')}
              variant="secondary"
              compact
              onPress={addCustomRow}
            />
          </View>
        </View>

        {lines.map((row) => (
          <View
            key={row.rowKey}
            style={[
              styles.lineBox,
              { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label={t('Item Name')}
                  value={row.name}
                  onChangeText={(v) => updateRow(row.rowKey, { name: v })}
                />
              </View>
              <TouchableOpacity
                onPress={() => setLines((p) => p.filter((x) => x.rowKey !== row.rowKey))}
                style={{ paddingLeft: 8, paddingTop: 18 }}
              >
                <Text style={{ color: tokens.roseText, fontWeight: '700', fontSize: 12 }}>
                  {t('Remove')}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label={t('Qty')}
                  keyboardType="numeric"
                  value={String(row.quantity)}
                  onChangeText={(v) => updateRow(row.rowKey, { quantity: Number(v) || 0 })}
                />
              </View>
              <View style={{ flex: 1.3 }}>
                <LabeledInput
                  label={t('Rate (₹)')}
                  keyboardType="numeric"
                  value={String(row.price)}
                  onChangeText={(v) => updateRow(row.rowKey, { price: Number(v) || 0 })}
                />
              </View>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label={t('GST %')}
                  keyboardType="numeric"
                  value={String(row.gstRate)}
                  onChangeText={(v) => updateRow(row.rowKey, { gstRate: Number(v) || 0 })}
                />
              </View>
            </View>

            <View style={styles.rowBetween}>
              <TouchableOpacity
                onPress={() => updateRow(row.rowKey, { isTaxInclusive: !row.isTaxInclusive })}
              >
                <Badge
                  label={row.isTaxInclusive ? t('Tax Inclusive') : t('Tax Exclusive')}
                  tone={row.isTaxInclusive ? 'emerald' : 'amber'}
                />
              </TouchableOpacity>
              <Text style={{ fontWeight: '700', color: tokens.text, fontSize: 13 }}>
                {t('Line Total: ₹{{amount}}', {
                  amount: (row.price * row.quantity - row.discount).toFixed(2),
                })}
              </Text>
            </View>

            {row.trackingType && row.trackingType !== 'none' && (
              <View style={{ gap: 4 }}>
                <TouchableOpacity onPress={() => setUnitPickerRowKey(row.rowKey)} style={{ alignSelf: 'flex-start' }}>
                  <Badge
                    label={
                      row.trackingType === 'imei'
                        ? t('Select IMEI ({{selected}}/{{qty}})', {
                            selected: row.unitIds?.length || 0,
                            qty: row.quantity,
                          })
                        : (row.trackingType === 'dual_serial'
                            ? t('Select AC Units ({{selected}}/{{qty}})', {
                                selected: row.unitIds?.length || 0,
                                qty: row.quantity,
                              })
                            : t('Select Serial ({{selected}}/{{qty}})', {
                                selected: row.unitIds?.length || 0,
                                qty: row.quantity,
                              }))
                    }
                    tone={(row.unitIds?.length || 0) === row.quantity ? 'emerald' : 'amber'}
                  />
                </TouchableOpacity>
                {row.unitSnapshots && row.unitSnapshots.length > 0 ? (
                  <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                    {formatUnitPrintLines(row.unitSnapshots, row.trackingType)}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        ))}
      </Card>

      {/* Summary & Submission */}
      <Card style={{ gap: 10 }}>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
            {t('Bill Print Format')}
          </Text>
          <HorizontalChips
            options={[
              { id: 'a4', label: t('A4 Tax Invoice') },
              { id: 'thermal', label: t('Thermal 58/80mm') },
            ]}
            selected={printFormat}
            onSelect={(val) => setPrintFormat(val === 'thermal' ? 'thermal' : 'a4')}
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={
                discountType === 'percent' ? t('Discount (%)') : t('Discount (₹)')
              }
              keyboardType="numeric"
              value={discountValue}
              onChangeText={setDiscountValue}
              placeholder="0"
            />
          </View>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={t('Shipping (₹)')}
              keyboardType="numeric"
              value={shippingCharges}
              onChangeText={setShippingCharges}
              placeholder="0"
            />
          </View>
        </View>

        <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
          {t('Payment Mode (for Final Invoice)')}
        </Text>
        <HorizontalChips
          options={['Cash', 'UPI', 'Card', 'Bank Transfer', 'Udhaar', 'Partial'].map((m) => ({
            id: m,
            label: m,
          }))}
          selected={paymentMode}
          onSelect={setPaymentMode}
        />

        {paymentMode === 'Partial' && (
          <LabeledInput
            label={t('Paid Amount (₹)')}
            keyboardType="numeric"
            value={paidAmount}
            onChangeText={setPaidAmount}
          />
        )}

        <LabeledInput
          label={t('Payment Note / UTR Reference')}
          value={paymentNote}
          onChangeText={setPaymentNote}
          placeholder={t('Optional bank/UTR reference')}
        />

        <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
          {t('Shipping Status')}
        </Text>
        <HorizontalChips
          options={['Ordered', 'Packed', 'Shipped', 'Delivered', 'Cancelled'].map((s) => ({
            id: s,
            label: s,
          }))}
          selected={shippingStatus}
          onSelect={setShippingStatus}
        />

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
            {t('Bill Print Format')}
          </Text>
          <HorizontalChips
            options={[
              { id: 'a4', label: t('A4 Tax Invoice') },
              { id: 'thermal', label: t('Thermal 58/80mm') },
            ]}
            selected={printFormat}
            onSelect={(val) => setPrintFormat(val === 'thermal' ? 'thermal' : 'a4')}
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={t('Delivered To')}
              value={deliveredTo}
              onChangeText={setDeliveredTo}
              placeholder={t('Recipient name')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <LabeledInput
              label={t('Tracking / Details')}
              value={shippingDetails}
              onChangeText={setShippingDetails}
              placeholder={t('Courier / LR No.')}
            />
          </View>
        </View>
        <LabeledInput
          label={t('Shipping Address')}
          value={shippingAddress}
          onChangeText={setShippingAddress}
          placeholder={t('Delivery destination address')}
        />

        <LabeledInput label={t('Notes / Terms')} value={notes} onChangeText={setNotes} />

        <View style={[styles.totBox, { borderTopColor: tokens.border }]}>
          <Text style={{ fontSize: 12.5, color: tokens.textMuted }}>
            {t('Taxable: ₹{{taxable}} • Tax: ₹{{tax}}', {
              taxable: totals.subTotal.toFixed(2),
              tax: totals.taxTotal.toFixed(2),
            })}
          </Text>
          <Text style={{ fontSize: 18, fontWeight: '900', color: tokens.palette.accent }}>
            {t('Grand Total: ₹{{amount}}', { amount: formatIndianCurrency(totals.grandTotal) })}
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
            {t('Bill Print Format')}
          </Text>
          <HorizontalChips
            options={[
              { id: 'a4', label: t('A4 Tax Invoice') },
              { id: 'thermal', label: t('Thermal 58/80mm') },
            ]}
            selected={printFormat}
            onSelect={(val) => setPrintFormat(val === 'thermal' ? 'thermal' : 'a4')}
          />
        </View>

        <ThemedButton
          title={context.editingSale ? t('Update Final Invoice') : t('Save Final Invoice')}
          variant="emerald"
          icon="checkmark-circle-outline"
          loading={saving}
          onPress={handleSubmit}
        />
      </Card>

      {/* Customer Modal */}
      <Modal
        visible={customerModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomerModalOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Select Customer')} onClose={() => setCustomerModalOpen(false)} />
            <View style={{ padding: 12, paddingBottom: 4, gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <LabeledInput
                    value={custSearch}
                    onChangeText={setCustSearch}
                    leftIcon="search-outline"
                    placeholder={t('Search customer...')}
                  />
                </View>
                <ThemedButton
                  title={t('+ New')}
                  compact
                  onPress={() => {
                    setNewCustName(custSearch);
                    setAddCustOpen(true);
                  }}
                />
              </View>
            </View>
            <ScrollView style={{ maxHeight: 330, flexShrink: 1 }} contentContainerStyle={{ padding: 12, gap: 6 }} showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                onPress={() => {
                  setCustomerId('');
                  setCustomerName('');
                  setCustomerPhone('');
                  setCustomerEmail('');
                  setCustomerGstin('');
                  setCustomerAddress('');
                  setCustomerModalOpen(false);
                }}
                style={[
                  styles.pickItem,
                  { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                ]}
              >
                <Text style={{ fontWeight: '700', color: tokens.text }}>{t('Clear')}</Text>
              </TouchableOpacity>
              {filteredCustomers.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => {
                    setCustomerId(c.id);
                    setCustomerName(c.name);
                    setCustomerPhone(c.phone);
                    setCustomerEmail(c.email || '');
                    setCustomerGstin(c.gstin || '');
                    setCustomerAddress(c.address || '');
                    setCustomerModalOpen(false);
                  }}
                  style={[
                    styles.pickItem,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <Text style={{ fontWeight: '700', color: tokens.text }}>{c.name}</Text>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    {c.phone}
                    {Number(c.balance) > 0 ? ` • ${t('Due')} ₹${Number(c.balance).toFixed(0)}` : ''}
                    {Number(c.creditLimit) > 0 ? ` • ${t('Limit')}: ₹${Number(c.creditLimit).toFixed(0)}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Inline Quick New Customer Modal */}
      <Modal
        visible={addCustOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddCustOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('New Khata Customer')} onClose={() => setAddCustOpen(false)} />
            <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Name')} required value={newCustName} onChangeText={setNewCustName} />
              <LabeledInput
                label={t('Phone')}
                required
                keyboardType="phone-pad"
                value={newCustPhone}
                onChangeText={setNewCustPhone}
              />
              <LabeledInput label={t('Address')} value={newCustAddress} onChangeText={setNewCustAddress} />
              <LabeledInput
                label={t('Opening Balance (₹ Optional)')}
                keyboardType="numeric"
                value={newCustOpening}
                onChangeText={setNewCustOpening}
                placeholder="0"
              />
              <LabeledInput
                label={t('Credit Limit (₹) — 0 = No Limit')}
                keyboardType="numeric"
                value={newCustCreditLimit}
                onChangeText={setNewCustCreditLimit}
                placeholder="0"
              />
              <ThemedButton
                title={t('Save & Select Customer')}
                variant="emerald"
                loading={savingNewCust}
                onPress={handleCreateQuickCustomer}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <BarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        products={products}
        onScanResult={handleBarcodeLookup}
      />

      {/* Product Modal */}
      <Modal
        visible={productModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setProductModalOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(true),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Pick Product / Variant')} onClose={() => setProductModalOpen(false)} />
            <View style={{ padding: 12, gap: 8, flexShrink: 1 }}>
              <LabeledInput
                value={productSearch}
                onChangeText={setProductSearch}
                placeholder={t('Search product...')}
                leftIcon="search-outline"
              />
              <ScrollView
                style={{ maxHeight: 340, flexShrink: 1 }}
                contentContainerStyle={{ gap: 6 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {filteredProducts.map((p) => {
                  const pType = normalizeProductType(p.productType);
                  const isTracked = isStockTrackedProduct(p);
                  return p.hasVariants && p.variants?.length ? (
                    p.variants
                      .filter((v) => v.isActive !== false)
                      .map((v) => {
                        const realIdx = (p.variants || []).findIndex((ov) => ov.id === v.id);
                        return (
                      <TouchableOpacity
                        key={`${p.id}_${v.id}`}
                        onPress={() => addLineFromProduct(p, realIdx >= 0 ? realIdx : undefined)}
                        style={[
                          styles.pickItem,
                          { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                        ]}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          {(p.photoUrl || p.photoUrls?.[0]) ? (
                            <Image
                              source={{ uri: p.photoUrl || p.photoUrls?.[0] }}
                              style={{ width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: tokens.border }}
                              resizeMode="cover"
                            />
                          ) : null}
                          <View style={{ flex: 1, gap: 2 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <Text style={{ fontWeight: '700', color: tokens.text }}>
                                {p.name} ({v.title})
                              </Text>
                              {pType !== 'physical' ? (
                                <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                              ) : null}
                            </View>
                            <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                              {isTracked
                                ? t('₹{{price}} • Stock {{stock}}', {
                                    price: Number(v.sellingPrice).toFixed(2),
                                    stock: v.stock || 0,
                                  })
                                : t('₹{{price}} • No Stock Needed', {
                                    price: Number(v.sellingPrice).toFixed(2),
                                  })}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                        );
                      })
                  ) : (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => addLineFromProduct(p)}
                      style={[
                        styles.pickItem,
                        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {(p.photoUrl || p.photoUrls?.[0]) ? (
                          <Image
                            source={{ uri: p.photoUrl || p.photoUrls?.[0] }}
                            style={{ width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: tokens.border }}
                            resizeMode="cover"
                          />
                        ) : null}
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={{ fontWeight: '700', color: tokens.text }}>{p.name}</Text>
                            {pType !== 'physical' ? (
                              <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                            ) : null}
                          </View>
                          <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                            {isTracked
                              ? t('₹{{price}} • Stock {{stock}}', {
                                  price: Number(p.sellingPrice).toFixed(2),
                                  stock: p.stock || 0,
                                })
                              : t('₹{{price}} • No Stock Needed', {
                                  price: Number(p.sellingPrice).toFixed(2),
                                })}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <SaleUnitPickerModal
        visible={Boolean(unitPickerRowKey)}
        productId={lines.find((l) => l.rowKey === unitPickerRowKey)?.id || ''}
        productName={lines.find((l) => l.rowKey === unitPickerRowKey)?.name || ''}
        variantId={lines.find((l) => l.rowKey === unitPickerRowKey)?.variantId || ''}
        variantTitle={lines.find((l) => l.rowKey === unitPickerRowKey)?.variantTitle || ''}
        trackingType={lines.find((l) => l.rowKey === unitPickerRowKey)?.trackingType || 'serial'}
        requiredQty={lines.find((l) => l.rowKey === unitPickerRowKey)?.quantity || 1}
        initialSelectedIds={lines.find((l) => l.rowKey === unitPickerRowKey)?.unitIds || []}
        initialUnitSnapshots={lines.find((l) => l.rowKey === unitPickerRowKey)?.unitSnapshots || []}
        onClose={() => setUnitPickerRowKey('')}
        onConfirm={({ unitIds, unitSnapshots, avgCostPrice, selectedCount }) => {
          updateRow(unitPickerRowKey, {
            unitIds,
            unitSnapshots,
            quantity: selectedCount,
            ...(avgCostPrice > 0 ? { costPrice: avgCostPrice } : {}),
          });
          setUnitPickerRowKey('');
        }}
      />

      <CreditLimitApprovalModal
        visible={Boolean(creditApprovalState)}
        evaluation={creditApprovalState?.evaluation || null}
        userRole={userRole}
        onClose={() => setCreditApprovalState(null)}
        onApproved={async (approval: CreditOverrideApprovalPayload) => {
          const pending = creditApprovalState?.pending;
          if (!pending) return;
          setCreditApprovalState(null);
          await submitSaleWithCheck({
            ...pending,
            invoiceBody: { ...pending.invoiceBody, ...approval },
          });
        }}
      />
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 12, paddingBottom: 40 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { fontSize: 15, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
  },
  lineBox: { padding: 10, borderRadius: 10, borderWidth: 1, gap: 8 },
  totBox: { borderTopWidth: 1, paddingTop: 10, gap: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
  pickItem: { padding: 12, borderRadius: 10, borderWidth: 1 },
});
