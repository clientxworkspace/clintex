require('dotenv').config();
const app = require('./app');
const { connectDB } = require('./config/db');

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  try {
    await connectDB();
    console.log('Connected to MongoDB Atlas.');
  } catch (err) {
    console.warn('MongoDB Atlas initial connection warning:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`ClientX Backend running on http://localhost:${PORT}`);
  });
}

start();
