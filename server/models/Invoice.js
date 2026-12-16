import mongoose from 'mongoose';
import { getCacheUserIdFromQuery, invalidateStoreCache } from '../utils/cacheService.js';

const invoiceUnitSnapshotSchema = new mongoose.Schema({
  unitId: { type: String, default: '' },
  serialNumber: { type: String, default: '', trim: true },
  imei2: { type: String, default: '', trim: true },
  srNo: { type: String, default: '', trim: true },
  condition: { type: String, default: 'new' },
  grade: { type: String, default: '' },
  warrantyMonths: { type: Number, default: 0 },
  warrantyEndDate: { type: Date, default: null },
  costPrice: { type: Number, default: 0 }
}, { _id: false });

const invoiceItemSchema = new mongoose.Schema({
  id: { type: String },
  variantId: { type: String, default: '' },
  variantTitle: { type: String, default: '' },
  name: { type: String, required: true },
  category: { type: String, default: '' },
  itemCode: { type: String, default: '' },
  hsnCode: { type: String, default: '' },
  unit: { type: String, default: '' },
  description: { type: String, default: '' },
  quantity: { type: Number, required: true, default: 1 },
  price: { type: Number, required: true },
  originalPrice: { type: Number },
  costPrice: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  taxAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true },
  trackingType: { type: String, enum: ['none', 'serial', 'dual_serial', 'imei'], default: 'none' },
  unitIds: { type: [String], default: [] },
  unitSnapshots: { type: [invoiceUnitSnapshotSchema], default: [] }
}, { _id: false });

const invoicePaymentSchema = new mongoose.Schema({
  method: { type: String, default: 'Cash' },
  amount: { type: Number, required: true, default: 0 },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '' },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '' },
  utr: { type: String, default: '' }
}, { _id: false });

const reminderLogSchema = new mongoose.Schema({
  channel: { type: String, enum: ['email', 'whatsapp'], default: 'whatsapp' },
  status: { type: String, enum: ['sent', 'logged', 'failed'], default: 'logged' },
  sentAt: { type: Date, default: Date.now },
  note: { type: String, default: '' }
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true, 
    index: true 
  },
  invoiceNumber: { type: String, required: true },
  source: { type: String, default: 'pos' }, // 'pos' | 'add_sale' | 'import' | 'converted_draft' | 'converted_quotation' | 'recurring'
  printFormat: { type: String, enum: ['thermal', 'a4', ''], default: '' },
  recurringId: { type: String, default: '' },
  date: { type: Date, default: Date.now },
  dueDate: { type: Date, index: true },
  customer: {
    id: { type: String, default: '' },
    name: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    gstin: { type: String, default: '' },
    pan: { type: String, default: '' },
    address: { type: String, default: '' }
  },
  items: [invoiceItemSchema],
  subTotal: { type: Number, required: true },
  taxTotal: { type: Number, default: 0 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  discountType: { type: String, default: 'flat' },
  discountValue: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  shippingCharges: { type: Number, default: 0 },
  shippingDetails: { type: String, default: '' },
  shippingAddress: { type: String, default: '' },
  shippingStatus: { type: String, default: '' },
  deliveredTo: { type: String, default: '' },
  paymentTerm: { type: String, default: '' },
  grandTotal: { type: Number, required: true },
  paymentMode: { type: String, default: 'Cash' },
  paidAmount: { type: Number, default: 0 },
  dueAmount: { type: Number, default: 0 },
  creditLimitOverride: { type: Boolean, default: false },
  creditLimitApprovedBy: { type: String, default: '' },
  payments: [invoicePaymentSchema],
  returnedAmount: { type: Number, default: 0 },
  returnStatus: { type: String, default: '' },
  status: { type: String, default: 'COMPLETED' },
  lastReminderAt: { type: Date },
  reminderCount: { type: Number, default: 0 },
  reminderStatus: { type: String, default: '' },
  reminderLogs: [reminderLogSchema],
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

invoiceSchema.index({ userId: 1, invoiceNumber: 1 });
invoiceSchema.index({ userId: 1, createdAt: -1 });
invoiceSchema.index({ userId: 1, date: -1 });

const INVOICE_CACHE_NAMESPACES = ['dashboard'];

invoiceSchema.post('save', async function (doc) {
  await invalidateStoreCache(doc?.userId, INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('insertMany', async function (docs) {
  await invalidateStoreCache((docs || []).map((doc) => doc?.userId), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('findOneAndUpdate', async function (result) {
  await invalidateStoreCache(result?.userId || getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('findOneAndDelete', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('updateOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('updateMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('deleteOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});
invoiceSchema.post('deleteMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), INVOICE_CACHE_NAMESPACES);
});

export default mongoose.model('Invoice', invoiceSchema);
