import mongoose from 'mongoose';

const ledgerAccountSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  code: { type: String, required: true, trim: true },
  name: { type: String, required: true, trim: true },
  accountType: {
    type: String,
    enum: ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'],
    required: true,
    index: true
  },
  subGroup: { type: String, default: 'General', trim: true },
  normalBalance: {
    type: String,
    enum: ['DEBIT', 'CREDIT'],
    default: 'DEBIT'
  },
  openingBalance: { type: Number, default: 0 },
  description: { type: String, default: '', trim: true },
  isSystem: { type: Boolean, default: false },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' }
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

ledgerAccountSchema.index({ userId: 1, code: 1 }, { unique: true });

export default mongoose.model('LedgerAccount', ledgerAccountSchema);
