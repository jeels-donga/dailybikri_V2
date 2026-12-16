import mongoose from 'mongoose';

const financialAccountSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  accountType: {
    type: String,
    enum: ['CASH', 'BANK', 'UPI'],
    required: true,
    index: true
  },
  name: { type: String, required: true, trim: true },
  // Bank Account Fields
  bankName: { type: String, default: '', trim: true },
  accountNumber: { type: String, default: '', trim: true },
  ifscCode: { type: String, default: '', trim: true },
  branchName: { type: String, default: '', trim: true },
  bankAccountType: {
    type: String,
    enum: ['CURRENT', 'SAVINGS', 'OD', 'CC', ''],
    default: 'CURRENT'
  },
  // UPI Account Fields
  upiId: { type: String, default: '', trim: true },
  upiProvider: { type: String, default: '', trim: true },
  linkedBankAccountId: { type: String, default: '' },
  // Balance & Metadata
  openingBalance: { type: Number, default: 0 },
  currentBalance: { type: Number, default: 0 },
  isDefault: { type: Boolean, default: false },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  notes: { type: String, default: '', trim: true }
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

financialAccountSchema.index({ userId: 1, accountType: 1, name: 1 });

export default mongoose.model('FinancialAccount', financialAccountSchema);
