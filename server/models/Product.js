import mongoose from 'mongoose';
import { getCacheUserIdFromQuery, invalidateStoreCache } from '../utils/cacheService.js';

const optionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: ['text', 'color'], default: 'text' },
  choices: [{ type: String, trim: true }]
}, { _id: false });

const variantSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true, trim: true },
  options: { type: mongoose.Schema.Types.Mixed, default: {} },
  optionKey: { type: String, default: '', trim: true },
  barcode: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true },
  originalPrice: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  discountType: { type: String, default: 'percent' },
  sellingPrice: { type: Number, required: true },
  stock: { type: Number, default: 0 },
  openingStock: { type: Number, default: 0 },
  trackQuantity: { type: Boolean, default: true },
  costPrice: { type: Number, default: 0 },
  warrantyMonths: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true }
}, { _id: false });

const productSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true,
    index: true 
  },
  barcode: { type: String, required: true, trim: true },
  sku: { type: String, default: '', trim: true },
  name: { type: String, required: true, trim: true },
  productType: {
    type: String,
    enum: ['physical', 'service', 'license', 'digital'],
    default: 'physical',
    index: true
  },
  photoUrl: { type: String, default: '' },
  photoUrls: { type: [String], default: [] },
  description: { type: String, default: '', trim: true },
  keyHighlights: { type: [String], default: [] },
  hasVariants: { type: Boolean, default: false },
  options: { type: [optionSchema], default: [] },
  variants: { type: [variantSchema], default: [] },
  excludedVariantKeys: { type: [String], default: [] },
  trackingType: { type: String, enum: ['none', 'serial', 'dual_serial', 'imei'], default: 'none' },
  defaultWarrantyMonths: { type: Number, default: 0 },
  warrantyStartsOn: { type: String, enum: ['sale_date', 'purchase_date'], default: 'sale_date' },
  originalPrice: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  discountType: { type: String, enum: ['flat', 'percent'], default: 'flat' },
  sellingPrice: { type: Number, required: true },
  costPrice: { type: Number, default: 0 },
  wholesalePrice: { type: Number, default: 0 },
  stock: { type: Number, default: 0 },
  openingStock: { type: Number, default: 0 },
  openingStockDate: { type: Date, default: null },
  trackQuantity: { type: Boolean, default: true },
  minStockAlert: { type: Number, default: 10 },
  unit: { type: String, default: 'pcs', trim: true },
  gstRate: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: true },
  taxType: { type: String, enum: ['exclusive', 'inclusive'], default: 'inclusive' },
  hsnCode: { type: String, default: '9999', trim: true },
  category: { type: String, default: 'General', trim: true },
  badge: { type: String, default: '', trim: true },
  manufactureDate: { type: String, default: '', trim: true },
  expiryDate: { type: String, default: '', trim: true },
  processingTime: { type: Number, default: 0 },
  weight: { type: Number, default: 0 },
  length: { type: Number, default: 0 },
  breadth: { type: Number, default: 0 },
  height: { type: Number, default: 0 }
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

productSchema.index({ userId: 1, barcode: 1 });
productSchema.index({ userId: 1, sku: 1 });
productSchema.index({ userId: 1, productType: 1 });
productSchema.index({ userId: 1, createdAt: -1 });

const PRODUCT_CACHE_NAMESPACES = ['products', 'dashboard'];

productSchema.post('save', async function (doc) {
  await invalidateStoreCache(doc?.userId, PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('insertMany', async function (docs) {
  await invalidateStoreCache((docs || []).map((doc) => doc?.userId), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('findOneAndUpdate', async function (result) {
  await invalidateStoreCache(result?.userId || getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('findOneAndDelete', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('updateOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('updateMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('deleteOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});
productSchema.post('deleteMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), PRODUCT_CACHE_NAMESPACES);
});

export default mongoose.model('Product', productSchema);
