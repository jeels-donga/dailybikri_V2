import mongoose from 'mongoose';

const cashBankTransactionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  entryNumber: { type: String, required: true, index: true },
  txnType: {
    type: String,
    enum: [
      'CASH_IN',
      'CASH_OUT',
      'BANK_DEPOSIT',
      'BANK_WITHDRAWAL',
      'TRANSFER',
      'UPI_SETTLEMENT',
      'ADJUSTMENT'
    ],
    required: true,
    index: true
  },
  direction: {
    type: String,
    enum: ['IN', 'OUT', 'TRANSFER'],
    default: 'IN'
  },
  date: { type: Date, default: Date.now, index: true },
  amount: { type: Number, required: true, min: 0 },
  accountId: { type: String, default: '', index: true },
  accountName: { type: String, default: '', trim: true },
  targetAccountId: { type: String, default: '' },
  targetAccountName: { type: String, default: '', trim: true },
  paymentMode: { type: String, default: 'Cash', trim: true },
  partyName: { type: String, default: '', trim: true },
  category: { type: String, default: '', trim: true },
  referenceNumber: { type: String, default: '', trim: true },
  notes: { type: String, default: '', trim: true },
  createdByName: { type: String, default: '' }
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

cashBankTransactionSchema.index({ userId: 1, date: -1, createdAt: -1 });

export default mongoose.model('CashBankTransaction', cashBankTransactionSchema);
