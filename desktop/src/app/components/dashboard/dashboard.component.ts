import { Component, OnInit, AfterViewInit, OnDestroy, ViewChild, ElementRef, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DatabaseService, Client, Domain, Income, Invoice } from '../../services/database.service';
import { IconComponent } from '../icon/icon.component';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

interface Activity {
  type: string; // 'client' | 'income' | 'invoice' | 'domain'
  text: string;
  time: string;
  amount?: number;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css'
})
export class DashboardComponent implements OnInit, AfterViewInit, OnDestroy {
  @Output() navigate = new EventEmitter<string>();
  @Output() quickAdd = new EventEmitter<string>();

  @ViewChild('revenueChart') revenueChartRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('methodsChart') methodsChartRef!: ElementRef<HTMLCanvasElement>;

  private revChartInstance?: Chart;
  private metChartInstance?: Chart;

  // Stats
  totalClients = 0;
  activeDomainsCount = 0;
  expiringSoonCount = 0;
  monthlyRevenue = 0;
  pendingRenewalsCount = 0;
  pendingRenewalsAmount = 0;

  // Lists
  recentInvoices: Invoice[] = [];
  topClients: { name: string; business: string; totalPaid: number }[] = [];
  upcomingReminders: any[] = [];
  recentActivities: Activity[] = [];

  constructor(private db: DatabaseService) {}

  ngOnInit() {
    this.loadDashboardData();
  }

  ngOnDestroy() {
    if (this.revChartInstance) {
      this.revChartInstance.destroy();
      this.revChartInstance = undefined;
    }
    if (this.metChartInstance) {
      this.metChartInstance.destroy();
      this.metChartInstance = undefined;
    }
  }

  ngAfterViewInit() {
    // We delay slightly to ensure DOM elements are fully painted and measurements are correct
    setTimeout(() => {
      this.initCharts();
    }, 100);
  }

  async loadDashboardData() {
    try {
      const clients = await this.db.getClients();
      const domains = await this.db.getDomains();
      const income = await this.db.getIncome();
      const invoices = await this.db.getInvoices();

      // Stats calculations
      this.totalClients = clients.length;
      this.activeDomainsCount = domains.filter(d => d.status === 'Active').length;
      this.expiringSoonCount = domains.filter(d => d.days_remaining !== undefined && d.days_remaining >= 0 && d.days_remaining <= 30 && d.status !== 'Renewed').length;

      // Monthly Revenue
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth(); // 0-indexed
      this.monthlyRevenue = income
        .filter(inc => {
          const date = new Date(inc.payment_date);
          return date.getFullYear() === currentYear && date.getMonth() === currentMonth;
        })
        .reduce((sum, inc) => sum + inc.amount, 0);

      // Pending Renewals
      const pendingDomains = domains.filter(d => d.status === 'Expired' || (d.days_remaining !== undefined && d.days_remaining <= 30 && d.status !== 'Renewed'));
      this.pendingRenewalsCount = pendingDomains.length;
      this.pendingRenewalsAmount = pendingDomains.reduce((sum, d) => sum + d.total_amount, 0);

      // Recent Invoices (limit to 5)
      this.recentInvoices = invoices.slice(0, 5);

      // Upcoming Reminders (Leads Next Follow Up / Action Date)
      const leads = await this.db.getLeads();
      const todayVal = new Date();
      todayVal.setHours(0, 0, 0, 0);

      this.upcomingReminders = leads
        .filter(l => l.next_follow_up && l.status !== 'Converted' && l.status !== 'Completed' && l.status !== 'Lost')
        .map(l => {
          const fuDate = new Date(l.next_follow_up);
          const fuDateClear = new Date(fuDate.getFullYear(), fuDate.getMonth(), fuDate.getDate());
          const timeDiff = fuDateClear.getTime() - todayVal.getTime();
          const daysLeft = Math.ceil(timeDiff / (1000 * 3600 * 24));
          
          // Format date beautifully
          const formattedDate = fuDate.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
          });

          return {
            id: l.id,
            client_name: l.name || 'Client',
            business_name: l.business_name || 'Business',
            next_follow_up: l.next_follow_up,
            days_left: daysLeft,
            formatted_date: formattedDate
          };
        })
        .sort((a, b) => a.days_left - b.days_left)
        .slice(0, 5);

      // Top Clients (by total paid amount in income)
      const clientPaidMap = new Map<number, number>();
      income.forEach(inc => {
        const amt = clientPaidMap.get(inc.client_id) || 0;
        clientPaidMap.set(inc.client_id, amt + inc.amount);
      });

      this.topClients = clients
        .map(c => ({
          name: c.name,
          business: c.business_name || 'Individual',
          totalPaid: clientPaidMap.get(c.id) || 0
        }))
        .filter(tc => tc.totalPaid > 0)
        .sort((a, b) => b.totalPaid - a.totalPaid)
        .slice(0, 5);

      // Assemble Recent Activities
      this.recentActivities = [];
      
      // 1. Recent Payments
      income.slice(0, 3).forEach(inc => {
        this.recentActivities.push({
          type: 'income',
          text: `Payment received from ${inc.client_name || 'Client'}`,
          amount: inc.amount,
          time: this.formatActivityDate(inc.payment_date)
        });
      });

      // 2. Recent Invoices
      invoices.slice(0, 2).forEach(inv => {
        this.recentActivities.push({
          type: 'invoice',
          text: `Invoice ${inv.invoice_number} generated`,
          time: this.formatActivityDate(inv.issue_date)
        });
      });

      // 3. Expired Domains
      domains.filter(d => d.status === 'Expired').slice(0, 2).forEach(d => {
        this.recentActivities.push({
          type: 'domain',
          text: `Domain ${d.domain_name} expired`,
          time: d.expiry_date ? this.formatActivityDate(d.expiry_date) : 'Recently'
        });
      });

      // Sort activities (mock time sort - since we don't store time, we just arrange them)
      this.recentActivities.sort((a, b) => b.time.localeCompare(a.time));

      // Refresh charts if already initialized
      this.updateCharts(income, domains);

    } catch (error) {
      console.error('Error loading dashboard data:', error);
    }
  }

  formatINR(val: number): string {
    return '₹' + val.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  private formatActivityDate(dateStr: string): string {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  }

  private initCharts() {
    if (!this.revenueChartRef || !this.methodsChartRef) return;

    // Line Chart (Revenue Overview)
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
              borderColor: '#2563eb',
              backgroundColor: 'rgba(37, 99, 235, 0.1)',
              fill: true,
              tension: 0.4,
              borderWidth: 3
            },
            {
              label: 'Pending',
              data: [],
              borderColor: '#ef4444',
              backgroundColor: 'rgba(239, 68, 68, 0.05)',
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
              grid: { color: '#f1f5f9' },
              ticks: {
                callback: (val) => '₹' + Number(val).toLocaleString('en-IN')
              }
            },
            x: {
              grid: { display: false }
            }
          }
        }
      });
    }

    // Doughnut Chart (Payment Methods)
    const ctxMet = this.methodsChartRef.nativeElement.getContext('2d');
    if (ctxMet) {
      this.metChartInstance = new Chart(ctxMet, {
        type: 'doughnut',
        data: {
          labels: ['UPI', 'Bank Transfer', 'Cash', 'Others'],
          datasets: [{
            data: [0, 0, 0, 0],
            backgroundColor: ['#3b82f6', '#10b981', '#f59e0b', '#64748b'],
            borderWidth: 2,
            borderColor: '#ffffff'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false }
          },
          cutout: '70%'
        }
      });
    }

    // Refresh charts data once loaded
    this.db.getIncome().then(income => {
      this.db.getDomains().then(domains => {
        this.updateCharts(income, domains);
      });
    });
  }

  private updateCharts(income: Income[], domains: Domain[]) {
    // 1. Update Payment Methods Doughnut
    if (this.metChartInstance) {
      const counts = { UPI: 0, 'Bank Transfer': 0, Cash: 0, Others: 0 };
      income.forEach(inc => {
        const method = inc.payment_method as keyof typeof counts;
        if (method in counts) {
          counts[method] += inc.amount;
        } else {
          counts['Others'] += inc.amount;
        }
      });

      this.metChartInstance.data.datasets[0].data = [
        counts.UPI,
        counts['Bank Transfer'],
        counts.Cash,
        counts.Others
      ];
      this.metChartInstance.update();
    }

    // 2. Update Revenue Overview Line (last 6 months)
    if (this.revChartInstance) {
      const months = [];
      const incomeData = [];
      const pendingData = [];

      const today = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        months.push(d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
        
        // Sum income for this month
        const incSum = income
          .filter(inc => {
            const incDate = new Date(inc.payment_date);
            return incDate.getFullYear() === d.getFullYear() && incDate.getMonth() === d.getMonth();
          })
          .reduce((sum, inc) => sum + inc.amount, 0);
        incomeData.push(incSum);

        // Sum pending renewals for this month (expiring in this month and not status Renewed)
        const penSum = domains
          .filter(dom => {
            if (!dom.expiry_date) return false;
            const expDate = new Date(dom.expiry_date);
            const isMatch = expDate.getFullYear() === d.getFullYear() && expDate.getMonth() === d.getMonth();
            return isMatch && dom.status !== 'Renewed';
          })
          .reduce((sum, dom) => sum + dom.total_amount, 0);
        pendingData.push(penSum);
      }

      this.revChartInstance.data.labels = months;
      this.revChartInstance.data.datasets[0].data = incomeData;
      this.revChartInstance.data.datasets[1].data = pendingData;
      this.revChartInstance.update();
    }
  }

  onNavigate(tab: string) {
    this.navigate.emit(tab);
  }

  onQuickAdd(action: string) {
    this.quickAdd.emit(action);
  }
}
