import { Component, OnInit, OnDestroy, ViewChild, ElementRef, HostListener } from '@angular/core';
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

// Services
import { DatabaseService } from './services/database.service';
import { CloudSyncService, CloudSyncStatus, CloudSearchResults } from './services/cloud-sync.service';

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
    SettingsComponent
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

  // ViewChild references to trigger modals from Quick Add or refresh after cloud pull
  @ViewChild(DashboardComponent) dashboardComp?: DashboardComponent;
  @ViewChild(ClientsComponent) clientsComp?: ClientsComponent;
  @ViewChild(LeadsComponent) leadsComp?: LeadsComponent;
  @ViewChild(DomainsComponent) domainsComp?: DomainsComponent;
  @ViewChild(IncomeComponent) incomeComp?: IncomeComponent;
  @ViewChild(InvoicesComponent) invoicesComp?: InvoicesComponent;
  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;

  constructor(private db: DatabaseService, public cloudSync: CloudSyncService) {
    this.cloudStatus = this.cloudSync.status$.value;
  }

  ngOnInit() {
    const savedTab = localStorage.getItem('currentTab');
    if (savedTab) {
      this.currentTab = savedTab;
    }
    this.loadNotifications();

    this.subs.push(
      this.cloudSync.status$.subscribe((status) => {
        this.cloudStatus = status;
      }),
      this.db.dataRefreshed$.subscribe(() => {
        this.refreshActiveTab();
        this.loadNotifications();
      })
    );
  }

  ngOnDestroy() {
    this.subs.forEach((s) => s.unsubscribe());
  }

  private refreshActiveTab() {
    if (this.currentTab === 'dashboard') this.dashboardComp?.loadDashboardData();
    else if (this.currentTab === 'clients') this.clientsComp?.loadClients();
    else if (this.currentTab === 'leads') this.leadsComp?.loadLeads();
    else if (this.currentTab === 'domains') this.domainsComp?.loadDomains();
    else if (this.currentTab === 'income') this.incomeComp?.loadIncome();
    else if (this.currentTab === 'invoices') this.invoicesComp?.loadInvoices();
  }

  // Keyboard shortcut listener (Ctrl+K to focus search)
  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
      event.preventDefault();
      this.searchInput.nativeElement.focus();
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
    this.currentTab = tab;
    localStorage.setItem('currentTab', tab);
    this.showQuickAddMenu = false;
    this.showProfileMenu = false;
    this.loadNotifications();
  }

  toggleQuickAddMenu() {
    this.showQuickAddMenu = !this.showQuickAddMenu;
    this.showProfileMenu = false;
  }

  toggleProfileMenu() {
    this.showProfileMenu = !this.showProfileMenu;
    this.showQuickAddMenu = false;
  }

  // Global search triggers search in current view if applicable
  onGlobalSearchChange() {
    const q = this.globalSearchQuery;
    if (this.currentTab === 'clients' && this.clientsComp) {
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
    }
  }

  // Manual Upload / Sync trigger
  async triggerManualSync() {
    if (!this.cloudStatus.isAuthenticated) {
      this.switchTab('settings');
      return;
    }
    await this.cloudSync.syncNow();
  }

  // Cloud Search Modal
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
      this.cloudSearchError = 'Please sign in to Cloud Sync in Settings first.';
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

  // Quick Add handlers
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

  // Theme Toggle
  toggleTheme() {
    this.isDarkMode = !this.isDarkMode;
    if (this.isDarkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
  }
}
