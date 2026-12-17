import { Component, OnInit, OnDestroy, ViewChild, ElementRef, HostListener, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';

// Components
import { IconComponent } from './components/icon/icon.component';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { ClientsComponent } from './components/clients/clients.component';
import { LeadsComponent } from './components/leads/leads.component';
import { DomainsComponent } from './components/domains/domains.component';
import { IncomeComponent } from './components/income/income.component';
import { InvoicesComponent } from './components/invoices/invoices.component';
import { SettingsComponent } from './components/settings/settings.component';
import { RecordDetailModalComponent } from './components/record-detail-modal/record-detail-modal.component';
import { UiOverlayComponent } from './components/ui-overlay/ui-overlay.component';

// Services
import { DatabaseService } from './services/database.service';
import { CloudSyncService, CloudSyncStatus, CloudSearchResults } from './services/cloud-sync.service';
import { UiFeedbackService } from './services/ui-feedback.service';

export interface NavTabItem {
  id: string;
  label: string;
  icon: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    DashboardComponent,
    ClientsComponent,
    LeadsComponent,
    DomainsComponent,
    IncomeComponent,
    InvoicesComponent,
    SettingsComponent,
    RecordDetailModalComponent,
    UiOverlayComponent
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'ClientX';
  currentTab = 'dashboard';
  globalSearchQuery = '';
  todayDate = new Date();
  isDarkMode = false;
  isDashboardExpanded = false;

  readonly navTabs: NavTabItem[] = [
    { id: 'dashboard', label: 'Overview', icon: 'dashboard' },
    { id: 'clients', label: 'Clients', icon: 'clients' },
    { id: 'domains', label: 'Domains', icon: 'domains' },
    { id: 'income', label: 'Income', icon: 'income' },
    { id: 'invoices', label: 'Invoices', icon: 'invoices' },
    { id: 'leads', label: 'Leads', icon: 'user' },
    { id: 'backup', label: 'Backup', icon: 'backup' }
  ];

  // Workspace Login Screen State
  isUnlocked = false;
  loginUsername = '';
  loginPassword = '';
  showLoginPassword = false;
  loginBusy = false;
  loginError = '';

  // App Version & Auto-Update Popup State
  appVersion = '1.0.0';
  showUpdateModal = false;
  updateState: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error' = 'idle';
  updateVersion = '';
  updatePercent = 0;
  updateMessage = '';
  private removeUpdateListener?: () => void;

  // Top header details
  notificationCount = 0;
  showProfileMenu = false;
  showQuickAddMenu = false;

  // Cloud Sync & Cloud Search state
  cloudStatus!: CloudSyncStatus;
  showCloudSearchModal = false;
  cloudSearchQuery = '';
  cloudSearchLoading = false;
  cloudSearchError = '';
  cloudSearchResults: CloudSearchResults | null = null;
  private subs: Subscription[] = [];

  @ViewChild(DashboardComponent) dashboardComp?: DashboardComponent;
  @ViewChild(ClientsComponent) clientsComp?: ClientsComponent;
  @ViewChild(LeadsComponent) leadsComp?: LeadsComponent;
  @ViewChild(DomainsComponent) domainsComp?: DomainsComponent;
  @ViewChild(IncomeComponent) incomeComp?: IncomeComponent;
  @ViewChild(InvoicesComponent) invoicesComp?: InvoicesComponent;
  @ViewChild(SettingsComponent) backupComp?: SettingsComponent;
  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  constructor(
    private db: DatabaseService,
    public cloudSync: CloudSyncService,
    private ui: UiFeedbackService,
    private zone: NgZone
  ) {
    this.cloudStatus = this.cloudSync.status$.value;
  }

  async ngOnInit() {
    this.isUnlocked = sessionStorage.getItem('clientx_desktop_unlocked') === '1';
    this.loginUsername = localStorage.getItem('clientx_cloud_email') || 'clientx.workspace@gmail.com';
    this.isDarkMode = localStorage.getItem('clientx_dark_mode') === 'true';
    this.isDashboardExpanded = localStorage.getItem('clientx_expanded_mode') === 'true';

    if (this.isDarkMode) {
      document.body.classList.add('dark-theme');
    }

    const savedTab = localStorage.getItem('currentTab');
    if (savedTab) {
      this.currentTab = savedTab === 'settings' ? 'backup' : savedTab;
    }

    if (window.electronAPI?.getAppVersion) {
      this.appVersion = await window.electronAPI.getAppVersion().catch(() => '1.0.0');
    }

    if (window.electronAPI?.onUpdateStatus) {
      this.removeUpdateListener = window.electronAPI.onUpdateStatus((payload) => {
        this.zone.run(() => this.handleUpdateStatus(payload));
      });
    }

    if (this.isUnlocked) {
      this.loadNotifications();
    }

    this.subs.push(
      this.cloudSync.status$.subscribe((status) => {
        this.cloudStatus = status;
      }),
      this.db.dataRefreshed$.subscribe(() => {
        if (this.isUnlocked) {
          this.refreshActiveTab();
          this.loadNotifications();
        }
      })
    );
  }

  ngOnDestroy() {
    this.subs.forEach((s) => s.unsubscribe());
    if (this.removeUpdateListener) {
      this.removeUpdateListener();
    }
  }

  private handleUpdateStatus(payload: any) {
    if (!payload) return;
    if (payload.status === 'available') {
      this.updateState = 'available';
      this.updateVersion = payload.version || '';
      this.updateMessage = `ClientX v${this.updateVersion} is ready to download.`;
      this.showUpdateModal = true;
    } else if (payload.status === 'downloading') {
      this.updateState = 'downloading';
      this.updatePercent = payload.percent || 0;
    } else if (payload.status === 'downloaded') {
      this.updateState = 'downloaded';
      this.updateVersion = payload.version || this.updateVersion;
      this.updateMessage = `ClientX v${this.updateVersion} has finished downloading and is ready to install.`;
      this.showUpdateModal = true;
    } else if (payload.status === 'error') {
      this.updateState = 'error';
      this.updateMessage = payload.message || 'Unable to download update.';
    }
  }

  async startUpdateDownload() {
    if (!window.electronAPI?.downloadUpdate) return;
    this.updateState = 'downloading';
    this.updatePercent = 0;
    try {
      await window.electronAPI.downloadUpdate();
    } catch (err: any) {
      this.updateState = 'error';
      this.updateMessage = err?.message || 'Download failed.';
    }
  }

  installDownloadedUpdate() {
    window.electronAPI?.installUpdate();
  }

  dismissUpdateModal() {
    this.showUpdateModal = false;
  }

  async submitWorkspaceLogin() {
    this.loginError = '';
    if (!this.loginUsername.trim() || !this.loginPassword) {
      this.loginError = 'Please enter your username and password.';
      return;
    }

    this.loginBusy = true;
    try {
      await this.cloudSync.signInWorkspace(this.loginUsername, this.loginPassword);
      this.loginPassword = '';
      this.isUnlocked = true;
      sessionStorage.setItem('clientx_desktop_unlocked', '1');
      this.loadNotifications();
    } catch (err: any) {
      this.loginError = err?.message || 'Sign in failed. Check your credentials.';
    } finally {
      this.loginBusy = false;
    }
  }

  lockWorkspace() {
    sessionStorage.removeItem('clientx_desktop_unlocked');
    this.isUnlocked = false;
    this.loginPassword = '';
    this.loginError = '';
    this.showProfileMenu = false;
  }

  private refreshActiveTab() {
    if (this.currentTab === 'dashboard') this.dashboardComp?.loadDashboardData();
    else if (this.currentTab === 'clients') this.clientsComp?.loadClients();
    else if (this.currentTab === 'leads') this.leadsComp?.loadLeads();
    else if (this.currentTab === 'domains') this.domainsComp?.loadDomains();
    else if (this.currentTab === 'income') this.incomeComp?.loadIncome();
    else if (this.currentTab === 'invoices') this.invoicesComp?.loadInvoices();
    else if (this.currentTab === 'backup') this.backupComp?.refreshAll();
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent) {
    if (!this.isUnlocked) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchInput?.nativeElement.focus();
    }
  }

  async loadNotifications() {
    try {
      const domains = await this.db.getDomains();
      this.notificationCount = domains.filter(
        (d) =>
          d.days_remaining !== undefined &&
          d.days_remaining >= 0 &&
          d.days_remaining <= 30 &&
          d.status !== 'Renewed'
      ).length;
    } catch (e) {
      console.error('Error loading notifications:', e);
    }
  }

  switchTab(tab: string) {
    const normalized = tab === 'settings' ? 'backup' : tab;
    this.currentTab = normalized;
    localStorage.setItem('currentTab', normalized);
    this.showQuickAddMenu = false;
    this.showProfileMenu = false;
    this.loadNotifications();
  }

  toggleExpandDashboard() {
    this.isDashboardExpanded = !this.isDashboardExpanded;
    localStorage.setItem('clientx_expanded_mode', String(this.isDashboardExpanded));
    this.showQuickAddMenu = false;
    this.showProfileMenu = false;
    // Allow CSS width transition to settle so charts resize smoothly
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 680);
  }

  getUserInitials(): string {
    const email = this.cloudStatus?.userEmail || 'Local Admin';
    const base = email.split('@')[0];
    const parts = base.split(/[._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return base.slice(0, 2).toUpperCase();
  }

  getUserDisplayName(): string {
    const email = this.cloudStatus?.userEmail;
    if (!email) return 'Local Admin';
    return email.split('@')[0];
  }

  toggleQuickAddMenu() {
    this.showQuickAddMenu = !this.showQuickAddMenu;
    this.showProfileMenu = false;
  }

  toggleProfileMenu() {
    this.showProfileMenu = !this.showProfileMenu;
    this.showQuickAddMenu = false;
  }

  onGlobalSearchChange() {
    const q = this.globalSearchQuery;
    if (this.currentTab === 'dashboard' && this.dashboardComp) {
      this.dashboardComp.searchQuery = q;
      this.dashboardComp.applyActivityFilter();
    } else if (this.currentTab === 'clients' && this.clientsComp) {
      this.clientsComp.searchQuery = q;
      this.clientsComp.filterClients();
    } else if (this.currentTab === 'leads' && this.leadsComp) {
      this.leadsComp.searchQuery = q;
      this.leadsComp.applyFilters();
    } else if (this.currentTab === 'domains' && this.domainsComp) {
      this.domainsComp.searchQuery = q;
      this.domainsComp.filterDomains();
    } else if (this.currentTab === 'income' && this.incomeComp) {
      this.incomeComp.searchQuery = q;
      this.incomeComp.filterIncome();
    } else if (this.currentTab === 'invoices' && this.invoicesComp) {
      this.invoicesComp.searchQuery = q;
      this.invoicesComp.filterInvoices();
    } else if (this.currentTab === 'backup' && this.backupComp) {
      this.backupComp.logSearchQuery = q;
      this.backupComp.filterHistory();
    }
  }

  async triggerManualSync() {
    if (!this.cloudStatus.isAuthenticated) {
      this.ui.toast('Sign in to Cloud Sync in Backup to upload records.', 'info');
      this.switchTab('backup');
      return;
    }
    const res = await this.cloudSync.syncNow();
    if (this.cloudStatus.state === 'error') {
      this.ui.toast(res.message, 'error');
    } else {
      this.ui.toast(res.message, 'success');
    }
  }

  openCloudSearch() {
    this.cloudSearchQuery = this.globalSearchQuery || '';
    this.cloudSearchError = '';
    this.showCloudSearchModal = true;
    if (this.cloudSearchQuery.trim() && this.cloudStatus.isAuthenticated) {
      this.executeCloudSearch();
    }
  }

  closeCloudSearch() {
    this.showCloudSearchModal = false;
  }

  async executeCloudSearch() {
    const q = this.cloudSearchQuery.trim();
    if (!q) {
      this.cloudSearchResults = null;
      return;
    }
    if (!this.cloudStatus.isOnline) {
      this.cloudSearchError = 'You are currently offline. Cloud search requires an internet connection.';
      return;
    }
    if (!this.cloudStatus.isAuthenticated) {
      this.cloudSearchError = 'Please sign in to Cloud Sync in Backup first.';
      return;
    }

    this.cloudSearchLoading = true;
    this.cloudSearchError = '';
    try {
      this.cloudSearchResults = await this.cloudSync.searchCloud(q);
    } catch (err: any) {
      this.cloudSearchError = err.message || 'Failed to search cloud records.';
    } finally {
      this.cloudSearchLoading = false;
    }
  }

  triggerQuickAdd(type: string) {
    this.showQuickAddMenu = false;

    if (type === 'client') {
      this.switchTab('clients');
      setTimeout(() => this.clientsComp?.openAddModal(), 80);
    } else if (type === 'lead') {
      this.switchTab('leads');
      setTimeout(() => this.leadsComp?.openAddModal(), 80);
    } else if (type === 'domain') {
      this.switchTab('domains');
      setTimeout(() => this.domainsComp?.openAddModal(), 80);
    } else if (type === 'income') {
      this.switchTab('income');
      setTimeout(() => this.incomeComp?.openAddModal(), 80);
    } else if (type === 'invoice') {
      this.switchTab('invoices');
      setTimeout(() => this.invoicesComp?.openAddModal(), 80);
    }
  }

  toggleTheme() {
    this.isDarkMode = !this.isDarkMode;
    localStorage.setItem('clientx_dark_mode', String(this.isDarkMode));
    if (this.isDarkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
  }
}
