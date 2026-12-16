import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LuBuilding2, LuChevronDown, LuTrash2 } from 'react-icons/lu';
import { ReactIcon } from '../components/ReactIcon';
import { FinancialAccount, Purchase, PurchaseDocPreview, Product, ProductVariant, PurchaseUnitEntry, StoreSettings, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import { PAYMENT_TERM_OPTIONS, computeDueDate, formatIsoDate } from '../utils/invoiceAutomation';
import { PURCHASE_PAYMENT_MODES, computePurchaseBreakdown, resolvePurchaseDueDateOnEdit } from '../utils/purchaseAutomation';
import {
  ID_PROOF_TYPES,
  UNIT_GRADES,
  WARRANTY_PRESETS,
  normalizeTrackingType,
  normalizeUnitCondition,
  parseBulkIdentifierInput,
  validateUnitIdentifiers,
} from '../utils/unitTracking';
import {
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
} from '../utils/productTypes';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import AttachmentManager from '../components/AttachmentManager';
import { PendingAttachment, uploadPendingAttachments } from '../utils/attachments';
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
import PaymentAccountSelector from '../components/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { createOptimisticId, getEntityId, isOptimisticId, isOptimisticRecord } from '../utils/liveSync';

interface PurchaseLineRow {
  rowKey: string;
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode: string;
  sku?: string;
  barcode?: string;
  unit?: string;
  quantity: number;
  price: number;
  sellingPrice: number;
  discount: number;
  gstRate: number;
  isTaxInclusive: boolean;
  updateCostPrice: boolean;
  updateSellingPrice: boolean;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  condition?: 'new' | 'used';
  warrantyMonths?: number;
  units?: PurchaseUnitEntry[];
}

export interface PurchaseEntryScreenProps {
  products: Product[];
  suppliers: Supplier[];
  financialAccounts?: FinancialAccount[];
  settings?: StoreSettings | null;
  editingPurchase?: Purchase | null;
  onClearEdit?: () => void;
  onSupplierCreated?: (sup: Supplier) => void;
  onOpenPurchaseDoc?: React.Dispatch<React.SetStateAction<PurchaseDocPreview | null>>;
  onSuccess: (purchase: Purchase, isEdit: boolean) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function PurchaseEntryScreen({
  products,
  suppliers,
  financialAccounts = [],
  settings,
  editingPurchase,
  onClearEdit,
  onSupplierCreated,
  onOpenPurchaseDoc,
  onSuccess,
  onShowToast,
}: PurchaseEntryScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const isEditing = Boolean(editingPurchase);

  const [supplierId, setSupplierId] = useState('walk-in');
  const [supplierName, setSupplierName] = useState('Walk-in Supplier');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');

  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getTodayStr());
  const [paymentTerm, setPaymentTerm] = useState('Due on Receipt');
  const [dueDate, setDueDate] = useState(getTodayStr());
  const [dueManuallyEdited, setDueManuallyEdited] = useState(false);
  const [isInterState, setIsInterState] = useState(false);
  const [updateProductCost, setUpdateProductCost] = useState(true);

  const [lines, setLines] = useState<PurchaseLineRow[]>([]);
  const [discountType, setDiscountType] = useState<'flat' | 'percentage'>('flat');
  const [discountValue, setDiscountValue] = useState('');
  const [shippingCharges, setShippingCharges] = useState('');
  const [notes, setNotes] = useState('');

  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidManuallyEdited, setPaidManuallyEdited] = useState(false);
  const [utr, setUtr] = useState('');
  const [saving, setSaving] = useState(false);

  // Pickers
  const [supPickerOpen, setSupPickerOpen] = useState(false);
  const [supSearch, setSupSearch] = useState('');
  const [addSupOpen, setAddSupOpen] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupGstin, setNewSupGstin] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  const [prodPickerOpen, setProdPickerOpen] = useState(false);
  const [prodSearch, setProdSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerTargetRowKey, setScannerTargetRowKey] = useState('');
  const [bulkPasteByRow, setBulkPasteByRow] = useState<Record<string, string>>({});
  const [usedBulkTextByRow, setUsedBulkTextByRow] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!dueManuallyEdited) {
      setDueDate(formatIsoDate(computeDueDate(purchaseDate, paymentTerm)));
    }
  }, [purchaseDate, paymentTerm, dueManuallyEdited]);

  useEffect(() => {
    if (editingPurchase) {
      setSupplierId(editingPurchase.supplier?.id || 'walk-in');
      setSupplierName(editingPurchase.supplier?.name || 'Walk-in Supplier');
      setSupplierPhone(editingPurchase.supplier?.phone || '');
      setSupplierGstin(editingPurchase.supplier?.gstin || '');
      setSupplierAddress(editingPurchase.supplier?.address || '');
      setSupplierInvoiceNumber(editingPurchase.supplierInvoiceNumber || '');
      setPurchaseDate(formatIsoDate(editingPurchase.date || editingPurchase.createdAt || new Date()));
      setPaymentTerm(editingPurchase.paymentTerm || 'Due on Receipt');
      const dueMeta = resolvePurchaseDueDateOnEdit({
        date: editingPurchase.date || editingPurchase.createdAt,
        paymentTerm: editingPurchase.paymentTerm || 'Due on Receipt',
        dueDate: editingPurchase.dueDate,
      });
      setDueDate(dueMeta.dueDate);
      setDueManuallyEdited(dueMeta.isManual);
      setIsInterState(Boolean(editingPurchase.isInterState || (editingPurchase.igst || 0) > 0));
      setUpdateProductCost(editingPurchase.updateProductCost !== false);
      setDiscountType(editingPurchase.discountType === 'percentage' ? 'percentage' : 'flat');
      setDiscountValue(
        (editingPurchase.discountValue || 0) > 0
          ? String(editingPurchase.discountValue)
          : (editingPurchase.discount || 0) > 0
            ? String(editingPurchase.discount)
            : ''
      );
      setShippingCharges((editingPurchase.shippingCharges || 0) > 0 ? String(editingPurchase.shippingCharges) : '');
      setNotes(editingPurchase.notes || '');
      setPendingAttachments([]);
      setPaymentMode(editingPurchase.paymentMode || 'Cash');
      setPaymentAccountId(editingPurchase.paymentAccountId || editingPurchase.payments?.[0]?.accountId || '');
      setPaidAmount(String(editingPurchase.paidAmount ?? editingPurchase.grandTotal ?? 0));
      setPaidManuallyEdited(true);
      setLines(
        (editingPurchase.items || []).map((it, idx) => {
          const prodMatch = products.find((p) => String(p.id || p._id) === String(it.id || ''));
          return {
            rowKey: `${it.id || 'c'}_${it.variantId || ''}_${idx}`,
            id: it.id || '',
            variantId: it.variantId || '',
            variantTitle: it.variantTitle || '',
            name: it.name,
            hsnCode: it.hsnCode || '',
            sku: it.sku || '',
            barcode: it.barcode || '',
            unit: it.unit || 'pcs',
            quantity: Number(it.quantity) || 1,
            price: Number(it.price) || 0,
            sellingPrice: Number(it.sellingPrice) || 0,
            discount: Number(it.discount) || 0,
            gstRate: Number(it.gstRate) || 0,
            isTaxInclusive: Boolean(it.isTaxInclusive),
            updateCostPrice: it.updateCostPrice !== false,
            updateSellingPrice: Boolean(it.updateSellingPrice),
            trackingType: normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none'),
            condition: normalizeUnitCondition(it.condition),
            warrantyMonths: Number(it.warrantyMonths ?? prodMatch?.defaultWarrantyMonths ?? 0),
            units: Array.isArray(it.units) ? it.units : [],
          };
        })
      );
    } else {
      resetForm();
    }
  }, [editingPurchase]);

  const resetForm = () => {
    setSupplierId('walk-in');
    setSupplierName('Walk-in Supplier');
    setSupplierPhone('');
    setSupplierGstin('');
    setSupplierAddress('');
    setSupplierInvoiceNumber('');
    setPurchaseDate(getTodayStr());
    setPaymentTerm('Due on Receipt');
    setDueDate(getTodayStr());
    setDueManuallyEdited(false);
    setIsInterState(false);
    setUpdateProductCost(true);
    setLines([]);
    setDiscountType('flat');
    setDiscountValue('');
    setShippingCharges('');
    setNotes('');
    setPendingAttachments([]);
    setPaymentMode('Cash');
    setPaymentAccountId('');
    setPaidAmount('');
    setPaidManuallyEdited(false);
    setUtr('');
  };

  const breakdown = useMemo(
    () =>
      computePurchaseBreakdown({
        items: lines,
        discount: discountType === 'flat' ? Number(discountValue) || 0 : 0,
        discountType,
        discountValue: Number(discountValue) || 0,
        isInterState,
        shippingCharges: Number(shippingCharges) || 0,
      }),
    [lines, discountType, discountValue, isInterState, shippingCharges]
  );

  useEffect(() => {
    if (!paidManuallyEdited) {
      const m = paymentMode.toLowerCase();
      setPaidAmount(m === 'credit' || m === 'udhaar' ? '0' : String(breakdown.grandTotal));
    }
  }, [breakdown.grandTotal, paymentMode, paidManuallyEdited]);

  const buildBlankUnit = (cond: 'new' | 'used' = 'new', rate = 0): PurchaseUnitEntry => ({
    serialNumber: '',
    imei2: '',
    srNo: '',
    condition: cond,
    batteryHealth: null,
    grade: cond === 'used' ? 'A' : '',
    sellerName: '',
    sellerPhone: '',
    sellerIdProofType: ID_PROOF_TYPES[0],
    sellerIdProofNumber: '',
    purchaseCost: rate,
  });

  const resizeUnitsToQty = (existing: PurchaseUnitEntry[] = [], qty: number, cond: 'new' | 'used', rate: number) => {
    const count = Math.max(0, Math.floor(Number(qty) || 0));
    const next = [...existing.slice(0, count)];
    while (next.length < count) {
      next.push(buildBlankUnit(cond, rate));
    }
    return next;
  };

  const addProductLine = (prod: Product, variantOverride: ProductVariant | null = null, forceNewRow = false) => {
    const pid = String(prod.id || prod._id || '');
    const tType = normalizeTrackingType(prod.trackingType);
    const isTracked = tType === 'imei' || tType === 'serial';
    const activeVars = prod.hasVariants && Array.isArray(prod.variants)
      ? prod.variants.filter((v) => v.isActive !== false)
      : [];
    const chosenVar = variantOverride || (activeVars.length > 0 ? activeVars[0] : null);
    const varId = chosenVar ? String(chosenVar.id || '') : '';
    const cost = chosenVar
      ? (Number(chosenVar.costPrice) > 0 ? Number(chosenVar.costPrice) : Number(prod.costPrice) || Number(prod.wholesalePrice) || 0)
      : (Number(prod.costPrice) > 0 ? Number(prod.costPrice) : Number(prod.wholesalePrice) || 0);
    const sellPrice = chosenVar ? Number(chosenVar.sellingPrice) || 0 : Number(prod.sellingPrice) || 0;
    const warranty = Math.max(0, Number(chosenVar?.warrantyMonths ?? prod.defaultWarrantyMonths ?? 0));

    setLines((prev) => {
      if (!forceNewRow && !isTracked) {
        const idx = prev.findIndex((l) => l.id === pid && String(l.variantId || '') === varId);
        if (idx >= 0) {
          return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
        }
      }
      return [
        ...prev,
        {
          rowKey: `${pid}_${varId}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          id: pid,
          variantId: varId,
          variantTitle: chosenVar ? chosenVar.title : '',
          name: prod.name,
          hsnCode: prod.hsnCode || '',
          sku: chosenVar?.sku || prod.sku || '',
          barcode: chosenVar?.barcode || prod.barcode || '',
          unit: prod.unit || 'pcs',
          quantity: 1,
          price: cost,
          sellingPrice: sellPrice,
          discount: 0,
          gstRate: Number(prod.gstRate) || 0,
          isTaxInclusive: Boolean(prod.isTaxInclusive),
          updateCostPrice: true,
          updateSellingPrice: false,
          trackingType: tType,
          condition: 'new',
          warrantyMonths: warranty,
          units: isTracked ? [buildBlankUnit('new', cost)] : [],
        },
      ];
    });
    setProdPickerOpen(false);
  };

  const handleVariantChangeOnLine = (rowKey: string, varId: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.rowKey !== rowKey) return l;
        const prod = products.find((p) => String(p.id || p._id) === String(l.id));
        const chosen = prod?.variants?.find((v) => String(v.id) === String(varId));
        if (!chosen) return l;
        return {
          ...l,
          variantId: String(chosen.id),
          variantTitle: chosen.title,
          sku: chosen.sku || l.sku,
          barcode: chosen.barcode || l.barcode,
          price: Number(chosen.costPrice) > 0 ? Number(chosen.costPrice) : l.price,
          sellingPrice: Number(chosen.sellingPrice) > 0 ? Number(chosen.sellingPrice) : l.sellingPrice,
          warrantyMonths: Number(chosen.warrantyMonths ?? prod?.defaultWarrantyMonths ?? l.warrantyMonths ?? 0),
        };
      })
    );
  };

  const handleAddUsedRowsBulk = (
    sourceRowKey: string,
    validEntries: ReturnType<typeof parseBulkIdentifierInput>['validEntries']
  ) => {
    if (!validEntries || validEntries.length === 0) return;
    let addedCount = 0;
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.rowKey === sourceRowKey);
      if (idx < 0) return prev;
      const src = prev[idx];
      const baseUnit = src.units?.[0] || buildBlankUnit('used', Number(src.price) || 0);
      const srcIsBlank =
        !String(baseUnit.serialNumber || '').trim() &&
        !String(baseUnit.imei2 || '').trim() &&
        !String(baseUnit.srNo || '').trim();

      const generated: PurchaseLineRow[] = validEntries.map((entry, i) => ({
        ...src,
        rowKey: `${src.id}_${src.variantId || ''}_used_${Date.now()}_${i}_${Math.random()
          .toString(36)
          .slice(2, 5)}`,
        condition: 'used',
        quantity: 1,
        units: [
          {
            ...buildBlankUnit('used', Number(src.price) || 0),
            condition: 'used',
            grade: baseUnit.grade || 'A',
            batteryHealth: baseUnit.batteryHealth ?? null,
            sellerName: baseUnit.sellerName || '',
            sellerPhone: baseUnit.sellerPhone || '',
            sellerIdProofType: baseUnit.sellerIdProofType || ID_PROOF_TYPES[0],
            sellerIdProofNumber: baseUnit.sellerIdProofNumber || '',
            serialNumber: entry.serialNumber,
            imei2: entry.imei2,
            srNo: entry.srNo,
            purchaseCost: Number(src.price) || 0,
          },
        ],
      }));
      addedCount = generated.length;
      if (srcIsBlank) {
        return [...prev.slice(0, idx), ...generated, ...prev.slice(idx + 1)];
      }
      return [...prev.slice(0, idx + 1), ...generated, ...prev.slice(idx + 1)];
    });
    setUsedBulkTextByRow((prev) => {
      const next = { ...prev };
      delete next[sourceRowKey];
      return next;
    });
    if (addedCount > 0) {
      onShowToast('success', t('Added {{count}} used phone(s)', { count: addedCount }));
    }
  };

  const handleBarcodeScanned = (code: string) => {
    const cleanRaw = code.trim();
    const clean = cleanRaw.toLowerCase();
    if (scannerTargetRowKey) {
      setLines((prev) =>
        prev.map((l) => {
          if (l.rowKey !== scannerTargetRowKey) return l;
          const curUnits = Array.isArray(l.units) ? [...l.units] : [];
          if (l.condition === 'used') {
            const u0 = curUnits[0] || buildBlankUnit('used', l.price);
            const updated0 = !u0.serialNumber
              ? { ...u0, serialNumber: cleanRaw }
              : (!u0.imei2 && (l.trackingType === 'imei' || l.trackingType === 'dual_serial')
                  ? { ...u0, imei2: cleanRaw }
                  : (l.trackingType === 'imei' && !u0.srNo ? { ...u0, srNo: cleanRaw } : { ...u0, serialNumber: cleanRaw }));
            return { ...l, units: [updated0], quantity: 1 };
          }
          const emptyIdx = curUnits.findIndex((u) => !String(u.serialNumber || '').trim());
          if (emptyIdx >= 0) {
            curUnits[emptyIdx] = { ...curUnits[emptyIdx], serialNumber: cleanRaw };
            return { ...l, units: curUnits };
          }
          const appended = [...curUnits, { ...buildBlankUnit('new', l.price), serialNumber: cleanRaw }];
          return { ...l, units: appended, quantity: appended.length };
        })
      );
      onShowToast('success', t('Scanned {{code}}', { code: cleanRaw }));
      setScannerTargetRowKey('');
      return;
    }

    for (const p of products) {
      if (p.hasVariants && Array.isArray(p.variants)) {
        const mv = p.variants.find(
          (v) => v.isActive !== false && ((v.barcode || '').toLowerCase() === clean || (v.sku || '').toLowerCase() === clean)
        );
        if (mv) {
          addProductLine(p, mv);
          onShowToast('success', t('Added {{name}}', { name: `${p.name} (${mv.title})` }));
          return;
        }
      }
      if ((p.barcode || '').toLowerCase() === clean || (p.sku || '').toLowerCase() === clean) {
        addProductLine(p);
        onShowToast('success', t('Added {{name}}', { name: p.name }));
        return;
      }
    }
    onShowToast('info', t('No catalog match for {{code}}', { code }));
  };

  const handleCreateSupplier = async () => {
    if (!newSupName.trim()) {
      onShowToast('error', t('Supplier name is required'));
      return;
    }

    const supPayload = {
      name: newSupName.trim(),
      phone: newSupPhone.trim(),
      gstin: newSupGstin.trim().toUpperCase(),
    };
    const tempId = createOptimisticId('sup');
    const tempSupplier: Supplier = {
      ...supPayload,
      id: tempId,
      balance: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setSupplierId(tempId);
    setSupplierName(tempSupplier.name);
    setSupplierPhone(tempSupplier.phone || '');
    setSupplierGstin(tempSupplier.gstin || '');
    setAddSupOpen(false);
    setNewSupName('');
    setNewSupPhone('');
    setNewSupGstin('');
    setSavingSup(false);
    onSupplierCreated?.(tempSupplier);
    onShowToast('success', t('Supplier "{{name}}" added', { name: tempSupplier.name }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'suppliers',
          tempItem: tempSupplier as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) => (d as { supplier?: Supplier } | undefined)?.supplier,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; supplier?: Supplier; message?: string }>('/api/suppliers', {
          method: 'POST',
          silent: true,
          body: JSON.stringify(supPayload),
        }),
      scope: 'suppliers',
      errorMessage: t('Could not create supplier'),
      silentGlobalError: true,
      onCommit: (data: unknown) => {
        const serverSup = (data as { supplier?: Supplier } | undefined)?.supplier;
        if (serverSup) {
          const realId = getEntityId(serverSup);
          setSupplierId((prev) => (prev === tempId ? realId : prev));
        }
      },
      onRollback: (msg) => {
        setSupplierId((prev) => {
          if (prev !== tempId) return prev;
          setSupplierName('Walk-in Supplier');
          setSupplierPhone('');
          setSupplierGstin('');
          return 'walk-in';
        });
        onShowToast('error', msg || t('Failed to add supplier'));
      },
    });
  };

  const handleSave = async (asDraft = false) => {
    if (lines.length === 0) {
      onShowToast('error', t('Add at least one purchase item.'));
      return;
    }
    if (isEditing && editingPurchase && isOptimisticRecord(editingPurchase)) {
      onShowToast('error', t('Could not save purchase'));
      return;
    }
    if (!asDraft) {
      for (const l of lines) {
        const tType = normalizeTrackingType(l.trackingType || 'none');
        if (tType === 'none') continue;
        const unitArr = Array.isArray(l.units) ? l.units : [];
        if (unitArr.length !== Number(l.quantity || 0)) {
          onShowToast('error', t('{{name}}: enter {{qty}} IMEI/Serial numbers (currently {{count}}).', {
            name: l.name,
            qty: l.quantity,
            count: unitArr.length,
          }));
          return;
        }
        for (let i = 0; i < unitArr.length; i += 1) {
          const chk = validateUnitIdentifiers({
            trackingType: tType,
            serialNumber: unitArr[i]?.serialNumber,
            imei2: unitArr[i]?.imei2,
            srNo: unitArr[i]?.srNo,
          });
          if (!chk.ok) {
            onShowToast('error', `${l.name} #${i + 1}: ${chk.error}`);
            return;
          }
        }
      }
    }

    const editingTarget = editingPurchase;
    const editingId = editingTarget ? getEntityId(editingTarget) : '';
    const url = isEditing ? `/api/purchases/${editingId}` : '/api/purchases';
    const method = isEditing ? 'PUT' : 'POST';

    const resolvedAcc =
      !asDraft && (Number(paidAmount) || 0) > 0 && paymentMode !== 'Credit'
        ? resolveSelectedAccountPayload(financialAccounts, paymentMode, paymentAccountId)
        : { paymentAccountId: '', paymentAccountName: '' };

    const payload = {
      supplier: {
        id: supplierId,
        name: supplierName,
        phone: supplierPhone,
        gstin: supplierGstin,
        address: supplierAddress,
      },
      supplierInvoiceNumber: supplierInvoiceNumber.trim(),
      date: purchaseDate,
      dueDate,
      paymentTerm,
      isInterState,
      updateProductCost,
      items: lines,
      discountType,
      discountValue: Number(discountValue) || 0,
      discount: breakdown.discountAmount,
      shippingCharges: Number(shippingCharges) || 0,
      notes: notes.trim(),
      paymentMode,
      paymentAccountId: resolvedAcc.paymentAccountId,
      paymentAccountName: resolvedAcc.paymentAccountName,
      paidAmount: asDraft ? 0 : Number(paidAmount || 0),
      utr: utr.trim(),
      status: asDraft ? 'DRAFT' : undefined,
    };

    const paidVal = asDraft ? 0 : Math.max(0, Math.min(breakdown.grandTotal, Number(paidAmount) || 0));
    const dueVal = asDraft ? breakdown.grandTotal : Math.max(0, breakdown.grandTotal - paidVal);
    const tempId = isEditing ? editingId : createOptimisticId('pur');
    const tempPurchase = {
      ...(editingTarget || {}),
      ...payload,
      id: tempId,
      _id: editingTarget?._id || tempId,
      purchaseNumber: isEditing ? editingTarget?.purchaseNumber || 'PO-PENDING' : asDraft ? 'DRAFT-PENDING' : 'PO-PENDING',
      subTotal: breakdown.subTotal,
      cgst: breakdown.cgst,
      sgst: breakdown.sgst,
      igst: breakdown.igst,
      taxTotal: breakdown.taxTotal,
      grandTotal: breakdown.grandTotal,
      paidAmount: paidVal,
      dueAmount: dueVal,
      status: asDraft ? 'DRAFT' : 'COMPLETED',
      paymentStatus: asDraft ? 'UNPAID' : dueVal <= 0 ? 'PAID' : paidVal > 0 ? 'PARTIAL' : 'UNPAID',
      createdAt: editingTarget?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as Purchase;

    const actions: Array<Record<string, unknown>> = [
      isEditing
        ? {
            type: 'update',
            domain: 'purchases',
            targetId: tempId,
            patch: tempPurchase as unknown as Record<string, unknown>,
            resolveServerItem: (d: unknown) => (d as { purchase?: Purchase } | undefined)?.purchase,
          }
        : {
            type: 'create',
            domain: 'purchases',
            tempItem: tempPurchase as unknown as Record<string, unknown>,
            resolveServerItem: (d: unknown) => (d as { purchase?: Purchase } | undefined)?.purchase,
          },
    ];

    if (!asDraft) {
      const oldMap = new Map<string, number>();
      if (isEditing && editingTarget?.status !== 'DRAFT' && Array.isArray(editingTarget?.items)) {
        editingTarget.items.forEach((it) => {
          if (!it.id || isOptimisticId(it.id)) return;
          const k = `${it.id}::${it.variantId || ''}`;
          oldMap.set(k, (oldMap.get(k) || 0) + (Number(it.quantity) || 0));
        });
      }
      const newMap = new Map<string, number>();
      lines.forEach((it) => {
        if (!it.id || isOptimisticId(it.id)) return;
        const k = `${it.id}::${it.variantId || ''}`;
        newMap.set(k, (newMap.get(k) || 0) + (Number(it.quantity) || 0));
      });
      const incItems: Array<{ id: string; variantId: string; quantity: number }> = [];
      const decItems: Array<{ id: string; variantId: string; quantity: number }> = [];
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

    if (supplierId && supplierId !== 'walk-in' && !isOptimisticId(supplierId)) {
      const prevDue = isEditing && editingTarget?.status !== 'DRAFT' ? Number(editingTarget?.dueAmount) || 0 : 0;
      const nextDue = asDraft ? 0 : dueVal;
      const dueDelta = nextDue - prevDue;
      if (Math.abs(dueDelta) > 0.001) {
        actions.push({
          type: 'balanceDelta',
          domain: 'suppliers',
          targetId: supplierId,
          delta: dueDelta,
        });
      }
    }

    setSaving(false);
    onShowToast(
      'success',
      asDraft
        ? t('Draft {{number}} saved', { number: tempPurchase.purchaseNumber })
        : t('Purchase {{number}} saved!', { number: tempPurchase.purchaseNumber })
    );
    resetForm();
    onClearEdit?.();
    if (!asDraft) {
      onOpenPurchaseDoc?.({ ...tempPurchase, _docKind: 'purchase' });
    }
    onSuccess(tempPurchase, isEditing);

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; purchase?: Purchase; message?: string }>(url, {
          method,
          silent: true,
          body: JSON.stringify(payload),
        }),
      scope: 'purchases',
      errorMessage: t('Could not save purchase'),
      silentGlobalError: true,
      onCommit: (data: unknown) => {
        const serverPur = (data as { purchase?: Purchase } | undefined)?.purchase;
        if (serverPur && !asDraft) {
          onOpenPurchaseDoc?.((prev) =>
            prev && getEntityId(prev) === tempId ? { ...serverPur, _docKind: 'purchase' } : prev
          );
        }
        const savedId = (serverPur ? getEntityId(serverPur) : '') || (isEditing ? editingId : '');
        if (savedId && pendingAttachments.length > 0) {
          void uploadPendingAttachments({
            parentType: 'PURCHASE',
            parentId: savedId,
            items: pendingAttachments,
          });
        }
      },
      onRollback: (msg) => {
        onOpenPurchaseDoc?.((prev) => (prev && getEntityId(prev) === tempId ? null : prev));
        onShowToast('error', msg || t('Error saving purchase'));
      },
    });
  };

  const filteredSuppliers = useMemo(() => {
    const q = supSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
    );
  }, [suppliers, supSearch]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
    );
  }, [products, prodSearch]);

  const paidNum = Math.max(0, Math.min(breakdown.grandTotal, Number(paidAmount) || 0));
  const dueNum = Math.max(0, Math.round((breakdown.grandTotal - paidNum) * 100) / 100);

  return (
    <KeyboardAwareScrollView
      contentContainerStyle={[
        styles.container,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
    >
      <Card style={{ gap: 12 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={[styles.heading, { color: tokens.text }]}>
              {isEditing ? t('Edit {{number}}', { number: editingPurchase?.purchaseNumber }) : t('New Purchase Entry')}
            </Text>
            <Text style={[styles.sub, { color: tokens.textMuted }]}>
              {t('Add supplier bill & replenish inventory stock')}
            </Text>
          </View>
          {isEditing && onClearEdit && (
            <ThemedButton title={t('Cancel Edit')} variant="secondary" compact onPress={onClearEdit} />
          )}
        </View>

        <View style={styles.rowGap}>
          <TouchableOpacity
            onPress={() => setSupPickerOpen(true)}
            style={[styles.pickerBtn, { backgroundColor: tokens.inputBg, borderColor: tokens.borderStrong, flex: 1 }]}
          >
            <ReactIcon icon={LuBuilding2} size={16} color={tokens.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.pickerTitle, { color: tokens.text }]} numberOfLines={1}>
                {supplierName}
              </Text>
              <Text style={[styles.pickerSub, { color: tokens.textMuted }]} numberOfLines={1}>
                {supplierPhone || t('Tap to select supplier')}
              </Text>
            </View>
            <ReactIcon icon={LuChevronDown} size={16} color={tokens.textMuted} />
          </TouchableOpacity>
          <ThemedButton title="Add" icon="person-add-outline" variant="secondary" compact onPress={() => setAddSupOpen(true)} />
        </View>

        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', alignItems: r.isSmallPhone ? 'stretch' : 'center', gap: 8 }}>
          <LabeledInput
            label={t('Supplier Bill #')}
            value={supplierInvoiceNumber}
            onChangeText={setSupplierInvoiceNumber}
            placeholder={t('SUP-101')}
            containerStyle={{ flex: 1 }}
          />
          <DatePickerField
            label={t('Purchase Date')}
            value={purchaseDate}
            onChange={setPurchaseDate}
            containerStyle={{ flex: 1 }}
          />
        </View>

        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', alignItems: r.isSmallPhone ? 'stretch' : 'center', gap: 8 }}>
          <DatePickerField
            label={t('Due Date')}
            value={dueDate}
            onChange={(d) => {
              setDueDate(d);
              setDueManuallyEdited(true);
            }}
            containerStyle={{ flex: 1 }}
          />
          <View style={{ flex: 1, justifyContent: 'flex-end', gap: 6 }}>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: tokens.text }]}>{t('IGST')}</Text>
              <Switch value={isInterState} onValueChange={setIsInterState} />
            </View>
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: tokens.text }]}>{t('Update Cost')}</Text>
              <Switch value={updateProductCost} onValueChange={setUpdateProductCost} />
            </View>
          </View>
        </View>

        <HorizontalChips
          options={PAYMENT_TERM_OPTIONS.map((term) => ({ id: term, label: t(term) }))}
          selected={paymentTerm}
          onSelect={(term) => {
            setPaymentTerm(term);
            setDueManuallyEdited(false);
          }}
        />
      </Card>

      {/* Items */}
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>
            {t('Purchase Items ({{count}})', { count: lines.length })}
          </Text>
          <View style={styles.rowGap}>
            <ThemedButton
              title={t('Scan')}
              icon="barcode-outline"
              variant="secondary"
              compact
              onPress={() => {
                setScannerTargetRowKey('');
                setScannerOpen(true);
              }}
            />
            <ThemedButton title={t('Add Item')} icon="add" compact onPress={() => setProdPickerOpen(true)} />
          </View>
        </View>

        {lines.length === 0 ? (
          <Text style={[styles.emptyText, { color: tokens.textMuted }]}>
            {t('Tap "Add Item" or scan a barcode to add stock items.')}
          </Text>
        ) : (
          lines.map((line) => {
            const prodObj = products.find((p) => String(p.id || p._id) === String(line.id));
            const activeVariants = prodObj?.hasVariants && Array.isArray(prodObj.variants)
              ? prodObj.variants.filter((v) => v.isActive !== false || String(v.id) === String(line.variantId))
              : [];
            const tType = normalizeTrackingType(line.trackingType || prodObj?.trackingType || 'none');
            const isTracked = tType !== 'none';
            const isImei = tType === 'imei';
            const isDualSerial = tType === 'dual_serial';
            const hasSecondary = isImei || isDualSerial;
            const cond = line.condition === 'used' ? 'used' : 'new';
            const unitList = Array.isArray(line.units) ? line.units : [];

            return (
            <View key={line.rowKey} style={[styles.lineCard, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.lineTitle, { color: tokens.text, flex: 1 }]} numberOfLines={1}>
                  {line.name}{line.variantTitle ? ` (${line.variantTitle})` : ''}
                </Text>
                <TouchableOpacity onPress={() => setLines((prev) => prev.filter((l) => l.rowKey !== line.rowKey))}>
                  <ReactIcon icon={LuTrash2} size={16} color={tokens.roseText} />
                </TouchableOpacity>
              </View>

              {activeVariants.length > 0 && (
                <HorizontalChips
                  options={activeVariants.map((v) => ({
                    id: String(v.id),
                    label: `${v.title} (${v.stock ?? 0})`,
                  }))}
                  selected={String(line.variantId || '')}
                  onSelect={(vid) => handleVariantChangeOnLine(line.rowKey, vid)}
                />
              )}

              <View style={styles.rowGap}>
                <LabeledInput
                  label={t('Qty')}
                  keyboardType="numeric"
                  editable={!(isTracked && cond === 'used')}
                  value={String(line.quantity)}
                  onChangeText={(v) => {
                    const nextQ = Math.max(0, Number(v) || 0);
                    setLines((prev) =>
                      prev.map((l) => (
                        l.rowKey === line.rowKey
                          ? {
                              ...l,
                              quantity: nextQ,
                              units: isTracked ? resizeUnitsToQty(l.units, nextQ, cond, Number(l.price) || 0) : l.units,
                            }
                          : l
                      ))
                    );
                  }}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('Cost (₹)')}
                  keyboardType="numeric"
                  value={String(line.price)}
                  onChangeText={(v) => {
                    const pVal = Number(v) || 0;
                    setLines((prev) =>
                      prev.map((l) => (
                        l.rowKey === line.rowKey
                          ? {
                              ...l,
                              price: pVal,
                              units: isTracked
                                ? (l.units || []).map((u) => ({ ...u, purchaseCost: pVal }))
                                : l.units,
                            }
                          : l
                      ))
                    );
                  }}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('GST %')}
                  keyboardType="numeric"
                  value={String(line.gstRate)}
                  onChangeText={(v) =>
                    setLines((prev) =>
                      prev.map((l) => (l.rowKey === line.rowKey ? { ...l, gstRate: Number(v) || 0 } : l))
                    )
                  }
                  containerStyle={{ flex: 0.8 }}
                />
              </View>

              {isTracked && (
                <View style={[styles.unitBox, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                  <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
                    {isTracked && (
                      <HorizontalChips
                        options={[
                          { id: 'new', label: t('New') },
                          { id: 'used', label: t('Used') },
                        ]}
                        selected={cond}
                        onSelect={(nextCond) => {
                          const c = nextCond === 'used' ? 'used' : 'new';
                          setLines((prev) =>
                            prev.map((l) => (
                              l.rowKey === line.rowKey
                                ? {
                                    ...l,
                                    condition: c,
                                    quantity: c === 'used' ? 1 : l.quantity,
                                    units: c === 'used'
                                      ? [{ ...(l.units?.[0] || buildBlankUnit('used', Number(l.price) || 0)), condition: 'used' }]
                                      : resizeUnitsToQty(l.units, l.quantity, 'new', Number(l.price) || 0),
                                  }
                                : l
                            ))
                          );
                        }}
                      />
                    )}
                    <ThemedButton
                      title={isImei ? t('Scan IMEI') : t('Scan Serial')}
                      icon="barcode-outline"
                      variant="secondary"
                      compact
                      onPress={() => {
                        setScannerTargetRowKey(line.rowKey);
                        setScannerOpen(true);
                      }}
                    />
                  </View>

                  <HorizontalChips
                    options={WARRANTY_PRESETS.map((w) => ({ id: String(w.months), label: t(w.label) }))}
                    selected={String(line.warrantyMonths || 0)}
                    onSelect={(wm) =>
                      setLines((prev) =>
                        prev.map((l) => (l.rowKey === line.rowKey ? { ...l, warrantyMonths: Number(wm) || 0 } : l))
                      )
                    }
                  />

                  {cond === 'used' ? (
                    (() => {
                      const u = unitList[0] || buildBlankUnit('used', Number(line.price) || 0);
                      const usedBulkRaw = usedBulkTextByRow[line.rowKey] || '';
                      const parsedUsedBulk = usedBulkRaw.trim()
                        ? parseBulkIdentifierInput(usedBulkRaw, tType)
                        : null;
                      const patchUsed = (patch: Partial<PurchaseUnitEntry>) =>
                        setLines((prev) =>
                          prev.map((l) => (l.rowKey === line.rowKey ? { ...l, quantity: 1, units: [{ ...u, ...patch, purchaseCost: Number(l.price) || 0 }] } : l))
                        );
                      return (
                        <View style={{ gap: 8 }}>
                          {isImei && (
                            <LabeledInput label={t('SR No. *')} value={u.srNo || ''} onChangeText={(v) => patchUsed({ srNo: v })} />
                          )}
                          <LabeledInput
                            label={isImei ? t('IMEI 1 *') : (isDualSerial ? t('Srno-Indoor *') : t('Serial Number *'))}
                            value={u.serialNumber}
                            onChangeText={(v) => patchUsed({ serialNumber: v })}
                          />
                          {hasSecondary && (
                            <LabeledInput
                              label={isImei ? t('IMEI 2 (Optional)') : t('Srno-Outdoor (Optional)')}
                              value={u.imei2 || ''}
                              onChangeText={(v) => patchUsed({ imei2: v })}
                            />
                          )}
                          <View style={styles.rowGap}>
                            <LabeledInput
                              label={t('Battery %')}
                              keyboardType="numeric"
                              value={u.batteryHealth !== null && u.batteryHealth !== undefined ? String(u.batteryHealth) : ''}
                              onChangeText={(v) => patchUsed({ batteryHealth: v === '' ? null : Number(v) })}
                              containerStyle={{ flex: 1 }}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Grade')}</Text>
                              <HorizontalChips
                                options={UNIT_GRADES.map((g) => ({ id: g, label: g }))}
                                selected={u.grade || 'A'}
                                onSelect={(g) => patchUsed({ grade: g })}
                              />
                            </View>
                          </View>
                          <View style={styles.rowGap}>
                            <LabeledInput label={t('Seller Name')} value={u.sellerName || ''} onChangeText={(v) => patchUsed({ sellerName: v })} containerStyle={{ flex: 1 }} />
                            <LabeledInput label={t('Seller Phone')} keyboardType="phone-pad" value={u.sellerPhone || ''} onChangeText={(v) => patchUsed({ sellerPhone: v })} containerStyle={{ flex: 1 }} />
                          </View>
                          <HorizontalChips
                            options={ID_PROOF_TYPES.map((tp) => ({ id: tp, label: t(tp) }))}
                            selected={u.sellerIdProofType || ID_PROOF_TYPES[0]}
                            onSelect={(tp) => patchUsed({ sellerIdProofType: tp })}
                          />
                          <LabeledInput label={t('ID Proof Number')} value={u.sellerIdProofNumber || ''} onChangeText={(v) => patchUsed({ sellerIdProofNumber: v })} />

                          <View
                            style={{
                              borderWidth: 1,
                              borderColor: tokens.border,
                              backgroundColor: tokens.cardSecondary,
                              borderRadius: 9,
                              padding: 8,
                              gap: 6,
                            }}
                          >
                            <View style={styles.rowBetween}>
                              <Text style={[styles.label, { color: tokens.text, fontWeight: '700' }]}>
                                {t('Bulk Paste / Scan List')}
                              </Text>
                              {usedBulkRaw ? (
                                <TouchableOpacity
                                  onPress={() =>
                                    setUsedBulkTextByRow((prev) => ({ ...prev, [line.rowKey]: '' }))
                                  }
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>
                                    {t('Clear')}
                                  </Text>
                                </TouchableOpacity>
                              ) : null}
                            </View>
                            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                              {isImei
                                ? t('Paste multiple used phones (one per line: IMEI 1 | IMEI 2 | SR No. or SR No. | IMEI 1 | IMEI 2)')
                                : isDualSerial
                                  ? t('Paste one unit per line (Indoor | Outdoor)')
                                  : t('Paste one serial number per line')}
                            </Text>
                            <TextInput
                              multiline
                              numberOfLines={3}
                              value={usedBulkRaw}
                              onChangeText={(txt) =>
                                setUsedBulkTextByRow((prev) => ({ ...prev, [line.rowKey]: txt }))
                              }
                              placeholder={
                                isImei
                                  ? '356789012345678 | 356789012345686 | SR-101\n356789012345694 | | SR-102'
                                  : isDualSerial
                                    ? 'IND-1001 | OUT-1001'
                                    : 'SN-1001\nSN-1002'
                              }
                              placeholderTextColor={tokens.textMuted}
                              style={[
                                styles.bulkArea,
                                {
                                  color: tokens.text,
                                  borderColor: tokens.border,
                                  backgroundColor: tokens.card,
                                },
                              ]}
                            />
                            {parsedUsedBulk ? (
                              <View style={{ gap: 4 }}>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                  <Badge
                                    label={t('Valid: {{count}}', { count: parsedUsedBulk.validEntries.length })}
                                    tone="emerald"
                                  />
                                  {parsedUsedBulk.invalidEntries.length > 0 ? (
                                    <Badge
                                      label={t('Invalid: {{count}}', { count: parsedUsedBulk.invalidEntries.length })}
                                      tone="rose"
                                    />
                                  ) : null}
                                  {parsedUsedBulk.duplicates.length > 0 ? (
                                    <Badge
                                      label={t('Duplicates: {{count}}', { count: parsedUsedBulk.duplicates.length })}
                                      tone="amber"
                                    />
                                  ) : null}
                                </View>
                                {parsedUsedBulk.invalidEntries.slice(0, 4).map((inv) => (
                                  <Text
                                    key={`inv-${inv.lineNumber}`}
                                    style={{ fontSize: 11, color: tokens.roseText }}
                                  >
                                    #{inv.lineNumber}: {inv.error}
                                  </Text>
                                ))}
                                {parsedUsedBulk.validEntries.slice(0, 4).map((ve) => (
                                  <Text
                                    key={`val-${ve.lineNumber}`}
                                    style={{ fontSize: 11, color: tokens.emeraldText }}
                                  >
                                    #{ve.lineNumber}: {ve.serialNumber}
                                    {ve.imei2 ? ` / ${ve.imei2}` : ''}
                                    {ve.srNo ? ` (SR: ${ve.srNo})` : ''}
                                  </Text>
                                ))}
                                {parsedUsedBulk.validEntries.length > 4 ? (
                                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                                    +{parsedUsedBulk.validEntries.length - 4} {t('more valid rows')}
                                  </Text>
                                ) : null}
                              </View>
                            ) : null}
                            <ThemedButton
                              title={t('Add {{count}} Used Phone(s)', {
                                count: parsedUsedBulk?.validEntries.length || 0,
                              })}
                              variant="primary"
                              compact
                              disabled={!parsedUsedBulk || parsedUsedBulk.validEntries.length === 0}
                              onPress={() =>
                                handleAddUsedRowsBulk(line.rowKey, parsedUsedBulk?.validEntries || [])
                              }
                            />
                          </View>

                          {prodObj && (
                            <ThemedButton
                              title={t('+ Add Another Used Phone')}
                              variant="secondary"
                              compact
                              onPress={() => {
                                const chosenV = prodObj.variants?.find((v) => String(v.id) === String(line.variantId)) || null;
                                addProductLine(prodObj, chosenV, true);
                              }}
                            />
                          )}
                        </View>
                      );
                    })()
                  ) : (
                    <View style={{ gap: 6 }}>
                      <TextInput
                        multiline
                        numberOfLines={3}
                        value={bulkPasteByRow[line.rowKey] || ''}
                        onChangeText={(txt) => setBulkPasteByRow((prev) => ({ ...prev, [line.rowKey]: txt }))}
                        placeholder={
                          isImei
                            ? t('Paste IMEI list (SRNo | IMEI1 | IMEI2)...')
                            : (isDualSerial
                                ? t('Paste AC serials (Srno-Indoor | Srno-Outdoor)...')
                                : t('Paste Serial numbers (one per line)...'))
                        }
                        placeholderTextColor={tokens.textMuted}
                        style={[styles.bulkArea, { backgroundColor: tokens.inputBg, borderColor: tokens.border, color: tokens.text }]}
                      />
                      <ThemedButton
                        title={t('Fill from Paste & Sync Qty')}
                        variant="secondary"
                        compact
                        onPress={() => {
                          const parsed = parseBulkIdentifierInput(bulkPasteByRow[line.rowKey] || '', tType);
                          if (parsed.entries.length === 0) return;
                          const mapped: PurchaseUnitEntry[] = parsed.entries.map((e) => ({
                            serialNumber: e.serialNumber,
                            imei2: e.imei2,
                            srNo: e.srNo || '',
                            condition: 'new',
                            purchaseCost: Number(line.price) || 0,
                          }));
                          setLines((prev) =>
                            prev.map((l) => (l.rowKey === line.rowKey ? { ...l, units: mapped, quantity: mapped.length } : l))
                          );
                          setBulkPasteByRow((prev) => ({ ...prev, [line.rowKey]: '' }));
                        }}
                      />
                      {unitList.map((u, uIdx) => {
                        const chk = validateUnitIdentifiers({
                          trackingType: tType,
                          serialNumber: u.serialNumber,
                          imei2: u.imei2,
                          srNo: u.srNo,
                        });
                        return (
                          <View key={uIdx} style={{ gap: 6 }}>
                            <View style={[styles.rowGap, { alignItems: 'flex-end' }]}>
                              <LabeledInput
                                label={`${isImei ? 'IMEI 1' : (isDualSerial ? 'Srno-Indoor' : 'S/N')} #${uIdx + 1}`}
                                value={u.serialNumber}
                                onChangeText={(v) =>
                                  setLines((prev) =>
                                    prev.map((l) => {
                                      if (l.rowKey !== line.rowKey) return l;
                                      const nextU = [...(l.units || [])];
                                      nextU[uIdx] = { ...u, serialNumber: v };
                                      return { ...l, units: nextU };
                                    })
                                  )
                                }
                                containerStyle={{ flex: 1 }}
                              />
                              {hasSecondary && (
                                <LabeledInput
                                  label={isImei ? 'IMEI 2' : 'Srno-Outdoor'}
                                  value={u.imei2 || ''}
                                  onChangeText={(v) =>
                                    setLines((prev) =>
                                      prev.map((l) => {
                                        if (l.rowKey !== line.rowKey) return l;
                                        const nextU = [...(l.units || [])];
                                        nextU[uIdx] = { ...u, imei2: v };
                                        return { ...l, units: nextU };
                                      })
                                    )
                                  }
                                  containerStyle={{ flex: 1 }}
                                />
                              )}
                              <Text style={{ fontSize: 10.5, fontWeight: '700', paddingBottom: 10, color: chk.ok ? tokens.emeraldText : tokens.roseText }}>
                                {chk.ok ? 'OK' : '!'}
                              </Text>
                            </View>
                            {isImei && (
                              <LabeledInput
                                label={t('SR No. *')}
                                value={u.srNo || ''}
                                onChangeText={(v) =>
                                  setLines((prev) =>
                                    prev.map((l) => {
                                      if (l.rowKey !== line.rowKey) return l;
                                      const nextU = [...(l.units || [])];
                                      nextU[uIdx] = { ...u, srNo: v };
                                      return { ...l, units: nextU };
                                    })
                                  )
                                }
                              />
                            )}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              )}
            </View>
            );
          })
        )}
      </Card>

      {/* Totals & Payment */}
      <Card style={{ gap: 10 }}>
        <View style={styles.rowGap}>
          <LabeledInput
            label={
              discountType === 'flat' ? t('Bill Discount (₹)') : t('Bill Discount (%)')
            }
            keyboardType="numeric"
            value={discountValue}
            onChangeText={setDiscountValue}
            containerStyle={{ flex: 1 }}
          />
          <LabeledInput
            label={t('Freight (₹)')}
            keyboardType="numeric"
            value={shippingCharges}
            onChangeText={setShippingCharges}
            containerStyle={{ flex: 1 }}
          />
        </View>

        <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Payment Mode')}</Text>
        <HorizontalChips
          options={PURCHASE_PAYMENT_MODES.map((m) => ({ id: m, label: t(m) }))}
          selected={paymentMode}
          onSelect={(m) => {
            setPaymentMode(m);
            setPaidManuallyEdited(false);
          }}
        />

        <View style={styles.rowGap}>
          <LabeledInput
            label={t('Paid Now (₹)')}
            keyboardType="numeric"
            value={paidAmount}
            onChangeText={(v) => {
              setPaidAmount(v);
              setPaidManuallyEdited(true);
            }}
            containerStyle={{ flex: 1 }}
          />
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Balance Payable')}</Text>
            <Badge label={`₹${formatIndianCurrency(dueNum)}`} tone={dueNum > 0 ? 'rose' : 'emerald'} />
          </View>
        </View>

        {paidNum > 0 && paymentMode !== 'Credit' && (
          <PaymentAccountSelector
            financialAccounts={financialAccounts}
            paymentMode={paymentMode}
            accountId={paymentAccountId}
            onChangeAccountId={setPaymentAccountId}
          />
        )}

        {paidNum > 0 && paymentMode !== 'Cash' && paymentMode !== 'Credit' && (
          <LabeledInput label={t('UTR / Reference')} value={utr} onChangeText={setUtr} placeholder={t('Optional UTR')} />
        )}

        <LabeledInput label={t('Notes')} value={notes} onChangeText={setNotes} placeholder={t('Optional remarks')} />

        <AttachmentManager
          parentType="PURCHASE"
          parentId={isEditing ? getEntityId(editingPurchase) : ''}
          pending={pendingAttachments}
          onPendingChange={setPendingAttachments}
          onShowToast={onShowToast}
        />

        <View style={[styles.summaryBox, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
          <View style={styles.rowBetween}>
            <Text style={{ color: tokens.textMuted, fontSize: 12 }}>{t('Taxable / Input GST')}</Text>
            <Text style={{ color: tokens.text, fontSize: 12, fontWeight: '600' }}>
              ₹{formatIndianCurrency(breakdown.subTotal)} / ₹{formatIndianCurrency(breakdown.taxTotal)}
            </Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={{ color: tokens.text, fontSize: 15, fontWeight: '800' }}>{t('Net Total')}</Text>
            <Text style={{ color: tokens.text, fontSize: 16, fontWeight: '800' }}>
              ₹{formatIndianCurrency(breakdown.grandTotal)}
            </Text>
          </View>
        </View>

        <View style={styles.rowGap}>
          {!isEditing && (
            <ThemedButton
              title={t('Save Draft PO')}
              variant="secondary"
              loading={saving}
              onPress={() => handleSave(true)}
              style={{ flex: 1 }}
            />
          )}
          <ThemedButton
            title={isEditing ? t('Update Purchase') : t('Save Purchase')}
            icon="checkmark-circle-outline"
            loading={saving}
            onPress={() => handleSave(false)}
            style={{ flex: 1.5 }}
          />
        </View>
      </Card>

      {/* Supplier Picker Modal */}
      <Modal visible={supPickerOpen} animationType="slide" onRequestClose={() => setSupPickerOpen(false)}>
        <KeyboardModalOverlay style={{ flex: 1, backgroundColor: tokens.bg }}>
          <ModalHeader title={t('Select Supplier')} onClose={() => setSupPickerOpen(false)} />
          <View style={[{ padding: 14, gap: 10, flex: 1 }, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
            <LabeledInput value={supSearch} onChangeText={setSupSearch} placeholder={t('Search supplier...')} leftIcon="search" />
            <KeyboardAwareScrollView contentContainerStyle={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => {
                  setSupplierId('walk-in');
                  setSupplierName('Walk-in Supplier');
                  setSupplierPhone('');
                  setSupplierGstin('');
                  setSupPickerOpen(false);
                }}
                style={[styles.pickItem, { backgroundColor: tokens.card, borderColor: tokens.border }]}
              >
                <Text style={{ color: tokens.text, fontWeight: '700' }}>{t('Walk-in / Cash Supplier')}</Text>
              </TouchableOpacity>
              {filteredSuppliers.map((sup) => {
                const sid = sup.id || sup._id || '';
                return (
                  <TouchableOpacity
                    key={sid}
                    onPress={() => {
                      setSupplierId(sid);
                      setSupplierName(sup.name);
                      setSupplierPhone(sup.phone || '');
                      setSupplierGstin(sup.gstin || '');
                      setSupplierAddress(sup.address || '');
                      setSupPickerOpen(false);
                    }}
                    style={[styles.pickItem, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                  >
                    <Text style={{ color: tokens.text, fontWeight: '700' }}>{sup.name}</Text>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                      {sup.phone || t('No Phone')} • {t('Due ₹{{amount}}', { amount: formatIndianCurrency(sup.balance || 0) })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal visible={addSupOpen} animationType="slide" transparent onRequestClose={() => setAddSupOpen(false)}>
        <KeyboardModalOverlay style={styles.overlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Quick Add Supplier')} onClose={() => setAddSupOpen(false)} />
            <View style={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Supplier Name')} required value={newSupName} onChangeText={setNewSupName} />
              <LabeledInput label={t('Phone')} keyboardType="phone-pad" value={newSupPhone} onChangeText={setNewSupPhone} />
              <LabeledInput label={t('GSTIN')} autoCapitalize="characters" value={newSupGstin} onChangeText={setNewSupGstin} />
              <ThemedButton title={t('Save Supplier')} loading={savingSup} onPress={handleCreateSupplier} />
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Product Picker Modal */}
      <Modal visible={prodPickerOpen} animationType="slide" onRequestClose={() => setProdPickerOpen(false)}>
        <KeyboardModalOverlay style={{ flex: 1, backgroundColor: tokens.bg }}>
          <ModalHeader title={t('Add Product to Purchase')} onClose={() => setProdPickerOpen(false)} />
          <View style={[{ padding: 14, gap: 10, flex: 1 }, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
            <LabeledInput value={prodSearch} onChangeText={setProdSearch} placeholder={t('Search product...')} leftIcon="search" />
            <KeyboardAwareScrollView contentContainerStyle={{ gap: 8 }}>
              {filteredProducts.map((p) => {
                const pid = p.id || p._id || '';
                const pType = normalizeProductType(p.productType);
                const isTracked = isStockTrackedProduct(p);
                const cost = Number(p.costPrice) > 0 ? Number(p.costPrice) : Number(p.wholesalePrice) || 0;
                const activeVars = p.hasVariants && Array.isArray(p.variants)
                  ? p.variants.filter((v) => v.isActive !== false)
                  : [];
                if (activeVars.length > 0) {
                  return activeVars.map((v) => {
                    const vCost = Number(v.costPrice) > 0 ? Number(v.costPrice) : cost;
                    return (
                      <TouchableOpacity
                        key={`${pid}_${v.id}`}
                        onPress={() => addProductLine(p, v)}
                        style={[styles.pickItem, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                      >
                        <View style={[styles.rowBetween, { gap: 8 }]}>
                          {(p.photoUrl || p.photoUrls?.[0]) ? (
                            <Image
                              source={{ uri: p.photoUrl || p.photoUrls?.[0] }}
                              style={{ width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: tokens.border }}
                              resizeMode="cover"
                            />
                          ) : null}
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={{ color: tokens.text, fontWeight: '700' }}>
                              {p.name} ({v.title})
                            </Text>
                            {pType !== 'physical' ? (
                              <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                            ) : null}
                          </View>
                          <Text style={{ color: tokens.text, fontWeight: '700' }}>
                            {t('Cost ₹{{amount}}', { amount: formatIndianCurrency(vCost) })}
                          </Text>
                        </View>
                        <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                          {isTracked
                            ? t('Stock: {{stock}} {{unit}} • GST {{gst}}%', {
                                stock: v.stock ?? 0,
                                unit: t(p.unit || 'pcs'),
                                gst: p.gstRate || 0,
                              })
                            : t('No Stock Needed • GST {{gst}}%', {
                                gst: p.gstRate || 0,
                              })}
                        </Text>
                      </TouchableOpacity>
                    );
                  });
                }
                return (
                  <TouchableOpacity
                    key={pid}
                    onPress={() => addProductLine(p)}
                    style={[styles.pickItem, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                  >
                    <View style={[styles.rowBetween, { gap: 8 }]}>
                      {(p.photoUrl || p.photoUrls?.[0]) ? (
                        <Image
                          source={{ uri: p.photoUrl || p.photoUrls?.[0] }}
                          style={{ width: 34, height: 34, borderRadius: 8, borderWidth: 1, borderColor: tokens.border }}
                          resizeMode="cover"
                        />
                      ) : null}
                      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ color: tokens.text, fontWeight: '700' }}>{p.name}</Text>
                        {pType !== 'physical' ? (
                          <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                        ) : null}
                      </View>
                      <Text style={{ color: tokens.text, fontWeight: '700' }}>
                        {t('Cost ₹{{amount}}', { amount: formatIndianCurrency(cost) })}
                      </Text>
                    </View>
                    <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                      {isTracked
                        ? t('Stock: {{stock}} {{unit}} • GST {{gst}}%', {
                            stock: p.stock,
                            unit: t(p.unit || 'pcs'),
                            gst: p.gstRate || 0,
                          })
                        : t('No Stock Needed • GST {{gst}}%', {
                            gst: p.gstRate || 0,
                          })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <BarcodeScannerModal
        visible={scannerOpen}
        products={products}
        onClose={() => setScannerOpen(false)}
        onScanResult={handleBarcodeScanned}
      />
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 12, gap: 12, paddingBottom: 28 },
  heading: { fontSize: 16, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickerTitle: { fontSize: 13, fontWeight: '700' },
  pickerSub: { fontSize: 11 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 12, fontWeight: '600' },
  emptyText: { textAlign: 'center', paddingVertical: 16, fontSize: 12.5 },
  lineCard: { padding: 10, borderRadius: 10, borderWidth: 1, gap: 8 },
  unitBox: { padding: 8, borderRadius: 9, borderWidth: 1, gap: 8, marginTop: 4 },
  bulkArea: { borderWidth: 1, borderRadius: 8, padding: 8, fontSize: 12, minHeight: 68, textAlignVertical: 'top' },
  lineTitle: { fontSize: 13, fontWeight: '700' },
  label: { fontSize: 11.5, fontWeight: '600' },
  summaryBox: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 6 },
  pickItem: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 3 },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.48)' },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
});
