import mongoose from 'mongoose';

const denominationSchema = new mongoose.Schema({
  n2000: { type: Number, default: 0 },
  n500: { type: Number, default: 0 },
  n200: { type: Number, default: 0 },
  n100: { type: Number, default: 0 },
  n50: { type: Number, default: 0 },
  n20: { type: Number, default: 0 },
  n10: { type: Number, default: 0 },
  coins: { type: Number, default: 0 }
}, { _id: false });

const dailyClosingSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  dateKey: { type: String, required: true }, // YYYY-MM-DD
  openingCash: { type: Number, default: 0 },
  cashInTotal: { type: Number, default: 0 },
  cashOutTotal: { type: Number, default: 0 },
  expectedClosingCash: { type: Number, default: 0 },
  countedCash: { type: Number, default: 0 },
  cashVariance: { type: Number, default: 0 },
  denominations: { type: denominationSchema, default: () => ({}) },
  openingBankTotal: { type: Number, default: 0 },
  bankInTotal: { type: Number, default: 0 },
  bankOutTotal: { type: Number, default: 0 },
  closingBankTotal: { type: Number, default: 0 },
  openingUpiTotal: { type: Number, default: 0 },
  upiInTotal: { type: Number, default: 0 },
  upiOutTotal: { type: Number, default: 0 },
  closingUpiTotal: { type: Number, default: 0 },
  totalClosingLiquidity: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['OPEN', 'CLOSED', 'VERIFIED'],
    default: 'CLOSED'
  },
  notes: { type: String, default: '', trim: true },
  closedByName: { type: String, default: '' },
  closedAt: { type: Date, default: Date.now }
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

dailyClosingSchema.index({ userId: 1, dateKey: 1 }, { unique: true });

export default mongoose.model('DailyClosing', dailyClosingSchema);
