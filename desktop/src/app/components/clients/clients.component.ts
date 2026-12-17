import { Component, OnInit, Output, EventEmitter, Input, OnChanges, SimpleChanges, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Client, Lead, Domain } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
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
  @ViewChild('firstClientInput') firstClientInput?: ElementRef<HTMLInputElement>;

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

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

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
    return this.leads.filter((l) => l.client_id === clientId);
  }

  getClientDomains(clientId?: number): Domain[] {
    if (!clientId) return [];
    return this.domains.filter((d) => d.client_id === clientId);
  }

  getInitials(name?: string): string {
    if (!name) return 'CX';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }

  openClientDetail(client: Client) {
    this.ui.openRecordDetail({
      type: 'client',
      clientId: client.id,
      recordId: client.id,
      record: client,
      onEdit: (_type, rec) => this.openEditModal(rec),
      onDelete: (_type, rec) => this.deleteClient(rec.id, rec.name)
    });
  }

  filterClients() {
    if (!this.searchQuery.trim()) {
      this.filteredClients = [...this.clients];
    } else {
      const q = this.searchQuery.toLowerCase();
      this.filteredClients = this.clients.filter(
        (c) =>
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
    setTimeout(() => this.firstClientInput?.nativeElement.focus(), 60);
  }

  openEditModal(client: Client) {
    this.isEditMode = true;
    this.currentClient = { ...client };
    this.currentStep = 1;

    const existingLeads = this.leads.filter((l) => l.client_id === client.id);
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
    setTimeout(() => this.firstClientInput?.nativeElement.focus(), 60);
  }

  closeModal() {
    this.showModal = false;
  }

  nextStep() {
    if (this.currentStep === 1) {
      if (!this.currentClient.name.trim()) {
        this.ui.toast('Client Name / Profession is required.', 'warning');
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
      this.ui.toast('Client Name is required.', 'warning');
      return;
    }

    try {
      if (this.isEditMode && this.currentClient.id !== undefined) {
        await this.db.updateClient(this.currentClient as Client);
        if (this.createAssociatedLead) {
          const existingLeads = this.leads.filter((l) => l.client_id === this.currentClient.id);
          if (existingLeads.length > 0) {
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
            await this.db.addLead({
              client_id: this.currentClient.id,
              source: this.leadFields.source,
              status: this.leadFields.status,
              priority: this.leadFields.priority,
              next_follow_up: this.leadFields.next_follow_up
            });
          }
        }
        this.ui.toast('Client updated successfully.', 'success');
      } else {
        const clientId = await this.db.addClient(this.currentClient as Omit<Client, 'id'>, true);
        if (this.createAssociatedLead) {
          await this.db.addLead({
            client_id: clientId,
            source: this.leadFields.source,
            status: this.leadFields.status,
            priority: this.leadFields.priority,
            next_follow_up: this.leadFields.next_follow_up
          });
        }
        this.ui.toast('Client added successfully.', 'success');
      }
      this.showModal = false;
      this.loadClients();
    } catch (error) {
      console.error('Error saving client:', error);
      this.ui.toast('Error saving client data.', 'error');
    }
  }

  async deleteClient(id: number, name: string) {
    const ok = await this.ui.confirm({
      title: `Delete "${name}"?`,
      message: 'This will remove the client along with associated domains and leads from your workspace.',
      confirmText: 'Delete Client',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.db.deleteClient(id);
      this.ui.toast(`Deleted client "${name}".`, 'success');
      this.loadClients();
    } catch (error) {
      console.error('Error deleting client:', error);
      this.ui.toast('Error deleting client.', 'error');
    }
  }
}
