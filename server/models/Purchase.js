import mongoose from 'mongoose';

const purchaseUnitEntrySchema = new mongoose.Schema({
  unitId: { type: String, default: '' },
  serialNumber: { type: String, default: '', trim: true },
  imei2: { type: String, default: '', trim: true },
  srNo: { type: String, default: '', trim: true },
  batteryHealth: { type: Number, default: null },
  grade: { type: String, default: '', trim: true },
  sellerName: { type: String, default: '', trim: true },
  sellerPhone: { type: String, default: '', trim: true },
  sellerIdProofType: { type: String, default: '', trim: true },
  sellerIdProofNumber: { type: String, default: '', trim: true }
}, { _id: false });

const purchaseItemSchema = new mongoose.Schema({
  id: { type: String, default: '' },
  variantId: { type: String, default: '' },
  variantTitle: { type: String, default: '' },
  name: { type: String, required: true },
  hsnCode: { type: String, default: '' },
  sku: { type: String, default: '' },
  barcode: { type: String, default: '' },
  unit: { type: String, default: 'pcs' },
  quantity: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true, default: 0 }, // Unit purchase cost
  mrp: { type: Number, default: 0 },
  sellingPrice: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  taxAmount: { type: Number, default: 0 },
  total: { type: Number, required: true, default: 0 },
  batchNumber: { type: String, default: '' },
  expiryDate: { type: String, default: '' },
  trackingType: { type: String, enum: ['none', 'serial', 'dual_serial', 'imei'], default: 'none' },
  condition: { type: String, enum: ['new', 'used'], default: 'new' },
  warrantyMonths: { type: Number, default: 0 },
  units: { type: [purchaseUnitEntrySchema], default: [] },
  updateCostPrice: { type: Boolean, default: true },
  updateSellingPrice: { type: Boolean, default: false }
}, { _id: false });

const purchaseEmbeddedPaymentSchema = new mongoose.Schema({
  paymentId: { type: String, default: '' },
  paymentNumber: { type: String, default: '' },
  method: { type: String, default: 'Cash' },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '' },
  amount: { type: Number, required: true, default: 0 },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '' },
  utr: { type: String, default: '' }
}, { _id: false });

const purchaseSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  purchaseNumber: { type: String, required: true },
  supplierInvoiceNumber: { type: String, default: '', trim: true },
  date: { type: Date, default: Date.now },
  dueDate: { type: Date, index: true },
  supplier: {
    id: { type: String, default: 'walk-in' },
    name: { type: String, default: 'Walk-in Supplier' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    gstin: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  items: [purchaseItemSchema],
  subTotal: { type: Number, required: true, default: 0 },
  taxTotal: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false },
  discountType: { type: String, default: 'flat' },
  discountValue: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  shippingCharges: { type: Number, default: 0 },
  shippingDetails: { type: String, default: '' },
  paymentTerm: { type: String, default: 'Due on Receipt' },
  grandTotal: { type: Number, required: true, default: 0 },
  paymentMode: { type: String, default: 'Cash' },
  paymentAccountId: { type: String, default: '' },
  paymentAccountName: { type: String, default: '' },
  paidAmount: { type: Number, default: 0 },
  dueAmount: { type: Number, default: 0 },
  returnedCreditApplied: { type: Number, default: 0 },
  payments: [purchaseEmbeddedPaymentSchema],
  returnedAmount: { type: Number, default: 0 },
  returnStatus: { type: String, default: '' },
  updateProductCost: { type: Boolean, default: true },
  status: { type: String, default: 'COMPLETED' }, // 'COMPLETED' | 'PAID_PARTIAL' | 'UNPAID' | 'DRAFT'
  notes: { type: String, default: '' }
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: (doc, ret) => {
      ret.id = ret._id.toString();
      delete ret._id;
      delete ret.__v;
      return ret;
    }
  }
});

purchaseSchema.index({ userId: 1, purchaseNumber: 1 });

export default mongoose.model('Purchase', purchaseSchema);
