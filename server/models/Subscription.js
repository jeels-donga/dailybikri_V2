import mongoose from 'mongoose';

const subscriptionHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true }, // 'trial_started' | 'plan_activated' | 'trial_extended' | 'status_updated'
    planTier: { type: String, default: 'trial' },
    billingCycle: { type: String, default: 'trial_15d' },
    priceInr: { type: Number, default: 0 },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, default: '' },
    paymentReference: { type: String, default: '' },
    note: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true
    },
    planTier: {
      type: String,
      enum: ['trial', 'base', 'standard', 'enterprise'],
      default: 'trial'
    },
    billingCycle: {
      type: String,
      enum: ['trial_15d', '3m', '6m', '12m'],
      default: 'trial_15d'
    },
    priceInr: {
      type: Number,
      default: 0
    },
    status: {
      type: String,
      enum: ['trial', 'active', 'expired', 'cancelled'],
      default: 'trial'
    },
    trialDays: {
      type: Number,
      default: 15
    },
    trialStartsAt: {
      type: Date,
      default: Date.now
    },
    trialEndsAt: {
      type: Date,
      required: true
    },
    startsAt: {
      type: Date,
      default: Date.now
    },
    endsAt: {
      type: Date,
      required: true
    },
    activatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    activatedAt: {
      type: Date,
      default: null
    },
    paymentReference: {
      type: String,
      default: '',
      trim: true
    },
    notes: {
      type: String,
      default: '',
      trim: true
    },
    history: {
      type: [subscriptionHistorySchema],
      default: []
    }
  },
  {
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
  }
);

export default mongoose.model('Subscription', subscriptionSchema);
