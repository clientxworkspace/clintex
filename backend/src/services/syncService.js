const { SYNC_ENTITIES } = require('../models/SyncModels');

const ALLOWED_FIELDS = {
  clients: ['name', 'business_name', 'phone', 'email', 'notes'],
  domains: ['client_uuid', 'domain_name', 'registration_date', 'expiry_date', 'renewal_price', 'tax', 'total_amount', 'status'],
  income: ['client_uuid', 'amount', 'payment_date', 'payment_method', 'description'],
  invoices: ['client_uuid', 'invoice_number', 'issue_date', 'due_date', 'subtotal', 'total', 'status', 'items'],
  leads: ['client_uuid', 'source', 'status', 'priority', 'next_follow_up']
};

function toDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function pickFields(record, entityKey) {
  const doc = {
    uuid: String(record.uuid),
    created_at: toDate(record.created_at),
    updated_at: toDate(record.updated_at),
    is_deleted: Boolean(record.is_deleted)
  };
  for (const field of ALLOWED_FIELDS[entityKey] || []) {
    if (record[field] !== undefined) {
      doc[field] = record[field];
    }
  }
  return doc;
}

/**
 * Resolve timestamp conflict for a single record against an existing cloud record.
 * Returns 'insert' | 'update' | 'skip'.
 */
function resolveConflict(existing, incomingUpdatedAt) {
  if (!existing) return 'insert';
  const existingMs = toDate(existing.updated_at, new Date(0)).getTime();
  const incomingMs = toDate(incomingUpdatedAt, new Date(0)).getTime();
  return incomingMs >= existingMs ? 'update' : 'skip';
}

/**
 * Push a full payload of entity arrays to MongoDB Atlas with timestamp conflict detection.
 */
async function pushSyncPayload(payload = {}) {
  const summary = {
    applied: 0,
    skipped: 0,
    conflicts: [],
    counts: {},
    serverTime: new Date().toISOString()
  };

  for (const { key, model } of SYNC_ENTITIES) {
    const incomingList = Array.isArray(payload[key]) ? payload[key] : [];
    let entityApplied = 0;
    let entitySkipped = 0;

    for (const raw of incomingList) {
      if (!raw || !raw.uuid) {
        entitySkipped += 1;
        continue;
      }

      const sanitized = pickFields(raw, key);
      let existing = await model.findOne({ uuid: sanitized.uuid }).lean();

      // Prevent duplicate invoice_number collision if generated independently
      if (!existing && key === 'invoices' && sanitized.invoice_number) {
        existing = await model.findOne({ invoice_number: sanitized.invoice_number }).lean();
        if (existing) {
          sanitized.uuid = existing.uuid;
        }
      }

      const action = resolveConflict(existing, sanitized.updated_at);
      if (action === 'insert') {
        await model.create(sanitized);
        entityApplied += 1;
      } else if (action === 'update') {
        await model.updateOne({ uuid: sanitized.uuid }, { $set: sanitized });
        entityApplied += 1;
      } else {
        entitySkipped += 1;
        summary.conflicts.push({
          entity: key,
          uuid: sanitized.uuid,
          reason: 'cloud_newer',
          cloudUpdatedAt: existing.updated_at
        });
      }
    }

    summary.applied += entityApplied;
    summary.skipped += entitySkipped;
    summary.counts[key] = { applied: entityApplied, skipped: entitySkipped };
  }

  return summary;
}

/**
 * Pull all records updated after `since` (or all records if `since` is omitted).
 */
async function pullSyncPayload(since) {
  const filter = {};
  if (since) {
    const sinceDate = new Date(since);
    if (!Number.isNaN(sinceDate.getTime())) {
      filter.updated_at = { $gt: sinceDate };
    }
  }

  const data = {};
  for (const { key, model } of SYNC_ENTITIES) {
    const rows = await model.find(filter).sort({ updated_at: 1 }).lean();
    data[key] = rows.map((row) => {
      const { _id, __v, ...rest } = row;
      return rest;
    });
  }

  return {
    ...data,
    serverTime: new Date().toISOString()
  };
}

module.exports = {
  ALLOWED_FIELDS,
  pickFields,
  resolveConflict,
  pushSyncPayload,
  pullSyncPayload
};
