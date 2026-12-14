const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const { apiLimiter } = require('./middleware/rateLimiter');
const startCronJobs = require('./services/cronService');
const cache = require('./services/cacheService');
dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(x => x.trim());
app.use(helmet());
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(cors({ origin: (origin, callback) => {
  if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
  return callback(new Error('Origin not allowed by CORS'));
}, credentials: true, exposedHeaders: ['ETag'] }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use('/api', apiLimiter);
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/folders', require('./routes/folderRoutes'));
app.use('/api/files', require('./routes/fileRoutes'));
app.use('/api/share', require('./routes/shareRoutes'));
app.use('/api/trash', require('./routes/trashRoutes'));
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/', (req, res) => res.send('API is running...'));
mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/advanced-storage')
  .then(() => {
    console.log('Connected to MongoDB');
    startCronJobs();
    app.listen(PORT, '0.0.0.0', () => console.log('Server running on port ' + PORT));
  })
  .catch(error => { console.error('MongoDB connection error:', error); process.exit(1); });
process.on('SIGTERM', async () => { await cache.close(); await mongoose.disconnect(); process.exit(0); });
process.on('SIGINT', async () => { await cache.close(); await mongoose.disconnect(); process.exit(0); });
