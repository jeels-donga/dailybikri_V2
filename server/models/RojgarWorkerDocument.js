import mongoose from 'mongoose';

const rojgarWorkerDocumentSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  workerId: { type: String, required: true, index: true },
  kind: {
    type: String,
    enum: ['AADHAAR', 'PAN', 'BANK', 'OTHER'],
    default: 'OTHER'
  },
  name: { type: String, default: '', trim: true },
  fileName: { type: String, default: '', trim: true },
  mimeType: { type: String, default: '', trim: true },
  dataUrl: { type: String, default: '' },
  s3Key: { type: String, default: '', trim: true },
  storageProvider: { type: String, enum: ['inline', 's3'], default: 'inline' },
  size: { type: Number, default: 0, min: 0 }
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

rojgarWorkerDocumentSchema.index({ userId: 1, workerId: 1, createdAt: -1 });

export default mongoose.model('RojgarWorkerDocument', rojgarWorkerDocumentSchema);
