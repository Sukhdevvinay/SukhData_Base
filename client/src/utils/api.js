import axios from 'axios';
const api = axios.create({ baseURL: '/api', withCredentials: true });
api.interceptors.response.use(response => response, error => Promise.reject(error));

export const uploadChunkedFile = async (file, parentId, onProgress = () => {}) => {
  const CHUNK_SIZE = 10 * 1024 * 1024;
  let uploadId;
  try {
    const { data: session } = await api.post('/files/upload-session', {
      fileName: file.name, fileSize: file.size, parentId, mimeType: file.type || 'application/octet-stream'
    });
    uploadId = session.uploadId;
    const parts = [];
    for (let offset = 0, partNumber = 1; offset < file.size; offset += CHUNK_SIZE, partNumber++) {
      const { data } = await api.post('/files/upload-part-urls', { uploadId, partNumbers: [partNumber] });
      const chunk = file.slice(offset, Math.min(offset + CHUNK_SIZE, file.size));
      const response = await fetch(data.urls[0].url, {
        method: 'PUT', body: chunk, headers: { 'Content-Type': file.type || 'application/octet-stream' }
      });
      if (!response.ok) throw new Error('S3 upload failed for part ' + partNumber);
      const etag = response.headers.get('ETag');
      if (!etag) throw new Error('S3 did not expose the ETag header. Check the bucket CORS configuration.');
      parts.push({ partNumber, etag });
      onProgress(Math.round((Math.min(offset + chunk.size, file.size) * 100) / file.size));
    }
    const { data: newFile } = await api.post('/files/complete-upload', { uploadId, parts });
    return newFile;
  } catch (error) {
    if (uploadId) await api.delete('/files/upload-session/' + uploadId).catch(() => {});
    console.error('Upload failed', error);
    throw error;
  }
};
export default api;
