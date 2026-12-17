import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

export interface SyncMetadata {
  uuid?: string;
  created_at?: string;
  updated_at?: string;
  is_deleted?: number;
  sync_status?: string;
  client_uuid?: string | null;
}

export interface Client extends SyncMetadata {
  id: number;
  name: string;
  business_name: string;
  phone: string;
  email: string;
  notes: string;
  is_confirmed?: number;
}

export interface Domain extends SyncMetadata {
  id: number;
  client_id: number;
  client_name?: string;
  domain_name: string;
  registration_date: string;
  expiry_date: string;
  renewal_price: number;
  tax: number;
  total_amount: number;
  status: string; // 'Active', 'Expired', 'Renewed'
  days_remaining?: number;
}

export interface Income extends SyncMetadata {
  id: number;
  client_id: number;
  client_name?: string;
  amount: number;
  payment_date: string;
  payment_method: string; // 'UPI', 'Bank Transfer', 'Cash', 'Others'
  description: string;
}

export interface Invoice extends SyncMetadata {
  id: number;
  client_id: number;
  client_name?: string;
  client_business?: string;
  client_email?: string;
  client_phone?: string;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  subtotal: number;
  total: number;
  status: string; // 'Paid', 'Pending', 'Overdue'
  items: string; // JSON string of InvoiceItem[]
}

export interface InvoiceItem {
  description: string;
  quantity: number;
  price: number;
}

export interface Lead extends SyncMetadata {
  id: number;
  client_id: number;
  source: string;
  status: string;
  priority: string;
  next_follow_up: string;
  // Joined from clients
  name?: string;
  business_name?: string;
  phone?: string;
  email?: string;
  notes?: string;
}

export interface BackupPayload {
  format?: string;
  version?: number;
  exportedAt?: string;
  clients: any[];
  domains: any[];
  income: any[];
  invoices: any[];
  leads: any[];
}

export interface ImportSummary {
  inserted: number;
  updated: number;
  skippedDuplicates: number;
}

export interface PendingQueueItem {
  recordType: 'Client' | 'Domain' | 'Income' | 'Invoice' | 'Lead';
  table: string;
  id: number;
  uuid: string;
  displayName: string;
  subtitle: string;
  syncStatus: string;
  updatedAt: string;
}

export interface SyncHistoryEntry {
  id: string;
  timestamp: string;
  direction: string;
  recordType: string;
  recordsProcessed: number;
  status: 'synced' | 'error';
  message?: string;
}

export interface DatabaseStats {
  totalRecords: number;
  syncedRecords: number;
  pendingRecords: number;
  counts: {
    clients: number;
    domains: number;
    income: number;
    invoices: number;
    leads: number;
  };
}

export interface ClientFullProfile {
  client: Client | null;
  domains: Domain[];
  income: Income[];
  invoices: Invoice[];
  leads: Lead[];
  totalPaid: number;
  pendingInvoiceTotal: number;
}

@Injectable({
  providedIn: 'root'
})
export class DatabaseService {
  pendingLeadPreFill: any = null;
  private api = window.electronAPI;

  readonly localChange$ = new Subject<void>();
  readonly dataRefreshed$ = new Subject<void>();

  constructor() {}

  private newUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  private nowIso(): string {
    return new Date().toISOString();
  }

  private emitLocalChange() {
    this.localChange$.next();
  }

  // Helpers to safely run SQL statements
  private async run(sql: string, params: any[] = []): Promise<{ id: number; changes: number }> {
    if (!this.api) {
      console.warn('Electron API not found. Running in browser mock mode.');
      return { id: Math.floor(Math.random() * 1000), changes: 1 };
    }
    return await this.api.dbRun(sql, params);
  }

  private async get(sql: string, params: any[] = []): Promise<any> {
    if (!this.api) {
      console.warn('Electron API not found. Running in browser mock mode.');
      return null;
    }
    return await this.api.dbGet(sql, params);
  }

  private async all(sql: string, params: any[] = []): Promise<any[]> {
    if (!this.api) {
      console.warn('Electron API not found. Running in browser mock mode.');
      return [];
    }
    return await this.api.dbAll(sql, params);
  }

  async getDbPath(): Promise<string> {
    if (!this.api?.getDbPath) return '%APPDATA%/ClientX/clientx.db';
    return await this.api.getDbPath();
  }

  // --- CLIENT MANAGEMENT ---
  async getClients(): Promise<Client[]> {
    return await this.all(`
      SELECT * FROM clients c
      WHERE COALESCE(c.is_deleted, 0) = 0
        AND (
          COALESCE(c.is_confirmed, 1) = 1
          OR EXISTS (
            SELECT 1 FROM leads l
            WHERE l.client_id = c.id
              AND COALESCE(l.is_deleted, 0) = 0
              AND l.status IN ('Converted', 'Completed')
          )
          OR EXISTS (SELECT 1 FROM domains d WHERE d.client_id = c.id AND COALESCE(d.is_deleted, 0) = 0)
          OR EXISTS (SELECT 1 FROM invoices inv WHERE inv.client_id = c.id AND COALESCE(inv.is_deleted, 0) = 0)
          OR EXISTS (SELECT 1 FROM income inc WHERE inc.client_id = c.id AND COALESCE(inc.is_deleted, 0) = 0)
        )
      ORDER BY c.name ASC
    `);
  }

  async addClient(client: Omit<Client, 'id'>, isConfirmed = true): Promise<number> {
    const now = this.nowIso();
    const uuid = client.uuid || this.newUuid();
    const confirmedFlag = client.is_confirmed !== undefined ? client.is_confirmed : isConfirmed ? 1 : 0;
    const res = await this.run(
      'INSERT INTO clients (uuid, name, business_name, phone, email, notes, is_confirmed, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      [uuid, client.name, client.business_name, client.phone, client.email, client.notes, confirmedFlag, now, now, 'pending']
    );
    this.emitLocalChange();
    return res.id;
  }

  async confirmClient(clientId: number): Promise<void> {
    const now = this.nowIso();
    await this.run(
      'UPDATE clients SET is_confirmed = 1, updated_at = ?, sync_status = ? WHERE id = ?',
      [now, 'pending', clientId]
    );
    this.emitLocalChange();
  }

  async updateClient(client: Client): Promise<void> {
    const now = this.nowIso();
    await this.run(
      'UPDATE clients SET name = ?, business_name = ?, phone = ?, email = ?, notes = ?, updated_at = ?, sync_status = ? WHERE id = ?',
      [client.name, client.business_name, client.phone, client.email, client.notes, now, 'pending', client.id]
    );
    this.emitLocalChange();
  }

  async deleteClient(id: number): Promise<void> {
    const now = this.nowIso();
    await this.run(
      'UPDATE domains SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE client_id = ? AND COALESCE(is_deleted, 0) = 0',
      [now, 'pending', id]
    );
    await this.run(
      'UPDATE leads SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE client_id = ? AND COALESCE(is_deleted, 0) = 0',
      [now, 'pending', id]
    );
    await this.run(
      'UPDATE clients SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE id = ?',
      [now, 'pending', id]
    );
    this.emitLocalChange();
  }

  // --- DOMAIN MANAGEMENT ---
  async getDomains(): Promise<Domain[]> {
    const domains = await this.all(`
      SELECT d.*, c.name as client_name 
      FROM domains d
      LEFT JOIN clients c ON d.client_id = c.id
      WHERE COALESCE(d.is_deleted, 0) = 0
      ORDER BY d.expiry_date ASC
    `);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (const d of domains) {
      if (d.expiry_date) {
        const expiry = new Date(d.expiry_date);
        expiry.setHours(0, 0, 0, 0);
        const timeDiff = expiry.getTime() - today.getTime();
        d.days_remaining = Math.ceil(timeDiff / (1000 * 3600 * 24));

        let newStatus = d.status;
        if (d.days_remaining < 0 && d.status !== 'Expired') {
          newStatus = 'Expired';
          await this.run('UPDATE domains SET status = ?, updated_at = ?, sync_status = ? WHERE id = ?', [
            newStatus,
            this.nowIso(),
            'pending',
            d.id
          ]);
          d.status = newStatus;
        } else if (d.days_remaining >= 0 && d.status === 'Expired') {
          newStatus = 'Active';
          await this.run('UPDATE domains SET status = ?, updated_at = ?, sync_status = ? WHERE id = ?', [
            newStatus,
            this.nowIso(),
            'pending',
            d.id
          ]);
          d.status = newStatus;
        }
      } else {
        d.days_remaining = 999;
      }
    }
    return domains;
  }

  async addDomain(domain: Omit<Domain, 'id'>): Promise<number> {
    const now = this.nowIso();
    const uuid = domain.uuid || this.newUuid();
    const res = await this.run(
      'INSERT INTO domains (uuid, client_id, domain_name, registration_date, expiry_date, renewal_price, tax, total_amount, status, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      [
        uuid,
        domain.client_id,
        domain.domain_name,
        domain.registration_date,
        domain.expiry_date,
        domain.renewal_price,
        domain.tax,
        domain.total_amount,
        domain.status,
        now,
        now,
        'pending'
      ]
    );
    this.emitLocalChange();
    return res.id;
  }

  async updateDomain(domain: Domain): Promise<void> {
    const now = this.nowIso();
    await this.run(
      'UPDATE domains SET client_id = ?, domain_name = ?, registration_date = ?, expiry_date = ?, renewal_price = ?, tax = ?, total_amount = ?, status = ?, updated_at = ?, sync_status = ? WHERE id = ?',
      [
        domain.client_id,
        domain.domain_name,
        domain.registration_date,
        domain.expiry_date,
        domain.renewal_price,
        domain.tax,
        domain.total_amount,
        domain.status,
        now,
        'pending',
        domain.id
      ]
    );
    this.emitLocalChange();
  }

  async deleteDomain(id: number): Promise<void> {
    await this.run('UPDATE domains SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE id = ?', [
      this.nowIso(),
      'pending',
      id
    ]);
    this.emitLocalChange();
  }

  // --- INCOME LOGS ---
  async getIncome(): Promise<Income[]> {
    return await this.all(`
      SELECT i.*, c.name as client_name 
      FROM income i
      LEFT JOIN clients c ON i.client_id = c.id
      WHERE COALESCE(i.is_deleted, 0) = 0
      ORDER BY i.payment_date DESC
    `);
  }

  async addIncome(income: Omit<Income, 'id'>): Promise<number> {
    const now = this.nowIso();
    const uuid = income.uuid || this.newUuid();
    const res = await this.run(
      'INSERT INTO income (uuid, client_id, amount, payment_date, payment_method, description, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      [uuid, income.client_id, income.amount, income.payment_date, income.payment_method, income.description, now, now, 'pending']
    );
    this.emitLocalChange();
    return res.id;
  }

  async deleteIncome(id: number): Promise<void> {
    await this.run('UPDATE income SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE id = ?', [
      this.nowIso(),
      'pending',
      id
    ]);
    this.emitLocalChange();
  }

  // --- INVOICES ---
  async getInvoices(): Promise<Invoice[]> {
    return await this.all(`
      SELECT i.*, c.name as client_name, c.business_name as client_business, c.email as client_email, c.phone as client_phone
      FROM invoices i
      LEFT JOIN clients c ON i.client_id = c.id
      WHERE COALESCE(i.is_deleted, 0) = 0
      ORDER BY i.issue_date DESC
    `);
  }

  async addInvoice(invoice: Omit<Invoice, 'id'>): Promise<number> {
    const now = this.nowIso();
    const uuid = invoice.uuid || this.newUuid();
    const res = await this.run(
      'INSERT INTO invoices (uuid, client_id, invoice_number, issue_date, due_date, subtotal, total, status, items, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      [
        uuid,
        invoice.client_id,
        invoice.invoice_number,
        invoice.issue_date,
        invoice.due_date,
        invoice.subtotal,
        invoice.total,
        invoice.status,
        invoice.items,
        now,
        now,
        'pending'
      ]
    );
    this.emitLocalChange();
    return res.id;
  }

  async updateInvoiceStatus(id: number, status: string): Promise<void> {
    await this.run('UPDATE invoices SET status = ?, updated_at = ?, sync_status = ? WHERE id = ?', [
      status,
      this.nowIso(),
      'pending',
      id
    ]);
    this.emitLocalChange();
  }

  async deleteInvoice(id: number): Promise<void> {
    await this.run('UPDATE invoices SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE id = ?', [
      this.nowIso(),
      'pending',
      id
    ]);
    this.emitLocalChange();
  }

  // --- LEADS MANAGEMENT ---
  async getLeads(): Promise<Lead[]> {
    return await this.all(`
      SELECT l.*, c.name, c.business_name, c.phone, c.email, c.notes
      FROM leads l 
      INNER JOIN clients c ON l.client_id = c.id 
      WHERE COALESCE(l.is_deleted, 0) = 0
        AND COALESCE(c.is_deleted, 0) = 0
        AND COALESCE(l.status, 'New') NOT IN ('Completed', 'Converted')
      ORDER BY c.name ASC
    `);
  }

  async addLead(lead: Omit<Lead, 'id'>): Promise<number> {
    const now = this.nowIso();
    const uuid = lead.uuid || this.newUuid();
    const res = await this.run(
      'INSERT INTO leads (uuid, client_id, source, status, priority, next_follow_up, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
      [uuid, lead.client_id, lead.source, lead.status, lead.priority, lead.next_follow_up, now, now, 'pending']
    );
    if (lead.status === 'Converted' || lead.status === 'Completed') {
      await this.confirmClient(lead.client_id);
    }
    this.emitLocalChange();
    return res.id;
  }

  async updateLead(lead: Lead): Promise<void> {
    await this.run(
      'UPDATE leads SET client_id = ?, source = ?, status = ?, priority = ?, next_follow_up = ?, updated_at = ?, sync_status = ? WHERE id = ?',
      [lead.client_id, lead.source, lead.status, lead.priority, lead.next_follow_up, this.nowIso(), 'pending', lead.id]
    );
    if (lead.status === 'Converted' || lead.status === 'Completed') {
      await this.confirmClient(lead.client_id);
    }
    this.emitLocalChange();
  }

  async deleteLead(id: number): Promise<void> {
    await this.run('UPDATE leads SET is_deleted = 1, updated_at = ?, sync_status = ? WHERE id = ?', [
      this.nowIso(),
      'pending',
      id
    ]);
    this.emitLocalChange();
  }

  // --- SYNC METADATA & SYNCHRONIZATION HELPERS ---
  async getSyncMeta(key: string): Promise<string | null> {
    const row = await this.get('SELECT value FROM sync_meta WHERE key = ?', [key]);
    return row ? row.value : null;
  }

  async setSyncMeta(key: string, value: string): Promise<void> {
    await this.run(
      'INSERT INTO sync_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value]
    );
  }

  async getPendingCount(): Promise<number> {
    const tables = ['clients', 'domains', 'income', 'invoices', 'leads'];
    let total = 0;
    for (const table of tables) {
      const row = await this.get(`SELECT COUNT(*) as cnt FROM ${table} WHERE sync_status = 'pending'`);
      total += row?.cnt || 0;
    }
    return total;
  }

  async getRecordsForSync(onlyPending = true): Promise<BackupPayload> {
    const whereClause = onlyPending ? "WHERE t.sync_status = 'pending'" : '';
    const clientWhere = onlyPending ? "WHERE sync_status = 'pending'" : '';

    const clients = await this.all(`SELECT * FROM clients ${clientWhere}`);
    const domains = await this.all(`
      SELECT t.*, c.uuid as client_uuid
      FROM domains t
      LEFT JOIN clients c ON t.client_id = c.id
      ${whereClause}
    `);
    const income = await this.all(`
      SELECT t.*, c.uuid as client_uuid
      FROM income t
      LEFT JOIN clients c ON t.client_id = c.id
      ${whereClause}
    `);
    const invoices = await this.all(`
      SELECT t.*, c.uuid as client_uuid
      FROM invoices t
      LEFT JOIN clients c ON t.client_id = c.id
      ${whereClause}
    `);
    const leads = await this.all(`
      SELECT t.*, c.uuid as client_uuid
      FROM leads t
      LEFT JOIN clients c ON t.client_id = c.id
      ${whereClause}
    `);

    return { clients, domains, income, invoices, leads };
  }

  async markRecordsSynced(payload: BackupPayload): Promise<void> {
    const tablePairs: Array<{ key: keyof BackupPayload; table: string }> = [
      { key: 'clients', table: 'clients' },
      { key: 'domains', table: 'domains' },
      { key: 'income', table: 'income' },
      { key: 'invoices', table: 'invoices' },
      { key: 'leads', table: 'leads' }
    ];

    for (const { key, table } of tablePairs) {
      const items = (payload[key] as any[]) || [];
      for (const item of items) {
        if (!item?.uuid) continue;
        await this.run(
          `UPDATE ${table} SET sync_status = 'synced' WHERE uuid = ? AND updated_at = ?`,
          [item.uuid, item.updated_at]
        );
      }
    }
  }

  async markAllPending(): Promise<void> {
    const tables = ['clients', 'domains', 'income', 'invoices', 'leads'];
    for (const table of tables) {
      await this.run(`UPDATE ${table} SET sync_status = 'pending'`);
    }
  }

  private async buildClientUuidToIdMap(): Promise<Map<string, number>> {
    const rows = await this.all('SELECT id, uuid FROM clients');
    return new Map(rows.filter((r) => r.uuid).map((r) => [r.uuid, r.id]));
  }

  async applyIncomingRecords(
    payload: BackupPayload,
    options: { markAsSynced: boolean }
  ): Promise<ImportSummary> {
    const summary: ImportSummary = { inserted: 0, updated: 0, skippedDuplicates: 0 };
    const targetSyncStatus = options.markAsSynced ? 'synced' : 'pending';

    const shouldApply = (existing: any, incomingUpdatedAt?: string): 'insert' | 'update' | 'skip' => {
      if (!existing) return 'insert';
      const existingMs = existing.updated_at ? new Date(existing.updated_at).getTime() : 0;
      const incomingMs = incomingUpdatedAt ? new Date(incomingUpdatedAt).getTime() : 0;
      // Preserve newer local pending changes against older remote records
      if (existing.sync_status === 'pending' && existingMs > incomingMs) {
        return 'skip';
      }
      if (incomingMs > existingMs) {
        return 'update';
      }
      return 'skip';
    };

    // 1. Clients first
    for (const c of payload.clients || []) {
      const uuid = c.uuid || this.newUuid();
      const createdAt = c.created_at || this.nowIso();
      const updatedAt = c.updated_at || createdAt;
      const isDeleted = c.is_deleted ? 1 : 0;

      const existing = await this.get('SELECT * FROM clients WHERE uuid = ?', [uuid]);
      const action = shouldApply(existing, updatedAt);

      if (action === 'insert') {
        await this.run(
          'INSERT INTO clients (uuid, name, business_name, phone, email, notes, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuid, c.name || 'Unnamed', c.business_name || '', c.phone || '', c.email || '', c.notes || '', createdAt, updatedAt, isDeleted, targetSyncStatus]
        );
        summary.inserted += 1;
      } else if (action === 'update') {
        await this.run(
          'UPDATE clients SET name = ?, business_name = ?, phone = ?, email = ?, notes = ?, updated_at = ?, is_deleted = ?, sync_status = ? WHERE uuid = ?',
          [c.name || 'Unnamed', c.business_name || '', c.phone || '', c.email || '', c.notes || '', updatedAt, isDeleted, targetSyncStatus, uuid]
        );
        summary.updated += 1;
      } else {
        summary.skippedDuplicates += 1;
      }
    }

    const clientMap = await this.buildClientUuidToIdMap();
    const resolveClientId = (item: any): number | null => {
      if (item.client_uuid && clientMap.has(item.client_uuid)) {
        return clientMap.get(item.client_uuid)!;
      }
      return item.client_id || null;
    };

    // 2. Domains
    for (const d of payload.domains || []) {
      const uuid = d.uuid || this.newUuid();
      const createdAt = d.created_at || this.nowIso();
      const updatedAt = d.updated_at || createdAt;
      const isDeleted = d.is_deleted ? 1 : 0;
      const clientId = resolveClientId(d);

      const existing = await this.get('SELECT * FROM domains WHERE uuid = ?', [uuid]);
      const action = shouldApply(existing, updatedAt);

      if (action === 'insert') {
        await this.run(
          'INSERT INTO domains (uuid, client_id, domain_name, registration_date, expiry_date, renewal_price, tax, total_amount, status, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuid, clientId, d.domain_name, d.registration_date || '', d.expiry_date || '', Number(d.renewal_price || 0), Number(d.tax || 0), Number(d.total_amount || 0), d.status || 'Active', createdAt, updatedAt, isDeleted, targetSyncStatus]
        );
        summary.inserted += 1;
      } else if (action === 'update') {
        await this.run(
          'UPDATE domains SET client_id = ?, domain_name = ?, registration_date = ?, expiry_date = ?, renewal_price = ?, tax = ?, total_amount = ?, status = ?, updated_at = ?, is_deleted = ?, sync_status = ? WHERE uuid = ?',
          [clientId, d.domain_name, d.registration_date || '', d.expiry_date || '', Number(d.renewal_price || 0), Number(d.tax || 0), Number(d.total_amount || 0), d.status || 'Active', updatedAt, isDeleted, targetSyncStatus, uuid]
        );
        summary.updated += 1;
      } else {
        summary.skippedDuplicates += 1;
      }
    }

    // 3. Income
    for (const inc of payload.income || []) {
      const uuid = inc.uuid || this.newUuid();
      const createdAt = inc.created_at || this.nowIso();
      const updatedAt = inc.updated_at || createdAt;
      const isDeleted = inc.is_deleted ? 1 : 0;
      const clientId = resolveClientId(inc);

      const existing = await this.get('SELECT * FROM income WHERE uuid = ?', [uuid]);
      const action = shouldApply(existing, updatedAt);

      if (action === 'insert') {
        await this.run(
          'INSERT INTO income (uuid, client_id, amount, payment_date, payment_method, description, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuid, clientId, Number(inc.amount || 0), inc.payment_date || '', inc.payment_method || 'UPI', inc.description || '', createdAt, updatedAt, isDeleted, targetSyncStatus]
        );
        summary.inserted += 1;
      } else if (action === 'update') {
        await this.run(
          'UPDATE income SET client_id = ?, amount = ?, payment_date = ?, payment_method = ?, description = ?, updated_at = ?, is_deleted = ?, sync_status = ? WHERE uuid = ?',
          [clientId, Number(inc.amount || 0), inc.payment_date || '', inc.payment_method || 'UPI', inc.description || '', updatedAt, isDeleted, targetSyncStatus, uuid]
        );
        summary.updated += 1;
      } else {
        summary.skippedDuplicates += 1;
      }
    }

    // 4. Invoices (dedup by uuid OR invoice_number)
    for (const inv of payload.invoices || []) {
      const uuid = inv.uuid || this.newUuid();
      const createdAt = inv.created_at || this.nowIso();
      const updatedAt = inv.updated_at || createdAt;
      const isDeleted = inv.is_deleted ? 1 : 0;
      const clientId = resolveClientId(inv);

      let existing = await this.get('SELECT * FROM invoices WHERE uuid = ?', [uuid]);
      if (!existing && inv.invoice_number) {
        existing = await this.get('SELECT * FROM invoices WHERE invoice_number = ?', [inv.invoice_number]);
      }

      const action = shouldApply(existing, updatedAt);
      const itemsStr = typeof inv.items === 'string' ? inv.items : JSON.stringify(inv.items || []);

      if (action === 'insert') {
        await this.run(
          'INSERT INTO invoices (uuid, client_id, invoice_number, issue_date, due_date, subtotal, total, status, items, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuid, clientId, inv.invoice_number, inv.issue_date || '', inv.due_date || '', Number(inv.subtotal || 0), Number(inv.total || 0), inv.status || 'Pending', itemsStr, createdAt, updatedAt, isDeleted, targetSyncStatus]
        );
        summary.inserted += 1;
      } else if (action === 'update') {
        await this.run(
          'UPDATE invoices SET client_id = ?, invoice_number = ?, issue_date = ?, due_date = ?, subtotal = ?, total = ?, status = ?, items = ?, updated_at = ?, is_deleted = ?, sync_status = ? WHERE id = ?',
          [clientId, inv.invoice_number, inv.issue_date || '', inv.due_date || '', Number(inv.subtotal || 0), Number(inv.total || 0), inv.status || 'Pending', itemsStr, updatedAt, isDeleted, targetSyncStatus, existing.id]
        );
        summary.updated += 1;
      } else {
        summary.skippedDuplicates += 1;
      }
    }

    // 5. Leads
    for (const lead of payload.leads || []) {
      const clientId = resolveClientId(lead);
      if (!clientId) {
        summary.skippedDuplicates += 1;
        continue;
      }
      const uuid = lead.uuid || this.newUuid();
      const createdAt = lead.created_at || this.nowIso();
      const updatedAt = lead.updated_at || createdAt;
      const isDeleted = lead.is_deleted ? 1 : 0;

      const existing = await this.get('SELECT * FROM leads WHERE uuid = ?', [uuid]);
      const action = shouldApply(existing, updatedAt);

      if (action === 'insert') {
        await this.run(
          'INSERT INTO leads (uuid, client_id, source, status, priority, next_follow_up, created_at, updated_at, is_deleted, sync_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uuid, clientId, lead.source || '', lead.status || 'New', lead.priority || 'Medium', lead.next_follow_up || '', createdAt, updatedAt, isDeleted, targetSyncStatus]
        );
        summary.inserted += 1;
      } else if (action === 'update') {
        await this.run(
          'UPDATE leads SET client_id = ?, source = ?, status = ?, priority = ?, next_follow_up = ?, updated_at = ?, is_deleted = ?, sync_status = ? WHERE uuid = ?',
          [clientId, lead.source || '', lead.status || 'New', lead.priority || 'Medium', lead.next_follow_up || '', updatedAt, isDeleted, targetSyncStatus, uuid]
        );
        summary.updated += 1;
      } else {
        summary.skippedDuplicates += 1;
      }
    }

    if (summary.inserted > 0 || summary.updated > 0) {
      // Keep lead-only vs confirmed-client status accurate after cloud pull or backup restore
      await this.run(`
        UPDATE clients SET is_confirmed = 0
        WHERE EXISTS (
          SELECT 1 FROM leads l
          WHERE l.client_id = clients.id
            AND COALESCE(l.is_deleted, 0) = 0
            AND COALESCE(l.status, 'New') NOT IN ('Converted', 'Completed')
        )
        AND NOT EXISTS (
          SELECT 1 FROM leads l2
          WHERE l2.client_id = clients.id
            AND COALESCE(l2.is_deleted, 0) = 0
            AND l2.status IN ('Converted', 'Completed')
        )
        AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.client_id = clients.id AND COALESCE(d.is_deleted, 0) = 0)
        AND NOT EXISTS (SELECT 1 FROM invoices inv WHERE inv.client_id = clients.id AND COALESCE(inv.is_deleted, 0) = 0)
        AND NOT EXISTS (SELECT 1 FROM income inc WHERE inc.client_id = clients.id AND COALESCE(inc.is_deleted, 0) = 0)
      `);
      this.dataRefreshed$.next();
    }

    return summary;
  }

  async exportActiveBackup(): Promise<BackupPayload> {
    const all = await this.getRecordsForSync(false);
    return {
      format: 'clientx-backup',
      version: 1,
      exportedAt: this.nowIso(),
      clients: all.clients.filter((r) => !r.is_deleted),
      domains: all.domains.filter((r) => !r.is_deleted),
      income: all.income.filter((r) => !r.is_deleted),
      invoices: all.invoices.filter((r) => !r.is_deleted),
      leads: all.leads.filter((r) => !r.is_deleted)
    };
  }

  async getDatabaseStats(): Promise<DatabaseStats> {
    const tables = ['clients', 'domains', 'income', 'invoices', 'leads'] as const;
    const counts = { clients: 0, domains: 0, income: 0, invoices: 0, leads: 0 };
    let totalRecords = 0;
    let syncedRecords = 0;
    let pendingRecords = 0;

    for (const table of tables) {
      const row = await this.get(
        `SELECT 
          COUNT(*) as total,
          SUM(CASE WHEN sync_status = 'synced' THEN 1 ELSE 0 END) as synced,
          SUM(CASE WHEN sync_status = 'pending' THEN 1 ELSE 0 END) as pending
         FROM ${table} WHERE COALESCE(is_deleted, 0) = 0`
      );
      const t = Number(row?.total || 0);
      const s = Number(row?.synced || 0);
      const p = Number(row?.pending || 0);
      counts[table] = t;
      totalRecords += t;
      syncedRecords += s;
      pendingRecords += p;
    }

    return { totalRecords, syncedRecords, pendingRecords, counts };
  }

  async getPendingRecordsDetail(): Promise<PendingQueueItem[]> {
    const items: PendingQueueItem[] = [];

    const clients = await this.all(
      `SELECT id, uuid, name, business_name, sync_status, updated_at FROM clients WHERE sync_status = 'pending' AND COALESCE(is_deleted, 0) = 0`
    );
    for (const c of clients) {
      items.push({
        recordType: 'Client',
        table: 'clients',
        id: c.id,
        uuid: c.uuid || '',
        displayName: c.name || 'Unnamed Client',
        subtitle: c.business_name || 'Client Record',
        syncStatus: c.sync_status || 'pending',
        updatedAt: c.updated_at || ''
      });
    }

    const leads = await this.all(
      `SELECT l.id, l.uuid, l.source, l.status, l.sync_status, l.updated_at, c.name as client_name, c.business_name
       FROM leads l LEFT JOIN clients c ON l.client_id = c.id
       WHERE l.sync_status = 'pending' AND COALESCE(l.is_deleted, 0) = 0`
    );
    for (const l of leads) {
      items.push({
        recordType: 'Lead',
        table: 'leads',
        id: l.id,
        uuid: l.uuid || '',
        displayName: l.business_name || l.client_name || 'Lead',
        subtitle: `${l.client_name || 'Client'} • ${l.status || 'New'}`,
        syncStatus: l.sync_status || 'pending',
        updatedAt: l.updated_at || ''
      });
    }

    const domains = await this.all(
      `SELECT d.id, d.uuid, d.domain_name, d.sync_status, d.updated_at, c.name as client_name
       FROM domains d LEFT JOIN clients c ON d.client_id = c.id
       WHERE d.sync_status = 'pending' AND COALESCE(d.is_deleted, 0) = 0`
    );
    for (const d of domains) {
      items.push({
        recordType: 'Domain',
        table: 'domains',
        id: d.id,
        uuid: d.uuid || '',
        displayName: d.domain_name || 'Domain',
        subtitle: d.client_name || 'Domain Renewal',
        syncStatus: d.sync_status || 'pending',
        updatedAt: d.updated_at || ''
      });
    }

    const invoices = await this.all(
      `SELECT i.id, i.uuid, i.invoice_number, i.sync_status, i.updated_at, c.name as client_name
       FROM invoices i LEFT JOIN clients c ON i.client_id = c.id
       WHERE i.sync_status = 'pending' AND COALESCE(i.is_deleted, 0) = 0`
    );
    for (const inv of invoices) {
      items.push({
        recordType: 'Invoice',
        table: 'invoices',
        id: inv.id,
        uuid: inv.uuid || '',
        displayName: inv.client_name || inv.invoice_number,
        subtitle: inv.invoice_number,
        syncStatus: inv.sync_status || 'pending',
        updatedAt: inv.updated_at || ''
      });
    }

    const income = await this.all(
      `SELECT inc.id, inc.uuid, inc.amount, inc.payment_method, inc.sync_status, inc.updated_at, c.name as client_name
       FROM income inc LEFT JOIN clients c ON inc.client_id = c.id
       WHERE inc.sync_status = 'pending' AND COALESCE(inc.is_deleted, 0) = 0`
    );
    for (const inc of income) {
      items.push({
        recordType: 'Income',
        table: 'income',
        id: inc.id,
        uuid: inc.uuid || '',
        displayName: inc.client_name || 'Payment',
        subtitle: `₹${Number(inc.amount || 0).toLocaleString('en-IN')} • ${inc.payment_method || ''}`,
        syncStatus: inc.sync_status || 'pending',
        updatedAt: inc.updated_at || ''
      });
    }

    return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  async getSyncHistory(): Promise<SyncHistoryEntry[]> {
    try {
      const raw = await this.getSyncMeta('sync_history');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async appendSyncHistory(entry: Omit<SyncHistoryEntry, 'id' | 'timestamp'>): Promise<void> {
    const existing = await this.getSyncHistory();
    const next: SyncHistoryEntry[] = [
      {
        id: this.newUuid(),
        timestamp: this.nowIso(),
        ...entry
      },
      ...existing
    ].slice(0, 30);
    await this.setSyncMeta('sync_history', JSON.stringify(next));
  }

  async getClientFullProfile(clientId: number): Promise<ClientFullProfile> {
    const client = await this.get('SELECT * FROM clients WHERE id = ? AND COALESCE(is_deleted, 0) = 0', [clientId]);
    const domains = await this.all(
      'SELECT d.*, c.name as client_name FROM domains d LEFT JOIN clients c ON d.client_id = c.id WHERE d.client_id = ? AND COALESCE(d.is_deleted, 0) = 0 ORDER BY d.expiry_date ASC',
      [clientId]
    );
    const income = await this.all(
      'SELECT i.*, c.name as client_name FROM income i LEFT JOIN clients c ON i.client_id = c.id WHERE i.client_id = ? AND COALESCE(i.is_deleted, 0) = 0 ORDER BY i.payment_date DESC',
      [clientId]
    );
    const invoices = await this.all(
      'SELECT i.*, c.name as client_name, c.business_name as client_business, c.email as client_email, c.phone as client_phone FROM invoices i LEFT JOIN clients c ON i.client_id = c.id WHERE i.client_id = ? AND COALESCE(i.is_deleted, 0) = 0 ORDER BY i.issue_date DESC',
      [clientId]
    );
    const leads = await this.all(
      'SELECT l.*, c.name, c.business_name, c.phone, c.email, c.notes FROM leads l INNER JOIN clients c ON l.client_id = c.id WHERE l.client_id = ? AND COALESCE(l.is_deleted, 0) = 0 ORDER BY l.id DESC',
      [clientId]
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (const d of domains) {
      if (d.expiry_date) {
        const exp = new Date(d.expiry_date);
        exp.setHours(0, 0, 0, 0);
        d.days_remaining = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 3600 * 24));
      } else {
        d.days_remaining = 999;
      }
    }

    const totalPaid = income.reduce((sum: number, item: Income) => sum + Number(item.amount || 0), 0);
    const pendingInvoiceTotal = invoices
      .filter((inv: Invoice) => inv.status !== 'Paid')
      .reduce((sum: number, inv: Invoice) => sum + Number(inv.total || 0), 0);

    return {
      client: client || null,
      domains,
      income,
      invoices,
      leads,
      totalPaid,
      pendingInvoiceTotal
    };
  }
}
