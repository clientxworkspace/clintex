import { Component, OnInit, Input, OnChanges, SimpleChanges, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DatabaseService, Invoice, Client, InvoiceItem } from '../../services/database.service';
import { UiFeedbackService } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';
import { jsPDF } from 'jspdf';

@Component({
  selector: 'app-invoices',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './invoices.component.html',
  styleUrl: './invoices.component.css'
})
export class InvoicesComponent implements OnInit, OnChanges {
  @Input() searchQuery: string = '';
  @ViewChild('firstInvoiceItemInput') firstInvoiceItemInput?: ElementRef<HTMLInputElement>;

  invoices: Invoice[] = [];
  filteredInvoices: Invoice[] = [];
  clients: Client[] = [];
  statusFilter: string = 'All';

  showModal = false;
  currentInvoice: Omit<Invoice, 'id'> = this.getEmptyInvoice();
  invoiceItems: InvoiceItem[] = [];

  constructor(
    private db: DatabaseService,
    private ui: UiFeedbackService
  ) {}

  ngOnInit() {
    this.loadInvoices();
    this.loadClients();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['searchQuery']) {
      this.filterInvoices();
    }
  }

  async loadInvoices() {
    try {
      this.invoices = await this.db.getInvoices();
      this.filterInvoices();
    } catch (error) {
      console.error('Error loading invoices:', error);
    }
  }

  async loadClients() {
    try {
      this.clients = await this.db.getClients();
    } catch (error) {
      console.error('Error loading clients:', error);
    }
  }

  openInvoiceDetail(inv: Invoice) {
    this.ui.openRecordDetail({
      type: 'invoice',
      clientId: inv.client_id,
      recordId: inv.id,
      record: inv,
      onDelete: (_type, rec) => this.deleteInvoice(rec.id, rec.invoice_number),
      onDownloadInvoice: (rec) => this.downloadPDF(rec),
      onPrintInvoice: (rec) => this.printPDF(rec),
      onInvoiceStatusChange: (rec, status) => this.updateInvoiceStatus(rec, status)
    });
  }

  filterInvoices() {
    let result = [...this.invoices];

    if (this.statusFilter !== 'All') {
      result = result.filter((inv) => inv.status === this.statusFilter);
    }

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      result = result.filter(
        (inv) =>
          inv.invoice_number.toLowerCase().includes(q) ||
          (inv.client_name && inv.client_name.toLowerCase().includes(q))
      );
    }

    this.filteredInvoices = result;
  }

  getEmptyInvoice(): Omit<Invoice, 'id'> {
    const nextNumber = this.generateInvoiceNumber();
    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(new Date().setDate(new Date().getDate() + 15)).toISOString().split('T')[0];

    return {
      client_id: 0,
      invoice_number: nextNumber,
      issue_date: today,
      due_date: dueDate,
      subtotal: 0,
      total: 0,
      status: 'Pending',
      items: '[]'
    };
  }

  private generateInvoiceNumber(): string {
    const year = new Date().getFullYear();
    const count = this.invoices.length + 1;
    const countStr = count.toString().padStart(5, '0');
    return `INV-${year}-${countStr}`;
  }

  openAddModal() {
    if (this.clients.length === 0) {
      this.ui.toast('Please add at least one client before creating an invoice.', 'warning');
      return;
    }
    this.currentInvoice = this.getEmptyInvoice();
    this.currentInvoice.client_id = this.clients[0].id;
    this.invoiceItems = [{ description: 'Development Services', quantity: 1, price: 0 }];
    this.onItemsChange();
    this.showModal = true;
    setTimeout(() => this.firstInvoiceItemInput?.nativeElement.focus(), 60);
  }

  closeModal() {
    this.showModal = false;
  }

  addItem() {
    this.invoiceItems.push({ description: '', quantity: 1, price: 0 });
  }

  removeItem(idx: number) {
    if (this.invoiceItems.length > 1) {
      this.invoiceItems.splice(idx, 1);
      this.onItemsChange();
    }
  }

  onItemsChange() {
    let subtotal = 0;
    this.invoiceItems.forEach((item) => {
      const qty = Number(item.quantity) || 0;
      const prc = Number(item.price) || 0;
      subtotal += qty * prc;
    });

    this.currentInvoice.subtotal = Math.round(subtotal * 100) / 100;
    const gstAmount = subtotal * 0.18;
    this.currentInvoice.total = Math.round((subtotal + gstAmount) * 100) / 100;
  }

  async saveInvoice() {
    if (!this.currentInvoice.invoice_number.trim()) {
      this.ui.toast('Invoice number is required.', 'warning');
      return;
    }
    if (!this.currentInvoice.client_id) {
      this.ui.toast('Please select a client.', 'warning');
      return;
    }

    const invalidItem = this.invoiceItems.some((i) => !i.description.trim() || i.price <= 0 || i.quantity <= 0);
    if (invalidItem) {
      this.ui.toast('Please complete all invoice items with valid descriptions, quantities, and prices.', 'warning');
      return;
    }

    try {
      this.currentInvoice.items = JSON.stringify(this.invoiceItems);
      this.currentInvoice.subtotal = Number(this.currentInvoice.subtotal);
      this.currentInvoice.total = Number(this.currentInvoice.total);

      await this.db.addInvoice(this.currentInvoice);

      if (this.currentInvoice.status === 'Paid') {
        await this.db.addIncome({
          client_id: this.currentInvoice.client_id,
          amount: this.currentInvoice.total,
          payment_date: this.currentInvoice.issue_date,
          payment_method: 'Bank Transfer',
          description: `Payment for Invoice: ${this.currentInvoice.invoice_number}`
        });
      }

      this.showModal = false;
      this.ui.toast(`Invoice ${this.currentInvoice.invoice_number} saved.`, 'success');
      this.loadInvoices();
    } catch (error) {
      console.error('Error saving invoice:', error);
      this.ui.toast('Error saving invoice. Number might be duplicate.', 'error');
    }
  }

  async updateInvoiceStatus(invoice: Invoice, newStatus: string) {
    try {
      const oldStatus = invoice.status;
      await this.db.updateInvoiceStatus(invoice.id, newStatus);
      invoice.status = newStatus;

      if (newStatus === 'Paid' && oldStatus !== 'Paid') {
        await this.db.addIncome({
          client_id: invoice.client_id,
          amount: invoice.total,
          payment_date: new Date().toISOString().split('T')[0],
          payment_method: 'Bank Transfer',
          description: `Payment for Invoice: ${invoice.invoice_number}`
        });
        this.ui.toast(`Invoice marked Paid. Added ${this.formatINR(invoice.total)} to Income.`, 'success');
      } else {
        this.ui.toast(`Invoice status updated to ${newStatus}.`, 'info');
      }

      this.loadInvoices();
    } catch (error) {
      console.error('Error updating status:', error);
      this.ui.toast('Failed to update invoice status.', 'error');
    }
  }

  async deleteInvoice(id: number, number: string) {
    const ok = await this.ui.confirm({
      title: `Delete Invoice "${number}"?`,
      message: 'This invoice will be permanently removed from your records.',
      confirmText: 'Delete Invoice',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.db.deleteInvoice(id);
      this.ui.toast(`Deleted invoice ${number}.`, 'success');
      this.loadInvoices();
    } catch (error) {
      console.error('Error deleting invoice:', error);
      this.ui.toast('Error deleting invoice.', 'error');
    }
  }

  // --- PDF GENERATION & EXPORT ---
  generatePDF(inv: Invoice): jsPDF {
    const doc = new jsPDF();
    const items: InvoiceItem[] = JSON.parse(inv.items || '[]');

    const primaryColor = [11, 19, 43];
    const secondaryColor = [37, 99, 235];
    const mutedColor = [100, 116, 139];

    doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.rect(0, 0, 210, 45, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(26);
    doc.text('ClientX', 20, 28);

    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    doc.text('INVOICE', 170, 28);

    doc.setFillColor(248, 250, 252);
    doc.roundedRect(125, 55, 65, 45, 3, 3, 'F');
    doc.setFontSize(9);
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('Invoice Number', 130, 63);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.text(inv.invoice_number, 130, 68);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('Issue Date:', 130, 78);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(inv.issue_date, 155, 78);

    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('Due Date:', 130, 86);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(inv.due_date || '—', 155, 86);

    doc.setFontSize(10);
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('BILLED TO:', 20, 60);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(inv.client_name || 'Client Name', 20, 67);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    if (inv.client_business) {
      doc.text(inv.client_business, 20, 73);
    }
    doc.text(`Email: ${inv.client_email || '—'}`, 20, 79);
    doc.text(`Phone: ${inv.client_phone || '—'}`, 20, 85);

    doc.setFillColor(inv.status === 'Paid' ? 236 : 254, inv.status === 'Paid' ? 253 : 242, inv.status === 'Paid' ? 245 : 242);
    doc.roundedRect(20, 93, 28, 7, 2, 2, 'F');
    doc.setTextColor(inv.status === 'Paid' ? 4 : 185, inv.status === 'Paid' ? 120 : 28, inv.status === 'Paid' ? 87 : 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(inv.status.toUpperCase(), 34 - inv.status.length * 0.8, 98);

    doc.setFillColor(15, 23, 42);
    doc.rect(20, 115, 170, 10, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Item Description', 25, 121);
    doc.text('Qty', 120, 121);
    doc.text('Unit Price', 140, 121);
    doc.text('Total', 170, 121);

    let y = 132;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);

    items.forEach((item, index) => {
      if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(20, y - 6, 170, 9, 'F');
      }

      doc.text(item.description, 25, y);
      doc.text(item.quantity.toString(), 122, y);
      doc.text(this.formatINR(item.price), 140, y);
      doc.text(this.formatINR(item.quantity * item.price), 170, y);

      doc.setDrawColor(241, 245, 249);
      doc.line(20, y + 3, 190, y + 3);
      y += 10;
    });

    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('Subtotal:', 130, y);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(this.formatINR(inv.subtotal), 170, y);

    y += 8;
    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.text('GST (18%):', 130, y);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    const gstAmt = inv.total - inv.subtotal;
    doc.text(this.formatINR(gstAmt), 170, y);

    y += 10;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(125, y - 6, 190, y - 6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(secondaryColor[0], secondaryColor[1], secondaryColor[2]);
    doc.text('Grand Total:', 130, y);
    doc.text(this.formatINR(inv.total), 170, y);

    doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Notes / Instructions:', 20, 255);
    doc.text('1. Please pay within 15 days of invoice date.', 20, 260);
    doc.text('2. Payments can be processed via UPI or Bank Transfer.', 20, 265);

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text('Thank you for your business!', 85, 280);

    return doc;
  }

  downloadPDF(inv: Invoice) {
    const doc = this.generatePDF(inv);
    doc.save(`${inv.invoice_number}_${inv.client_name?.replace(/\s+/g, '_')}.pdf`);
  }

  printPDF(inv: Invoice) {
    const doc = this.generatePDF(inv);
    const string = doc.output('bloburl');
    const iframe = `<iframe width='100%' height='100%' src='${string}'></iframe>`;
    const x = window.open();
    if (x) {
      x.document.open();
      x.document.write(iframe);
      x.document.close();
      x.document.title = `Print Invoice ${inv.invoice_number}`;
    }
  }

  formatINR(val: number): string {
    return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
}
