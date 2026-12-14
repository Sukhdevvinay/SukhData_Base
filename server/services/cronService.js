const cron = require('node-cron');
const Folder = require('../models/Folder');
const File = require('../models/File');
const UploadSession = require('../models/UploadSession');
const fs = require('fs');
const { deleteObject, abortMultipart } = require('./s3Service');
const User = require('../models/User');

const startCronJobs = () => {
  cron.schedule('0 0 * * *', async () => {
    try {
      const expiredSessions = await UploadSession.find({ expiresAt: { $lt: new Date() } });
      for (const session of expiredSessions) {
        if (session.s3UploadId) await abortMultipart({ key: session.storageKey, uploadId: session.s3UploadId }).catch(console.error);
        await UploadSession.findByIdAndDelete(session._id);
      }
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const oldFiles = await File.find({ isDeleted: true, deletedAt: { $lt: cutoff } });
      for (const file of oldFiles) {
        if (file.storageProvider === 's3') await deleteObject(file.storagePath);
        else if (file.storagePath && fs.existsSync(file.storagePath)) fs.unlinkSync(file.storagePath);
        await User.findByIdAndUpdate(file.ownerId, { $inc: { storageUsed: -file.size } });
        await File.findByIdAndDelete(file._id);
      }
      await Folder.deleteMany({ isDeleted: true, deletedAt: { $lt: cutoff } });
      console.log('Expired uploads and old trash cleaned:', expiredSessions.length, oldFiles.length);
    } catch (error) { console.error('Cron cleanup failed:', error); }
  });
};
module.exports = startCronJobs;
