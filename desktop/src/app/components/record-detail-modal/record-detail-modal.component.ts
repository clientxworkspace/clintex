import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DatabaseService, ClientFullProfile, InvoiceItem } from '../../services/database.service';
import { UiFeedbackService, RecordDetailRequest } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-record-detail-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './record-detail-modal.component.html',
  styleUrl: './record-detail-modal.component.css'
})
export class RecordDetailModalComponent implements OnInit, OnDestroy {
  request: RecordDetailRequest | null = null;
  profile: ClientFullProfile | null = null;
  loading = false;
  activeSection: 'focused' | 'domains' | 'invoices' | 'income' | 'leads' = 'focused';
  copiedField = '';

  private sub?: Subscription;
  private refreshSub?: Subscription;

  constructor(
    private db: DatabaseService,
    public ui: UiFeedbackService
  ) {}

  ngOnInit(): void {
    this.sub = this.ui.recordDetail$.subscribe((req) => {
      this.request = req;
      if (req) {
        this.activeSection = 'focused';
        this.loadProfile(req.clientId);
      } else {
        this.profile = null;
      }
    });

    this.refreshSub = this.db.dataRefreshed$.subscribe(() => {
      if (this.request) {
        this.loadProfile(this.request.clientId);
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.refreshSub?.unsubscribe();
  }

  async loadProfile(clientId: number): Promise<void> {
    this.loading = true;
    try {
      this.profile = await this.db.getClientFullProfile(clientId);
    } catch (err) {
      console.error('Failed to load client profile:', err);
    } finally {
      this.loading = false;
    }
  }

  close(): void {
    this.ui.closeRecordDetail();
  }

  getInitials(name?: string): string {
    if (!name) return 'CX';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  getRecordTypeLabel(): string {
    if (!this.request) return 'Record';
    const map: Record<string, string> = {
      client: 'Client Profile',
      domain: 'Domain Renewal',
      invoice: 'Invoice Details',
      income: 'Payment Receipt',
      lead: 'Lead Opportunity'
    };
    return map[this.request.type] || 'Record Details';
  }

  getInvoiceItems(itemsJson?: string): InvoiceItem[] {
    if (!itemsJson) return [];
    try {
      const parsed = JSON.parse(itemsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  formatINR(val?: number): string {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  async copyText(text: string | undefined, label: string): Promise<void> {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.copiedField = label;
      this.ui.toast(`${label} copied to clipboard`, 'success', 2000);
      setTimeout(() => {
        if (this.copiedField === label) this.copiedField = '';
      }, 1800);
    } catch {
      this.ui.toast(`Could not copy ${label}`, 'warning', 2000);
    }
  }

  triggerEdit(): void {
    if (!this.request) return;
    const req = this.request;
    const targetRecord = req.record || this.profile?.client;
    this.close();
    if (req.onEdit && targetRecord) {
      req.onEdit(req.type, targetRecord);
    }
  }

  triggerDelete(): void {
    if (!this.request) return;
    const req = this.request;
    const targetRecord = req.record || this.profile?.client;
    if (req.onDelete && targetRecord) {
      this.close();
      req.onDelete(req.type, targetRecord);
    }
  }

  triggerRenewDomain(domain: any): void {
    if (!this.request?.onRenewDomain) return;
    const fn = this.request.onRenewDomain;
    this.close();
    fn(domain);
  }

  triggerDownloadInvoice(inv: any): void {
    this.request?.onDownloadInvoice?.(inv);
  }

  triggerPrintInvoice(inv: any): void {
    this.request?.onPrintInvoice?.(inv);
  }

  async triggerInvoiceStatusChange(inv: any, status: string): Promise<void> {
    if (this.request?.onInvoiceStatusChange) {
      await this.request.onInvoiceStatusChange(inv, status);
      if (this.request) {
        await this.loadProfile(this.request.clientId);
      }
    }
  }

  triggerConvertLead(lead: any): void {
    if (!this.request?.onConvertLead) return;
    const fn = this.request.onConvertLead;
    this.close();
    fn(lead);
  }
}
