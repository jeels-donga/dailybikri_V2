import mongoose from 'mongoose';

const recurringExpenseSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  templateName: { type: String, required: true, trim: true },
  title: { type: String, required: true, trim: true },
  categoryId: { type: String, default: '' },
  categoryName: { type: String, default: 'General', trim: true },
  vendorName: { type: String, default: '', trim: true },
  supplierId: { type: String, default: '' },
  amount: { type: Number, required: true, default: 0 },
  baseAmount: { type: Number, default: 0 },
  gstRate: { type: Number, default: 0 },
  gstAmount: { type: Number, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  totalAmount: { type: Number, required: true, default: 0 },
  paymentMode: {
    type: String,
    enum: ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Petty Cash'],
    default: 'Bank Transfer'
  },
  autoMarkPaid: { type: Boolean, default: true },
  frequency: {
    type: String,
    enum: ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'],
    default: 'monthly'
  },
  intervalCount: { type: Number, default: 1 },
  startDate: { type: Date, default: Date.now },
  nextRunDate: { type: Date, required: true, default: Date.now, index: true },
  endDate: { type: Date },
  maxOccurrences: { type: Number },
  generatedCount: { type: Number, default: 0 },
  lastRunAt: { type: Date },
  lastExpenseId: { type: String, default: '' },
  lastExpenseNumber: { type: String, default: '' },
  status: {
    type: String,
    enum: ['ACTIVE', 'PAUSED', 'COMPLETED'],
    default: 'ACTIVE',
    index: true
  },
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

recurringExpenseSchema.index({ userId: 1, status: 1, nextRunDate: 1 });

export default mongoose.model('RecurringExpense', recurringExpenseSchema);
