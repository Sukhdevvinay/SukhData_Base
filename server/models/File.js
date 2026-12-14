const mongoose = require('mongoose');
const fileSchema = new mongoose.Schema({
  name: { type: String, required: true },
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  size: { type: Number, required: true },
  mimeType: { type: String, required: true },
  storagePath: { type: String, required: true },
  storageProvider: { type: String, enum: ['local', 's3'], default: 'local' },
  uniqueIdentifier: { type: String },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null }
}, { timestamps: true });
fileSchema.index({ parentId: 1, ownerId: 1 });
fileSchema.index({ ownerId: 1, isDeleted: 1 });
module.exports = mongoose.model('File', fileSchema);
