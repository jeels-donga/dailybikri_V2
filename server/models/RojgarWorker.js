import mongoose from 'mongoose';

const rojgarWorkerSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  employeeCode: { type: String, default: '', trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, default: '', trim: true },
  roleTitle: { type: String, default: 'Helper', trim: true },
  department: { type: String, default: '', trim: true },
  gender: {
    type: String,
    enum: ['', 'MALE', 'FEMALE', 'OTHER'],
    default: ''
  },
  bloodGroup: { type: String, default: '', trim: true },
  birthDate: { type: Date, default: null },
  anniversaryDate: { type: Date, default: null },
  address: { type: String, default: '', trim: true },
  photoUrl: { type: String, default: '' },
  isConsultant: { type: Boolean, default: false },

  wageType: {
    type: String,
    enum: ['DAILY', 'MONTHLY', 'HOURLY'],
    default: 'DAILY'
  },
  wageRate: { type: Number, required: true, default: 0, min: 0 },
  monthlyWorkingDays: { type: Number, default: 30, min: 1, max: 31 },
  salaryPaymentMode: { type: String, default: 'Cash' },
  salaryAccountId: { type: String, default: '' },
  salaryAccountName: { type: String, default: '', trim: true },

  shiftName: { type: String, default: 'General', trim: true },
  shiftInTime: { type: String, default: '09:00' },
  shiftOutTime: { type: String, default: '18:00' },
  noAttendanceCheck: { type: Boolean, default: false },
  allowedLateMinutes: { type: Number, default: 0, min: 0, max: 240 },
  allowedEarlyMinutes: { type: Number, default: 0, min: 0, max: 240 },

  panNo: { type: String, default: '', trim: true, uppercase: true },
  aadhaarNo: { type: String, default: '', trim: true },
  uanNo: { type: String, default: '', trim: true },
  pfNo: { type: String, default: '', trim: true },
  esicNo: { type: String, default: '', trim: true },
  pfJoiningDate: { type: Date, default: null },

  bankName: { type: String, default: '', trim: true },
  bankAccountHolder: { type: String, default: '', trim: true },
  bankAccountNumber: { type: String, default: '', trim: true },
  bankIfsc: { type: String, default: '', trim: true, uppercase: true },
  bankBranch: { type: String, default: '', trim: true },

  ptEnabled: { type: Boolean, default: false },
  ptAmount: { type: Number, default: 200, min: 0 },
  pfEnabled: { type: Boolean, default: false },
  pfPercent: { type: Number, default: 12, min: 0, max: 100 },
  pfWageCeiling: { type: Number, default: 15000, min: 0 },
  tdsEnabled: { type: Boolean, default: false },
  tdsPercent: { type: Number, default: 0, min: 0, max: 100 },
  esicEnabled: { type: Boolean, default: false },
  esicPercent: { type: Number, default: 0.75, min: 0, max: 100 },
  esicWageCeiling: { type: Number, default: 21000, min: 0 },
  loanEnabled: { type: Boolean, default: false },
  loanInstallment: { type: Number, default: 0, min: 0 },

  joiningDate: { type: Date, default: Date.now },
  openingBalance: { type: Number, default: 0 },
  balance: { type: Number, default: 0 }, // Positive = Payable owed to worker; Negative = Advance (Upad) recoverable
  status: {
    type: String,
    enum: ['ACTIVE', 'INACTIVE'],
    default: 'ACTIVE'
  },
  notes: { type: String, default: '', trim: true },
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

rojgarWorkerSchema.index({ userId: 1, name: 1 });
rojgarWorkerSchema.index({ userId: 1, status: 1 });
rojgarWorkerSchema.index(
  { userId: 1, employeeCode: 1 },
  { unique: true, partialFilterExpression: { employeeCode: { $gt: '' } } }
);

export default mongoose.model('RojgarWorker', rojgarWorkerSchema);
