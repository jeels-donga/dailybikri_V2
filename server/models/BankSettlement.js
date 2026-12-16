import mongoose from 'mongoose';

const candidateSchema = new mongoose.Schema({
  invoiceId: { type: String, default: '' },
  invoiceNumber: { type: String, default: '' },
  customerName: { type: String, default: '' },
  dueAmount: { type: Number, default: 0 },
  grandTotal: { type: Number, default: 0 },
  score: { type: Number, default: 0 },
  reasons: [{ type: String }]
}, { _id: false });

const bankSettlementSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  batchId: { type: String, default: '' },
  source: { type: String, default: 'csv' }, // 'csv' | 'xlsx' | 'upi' | 'razorpay' | 'manual'
  txnDate: { type: Date, required: true, default: Date.now },
  utr: { type: String, default: '', trim: true },
  description: { type: String, default: '', trim: true },
  payerName: { type: String, default: '', trim: true },
  payerPhone: { type: String, default: '', trim: true },
  upiId: { type: String, default: '', trim: true },
  amount: { type: Number, required: true },
  status: {
    type: String,
    enum: ['UNMATCHED', 'SUGGESTED', 'RECONCILED', 'IGNORED'],
    default: 'UNMATCHED',
    index: true
  },
  matchedInvoiceId: { type: String, default: '' },
  matchedInvoiceNumber: { type: String, default: '' },
  matchConfidence: { type: Number, default: 0 },
  matchReasons: [{ type: String }],
  candidates: [candidateSchema],
  reconciledAt: { type: Date }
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

bankSettlementSchema.index({ userId: 1, utr: 1 });

export default mongoose.model('BankSettlement', bankSettlementSchema);
