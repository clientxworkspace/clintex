import { Component, OnInit, Output, EventEmitter, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Client, Lead, Domain } from '../../services/database.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-clients',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './clients.component.html',
  styleUrl: './clients.component.css'
})
export class ClientsComponent implements OnInit, OnChanges {
  @Input() searchQuery: string = '';
  @Output() navigate = new EventEmitter<string>();
  clients: Client[] = [];
  filteredClients: Client[] = [];
  leads: Lead[] = [];
  domains: Domain[] = [];

  // Modal & Wizard State
  showModal = false;
  isEditMode = false;
  currentStep = 1;
  createAssociatedLead = false;
  currentClient: Omit<Client, 'id'> & { id?: number } = this.getEmptyClient();

  leadFields = {
    name: 'New Project',
    source: 'Website',
    status: 'New',
    priority: 'Medium',
    next_follow_up: new Date().toISOString().slice(0, 16)
  };

  constructor(private db: DatabaseService) {}

  ngOnInit() {
    this.loadClients();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.filterClients();
    }
  }

  async loadClients() {
    try {
      this.clients = await this.db.getClients();
      await this.loadLeads();
      await this.loadDomains();
      this.filterClients();
    } catch (error) {
      console.error('Error loading clients:', error);
    }
  }

  async loadLeads() {
    try {
      this.leads = await this.db.getLeads();
    } catch (e) {
      console.error('Error loading leads in clients tab:', e);
    }
  }

  async loadDomains() {
    try {
      this.domains = await this.db.getDomains();
    } catch (e) {
      console.error('Error loading domains in clients tab:', e);
    }
  }

  getClientLeads(clientId?: number): Lead[] {
    if (!clientId) return [];
    return this.leads.filter(l => l.client_id === clientId);
  }

  getClientDomains(clientId?: number): Domain[] {
    if (!clientId) return [];
    return this.domains.filter(d => d.client_id === clientId);
  }

  addClientAsLead(client: Client) {
    this.db.pendingLeadPreFill = {
      client_id: client.id,
      name: client.name,
      phone: client.phone || '',
      email: client.email || ''
    };
    this.navigate.emit('leads');
  }

  filterClients() {
    if (!this.searchQuery.trim()) {
      this.filteredClients = [...this.clients];
    } else {
      const q = this.searchQuery.toLowerCase();
      this.filteredClients = this.clients.filter(
        c =>
          c.name.toLowerCase().includes(q) ||
          (c.business_name && c.business_name.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.phone && c.phone.includes(q))
      );
    }
  }

  getEmptyClient() {
    return {
      name: '',
      business_name: '',
      phone: '',
      email: '',
      notes: ''
    };
  }

  openAddModal() {
    this.isEditMode = false;
    this.currentClient = this.getEmptyClient();
    this.createAssociatedLead = false;
    this.currentStep = 1;
    this.leadFields = {
      name: 'New Project',
      source: 'Website',
      status: 'New',
      priority: 'Medium',
      next_follow_up: new Date().toISOString().slice(0, 16)
    };
    this.showModal = true;
  }

  openEditModal(client: Client) {
    this.isEditMode = true;
    this.currentClient = { ...client };
    this.currentStep = 1;

    // Check if client already has an associated lead
    const existingLeads = this.leads.filter(l => l.client_id === client.id);
    if (existingLeads.length > 0) {
      const firstLead = existingLeads[0];
      this.createAssociatedLead = true;
      this.leadFields = {
        name: client.name + ' Project',
        source: firstLead.source || 'Website',
        status: firstLead.status || 'New',
        priority: firstLead.priority || 'Medium',
        next_follow_up: firstLead.next_follow_up || new Date().toISOString().slice(0, 16)
      };
    } else {
      this.createAssociatedLead = false;
      this.leadFields = {
        name: client.name + ' Project',
        source: 'Website',
        status: 'New',
        priority: 'Medium',
        next_follow_up: new Date().toISOString().slice(0, 16)
      };
    }
    this.showModal = true;
  }

  closeModal() {
    this.showModal = false;
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.currentClient.name.trim()) {
        alert('Client Name / Profession is required!');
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

  async saveClient() {
    if (!this.currentClient.name.trim()) {
      alert('Client Name is required!');
      return;
    }

    try {
      if (this.isEditMode && this.currentClient.id !== undefined) {
        await this.db.updateClient(this.currentClient as Client);
        if (this.createAssociatedLead) {
          const existingLeads = this.leads.filter(l => l.client_id === this.currentClient.id);
          if (existingLeads.length > 0) {
            // Update the existing lead instead of creating a duplicate
            const firstLead = existingLeads[0];
            await this.db.updateLead({
              id: firstLead.id,
              client_id: this.currentClient.id,
              source: this.leadFields.source,
              status: this.leadFields.status,
              priority: this.leadFields.priority,
              next_follow_up: this.leadFields.next_follow_up
            });
          } else {
            // Add a new lead if they check it for the first time
            await this.db.addLead({
              client_id: this.currentClient.id,
              source: this.leadFields.source,
              status: this.leadFields.status,
              priority: this.leadFields.priority,
              next_follow_up: this.leadFields.next_follow_up
            });
          }
        } else {
          // If they unchecked it, we can either keep or delete it.
          // Keeping the lead is safer to prevent accidental deletions of lead history.
        }
      } else {
        const clientId = await this.db.addClient(this.currentClient as Omit<Client, 'id'>);
        if (this.createAssociatedLead) {
          await this.db.addLead({
            client_id: clientId,
            source: this.leadFields.source,
            status: this.leadFields.status,
            priority: this.leadFields.priority,
            next_follow_up: this.leadFields.next_follow_up
          });
        }
      }
      this.showModal = false;
      this.loadClients();
    } catch (error) {
      console.error('Error saving client:', error);
      alert('Error saving client data.');
    }
  }

  async deleteClient(id: number, name: string) {
    if (confirm(`Are you sure you want to delete client "${name}"? This will delete all associated domains, income, and invoices.`)) {
      try {
        await this.db.deleteClient(id);
        this.loadClients();
      } catch (error) {
        console.error('Error deleting client:', error);
        alert('Error deleting client.');
      }
    }
  }
}
