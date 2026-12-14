const Permission = require('../models/Permission');
const User = require('../models/User');
const Folder = require('../models/Folder');
const File = require('../models/File');
const crypto = require('crypto');
const fs = require('fs');
const { signedDownload } = require('../services/s3Service');
const cache = require('../services/cacheService');

const shareResource = async (req, res) => {
  const { resourceId, resourceType, email, role, isPublic } = req.body;
  try {
    if (!['File', 'Folder'].includes(resourceType)) return res.status(400).json({ message: 'Invalid resource type' });
    const Model = resourceType === 'Folder' ? Folder : File;
    const resource = await Model.findOne({ _id: resourceId, ownerId: req.user._id });
    if (!resource) return res.status(404).json({ message: 'Resource not found or not owned by you' });
    const permissionData = { resourceId, resourceType, role: role === 'editor' ? 'editor' : 'viewer', createdBy: req.user._id, isPublic: !!isPublic };
    if (isPublic) permissionData.token = crypto.randomBytes(24).toString('hex');
    else if (email) {
      const recipient = await User.findOne({ email: email.toLowerCase() });
      if (!recipient) return res.status(404).json({ message: 'User not found' });
      if (String(recipient._id) === String(req.user._id)) return res.status(400).json({ message: 'Cannot share with yourself' });
      permissionData.userId = recipient._id;
    } else return res.status(400).json({ message: 'Provide an email or set isPublic to true' });
    const permission = await Permission.create(permissionData);
    await cache.invalidateUser(resource.ownerId);
    if (permission.userId) await cache.invalidateUser(permission.userId);
    res.status(201).json(permission);
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to share resource' }); }
};
const getPermissions = async (req, res) => {
  try {
    const resource = await File.findOne({ _id: req.params.resourceId, ownerId: req.user._id }) || await Folder.findOne({ _id: req.params.resourceId, ownerId: req.user._id });
    if (!resource) return res.status(404).json({ message: 'Resource not found' });
    res.json(await Permission.find({ resourceId: req.params.resourceId }).populate('userId', 'name email'));
  } catch (error) { res.status(500).json({ message: 'Server error' }); }
};
const accessPublicResource = async (req, res) => {
  try {
    const permission = await Permission.findOne({ token: req.params.token, isPublic: true });
    if (!permission) return res.status(404).json({ message: 'Link invalid or expired' });
    if (permission.expiresAt && permission.expiresAt < new Date()) return res.status(410).json({ message: 'Link expired' });
    const Model = permission.resourceType === 'Folder' ? Folder : File;
    const resource = await Model.findById(permission.resourceId);
    if (!resource || resource.isDeleted) return res.status(404).json({ message: 'Resource not found' });
    res.json({ resource, permission });
  } catch (error) { res.status(500).json({ message: 'Server error' }); }
};
const downloadPublicFile = async (req, res) => {
  try {
    const permission = await Permission.findOne({ token: req.params.token, isPublic: true });
    if (!permission) return res.status(404).json({ message: 'Link invalid or expired' });
    if (permission.expiresAt && permission.expiresAt < new Date()) return res.status(410).json({ message: 'Link expired' });
    if (permission.resourceType !== 'File') return res.status(400).json({ message: 'Resource is not a file' });
    const file = await File.findById(permission.resourceId);
    if (!file || file.isDeleted) return res.status(404).json({ message: 'File not found' });
    if (file.storageProvider === 's3') return res.redirect(302, await signedDownload(file.storagePath, file.name));
    if (!fs.existsSync(file.storagePath)) return res.status(404).json({ message: 'File not found on disk' });
    res.download(file.storagePath, file.name);
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to download file' }); }
};
module.exports = { shareResource, getPermissions, accessPublicResource, downloadPublicFile };
