const Folder = require('../models/Folder');
const File = require('../models/File');
const Permission = require('../models/Permission');
const cache = require('../services/cacheService');

const createFolder = async (req, res) => {
  const { name, parentId } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ message: 'Folder name is required' });
  try {
    let path = '';
    if (parentId) {
      const parentFolder = await Folder.findOne({ _id: parentId, ownerId: req.user._id, isDeleted: false });
      if (!parentFolder) return res.status(404).json({ message: 'Parent folder not found' });
      path = (parentFolder.path || '') + ',' + parentFolder._id + ',';
    }
    const folder = await Folder.create({ name: String(name).trim(), parentId: parentId || null, ownerId: req.user._id, path });
    await cache.invalidateUser(req.user._id);
    res.status(201).json(folder);
  } catch (error) { console.error(error); res.status(500).json({ message: 'Server error' }); }
};

const getFolderContents = async (req, res) => {
  const folderId = req.params.id || null;
  const userId = String(req.user._id);
  const cacheKey = 'drive:folders:' + userId + ':root';
  try {
    const cached = folderId ? null : await cache.get(cacheKey);
    if (cached) return res.json(cached);
    const ownedQuery = { ownerId: req.user._id, parentId: folderId, isDeleted: false };
    const sharedPermissions = await Permission.find({ userId: req.user._id, isPublic: false });
    const sharedIds = sharedPermissions.map(p => p.resourceId);
    if (folderId) {
      const folder = await Folder.findOne({ _id: folderId, isDeleted: false });
      if (!folder) return res.status(404).json({ message: 'Folder not found' });
      const directPermission = await Permission.findOne({ resourceId: folderId, userId: req.user._id, isPublic: false });
      if (String(folder.ownerId) !== userId && !directPermission) return res.status(403).json({ message: 'Access denied' });
    }
    let [folders, files] = await Promise.all([Folder.find(ownedQuery), File.find(ownedQuery)]);
    if (!folderId) {
      const [sharedFolders, sharedFiles] = await Promise.all([
        Folder.find({ _id: { $in: sharedIds }, isDeleted: false }),
        File.find({ _id: { $in: sharedIds }, isDeleted: false })
      ]);
      const folderSet = new Set(folders.map(item => String(item._id)));
      const fileSet = new Set(files.map(item => String(item._id)));
      folders = folders.concat(sharedFolders.filter(item => !folderSet.has(String(item._id))).map(item => ({ ...item.toObject(), isShared: true })));
      files = files.concat(sharedFiles.filter(item => !fileSet.has(String(item._id))).map(item => ({ ...item.toObject(), isShared: true })));
    }
    let breadcrumbs = [];
    if (folderId) {
      const current = await Folder.findById(folderId);
      if (current?.path) {
        const ids = current.path.split(',').filter(Boolean);
        breadcrumbs = await Folder.find({ _id: { $in: ids } }).select('name _id');
        breadcrumbs.sort((a, b) => ids.indexOf(String(a._id)) - ids.indexOf(String(b._id)));
      }
      if (current) breadcrumbs.push({ _id: current._id, name: current.name });
    }
    const response = { folders, files, breadcrumbs };
    if (!folderId) await cache.set(cacheKey, response, 30);
    res.json(response);
  } catch (error) { console.error(error); res.status(500).json({ message: 'Server error' }); }
};

const renameFolder = async (req, res) => {
  try {
    const folder = await Folder.findOne({ _id: req.params.id, ownerId: req.user._id, isDeleted: false });
    if (!folder) return res.status(404).json({ message: 'Folder not found' });
    folder.name = req.body.name || folder.name;
    await folder.save();
    await cache.invalidateUser(req.user._id);
    res.json(folder);
  } catch (error) { res.status(500).json({ message: 'Server error' }); }
};

const deleteFolder = async (req, res) => {
  try {
    const folder = await Folder.findOne({ _id: req.params.id, ownerId: req.user._id, isDeleted: false });
    if (!folder) return res.status(404).json({ message: 'Folder not found' });
    const now = new Date();
    const childrenPathRegex = new RegExp(',' + folder._id + ',');
    const descendants = await Folder.find({ ownerId: req.user._id, path: childrenPathRegex }).select('_id');
    const folderIds = [folder._id, ...descendants.map(item => item._id)];
    await Folder.updateMany({ ownerId: req.user._id, _id: { $in: folderIds } }, { isDeleted: true, deletedAt: now });
    await File.updateMany({ ownerId: req.user._id, parentId: { $in: folderIds } }, { isDeleted: true, deletedAt: now });
    folder.isDeleted = true; folder.deletedAt = now; await folder.save();
    await cache.invalidateUser(req.user._id);
    res.json({ message: 'Folder moved to trash' });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Server error' }); }
};
module.exports = { createFolder, getFolderContents, renameFolder, deleteFolder };
