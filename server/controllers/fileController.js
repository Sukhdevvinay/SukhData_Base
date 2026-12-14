const File = require('../models/File');
const User = require('../models/User');
const UploadSession = require('../models/UploadSession');
const Permission = require('../models/Permission');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');
const { createMultipart, signPart, completeMultipart, abortMultipart, signedDownload } = require('../services/s3Service');
const Folder = require('../models/Folder');
const cache = require('../services/cacheService');

const CHUNK_SIZE = 10 * 1024 * 1024;
const initUploadSession = async (req, res) => {
  try {
    const { fileName, fileSize, parentId, mimeType } = req.body;
    if (!fileName || !Number.isSafeInteger(Number(fileSize)) || Number(fileSize) <= 0) return res.status(400).json({ message: 'Valid fileName and fileSize are required' });
    if (Number(fileSize) > 5 * 1024 * 1024 * 1024) return res.status(400).json({ message: 'Maximum file size is 5 GB' });
    if (req.user.storageUsed + Number(fileSize) > req.user.storageLimit) return res.status(400).json({ message: 'Storage quota exceeded' });
    if (parentId) {
      const parent = await Folder.findOne({ _id: parentId, ownerId: req.user._id, isDeleted: false });
      if (!parent) return res.status(404).json({ message: 'Parent folder not found' });
    }
    const uploadId = uuidv4();
    const key = 'users/' + req.user._id + '/files/' + uuidv4();
    const totalChunks = Math.ceil(Number(fileSize) / CHUNK_SIZE);
    const s3UploadId = await createMultipart({ key, contentType: mimeType || 'application/octet-stream', metadata: { ownerid: String(req.user._id) } });
    const session = await UploadSession.create({ userId: req.user._id, fileName: String(fileName).split(/[\\/]/).pop(), fileSize: Number(fileSize), mimeType: mimeType || 'application/octet-stream', parentId: parentId || null, uploadId, totalChunks, s3UploadId, storageKey: key });
    res.status(201).json({ sessionId: session._id, uploadId, chunkSize: CHUNK_SIZE, totalChunks });
  } catch (error) {
    console.error('Upload initialization failed:', error);
    res.status(500).json({ message: error.message.includes('AWS_S3_BUCKET') ? error.message : 'Unable to initialize upload' });
  }
};
const getPartUrls = async (req, res) => {
  try {
    const { uploadId, partNumbers } = req.body;
    const session = await UploadSession.findOne({ uploadId, userId: req.user._id, expiresAt: { $gt: new Date() } });
    if (!session || !session.s3UploadId) return res.status(404).json({ message: 'Upload session not found' });
    if (!Array.isArray(partNumbers) || partNumbers.length < 1 || partNumbers.length > 1000 || partNumbers.some(n => !Number.isInteger(n) || n < 1 || n > session.totalChunks)) return res.status(400).json({ message: 'Invalid part numbers' });
    const urls = await Promise.all(partNumbers.map(async partNumber => ({ partNumber, url: await signPart({ key: session.storageKey, uploadId: session.s3UploadId, partNumber }) })));
    res.json({ urls });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to create upload URLs' }); }
};
const completeUpload = async (req, res) => {
  let session;
  try {
    const { uploadId, parts } = req.body;
    session = await UploadSession.findOne({ uploadId, userId: req.user._id });
    if (!session) return res.status(404).json({ message: 'Upload session not found' });
    if (!Array.isArray(parts) || parts.length !== session.totalChunks) return res.status(400).json({ message: 'All upload parts are required' });
    const sorted = [...parts].sort((a,b) => a.partNumber - b.partNumber);
    if (sorted.some((p,i) => p.partNumber !== i + 1 || typeof p.etag !== 'string' || !p.etag)) return res.status(400).json({ message: 'Invalid uploaded parts list' });
    await completeMultipart({ key: session.storageKey, uploadId: session.s3UploadId, parts: sorted });
    const file = await File.create({ name: session.fileName, parentId: session.parentId, ownerId: req.user._id, size: session.fileSize, mimeType: session.mimeType, storagePath: session.storageKey, storageProvider: 's3' });
    await User.findByIdAndUpdate(req.user._id, { $inc: { storageUsed: session.fileSize } });
    await UploadSession.findByIdAndDelete(session._id);
    await cache.invalidateUser(req.user._id);
    res.status(201).json(file);
  } catch (error) {
    console.error('S3 multipart completion failed:', error);
    res.status(500).json({ message: 'Unable to complete upload' });
  }
};
const cancelUpload = async (req, res) => {
  try {
    const session = await UploadSession.findOne({ uploadId: req.params.uploadId, userId: req.user._id });
    if (!session) return res.status(404).json({ message: 'Upload session not found' });
    await abortMultipart({ key: session.storageKey, uploadId: session.s3UploadId });
    await UploadSession.findByIdAndDelete(session._id);
    res.json({ message: 'Upload cancelled' });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to cancel upload' }); }
};
const deleteFile = async (req, res) => {
  try {
    const file = await File.findOne({ _id: req.params.id, ownerId: req.user._id });
    if (!file) return res.status(404).json({ message: 'File not found' });
    file.isDeleted = true; file.deletedAt = new Date(); await file.save();
    await cache.invalidateUser(req.user._id);
    res.json({ message: 'File moved to trash' });
  } catch (error) { res.status(500).json({ message: 'Server error' }); }
};
const downloadFile = async (req, res) => {
  try {
    const file = await File.findById(req.params.id);
    if (!file || file.isDeleted) return res.status(404).json({ message: 'File not found' });
    if (String(file.ownerId) !== String(req.user._id)) {
      const shared = await Permission.findOne({ resourceId: file._id, userId: req.user._id });
      if (!shared) return res.status(403).json({ message: 'Access denied' });
    }
    if (file.storageProvider === 's3') return res.redirect(302, await signedDownload(file.storagePath, file.name));
    if (!fs.existsSync(file.storagePath)) return res.status(404).json({ message: 'File not found on server' });
    return res.download(file.storagePath, file.name);
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to download file' }); }
};
module.exports = { initUploadSession, getPartUrls, completeUpload, cancelUpload, deleteFile, downloadFile };
