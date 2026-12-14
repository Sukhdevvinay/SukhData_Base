const mongoose = require('mongoose');
const uploadSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fileName: { type: String, required: true },
  fileSize: { type: Number, required: true },
  mimeType: { type: String, default: 'application/octet-stream' },
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null },
  uploadId: { type: String, required: true, unique: true },
  s3UploadId: { type: String, default: null },
  storageKey: { type: String, default: null },
  uploadedChunks: { type: [Number], default: [] },
  totalChunks: { type: Number, required: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 60 * 60 * 1000) }
}, { timestamps: true });
module.exports = mongoose.model('UploadSession', uploadSessionSchema);
