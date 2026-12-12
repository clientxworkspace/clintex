const express = require('express');
const { authenticate } = require('../middleware/auth');
const {
  ClientModel,
  DomainModel,
  IncomeModel,
  InvoiceModel,
  LeadModel
} = require('../models/SyncModels');

const router = express.Router();

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.use(authenticate);

/**
 * Global cloud search across clients, domains, invoices, income, and leads.
 */
router.get('/', async (req, res, next) => {
  try {
    const rawQuery = String(req.query.q || '').trim();
    if (!rawQuery) {
      return res.json({ query: '', clients: [], domains: [], invoices: [], income: [], leads: [] });
    }

    const regex = new RegExp(escapeRegex(rawQuery), 'i');
    const activeFilter = { is_deleted: { $ne: true } };

    const [clients, domains, invoices, income, allClients] = await Promise.all([
      ClientModel.find({
        ...activeFilter,
        $or: [
          { name: regex },
          { business_name: regex },
          { email: regex },
          { phone: regex },
          { notes: regex }
        ]
      })
        .limit(30)
        .lean(),
      DomainModel.find({
        ...activeFilter,
        $or: [{ domain_name: regex }, { status: regex }]
      })
        .limit(30)
        .lean(),
      InvoiceModel.find({
        ...activeFilter,
        $or: [{ invoice_number: regex }, { status: regex }, { items: regex }]
      })
        .limit(30)
        .lean(),
      IncomeModel.find({
        ...activeFilter,
        $or: [{ description: regex }, { payment_method: regex }]
      })
        .limit(30)
        .lean(),
      ClientModel.find(activeFilter, { uuid: 1, name: 1, business_name: 1 }).lean()
    ]);

    const clientMap = new Map(allClients.map((c) => [c.uuid, c]));
    const matchedClientUuids = clients.map((c) => c.uuid);

    const leads = await LeadModel.find({
      ...activeFilter,
      $or: [
        { source: regex },
        { status: regex },
        { priority: regex },
        ...(matchedClientUuids.length > 0 ? [{ client_uuid: { $in: matchedClientUuids } }] : [])
      ]
    })
      .limit(30)
      .lean();

    const attachClient = (item) => {
      const client = clientMap.get(item.client_uuid);
      return {
        ...item,
        client_name: client ? client.name : 'Unknown Client',
        client_business: client ? client.business_name : ''
      };
    };

    return res.json({
      query: rawQuery,
      clients,
      domains: domains.map(attachClient),
      invoices: invoices.map(attachClient),
      income: income.map(attachClient),
      leads: leads.map(attachClient)
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
