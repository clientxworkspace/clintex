import { Component, OnInit, OnDestroy, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MobileApiService, MobileSnapshot } from './services/mobile-api.service';

type PwaTab = 'overview' | 'clients' | 'domains' | 'income' | 'invoices';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit, OnDestroy {
  isAuthenticated = false;
  activeTab: PwaTab = 'overview';
  loading = false;
  errorMsg = '';
  isOnline = navigator.onLine;
  isOfflineDataMode = false;
  lastSyncedAt: string | null = null;
  isDarkMode = false;

  // Login State
  loginEmail = 'clientx.workspace@gmail.com';
  loginPassword = '';
  showLoginPassword = false;
  apiUrlInput = '';
  showServerConfig = false;
  loginBusy = false;

  // Installable App Prompt State
  deferredInstallPrompt: any = null;
  isStandalone = false;
  showIosInstallHint = false;

  // PWA Automatic Update Popup State
  showUpdatePopup = false;
  private waitingWorker: ServiceWorker | null = null;
  private swRegistration?: ServiceWorkerRegistration;

  // Overview Data
  stats: any = {};
  upcomingRenewals: any[] = [];
  recentIncome: any[] = [];

  // Lists
  clients: any[] = [];
  clientSearch = '';
  domains: any[] = [];
  domainFilter: 'all' | 'expiring' | 'expired' | 'active' = 'all';
  incomeList: any[] = [];
  totalIncome = 0;
  incomeMethodFilter = 'All';
  invoices: any[] = [];
  leads: any[] = [];
  moreView: 'invoices' | 'leads' = 'invoices';

  // Client Detail Modal (Read-only)
  selectedClientDetail: any = null;
  detailLoading = false;

  private onlineListener = () => {
    this.zone.run(() => {
      this.isOnline = true;
      if (this.isAuthenticated) {
        this.loadAllData();
      }
      this.checkForSwUpdate();
    });
  };

  private offlineListener = () => {
    this.zone.run(() => {
      this.isOnline = false;
      this.applyOfflineCacheFallback();
    });
  };

  private beforeInstallListener = (event: any) => {
    event.preventDefault();
    this.zone.run(() => {
      this.deferredInstallPrompt = event;
    });
  };

  private visibilityListener = () => {
    if (document.visibilityState === 'visible') {
      this.checkForSwUpdate();
    }
  };

  constructor(public api: MobileApiService, private zone: NgZone) {}

  ngOnInit() {
    this.isDarkMode = localStorage.getItem('clientx_pwa_dark') === 'true';
    this.applyThemeClass();

    this.isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as any).standalone);

    window.addEventListener('online', this.onlineListener);
    window.addEventListener('offline', this.offlineListener);
    window.addEventListener('beforeinstallprompt', this.beforeInstallListener);
    document.addEventListener('visibilitychange', this.visibilityListener);

    this.registerServiceWorker();

    this.apiUrlInput = this.api.getApiBaseUrl();
    this.loginEmail = this.api.getUserEmail() || 'clientx.workspace@gmail.com';
    this.isAuthenticated = this.api.isAuthenticated();

    if (this.isAuthenticated) {
      // Immediately hydrate cached data so UI renders instantaneously even offline
      this.applyOfflineCacheFallback(false);
      if (navigator.onLine) {
        this.loadAllData();
      }
    }
  }

  ngOnDestroy() {
    window.removeEventListener('online', this.onlineListener);
    window.removeEventListener('offline', this.offlineListener);
    window.removeEventListener('beforeinstallprompt', this.beforeInstallListener);
    document.removeEventListener('visibilitychange', this.visibilityListener);
  }

  private applyThemeClass() {
    if (this.isDarkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
  }

  toggleTheme() {
    this.isDarkMode = !this.isDarkMode;
    localStorage.setItem('clientx_pwa_dark', String(this.isDarkMode));
    this.applyThemeClass();
  }

  private registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        this.swRegistration = reg;

        if (reg.waiting && navigator.serviceWorker.controller) {
          this.zone.run(() => {
            this.waitingWorker = reg.waiting;
            this.showUpdatePopup = true;
          });
        }

        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              this.zone.run(() => {
                this.waitingWorker = newWorker;
                this.showUpdatePopup = true;
              });
            }
          });
        });
      })
      .catch((err) => console.warn('Service worker registration failed:', err));

    let refreshing = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !refreshing) {
        this.zone.run(() => {
          this.showUpdatePopup = true;
        });
      }
    });
  }

  private checkForSwUpdate() {
    if (this.swRegistration && navigator.onLine) {
      this.swRegistration.update().catch(() => {});
    }
  }

  applyPwaUpdate() {
    if (this.waitingWorker) {
      this.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    }
    window.location.reload();
  }

  dismissUpdatePopup() {
    this.showUpdatePopup = false;
  }

  get isIos(): boolean {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  get canShowInstallButton(): boolean {
    return !this.isStandalone && (Boolean(this.deferredInstallPrompt) || this.isIos);
  }

  async triggerInstallApp() {
    if (this.deferredInstallPrompt) {
      this.deferredInstallPrompt.prompt();
      await this.deferredInstallPrompt.userChoice;
      this.deferredInstallPrompt = null;
      return;
    }
    if (this.isIos) {
      this.showIosInstallHint = true;
    }
  }

  async signIn() {
    this.errorMsg = '';
    if (!this.loginEmail.trim() || !this.loginPassword) {
      this.errorMsg = 'Please enter your username and password.';
      return;
    }

    this.loginBusy = true;
    try {
      const res = await this.api.login(this.loginEmail, this.loginPassword, this.apiUrlInput);
      this.loginPassword = '';
      this.isAuthenticated = true;
      if (res.offline) {
        this.applyOfflineCacheFallback(true);
      } else {
        await this.loadAllData();
      }
    } catch (err: any) {
      this.errorMsg = err.message || 'Sign in failed.';
    } finally {
      this.loginBusy = false;
    }
  }

  signOut() {
    this.api.logout();
    this.isAuthenticated = false;
    this.selectedClientDetail = null;
    this.errorMsg = '';
  }

  switchTab(tab: PwaTab) {
    this.activeTab = tab;
  }

  private applyOfflineCacheFallback(showOfflineMessage = true): boolean {
    const snap = this.api.getOfflineSnapshot();
    if (!snap) return false;
    this.stats = snap.stats || {};
    this.upcomingRenewals = snap.upcomingRenewals || [];
    this.recentIncome = snap.recentIncome || [];
    this.clients = snap.clients || [];
    this.domains = snap.domains || [];
    this.incomeList = snap.income || [];
    this.totalIncome = snap.totalIncome || 0;
    this.invoices = snap.invoices || [];
    this.leads = snap.leads || [];
    this.lastSyncedAt = snap.cachedAt || null;
    this.isOfflineDataMode = showOfflineMessage || !navigator.onLine;
    return true;
  }

  async loadAllData() {
    if (!navigator.onLine) {
      this.applyOfflineCacheFallback(true);
      return;
    }

    this.loading = true;
    this.errorMsg = '';
    try {
      const [overview, clientsRes, domainsRes, incomeRes, invoicesRes, leadsRes] = await Promise.all([
        this.api.getOverview(),
        this.api.getClients(),
        this.api.getDomains(),
        this.api.getIncome(),
        this.api.getInvoices(),
        this.api.getLeads()
      ]);

      const snapshot: MobileSnapshot = {
        cachedAt: new Date().toISOString(),
        stats: overview.stats || {},
        upcomingRenewals: overview.upcomingRenewals || [],
        recentIncome: overview.recentIncome || [],
        clients: clientsRes.clients || [],
        domains: domainsRes.domains || [],
        income: incomeRes.income || [],
        totalIncome: incomeRes.total || 0,
        invoices: invoicesRes.invoices || [],
        leads: leadsRes.leads || []
      };

      this.stats = snapshot.stats;
      this.upcomingRenewals = snapshot.upcomingRenewals;
      this.recentIncome = snapshot.recentIncome;
      this.clients = snapshot.clients;
      this.domains = snapshot.domains;
      this.incomeList = snapshot.income;
      this.totalIncome = snapshot.totalIncome;
      this.invoices = snapshot.invoices;
      this.leads = snapshot.leads;
      this.lastSyncedAt = snapshot.cachedAt;
      this.isOfflineDataMode = false;

      this.api.saveOfflineSnapshot(snapshot);
    } catch (err: any) {
      const usedCache = this.applyOfflineCacheFallback(true);
      if (!usedCache) {
        this.errorMsg = err.message || 'Unable to load cloud records.';
      }
      this.isAuthenticated = this.api.isAuthenticated();
    } finally {
      this.loading = false;
    }
  }

  get filteredClients(): any[] {
    const q = this.clientSearch.trim().toLowerCase();
    if (!q) return this.clients;
    return this.clients.filter(
      (c) =>
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.business_name && c.business_name.toLowerCase().includes(q)) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q))
    );
  }

  get filteredDomains(): any[] {
    if (this.domainFilter === 'expiring') {
      return this.domains.filter((d) => d.days_remaining >= 0 && d.days_remaining <= 30 && d.status !== 'Renewed');
    }
    if (this.domainFilter === 'expired') {
      return this.domains.filter((d) => d.days_remaining < 0 || d.status === 'Expired');
    }
    if (this.domainFilter === 'active') {
      return this.domains.filter((d) => d.status === 'Active' && d.days_remaining >= 0);
    }
    return this.domains;
  }

  get filteredIncome(): any[] {
    if (this.incomeMethodFilter === 'All') return this.incomeList;
    return this.incomeList.filter((i) => i.payment_method === this.incomeMethodFilter);
  }

  async openClientDetail(client: any) {
    // Load immediately from offline snapshot first so details open instantaneously even offline
    const offlineDetail = this.api.buildOfflineClientDetail(client.uuid);
    this.selectedClientDetail = offlineDetail || { client, domains: [], income: [], invoices: [], leads: [] };

    if (!navigator.onLine) {
      return;
    }

    this.detailLoading = true;
    try {
      this.selectedClientDetail = await this.api.getClientDetail(client.uuid);
    } catch {
      // Keep offline detail if live fetch fails
    } finally {
      this.detailLoading = false;
    }
  }

  closeClientDetail() {
    this.selectedClientDetail = null;
  }

  getInitials(name: string): string {
    const parts = String(name || 'CX').trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
}
