const {
  S3Client, CreateMultipartUploadCommand, UploadPartCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand,
  GetObjectCommand, DeleteObjectCommand, HeadObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { Upload } = require('@aws-sdk/lib-storage');

const bucket = process.env.AWS_S3_BUCKET;
const client = new S3Client({
  region: process.env.AWS_REGION || 'ap-south-1',
  requestChecksumCalculation: 'WHEN_REQUIRED',
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY ? {
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY }
  } : {})
});
const requireBucket = () => {
  if (!bucket) throw new Error('AWS_S3_BUCKET is not configured. Configure the S3 bucket before uploading files.');
};
const createMultipart = async ({ key, contentType, metadata }) => {
  requireBucket();
  const result = await client.send(new CreateMultipartUploadCommand({
    Bucket: bucket, Key: key, ContentType: contentType || 'application/octet-stream',
    Metadata: metadata || {}, ServerSideEncryption: 'AES256'
  }));
  return result.UploadId;
};
const signPart = async ({ key, uploadId, partNumber }) => {
  requireBucket();
  return getSignedUrl(client, new UploadPartCommand({
    Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber
  }), { expiresIn: 900 });
};
const completeMultipart = async ({ key, uploadId, parts }) => {
  requireBucket();
  return client.send(new CompleteMultipartUploadCommand({
    Bucket: bucket, Key: key, UploadId: uploadId,
    MultipartUpload: { Parts: parts.map(p => ({ PartNumber: p.partNumber, ETag: p.etag })) }
  }));
};
const abortMultipart = async ({ key, uploadId }) => {
  if (!bucket || !uploadId) return;
  return client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
};
const signedDownload = async (key, filename) => {
  requireBucket();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: bucket, Key: key,
    ResponseContentDisposition: 'attachment; filename="' + String(filename || 'download').replace(/["\r\n]/g, '') + '"'
  }), { expiresIn: 300 });
};
const deleteObject = async key => {
  if (!bucket || !key) return;
  return client.send(new (require('@aws-sdk/client-s3').DeleteObjectCommand)({ Bucket: bucket, Key: key }));
};
const headObject = async key => {
  requireBucket();
  return client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
};
const uploadLegacyFile = async ({ key, body, contentType }) => {
  requireBucket();
  return new Upload({ client, params: { Bucket: bucket, Key: key, Body: body, ContentType: contentType || 'application/octet-stream', ServerSideEncryption: 'AES256' }, queueSize: 4, partSize: 10 * 1024 * 1024, leavePartsOnError: false }).done();
};
module.exports = { createMultipart, signPart, completeMultipart, abortMultipart, signedDownload, deleteObject, uploadLegacyFile, headObject };
