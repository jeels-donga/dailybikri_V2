import mongoose from 'mongoose';

const returnUnitSnapshotSchema = new mongoose.Schema({
  unitId: { type: String, default: '' },
  serialNumber: { type: String, default: '', trim: true },
  imei2: { type: String, default: '', trim: true },
  srNo: { type: String, default: '', trim: true }
}, { _id: false });

const returnItemSchema = new mongoose.Schema({
  id: { type: String },
  variantId: { type: String, default: '' },
  variantTitle: { type: String, default: '' },
  name: { type: String, required: true },
  hsnCode: { type: String, default: '' },
  soldQty: { type: Number, default: 0 },
  previousReturn: { type: Number, default: 0 },
  quantity: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  costPrice: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  taxAmount: { type: Number, default: 0 },
  total: { type: Number, required: true },
  unitIds: { type: [String], default: [] },
  unitSnapshots: { type: [returnUnitSnapshotSchema], default: [] }
}, { _id: false });

const sellReturnSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  returnNumber: { type: String, required: true },
  date: { type: Date, default: Date.now },
  invoiceDate: { type: Date },
  originalInvoiceId: { type: String, default: '' },
  originalInvoiceNumber: { type: String, default: '' },
  customer: {
    id: { type: String, default: '' },
    name: { type: String, default: '' },
    phone: { type: String, default: '' }
  },
  items: [returnItemSchema],
  subtotalGross: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  subTotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false },
  grandTotal: { type: Number, required: true },
  refundMode: { type: String, default: 'Cash' },
  adjustKhata: { type: Boolean, default: false },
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

sellReturnSchema.index({ userId: 1, returnNumber: 1 });

export default mongoose.model('SellReturn', sellReturnSchema);
