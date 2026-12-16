import mongoose from 'mongoose';

const subscriptionRequestSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    storeName: { type: String, default: '', trim: true },
    ownerName: { type: String, default: '', trim: true },
    ownerUsername: { type: String, default: '', trim: true },
    ownerEmail: { type: String, default: '', trim: true },
    ownerPhone: { type: String, default: '', trim: true },
    planTier: {
      type: String,
      enum: ['base', 'standard', 'enterprise'],
      required: true
    },
    billingCycle: {
      type: String,
      enum: ['3m', '6m', '12m'],
      required: true
    },
    priceInr: {
      type: Number,
      required: true
    },
    durationMonths: {
      type: Number,
      required: true
    },
    durationDays: {
      type: Number,
      required: true
    },
    paymentReference: {
      type: String,
      default: '',
      trim: true
    },
    note: {
      type: String,
      default: '',
      trim: true
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      default: 'pending',
      index: true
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

export default mongoose.model('SubscriptionRequest', subscriptionRequestSchema);
