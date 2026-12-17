import { Component, OnInit, AfterViewInit, OnDestroy, ViewChild, ElementRef, Output, EventEmitter, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Client, Domain, Income, Invoice, Lead } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

interface OverviewRow {
  type: 'domain' | 'invoice' | 'lead' | 'income';
  clientId: number;
  clientName: string;
  businessName: string;
  itemLabel: string;
  dateLabel: string;
  amountLabel: string;
  status: string;
  syncStatus: string;
  sortDate: string;
  rawRecord: any;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css'
})
export class DashboardComponent implements OnInit, AfterViewInit, OnDestroy, OnChanges {
  @Input() searchQuery = '';
  @Output() navigate = new EventEmitter<string>();
  @Output() quickAdd = new EventEmitter<string>();

  @ViewChild('revenueChart') revenueChartRef!: ElementRef<HTMLCanvasElement>;
  private revChartInstance?: Chart;

  // Stats
  totalClients = 0;
  activeDomainsCount = 0;
  domainsDueCount = 0;
  netIncome = 0;
  monthlyRevenue = 0;
  pendingInvoicesCount = 0;
  pendingInvoicesAmount = 0;

  // Lists
  topClients: { clientId: number; name: string; business: string; totalPaid: number }[] = [];
  upcomingReminders: any[] = [];
  allActivityRows: OverviewRow[] = [];
  filteredActivityRows: OverviewRow[] = [];
  activityFilter: 'All' | 'domain' | 'invoice' | 'lead' | 'income' = 'All';

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

  ngOnInit() {
    this.loadDashboardData();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.applyActivityFilter();
    }
  }

  ngOnDestroy() {
    if (this.revChartInstance) {
      this.revChartInstance.destroy();
      this.revChartInstance = undefined;
    }
  }

  ngAfterViewInit() {
    setTimeout(() => {
      this.initCharts();
    }, 100);
  }

  async loadDashboardData() {
    try {
      const [clients, domains, income, invoices, leads] = await Promise.all([
        this.db.getClients(),
        this.db.getDomains(),
        this.db.getIncome(),
        this.db.getInvoices(),
        this.db.getLeads()
      ]);

      this.totalClients = clients.length;
      this.activeDomainsCount = domains.filter((d) => d.status === 'Active').length;
      this.domainsDueCount = domains.filter(
        (d) =>
          d.status === 'Expired' ||
          (d.days_remaining !== undefined && d.days_remaining <= 30 && d.status !== 'Renewed')
      ).length;

      this.netIncome = income.reduce((sum, inc) => sum + Number(inc.amount || 0), 0);

      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth();
      this.monthlyRevenue = income
        .filter((inc) => {
          const date = new Date(inc.payment_date);
          return date.getFullYear() === currentYear && date.getMonth() === currentMonth;
        })
        .reduce((sum, inc) => sum + Number(inc.amount || 0), 0);

      const pendingInvs = invoices.filter((inv) => inv.status !== 'Paid');
      this.pendingInvoicesCount = pendingInvs.length;
      this.pendingInvoicesAmount = pendingInvs.reduce((sum, inv) => sum + Number(inv.total || 0), 0);

      // Upcoming Follow-Ups
      const todayVal = new Date();
      todayVal.setHours(0, 0, 0, 0);

      this.upcomingReminders = leads
        .filter((l) => l.next_follow_up && l.status !== 'Converted' && l.status !== 'Completed' && l.status !== 'Lost')
        .map((l) => {
          const fuDate = new Date(l.next_follow_up);
          const fuDateClear = new Date(fuDate.getFullYear(), fuDate.getMonth(), fuDate.getDate());
          const daysLeft = Math.ceil((fuDateClear.getTime() - todayVal.getTime()) / (1000 * 3600 * 24));
          const formattedDate = fuDate.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
          });
          return {
            lead: l,
            client_id: l.client_id,
            client_name: l.name || 'Client',
            days_left: daysLeft,
            formatted_date: formattedDate
          };
        })
        .sort((a, b) => a.days_left - b.days_left)
        .slice(0, 5);

      // Top Clients
      const clientPaidMap = new Map<number, number>();
      income.forEach((inc) => {
        clientPaidMap.set(inc.client_id, (clientPaidMap.get(inc.client_id) || 0) + Number(inc.amount || 0));
      });

      this.topClients = clients
        .map((c) => ({
          clientId: c.id,
          name: c.name,
          business: c.business_name || 'Individual',
          totalPaid: clientPaidMap.get(c.id) || 0
        }))
        .filter((tc) => tc.totalPaid > 0)
        .sort((a, b) => b.totalPaid - a.totalPaid)
        .slice(0, 5);

      // Unified Recent Activity & Record Sync Status Table (like Image 2)
      const clientMap = new Map<number, Client>(clients.map((c) => [c.id, c]));
      const rows: OverviewRow[] = [];

      domains.forEach((d) => {
        const c = clientMap.get(d.client_id);
        rows.push({
          type: 'domain',
          clientId: d.client_id,
          clientName: d.client_name || c?.name || 'Client',
          businessName: c?.business_name || '',
          itemLabel: `${d.domain_name} (Domain)`,
          dateLabel: d.expiry_date || '—',
          amountLabel: this.formatINR(d.total_amount),
          status: d.days_remaining !== undefined && d.days_remaining <= 30 && d.days_remaining >= 0 ? 'Renewal Due' : d.status,
          syncStatus: d.sync_status || 'pending',
          sortDate: d.updated_at || d.expiry_date || '',
          rawRecord: d
        });
      });

      invoices.forEach((inv) => {
        const c = clientMap.get(inv.client_id);
        rows.push({
          type: 'invoice',
          clientId: inv.client_id,
          clientName: inv.client_name || c?.name || 'Client',
          businessName: inv.client_business || c?.business_name || '',
          itemLabel: `Invoice ${inv.invoice_number}`,
          dateLabel: inv.due_date || inv.issue_date || '—',
          amountLabel: this.formatINR(inv.total),
          status: inv.status,
          syncStatus: inv.sync_status || 'pending',
          sortDate: inv.updated_at || inv.issue_date || '',
          rawRecord: inv
        });
      });

      leads.forEach((l) => {
        rows.push({
          type: 'lead',
          clientId: l.client_id,
          clientName: l.name || 'Lead',
          businessName: l.business_name || '',
          itemLabel: `${l.source || 'Direct'} (Lead)`,
          dateLabel: l.next_follow_up ? l.next_follow_up.slice(0, 10) : '—',
          amountLabel: `${l.priority} Priority`,
          status: l.status,
          syncStatus: l.sync_status || 'pending',
          sortDate: l.updated_at || l.next_follow_up || '',
          rawRecord: l
        });
      });

      income.forEach((inc) => {
        const c = clientMap.get(inc.client_id);
        rows.push({
          type: 'income',
          clientId: inc.client_id,
          clientName: inc.client_name || c?.name || 'Client',
          businessName: c?.business_name || '',
          itemLabel: `Payment (${inc.payment_method})`,
          dateLabel: inc.payment_date || '—',
          amountLabel: this.formatINR(inc.amount),
          status: 'Received',
          syncStatus: inc.sync_status || 'pending',
          sortDate: inc.updated_at || inc.payment_date || '',
          rawRecord: inc
        });
      });

      this.allActivityRows = rows.sort((a, b) => (b.sortDate || '').localeCompare(a.sortDate || ''));
      this.applyActivityFilter();
      this.updateCharts(income, domains);
    } catch (error) {
      console.error('Error loading dashboard data:', error);
    }
  }

  applyActivityFilter() {
    let result = [...this.allActivityRows];
    if (this.activityFilter !== 'All') {
      result = result.filter((r) => r.type === this.activityFilter);
    }
    const q = (this.searchQuery || '').trim().toLowerCase();
    if (q) {
      result = result.filter(
        (r) =>
          r.clientName.toLowerCase().includes(q) ||
          r.businessName.toLowerCase().includes(q) ||
          r.itemLabel.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q)
      );
    }
    this.filteredActivityRows = result.slice(0, 10);
  }

  openRowDetail(row: OverviewRow) {
    if (!row.clientId) return;
    this.ui.openRecordDetail({
      type: row.type,
      clientId: row.clientId,
      recordId: row.rawRecord?.id,
      record: row.rawRecord
    });
  }

  openClientDetail(clientId: number) {
    this.ui.openRecordDetail({
      type: 'client',
      clientId
    });
  }

  openLeadDetail(rem: any) {
    this.ui.openRecordDetail({
      type: 'lead',
      clientId: rem.client_id,
      recordId: rem.lead?.id,
      record: rem.lead
    });
  }

  formatINR(val: number): string {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  private initCharts() {
    if (!this.revenueChartRef) return;
    const ctxRev = this.revenueChartRef.nativeElement.getContext('2d');
    if (ctxRev) {
      this.revChartInstance = new Chart(ctxRev, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            {
              label: 'Income',
              data: [],
              borderColor: '#3b82f6',
              backgroundColor: 'rgba(59, 130, 246, 0.12)',
              fill: true,
              tension: 0.4,
              borderWidth: 2.5
            },
            {
              label: 'Pending Renewals',
              data: [],
              borderColor: '#ef4444',
              backgroundColor: 'rgba(239, 68, 68, 0.06)',
              fill: true,
              tension: 0.4,
              borderWidth: 2,
              borderDash: [5, 5]
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false }
          },
          scales: {
            y: {
              grid: { color: 'rgba(148, 163, 184, 0.12)' },
              ticks: {
                color: '#94a3b8',
                callback: (val) => '₹' + Number(val).toLocaleString('en-IN')
              }
            },
            x: {
              grid: { display: false },
              ticks: { color: '#94a3b8' }
            }
          }
        }
      });
    }

    this.db.getIncome().then((income) => {
      this.db.getDomains().then((domains) => {
        this.updateCharts(income, domains);
      });
    });
  }

  private updateCharts(income: Income[], domains: Domain[]) {
    if (!this.revChartInstance) return;
    const months = [];
    const incomeData = [];
    const pendingData = [];

    const today = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      months.push(d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));

      const incSum = income
        .filter((inc) => {
          const incDate = new Date(inc.payment_date);
          return incDate.getFullYear() === d.getFullYear() && incDate.getMonth() === d.getMonth();
        })
        .reduce((sum, inc) => sum + Number(inc.amount || 0), 0);
      incomeData.push(incSum);

      const penSum = domains
        .filter((dom) => {
          if (!dom.expiry_date) return false;
          const expDate = new Date(dom.expiry_date);
          return expDate.getFullYear() === d.getFullYear() && expDate.getMonth() === d.getMonth() && dom.status !== 'Renewed';
        })
        .reduce((sum, dom) => sum + Number(dom.total_amount || 0), 0);
      pendingData.push(penSum);
    }

    this.revChartInstance.data.labels = months;
    this.revChartInstance.data.datasets[0].data = incomeData;
    this.revChartInstance.data.datasets[1].data = pendingData;
    this.revChartInstance.update();
  }

  onNavigate(tab: string) {
    this.navigate.emit(tab);
  }
}
