import mongoose from 'mongoose';

const supplierLedgerEntrySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  supplierId: { type: String, required: true, index: true },
  date: { type: Date, default: Date.now },
  // CREDIT increases payable to supplier (purchase credit / opening payable)
  // DEBIT reduces payable to supplier (payment made / purchase return debit note)
  type: { type: String, enum: ['CREDIT', 'DEBIT'], required: true },
  entryKind: {
    type: String,
    enum: ['OPENING', 'PURCHASE', 'PAYMENT', 'RETURN', 'ADJUSTMENT'],
    default: 'ADJUSTMENT'
  },
  amount: { type: Number, required: true },
  referenceNumber: { type: String, default: '' },
  purchaseId: { type: String, default: '' },
  paymentMethod: { type: String, default: '' },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '' },
  utr: { type: String, default: '' },
  note: { type: String, default: '' }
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

supplierLedgerEntrySchema.index({ userId: 1, supplierId: 1, date: -1 });

export default mongoose.model('SupplierLedgerEntry', supplierLedgerEntrySchema);
