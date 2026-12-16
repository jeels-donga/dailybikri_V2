import mongoose from 'mongoose';
import { getCacheUserIdFromQuery, invalidateStoreCache } from '../utils/cacheService.js';

const settingsSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true, 
    unique: true 
  },
  storeName: { type: String, default: '' },
  tagline: { type: String, default: '' },
  businessType: { type: String, default: '', trim: true },
  businessCategory: { type: String, default: '', trim: true },
  logoUrl: { type: String, default: '' },
  email: { type: String, default: '' },
  gstin: { type: String, default: '' },
  pan: { type: String, default: '' },
  website: { type: String, default: '' },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  upiVpa: { type: String, default: '' },
  invoiceTerms: { type: String, default: '' },
  currency: { type: String, default: '₹' },
  printerPaperWidth: { type: String, default: '58mm' },
  invoicePrefix: { type: String, default: 'INV' },
  invoiceCounter: { type: Number, default: 1000 },
  purchasePrefix: { type: String, default: 'PUR' },
  purchaseCounter: { type: Number, default: 1000 },
  expensePrefix: { type: String, default: 'EXP' },
  expenseCounter: { type: Number, default: 1000 },
  cashBankPrefix: { type: String, default: 'CBT' },
  cashBankCounter: { type: Number, default: 1000 },
  journalPrefix: { type: String, default: 'JV' },
  journalCounter: { type: Number, default: 1000 },
  notePrefix: { type: String, default: 'ACN' },
  noteCounter: { type: Number, default: 1000 },
  rojgarPrefix: { type: String, default: 'ROJ' },
  rojgarCounter: { type: Number, default: 1000 },
  employeePrefix: { type: String, default: 'EMP' },
  employeeCounter: { type: Number, default: 1000 },
  autoReminderEnabled: { type: Boolean, default: true },
  autoReminderDaysAfterDue: { type: Number, default: 3 },
  autoReminderCooldownDays: { type: Number, default: 7 },
  enableSerialTracking: { type: Boolean, default: false },
  themeColor: { type: String, default: '#022159' },
  themeVersion: { type: Number },
  themeMode: { type: String, enum: ['light', 'dark', 'system'], default: 'light' },
  language: { type: String, enum: ['en', 'gu', 'hi'], default: 'en' }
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

const invalidateSettingsCache = async (storeUserId) => {
  await invalidateStoreCache(storeUserId, ['settings']);
};

settingsSchema.post('save', async function (doc) {
  await invalidateSettingsCache(doc?.userId);
});
settingsSchema.post('findOneAndUpdate', async function (result) {
  await invalidateSettingsCache(result?.userId || getCacheUserIdFromQuery(this));
});
settingsSchema.post('updateOne', async function () {
  await invalidateSettingsCache(getCacheUserIdFromQuery(this));
});
settingsSchema.post('updateMany', async function () {
  await invalidateSettingsCache(getCacheUserIdFromQuery(this));
});
settingsSchema.post('findOneAndDelete', async function () {
  await invalidateSettingsCache(getCacheUserIdFromQuery(this));
});
settingsSchema.post('deleteOne', async function () {
  await invalidateSettingsCache(getCacheUserIdFromQuery(this));
});
settingsSchema.post('deleteMany', async function () {
  await invalidateSettingsCache(getCacheUserIdFromQuery(this));
});

export default mongoose.model('Settings', settingsSchema);
