import { Component, OnInit, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Income, Client } from '../../services/database.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-income',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './income.component.html',
  styleUrl: './income.component.css'
})
export class IncomeComponent implements OnInit, OnChanges {
  @Input() searchQuery: string = '';
  incomeLogs: Income[] = [];
  filteredIncomeLogs: Income[] = [];
  clients: Client[] = [];
  dateFilter: string = 'All'; // 'All' | 'Daily' | 'Monthly' | 'Yearly'

  // Summary Metrics
  totalIncomeSelected = 0;

  // Modal State
  showModal = false;
  currentIncome: Omit<Income, 'id'> = this.getEmptyIncome();

  constructor(private db: DatabaseService) {}

  ngOnInit() {
    this.loadIncome();
    this.loadClients();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.filterIncome();
    }
  }

  async loadIncome() {
    try {
      this.incomeLogs = await this.db.getIncome();
      this.filterIncome();
    } catch (error) {
      console.error('Error loading income logs:', error);
    }
  }

  async loadClients() {
    try {
      this.clients = await this.db.getClients();
    } catch (error) {
      console.error('Error loading clients:', error);
    }
  }

  filterIncome() {
    let result = [...this.incomeLogs];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Apply Date Range Filter
    if (this.dateFilter === 'Daily') {
      const todayStr = today.toISOString().split('T')[0];
      result = result.filter(inc => inc.payment_date === todayStr);
    } else if (this.dateFilter === 'Monthly') {
      const currentYear = today.getFullYear();
      const currentMonth = today.getMonth();
      result = result.filter(inc => {
        const d = new Date(inc.payment_date);
        return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
      });
    } else if (this.dateFilter === 'Yearly') {
      const currentYear = today.getFullYear();
      result = result.filter(inc => {
        const d = new Date(inc.payment_date);
        return d.getFullYear() === currentYear;
      });
    }

    // Apply Search Query
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        inc =>
          (inc.client_name && inc.client_name.toLowerCase().includes(q)) ||
          (inc.description && inc.description.toLowerCase().includes(q)) ||
          inc.payment_method.toLowerCase().includes(q)
      );
    }

    this.filteredIncomeLogs = result;

    // Calculate Total Sum for selected filters
    this.totalIncomeSelected = this.filteredIncomeLogs.reduce((sum, inc) => sum + inc.amount, 0);
  }

  getEmptyIncome(): Omit<Income, 'id'> {
    return {
      client_id: 0,
      amount: 0,
      payment_date: new Date().toISOString().split('T')[0],
      payment_method: 'UPI',
      description: ''
    };
  }

  openAddModal() {
    if (this.clients.length === 0) {
      alert('Please add at least one client before logging income!');
      return;
    }
    this.currentIncome = this.getEmptyIncome();
    this.currentIncome.client_id = this.clients[0].id; // Default first client
    this.showModal = true;
  }

  closeModal() {
    this.showModal = false;
  }

  async saveIncome() {
    if (!this.currentIncome.amount || this.currentIncome.amount <= 0) {
      alert('Please enter a valid amount!');
      return;
    }
    if (!this.currentIncome.client_id) {
      alert('Please select a client!');
      return;
    }

    try {
      this.currentIncome.amount = Number(this.currentIncome.amount);
      await this.db.addIncome(this.currentIncome);
      this.showModal = false;
      this.loadIncome();
    } catch (error) {
      console.error('Error saving income log:', error);
      alert('Error saving income log.');
    }
  }

  async deleteIncome(id: number, amount: number, clientName: string) {
    if (confirm(`Are you sure you want to delete payment log of ${this.formatINR(amount)} from "${clientName}"?`)) {
      try {
        await this.db.deleteIncome(id);
        this.loadIncome();
      } catch (error) {
        console.error('Error deleting income log:', error);
        alert('Error deleting income log.');
      }
    }
  }

  formatINR(val: number): string {
    return '₹' + val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
}
