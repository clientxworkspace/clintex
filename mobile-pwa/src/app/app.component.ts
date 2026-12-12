import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MobileApiService } from './services/mobile-api.service';

type PwaTab = 'overview' | 'clients' | 'domains' | 'income' | 'invoices';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {
  isAuthenticated = false;
  activeTab: PwaTab = 'overview';
  loading = false;
  errorMsg = '';

  // Login State
  loginEmail = 'clientx.workspace@gmail.com';
  loginPassword = '';
  apiUrlInput = '';
  showServerConfig = false;
  loginBusy = false;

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

  constructor(public api: MobileApiService) {}

  ngOnInit() {
    this.apiUrlInput = this.api.getApiBaseUrl();
    this.isAuthenticated = this.api.isAuthenticated();
    if (this.isAuthenticated) {
      this.loadAllData();
    }
  }

  async signIn() {
    this.errorMsg = '';
    if (!this.loginEmail.trim() || !this.loginPassword) {
      this.errorMsg = 'Please enter email and password.';
      return;
    }

    this.loginBusy = true;
    try {
      await this.api.login(this.loginEmail, this.loginPassword, this.apiUrlInput);
      this.loginPassword = '';
      this.isAuthenticated = true;
      await this.loadAllData();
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

  async loadAllData() {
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

      this.stats = overview.stats || {};
      this.upcomingRenewals = overview.upcomingRenewals || [];
      this.recentIncome = overview.recentIncome || [];
      this.clients = clientsRes.clients || [];
      this.domains = domainsRes.domains || [];
      this.incomeList = incomeRes.income || [];
      this.totalIncome = incomeRes.total || 0;
      this.invoices = invoicesRes.invoices || [];
      this.leads = leadsRes.leads || [];
    } catch (err: any) {
      this.errorMsg = err.message || 'Unable to load cloud records.';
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
    this.detailLoading = true;
    this.selectedClientDetail = { client, domains: [], income: [], invoices: [], leads: [] };
    try {
      this.selectedClientDetail = await this.api.getClientDetail(client.uuid);
    } catch (err: any) {
      this.errorMsg = err.message || 'Failed to load client details.';
    } finally {
      this.detailLoading = false;
    }
  }

  closeClientDetail() {
    this.selectedClientDetail = null;
  }
}
