import mongoose from 'mongoose';
import { getCacheUserIdFromQuery, invalidateStoreCache } from '../utils/cacheService.js';

const customerSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    index: true 
  },
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  email: { type: String, default: '', trim: true },
  gstin: { type: String, default: '', trim: true },
  pan: { type: String, default: '', trim: true },
  address: { type: String, default: '', trim: true },
  balance: { type: Number, default: 0 },
  creditLimit: { type: Number, default: 0, min: 0 },
  lastTransactionDate: { type: Date, default: Date.now }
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

customerSchema.index({ userId: 1, updatedAt: -1 });

const CUSTOMER_CACHE_NAMESPACES = ['dashboard'];

customerSchema.post('save', async function (doc) {
  await invalidateStoreCache(doc?.userId, CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('findOneAndUpdate', async function (result) {
  await invalidateStoreCache(result?.userId || getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('findOneAndDelete', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('updateOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('updateMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('deleteOne', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});
customerSchema.post('deleteMany', async function () {
  await invalidateStoreCache(getCacheUserIdFromQuery(this), CUSTOMER_CACHE_NAMESPACES);
});

export default mongoose.model('Customer', customerSchema);
