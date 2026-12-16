import mongoose from 'mongoose';
import { getCacheUserIdFromQuery, invalidateStoreCache } from '../utils/cacheService.js';

const unitCostEntrySchema = new mongoose.Schema({
  id: { type: String, required: true },
  category: {
    type: String,
    enum: ['repair', 'parts', 'accessories', 'refurbish', 'other'],
    default: 'repair'
  },
  title: { type: String, required: true, trim: true },
  amount: { type: Number, required: true, default: 0 },
  date: { type: Date, default: Date.now },
  paymentMode: { type: String, default: 'Cash' },
  note: { type: String, default: '', trim: true }
}, { _id: false });

const unitHistoryEntrySchema = new mongoose.Schema({
  event: { type: String, required: true, trim: true },
  refId: { type: String, default: '' },
  refNumber: { type: String, default: '' },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '', trim: true }
}, { _id: false });

const inventoryUnitSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true,
    index: true
  },
  productName: { type: String, default: '', trim: true },
  variantId: { type: String, default: '', index: true },
  variantTitle: { type: String, default: '', trim: true },
  trackingType: {
    type: String,
    enum: ['serial', 'dual_serial', 'imei'],
    required: true
  },
  serialNumber: { type: String, required: true, trim: true },
  imei2: { type: String, default: '', trim: true },
  srNo: { type: String, default: '', trim: true },
  condition: {
    type: String,
    enum: ['new', 'used'],
    default: 'new'
  },
  batteryHealth: { type: Number, default: null },
  grade: {
    type: String,
    enum: ['A', 'B', 'C', ''],
    default: ''
  },
  seller: {
    name: { type: String, default: '', trim: true },
    phone: { type: String, default: '', trim: true },
    idProofType: { type: String, default: '', trim: true },
    idProofNumber: { type: String, default: '', trim: true }
  },
  purchaseCost: { type: Number, default: 0 },
  costs: { type: [unitCostEntrySchema], default: [] },
  repairCostTotal: { type: Number, default: 0 },
  totalCost: { type: Number, default: 0 },
  warrantyMonths: { type: Number, default: 0 },
  warrantyStartsOn: {
    type: String,
    enum: ['sale_date', 'purchase_date'],
    default: 'sale_date'
  },
  warrantyStartDate: { type: Date, default: null },
  warrantyEndDate: { type: Date, default: null },
  status: {
    type: String,
    enum: ['in_stock', 'sold', 'returned_to_supplier', 'damaged', 'in_repair'],
    default: 'in_stock',
    index: true
  },
  purchaseId: { type: String, default: '', index: true },
  purchaseNumber: { type: String, default: '' },
  purchaseDate: { type: Date, default: null },
  supplierId: { type: String, default: '' },
  supplierName: { type: String, default: '' },
  soldInvoiceId: { type: String, default: '', index: true },
  soldInvoiceNumber: { type: String, default: '' },
  soldDate: { type: Date, default: null },
  soldPrice: { type: Number, default: 0 },
  customerId: { type: String, default: '' },
  customerName: { type: String, default: '' },
  purchaseReturnId: { type: String, default: '' },
  purchaseReturnNumber: { type: String, default: '' },
  sellReturnId: { type: String, default: '' },
  sellReturnNumber: { type: String, default: '' },
  notes: { type: String, default: '', trim: true },
  history: { type: [unitHistoryEntrySchema], default: [] }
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

inventoryUnitSchema.index({ userId: 1, serialNumber: 1 }, { unique: true });
inventoryUnitSchema.index({ userId: 1, imei2: 1 });
inventoryUnitSchema.index({ userId: 1, srNo: 1 });
inventoryUnitSchema.index({ userId: 1, productId: 1, variantId: 1, status: 1 });

const UNIT_CACHE_NAMESPACES = ['products', 'dashboard'];

inventoryUnitSchema.post('save', async function (doc) {
  await invalidateStoreCache(doc?.userId, UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('insertMany', async function (docs) {
  await invalidateStoreCache((docs || []).map((doc) => doc?.userId), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('findOneAndUpdate', async function (result) {
  await invalidateStoreCache(result?.userId || getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('updateOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('updateMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('findOneAndDelete', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('deleteOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});
inventoryUnitSchema.post('deleteMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), UNIT_CACHE_NAMESPACES);
});

export default mongoose.model('InventoryUnit', inventoryUnitSchema);
