import mongoose from 'mongoose';

const paymentAllocationSchema = new mongoose.Schema({
  purchaseId: { type: String, default: '' },
  purchaseNumber: { type: String, default: '' },
  amount: { type: Number, required: true, default: 0 }
}, { _id: false });

const purchasePaymentSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  paymentNumber: { type: String, required: true },
  date: { type: Date, default: Date.now },
  supplierId: { type: String, default: 'walk-in', index: true },
  supplierName: { type: String, default: 'Walk-in Supplier' },
  supplierPhone: { type: String, default: '' },
  purchaseId: { type: String, default: '' },
  purchaseNumber: { type: String, default: '' },
  amount: { type: Number, required: true },
  method: { type: String, default: 'Cash' },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '' },
  utr: { type: String, default: '' },
  reference: { type: String, default: '' },
  note: { type: String, default: '' },
  source: { type: String, default: 'payment' }, // 'entry' | 'payment'
  allocations: [paymentAllocationSchema]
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

purchasePaymentSchema.index({ userId: 1, paymentNumber: 1 });

export default mongoose.model('PurchasePayment', purchasePaymentSchema);
