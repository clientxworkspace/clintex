const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { loginUser } = require('../services/authService');

const router = express.Router();

router.post('/login', async (req, res, next) => {
  try {
    const { email, password, clientType } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const result = await loginUser({ email, password, clientType });
    if (!result) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, (req, res) => {
  return res.json({
    user: {
      email: req.user.email,
      name: req.user.name,
      role: req.user.role,
      scope: req.user.scope,
      readOnly: req.user.scope !== 'readwrite'
    }
  });
});

router.post('/change-password', authenticate, async (req, res, next) => {
  try {
    if (req.user.scope !== 'readwrite') {
      return res.status(403).json({ error: 'Forbidden: Read-only sessions cannot change passwords.' });
    }

    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'Valid currentPassword and newPassword (min 6 chars) are required.' });
    }

    const user = await User.findById(req.user.sub);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const matches = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!matches) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 12);
    await user.save();
    return res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
