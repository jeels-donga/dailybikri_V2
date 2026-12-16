import mongoose from 'mongoose';

const journalLineSchema = new mongoose.Schema({
  accountId: { type: String, default: '' },
  accountCode: { type: String, required: true, trim: true },
  accountName: { type: String, required: true, trim: true },
  accountType: { type: String, default: 'EXPENSE' },
  debit: { type: Number, default: 0, min: 0 },
  credit: { type: Number, default: 0, min: 0 },
  description: { type: String, default: '', trim: true }
}, { _id: false });

const journalEntrySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  entryNumber: { type: String, required: true, index: true },
  date: { type: Date, default: Date.now, index: true },
  narration: { type: String, required: true, trim: true },
  referenceNumber: { type: String, default: '', trim: true },
  lines: [journalLineSchema],
  totalDebit: { type: Number, required: true, default: 0 },
  totalCredit: { type: Number, required: true, default: 0 },
  status: { type: String, enum: ['POSTED', 'VOID'], default: 'POSTED' },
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

journalEntrySchema.index({ userId: 1, date: -1, createdAt: -1 });

export default mongoose.model('JournalEntry', journalEntrySchema);
