import mongoose from 'mongoose';

const expenseCategorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: { type: String, required: true, trim: true },
  color: { type: String, default: '#4f46e5', trim: true },
  icon: { type: String, default: 'Receipt', trim: true },
  description: { type: String, default: '', trim: true },
  monthlyBudget: { type: Number, default: 0 },
  isTaxDeductible: { type: Boolean, default: true },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  isDefault: { type: Boolean, default: false }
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

expenseCategorySchema.index({ userId: 1, name: 1 });

export default mongoose.model('ExpenseCategory', expenseCategorySchema);
