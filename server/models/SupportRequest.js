import mongoose from 'mongoose';

const supportRequestSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    email: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: 160
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: 30
    },
    storeName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160
    },
    topic: {
      type: String,
      default: 'General Support',
      trim: true,
      maxlength: 80
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    language: {
      type: String,
      enum: ['en', 'gu', 'hi'],
      default: 'en'
    },
    source: {
      type: String,
      enum: ['web', 'mobile'],
      default: 'web'
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'],
      default: 'OPEN',
      index: true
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

export default mongoose.model('SupportRequest', supportRequestSchema);
