import mongoose from 'mongoose';

const purchaseReturnUnitSnapshotSchema = new mongoose.Schema({
  unitId: { type: String, default: '' },
  serialNumber: { type: String, default: '', trim: true },
  imei2: { type: String, default: '', trim: true },
  srNo: { type: String, default: '', trim: true }
}, { _id: false });

const purchaseReturnItemSchema = new mongoose.Schema({
  id: { type: String, default: '' },
  variantId: { type: String, default: '' },
  variantTitle: { type: String, default: '' },
  name: { type: String, required: true },
  hsnCode: { type: String, default: '' },
  purchasedQty: { type: Number, default: 0 },
  previousReturn: { type: Number, default: 0 },
  quantity: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true, default: 0 },
  discount: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  taxAmount: { type: Number, default: 0 },
  total: { type: Number, required: true, default: 0 },
  unitIds: { type: [String], default: [] },
  unitSnapshots: { type: [purchaseReturnUnitSnapshotSchema], default: [] }
}, { _id: false });

const purchaseReturnSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  returnNumber: { type: String, required: true },
  date: { type: Date, default: Date.now },
  purchaseDate: { type: Date },
  originalPurchaseId: { type: String, default: '' },
  originalPurchaseNumber: { type: String, default: '' },
  supplierInvoiceNumber: { type: String, default: '' },
  supplier: {
    id: { type: String, default: 'walk-in' },
    name: { type: String, default: 'Walk-in Supplier' },
    phone: { type: String, default: '' },
    gstin: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  items: [purchaseReturnItemSchema],
  subtotalGross: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  subTotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false },
  grandTotal: { type: Number, required: true },
  refundMode: { type: String, default: 'Adjust Payable' },
  adjustLedger: { type: Boolean, default: true },
  appliedToPurchaseDue: { type: Number, default: 0 },
  reason: { type: String, default: '' },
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

purchaseReturnSchema.index({ userId: 1, returnNumber: 1 });

export default mongoose.model('PurchaseReturn', purchaseReturnSchema);
