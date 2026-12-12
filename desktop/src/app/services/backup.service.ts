import { Injectable } from '@angular/core';
import { BackupPayload, DatabaseService, ImportSummary } from './database.service';

@Injectable({
  providedIn: 'root'
})
export class BackupService {
  constructor(private db: DatabaseService) {}

  private formatTimestamp(): string {
    return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  }

  private escapeCsv(val: any): string {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  private parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (inQuotes) {
        if (char === '"' && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          current += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          result.push(current);
          current = '';
        } else {
          current += char;
        }
      }
    }
    result.push(current);
    return result;
  }

  private downloadInBrowser(filename: string, content: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async exportJson(encryptionPassword?: string): Promise<{ saved: boolean; filePath?: string }> {
    const payload = await this.db.exportActiveBackup();
    const rawJson = JSON.stringify(payload, null, 2);

    const isEncrypted = Boolean(encryptionPassword && encryptionPassword.trim().length > 0);
    let content = rawJson;
    let defaultName = `clientx-backup-${this.formatTimestamp()}.json`;
    let filters = [{ name: 'JSON Backup', extensions: ['json'] }];

    if (isEncrypted) {
      if (!window.electronAPI?.encryptBackup) {
        throw new Error('Encrypted backup export requires the Electron desktop environment.');
      }
      content = await window.electronAPI.encryptBackup({
        plainText: rawJson,
        password: encryptionPassword!.trim()
      });
      defaultName = `clientx-backup-${this.formatTimestamp()}.cxbackup`;
      filters = [{ name: 'Encrypted ClientX Backup', extensions: ['cxbackup'] }];
    }

    if (window.electronAPI?.saveBackupFile) {
      const res = await window.electronAPI.saveBackupFile({ defaultName, content, filters });
      return { saved: !res.canceled, filePath: res.filePath };
    }

    this.downloadInBrowser(defaultName, content, 'application/json');
    return { saved: true, filePath: defaultName };
  }

  async exportCsv(): Promise<{ saved: boolean; filePath?: string }> {
    const payload = await this.db.exportActiveBackup();
    const columns = [
      'record_type',
      'uuid',
      'client_uuid',
      'name',
      'business_name',
      'phone',
      'email',
      'notes',
      'domain_name',
      'registration_date',
      'expiry_date',
      'renewal_price',
      'tax',
      'total_amount',
      'amount',
      'payment_date',
      'payment_method',
      'description',
      'invoice_number',
      'issue_date',
      'due_date',
      'subtotal',
      'total',
      'items',
      'source',
      'status',
      'priority',
      'next_follow_up',
      'created_at',
      'updated_at'
    ];

    const lines: string[] = [columns.join(',')];
    const appendRows = (type: string, rows: any[]) => {
      for (const row of rows) {
        const record = { ...row, record_type: type };
        lines.push(columns.map((col) => this.escapeCsv(record[col])).join(','));
      }
    };

    appendRows('client', payload.clients);
    appendRows('domain', payload.domains);
    appendRows('income', payload.income);
    appendRows('invoice', payload.invoices);
    appendRows('lead', payload.leads);

    const csvContent = lines.join('\r\n');
    const defaultName = `clientx-backup-${this.formatTimestamp()}.csv`;

    if (window.electronAPI?.saveBackupFile) {
      const res = await window.electronAPI.saveBackupFile({
        defaultName,
        content: csvContent,
        filters: [{ name: 'CSV Backup', extensions: ['csv'] }]
      });
      return { saved: !res.canceled, filePath: res.filePath };
    }

    this.downloadInBrowser(defaultName, csvContent, 'text/csv;charset=utf-8;');
    return { saved: true, filePath: defaultName };
  }

  private parseCsvBackup(csvContent: string): BackupPayload {
    const lines = csvContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('CSV backup file is empty or missing rows.');
    }

    const headers = this.parseCsvLine(lines[0]);
    const payload: BackupPayload = { clients: [], domains: [], income: [], invoices: [], leads: [] };

    for (let i = 1; i < lines.length; i++) {
      const values = this.parseCsvLine(lines[i]);
      const obj: any = {};
      headers.forEach((h, idx) => {
        obj[h] = values[idx] ?? '';
      });

      const type = obj.record_type;
      if (type === 'client') payload.clients.push(obj);
      else if (type === 'domain') payload.domains.push(obj);
      else if (type === 'income') payload.income.push(obj);
      else if (type === 'invoice') payload.invoices.push(obj);
      else if (type === 'lead') payload.leads.push(obj);
    }

    return payload;
  }

  async importFromContent(
    rawContent: string,
    fileName: string,
    decryptionPassword?: string
  ): Promise<ImportSummary> {
    let payload: BackupPayload;
    const lower = fileName.toLowerCase();

    if (lower.endsWith('.csv')) {
      payload = this.parseCsvBackup(rawContent);
    } else {
      let jsonText = rawContent;
      const maybeParsed = JSON.parse(rawContent);
      if (maybeParsed?.format === 'clientx-encrypted-backup') {
        if (!decryptionPassword) {
          throw new Error('PASSWORD_REQUIRED');
        }
        if (!window.electronAPI?.decryptBackup) {
          throw new Error('Decrypting .cxbackup files requires the Electron desktop environment.');
        }
        jsonText = await window.electronAPI.decryptBackup({
          cipherText: rawContent,
          password: decryptionPassword
        });
      }
      payload = JSON.parse(jsonText);
    }

    if (!payload || !Array.isArray(payload.clients)) {
      throw new Error('Invalid ClientX backup structure.');
    }

    return await this.db.applyIncomingRecords(payload, { markAsSynced: false });
  }
}
