import { Component, OnInit, Input, OnChanges, SimpleChanges, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Lead, Client } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-leads',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './leads.component.html',
  styleUrl: './leads.component.css'
})
export class LeadsComponent implements OnInit, OnChanges {
  @Input() searchQuery = '';
  @ViewChild('firstLeadInput') firstLeadInput?: ElementRef<HTMLInputElement>;

  leads: Lead[] = [];
  filteredLeads: Lead[] = [];
  clients: Client[] = [];

  // Stats Counters
  totalLeads = 0;
  newLeads = 0;
  inProgressLeads = 0;
  proposalLeads = 0;
  lostLeads = 0;

  // View States
  isGridView = true;
  sortBy = 'recent';

  // Filter States
  statusFilter = 'All';
  sourceFilter = 'All';
  priorityFilter = 'All';

  // Modal & Wizard States
  showModal = false;
  isEditMode = false;
  currentStep = 1;
  activeLeadId?: number = undefined;
  selectedClientId?: number = undefined;

  clientFields = {
    name: '',
    business_name: '',
    phone: '',
    email: '',
    notes: ''
  };

  leadFields = {
    source: 'Website',
    status: 'New',
    priority: 'Medium',
    next_follow_up: new Date().toISOString().slice(0, 16)
  };

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

  ngOnInit() {
    this.loadClients();
    this.loadLeads();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.applyFilters();
    }
  }

  async loadClients() {
    try {
      this.clients = await this.db.getClients();
    } catch (e) {
      console.error('Error loading clients in leads:', e);
    }
  }

  async loadLeads() {
    try {
      this.leads = await this.db.getLeads();
      this.calculateStats();
      this.applyFilters();

      if (this.db.pendingLeadPreFill) {
        const pre = this.db.pendingLeadPreFill;
        this.db.pendingLeadPreFill = null;

        this.isEditMode = false;
        this.currentStep = 1;
        this.selectedClientId = pre.client_id;
        this.clientFields = {
          name: pre.name,
          business_name: '',
          phone: pre.phone,
          email: pre.email,
          notes: ''
        };
        this.leadFields = {
          source: 'Website',
          status: 'New',
          priority: 'Medium',
          next_follow_up: new Date().toISOString().slice(0, 16)
        };
        this.showModal = true;
        setTimeout(() => this.firstLeadInput?.nativeElement.focus(), 60);
      }
    } catch (e) {
      console.error('Error loading leads:', e);
    }
  }

  openLeadDetail(lead: Lead) {
    this.ui.openRecordDetail({
      type: 'lead',
      clientId: lead.client_id,
      recordId: lead.id,
      record: lead,
      onEdit: (_type, rec) => this.openEditModal(rec),
      onDelete: (_type, rec) => this.deleteLead(rec.id, rec.name),
      onConvertLead: (rec) => this.convertLeadToClient(rec)
    });
  }

  async convertLeadToClient(lead: Lead) {
    const ok = await this.ui.confirm({
      title: `Move "${lead.name || 'Lead'}" to Clients?`,
      message: 'This lead will be confirmed as a Client and moved from the Leads tab into the Clients tab.',
      confirmText: 'Confirm as Client',
      tone: 'primary'
    });
    if (!ok) return;

    try {
      await this.db.updateLead({
        ...lead,
        status: 'Converted'
      });
      await this.db.confirmClient(lead.client_id);
      this.ui.toast(`"${lead.name || 'Lead'}" moved to Clients tab.`, 'success');
      await this.loadClients();
      await this.loadLeads();
    } catch (e) {
      console.error('Error converting lead to client:', e);
      this.ui.toast('Failed to move lead to Clients.', 'error');
    }
  }

  calculateStats() {
    this.totalLeads = this.leads.length;
    this.newLeads = this.leads.filter((l) => l.status === 'New').length;
    this.inProgressLeads = this.leads.filter(
      (l) => l.status === 'In Progress' || l.status === 'Contacted' || l.status === 'Follow Up'
    ).length;
    this.proposalLeads = this.leads.filter((l) => l.status === 'Proposal Sent').length;
    this.lostLeads = this.leads.filter((l) => l.status === 'Lost').length;
  }

  applyFilters() {
    let result = [...this.leads];

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        (l) =>
          (l.name && l.name.toLowerCase().includes(q)) ||
          (l.business_name && l.business_name.toLowerCase().includes(q)) ||
          (l.phone && l.phone.toLowerCase().includes(q)) ||
          (l.email && l.email.toLowerCase().includes(q))
      );
    }

    if (this.statusFilter !== 'All') {
      result = result.filter((l) => l.status === this.statusFilter);
    }
    if (this.sourceFilter !== 'All') {
      result = result.filter((l) => l.source === this.sourceFilter);
    }
    if (this.priorityFilter !== 'All') {
      result = result.filter((l) => l.priority === this.priorityFilter);
    }

    if (this.sortBy === 'recent') {
      result.sort((a, b) => b.id - a.id);
    } else if (this.sortBy === 'name') {
      result.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (this.sortBy === 'priority') {
      const prioWeight = { High: 3, Medium: 2, Low: 1 };
      result.sort((a, b) => {
        const wA = prioWeight[a.priority as keyof typeof prioWeight] || 0;
        const wB = prioWeight[b.priority as keyof typeof prioWeight] || 0;
        return wB - wA;
      });
    }

    this.filteredLeads = result;
  }

  openAddModal() {
    this.isEditMode = false;
    this.currentStep = 1;
    this.selectedClientId = undefined;
    this.clientFields = {
      name: '',
      business_name: '',
      phone: '',
      email: '',
      notes: ''
    };
    this.leadFields = {
      source: 'Website',
      status: 'New',
      priority: 'Medium',
      next_follow_up: new Date().toISOString().slice(0, 16)
    };
    this.showModal = true;
    setTimeout(() => this.firstLeadInput?.nativeElement.focus(), 60);
  }

  openEditModal(lead: Lead) {
    this.isEditMode = true;
    this.currentStep = 1;
    this.selectedClientId = lead.client_id;
    this.activeLeadId = lead.id;
    this.clientFields = {
      name: lead.name || '',
      business_name: lead.business_name || '',
      phone: lead.phone || '',
      email: lead.email || '',
      notes: lead.notes || ''
    };
    this.leadFields = {
      source: lead.source,
      status: lead.status,
      priority: lead.priority,
      next_follow_up: lead.next_follow_up
    };
    this.showModal = true;
    setTimeout(() => this.firstLeadInput?.nativeElement.focus(), 60);
  }

  closeModal() {
    this.showModal = false;
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.clientFields.name.trim()) {
        this.ui.toast('Name / Profession is required.', 'warning');
        return;
      }
      this.currentStep = 2;
    }
  }

  prevStep() {
    if (this.currentStep === 2) {
      this.currentStep = 1;
    }
  }

  onClientSelectChange() {
    if (this.selectedClientId !== undefined && this.selectedClientId !== null) {
      const client = this.clients.find((c) => c.id === Number(this.selectedClientId));
      if (client) {
        this.clientFields = {
          name: client.name,
          business_name: client.business_name || '',
          phone: client.phone || '',
          email: client.email || '',
          notes: client.notes || ''
        };
      }
    } else {
      this.selectedClientId = undefined;
      this.clientFields = {
        name: '',
        business_name: '',
        phone: '',
        email: '',
        notes: ''
      };
    }
  }

  async saveLead() {
    if (!this.clientFields.name.trim()) {
      this.ui.toast('Name / Profession is required.', 'warning');
      return;
    }

    try {
      const isPromotedStatus = this.leadFields.status === 'Converted' || this.leadFields.status === 'Completed';

      if (this.isEditMode && this.activeLeadId !== undefined && this.selectedClientId !== undefined) {
        await this.db.updateClient({
          id: this.selectedClientId,
          name: this.clientFields.name,
          business_name: this.clientFields.business_name,
          phone: this.clientFields.phone,
          email: this.clientFields.email,
          notes: this.clientFields.notes
        });
        await this.db.updateLead({
          id: this.activeLeadId,
          client_id: this.selectedClientId,
          source: this.leadFields.source,
          status: this.leadFields.status,
          priority: this.leadFields.priority,
          next_follow_up: this.leadFields.next_follow_up
        });
        this.ui.toast(
          isPromotedStatus ? `"${this.clientFields.name}" moved to Clients tab.` : 'Lead updated successfully.',
          'success'
        );
      } else {
        let clientId = this.selectedClientId;
        if (!clientId) {
          clientId = await this.db.addClient(
            {
              name: this.clientFields.name,
              business_name: this.clientFields.business_name,
              phone: this.clientFields.phone,
              email: this.clientFields.email,
              notes: this.clientFields.notes
            },
            isPromotedStatus
          );
        } else {
          await this.db.updateClient({
            id: clientId,
            name: this.clientFields.name,
            business_name: this.clientFields.business_name,
            phone: this.clientFields.phone,
            email: this.clientFields.email,
            notes: this.clientFields.notes
          });
        }

        await this.db.addLead({
          client_id: clientId,
          source: this.leadFields.source,
          status: this.leadFields.status,
          priority: this.leadFields.priority,
          next_follow_up: this.leadFields.next_follow_up
        });
        this.ui.toast(
          isPromotedStatus ? `"${this.clientFields.name}" added directly to Clients.` : 'Lead created successfully.',
          'success'
        );
      }

      this.closeModal();
      await this.loadClients();
      await this.loadLeads();
    } catch (e) {
      console.error('Error saving lead:', e);
      this.ui.toast('Failed to save lead.', 'error');
    }
  }

  async deleteLead(id?: number, name?: string) {
    if (!id) return;
    const ok = await this.ui.confirm({
      title: `Delete Lead "${name || 'Lead'}"?`,
      message: 'This lead opportunity will be removed from your pipeline.',
      confirmText: 'Delete Lead',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.db.deleteLead(id);
      this.ui.toast(`Deleted lead "${name || ''}".`, 'success');
      this.loadLeads();
    } catch (e) {
      console.error('Error deleting lead:', e);
      this.ui.toast('Error deleting lead.', 'error');
    }
  }

  setStatusFilter(status: string) {
    this.statusFilter = status;
    this.applyFilters();
  }

  resetFilters() {
    this.statusFilter = 'All';
    this.sourceFilter = 'All';
    this.priorityFilter = 'All';
    this.sortBy = 'recent';
    this.applyFilters();
  }

  getLeadCount(status: string): number {
    if (status === 'All') return this.leads.length;
    if (status === 'In Progress') {
      return this.leads.filter((l) => l.status === 'In Progress' || l.status === 'Contacted' || l.status === 'Follow Up').length;
    }
    return this.leads.filter((l) => l.status === status).length;
  }

  getInitials(name?: string): string {
    if (!name) return 'LD';
    const words = name.trim().split(/\s+/);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  getMonogramColor(name?: string): string {
    if (!name) return 'rgba(59, 130, 246, 0.14)';
    const colors = [
      'rgba(59, 130, 246, 0.14)',
      'rgba(139, 92, 246, 0.14)',
      'rgba(16, 185, 129, 0.14)',
      'rgba(245, 158, 11, 0.14)',
      'rgba(244, 63, 94, 0.14)'
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  getMonogramTextColor(name?: string): string {
    if (!name) return '#3b82f6';
    const colors = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#f43f5e'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  formatTimelineDate(dateStr?: string): string {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const month = months[d.getMonth()];
      const day = d.getDate().toString().padStart(2, '0');
      const year = d.getFullYear();
      let hour = d.getHours();
      const min = d.getMinutes().toString().padStart(2, '0');
      const ampm = hour >= 12 ? 'PM' : 'AM';
      hour = hour % 12;
      hour = hour ? hour : 12;
      return `${month} ${day}, ${year} ${hour.toString().padStart(2, '0')}:${min} ${ampm}`;
    } catch {
      return dateStr || '—';
    }
  }

  getDaysAgoString(dateStr?: string): string {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    } catch {
      return '';
    }
  }
}
