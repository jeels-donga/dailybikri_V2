import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
  name: { 
    type: String, 
    required: [true, 'Name is required'], 
    trim: true 
  },
  username: { 
    type: String, 
    required: [true, 'Username is required'], 
    unique: true, 
    trim: true, 
    lowercase: true 
  },
  email: {
    type: String,
    default: '',
    trim: true,
    lowercase: true
  },
  clerkUserId: {
    type: String,
    default: '',
    trim: true
  },
  password: { 
    type: String, 
    required: function () {
      return !this.clerkUserId;
    },
    default: ''
  },
  role: { 
    type: String, 
    enum: ['superAdmin', 'admin', 'manager', 'cashier', 'accountant'], 
    default: 'cashier' 
  },
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  },
  phone: { 
    type: String, 
    default: '', 
    trim: true 
  },
  emailVerified: {
    type: Boolean,
    default: false
  },
  phoneVerified: {
    type: Boolean,
    default: false
  },
  isVerified: {
    type: Boolean,
    default: true
  },
  verifiedAt: {
    type: Date,
    default: null
  },
  isActive: { 
    type: Boolean, 
    default: true 
  },
  failedLoginAttempts: {
    type: Number,
    default: 0
  },
  lockUntil: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: (doc, ret) => {
      ret.id = ret._id.toString();
      delete ret._id;
      delete ret.__v;
      delete ret.password;
      delete ret.failedLoginAttempts;
      delete ret.lockUntil;
      return ret;
    }
  }
});

// Enforce unique email only for accounts with a non-empty email address
userSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: { email: { $type: 'string', $gt: '' } }
  }
);

// Enforce unique Clerk user ID when linked
userSchema.index(
  { clerkUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { clerkUserId: { $type: 'string', $gt: '' } }
  }
);

// Hash password before saving if modified (Mongoose async pre-save)
userSchema.pre('save', async function () {
  if (!this.password || !this.isModified('password') || this.$locals?.skipPasswordHash) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// Compare password helper
userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

export default mongoose.model('User', userSchema);
