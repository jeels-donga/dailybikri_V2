import mongoose from 'mongoose';

export const ATTACHMENT_PARENT_TYPES = ['PURCHASE', 'EXPENSE'];
export const ATTACHMENT_KINDS = ['BILL', 'INVOICE', 'RECEIPT', 'OTHER'];

const attachmentSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  parentType: {
    type: String,
    enum: ATTACHMENT_PARENT_TYPES,
    required: true,
    index: true
  },
  parentId: { type: String, required: true, index: true },
  kind: {
    type: String,
    enum: ATTACHMENT_KINDS,
    default: 'BILL'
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

attachmentSchema.index({ userId: 1, parentType: 1, parentId: 1, createdAt: 1 });

export default mongoose.model('Attachment', attachmentSchema);
