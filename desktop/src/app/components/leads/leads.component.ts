import { Component, OnInit, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Lead, Client } from '../../services/database.service';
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
  leads: Lead[] = [];
  filteredLeads: Lead[] = [];
  clients: Client[] = [];

  // Stats Counters
  totalLeads = 0;
  newLeads = 0;
  inProgressLeads = 0;
  convertedLeads = 0;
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

  constructor(private db: DatabaseService) {}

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
      
      // Handle navigation pre-fill from Clients tab
      if (this.db.pendingLeadPreFill) {
        const pre = this.db.pendingLeadPreFill;
        this.db.pendingLeadPreFill = null; // Clear state
        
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
      }
    } catch (e) {
      console.error('Error loading leads:', e);
    }
  }

  calculateStats() {
    this.totalLeads = this.leads.length;
    this.newLeads = this.leads.filter(l => l.status === 'New').length;
    this.inProgressLeads = this.leads.filter(l => l.status === 'In Progress' || l.status === 'Contacted' || l.status === 'Follow Up').length;
    this.convertedLeads = this.leads.filter(l => l.status === 'Converted').length;
    this.lostLeads = this.leads.filter(l => l.status === 'Lost').length;
  }

  applyFilters() {
    let result = [...this.leads];

    // Global Search query propagation
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        l =>
          (l.name && l.name.toLowerCase().includes(q)) ||
          (l.business_name && l.business_name.toLowerCase().includes(q)) ||
          (l.phone && l.phone.toLowerCase().includes(q)) ||
          (l.email && l.email.toLowerCase().includes(q))
      );
    }

    // Status filter
    if (this.statusFilter !== 'All') {
      result = result.filter(l => l.status === this.statusFilter);
    }

    // Source filter
    if (this.sourceFilter !== 'All') {
      result = result.filter(l => l.source === this.sourceFilter);
    }

    // Priority filter
    if (this.priorityFilter !== 'All') {
      result = result.filter(l => l.priority === this.priorityFilter);
    }

    // Sorting
    if (this.sortBy === 'recent') {
      result.sort((a, b) => b.id - a.id);
    } else if (this.sortBy === 'name') {
      result.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (this.sortBy === 'priority') {
      const prioWeight = { 'High': 3, 'Medium': 2, 'Low': 1 };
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
  }

  closeModal() {
    this.showModal = false;
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.clientFields.name.trim()) {
        alert('Name / Profession is required.');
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
    if (this.selectedClientId) {
      const client = this.clients.find(c => c.id === Number(this.selectedClientId));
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
      alert('Name / Profession is required.');
      return;
    }

    try {
      if (this.isEditMode && this.activeLeadId !== undefined && this.selectedClientId !== undefined) {
        // Update client first
        await this.db.updateClient({
          id: this.selectedClientId,
          name: this.clientFields.name,
          business_name: this.clientFields.business_name,
          phone: this.clientFields.phone,
          email: this.clientFields.email,
          notes: this.clientFields.notes
        });
        // Update lead
        await this.db.updateLead({
          id: this.activeLeadId,
          client_id: this.selectedClientId,
          source: this.leadFields.source,
          status: this.leadFields.status,
          priority: this.leadFields.priority,
          next_follow_up: this.leadFields.next_follow_up
        });
      } else {
        let clientId = this.selectedClientId;
        
        // If it's a new client, insert it first
        if (!clientId) {
          clientId = await this.db.addClient({
            name: this.clientFields.name,
            business_name: this.clientFields.business_name,
            phone: this.clientFields.phone,
            email: this.clientFields.email,
            notes: this.clientFields.notes
          });
        } else {
          // If existing client, optionally update details
          await this.db.updateClient({
            id: clientId,
            name: this.clientFields.name,
            business_name: this.clientFields.business_name,
            phone: this.clientFields.phone,
            email: this.clientFields.email,
            notes: this.clientFields.notes
          });
        }

        // Add lead linked to that client ID
        await this.db.addLead({
          client_id: clientId,
          source: this.leadFields.source,
          status: this.leadFields.status,
          priority: this.leadFields.priority,
          next_follow_up: this.leadFields.next_follow_up
        });
      }
      
      this.closeModal();
      await this.loadClients();
      await this.loadLeads();
    } catch (e) {
      console.error('Error saving lead:', e);
      alert('Failed to save lead.');
    }
  }

  async deleteLead(id?: number, name?: string) {
    if (!id) return;
    if (confirm(`Are you sure you want to delete lead: "${name}"?`)) {
      try {
        await this.db.deleteLead(id);
        this.loadLeads();
      } catch (e) {
        console.error('Error deleting lead:', e);
      }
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
      return this.leads.filter(l => l.status === 'In Progress' || l.status === 'Contacted' || l.status === 'Follow Up').length;
    }
    return this.leads.filter(l => l.status === status).length;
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
    if (!name) return '#e0f2fe';
    const colors = ['#e0f2fe', '#f3e8ff', '#dcfce7', '#fef9c3', '#ffe4e6'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  getMonogramTextColor(name?: string): string {
    if (!name) return '#0369a1';
    const colors = ['#0369a1', '#6b21a8', '#15803d', '#a16207', '#be123c'];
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
