import { Component, OnInit, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Domain, Client, Income } from '../../services/database.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-domains',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './domains.component.html',
  styleUrl: './domains.component.css'
})
export class DomainsComponent implements OnInit, OnChanges {
  @Input() searchQuery: string = '';
  domains: Domain[] = [];
  filteredDomains: Domain[] = [];
  clients: Client[] = [];
  statusFilter: string = 'All';

  // Modal State
  showModal = false;
  isEditMode = false;
  currentDomain: Omit<Domain, 'id'> & { id?: number } = this.getEmptyDomain();

  constructor(private db: DatabaseService) {}

  ngOnInit() {
    this.loadDomains();
    this.loadClients();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.filterDomains();
    }
  }

  async loadDomains() {
    try {
      this.domains = await this.db.getDomains();
      this.filterDomains();
    } catch (error) {
      console.error('Error loading domains:', error);
    }
  }

  async loadClients() {
    try {
      this.clients = await this.db.getClients();
    } catch (error) {
      console.error('Error loading clients:', error);
    }
  }

  filterDomains() {
    let result = [...this.domains];

    // Status filter
    if (this.statusFilter !== 'All') {
      result = result.filter(d => d.status === this.statusFilter);
    }

    // Search query
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        d =>
          d.domain_name.toLowerCase().includes(q) ||
          (d.client_name && d.client_name.toLowerCase().includes(q))
      );
    }

    this.filteredDomains = result;
  }

  getEmptyDomain() {
    return {
      client_id: 0,
      domain_name: '',
      registration_date: new Date().toISOString().split('T')[0],
      expiry_date: new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString().split('T')[0],
      renewal_price: 0,
      tax: 0,
      total_amount: 0,
      status: 'Active'
    };
  }

  onPriceChange() {
    const price = Number(this.currentDomain.renewal_price) || 0;
    this.currentDomain.tax = Math.round(price * 0.18 * 100) / 100; // 18% GST default
    this.currentDomain.total_amount = Math.round((price + this.currentDomain.tax) * 100) / 100;
  }

  onClientSelect(clientId: any) {
    const id = Number(clientId);
    const client = this.clients.find(c => c.id === id);
    if (client) {
      this.currentDomain.client_id = client.id;
    }
  }

  openAddModal() {
    if (this.clients.length === 0) {
      alert('Please add at least one client before adding a domain!');
      return;
    }
    this.isEditMode = false;
    this.currentDomain = this.getEmptyDomain();
    
    // Default to the first client in list
    const defaultClient = this.clients[0];
    this.currentDomain.client_id = defaultClient.id;
    this.currentDomain.domain_name = '';
    
    this.showModal = true;
  }

  openEditModal(domain: Domain) {
    this.isEditMode = true;
    this.currentDomain = { ...domain };
    this.showModal = true;
  }

  closeModal() {
    this.showModal = false;
  }

  async saveDomain() {
    if (!this.currentDomain.domain_name.trim()) {
      alert('Domain Name is required!');
      return;
    }
    if (!this.currentDomain.client_id) {
      alert('Please select a client!');
      return;
    }

    try {
      this.currentDomain.renewal_price = Number(this.currentDomain.renewal_price);
      this.currentDomain.tax = Number(this.currentDomain.tax);
      this.currentDomain.total_amount = Number(this.currentDomain.total_amount);

      if (this.isEditMode && this.currentDomain.id !== undefined) {
        await this.db.updateDomain(this.currentDomain as Domain);
      } else {
        await this.db.addDomain(this.currentDomain as Omit<Domain, 'id'>);
      }
      this.showModal = false;
      this.loadDomains();
    } catch (error) {
      console.error('Error saving domain:', error);
      alert('Error saving domain.');
    }
  }

  async deleteDomain(id: number, name: string) {
    if (confirm(`Are you sure you want to delete domain "${name}"?`)) {
      try {
        await this.db.deleteDomain(id);
        this.loadDomains();
      } catch (error) {
        console.error('Error deleting domain:', error);
        alert('Error deleting domain.');
      }
    }
  }

  async renewDomainDirect(domain: Domain) {
    const confirmMessage = `Renew Domain "${domain.domain_name}"? \n\nThis will: \n1. Push the expiry date forward by 1 year. \n2. Log an income receipt of ${this.formatINR(domain.total_amount)} in the database. \n3. Reset status to "Active".`;
    
    if (confirm(confirmMessage)) {
      try {
        // Calculate new expiry date (+1 year)
        const oldExpiry = new Date(domain.expiry_date);
        const newExpiry = new Date(oldExpiry.setFullYear(oldExpiry.getFullYear() + 1));
        const newExpiryStr = newExpiry.toISOString().split('T')[0];

        // 1. Update Domain expiry and status in DB
        const updatedDomain: Domain = {
          ...domain,
          expiry_date: newExpiryStr,
          status: 'Active'
        };
        await this.db.updateDomain(updatedDomain);

        // 2. Add to Income logs
        const newIncome: Omit<Income, 'id'> = {
          client_id: domain.client_id,
          amount: domain.total_amount, // User requested no tax column in income table, amount is total paid
          payment_date: new Date().toISOString().split('T')[0],
          payment_method: 'Bank Transfer',
          description: `Domain Renewal: ${domain.domain_name} (Extended to ${newExpiryStr})`
        };
        await this.db.addIncome(newIncome);

        alert(`Successfully renewed "${domain.domain_name}" and logged payment.`);
        this.loadDomains();
      } catch (error) {
        console.error('Error renewing domain:', error);
        alert('Error during domain renewal process.');
      }
    }
  }

  formatINR(val: number): string {
    return '₹' + val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  getDaysRemainingText(days: number | undefined): string {
    if (days === undefined) return '—';
    if (days < 0) return `${Math.abs(days)} days ago`;
    if (days === 0) return 'Today';
    return `${days} days`;
  }
}
