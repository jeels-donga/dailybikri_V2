import mongoose from 'mongoose';

const expenseSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  expenseNumber: { type: String, required: true, index: true },
  title: { type: String, required: true, trim: true },
  categoryId: { type: String, default: '', index: true },
  categoryName: { type: String, default: 'General', index: true, trim: true },
  vendorName: { type: String, default: '', trim: true },
  supplierId: { type: String, default: '' },
  date: { type: Date, default: Date.now, index: true },
  amount: { type: Number, required: true, default: 0 },
  baseAmount: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  totalAmount: { type: Number, required: true, default: 0 },
  paymentMode: {
    type: String,
    enum: ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Petty Cash'],
    default: 'Cash'
  },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '', trim: true },
  paymentStatus: {
    type: String,
    enum: ['PAID', 'PENDING', 'PARTIAL'],
    default: 'PAID'
  },
  paidAmount: { type: Number, default: 0 },
  dueAmount: { type: Number, default: 0 },
  referenceNumber: { type: String, default: '', trim: true },
  receiptUrl: { type: String, default: '', trim: true },
  isRecurringGenerated: { type: Boolean, default: false },
  recurringExpenseId: { type: String, default: '' },
  tags: [{ type: String }],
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

expenseSchema.index({ userId: 1, date: -1, createdAt: -1 });
expenseSchema.index({ userId: 1, expenseNumber: 1 });

export default mongoose.model('Expense', expenseSchema);
