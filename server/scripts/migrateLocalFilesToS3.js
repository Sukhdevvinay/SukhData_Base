require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const File = require('../models/File');
const { uploadLegacyFile, headObject } = require('../services/s3Service');

const apply = process.argv.includes('--apply');
const run = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  if (!process.env.AWS_S3_BUCKET) throw new Error('AWS_S3_BUCKET is required');
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const files = await File.find({ storageProvider: 'local' });
    console.log((apply ? 'APPLY' : 'DRY RUN') + ': found ' + files.length + ' local file records');
    for (const file of files) {
      const localPath = file.storagePath;
      if (!localPath || !fs.existsSync(localPath)) {
        console.error('SKIP missing local file:', file._id, localPath);
        continue;
      }
      const key = 'users/' + file.ownerId + '/files/migrated-' + file._id;
      if (!apply) {
        console.log('Would migrate:', file._id, path.basename(localPath), '->', key);
        continue;
      }
      const stat = fs.statSync(localPath);
      if (stat.size !== file.size) {
        console.error('SKIP size mismatch:', file._id, 'database=' + file.size, 'disk=' + stat.size);
        continue;
      }
      await uploadLegacyFile({ key, body: fs.createReadStream(localPath), contentType: file.mimeType });
      const remote = await headObject(key);
      if (Number(remote.ContentLength) !== stat.size) {
        console.error('VERIFY FAILED; local copy retained:', file._id);
        continue;
      }
      file.storagePath = key;
      file.storageProvider = 's3';
      await file.save();
      console.log('Migrated and verified; local copy retained:', file._id);
    }
  } finally {
    await mongoose.disconnect();
  }
};
run().catch(error => { console.error(error); process.exitCode = 1; });
