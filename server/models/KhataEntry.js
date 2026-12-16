import mongoose from 'mongoose';

const khataEntrySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  customerId: { type: String, required: true },
  date: { type: Date, default: Date.now },
  type: { type: String, enum: ['DEBIT', 'CREDIT'], required: true },
  amount: { type: Number, required: true },
  referenceInvoice: { type: String, default: '' },
  note: { type: String, default: '' },
  paymentMode: { type: String, default: '' },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '' },
  customerName: { type: String, default: '' }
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

export default mongoose.model('KhataEntry', khataEntrySchema);
