import { Component, OnInit, OnDestroy, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  DatabaseService,
  DatabaseStats,
  PendingQueueItem,
  SyncHistoryEntry
} from '../../services/database.service';
import { CloudSyncService, CloudSyncStatus } from '../../services/cloud-sync.service';
import { BackupService } from '../../services/backup.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css'
})
export class SettingsComponent implements OnInit, OnDestroy, OnChanges {
  @Input() logSearchQuery = '';

  dbStatus: 'Connected' | 'Disconnected' | 'Testing...' = 'Testing...';
  dbPath = '%APPDATA%/ClientX/clientx.db';
  appVersion = '1.0.0';
  updateCheckMsg = '';
  checkingUpdates = false;

  // Live Stats, Queue & History
  stats: DatabaseStats = {
    totalRecords: 0,
    syncedRecords: 0,
    pendingRecords: 0,
    counts: { clients: 0, domains: 0, income: 0, invoices: 0, leads: 0 }
  };
  pendingItems: PendingQueueItem[] = [];
  syncHistory: SyncHistoryEntry[] = [];
  filteredHistory: SyncHistoryEntry[] = [];

  // Cloud Sync Form & Status
  cloudStatus!: CloudSyncStatus;
  apiUrlInput = '';
  loginEmail = 'clientx.workspace@gmail.com';
  loginPassword = '';
  autoSyncEnabled = true;
  cloudAuthLoading = false;
  showUtilitiesDrawer = false;
  showEncryptionOptions = false;

  // Export / Import state
  backupEncryptionPassword = '';
  importDecryptionPassword = '';
  backupBusy = false;
  isDragOver = false;

  private subs: Subscription[] = [];

  constructor(
    private db: DatabaseService,
    public cloudSync: CloudSyncService,
    private backupService: BackupService,
    private ui: UiFeedbackService
  ) {
    this.cloudStatus = this.cloudSync.status$.value;
  }

  async ngOnInit() {
    this.apiUrlInput = this.cloudSync.getApiBaseUrl();
    this.autoSyncEnabled = this.cloudSync.isAutoSyncEnabled();
    this.dbPath = await this.db.getDbPath();
    if (window.electronAPI?.getAppVersion) {
      this.appVersion = await window.electronAPI.getAppVersion().catch(() => '1.0.0');
    }

    this.subs.push(
      this.cloudSync.status$.subscribe((status) => {
        this.cloudStatus = status;
        this.refreshAll();
      }),
      this.db.localChange$.subscribe(() => this.refreshAll()),
      this.db.dataRefreshed$.subscribe(() => this.refreshAll())
    );

    await this.testConnection();
    await this.refreshAll();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['logSearchQuery']) {
      this.filterHistory();
    }
  }

  ngOnDestroy() {
    this.subs.forEach((s) => s.unsubscribe());
  }

  async refreshAll() {
    try {
      const [stats, pending, history] = await Promise.all([
        this.db.getDatabaseStats(),
        this.db.getPendingRecordsDetail(),
        this.db.getSyncHistory()
      ]);
      this.stats = stats;
      this.pendingItems = pending;
      this.syncHistory = history;
      this.filterHistory();
    } catch (err) {
      console.error('Error loading backup metrics:', err);
    }
  }

  filterHistory() {
    const q = (this.logSearchQuery || '').trim().toLowerCase();
    if (!q) {
      this.filteredHistory = [...this.syncHistory];
      return;
    }
    this.filteredHistory = this.syncHistory.filter(
      (h) =>
        h.direction.toLowerCase().includes(q) ||
        h.recordType.toLowerCase().includes(q) ||
        h.status.toLowerCase().includes(q) ||
        (h.message && h.message.toLowerCase().includes(q))
    );
  }

  getEstimatedSizeLabel(): string {
    const kb = Math.max(24, Math.round(this.stats.totalRecords * 1.8));
    if (kb >= 1024) {
      return `${(kb / 1024).toFixed(1)} MB`;
    }
    return `${kb} KB`;
  }

  getRelativeLastSync(): string {
    if (!this.cloudStatus?.lastSyncAt) return 'Not synced yet';
    const diffMs = Date.now() - new Date(this.cloudStatus.lastSyncAt).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Synced just now';
    if (mins < 60) return `Synced ${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Synced ${hrs}h ago`;
    return `Synced ${Math.floor(hrs / 24)}d ago`;
  }

  shortUuid(uuid: string): string {
    if (!uuid) return '—';
    return uuid.length > 13 ? `${uuid.slice(0, 8)}-${uuid.slice(-4)}` : uuid;
  }

  async testConnection() {
    this.dbStatus = 'Testing...';
    try {
      await this.db.getClients();
      this.dbStatus = 'Connected';
    } catch (e) {
      console.error(e);
      this.dbStatus = 'Disconnected';
    }
  }

  async checkForAppUpdates() {
    if (!window.electronAPI?.checkForUpdates) {
      this.updateCheckMsg = 'Auto-update runs in the installed Windows app.';
      this.ui.toast(this.updateCheckMsg, 'info');
      return;
    }
    this.checkingUpdates = true;
    this.updateCheckMsg = 'Checking GitHub Releases for updates...';
    try {
      const res = await window.electronAPI.checkForUpdates();
      if (!res.supported) {
        this.updateCheckMsg = res.reason || 'Auto-update runs in the installed Windows app.';
      } else if (res.error) {
        this.updateCheckMsg = `Update check error: ${res.error}`;
      } else if (res.version && res.version !== this.appVersion) {
        this.updateCheckMsg = `Update v${res.version} found!`;
      } else {
        this.updateCheckMsg = `You are on the latest version (v${this.appVersion}).`;
      }
      this.ui.toast(this.updateCheckMsg, 'info');
    } finally {
      this.checkingUpdates = false;
    }
  }

  // --- CLOUD SYNC ACTIONS ---
  saveApiUrl() {
    this.cloudSync.setApiBaseUrl(this.apiUrlInput);
    this.ui.toast(`Backend API URL saved: ${this.cloudSync.getApiBaseUrl()}`, 'success');
  }

  onAutoSyncToggle() {
    this.cloudSync.setAutoSyncEnabled(this.autoSyncEnabled);
    this.ui.toast(
      this.autoSyncEnabled ? 'Auto-Sync enabled' : 'Auto-Sync paused',
      'info',
      2200
    );
  }

  async signInToCloud() {
    if (!this.loginEmail.trim() || !this.loginPassword) {
      this.ui.toast('Please enter both email and password.', 'warning');
      return;
    }

    this.cloudAuthLoading = true;
    try {
      await this.cloudSync.login(this.loginEmail.trim(), this.loginPassword, this.apiUrlInput);
      this.loginPassword = '';
      this.ui.toast('Connected to MongoDB Atlas and synced!', 'success');
      await this.refreshAll();
    } catch (err: any) {
      this.ui.toast(err.message || 'Sign in failed.', 'error');
    } finally {
      this.cloudAuthLoading = false;
    }
  }

  signOutCloud() {
    this.cloudSync.logout();
    this.ui.toast('Signed out of cloud account.', 'info');
  }

  async manualSync(forceFull = false) {
    if (!this.cloudStatus.isAuthenticated) {
      this.showUtilitiesDrawer = true;
      this.ui.toast('Sign in to your Cloud Account below to sync with MongoDB Atlas.', 'info');
      return;
    }
    if (forceFull) {
      await this.db.markAllPending();
    }
    const res = await this.cloudSync.syncNow(forceFull);
    if (this.cloudStatus.state === 'error') {
      this.ui.toast(res.message, 'error');
    } else {
      this.ui.toast(res.message, 'success');
    }
    await this.refreshAll();
  }

  // --- EXPORT & IMPORT ---
  async exportJsonBackup() {
    this.backupBusy = true;
    try {
      const res = await this.backupService.exportJson(this.backupEncryptionPassword);
      if (res.saved) {
        const msg = this.backupEncryptionPassword.trim()
          ? `Encrypted backup saved to ${res.filePath}`
          : `JSON backup saved to ${res.filePath}`;
        this.ui.toast(msg, 'success');
      }
    } catch (err: any) {
      this.ui.toast(err.message || 'Failed to export JSON backup.', 'error');
    } finally {
      this.backupBusy = false;
    }
  }

  async exportCsvBackup() {
    this.backupBusy = true;
    try {
      const res = await this.backupService.exportCsv();
      if (res.saved) {
        this.ui.toast(`CSV backup saved to ${res.filePath}`, 'success');
      }
    } catch (err: any) {
      this.ui.toast(err.message || 'Failed to export CSV backup.', 'error');
    } finally {
      this.backupBusy = false;
    }
  }

  async triggerDropzoneBrowse(fileInput: HTMLInputElement) {
    if (window.electronAPI?.openBackupFile) {
      this.backupBusy = true;
      try {
        const file = await window.electronAPI.openBackupFile();
        if (!file.canceled && file.content && file.filePath) {
          await this.processImportedFile(file.content, file.filePath);
        }
      } catch (err: any) {
        const msg =
          err.message === 'PASSWORD_REQUIRED'
            ? 'This backup is encrypted. Enter the decryption password in Encryption Options and try again.'
            : err.message || 'Import failed.';
        if (err.message === 'PASSWORD_REQUIRED') {
          this.showEncryptionOptions = true;
        }
        this.ui.toast(msg, 'error', 5000);
      } finally {
        this.backupBusy = false;
      }
      return;
    }
    fileInput.click();
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = true;
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
  }

  async onFileDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    this.backupBusy = true;
    try {
      const content = await file.text();
      await this.processImportedFile(content, file.name);
    } catch (err: any) {
      if (err.message === 'PASSWORD_REQUIRED') {
        this.showEncryptionOptions = true;
        this.ui.toast('Encrypted backup detected — enter decryption password and drop again.', 'warning', 4500);
      } else {
        this.ui.toast(err.message || 'Restore failed.', 'error');
      }
    } finally {
      this.backupBusy = false;
    }
  }

  async onBrowserFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.backupBusy = true;
    try {
      const content = await file.text();
      await this.processImportedFile(content, file.name);
    } catch (err: any) {
      if (err.message === 'PASSWORD_REQUIRED') {
        this.showEncryptionOptions = true;
      }
      this.ui.toast(err.message || 'Import failed.', 'error');
    } finally {
      this.backupBusy = false;
      input.value = '';
    }
  }

  private async processImportedFile(content: string, fileName: string) {
    const summary = await this.backupService.importFromContent(
      content,
      fileName,
      this.importDecryptionPassword
    );
    this.ui.toast(
      `Restore complete: ${summary.inserted} inserted, ${summary.updated} updated, ${summary.skippedDuplicates} skipped.`,
      'success',
      4500
    );
    await this.refreshAll();
  }

  // --- SYSTEM UTILITIES ---
  async generateMockData() {
    const ok = await this.ui.confirm({
      title: 'Load Demonstration Data',
      message: 'This will add sample clients, domains, income logs, invoices, and leads to your local SQLite database.',
      confirmText: 'Load Mock Data',
      tone: 'primary'
    });
    if (!ok) return;

    try {
      const c1 = await this.db.addClient({
        name: 'Acme Technologies',
        business_name: 'Acme Tech LLC',
        phone: '+91 98765 00125',
        email: 'info@acmetech.com',
        notes: 'Premium enterprise client.'
      });

      const c2 = await this.db.addClient({
        name: 'Digital Solutions',
        business_name: 'Digital Solutions Inc.',
        phone: '+91 98765 00124',
        email: 'billing@digitalsolutions.in',
        notes: 'Retainer services client.'
      });

      const c3 = await this.db.addClient({
        name: 'Web Innovators',
        business_name: 'Web Innovators Ltd.',
        phone: '+91 98765 00123',
        email: 'accounts@webinnovators.net',
        notes: 'Monthly maintenance client.'
      });

      const c4 = await this.db.addClient({
        name: 'Tech Growth Pvt Ltd',
        business_name: 'Tech Growth Systems',
        phone: '+91 98765 00122',
        email: 'contact@techgrowth.com',
        notes: 'Custom web apps development.'
      });

      const c5 = await this.db.addClient({
        name: 'Bright Future Inc.',
        business_name: 'Bright Future Agency',
        phone: '+91 98765 00121',
        email: 'payments@brightfuture.org',
        notes: 'Marketing automation services.'
      });

      const d1Expiry = new Date(new Date().setDate(new Date().getDate() + 5)).toISOString().split('T')[0];
      await this.db.addDomain({
        client_id: c1,
        domain_name: 'example.com',
        registration_date: '2023-05-31',
        expiry_date: d1Expiry,
        renewal_price: 13500,
        tax: 2430,
        total_amount: 15930,
        status: 'Active'
      });

      const d2Expiry = new Date(new Date().setDate(new Date().getDate() + 12)).toISOString().split('T')[0];
      await this.db.addDomain({
        client_id: c2,
        domain_name: 'mybusiness.in',
        registration_date: '2023-06-07',
        expiry_date: d2Expiry,
        renewal_price: 7500,
        tax: 1350,
        total_amount: 8850,
        status: 'Active'
      });

      const d3Expiry = new Date(new Date().setDate(new Date().getDate() + 18)).toISOString().split('T')[0];
      await this.db.addDomain({
        client_id: c3,
        domain_name: 'techcorp.com',
        registration_date: '2023-06-13',
        expiry_date: d3Expiry,
        renewal_price: 10500,
        tax: 1890,
        total_amount: 12390,
        status: 'Active'
      });

      const d4Expiry = new Date(new Date().setDate(new Date().getDate() + 25)).toISOString().split('T')[0];
      await this.db.addDomain({
        client_id: c4,
        domain_name: 'innovate.net',
        registration_date: '2023-06-20',
        expiry_date: d4Expiry,
        renewal_price: 4500,
        tax: 810,
        total_amount: 5310,
        status: 'Active'
      });

      const d5Expiry = new Date(new Date().setDate(new Date().getDate() - 10)).toISOString().split('T')[0];
      await this.db.addDomain({
        client_id: c5,
        domain_name: 'brightdesign.org',
        registration_date: '2023-06-24',
        expiry_date: d5Expiry,
        renewal_price: 8000,
        tax: 1440,
        total_amount: 9440,
        status: 'Expired'
      });

      await this.db.addIncome({
        client_id: c1,
        amount: 15930,
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'UPI',
        description: 'Payment received for INV-2024-00125'
      });

      await this.db.addIncome({
        client_id: c2,
        amount: 8850,
        payment_date: new Date(new Date().setDate(new Date().getDate() - 1)).toISOString().split('T')[0],
        payment_method: 'Bank Transfer',
        description: 'Payment received for INV-2024-00124'
      });

      await this.db.addIncome({
        client_id: c3,
        amount: 12390,
        payment_date: new Date(new Date().setDate(new Date().getDate() - 2)).toISOString().split('T')[0],
        payment_method: 'UPI',
        description: 'Payment received for INV-2024-00123'
      });

      await this.db.addInvoice({
        client_id: c1,
        invoice_number: 'INV-2024-00125',
        issue_date: new Date(new Date().setDate(new Date().getDate() - 5)).toISOString().split('T')[0],
        due_date: new Date(new Date().setDate(new Date().getDate() + 10)).toISOString().split('T')[0],
        subtotal: 13500,
        total: 15930,
        status: 'Paid',
        items: JSON.stringify([{ description: 'Development Services', quantity: 1, price: 13500 }])
      });

      await this.db.addInvoice({
        client_id: c2,
        invoice_number: 'INV-2024-00124',
        issue_date: new Date(new Date().setDate(new Date().getDate() - 6)).toISOString().split('T')[0],
        due_date: new Date(new Date().setDate(new Date().getDate() + 9)).toISOString().split('T')[0],
        subtotal: 7500,
        total: 8850,
        status: 'Paid',
        items: JSON.stringify([{ description: 'Consulting Services', quantity: 1, price: 7500 }])
      });

      await this.db.addInvoice({
        client_id: c3,
        invoice_number: 'INV-2024-00123',
        issue_date: new Date(new Date().setDate(new Date().getDate() - 8)).toISOString().split('T')[0],
        due_date: new Date(new Date().setDate(new Date().getDate() + 7)).toISOString().split('T')[0],
        subtotal: 10500,
        total: 12390,
        status: 'Pending',
        items: JSON.stringify([{ description: 'Website Redesign', quantity: 1, price: 10500 }])
      });

      await this.db.addLead({
        client_id: c1,
        source: 'Website',
        status: 'New',
        priority: 'High',
        next_follow_up: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 16)
      });
      await this.db.addLead({
        client_id: c2,
        source: 'Referral',
        status: 'In Progress',
        priority: 'Medium',
        next_follow_up: new Date(Date.now() + 86400000 * 4).toISOString().slice(0, 16)
      });

      this.ui.toast('Mock demonstration data successfully loaded!', 'success');
      await this.testConnection();
      await this.refreshAll();
    } catch (e) {
      console.error(e);
      this.ui.toast('Error seeding database.', 'error');
    }
  }

  async clearDatabase() {
    const ok = await this.ui.confirm({
      title: 'Wipe Local SQLite Database?',
      message: 'All local clients, domains, income, invoices, and leads will be permanently deleted from this device. This cannot be undone.',
      confirmText: 'Wipe Database',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      const runQuery = window.electronAPI ? window.electronAPI.dbRun : async () => ({ id: 0, changes: 0 });
      if (window.electronAPI) {
        await runQuery('DELETE FROM income');
        await runQuery('DELETE FROM invoices');
        await runQuery('DELETE FROM domains');
        await runQuery('DELETE FROM leads');
        await runQuery('DELETE FROM clients');
        await runQuery('DELETE FROM sync_meta');
        this.ui.toast('All local database tables wiped.', 'success');
      } else {
        this.ui.toast('Database query not available in browser preview.', 'warning');
      }
      await this.testConnection();
      await this.refreshAll();
    } catch (e) {
      console.error(e);
      this.ui.toast('Error resetting database.', 'error');
    }
  }
}
