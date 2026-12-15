import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DatabaseService } from '../../services/database.service';
import { CloudSyncService, CloudSyncStatus } from '../../services/cloud-sync.service';
import { BackupService } from '../../services/backup.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css'
})
export class SettingsComponent implements OnInit, OnDestroy {
  dbStatus: 'Connected' | 'Disconnected' | 'Testing...' = 'Testing...';
  dbPath: string = '%APPDATA%/ClientX/clientx.db';
  appVersion = '1.0.0';
  updateCheckMsg = '';
  checkingUpdates = false;

  // Cloud Sync Form & Status
  cloudStatus!: CloudSyncStatus;
  apiUrlInput = '';
  loginEmail = 'clientx.workspace@gmail.com';
  loginPassword = '';
  autoSyncEnabled = true;
  cloudAuthLoading = false;
  cloudFeedback = '';
  cloudError = '';

  // Export / Import state
  backupEncryptionPassword = '';
  importDecryptionPassword = '';
  backupBusy = false;
  backupFeedback = '';
  backupError = '';

  private sub?: Subscription;

  constructor(
    private db: DatabaseService,
    public cloudSync: CloudSyncService,
    private backupService: BackupService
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
    this.sub = this.cloudSync.status$.subscribe((status) => {
      this.cloudStatus = status;
    });
    this.testConnection();
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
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
        this.updateCheckMsg = `Update v${res.version} found! Check the update window.`;
      } else {
        this.updateCheckMsg = `You are on the latest version (v${this.appVersion}).`;
      }
    } finally {
      this.checkingUpdates = false;
    }
  }

  // --- CLOUD SYNC ACTIONS ---
  saveApiUrl() {
    this.cloudSync.setApiBaseUrl(this.apiUrlInput);
    this.cloudFeedback = `Backend API URL saved: ${this.cloudSync.getApiBaseUrl()}`;
    this.cloudError = '';
  }

  onAutoSyncToggle() {
    this.cloudSync.setAutoSyncEnabled(this.autoSyncEnabled);
  }

  async signInToCloud() {
    this.cloudError = '';
    this.cloudFeedback = '';
    if (!this.loginEmail.trim() || !this.loginPassword) {
      this.cloudError = 'Please enter both email and password.';
      return;
    }

    this.cloudAuthLoading = true;
    try {
      await this.cloudSync.login(this.loginEmail.trim(), this.loginPassword, this.apiUrlInput);
      this.loginPassword = '';
      this.cloudFeedback = 'Signed in and initial cloud sync completed.';
    } catch (err: any) {
      this.cloudError = err.message || 'Sign in failed.';
    } finally {
      this.cloudAuthLoading = false;
    }
  }

  signOutCloud() {
    this.cloudSync.logout();
    this.cloudFeedback = 'Signed out of cloud account.';
    this.cloudError = '';
  }

  async manualSync(forceFull = false) {
    this.cloudError = '';
    this.cloudFeedback = '';
    if (forceFull) {
      await this.db.markAllPending();
    }
    const res = await this.cloudSync.syncNow(forceFull);
    if (this.cloudStatus.state === 'error') {
      this.cloudError = res.message;
    } else {
      this.cloudFeedback = res.message;
    }
  }

  // --- EXPORT & IMPORT ---
  async exportJsonBackup() {
    this.backupError = '';
    this.backupFeedback = '';
    this.backupBusy = true;
    try {
      const res = await this.backupService.exportJson(this.backupEncryptionPassword);
      if (res.saved) {
        this.backupFeedback = this.backupEncryptionPassword.trim()
          ? `Encrypted backup saved to ${res.filePath}`
          : `JSON backup saved to ${res.filePath}`;
      }
    } catch (err: any) {
      this.backupError = err.message || 'Failed to export JSON backup.';
    } finally {
      this.backupBusy = false;
    }
  }

  async exportCsvBackup() {
    this.backupError = '';
    this.backupFeedback = '';
    this.backupBusy = true;
    try {
      const res = await this.backupService.exportCsv();
      if (res.saved) {
        this.backupFeedback = `CSV backup saved to ${res.filePath}`;
      }
    } catch (err: any) {
      this.backupError = err.message || 'Failed to export CSV backup.';
    } finally {
      this.backupBusy = false;
    }
  }

  async importBackupElectron() {
    this.backupError = '';
    this.backupFeedback = '';
    if (!window.electronAPI?.openBackupFile) {
      this.backupError = 'Use the file picker below in browser mode.';
      return;
    }

    this.backupBusy = true;
    try {
      const file = await window.electronAPI.openBackupFile();
      if (file.canceled || !file.content || !file.filePath) {
        return;
      }
      await this.processImportedFile(file.content, file.filePath);
    } catch (err: any) {
      this.backupError =
        err.message === 'PASSWORD_REQUIRED'
          ? 'This backup is encrypted. Enter the decryption password below and try importing again.'
          : err.message || 'Import failed.';
    } finally {
      this.backupBusy = false;
    }
  }

  async onBrowserFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.backupError = '';
    this.backupFeedback = '';
    this.backupBusy = true;
    try {
      const content = await file.text();
      await this.processImportedFile(content, file.name);
    } catch (err: any) {
      this.backupError = err.message || 'Import failed.';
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
    this.backupFeedback = `Restore complete: ${summary.inserted} inserted, ${summary.updated} updated, ${summary.skippedDuplicates} duplicates skipped.`;
  }

  // --- EXISTING UTILITIES ---
  async generateMockData() {
    if (!confirm('Are you sure you want to load mock demonstration data? This will add clients, domains, income logs, and invoices to the database.')) {
      return;
    }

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
        next_follow_up: '2024-05-29T11:30'
      });
      await this.db.addLead({
        client_id: c2,
        source: 'Referral',
        status: 'In Progress',
        priority: 'Medium',
        next_follow_up: '2024-05-30T14:00'
      });

      alert('Mock demonstration data successfully loaded. Please visit the Dashboard!');
      this.testConnection();
    } catch (e) {
      console.error(e);
      alert('Error seeding database.');
    }
  }

  async clearDatabase() {
    if (!confirm('WARNING: Are you sure you want to delete all local SQLite database entries? This action is permanent and cannot be undone.')) {
      return;
    }

    try {
      const runQuery = window.electronAPI ? window.electronAPI.dbRun : async () => ({ id: 0, changes: 0 });
      if (window.electronAPI) {
        await runQuery('DELETE FROM income');
        await runQuery('DELETE FROM invoices');
        await runQuery('DELETE FROM domains');
        await runQuery('DELETE FROM leads');
        await runQuery('DELETE FROM clients');
        await runQuery('DELETE FROM sync_meta');
        alert('All local database tables successfully wiped.');
      } else {
        alert('Database query not available.');
      }
      this.testConnection();
    } catch (e) {
      console.error(e);
      alert('Error resetting database.');
    }
  }
}
