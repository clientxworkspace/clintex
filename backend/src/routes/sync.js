const express = require('express');
const { authenticate, requireReadWrite } = require('../middleware/auth');
const { SYNC_ENTITIES } = require('../models/SyncModels');
const { pushSyncPayload, pullSyncPayload } = require('../services/syncService');

const router = express.Router();

router.use(authenticate);

/**
 * Push local desktop changes (requires readwrite desktop token).
 */
router.post('/push', requireReadWrite, async (req, res, next) => {
  try {
    const result = await pushSyncPayload(req.body || {});
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * Pull cloud changes since an optional ISO timestamp.
 */
router.get('/pull', async (req, res, next) => {
  try {
    const result = await pullSyncPayload(req.query.since);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * Cloud collection counts and latest update timestamp.
 */
router.get('/status', async (req, res, next) => {
  try {
    const counts = {};
    let latestUpdate = null;

    for (const { key, model } of SYNC_ENTITIES) {
      counts[key] = await model.countDocuments({ is_deleted: { $ne: true } });
      const latest = await model.findOne({}, { updated_at: 1 }).sort({ updated_at: -1 }).lean();
      if (latest && latest.updated_at) {
        if (!latestUpdate || new Date(latest.updated_at) > new Date(latestUpdate)) {
          latestUpdate = latest.updated_at;
        }
      }
    }

    return res.json({
      connected: true,
      counts,
      latestCloudUpdate: latestUpdate,
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
