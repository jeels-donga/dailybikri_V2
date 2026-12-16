import mongoose from 'mongoose';

const pendingRegistrationSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  username: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    index: true
  },
  clerkUserId: {
    type: String,
    default: '',
    trim: true,
    index: true
  },
  phone: {
    type: String,
    default: '',
    trim: true
  },
  passwordHash: {
    type: String,
    default: ''
  },
  emailVerified: {
    type: Boolean,
    default: false
  },
  mobileVerified: {
    type: Boolean,
    default: false
  },
  requestedRole: {
    type: String,
    enum: ['admin'],
    default: 'admin'
  },
  approvalStatus: {
    type: String,
    enum: ['pending', 'rejected'],
    default: 'pending',
    index: true
  },
  otpVerifiedAt: {
    type: Date,
    default: null
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewedAt: {
    type: Date,
    default: null
  },
  rejectionReason: {
    type: String,
    default: '',
    trim: true
  },
  expiresAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Auto-remove stale unverified registration requests after 24 hours
pendingRegistrationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Guarantee active pending registrations cannot share a username
pendingRegistrationSchema.index(
  { username: 1 },
  {
    name: 'pending_unique_username',
    unique: true,
    partialFilterExpression: { approvalStatus: 'pending' }
  }
);

export default mongoose.model('PendingRegistration', pendingRegistrationSchema);
