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
const ACTIVE = { is_deleted: { $ne: true } };

// Strictly read-only: only GET endpoints are mounted on /api/mobile
router.use(authenticate);

function computeDaysRemaining(expiryDateStr) {
  if (!expiryDateStr) return 999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDateStr);
  if (Number.isNaN(expiry.getTime())) return 999;
  expiry.setHours(0, 0, 0, 0);
  return Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 3600 * 24));
}

async function getClientLookup() {
  const clients = await ClientModel.find(ACTIVE).lean();
  return new Map(clients.map((c) => [c.uuid, c]));
}

router.get('/overview', async (req, res, next) => {
  try {
    const [clients, domains, income, invoices, leads] = await Promise.all([
      ClientModel.find(ACTIVE).lean(),
      DomainModel.find(ACTIVE).lean(),
      IncomeModel.find(ACTIVE).sort({ payment_date: -1 }).lean(),
      InvoiceModel.find(ACTIVE).sort({ issue_date: -1 }).lean(),
      LeadModel.find(ACTIVE).lean()
    ]);

    const clientMap = new Map(clients.map((c) => [c.uuid, c]));
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const enrichedDomains = domains.map((d) => {
      const daysRemaining = computeDaysRemaining(d.expiry_date);
      const client = clientMap.get(d.client_uuid);
      return {
        ...d,
        client_name: client ? client.name : 'Unknown Client',
        days_remaining: daysRemaining
      };
    });

    const expiringSoon = enrichedDomains
      .filter((d) => d.days_remaining >= 0 && d.days_remaining <= 30 && d.status !== 'Renewed')
      .sort((a, b) => a.days_remaining - b.days_remaining);

    const expiredDomains = enrichedDomains.filter((d) => d.days_remaining < 0 || d.status === 'Expired');

    const totalIncome = income.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const monthlyIncome = income
      .filter((item) => {
        const dt = new Date(item.payment_date);
        return dt.getFullYear() === currentYear && dt.getMonth() === currentMonth;
      })
      .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

    const recentIncome = income.slice(0, 5).map((item) => {
      const client = clientMap.get(item.client_uuid);
      return { ...item, client_name: client ? client.name : 'Unknown Client' };
    });

    const pendingInvoices = invoices.filter((inv) => inv.status !== 'Paid');

    return res.json({
      stats: {
        totalClients: clients.length,
        totalDomains: domains.length,
        activeDomains: domains.filter((d) => d.status === 'Active').length,
        expiringSoonCount: expiringSoon.length,
        expiredCount: expiredDomains.length,
        totalIncome,
        monthlyIncome,
        pendingInvoicesCount: pendingInvoices.length,
        totalLeads: leads.length
      },
      upcomingRenewals: expiringSoon.slice(0, 8),
      recentIncome
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/clients', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const [clients, domains, income] = await Promise.all([
      ClientModel.find(ACTIVE).sort({ name: 1 }).lean(),
      DomainModel.find(ACTIVE).lean(),
      IncomeModel.find(ACTIVE).lean()
    ]);

    const filtered = q
      ? clients.filter(
          (c) =>
            (c.name && c.name.toLowerCase().includes(q)) ||
            (c.business_name && c.business_name.toLowerCase().includes(q)) ||
            (c.email && c.email.toLowerCase().includes(q)) ||
            (c.phone && c.phone.toLowerCase().includes(q))
        )
      : clients;

    const enriched = filtered.map((c) => {
      const clientDomains = domains.filter((d) => d.client_uuid === c.uuid);
      const clientIncome = income.filter((i) => i.client_uuid === c.uuid);
      return {
        ...c,
        domainCount: clientDomains.length,
        totalPaid: clientIncome.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
      };
    });

    return res.json({ clients: enriched });
  } catch (err) {
    return next(err);
  }
});

router.get('/clients/:uuid', async (req, res, next) => {
  try {
    const { uuid } = req.params;
    const client = await ClientModel.findOne({ uuid, ...ACTIVE }).lean();
    if (!client) {
      return res.status(404).json({ error: 'Client not found.' });
    }

    const [domains, income, invoices, leads] = await Promise.all([
      DomainModel.find({ client_uuid: uuid, ...ACTIVE }).sort({ expiry_date: 1 }).lean(),
      IncomeModel.find({ client_uuid: uuid, ...ACTIVE }).sort({ payment_date: -1 }).lean(),
      InvoiceModel.find({ client_uuid: uuid, ...ACTIVE }).sort({ issue_date: -1 }).lean(),
      LeadModel.find({ client_uuid: uuid, ...ACTIVE }).lean()
    ]);

    return res.json({
      client,
      domains: domains.map((d) => ({ ...d, days_remaining: computeDaysRemaining(d.expiry_date) })),
      income,
      invoices,
      leads
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/domains', async (req, res, next) => {
  try {
    const [domains, clientMap] = await Promise.all([
      DomainModel.find(ACTIVE).sort({ expiry_date: 1 }).lean(),
      getClientLookup()
    ]);

    const enriched = domains.map((d) => {
      const client = clientMap.get(d.client_uuid);
      const daysRemaining = computeDaysRemaining(d.expiry_date);
      return {
        ...d,
        client_name: client ? client.name : 'Unknown Client',
        client_business: client ? client.business_name : '',
        days_remaining: daysRemaining
      };
    });

    return res.json({ domains: enriched });
  } catch (err) {
    return next(err);
  }
});

router.get('/income', async (req, res, next) => {
  try {
    const [income, clientMap] = await Promise.all([
      IncomeModel.find(ACTIVE).sort({ payment_date: -1 }).lean(),
      getClientLookup()
    ]);

    const enriched = income.map((i) => {
      const client = clientMap.get(i.client_uuid);
      return {
        ...i,
        client_name: client ? client.name : 'Unknown Client'
      };
    });

    const total = enriched.reduce((sum, i) => sum + (Number(i.amount) || 0), 0);
    return res.json({ income: enriched, total });
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices', async (req, res, next) => {
  try {
    const [invoices, clientMap] = await Promise.all([
      InvoiceModel.find(ACTIVE).sort({ issue_date: -1 }).lean(),
      getClientLookup()
    ]);

    const enriched = invoices.map((inv) => {
      const client = clientMap.get(inv.client_uuid);
      return {
        ...inv,
        client_name: client ? client.name : 'Unknown Client',
        client_business: client ? client.business_name : ''
      };
    });

    return res.json({ invoices: enriched });
  } catch (err) {
    return next(err);
  }
});

router.get('/leads', async (req, res, next) => {
  try {
    const [leads, clientMap] = await Promise.all([
      LeadModel.find(ACTIVE).lean(),
      getClientLookup()
    ]);

    const enriched = leads.map((lead) => {
      const client = clientMap.get(lead.client_uuid);
      return {
        ...lead,
        name: client ? client.name : 'Unknown Client',
        business_name: client ? client.business_name : '',
        phone: client ? client.phone : '',
        email: client ? client.email : ''
      };
    });

    return res.json({ leads: enriched });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
