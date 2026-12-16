import mongoose from 'mongoose';

const accountNoteSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  noteNumber: { type: String, required: true, index: true },
  noteType: {
    type: String,
    enum: ['DEBIT_NOTE', 'CREDIT_NOTE'],
    required: true,
    index: true
  },
  partyType: {
    type: String,
    enum: ['CUSTOMER', 'SUPPLIER'],
    required: true
  },
  partyId: { type: String, default: '' },
  partyName: { type: String, required: true, trim: true },
  date: { type: Date, default: Date.now, index: true },
  referenceDocNumber: { type: String, default: '', trim: true },
  subTotal: { type: Number, required: true, default: 0 },
  gstRate: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true, default: 0 },
  isTaxInclusive: { type: Boolean, default: false },
  reason: { type: String, default: '', trim: true },
  notes: { type: String, default: '', trim: true },
  adjustPartyLedger: { type: Boolean, default: true },
  status: { type: String, enum: ['ACTIVE', 'SETTLED', 'CANCELLED'], default: 'ACTIVE' },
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

accountNoteSchema.index({ userId: 1, date: -1, createdAt: -1 });

export default mongoose.model('AccountNote', accountNoteSchema);
