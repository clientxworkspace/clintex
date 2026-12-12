const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Ensure an initial admin user exists in MongoDB using environment config.
 */
async function ensureDefaultAdmin() {
  const existingCount = await User.countDocuments();
  if (existingCount > 0) {
    return;
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'clientx.workspace@gmail.com').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error('ADMIN_PASSWORD must be configured to provision the initial admin account.');
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  await User.create({
    email: adminEmail,
    passwordHash,
    name: 'ClientX Admin',
    role: 'admin'
  });
}

/**
 * Authenticate a user and sign a scoped JWT ('readwrite' for desktop, 'readonly' for mobile).
 */
async function loginUser({ email, password, clientType = 'mobile' }) {
  await ensureDefaultAdmin();

  const normalizedEmail = String(email || '').toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    return null;
  }

  const valid = await bcrypt.compare(String(password || ''), user.passwordHash);
  if (!valid) {
    return null;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured.');
  }

  const scope = clientType === 'desktop' ? 'readwrite' : 'readonly';
  const token = jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      scope
    },
    secret,
    { expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
  );

  return {
    token,
    user: {
      email: user.email,
      name: user.name,
      role: user.role,
      scope,
      readOnly: scope !== 'readwrite'
    }
  };
}

module.exports = {
  ensureDefaultAdmin,
  loginUser
};
