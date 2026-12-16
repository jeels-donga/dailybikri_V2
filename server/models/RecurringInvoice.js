import mongoose from 'mongoose';

const recurringItemSchema = new mongoose.Schema({
  id: { type: String },
  variantId: { type: String, default: '' },
  variantTitle: { type: String, default: '' },
  name: { type: String, required: true },
  hsnCode: { type: String, default: '' },
  quantity: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  originalPrice: { type: Number },
  costPrice: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  taxAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true }
}, { _id: false });

const recurringInvoiceSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  templateName: { type: String, required: true, trim: true },
  customer: {
    id: { type: String, default: '' },
    name: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    gstin: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  items: [recurringItemSchema],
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
  grandTotal: { type: Number, required: true, default: 0 },
  paymentTerm: { type: String, default: 'Net 15 Days' },
  defaultPaymentMode: { type: String, default: 'Udhaar' },
  autoMarkPaid: { type: Boolean, default: false },
  frequency: {
    type: String,
    enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'],
    default: 'monthly'
  },
  intervalCount: { type: Number, default: 1 },
  startDate: { type: Date, default: Date.now },
  nextRunDate: { type: Date, required: true, default: Date.now, index: true },
  endDate: { type: Date },
  maxOccurrences: { type: Number },
  generatedCount: { type: Number, default: 0 },
  lastRunAt: { type: Date },
  lastInvoiceId: { type: String, default: '' },
  lastInvoiceNumber: { type: String, default: '' },
  status: {
    type: String,
    enum: ['ACTIVE', 'PAUSED', 'COMPLETED'],
    default: 'ACTIVE',
    index: true
  },
  autoSendReminder: { type: Boolean, default: true },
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

recurringInvoiceSchema.index({ userId: 1, status: 1, nextRunDate: 1 });

export default mongoose.model('RecurringInvoice', recurringInvoiceSchema);
