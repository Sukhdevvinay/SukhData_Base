const { createClient } = require('redis');
let client;
let connecting;
const enabled = process.env.REDIS_ENABLED !== 'false';
const getClient = async () => {
  if (!enabled || !process.env.REDIS_URL) return null;
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL, socket: { reconnectStrategy: retries => retries >= 3 ? new Error('Redis connection retry limit reached') : Math.min(retries * 250, 1000) } });
    client.on('error', error => console.error('Redis error:', error.message));
  }
  if (!client.isOpen) {
    if (!connecting) connecting = client.connect().catch(error => { console.error('Redis connection unavailable:', error.message); return null; }).finally(() => { connecting = null; });
    await connecting;
  }
  return client.isReady ? client : null;
};
const get = async key => {
  try { const c = await getClient(); if (!c) return null; const value = await c.get(key); return value ? JSON.parse(value) : null; }
  catch (error) { console.error('Redis cache read failed:', error.message); return null; }
};
const set = async (key, value, ttl = 60) => {
  try { const c = await getClient(); if (c) await c.set(key, JSON.stringify(value), { EX: ttl }); }
  catch (error) { console.error('Redis cache write failed:', error.message); }
};
const del = async (...keys) => {
  try { const c = await getClient(); if (c && keys.length) await c.del(keys); }
  catch (error) { console.error('Redis cache invalidation failed:', error.message); }
};
const invalidateUser = userId => del('drive:folders:' + userId + ':root', 'drive:summary:' + userId);
const close = async () => { if (client?.isOpen) await client.quit(); };
module.exports = { get, set, del, invalidateUser, close };
