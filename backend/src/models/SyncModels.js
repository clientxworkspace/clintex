const mongoose = require('mongoose');

const syncMetaFields = {
  uuid: { type: String, required: true, unique: true, index: true },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now, index: true },
  is_deleted: { type: Boolean, default: false, index: true }
};

const clientSchema = new mongoose.Schema(
  {
    ...syncMetaFields,
    name: { type: String, required: true, trim: true },
    business_name: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    notes: { type: String, default: '' }
  },
  { collection: 'clients' }
);

const domainSchema = new mongoose.Schema(
  {
    ...syncMetaFields,
    client_uuid: { type: String, default: null, index: true },
    domain_name: { type: String, required: true, trim: true },
    registration_date: { type: String, default: '' },
    expiry_date: { type: String, default: '' },
    renewal_price: { type: Number, required: true, default: 0 },
    tax: { type: Number, default: 0 },
    total_amount: { type: Number, required: true, default: 0 },
    status: { type: String, required: true, default: 'Active' }
  },
  { collection: 'domains' }
);

const incomeSchema = new mongoose.Schema(
  {
    ...syncMetaFields,
    client_uuid: { type: String, default: null, index: true },
    amount: { type: Number, required: true, default: 0 },
    payment_date: { type: String, required: true },
    payment_method: { type: String, required: true, default: 'UPI' },
    description: { type: String, default: '' }
  },
  { collection: 'income' }
);

const invoiceSchema = new mongoose.Schema(
  {
    ...syncMetaFields,
    client_uuid: { type: String, default: null, index: true },
    invoice_number: { type: String, required: true, unique: true },
    issue_date: { type: String, required: true },
    due_date: { type: String, default: '' },
    subtotal: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
    status: { type: String, required: true, default: 'Pending' },
    items: { type: String, default: '[]' }
  },
  { collection: 'invoices' }
);

const leadSchema = new mongoose.Schema(
  {
    ...syncMetaFields,
    client_uuid: { type: String, required: true, index: true },
    source: { type: String, default: '' },
    status: { type: String, default: 'New' },
    priority: { type: String, default: 'Medium' },
    next_follow_up: { type: String, default: '' }
  },
  { collection: 'leads' }
);

const ClientModel = mongoose.models.Client || mongoose.model('Client', clientSchema);
const DomainModel = mongoose.models.Domain || mongoose.model('Domain', domainSchema);
const IncomeModel = mongoose.models.Income || mongoose.model('Income', incomeSchema);
const InvoiceModel = mongoose.models.Invoice || mongoose.model('Invoice', invoiceSchema);
const LeadModel = mongoose.models.Lead || mongoose.model('Lead', leadSchema);

const SYNC_ENTITIES = [
  { key: 'clients', model: ClientModel },
  { key: 'domains', model: DomainModel },
  { key: 'income', model: IncomeModel },
  { key: 'invoices', model: InvoiceModel },
  { key: 'leads', model: LeadModel }
];

module.exports = {
  ClientModel,
  DomainModel,
  IncomeModel,
  InvoiceModel,
  LeadModel,
  SYNC_ENTITIES
};
