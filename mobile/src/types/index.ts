export type UserRole = 'superAdmin' | 'admin' | 'manager' | 'cashier' | 'accountant';

export type TabId =
  | 'pos'
  | 'all-sales'
  | 'add-sale'
  | 'sell-return'
  | 'purchase-entry'
  | 'purchase-invoices'
  | 'purchase-return'
  | 'purchase-payment'
  | 'purchase-history'
  | 'suppliers'
  | 'supplier-ledger'
  | 'supplier-outstanding'
  | 'supplier-payments'
  | 'supplier-purchases'
  | 'rojgar'
  | 'rojgar-ledger'
  | 'rojgar-payroll'
  | 'expenses'
  | 'expense-categories'
  | 'expense-period'
  | 'recurring-expenses'
  | 'expense-reports'
  | 'cash-transactions'
  | 'bank-accounts'
  | 'upi-accounts'
  | 'bank-transfers'
  | 'cash-bank-book'
  | 'daily-closing'
  | 'chart-of-accounts'
  | 'journal-entries'
  | 'general-ledger'
  | 'trial-balance'
  | 'profit-and-loss'
  | 'balance-sheet'
  | 'debit-credit-notes'
  | 'inventory'
  | 'khata'
  | 'reports'
  | 'dashboard'
  | 'staff'
  | 'subscription'
  | 'settings';

export type ThemeMode = 'light' | 'dark' | 'system';

export type AppLanguage = 'en' | 'gu' | 'hi';

export interface AuthUser {
  id: string;
  _id?: string;
  name: string;
  username: string;
  email?: string;
  phone?: string;
  role: UserRole;
  ownerId?: string | null;
  isActive: boolean;
  isVerified?: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  clerkUserId?: string;
  createdAt?: string;
}

export interface PendingAdminRequest {
  id: string;
  name: string;
  username: string;
  email: string;
  phone?: string;
  clerkUserId?: string;
  authProvider?: 'clerk' | 'local';
  requestedRole: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  otpVerified: boolean;
  approvalStatus: 'pending' | 'rejected' | 'approved';
  rejectionReason?: string;
  createdAt?: string;
}

export interface ProductOption {
  name: string;
  type: 'text' | 'color';
  choices: string[];
}

export interface ProductVariant {
  id: string;
  title: string;
  options: Record<string, string>;
  optionKey?: string;
  barcode: string;
  sku?: string;
  originalPrice: number;
  discount: number;
  discountType?: string;
  sellingPrice: number;
  stock: number;
  openingStock?: number;
  trackQuantity?: boolean;
  costPrice?: number;
  warrantyMonths?: number;
  isActive?: boolean;
}

export interface Product {
  id: string;
  _id?: string;
  userId?: string;
  barcode: string;
  sku?: string;
  name: string;
  productType?: 'physical' | 'service' | 'license' | 'digital';
  photoUrl?: string;
  photoUrls?: string[];
  description?: string;
  keyHighlights?: string[];
  hasVariants?: boolean;
  options?: ProductOption[];
  variants?: ProductVariant[];
  excludedVariantKeys?: string[];
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  defaultWarrantyMonths?: number;
  warrantyStartsOn?: 'sale_date' | 'purchase_date';
  trackedValuationTotal?: number;
  originalPrice?: number;
  discount?: number;
  discountType?: 'flat' | 'percent';
  sellingPrice: number;
  costPrice?: number;
  wholesalePrice?: number;
  stock: number;
  openingStock?: number;
  openingStockDate?: string;
  trackQuantity?: boolean;
  minStockAlert?: number;
  unit?: string;
  gstRate?: number;
  isTaxInclusive?: boolean;
  taxType?: 'inclusive' | 'exclusive';
  hsnCode?: string;
  category?: string;
  badge?: string;
  manufactureDate?: string;
  expiryDate?: string;
  processingTime?: number;
  weight?: number;
  length?: number;
  breadth?: number;
  height?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Customer {
  id: string;
  _id?: string;
  name: string;
  phone: string;
  email?: string;
  gstin?: string;
  pan?: string;
  address?: string;
  balance: number;
  creditLimit?: number;
  lastTransactionDate?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface KhataEntry {
  id: string;
  _id?: string;
  customerId: string;
  date: string;
  type: 'DEBIT' | 'CREDIT';
  amount: number;
  referenceInvoice?: string;
  note?: string;
  paymentMode?: string;
  accountId?: string;
  accountName?: string;
  customerName?: string;
  createdAt?: string;
}

export interface InventoryUnitCost {
  id: string;
  category: 'repair' | 'parts' | 'accessories' | 'refurbish' | 'other';
  title: string;
  amount: number;
  date?: string;
  paymentMode?: string;
  note?: string;
}

export interface InventoryUnit {
  id: string;
  _id?: string;
  productId: string;
  productName?: string;
  variantId?: string;
  variantTitle?: string;
  trackingType: 'serial' | 'dual_serial' | 'imei';
  serialNumber: string;
  imei2?: string;
  srNo?: string;
  condition: 'new' | 'used';
  batteryHealth?: number | null;
  grade?: 'A' | 'B' | 'C' | '';
  seller?: {
    name?: string;
    phone?: string;
    idProofType?: string;
    idProofNumber?: string;
  };
  purchaseCost: number;
  costs?: InventoryUnitCost[];
  repairCostTotal: number;
  totalCost: number;
  warrantyMonths: number;
  warrantyStartsOn?: 'sale_date' | 'purchase_date';
  warrantyStartDate?: string | null;
  warrantyEndDate?: string | null;
  status: 'in_stock' | 'sold' | 'returned_to_supplier' | 'damaged' | 'in_repair';
  purchaseId?: string;
  purchaseNumber?: string;
  purchaseDate?: string | null;
  supplierId?: string;
  supplierName?: string;
  soldInvoiceId?: string;
  soldInvoiceNumber?: string;
  soldDate?: string | null;
  soldPrice?: number;
  customerId?: string;
  customerName?: string;
  notes?: string;
}

export interface UnitSnapshot {
  unitId: string;
  serialNumber: string;
  imei2?: string;
  srNo?: string;
  condition?: string;
  grade?: string;
  warrantyMonths?: number;
  warrantyEndDate?: string | null;
  costPrice?: number;
}

export interface InvoiceItem {
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode?: string;
  unit?: string;
  description?: string;
  quantity: number;
  price: number;
  originalPrice?: number;
  costPrice?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  taxAmount?: number;
  discount?: number;
  total: number;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  unitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
}

export interface InvoicePayment {
  method: string;
  amount: number;
  accountId?: string;
  accountName?: string;
  date: string;
  note?: string;
  utr?: string;
}

export interface InvoiceCustomer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  address?: string;
}

export interface InvoiceReminderLog {
  channel: 'email' | 'whatsapp';
  status: 'sent' | 'logged' | 'failed';
  sentAt: string;
  note?: string;
}

export interface Invoice {
  id: string;
  _id?: string;
  invoiceNumber: string;
  source?: string;
  printFormat?: 'thermal' | 'a4' | '';
  recurringId?: string;
  date: string;
  dueDate?: string;
  customer: InvoiceCustomer;
  items: InvoiceItem[];
  subTotal: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  discountType?: string;
  discountValue?: number;
  discount: number;
  shippingCharges?: number;
  shippingDetails?: string;
  shippingAddress?: string;
  shippingStatus?: string;
  deliveredTo?: string;
  paymentTerm?: string;
  grandTotal: number;
  paymentMode: string;
  paymentAccountId?: string;
  paymentAccountName?: string;
  paidAmount: number;
  dueAmount: number;
  payments?: InvoicePayment[];
  returnedAmount?: number;
  returnStatus?: string;
  status?: string;
  lastReminderAt?: string;
  reminderCount?: number;
  reminderStatus?: string;
  reminderLogs?: InvoiceReminderLog[];
  notes?: string;
  createdAt?: string;
  // Optional fields when previewing returns in ThermalReceipt
  documentTitle?: string;
  isReturn?: boolean;
  refundMode?: string;
}

export interface SellReturnItem {
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode?: string;
  soldQty?: number;
  previousReturn?: number;
  quantity: number;
  price: number;
  discount?: number;
  costPrice?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  taxAmount?: number;
  total: number;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  unitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
}

export interface SellReturn {
  id: string;
  _id?: string;
  returnNumber: string;
  date: string;
  invoiceDate?: string;
  originalInvoiceId?: string;
  originalInvoiceNumber?: string;
  customer: InvoiceCustomer;
  items: SellReturnItem[];
  subtotalGross?: number;
  discount?: number;
  subTotal: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  isInterState?: boolean;
  grandTotal: number;
  refundMode: string;
  adjustKhata?: boolean;
  reason?: string;
  notes?: string;
  createdAt?: string;
}

export interface StoreSettings {
  id?: string;
  storeName: string;
  tagline?: string;
  businessType?: string;
  businessCategory?: string;
  logoUrl?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  website?: string;
  phone?: string;
  address?: string;
  upiVpa?: string;
  invoiceTerms?: string;
  currency?: string;
  printerPaperWidth?: '58mm' | '80mm' | string;
  invoicePrefix?: string;
  invoiceCounter?: number;
  purchasePrefix?: string;
  purchaseCounter?: number;
  expensePrefix?: string;
  cashBankPrefix?: string;
  journalPrefix?: string;
  notePrefix?: string;
  rojgarPrefix?: string;
  autoReminderEnabled?: boolean;
  autoReminderDaysAfterDue?: number;
  autoReminderCooldownDays?: number;
  enableSerialTracking?: boolean;
  themeColor?: string;
  themeVersion?: number;
  themeMode?: ThemeMode;
  language?: AppLanguage;
}

export interface InvoiceAgingInfo {
  isDue: boolean;
  isOverdue: boolean;
  daysOverdue: number;
  dueAmount: number;
  dueDateIso: string;
  bucket: 'Paid' | 'Current' | '1-7 Days' | '8-15 Days' | '16-30 Days' | '30+ Days';
}

export interface AgingBucketSummary {
  label: string;
  count: number;
  amount: number;
}

export interface AgingSummary {
  totalDueCount: number;
  totalDueAmount: number;
  overdueCount: number;
  overdueAmount: number;
  buckets: {
    current: AgingBucketSummary;
    d1_7: AgingBucketSummary;
    d8_15: AgingBucketSummary;
    d16_30: AgingBucketSummary;
    d30Plus: AgingBucketSummary;
  };
}

export interface SettlementCandidate {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  dueAmount: number;
  grandTotal: number;
  score: number;
  reasons: string[];
}

export interface BankSettlement {
  id: string;
  _id?: string;
  batchId?: string;
  source?: string;
  txnDate: string;
  utr?: string;
  description: string;
  payerName?: string;
  payerPhone?: string;
  upiId?: string;
  amount: number;
  status: 'UNMATCHED' | 'SUGGESTED' | 'RECONCILED' | 'IGNORED';
  matchedInvoiceId?: string;
  matchedInvoiceNumber?: string;
  matchConfidence: number;
  matchReasons?: string[];
  candidates?: SettlementCandidate[];
  reconciledAt?: string;
}

export interface SettlementStats {
  total: number;
  reconciledCount: number;
  suggestedCount: number;
  unmatchedCount: number;
  ignoredCount: number;
  reconciledAmount: number;
  unmatchedAmount: number;
}

export interface RecurringInvoice {
  id: string;
  _id?: string;
  templateName: string;
  customer: InvoiceCustomer;
  items: InvoiceItem[];
  subTotal: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  isInterState?: boolean;
  discountType?: string;
  discountValue?: number;
  discount: number;
  shippingCharges?: number;
  grandTotal: number;
  paymentTerm: string;
  defaultPaymentMode: string;
  autoMarkPaid: boolean;
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  intervalCount: number;
  startDate: string;
  nextRunDate: string;
  generatedCount: number;
  lastRunAt?: string;
  lastInvoiceId?: string;
  lastInvoiceNumber?: string;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  autoSendReminder: boolean;
  notes?: string;
}

export interface Gstr1Report {
  registerRows: Array<{
    id: string;
    invoiceNumber: string;
    date: string;
    dateDisplay: string;
    dueDateDisplay: string;
    agingBucket: string;
    daysOverdue: number;
    customerName: string;
    customerPhone: string;
    buyerGstin: string;
    supplyType: 'B2B' | 'B2C';
    placeOfSupply: string;
    taxMode: string;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    taxTotal: number;
    shippingCharges: number;
    discount: number;
    grandTotal: number;
    paidAmount: number;
    dueAmount: number;
    paymentMode: string;
    status: string;
  }>;
  b2bRows: Array<{
    gstin: string;
    receiverName: string;
    invoiceNumber: string;
    invoiceDate: string;
    invoiceValue: number;
    placeOfSupply: string;
    reverseCharge: string;
    invoiceType: string;
    rate: number;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
  }>;
  b2csRows: Array<{
    type: string;
    placeOfSupply: string;
    rate: number;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    invoiceCount: number;
  }>;
  hsnRows: Array<{
    hsnCode: string;
    description: string;
    uqc: string;
    gstRate: number;
    totalQty: number;
    totalValue: number;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
  }>;
  cdnrRows: Array<{
    returnNumber: string;
    returnDate: string;
    originalInvoiceNumber: string;
    originalInvoiceDate: string;
    customerName: string;
    buyerGstin: string;
    supplyType: string;
    placeOfSupply: string;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    noteValue: number;
    reason: string;
  }>;
  gstr1Json: Record<string, unknown> & { fp?: string };
  summary: {
    totalInvoices: number;
    b2bCount: number;
    b2cCount: number;
    totalTaxableValue: number;
    totalCgst: number;
    totalSgst: number;
    totalIgst: number;
    totalTax: number;
    totalInvoiceValue: number;
    totalPaid: number;
    totalDue: number;
    returnsCount: number;
    totalCreditNoteValue: number;
    totalCreditTax: number;
    netTaxPayable: number;
  };
}

export interface DashboardStats {
  totalSales?: number;
  totalProfit?: number;
  totalInvoices?: number;
  pendingUdhaar?: number;
  lowStockCount?: number;
  totalProducts?: number;
  totalCustomers?: number;
}

export interface AddSaleContext {
  editingSale: Invoice | null;
}

export interface ClerkPendingInfo {
  status: 'pending' | 'rejected';
  name?: string;
  username?: string;
  email?: string;
  message: string;
}

export interface Supplier {
  id: string;
  _id?: string;
  name: string;
  companyName?: string;
  contactPerson?: string;
  phone?: string;
  altPhone?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  paymentTerms?: string;
  creditLimit?: number;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  openingBalance?: number;
  balance: number;
  lastTransactionDate?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SupplierLedgerEntryItem {
  id?: string;
  _id?: string;
  supplierId?: string;
  supplierName?: string;
  type: 'CREDIT' | 'DEBIT';
  entryKind?: 'OPENING' | 'PURCHASE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
  amount: number;
  date?: string;
  note?: string;
  method?: string;
  paymentMethod?: string;
  accountId?: string;
  accountName?: string;
  utr?: string;
  referenceId?: string;
  referenceNumber?: string;
  runningBalance?: number;
  signedDelta?: number;
  createdAt?: string;
}

export interface SupplierLedgerEntry {
  id: string;
  _id?: string;
  supplierId: string;
  date: string;
  type: 'CREDIT' | 'DEBIT';
  entryKind?: 'OPENING' | 'PURCHASE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
  amount: number;
  referenceNumber?: string;
  purchaseId?: string;
  paymentMethod?: string;
  accountId?: string;
  accountName?: string;
  utr?: string;
  note?: string;
  createdAt?: string;
}

export interface PurchaseSupplierRef {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  address?: string;
}

export interface PurchaseUnitEntry {
  unitId?: string;
  serialNumber: string;
  imei2?: string;
  srNo?: string;
  condition?: 'new' | 'used';
  batteryHealth?: number | null;
  grade?: string;
  sellerName?: string;
  sellerPhone?: string;
  sellerIdProofType?: string;
  sellerIdProofNumber?: string;
  purchaseCost?: number;
}

export interface PurchaseItem {
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode?: string;
  sku?: string;
  barcode?: string;
  unit?: string;
  quantity: number;
  price: number;
  mrp?: number;
  sellingPrice?: number;
  discount?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  taxAmount?: number;
  total: number;
  batchNumber?: string;
  expiryDate?: string;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  condition?: 'new' | 'used';
  warrantyMonths?: number;
  units?: PurchaseUnitEntry[];
  updateCostPrice?: boolean;
  updateSellingPrice?: boolean;
}

export interface PurchaseEmbeddedPayment {
  paymentId?: string;
  paymentNumber?: string;
  method: string;
  accountId?: string;
  accountName?: string;
  amount: number;
  date: string;
  note?: string;
  utr?: string;
}

export interface Purchase {
  id: string;
  _id?: string;
  purchaseNumber: string;
  supplierInvoiceNumber?: string;
  date: string;
  dueDate?: string;
  supplier: PurchaseSupplierRef;
  items: PurchaseItem[];
  subTotal: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  isInterState?: boolean;
  discountType?: string;
  discountValue?: number;
  discount: number;
  shippingCharges?: number;
  shippingDetails?: string;
  paymentTerm?: string;
  grandTotal: number;
  paymentMode: string;
  paymentAccountId?: string;
  paymentAccountName?: string;
  paidAmount: number;
  dueAmount: number;
  returnedCreditApplied?: number;
  payments?: PurchaseEmbeddedPayment[];
  returnedAmount?: number;
  returnStatus?: string;
  updateProductCost?: boolean;
  status: string;
  notes?: string;
  createdAt?: string;
}

export interface PurchaseReturnItem {
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode?: string;
  purchasedQty?: number;
  previousReturn?: number;
  quantity: number;
  price: number;
  discount?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  taxAmount?: number;
  total: number;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  unitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
}

export interface PurchaseReturn {
  id: string;
  _id?: string;
  returnNumber: string;
  date: string;
  purchaseDate?: string;
  originalPurchaseId?: string;
  originalPurchaseNumber?: string;
  supplierInvoiceNumber?: string;
  supplier: PurchaseSupplierRef;
  items: PurchaseReturnItem[];
  subtotalGross?: number;
  discount?: number;
  subTotal: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  isInterState?: boolean;
  grandTotal: number;
  refundMode: string;
  adjustLedger?: boolean;
  appliedToPurchaseDue?: number;
  reason?: string;
  notes?: string;
  createdAt?: string;
}

export interface PurchasePayment {
  id: string;
  _id?: string;
  paymentNumber: string;
  date: string;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string;
  purchaseId?: string;
  purchaseNumber?: string;
  amount: number;
  method: string;
  accountId?: string;
  accountName?: string;
  utr?: string;
  reference?: string;
  note?: string;
  source?: string;
  allocations?: Array<{ purchaseId: string; purchaseNumber: string; amount: number }>;
  createdAt?: string;
}

export type PurchaseDocPreview =
  | (Purchase & { _docKind: 'purchase'; documentTitle?: string })
  | (PurchaseReturn & { _docKind: 'return'; documentTitle?: string })
  | (PurchasePayment & { _docKind: 'payment'; documentTitle?: string });


export interface ExpenseCategory {
  id: string;
  _id?: string;
  name: string;
  color?: string;
  icon?: string;
  description?: string;
  monthlyBudget?: number;
  isTaxDeductible?: boolean;
  status?: 'ACTIVE' | 'INACTIVE';
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Expense {
  id: string;
  _id?: string;
  expenseNumber: string;
  title: string;
  categoryId?: string;
  categoryName: string;
  vendorName?: string;
  supplierId?: string;
  date: string;
  amount: number;
  baseAmount?: number;
  gstRate?: number;
  gstAmount?: number;
  isTaxInclusive?: boolean;
  totalAmount?: number;
  paymentMode?: string;
  accountId?: string;
  accountName?: string;
  paymentStatus?: 'PAID' | 'PENDING' | 'PARTIAL';
  paidAmount?: number;
  dueAmount?: number;
  referenceNumber?: string;
  receiptUrl?: string;
  isRecurringGenerated?: boolean;
  recurringExpenseId?: string;
  tags?: string[];
  notes?: string;
  createdByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RecurringExpense {
  id: string;
  _id?: string;
  templateName: string;
  title: string;
  categoryId?: string;
  categoryName: string;
  vendorName?: string;
  supplierId?: string;
  amount: number;
  baseAmount?: number;
  gstRate?: number;
  gstAmount?: number;
  isTaxInclusive?: boolean;
  totalAmount?: number;
  paymentMode?: string;
  autoMarkPaid?: boolean;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  intervalCount?: number;
  startDate?: string;
  nextRunDate: string;
  endDate?: string;
  maxOccurrences?: number;
  generatedCount?: number;
  lastRunAt?: string;
  lastExpenseId?: string;
  lastExpenseNumber?: string;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}


export interface FinancialAccount {
  id: string;
  _id?: string;
  accountType: 'CASH' | 'BANK' | 'UPI';
  name: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  branchName?: string;
  bankAccountType?: 'CURRENT' | 'SAVINGS' | 'OD' | 'CC' | '';
  upiId?: string;
  upiProvider?: string;
  linkedBankAccountId?: string;
  openingBalance?: number;
  currentBalance?: number;
  computedBalance?: number;
  isDefault?: boolean;
  status?: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CashBankTransaction {
  id: string;
  _id?: string;
  entryNumber: string;
  txnType:
    | 'CASH_IN'
    | 'CASH_OUT'
    | 'BANK_DEPOSIT'
    | 'BANK_WITHDRAWAL'
    | 'TRANSFER'
    | 'UPI_SETTLEMENT'
    | 'ADJUSTMENT';
  direction: 'IN' | 'OUT' | 'TRANSFER';
  date: string;
  amount: number;
  accountId?: string;
  accountName?: string;
  targetAccountId?: string;
  targetAccountName?: string;
  paymentMode?: string;
  partyName?: string;
  category?: string;
  referenceNumber?: string;
  notes?: string;
  createdByName?: string;
  createdAt?: string;
}

export interface DailyClosing {
  id: string;
  _id?: string;
  dateKey: string;
  openingCash: number;
  cashInTotal: number;
  cashOutTotal: number;
  expectedClosingCash: number;
  countedCash: number;
  cashVariance: number;
  denominations?: {
    n2000?: number;
    n500?: number;
    n200?: number;
    n100?: number;
    n50?: number;
    n20?: number;
    n10?: number;
    coins?: number;
  };
  openingBankTotal?: number;
  bankInTotal?: number;
  bankOutTotal?: number;
  closingBankTotal: number;
  openingUpiTotal?: number;
  upiInTotal?: number;
  upiOutTotal?: number;
  closingUpiTotal: number;
  totalClosingLiquidity: number;
  status: 'OPEN' | 'CLOSED' | 'VERIFIED';
  notes?: string;
  closedByName?: string;
  closedAt?: string;
}

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface LedgerAccount {
  id: string;
  _id?: string;
  code: string;
  name: string;
  accountType: AccountType;
  subGroup?: string;
  normalBalance?: 'DEBIT' | 'CREDIT';
  openingBalance?: number;
  description?: string;
  isSystem?: boolean;
  status?: 'ACTIVE' | 'INACTIVE';
  totalDebit?: number;
  totalCredit?: number;
  currentBalance?: number;
  balanceSide?: 'Dr' | 'Cr';
  createdAt?: string;
}

export interface JournalEntryLine {
  accountId?: string;
  accountCode: string;
  accountName: string;
  accountType?: AccountType;
  debit: number;
  credit: number;
  description?: string;
}

export interface JournalEntry {
  id: string;
  _id?: string;
  entryNumber: string;
  date: string;
  narration: string;
  referenceNumber?: string;
  lines: JournalEntryLine[];
  totalDebit: number;
  totalCredit: number;
  status: 'POSTED' | 'VOID';
  createdByName?: string;
  createdAt?: string;
}

export interface AccountNote {
  id: string;
  _id?: string;
  noteNumber: string;
  noteType: 'DEBIT_NOTE' | 'CREDIT_NOTE';
  partyType: 'CUSTOMER' | 'SUPPLIER';
  partyId?: string;
  partyName: string;
  date: string;
  referenceDocNumber?: string;
  subTotal: number;
  gstRate: number;
  taxAmount: number;
  totalAmount: number;
  isTaxInclusive?: boolean;
  reason?: string;
  notes?: string;
  adjustPartyLedger?: boolean;
  status?: 'ACTIVE' | 'SETTLED' | 'CANCELLED';
  createdByName?: string;
  createdAt?: string;
}

export interface SubscriptionRequest {
  id: string;
  userId: string;
  requestedBy: string;
  storeName: string;
  ownerName: string;
  ownerUsername: string;
  ownerEmail?: string;
  ownerPhone?: string;
  planTier: 'base' | 'standard' | 'enterprise';
  billingCycle: '3m' | '6m' | '12m';
  priceInr: number;
  durationMonths: number;
  durationDays: number;
  paymentReference?: string;
  note?: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string;
  createdAt?: string;
}

export interface SubscriptionHistoryItem {
  action: string;
  planTier: string;
  billingCycle: string;
  priceInr: number;
  startsAt?: string | null;
  endsAt?: string | null;
  actorName?: string;
  paymentReference?: string;
  note?: string;
  createdAt?: string;
}

export interface SuperAdminStoreSummary {
  userId: string;
  name: string;
  username: string;
  email?: string;
  phone?: string;
  isActive: boolean;
  storeName: string;
  staffCount: number;
  totalStaffCount: number;
  subscription: import('../utils/subscriptionPlans').StoreSubscription;
  createdAt?: string;
}

export type RojgarWageType = 'DAILY' | 'MONTHLY' | 'HOURLY';
export type RojgarAttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE';
export type RojgarEntryKind = 'OPENING' | 'ATTENDANCE' | 'BONUS' | 'ADVANCE' | 'PAYOUT' | 'DEDUCTION';

export interface RojgarWorker {
  id: string;
  _id?: string;
  employeeCode?: string;
  name: string;
  phone?: string;
  roleTitle?: string;
  department?: string;
  gender?: '' | 'MALE' | 'FEMALE' | 'OTHER';
  bloodGroup?: string;
  birthDate?: string | null;
  anniversaryDate?: string | null;
  address?: string;
  photoUrl?: string;
  isConsultant?: boolean;
  wageType: RojgarWageType;
  wageRate: number;
  monthlyWorkingDays?: number;
  joiningDate?: string;
  openingBalance?: number;
  balance: number;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  lastTransactionDate?: string;
  createdAt?: string;
  salaryPaymentMode?: string;
  salaryAccountId?: string;
  salaryAccountName?: string;
  shiftName?: string;
  shiftInTime?: string;
  shiftOutTime?: string;
  noAttendanceCheck?: boolean;
  allowedLateMinutes?: number;
  allowedEarlyMinutes?: number;
  panNo?: string;
  aadhaarNo?: string;
  uanNo?: string;
  pfNo?: string;
  esicNo?: string;
  pfJoiningDate?: string | null;
  bankName?: string;
  bankAccountHolder?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankBranch?: string;
  ptEnabled?: boolean;
  ptAmount?: number;
  pfEnabled?: boolean;
  pfPercent?: number;
  pfWageCeiling?: number;
  tdsEnabled?: boolean;
  tdsPercent?: number;
  esicEnabled?: boolean;
  esicPercent?: number;
  esicWageCeiling?: number;
  loanEnabled?: boolean;
  loanInstallment?: number;
}

export interface RojgarEntry {
  id: string;
  _id?: string;
  workerId: string;
  workerName?: string;
  entryNumber?: string;
  date: string;
  dateKey?: string;
  entryKind: RojgarEntryKind;
  type: 'CREDIT' | 'DEBIT';
  attendanceStatus?: RojgarAttendanceStatus | '';
  baseWage?: number;
  inTime?: string;
  outTime?: string;
  workedHours?: number;
  overtimeHours?: number;
  overtimeAmount?: number;
  amount: number;
  paymentMode?: string;
  accountId?: string;
  accountName?: string;
  referenceNumber?: string;
  syncToBooks?: boolean;
  linkedExpenseId?: string;
  linkedExpenseNumber?: string;
  note?: string;
  createdByName?: string;
  createdAt?: string;
}
