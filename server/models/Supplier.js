import mongoose from 'mongoose';

const supplierSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: { type: String, required: true, trim: true },
  companyName: { type: String, default: '', trim: true },
  contactPerson: { type: String, default: '', trim: true },
  phone: { type: String, default: '', trim: true },
  altPhone: { type: String, default: '', trim: true },
  email: { type: String, default: '', trim: true },
  gstin: { type: String, default: '', trim: true },
  pan: { type: String, default: '', trim: true },
  address: { type: String, default: '', trim: true },
  city: { type: String, default: '', trim: true },
  state: { type: String, default: '', trim: true },
  pincode: { type: String, default: '', trim: true },
  paymentTerms: { type: String, default: 'Due on Receipt', trim: true },
  creditLimit: { type: Number, default: 0 },
  bankName: { type: String, default: '', trim: true },
  accountNumber: { type: String, default: '', trim: true },
  ifscCode: { type: String, default: '', trim: true },
  upiId: { type: String, default: '', trim: true },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  notes: { type: String, default: '', trim: true },
  openingBalance: { type: Number, default: 0 },
  balance: { type: Number, default: 0 }, // Positive = Payable owed to Supplier
  lastTransactionDate: { type: Date, default: Date.now }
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

supplierSchema.index({ userId: 1, name: 1 });

export default mongoose.model('Supplier', supplierSchema);
