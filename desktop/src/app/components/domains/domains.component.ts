import { Component, OnInit, Input, OnChanges, SimpleChanges, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Domain, Client, Income } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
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
  @ViewChild('firstDomainInput') firstDomainInput?: ElementRef<HTMLInputElement>;

  domains: Domain[] = [];
  filteredDomains: Domain[] = [];
  clients: Client[] = [];
  statusFilter: string = 'All';

  // Modal State
  showModal = false;
  isEditMode = false;
  currentDomain: Omit<Domain, 'id'> & { id?: number } = this.getEmptyDomain();

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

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

  openDomainDetail(dom: Domain) {
    this.ui.openRecordDetail({
      type: 'domain',
      clientId: dom.client_id,
      recordId: dom.id,
      record: dom,
      onEdit: (_type, rec) => this.openEditModal(rec),
      onDelete: (_type, rec) => this.deleteDomain(rec.id, rec.domain_name),
      onRenewDomain: (rec) => this.renewDomainDirect(rec)
    });
  }

  filterDomains() {
    let result = [...this.domains];

    if (this.statusFilter !== 'All') {
      result = result.filter((d) => d.status === this.statusFilter);
    }

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        (d) =>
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
    this.currentDomain.tax = Math.round(price * 0.18 * 100) / 100;
    this.currentDomain.total_amount = Math.round((price + this.currentDomain.tax) * 100) / 100;
  }

  onClientSelect(clientId: any) {
    const id = Number(clientId);
    const client = this.clients.find((c) => c.id === id);
    if (client) {
      this.currentDomain.client_id = client.id;
    }
  }

  openAddModal() {
    if (this.clients.length === 0) {
      this.ui.toast('Please add at least one client before adding a domain.', 'warning');
      return;
    }
    this.isEditMode = false;
    this.currentDomain = this.getEmptyDomain();
    this.currentDomain.client_id = this.clients[0].id;
    this.showModal = true;
    setTimeout(() => this.firstDomainInput?.nativeElement.focus(), 60);
  }

  openEditModal(domain: Domain) {
    this.isEditMode = true;
    this.currentDomain = { ...domain };
    this.showModal = true;
    setTimeout(() => this.firstDomainInput?.nativeElement.focus(), 60);
  }

  closeModal() {
    this.showModal = false;
  }

  async saveDomain() {
    if (!this.currentDomain.domain_name.trim()) {
      this.ui.toast('Domain Name is required.', 'warning');
      return;
    }
    if (!this.currentDomain.client_id) {
      this.ui.toast('Please select a client.', 'warning');
      return;
    }

    try {
      this.currentDomain.renewal_price = Number(this.currentDomain.renewal_price);
      this.currentDomain.tax = Number(this.currentDomain.tax);
      this.currentDomain.total_amount = Number(this.currentDomain.total_amount);

      if (this.isEditMode && this.currentDomain.id !== undefined) {
        await this.db.updateDomain(this.currentDomain as Domain);
        this.ui.toast('Domain updated successfully.', 'success');
      } else {
        await this.db.addDomain(this.currentDomain as Omit<Domain, 'id'>);
        this.ui.toast('Domain registered successfully.', 'success');
      }
      this.showModal = false;
      this.loadDomains();
    } catch (error) {
      console.error('Error saving domain:', error);
      this.ui.toast('Error saving domain.', 'error');
    }
  }

  async deleteDomain(id: number, name: string) {
    const ok = await this.ui.confirm({
      title: `Delete "${name}"?`,
      message: 'This domain record will be removed from your database.',
      confirmText: 'Delete Domain',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.db.deleteDomain(id);
      this.ui.toast(`Deleted domain "${name}".`, 'success');
      this.loadDomains();
    } catch (error) {
      console.error('Error deleting domain:', error);
      this.ui.toast('Error deleting domain.', 'error');
    }
  }

  async renewDomainDirect(domain: Domain) {
    const ok = await this.ui.confirm({
      title: `Renew "${domain.domain_name}"?`,
      message: `This will:\n1. Extend the expiry date by 1 year.\n2. Log an income receipt of ${this.formatINR(domain.total_amount)}.\n3. Set status to Active.`,
      confirmText: 'Renew +1 Year',
      tone: 'primary'
    });
    if (!ok) return;

    try {
      const oldExpiry = new Date(domain.expiry_date);
      const newExpiry = new Date(oldExpiry.setFullYear(oldExpiry.getFullYear() + 1));
      const newExpiryStr = newExpiry.toISOString().split('T')[0];

      const updatedDomain: Domain = {
        ...domain,
        expiry_date: newExpiryStr,
        status: 'Active'
      };
      await this.db.updateDomain(updatedDomain);

      const newIncome: Omit<Income, 'id'> = {
        client_id: domain.client_id,
        amount: domain.total_amount,
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'Bank Transfer',
        description: `Domain Renewal: ${domain.domain_name} (Extended to ${newExpiryStr})`
      };
      await this.db.addIncome(newIncome);

      this.ui.toast(`Renewed "${domain.domain_name}" and logged payment.`, 'success');
      this.loadDomains();
    } catch (error) {
      console.error('Error renewing domain:', error);
      this.ui.toast('Error during domain renewal process.', 'error');
    }
  }

  formatINR(val: number): string {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  getDaysRemainingText(days: number | undefined): string {
    if (days === undefined) return '—';
    if (days < 0) return `${Math.abs(days)}d overdue`;
    if (days === 0) return 'Today';
    return `${days}d left`;
  }
}
