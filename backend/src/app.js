const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const { connectDB } = require('./config/db');

const authRoutes = require('./routes/auth');
const syncRoutes = require('./routes/sync');
const searchRoutes = require('./routes/search');
const mobileRoutes = require('./routes/mobile');

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);
app.use(express.json({ limit: '15mb' }));

app.get('/', (req, res) => {
  res.json({
    service: 'ClientX Cloud API',
    status: 'ok',
    endpoints: ['/api/health', '/api/auth', '/api/sync', '/api/search', '/api/mobile']
  });
});

app.get('/api/health', async (req, res) => {
  try {
    if (process.env.MONGODB_URI) {
      await connectDB();
    }
    return res.json({
      status: 'ok',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
      error: err.message
    });
  }
});

// Ensure MongoDB connection before handling API routes
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (err) {
    return next(err);
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/mobile', mobileRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

app.use((err, req, res, next) => {
  console.error('API Error:', err);
  const status = err.status || 500;
  res.status(status).json({
    error: err.message || 'Internal server error.'
  });
});

module.exports = app;
