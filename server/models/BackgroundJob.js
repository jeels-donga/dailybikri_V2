import mongoose from 'mongoose';

const backgroundJobSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    index: true
  },
  status: {
    type: String,
    enum: ['queued', 'running', 'completed', 'failed'],
    default: 'queued',
    index: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  payload: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  attempts: {
    type: Number,
    default: 0
  },
  maxAttempts: {
    type: Number,
    default: 3
  },
  lastError: {
    type: String,
    default: ''
  },
  result: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  startedAt: {
    type: Date,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  qstashMessageId: {
    type: String,
    default: ''
  }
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

backgroundJobSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('BackgroundJob', backgroundJobSchema);
