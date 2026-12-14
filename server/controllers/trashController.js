const Folder = require('../models/Folder');
const File = require('../models/File');
const User = require('../models/User');
const fs = require('fs');
const { deleteObject } = require('../services/s3Service');
const cache = require('../services/cacheService');
const getTrash = async (req, res) => {
  try {
    const folders = await Folder.find({ ownerId: req.user._id, isDeleted: true });
    const files = await File.find({ ownerId: req.user._id, isDeleted: true });
    res.json({ folders, files });
  } catch (error) { res.status(500).json({ message: 'Server error' }); }
};
const restoreItem = async (req, res) => {
  const { type, id } = req.params;
  try {
    const Model = type === 'folder' ? Folder : type === 'file' ? File : null;
    if (!Model) return res.status(400).json({ message: 'Invalid item type' });
    const item = await Model.findOne({ _id: id, ownerId: req.user._id, isDeleted: true });
    if (!item) return res.status(404).json({ message: 'Item not found' });
    item.isDeleted = false; item.deletedAt = null; await item.save();
    if (type === 'folder') {
      const regex = new RegExp(',' + id + ',');
      const descendants = await Folder.find({ ownerId: req.user._id, path: regex }).select('_id');
      const folderIds = [item._id, ...descendants.map(folder => folder._id)];
      await Folder.updateMany({ ownerId: req.user._id, _id: { $in: folderIds } }, { isDeleted: false, deletedAt: null });
      await File.updateMany({ ownerId: req.user._id, parentId: { $in: folderIds } }, { isDeleted: false, deletedAt: null });
    }
    await cache.invalidateUser(req.user._id);
    res.json({ message: 'Item restored' });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Server error' }); }
};
const deletePermanent = async (req, res) => {
  const { type, id } = req.params;
  try {
    if (type === 'folder') {
      const folder = await Folder.findOne({ _id: id, ownerId: req.user._id });
      if (!folder) return res.status(404).json({ message: 'Folder not found' });
      const descendants = await Folder.find({ ownerId: req.user._id, path: new RegExp(',' + id + ',') }).select('_id');
      const folderIds = [folder._id, ...descendants.map(x => x._id)];
      const files = await File.find({ ownerId: req.user._id, parentId: { $in: folderIds } });
      for (const file of files) {
        if (file.storageProvider === 's3') await deleteObject(file.storagePath);
        else if (file.storagePath && fs.existsSync(file.storagePath)) fs.unlinkSync(file.storagePath);
      }
      await User.findByIdAndUpdate(req.user._id, { $inc: { storageUsed: -files.reduce((sum, f) => sum + f.size, 0) } });
      await File.deleteMany({ _id: { $in: files.map(f => f._id) } });
      await Folder.deleteMany({ _id: { $in: folderIds } });
    } else if (type === 'file') {
      const file = await File.findOne({ _id: id, ownerId: req.user._id });
      if (!file) return res.status(404).json({ message: 'File not found' });
      if (file.storageProvider === 's3') await deleteObject(file.storagePath);
      else if (file.storagePath && fs.existsSync(file.storagePath)) fs.unlinkSync(file.storagePath);
      await User.findByIdAndUpdate(req.user._id, { $inc: { storageUsed: -file.size } });
      await File.deleteOne({ _id: id });
    } else return res.status(400).json({ message: 'Invalid item type' });
    await cache.invalidateUser(req.user._id);
    res.json({ message: 'Permanently deleted' });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Server error' }); }
};
module.exports = { getTrash, restoreItem, deletePermanent };
