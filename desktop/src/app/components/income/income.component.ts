import { Component, OnInit, Input, OnChanges, SimpleChanges, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Income, Client } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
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
  @ViewChild('firstIncomeInput') firstIncomeInput?: ElementRef<HTMLInputElement>;

  incomeLogs: Income[] = [];
  filteredIncomeLogs: Income[] = [];
  clients: Client[] = [];
  dateFilter: string = 'All';

  totalIncomeSelected = 0;

  showModal = false;
  currentIncome: Omit<Income, 'id'> = this.getEmptyIncome();

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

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

  openIncomeDetail(inc: Income) {
    this.ui.openRecordDetail({
      type: 'income',
      clientId: inc.client_id,
      recordId: inc.id,
      record: inc,
      onDelete: (_type, rec) => this.deleteIncome(rec.id, rec.amount, rec.client_name || 'Client')
    });
  }

  filterIncome() {
    let result = [...this.incomeLogs];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (this.dateFilter === 'Daily') {
      const todayStr = today.toISOString().split('T')[0];
      result = result.filter((inc) => inc.payment_date === todayStr);
    } else if (this.dateFilter === 'Monthly') {
      const currentYear = today.getFullYear();
      const currentMonth = today.getMonth();
      result = result.filter((inc) => {
        const d = new Date(inc.payment_date);
        return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
      });
    } else if (this.dateFilter === 'Yearly') {
      const currentYear = today.getFullYear();
      result = result.filter((inc) => {
        const d = new Date(inc.payment_date);
        return d.getFullYear() === currentYear;
      });
    }

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        (inc) =>
          (inc.client_name && inc.client_name.toLowerCase().includes(q)) ||
          (inc.description && inc.description.toLowerCase().includes(q)) ||
          inc.payment_method.toLowerCase().includes(q)
      );
    }

    this.filteredIncomeLogs = result;
    this.totalIncomeSelected = this.filteredIncomeLogs.reduce((sum, inc) => sum + Number(inc.amount || 0), 0);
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
      this.ui.toast('Please add at least one client before logging income.', 'warning');
      return;
    }
    this.currentIncome = this.getEmptyIncome();
    this.currentIncome.client_id = this.clients[0].id;
    this.showModal = true;
    setTimeout(() => this.firstIncomeInput?.nativeElement.focus(), 60);
  }

  closeModal() {
    this.showModal = false;
  }

  async saveIncome() {
    if (!this.currentIncome.amount || this.currentIncome.amount <= 0) {
      this.ui.toast('Please enter a valid amount.', 'warning');
      return;
    }
    if (!this.currentIncome.client_id) {
      this.ui.toast('Please select a client.', 'warning');
      return;
    }

    try {
      this.currentIncome.amount = Number(this.currentIncome.amount);
      await this.db.addIncome(this.currentIncome);
      this.showModal = false;
      this.ui.toast('Payment recorded successfully.', 'success');
      this.loadIncome();
    } catch (error) {
      console.error('Error saving income log:', error);
      this.ui.toast('Error saving income log.', 'error');
    }
  }

  async deleteIncome(id: number, amount: number, clientName: string) {
    const ok = await this.ui.confirm({
      title: 'Delete Payment Log?',
      message: `Remove the ${this.formatINR(amount)} payment log from "${clientName}"?`,
      confirmText: 'Delete Payment',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.db.deleteIncome(id);
      this.ui.toast('Payment log deleted.', 'success');
      this.loadIncome();
    } catch (error) {
      console.error('Error deleting income log:', error);
      this.ui.toast('Error deleting income log.', 'error');
    }
  }

  formatINR(val: number): string {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
}
