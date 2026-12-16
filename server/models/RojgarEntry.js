import mongoose from 'mongoose';

const rojgarEntrySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  workerId: { type: String, required: true, index: true },
  workerName: { type: String, default: '', trim: true },
  entryNumber: { type: String, default: '', index: true },
  date: { type: Date, default: Date.now, index: true },
  dateKey: { type: String, default: '', index: true }, // YYYY-MM-DD
  entryKind: {
    type: String,
    enum: ['OPENING', 'ATTENDANCE', 'BONUS', 'ADVANCE', 'PAYOUT', 'DEDUCTION'],
    required: true,
    index: true
  },
  // CREDIT increases payable owed to worker (Opening payable, Attendance wage, Bonus)
  // DEBIT reduces payable owed to worker (Upad/Advance, Salary Payout, Deduction)
  type: {
    type: String,
    enum: ['CREDIT', 'DEBIT'],
    required: true
  },
  attendanceStatus: {
    type: String,
    enum: ['', 'PRESENT', 'HALF_DAY', 'ABSENT', 'LEAVE'],
    default: ''
  },
  baseWage: { type: Number, default: 0, min: 0 },
  inTime: { type: String, default: '', trim: true }, // HH:MM
  outTime: { type: String, default: '', trim: true }, // HH:MM
  workedHours: { type: Number, default: 0, min: 0 },
  overtimeHours: { type: Number, default: 0, min: 0 },
  overtimeAmount: { type: Number, default: 0, min: 0 },
  amount: { type: Number, required: true, default: 0, min: 0 },
  paymentMode: { type: String, default: '' },
  accountId: { type: String, default: '' },
  accountName: { type: String, default: '', trim: true },
  referenceNumber: { type: String, default: '', trim: true },
  syncToBooks: { type: Boolean, default: false },
  linkedExpenseId: { type: String, default: '' },
  linkedExpenseNumber: { type: String, default: '' },
  note: { type: String, default: '', trim: true },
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

rojgarEntrySchema.index({ userId: 1, workerId: 1, date: -1 });
rojgarEntrySchema.index({ userId: 1, dateKey: 1, entryKind: 1 });

export default mongoose.model('RojgarEntry', rojgarEntrySchema);
