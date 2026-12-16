import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  FlatList,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  LuArrowRight,
  LuBarcode,
  LuBookOpen,
  LuChevronDown,
  LuChevronUp,
  LuCircleX,
  LuLayoutGrid,
  LuMinus,
  LuPlus,
  LuSearch,
  LuShoppingCart,
  LuUser,
} from 'react-icons/lu';
import { ReactIcon } from '../components/ReactIcon';
import {
  Customer,
  InventoryUnit,
  Invoice,
  InvoiceItem,
  KhataEntry,
  Product,
  ProductVariant,
  UnitSnapshot,
  UserRole,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import useDebouncedValue from '../utils/useDebouncedValue';
import {
  evaluateCustomerCreditLimit,
  isRegisteredCustomerId,
  sanitizeCustomerName,
} from '../utils/invoiceAutomation';
import CreditLimitApprovalModal, {
  CreditLimitModalEvaluation,
  CreditOverrideApprovalPayload,
} from '../components/CreditLimitApprovalModal';
import { getWebAutofillVars } from '../utils/webAutofill';
import { useResponsive } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { getVariantUnitCost } from '../utils/analytics';
import { formatUnitPrintLines, normalizeTrackingType } from '../utils/unitTracking';
import {
  getProductTypeShortLabel,
  isStockTrackedProduct,
  normalizeProductType,
} from '../utils/productTypes';
import { matchesMultiFilter, toggleMultiFilterValue } from '../utils/filterUtils';
import {
  formatDisplayDate,
  formatIndianCurrency,
  paginate,
  resolveColorHex,
} from '../utils/formatters';
import { openWhatsAppChat } from '../utils/whatsapp';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import SaleUnitPickerModal from '../components/SaleUnitPickerModal';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  PaginationBar,
  ThemedButton,
  VariantStockChips,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { SkeletonLedgerList } from '../components/Skeleton';

interface CartLine {
  cartKey: string;
  productId: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode: string;
  quantity: number;
  price: number;
  originalPrice: number;
  costPrice: number;
  gstRate: number;
  isTaxInclusive: boolean;
  maxStock: number;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  unitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
}

interface PosCatalogCardProps {
  item: Product;
  inCartQty: number;
  tokens: ReturnType<typeof useTheme>['tokens'];
  onPress: (product: Product) => void;
}

const PosCatalogCard = memo(function PosCatalogCard({
  item,
  inCartQty,
  tokens,
  onPress,
}: PosCatalogCardProps) {
  const { t } = useTranslation();
  const pType = normalizeProductType(item.productType);
  const isTracked = isStockTrackedProduct(item);
  const outOfStock = isTracked && (item.stock || 0) <= 0;

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      onPress={() => onPress(item)}
      style={[
        styles.prodCard,
        {
          backgroundColor: tokens.card,
          borderColor: inCartQty > 0 ? tokens.palette.accent : tokens.border,
        },
      ]}
    >
      <View style={styles.prodTopRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1, flexWrap: 'wrap' }}>
          <Badge
            label={t(item.category || 'Item')}
            tone={item.hasVariants ? 'purple' : 'neutral'}
          />
          {pType !== 'physical' ? (
            <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
          ) : null}
        </View>
        {inCartQty > 0 && (
          <View style={[styles.qtyBubble, { backgroundColor: tokens.palette.accent }]}>
            <Text style={[styles.qtyBubbleText, { color: tokens.palette.accentFg }]}>
              {inCartQty}
            </Text>
          </View>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {(item.photoUrl || item.photoUrls?.[0]) ? (
          <Image
            source={{ uri: item.photoUrl || item.photoUrls?.[0] }}
            style={{
              width: 38,
              height: 38,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: tokens.border,
            }}
            resizeMode="cover"
          />
        ) : null}
        <Text style={[styles.prodName, { color: tokens.text, flex: 1 }]} numberOfLines={2}>
          {item.name}
        </Text>
      </View>

      <View style={styles.prodPriceRow}>
        <Text style={[styles.prodPrice, { color: tokens.text }]}>
          ₹{Number(item.sellingPrice || 0).toFixed(0)}
        </Text>
        {Number(item.originalPrice) > Number(item.sellingPrice) && (
          <Text style={[styles.prodMrp, { color: tokens.textMuted }]}>
            ₹{Number(item.originalPrice).toFixed(0)}
          </Text>
        )}
      </View>

      <Text
        style={[
          styles.prodStock,
          {
            color: !isTracked
              ? tokens.palette.accent
              : outOfStock
              ? tokens.roseText
              : (item.stock || 0) <= (item.minStockAlert ?? 5)
              ? tokens.amberText
              : tokens.emeraldText,
          },
        ]}
      >
        {item.hasVariants
          ? isTracked
            ? t('{{variants}} variants • {{stock}} left', {
                variants: item.variants?.length || 0,
                stock: item.stock || 0,
              })
            : t('{{variants}} variants • No stock needed', {
                variants: item.variants?.length || 0,
              })
          : !isTracked
          ? t('No Stock Needed')
          : outOfStock
          ? t('Out of stock')
          : t('Stock: {{stock}}', { stock: item.stock || 0 })}
      </Text>
      {item.hasVariants ? (
        <VariantStockChips
          product={item}
          limit={3}
          onlyActive
          compact
          interactive={false}
          style={{ marginTop: 4 }}
        />
      ) : null}
    </TouchableOpacity>
  );
});

export interface POSScreenProps {
  products: Product[];
  customers: Customer[];
  userRole?: UserRole;
  editingSale?: Invoice | null;
  onClearEdit?: () => void;
  onOpenReceipt?: React.Dispatch<React.SetStateAction<Invoice | null>>;
  onInvoiceCreated: (
    invoice: Invoice,
    isEdit: boolean,
    soldItems: InvoiceItem[],
    newCustomer?: Customer
  ) => void;
  onRefreshProducts?: () => void;
  onRefreshCustomers?: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Udhaar', 'Partial'];

export default function POSScreen({
  products,
  customers,
  userRole,
  editingSale,
  onClearEdit,
  onOpenReceipt,
  onInvoiceCreated,
  onRefreshCustomers,
  onShowToast,
}: POSScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const isSplitPos = r.isTabletOrDesktop;
  const cartPaneWidth = r.isDesktop ? 390 : 320;
  const sidebarW = r.isTabletOrDesktop ? (r.isDesktop ? 254 : 68) : 0;
  const approxCatalogW = r.isTabletOrDesktop ? r.width - sidebarW - cartPaneWidth : r.width;
  const catalogCols = r.isTabletOrDesktop
    ? approxCatalogW >= 820
      ? 4
      : approxCatalogW >= 520
      ? 3
      : 2
    : r.isSmallPhone
    ? 1
    : 2;
  const [viewTab, setViewTab] = useState<'catalog' | 'cart'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [trackingFilters, setTrackingFilters] = useState<string[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Variant selector state
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);
  const [unitPickerCartKey, setUnitPickerCartKey] = useState('');

  // Cart & Customer state
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');

  // Quick Add Khata Customer Modal
  const [addCustModalOpen, setAddCustModalOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCreditLimit, setNewCustCreditLimit] = useState('');
  const [newCustOpeningBalance, setNewCustOpeningBalance] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [creditApprovalState, setCreditApprovalState] = useState<{
    evaluation: CreditLimitModalEvaluation;
    pending: {
      payload: Record<string, unknown>;
      isEdit: boolean;
      invId: string;
      endpoint: string;
      optimisticInvoice: Invoice & { _optimistic?: boolean };
      dueAmount: number;
      customerId: string;
    };
  } | null>(null);

  // In-POS Khata Passbook Modal
  const [customerListPage, setCustomerListPage] = useState(1);
  const [khataPassbookCust, setKhataPassbookCust] = useState<Customer | null>(null);
  const [khataHistory, setKhataHistory] = useState<KhataEntry[]>([]);
  const [loadingKhata, setLoadingKhata] = useState(false);
  const [khataPage, setKhataPage] = useState(1);
  const [deletingKhataEntry, setDeletingKhataEntry] = useState<KhataEntry | null>(null);
  const [deletingKhataBusy, setDeletingKhataBusy] = useState(false);

  // Bill extras & payment
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountInput, setDiscountInput] = useState('');
  const [shippingChargesInput, setShippingChargesInput] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [paymentTerm, setPaymentTerm] = useState('Immediate');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showBillDetails, setShowBillDetails] = useState(false);

  // Price edit modal for individual cart line
  const [editingLine, setEditingLine] = useState<CartLine | null>(null);
  const [linePriceDraft, setLinePriceDraft] = useState('');
  const [lineQtyDraft, setLineQtyDraft] = useState('');
  const [lineTaxIncDraft, setLineTaxIncDraft] = useState(true);

  // Load editing invoice when editingSale changes
  useEffect(() => {
    if (!editingSale) return;
    const mapped: CartLine[] = (editingSale.items || []).map((it, idx) => {
      const prodMatch = products.find((p) => String(p.id || p._id) === String(it.id));
      return {
        cartKey: `${it.id || idx}_${it.variantId || 'base'}`,
        productId: it.id || '',
        variantId: it.variantId || undefined,
        variantTitle: it.variantTitle || undefined,
        name: it.name,
        hsnCode: it.hsnCode || '',
        quantity: Number(it.quantity) || 1,
        price: Number(it.price) || 0,
        originalPrice: Number(it.originalPrice || it.price) || 0,
        costPrice: Number(it.costPrice) || 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: it.isTaxInclusive !== false,
        maxStock: 99999,
        trackingType: normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none'),
        unitIds: Array.isArray(it.unitIds) ? it.unitIds.map(String) : [],
        unitSnapshots: Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [],
      };
    });
    setCart(mapped);
    setSelectedCustomerId(
      isRegisteredCustomerId(editingSale.customer?.id)
        ? editingSale.customer!.id
        : ''
    );
    setDiscountType((editingSale.discountType as 'flat' | 'percent') || 'flat');
    setDiscountInput(editingSale.discountValue ? String(editingSale.discountValue) : '');
    setShippingChargesInput(
      editingSale.shippingCharges ? String(editingSale.shippingCharges) : ''
    );
    setPaymentMode(editingSale.paymentMode || 'Cash');
    setPaidAmountInput(
      editingSale.paymentMode === 'Partial' ? String(editingSale.paidAmount || 0) : ''
    );
    setPaymentTerm(editingSale.paymentTerm || 'Immediate');
    setNotes(editingSale.notes || '');
    setViewTab('cart');
  }, [editingSale]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category?.trim()) set.add(p.category.trim());
    });
    return ['All', ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!matchesMultiFilter(selectedCategories, (p.category || 'General').trim())) {
        return false;
      }
      if (inStockOnly && isStockTrackedProduct(p) && (Number(p.stock) || 0) <= 0) {
        return false;
      }
      if (trackingFilters.length > 0 && !matchesMultiFilter(trackingFilters, normalizeTrackingType(p.trackingType || 'none'))) {
        return false;
      }
      if (!q) return true;
      if (
        p.name?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q)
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
  }, [products, selectedCategories, inStockOnly, trackingFilters, debouncedSearchQuery]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const addProductToCart = (product: Product, variant?: ProductVariant, scannedUnit?: InventoryUnit | null) => {
    const cartKey = variant ? `${product.id}_${variant.id}` : product.id;
    const price = variant ? Number(variant.sellingPrice) : Number(product.sellingPrice);
    const origPrice = variant
      ? Number(variant.originalPrice || variant.sellingPrice)
      : Number(product.originalPrice || product.sellingPrice);
    const baseCostPrice = getVariantUnitCost(variant, product);
    const availStock = variant ? Number(variant.stock || 0) : Number(product.stock || 0);
    const isTrackedQty =
      isStockTrackedProduct(product) && (variant ? variant.trackQuantity !== false : true);
    const tType = normalizeTrackingType(product.trackingType);
    const isUnitTracked = tType !== 'none';

    if (isTrackedQty && availStock <= 0 && !editingSale && !scannedUnit) {
      onShowToast(
        'error',
        t('{{name}} is out of stock.', {
          name: `${product.name}${variant ? ` (${variant.title})` : ''}`,
        })
      );
      return;
    }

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

    let dupScan = false;
    setCart((prev) => {
      const existing = prev.find((l) => l.cartKey === cartKey);
      if (existing) {
        if (scannedId) {
          const prevIds = Array.isArray(existing.unitIds) ? existing.unitIds : [];
          if (prevIds.includes(scannedId)) {
            dupScan = true;
            return prev;
          }
          const nextIds = [...prevIds, scannedId];
          const nextSnaps = [...(Array.isArray(existing.unitSnapshots) ? existing.unitSnapshots : []), scannedSnap!];
          const avgCost = Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100;
          return prev.map((l) =>
            l.cartKey === cartKey
              ? {
                  ...l,
                  trackingType: tType,
                  unitIds: nextIds,
                  unitSnapshots: nextSnaps,
                  quantity: nextIds.length,
                  costPrice: avgCost > 0 ? avgCost : l.costPrice,
                }
              : l
          );
        }
        if (isTrackedQty && existing.quantity + 1 > availStock && !editingSale) {
          onShowToast('error', t('Only {{count}} units left in stock.', { count: availStock }));
          return prev;
        }
        return prev.map((l) =>
          l.cartKey === cartKey ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      const initCost = scannedSnap && (scannedSnap.costPrice || 0) > 0 ? Number(scannedSnap.costPrice) : baseCostPrice;
      return [
        ...prev,
        {
          cartKey,
          productId: product.id,
          variantId: variant?.id,
          variantTitle: variant?.title,
          name: variant ? `${product.name} (${variant.title})` : product.name,
          hsnCode: product.hsnCode || '',
          quantity: 1,
          price: price || 0,
          originalPrice: origPrice || price || 0,
          costPrice: initCost,
          gstRate: Number(product.gstRate) || 0,
          isTaxInclusive: product.isTaxInclusive !== false && product.taxType !== 'exclusive',
          maxStock: isTrackedQty && !editingSale ? availStock : 99999,
          trackingType: tType,
          unitIds: scannedId ? [scannedId] : [],
          unitSnapshots: scannedSnap ? [scannedSnap] : [],
        },
      ];
    });

    if (dupScan) {
      onShowToast('error', t('Unit {{code}} is already in the cart.', { code: scannedUnit?.serialNumber || '' }));
    } else if (isUnitTracked && !scannedUnit) {
      setUnitPickerCartKey(cartKey);
    }

    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const { variantCodeMap, productCodeMap } = useMemo(() => {
    const vMap = new Map<string, { product: Product; variant: ProductVariant }>();
    const pMap = new Map<string, Product>();
    for (const prod of products) {
      if (prod.barcode) pMap.set(prod.barcode.toLowerCase(), prod);
      if (prod.sku) pMap.set(prod.sku.toLowerCase(), prod);
      if (prod.hasVariants && prod.variants?.length) {
        for (const v of prod.variants) {
          if (v.isActive === false) continue;
          if (v.barcode) vMap.set(v.barcode.toLowerCase(), { product: prod, variant: v });
          if (v.sku) vMap.set(v.sku.toLowerCase(), { product: prod, variant: v });
        }
      }
    }
    return { variantCodeMap: vMap, productCodeMap: pMap };
  }, [products]);

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.productId, (map.get(line.productId) || 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const handleProductPress = (product: Product) => {
    if (product.hasVariants && product.variants && product.variants.length > 0) {
      const activeVars = product.variants.filter((v) => v.isActive !== false);
      if (activeVars.length === 0) {
        onShowToast('error', t('All variants of this product are disabled.'));
        return;
      }
      setVariantModalProduct(product);
    } else {
      addProductToCart(product);
    }
  };

  const handleProductPressRef = useRef(handleProductPress);
  handleProductPressRef.current = handleProductPress;
  const onCatalogCardPress = useCallback((product: Product) => {
    handleProductPressRef.current(product);
  }, []);

  const handleBarcodeLookup = async (code: string) => {
    const rawCode = code.trim();
    const clean = rawCode.toLowerCase();
    const variantMatch = variantCodeMap.get(clean);
    if (variantMatch) {
      addProductToCart(variantMatch.product, variantMatch.variant);
      onShowToast(
        'success',
        t('Added {{name}} ({{variant}})', {
          name: variantMatch.product.name,
          variant: variantMatch.variant.title,
        })
      );
      return;
    }
    const prodMatch = productCodeMap.get(clean);
    if (prodMatch) {
      handleProductPress(prodMatch);
      onShowToast('success', t('Found {{name}}', { name: prodMatch.name }));
      return;
    }
    try {
      const { res, data } = await apiFetch<{ success?: boolean; units?: InventoryUnit[] }>(
        `/api/inventory-units?search=${encodeURIComponent(rawCode)}&status=in_stock&limit=10`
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
            const matchedVar = prod.variants?.find((v) => String(v.id) === String(unit.variantId || ''));
            addProductToCart(prod, matchedVar, unit);
            onShowToast('success', t('Added {{name}} ({{serial}})', { name: prod.name, serial: unit.serialNumber }));
            return;
          }
        }
      }
    } catch {
      // Fall through to error toast
    }
    onShowToast('error', t('No product or in-stock IMEI/Serial found matching "{{code}}".', { code }));
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.cartKey !== cartKey) return line;
          const nextQty = line.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > line.maxStock) {
            onShowToast('error', t('Max available stock is {{stock}}.', { stock: line.maxStock }));
            return line;
          }
          return { ...line, quantity: nextQty };
        })
        .filter(Boolean) as CartLine[]
    );
  };

  const openLineEdit = (line: CartLine) => {
    setEditingLine(line);
    setLinePriceDraft(String(line.price));
    setLineQtyDraft(String(line.quantity));
    setLineTaxIncDraft(line.isTaxInclusive !== false);
  };

  const toggleLineTaxInclusive = (cartKey: string) => {
    setCart((prev) =>
      prev.map((l) =>
        l.cartKey === cartKey ? { ...l, isTaxInclusive: !l.isTaxInclusive } : l
      )
    );
  };

  const saveLineEdit = () => {
    if (!editingLine) return;
    const nextPrice = Math.max(0, Number(linePriceDraft) || 0);
    const nextQty = Math.max(0.01, Number(lineQtyDraft) || 1);
    if (nextQty > editingLine.maxStock) {
      onShowToast('error', t('Max stock is {{stock}}', { stock: editingLine.maxStock }));
      return;
    }
    setCart((prev) =>
      prev.map((l) =>
        l.cartKey === editingLine.cartKey
          ? { ...l, price: nextPrice, quantity: nextQty, isTaxInclusive: lineTaxIncDraft }
          : l
      )
    );
    setEditingLine(null);
  };

  const openPosPassbook = async (cust: Customer) => {
    const custId = cust.id || cust._id;
    setKhataPassbookCust(cust);
    setKhataPage(1);
    setKhataHistory([]);
    if (!custId) return;
    setLoadingKhata(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        customer?: Customer;
        history?: KhataEntry[];
        entries?: KhataEntry[];
      }>(`/api/customers/${custId}/khata`, 'history', { silent: true });
      if (res.ok) {
        if (data.customer) setKhataPassbookCust(data.customer);
        const list = Array.isArray(data.history)
          ? data.history
          : Array.isArray(data.entries)
          ? data.entries
          : [];
        setKhataHistory(list);
      }
    } finally {
      setLoadingKhata(false);
    }
  };

  const handleDeletePosKhataEntry = async () => {
    if (!khataPassbookCust || !deletingKhataEntry) return;
    const custId = khataPassbookCust.id || khataPassbookCust._id;
    const entryId = deletingKhataEntry.id || deletingKhataEntry._id;
    setDeletingKhataBusy(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        customer?: Customer;
        history?: KhataEntry[];
        entries?: KhataEntry[];
        message?: string;
      }>(`/api/customers/${custId}/khata/${entryId}`, { method: 'DELETE' });
      if (!res.ok || !data.success) {
        setDeletingKhataEntry(null);
        onShowToast('error', data?.message || t('Could not delete entry.'));
        return;
      }
      setDeletingKhataEntry(null);
      if (data.customer) setKhataPassbookCust(data.customer);
      const list = Array.isArray(data.history)
        ? data.history
        : Array.isArray(data.entries)
        ? data.entries
        : khataHistory.filter((it) => (it.id || it._id) !== entryId);
      setKhataHistory(list);
      await onRefreshCustomers?.();
      onShowToast('success', t('Passbook entry deleted & balance recalculated.'));
    } catch (err) {
      setDeletingKhataEntry(null);
      onShowToast('error', (err as Error)?.message || t('Failed to delete passbook entry.'));
    } finally {
      setDeletingKhataBusy(false);
    }
  };

  // Totals math
  const summary = useMemo(() => {
    let itemsGross = 0;
    let totalTaxable = 0;
    let totalTax = 0;

    const computedItems: InvoiceItem[] = cart.map((line) => {
      const rate = Number(line.price) || 0;
      const qty = Number(line.quantity) || 1;
      const lineGross = rate * qty;
      const gst = Number(line.gstRate) || 0;

      let taxable = lineGross;
      let tax = 0;
      let lineTotal = lineGross;

      if (gst > 0) {
        if (line.isTaxInclusive) {
          taxable = lineGross / (1 + gst / 100);
          tax = lineGross - taxable;
          lineTotal = lineGross;
        } else {
          taxable = lineGross;
          tax = (lineGross * gst) / 100;
          lineTotal = lineGross + tax;
        }
      }

      itemsGross += lineGross;
      totalTaxable += taxable;
      totalTax += tax;

      return {
        id: line.productId,
        variantId: line.variantId,
        variantTitle: line.variantTitle,
        name: line.name,
        hsnCode: line.hsnCode,
        quantity: qty,
        price: rate,
        originalPrice: line.originalPrice,
        costPrice: line.costPrice,
        gstRate: gst,
        isTaxInclusive: line.isTaxInclusive,
        taxAmount: Math.round(tax * 100) / 100,
        total: Math.round(lineGross * 100) / 100,
        trackingType: line.trackingType || 'none',
        unitIds: Array.isArray(line.unitIds) ? line.unitIds : [],
        unitSnapshots: Array.isArray(line.unitSnapshots) ? line.unitSnapshots : [],
      };
    });

    const grossWithExclusiveTax = computedItems.reduce((acc, it, i) => {
      const line = cart[i];
      return acc + (line.isTaxInclusive ? it.total : it.total + (it.taxAmount || 0));
    }, 0);

    const discVal = Math.max(0, Number(discountInput) || 0);
    const discountAmount =
      discountType === 'percent' ? (grossWithExclusiveTax * discVal) / 100 : discVal;
    const mrpSubTotal = cart.reduce((sum, l) => {
      const orig = Number(l.originalPrice) > Number(l.price) ? Number(l.originalPrice) : Number(l.price);
      return sum + orig * l.quantity;
    }, 0);
    const itemDiscounts = Math.max(0, mrpSubTotal - itemsGross);
    const shipping = Math.max(0, Number(shippingChargesInput) || 0);
    const grandTotal = Math.max(
      0,
      Math.round((grossWithExclusiveTax - discountAmount + shipping) * 100) / 100
    );

    const halfTax = Math.round((totalTax / 2) * 100) / 100;
    return {
      computedItems,
      mrpSubTotal: Math.round(mrpSubTotal * 100) / 100,
      itemDiscounts: Math.round(itemDiscounts * 100) / 100,
      totalSavings: Math.round((itemDiscounts + discountAmount) * 100) / 100,
      subTotal: Math.round(totalTaxable * 100) / 100,
      taxTotal: Math.round(totalTax * 100) / 100,
      cgst: halfTax,
      sgst: halfTax,
      igst: 0,
      discountAmount: Math.round(discountAmount * 100) / 100,
      shipping,
      grandTotal,
      totalQty: cart.reduce((s, l) => s + l.quantity, 0),
    };
  }, [cart, discountType, discountInput, shippingChargesInput]);

  const paidAndDue = useMemo(() => {
    if (paymentMode === 'Udhaar') {
      return { paid: 0, due: summary.grandTotal };
    }
    if (paymentMode === 'Partial') {
      const p = Math.min(summary.grandTotal, Math.max(0, Number(paidAmountInput) || 0));
      return { paid: p, due: Math.max(0, Math.round((summary.grandTotal - p) * 100) / 100) };
    }
    return { paid: summary.grandTotal, due: 0 };
  }, [paymentMode, paidAmountInput, summary.grandTotal]);

  const handleCreateQuickCustomer = async () => {
    const cleanName = newCustName.trim();
    const cleanPhone = newCustPhone.trim();
    if (!cleanName || !cleanPhone) {
      onShowToast('error', t('Customer name & phone number are required.'));
      return;
    }

    const tempId = createOptimisticId('cust');
    const cleanAddr = newCustAddress.trim();
    const opening = Number(newCustOpeningBalance) || 0;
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

    const prevCustId = selectedCustomerId;
    setSelectedCustomerId(tempId);
    setAddCustModalOpen(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustCreditLimit('');
    setNewCustOpeningBalance('');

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
          setSelectedCustomerId((prev) => (prev === tempId ? getEntityId(data.customer) : prev));
        }
      },
      onRollback: () => {
        setSelectedCustomerId((prev) => (prev === tempId ? prevCustId : prev));
      },
    });
  };

  const resetPOS = () => {
    setCart([]);
    setSelectedCustomerId('');
    setDiscountInput('');
    setShippingChargesInput('');
    setPaymentMode('Cash');
    setPaidAmountInput('');
    setPaymentTerm('Immediate');
    setNotes('');
    setViewTab('catalog');
    onClearEdit?.();
  };

  const submitCheckoutWithCheck = async ({
    payload,
    isEdit,
    invId,
    endpoint,
    optimisticInvoice,
    dueAmount,
    customerId,
  }: {
    payload: Record<string, unknown>;
    isEdit: boolean;
    invId: string;
    endpoint: string;
    optimisticInvoice: Invoice & { _optimistic?: boolean };
    dueAmount: number;
    customerId: string;
  }) => {
    const usesCreditCheck = dueAmount > 0 && isRegisteredCustomerId(customerId);
    if (usesCreditCheck) {
      setSubmitting(true);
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
          body: JSON.stringify(payload),
        });
        if (res.status === 409 && data?.code === 'CREDIT_LIMIT_EXCEEDED') {
          setCreditApprovalState({
            evaluation: {
              customerId: data.customerId || customerId,
              customerName: data.customerName || selectedCustomer?.name || '',
              creditLimit: Number(data.creditLimit) || 0,
              previousCredit: Number(data.previousCredit) || 0,
              newDueAmount: Number(data.newDueAmount) || dueAmount,
              projectedCredit: Number(data.projectedCredit) || 0,
              exceededBy: Number(data.exceededBy) || 0,
            },
            pending: { payload, isEdit, invId, endpoint, optimisticInvoice, dueAmount, customerId },
          });
          return;
        }
        if (!res.ok || !data?.success) {
          onShowToast('error', data?.message || t('Checkout failed.'));
          return;
        }
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        const savedInvoice = data.invoice || optimisticInvoice;
        resetPOS();
        onInvoiceCreated(savedInvoice, isEdit, summary.computedItems);
        onOpenReceipt?.(savedInvoice);
        await onRefreshCustomers?.();
      } catch (err) {
        onShowToast('error', (err as Error)?.message || t('Checkout failed.'));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }

    resetPOS();
    onOpenReceipt?.(optimisticInvoice);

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
            items: summary.computedItems,
            direction: -1,
          },
        ];

    runOptimisticDomain({
      actions,
      scope: ['invoices', 'products', 'customers'],
      errorMessage: t('Checkout failed.'),
      request: () =>
        apiFetch<{ success?: boolean; invoice?: Invoice; message?: string }>(endpoint, {
          method: isEdit ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(payload),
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

  const handleCheckout = async () => {
    if (cart.length === 0) {
      onShowToast('error', t('Add at least one item to the cart.'));
      return;
    }
    if ((paymentMode === 'Udhaar' || paidAndDue.due > 0) && !selectedCustomer) {
      onShowToast('error', t('Select or add a Khata customer for Udhaar / Partial credit bills.'));
      return;
    }

    const missingUnitLine = cart.find((l) => {
      const tType = normalizeTrackingType(l.trackingType || 'none');
      if (tType === 'none') return false;
      return (Array.isArray(l.unitIds) ? l.unitIds.length : 0) !== Number(l.quantity || 0);
    });
    if (missingUnitLine) {
      const label = missingUnitLine.trackingType === 'imei'
        ? t('IMEI')
        : (missingUnitLine.trackingType === 'dual_serial' ? t('AC unit serial') : t('Serial number'));
      onShowToast(
        'error',
        t('Select {{qty}} {{label}}(s) for "{{name}}".', {
          qty: missingUnitLine.quantity,
          label,
          name: missingUnitLine.name,
        })
      );
      setUnitPickerCartKey(missingUnitLine.cartKey);
      return;
    }

    const payload = {
      customer: selectedCustomer
        ? {
            id: selectedCustomer.id,
            name: selectedCustomer.name,
            phone: selectedCustomer.phone,
            address: selectedCustomer.address || '',
          }
        : { id: '', name: '', phone: '' },
      items: summary.computedItems,
      subTotal: summary.subTotal,
      taxTotal: summary.taxTotal,
      cgst: summary.cgst,
      sgst: summary.sgst,
      igst: 0,
      discountType,
      discountValue: Number(discountInput) || 0,
      discount: summary.discountAmount,
      shippingCharges: summary.shipping,
      paymentTerm,
      grandTotal: summary.grandTotal,
      paymentMode,
      paidAmount: paidAndDue.paid,
      dueAmount: paidAndDue.due,
      notes: notes.trim(),
      source: 'POS',
    };

    const isEdit = Boolean(editingSale?.id);
    const invId = isEdit ? String(editingSale!.id) : createOptimisticId('inv');
    const endpoint = isEdit ? `/api/invoices/${invId}` : '/api/invoices';
    const optimisticInvoice: Invoice & { _optimistic?: boolean } = {
      ...(editingSale || {}),
      ...payload,
      id: invId,
      _id: invId,
      invoiceNumber: editingSale?.invoiceNumber || 'PENDING',
      date: editingSale?.date || new Date().toISOString(),
      _optimistic: true,
    };

    if (paidAndDue.due > 0 && selectedCustomer) {
      const sameCustomerEdit =
        isEdit &&
        isRegisteredCustomerId(editingSale?.customer?.id) &&
        String(editingSale!.customer.id) === String(selectedCustomer.id);
      const priorDue = sameCustomerEdit &&
        ((editingSale?.dueAmount || 0) > 0 || editingSale?.paymentMode === 'Udhaar' || editingSale?.paymentMode === 'Credit')
        ? Number(editingSale?.dueAmount ?? editingSale?.grandTotal) || 0
        : 0;
      const evaluation = evaluateCustomerCreditLimit({
        customer: selectedCustomer,
        newDueAmount: paidAndDue.due,
        previousInvoiceDueAmount: priorDue,
      });
      if (evaluation.exceeded) {
        setCreditApprovalState({
          evaluation: {
            customerId: selectedCustomer.id,
            customerName: selectedCustomer.name,
            ...evaluation,
          },
          pending: {
            payload,
            isEdit,
            invId,
            endpoint,
            optimisticInvoice,
            dueAmount: paidAndDue.due,
            customerId: selectedCustomer.id,
          },
        });
        return;
      }
    }

    await submitCheckoutWithCheck({
      payload,
      isEdit,
      invId,
      endpoint,
      optimisticInvoice,
      dueAmount: paidAndDue.due,
      customerId: selectedCustomer?.id || '',
    });
  };

  return (
    <View style={styles.root}>
      {/* Editing Banner */}
      {editingSale && (
        <View
          style={[
            styles.editBanner,
            { backgroundColor: tokens.amberBg, borderBottomColor: tokens.amberBorder },
          ]}
        >
          <Text style={[styles.editBannerText, { color: tokens.amberText }]}>
            {t('Editing {{invoice}}', { invoice: editingSale.invoiceNumber })}
          </Text>
          <TouchableOpacity onPress={resetPOS}>
            <Text style={[styles.editCancelText, { color: tokens.roseText }]}>{t('Cancel Edit')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Top Mode Segmented Control (Mobile only) */}
      {!isSplitPos && (
      <View
        style={[
          styles.modeBar,
          { backgroundColor: tokens.card, borderBottomColor: tokens.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => setViewTab('catalog')}
          style={[
            styles.modeBtn,
            viewTab === 'catalog' && { backgroundColor: tokens.palette.accent },
          ]}
        >
          <ReactIcon
            icon={LuLayoutGrid}
            size={15}
            color={viewTab === 'catalog' ? tokens.palette.accentFg : tokens.textSecondary}
          />
          <Text
            style={[
              styles.modeBtnText,
              {
                color: viewTab === 'catalog' ? tokens.palette.accentFg : tokens.textSecondary,
              },
            ]}
          >
            {t('Catalog ({{count}})', { count: filteredProducts.length })}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setViewTab('cart')}
          style={[
            styles.modeBtn,
            viewTab === 'cart' && { backgroundColor: tokens.palette.accent },
          ]}
        >
          <ReactIcon
            icon={LuShoppingCart}
            size={15}
            color={viewTab === 'cart' ? tokens.palette.accentFg : tokens.textSecondary}
          />
          <Text
            style={[
              styles.modeBtnText,
              {
                color: viewTab === 'cart' ? tokens.palette.accentFg : tokens.textSecondary,
              },
            ]}
          >
            {t('Bill Cart ({{qty}}) • ₹{{total}}', {
              qty: summary.totalQty,
              total: summary.grandTotal.toFixed(0),
            })}
          </Text>
        </TouchableOpacity>
      </View>
      )}

      <View style={isSplitPos ? styles.splitShell : { flex: 1 }}>
      {(isSplitPos || viewTab === 'catalog') && (
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* Search + Scan */}
          <View style={[styles.searchRow, { paddingHorizontal: r.paddingX }]}>
            <View
              style={[
                styles.searchBox,
                { backgroundColor: tokens.card, borderColor: tokens.borderStrong },
              ]}
            >
              <ReactIcon icon={LuSearch} size={16} color={tokens.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={() => {
                  const q = searchQuery.trim();
                  if (q) {
                    const exact = products.find(
                      (p) =>
                        p.barcode?.toLowerCase() === q.toLowerCase() ||
                        p.sku?.toLowerCase() === q.toLowerCase()
                    );
                    if (exact) {
                      handleProductPress(exact);
                      setSearchQuery('');
                    }
                  }
                }}
                placeholder={t('Search item, barcode or SKU...')}
                placeholderTextColor={tokens.textMuted}
                style={[
                  styles.searchInput,
                  { color: tokens.text },
                  getWebAutofillVars(tokens.card, tokens.text),
                ]}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <ReactIcon icon={LuCircleX} size={16} color={tokens.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={() => setScannerOpen(true)}
              style={[styles.scanBtn, { backgroundColor: tokens.palette.accent }]}
            >
              <ReactIcon icon={LuBarcode} size={20} color={tokens.palette.accentFg} />
            </TouchableOpacity>
          </View>

          {/* Categories & Stock/Tracking Filters */}
          <View style={{ paddingHorizontal: r.paddingX, paddingBottom: 6, gap: 6 }}>
            <HorizontalChips
              multiple
              allId="All"
              options={categories.map((c) => ({ id: c, label: c === 'All' ? t('All') : c }))}
              selectedValues={selectedCategories}
              onSelectValues={setSelectedCategories}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <TouchableOpacity
                onPress={() => setInStockOnly((v) => !v)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  borderWidth: 1,
                  backgroundColor: inStockOnly ? tokens.emeraldBg : tokens.card,
                  borderColor: inStockOnly ? tokens.emeraldBorder : tokens.border,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: inStockOnly ? tokens.emeraldText : tokens.textSecondary }}>
                  {t('In Stock Only')}
                </Text>
              </TouchableOpacity>
              {[
                { id: 'none', label: t('Standard') },
                { id: 'imei', label: t('Mobile IMEI') },
                { id: 'dual_serial', label: t('AC Dual Serial') },
                { id: 'serial', label: t('TV / Serial') },
              ].map((tf) => {
                const active = trackingFilters.includes(tf.id);
                return (
                  <TouchableOpacity
                    key={tf.id}
                    onPress={() => setTrackingFilters((prev) => toggleMultiFilterValue(prev, tf.id))}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                      borderWidth: 1,
                      backgroundColor: active ? tokens.palette.accent : tokens.card,
                      borderColor: active ? tokens.palette.accent : tokens.border,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: active ? tokens.palette.accentFg : tokens.textSecondary }}>
                      {tf.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Catalog Grid */}
          <FlatList
            key={`pos-grid-${catalogCols}`}
            data={filteredProducts}
            keyExtractor={(item) => item.id}
            numColumns={catalogCols}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            removeClippedSubviews={Platform.OS !== 'web'}
            initialNumToRender={12}
            maxToRenderPerBatch={12}
            windowSize={7}
            contentContainerStyle={[
              styles.gridContent,
              {
                paddingHorizontal: r.paddingX,
                paddingBottom: !isSplitPos && cart.length > 0 ? 90 : 24,
              },
            ]}
            columnWrapperStyle={catalogCols > 1 ? { gap: 8 } : undefined}
            ListEmptyComponent={
              <EmptyState
                icon="cube-outline"
                title={t('No matching products')}
                subtitle={t('Try clearing your search or category filter')}
              />
            }
            renderItem={({ item }) => (
              <PosCatalogCard
                item={item}
                inCartQty={cartQtyByProductId.get(item.id) || 0}
                tokens={tokens}
                onPress={onCatalogCardPress}
              />
            )}
            showsVerticalScrollIndicator={false}
          />

          {/* Sticky Bottom Checkout Strip (Mobile only) */}
          {!isSplitPos && cart.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setViewTab('cart')}
              style={[styles.stickyStrip, { backgroundColor: tokens.palette.accent }]}
            >
              <View>
                <Text style={[styles.stickyCount, { color: tokens.palette.accentFg }]}>
                  {summary.totalQty === 1
                    ? t('{{count}} item in bill', { count: summary.totalQty })
                    : t('{{count}} items in bill', { count: summary.totalQty })}
                </Text>
                <Text style={[styles.stickyTotal, { color: tokens.palette.accentFg }]}>
                  ₹{formatIndianCurrency(summary.grandTotal)}
                </Text>
              </View>
              <View style={styles.stickyRight}>
                <Text style={[styles.stickyAction, { color: tokens.palette.accentFg }]}>
                  {t('Review & Pay')}
                </Text>
                <ReactIcon icon={LuArrowRight} size={18} color={tokens.palette.accentFg} />
              </View>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(isSplitPos || viewTab === 'cart') && (
        <View
          style={
            isSplitPos
              ? [
                  styles.splitCartPane,
                  {
                    width: cartPaneWidth,
                    borderLeftColor: tokens.border,
                    backgroundColor: tokens.bg,
                  },
                ]
              : { flex: 1 }
          }
        >
        <KeyboardAwareScrollView
          contentContainerStyle={[
            styles.cartScroll,
            isSplitPos && { paddingHorizontal: 12, paddingBottom: 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Customer Selection */}
          <Card style={{ gap: 10 }}>
            <View style={styles.rowBetween}>
              <Text style={[styles.cardHeading, { color: tokens.text }]}>{t('Customer')}</Text>
              <TouchableOpacity onPress={() => setAddCustModalOpen(true)}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.palette.accent }}>
                  {t('+ New Customer')}
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={() => setCustomerPickerOpen(true)}
              style={[
                styles.customerBox,
                { backgroundColor: tokens.inputBg, borderColor: tokens.borderStrong },
              ]}
            >
              <ReactIcon icon={LuUser} size={17} color={tokens.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.custName, { color: tokens.text }]}>
                  {selectedCustomer ? selectedCustomer.name : t('Select Customer')}
                </Text>
                <Text style={[styles.custSub, { color: tokens.textMuted }]}>
                  {selectedCustomer
                    ? `${t('{{phone}} • Khata Balance: ₹{{amount}}', {
                        phone: selectedCustomer.phone,
                        amount: Number(selectedCustomer.balance || 0).toFixed(2),
                      })}${
                        Number(selectedCustomer.creditLimit) > 0
                          ? ` • ${t('Limit')}: ₹${Number(selectedCustomer.creditLimit).toFixed(0)}`
                          : ''
                      }`
                    : t('Tap to select a registered Khata customer')}
                </Text>
              </View>
              <ReactIcon icon={LuChevronDown} size={16} color={tokens.textMuted} />
            </TouchableOpacity>
            {selectedCustomer && (
              <View style={styles.rowBetween}>
                <TouchableOpacity
                  onPress={() => openPosPassbook(selectedCustomer)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                >
                  <ReactIcon icon={LuBookOpen} size={14} color={tokens.palette.accent} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.palette.accent }}>
                    {t('View Ledger Entries')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSelectedCustomerId('')}>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>{t('Clear')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </Card>

          {/* Cart Items */}
          <Card style={{ gap: 8 }}>
            <View style={styles.rowBetween}>
              <Text style={[styles.cardHeading, { color: tokens.text }]}>
                {t('Cart Items ({{count}})', { count: cart.length })}
              </Text>
              {cart.length > 0 && (
                <TouchableOpacity onPress={resetPOS}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.roseText }}>
                    {t('Clear Cart')}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {cart.length === 0 ? (
              <EmptyState
                icon="cart-outline"
                title={t('Your POS cart is empty')}
                subtitle={t('Tap Catalog above or scan a barcode to add items')}
              />
            ) : (
              cart.map((line) => (
                <View
                  key={line.cartKey}
                  style={[styles.cartRow, { borderTopColor: tokens.border }]}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <TouchableOpacity onPress={() => openLineEdit(line)}>
                      <Text style={[styles.cartItemName, { color: tokens.text }]} numberOfLines={2}>
                        {line.name}
                      </Text>
                      <Text style={[styles.cartItemSub, { color: tokens.textMuted }]}>
                        {t('₹{{price}} × {{qty}} • Tap price/qty', {
                          price: line.price.toFixed(2),
                          qty: line.quantity,
                        })}
                      </Text>
                    </TouchableOpacity>
                    {line.gstRate > 0 && (
                      <TouchableOpacity
                        onPress={() => toggleLineTaxInclusive(line.cartKey)}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        <Badge
                          label={t('{{rate}}% GST ({{mode}}) ⇄', {
                            rate: line.gstRate,
                            mode: line.isTaxInclusive ? t('Inc') : t('Exc'),
                          })}
                          tone={line.isTaxInclusive ? 'purple' : 'blue'}
                        />
                      </TouchableOpacity>
                    )}
                    {line.trackingType && line.trackingType !== 'none' && (
                      <View style={{ gap: 2 }}>
                        <TouchableOpacity
                          onPress={() => setUnitPickerCartKey(line.cartKey)}
                          style={{ alignSelf: 'flex-start' }}
                        >
                          <Badge
                            label={
                              line.trackingType === 'imei'
                                ? t('Select IMEI ({{selected}}/{{qty}})', {
                                    selected: line.unitIds?.length || 0,
                                    qty: line.quantity,
                                  })
                                : (line.trackingType === 'dual_serial'
                                    ? t('Select AC Units ({{selected}}/{{qty}})', {
                                        selected: line.unitIds?.length || 0,
                                        qty: line.quantity,
                                      })
                                    : t('Select Serial ({{selected}}/{{qty}})', {
                                        selected: line.unitIds?.length || 0,
                                        qty: line.quantity,
                                      }))
                            }
                            tone={(line.unitIds?.length || 0) === line.quantity ? 'emerald' : 'amber'}
                          />
                        </TouchableOpacity>
                        {line.unitSnapshots && line.unitSnapshots.length > 0 ? (
                          <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                            {formatUnitPrintLines(line.unitSnapshots, line.trackingType)}
                          </Text>
                        ) : null}
                      </View>
                    )}
                  </View>

                  <View style={styles.stepper}>
                    <TouchableOpacity
                      onPress={() => updateCartQty(line.cartKey, -1)}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                      ]}
                    >
                      <ReactIcon icon={LuMinus} size={14} color={tokens.text} />
                    </TouchableOpacity>
                    <Text style={[styles.stepQty, { color: tokens.text }]}>{line.quantity}</Text>
                    <TouchableOpacity
                      onPress={() => updateCartQty(line.cartKey, 1)}
                      style={[
                        styles.stepBtn,
                        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                      ]}
                    >
                      <ReactIcon icon={LuPlus} size={14} color={tokens.text} />
                    </TouchableOpacity>
                  </View>

                  <Text style={[styles.lineAmt, { color: tokens.text }]}>
                    ₹{(line.price * line.quantity).toFixed(0)}
                  </Text>
                </View>
              ))
            )}
          </Card>

          {/* Discount & Shipping */}
          <Card style={{ gap: 10 }}>
            <Text style={[styles.cardHeading, { color: tokens.text }]}>
              {t('Discount & Extras')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label={
                    discountType === 'percent' ? t('Bill Discount (%)') : t('Bill Discount (₹)')
                  }
                  keyboardType="numeric"
                  value={discountInput}
                  onChangeText={setDiscountInput}
                  placeholder="0"
                />
              </View>
              <TouchableOpacity
                onPress={() =>
                  setDiscountType((d) => (d === 'flat' ? 'percent' : 'flat'))
                }
                style={[
                  styles.discToggle,
                  { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong },
                ]}
              >
                <Text style={{ fontWeight: '700', color: tokens.palette.accent }}>
                  {discountType === 'flat' ? t('₹ Flat') : t('% Pct')}
                </Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label={t('Shipping (₹)')}
                  keyboardType="numeric"
                  value={shippingChargesInput}
                  onChangeText={setShippingChargesInput}
                  placeholder="0"
                />
              </View>
            </View>
            <LabeledInput
              label={t('Invoice Notes (Optional)')}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('Delivery info or custom bill remark')}
            />
          </Card>

          {/* Payment & Totals */}
          <Card style={{ gap: 10 }}>
            <Text style={[styles.cardHeading, { color: tokens.text }]}>{t('Payment Method')}</Text>
            <HorizontalChips
              options={PAYMENT_MODES.map((m) => ({ id: m, label: t(m) }))}
              selected={paymentMode}
              onSelect={setPaymentMode}
            />

            {paymentMode === 'Partial' && (
              <LabeledInput
                label={t('Paid Now (₹)')}
                keyboardType="numeric"
                value={paidAmountInput}
                onChangeText={setPaidAmountInput}
                placeholder={t('Enter amount collected now')}
                helper={t('Remaining ₹{{amount}} will be logged to customer Khata', {
                  amount: paidAndDue.due.toFixed(2),
                })}
              />
            )}

            <View style={[styles.totalsBox, { borderTopColor: tokens.border }]}>
              <View style={styles.totRow}>
                <TouchableOpacity
                  onPress={() => setShowBillDetails((s) => !s)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.palette.accent }}>
                    {showBillDetails ? t('Hide Details') : t('Bill Details & Savings')}
                  </Text>
                  <ReactIcon
                    icon={showBillDetails ? LuChevronUp : LuChevronDown}
                    size={14}
                    color={tokens.palette.accent}
                  />
                </TouchableOpacity>
                {summary.totalSavings > 0 && (
                  <Badge
                    label={t('Saved ₹{{amount}}', { amount: summary.totalSavings.toFixed(2) })}
                    tone="emerald"
                  />
                )}
              </View>

              {showBillDetails && (
                <View
                  style={{
                    backgroundColor: tokens.cardSecondary,
                    borderColor: tokens.border,
                    borderWidth: 1,
                    borderRadius: 10,
                    padding: 10,
                    gap: 4,
                    marginVertical: 4,
                  }}
                >
                  {summary.itemDiscounts > 0 && (
                    <>
                      <View style={styles.totRow}>
                        <Text style={[styles.totLabel, { color: tokens.textMuted }]}>{t('Items MRP Total')}</Text>
                        <Text style={[styles.totVal, { color: tokens.textMuted, textDecorationLine: 'line-through' }]}>
                          ₹{summary.mrpSubTotal.toFixed(2)}
                        </Text>
                      </View>
                      <View style={styles.totRow}>
                        <Text style={[styles.totLabel, { color: tokens.emeraldText }]}>{t('Inventory Discount')}</Text>
                        <Text style={[styles.totVal, { color: tokens.emeraldText }]}>
                          -₹{summary.itemDiscounts.toFixed(2)}
                        </Text>
                      </View>
                    </>
                  )}
                  {summary.shipping > 0 && (
                    <View style={styles.totRow}>
                      <Text style={[styles.totLabel, { color: tokens.textMuted }]}>{t('Shipping')}</Text>
                      <Text style={[styles.totVal, { color: tokens.text }]}>+₹{summary.shipping.toFixed(2)}</Text>
                    </View>
                  )}
                  <View style={styles.totRow}>
                    <Text style={[styles.totLabel, { color: tokens.textMuted }]}>{t('CGST / SGST Split')}</Text>
                    <Text style={[styles.totVal, { color: tokens.text }]}>
                      ₹{summary.cgst.toFixed(2)} + ₹{summary.sgst.toFixed(2)}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.totRow}>
                <Text style={[styles.totLabel, { color: tokens.textMuted }]}>{t('Taxable Value')}</Text>
                <Text style={[styles.totVal, { color: tokens.text }]}>
                  ₹{summary.subTotal.toFixed(2)}
                </Text>
              </View>
              <View style={styles.totRow}>
                <Text style={[styles.totLabel, { color: tokens.textMuted }]}>
                  {t('GST (CGST + SGST)')}
                </Text>
                <Text style={[styles.totVal, { color: tokens.text }]}>
                  ₹{summary.taxTotal.toFixed(2)}
                </Text>
              </View>
              {summary.discountAmount > 0 && (
                <View style={styles.totRow}>
                  <Text style={[styles.totLabel, { color: tokens.emeraldText }]}>{t('Discount')}</Text>
                  <Text style={[styles.totVal, { color: tokens.emeraldText }]}>
                    -₹{summary.discountAmount.toFixed(2)}
                  </Text>
                </View>
              )}
              <View style={[styles.totRow, { marginTop: 4 }]}>
                <Text style={[styles.grandLabel, { color: tokens.text }]}>{t('Grand Total')}</Text>
                <Text style={[styles.grandVal, { color: tokens.palette.accent }]}>
                  ₹{formatIndianCurrency(summary.grandTotal)}
                </Text>
              </View>
            </View>

            <ThemedButton
              title={
                editingSale
                  ? t('Update Invoice ({{invoice}})', { invoice: editingSale.invoiceNumber })
                  : t('Complete Sale • ₹{{amount}}', { amount: summary.grandTotal.toFixed(0) })
              }
              variant="emerald"
              icon="checkmark-done-circle-outline"
              loading={submitting}
              disabled={cart.length === 0}
              onPress={handleCheckout}
            />
          </Card>
        </KeyboardAwareScrollView>
        </View>
      )}
      </View>

      {/* Camera Barcode Scanner */}
      <BarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        products={products}
        onScanResult={handleBarcodeLookup}
      />

      {/* Variant Picker Modal */}
      <Modal
        visible={Boolean(variantModalProduct)}
        transparent
        animationType="slide"
        onRequestClose={() => setVariantModalProduct(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={variantModalProduct?.name || t('Select Variant')}
              subtitle={t('Tap a variant to add to bill')}
              onClose={() => setVariantModalProduct(null)}
            />
            <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ padding: 12, gap: 8 }} showsVerticalScrollIndicator={false}>
              {(variantModalProduct?.variants || []).filter((v) => v.isActive !== false).map((v) => {
                const isTracked =
                  isStockTrackedProduct(variantModalProduct) && v.trackQuantity !== false;
                const vStock = Number.isFinite(Number(v.stock)) ? Number(v.stock) : 0;
                const disabled = isTracked && vStock <= 0 && !editingSale;
                const firstColor = v.options
                  ? Object.entries(v.options).find(([k]) => k.toLowerCase().includes('color'))?.[1]
                  : '';
                return (
                  <TouchableOpacity
                    key={v.id}
                    disabled={disabled}
                    onPress={() => {
                      if (variantModalProduct) {
                        addProductToCart(variantModalProduct, v);
                      }
                      setVariantModalProduct(null);
                    }}
                    style={[
                      styles.variantItem,
                      {
                        backgroundColor: tokens.cardSecondary,
                        borderColor: tokens.border,
                        opacity: disabled ? 0.45 : 1,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      {firstColor ? (
                        <View
                          style={[
                            styles.swatch,
                            { backgroundColor: resolveColorHex(firstColor) },
                          ]}
                        />
                      ) : null}
                      <View>
                        <Text style={[styles.varTitle, { color: tokens.text }]}>{v.title}</Text>
                        <Text style={[styles.varMeta, { color: tokens.textMuted }]}>
                          {isTracked ? t('Stock: {{stock}}', { stock: vStock }) : t('No Stock Needed')}{' '}
                          {v.barcode ? `• ${v.barcode}` : ''}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.varPrice, { color: tokens.text }]}>
                      ₹{Number(v.sellingPrice || 0).toFixed(0)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Customer Picker Modal */}
      <Modal
        visible={customerPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomerPickerOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={t('Select Customer')}
              subtitle={t('Tap to select a registered Khata customer')}
              onClose={() => setCustomerPickerOpen(false)}
            />
            <View style={{ padding: 12, gap: 10, flexShrink: 1 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <LabeledInput
                    value={customerSearch}
                    onChangeText={(txt) => {
                      setCustomerSearch(txt);
                      setCustomerListPage(1);
                    }}
                    placeholder={t('Search customer name or phone...')}
                    leftIcon="search-outline"
                  />
                </View>
                <ThemedButton
                  title={t('+ New')}
                  compact
                  onPress={() => {
                    setCustomerPickerOpen(false);
                    setNewCustName(customerSearch);
                    setAddCustModalOpen(true);
                  }}
                />
              </View>
              <ScrollView
                style={{ maxHeight: 330, flexShrink: 1 }}
                contentContainerStyle={{ gap: 6 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {selectedCustomerId ? (
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedCustomerId('');
                      setCustomerPickerOpen(false);
                    }}
                    style={[
                      styles.variantItem,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <Text style={[styles.varTitle, { color: tokens.text }]}>{t('Clear')}</Text>
                  </TouchableOpacity>
                ) : null}
                {paginate(filteredCustomers, customerListPage, 10).slice.map((c) => (
                  <View
                    key={c.id}
                    style={[
                      styles.variantItem,
                      {
                        backgroundColor:
                          selectedCustomerId === c.id
                            ? tokens.palette.accentSoft
                            : tokens.cardSecondary,
                        borderColor:
                          selectedCustomerId === c.id
                            ? tokens.palette.accentBorder
                            : tokens.border,
                        gap: 8,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      style={{ flex: 1 }}
                      onPress={() => {
                        setSelectedCustomerId(c.id);
                        setCustomerPickerOpen(false);
                      }}
                    >
                      <Text style={[styles.varTitle, { color: tokens.text }]}>{c.name}</Text>
                      <Text style={[styles.varMeta, { color: tokens.textMuted }]}>
                        {c.phone} •{' '}
                        <Text
                          style={{
                            fontWeight: '700',
                            color: Number(c.balance) > 0 ? tokens.roseText : tokens.emeraldText,
                          }}
                        >
                          {Number(c.balance) > 0
                            ? t('₹{{amount}} due', { amount: Number(c.balance).toFixed(0) })
                            : t('Settled')}
                        </Text>
                        {Number(c.creditLimit) > 0 ? (
                          <Text style={{ fontWeight: '700', color: tokens.amberText }}>
                            {` • ${t('Limit')}: ₹${Number(c.creditLimit).toFixed(0)}`}
                          </Text>
                        ) : null}
                      </Text>
                    </TouchableOpacity>
                    <ThemedButton
                      title={t('Ledger')}
                      variant="secondary"
                      icon="book-outline"
                      compact
                      onPress={() => {
                        setCustomerPickerOpen(false);
                        openPosPassbook(c);
                      }}
                    />
                  </View>
                ))}
              </ScrollView>
              <PaginationBar
                currentPage={customerListPage}
                totalItems={filteredCustomers.length}
                pageSize={10}
                onPageChange={setCustomerListPage}
                label={t('customers')}
              />
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* In-POS Customer Khata Passbook Modal */}
      <Modal
        visible={Boolean(khataPassbookCust)}
        transparent
        animationType="slide"
        onRequestClose={() => setKhataPassbookCust(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={t('Passbook: {{name}}', { name: khataPassbookCust?.name || '' })}
              subtitle={khataPassbookCust?.phone || t('Customer Khata Ledger')}
              onClose={() => setKhataPassbookCust(null)}
            />
            {khataPassbookCust && (
              <View style={{ padding: 12, gap: 10, maxHeight: 520, flexShrink: 1 }}>
                <View
                  style={[
                    styles.variantItem,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <View>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Outstanding Udhaar')}</Text>
                    <Text
                      style={{
                        fontSize: 18,
                        fontWeight: '900',
                        color:
                          Number(khataPassbookCust.balance) > 0
                            ? tokens.roseText
                            : tokens.emeraldText,
                      }}
                    >
                      ₹{formatIndianCurrency(Math.abs(Number(khataPassbookCust.balance) || 0))}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {Number(khataPassbookCust.balance) > 0 && khataPassbookCust.phone ? (
                      <ThemedButton
                        title={t('WA Remind')}
                        variant="emerald"
                        icon="logo-whatsapp"
                        compact
                        onPress={() =>
                          openWhatsAppChat(
                            khataPassbookCust.phone,
                            `Hi ${khataPassbookCust.name}, your pending Khata balance is ₹${Number(
                              khataPassbookCust.balance || 0
                            ).toFixed(2)}. Thank you!`
                          )
                        }
                      />
                    ) : null}
                    <ThemedButton
                      title={t('Select')}
                      compact
                      onPress={() => {
                        setSelectedCustomerId(khataPassbookCust.id || khataPassbookCust._id || '');
                        setKhataPassbookCust(null);
                      }}
                    />
                  </View>
                </View>

                <ScrollView style={{ maxHeight: 310 }} contentContainerStyle={{ gap: 6 }} showsVerticalScrollIndicator={false}>
                  {loadingKhata ? (
                    <SkeletonLedgerList count={4} />
                  ) : khataHistory.length === 0 ? (
                    <EmptyState icon="book-outline" title={t('No ledger entries yet')} />
                  ) : (
                    paginate(khataHistory, khataPage, 10).slice.map((entry, idx) => {
                      const isDebit = entry.type === 'DEBIT';
                      return (
                        <View
                          key={entry.id || entry._id || idx}
                          style={[
                            styles.variantItem,
                            { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                          ]}
                        >
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                              {entry.note ||
                                (isDebit ? t('Udhaar (Naame)') : t('Payment Received (Jama)'))}
                            </Text>
                            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                              {formatDisplayDate(entry.date)}
                              {entry.referenceInvoice
                                ? ` • ${t('Ref: {{ref}}', { ref: entry.referenceInvoice })}`
                                : ''}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <Text
                              style={{
                                fontSize: 13.5,
                                fontWeight: '800',
                                color: isDebit ? tokens.roseText : tokens.emeraldText,
                              }}
                            >
                              {isDebit ? '+' : '-'}₹{formatIndianCurrency(entry.amount)}
                            </Text>
                            <TouchableOpacity onPress={() => setDeletingKhataEntry(entry)}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>
                                {t('Delete')}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
                <PaginationBar
                  currentPage={khataPage}
                  totalItems={khataHistory.length}
                  pageSize={10}
                  onPageChange={setKhataPage}
                  label={t('entries')}
                />
              </View>
            )}
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingKhataEntry)}
        title={t('Delete Passbook Entry?')}
        message={t('This will remove the Naame/Jama entry and recalculate the customer balance.')}
        confirmLabel={t('Delete')}
        loading={deletingKhataBusy}
        onCancel={() => setDeletingKhataEntry(null)}
        onConfirm={handleDeletePosKhataEntry}
      />

      {/* Quick Add Customer Modal */}
      <Modal
        visible={addCustModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddCustModalOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={t('Add New Customer')}
              subtitle={t('Saved directly to Contacts & Khata')}
              onClose={() => setAddCustModalOpen(false)}
            />
            <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Customer Name')}
                required
                value={newCustName}
                onChangeText={setNewCustName}
                placeholder={t('Full name')}
              />
              <LabeledInput
                label={t('Phone Number')}
                required
                keyboardType="phone-pad"
                value={newCustPhone}
                onChangeText={setNewCustPhone}
                placeholder={t('10-digit mobile')}
              />
              <LabeledInput
                label={t('Address')}
                value={newCustAddress}
                onChangeText={setNewCustAddress}
                placeholder={t('Optional address')}
              />
              <LabeledInput
                label={t('Previous Udhaar / Opening Balance (₹)')}
                keyboardType="numeric"
                value={newCustOpeningBalance}
                onChangeText={setNewCustOpeningBalance}
                placeholder={t('0 (Optional)')}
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
                icon="person-add-outline"
                loading={savingCustomer}
                onPress={handleCreateQuickCustomer}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Line Item Edit Modal */}
      <Modal
        visible={Boolean(editingLine)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingLine(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={editingLine?.name || t('Edit Item')}
              subtitle={t('Adjust custom billing price or quantity')}
              onClose={() => setEditingLine(null)}
            />
            <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Selling Rate (₹)')}
                keyboardType="numeric"
                value={linePriceDraft}
                onChangeText={setLinePriceDraft}
              />
              <LabeledInput
                label={t('Quantity')}
                keyboardType="numeric"
                value={lineQtyDraft}
                onChangeText={setLineQtyDraft}
              />
              {(editingLine?.gstRate || 0) > 0 && (
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: tokens.textSecondary }}>
                    {t('Tax Calculation Mode ({{rate}}% GST)', { rate: editingLine?.gstRate })}
                  </Text>
                  <TouchableOpacity onPress={() => setLineTaxIncDraft((v) => !v)}>
                    <Badge
                      label={lineTaxIncDraft ? t('Tax Inclusive') : t('Tax Exclusive')}
                      tone={lineTaxIncDraft ? 'purple' : 'blue'}
                    />
                  </TouchableOpacity>
                </View>
              )}
              <ThemedButton title={t('Apply Changes')} icon="checkmark" onPress={saveLineEdit} />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>
      <SaleUnitPickerModal
        visible={Boolean(unitPickerCartKey)}
        productId={cart.find((l) => l.cartKey === unitPickerCartKey)?.productId || ''}
        productName={cart.find((l) => l.cartKey === unitPickerCartKey)?.name || ''}
        variantId={cart.find((l) => l.cartKey === unitPickerCartKey)?.variantId || ''}
        variantTitle={cart.find((l) => l.cartKey === unitPickerCartKey)?.variantTitle || ''}
        trackingType={cart.find((l) => l.cartKey === unitPickerCartKey)?.trackingType || 'serial'}
        requiredQty={cart.find((l) => l.cartKey === unitPickerCartKey)?.quantity || 1}
        initialSelectedIds={cart.find((l) => l.cartKey === unitPickerCartKey)?.unitIds || []}
        initialUnitSnapshots={cart.find((l) => l.cartKey === unitPickerCartKey)?.unitSnapshots || []}
        onClose={() => setUnitPickerCartKey('')}
        onConfirm={({ unitIds, unitSnapshots, avgCostPrice, selectedCount }) => {
          setCart((prev) =>
            prev.map((l) =>
              l.cartKey === unitPickerCartKey
                ? {
                    ...l,
                    unitIds,
                    unitSnapshots,
                    quantity: selectedCount,
                    costPrice: avgCostPrice > 0 ? avgCostPrice : l.costPrice,
                  }
                : l
            )
          );
          setUnitPickerCartKey('');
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
          await submitCheckoutWithCheck({
            ...pending,
            payload: { ...pending.payload, ...approval },
          });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splitShell: {
    flex: 1,
    flexDirection: 'row',
    minWidth: 0,
  },
  splitCartPane: {
    borderLeftWidth: 1,
  },
  editBanner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  editBannerText: { fontSize: 12.5, fontWeight: '700' },
  editCancelText: { fontSize: 12, fontWeight: '700' },
  modeBar: {
    flexDirection: 'row',
    padding: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
  },
  modeBtnText: { fontSize: 12.5, fontWeight: '700' },
  searchRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
  },
  searchInput: { flex: 1, fontSize: 13 },
  scanBtn: {
    width: 44,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridContent: {
    paddingHorizontal: 12,
    paddingBottom: 90,
    gap: 8,
  },
  prodCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 5,
  },
  prodTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qtyBubble: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  qtyBubbleText: { fontSize: 11, fontWeight: '800' },
  prodName: { fontSize: 13, fontWeight: '700', minHeight: 34 },
  prodPriceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prodPrice: { fontSize: 14.5, fontWeight: '800' },
  prodMrp: { fontSize: 11.5, textDecorationLine: 'line-through' },
  prodStock: { fontSize: 11, fontWeight: '600' },
  stickyStrip: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stickyCount: { fontSize: 11, opacity: 0.9, fontWeight: '600' },
  stickyTotal: { fontSize: 16.5, fontWeight: '800' },
  stickyRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stickyAction: { fontSize: 13.5, fontWeight: '700' },
  cartScroll: { padding: 12, gap: 12, paddingBottom: 40 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardHeading: { fontSize: 14, fontWeight: '700' },
  customerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  custName: { fontSize: 13.5, fontWeight: '700' },
  custSub: { fontSize: 11.5, marginTop: 1 },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: 1,
  },
  cartItemName: { fontSize: 13, fontWeight: '600' },
  cartItemSub: { fontSize: 11, marginTop: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepQty: { fontSize: 13, fontWeight: '700', minWidth: 20, textAlign: 'center' },
  lineAmt: { fontSize: 13.5, fontWeight: '700', minWidth: 52, textAlign: 'right' },
  discToggle: {
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  totalsBox: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 4,
  },
  totRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totLabel: { fontSize: 12.5 },
  totVal: { fontSize: 12.5, fontWeight: '600' },
  grandLabel: { fontSize: 15, fontWeight: '800' },
  grandVal: { fontSize: 18, fontWeight: '900' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '100%',
    flexShrink: 1,
  },
  variantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  swatch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d4d4d8',
  },
  varTitle: { fontSize: 13.5, fontWeight: '700' },
  varMeta: { fontSize: 11.5, marginTop: 1 },
  varPrice: { fontSize: 14, fontWeight: '800' },
});
