import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary' | 'warning';
}

export interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

export type RecordDetailType = 'client' | 'lead' | 'domain' | 'income' | 'invoice';

export interface RecordDetailRequest {
  type: RecordDetailType;
  clientId: number;
  recordId?: number;
  record?: any;
  onEdit?: (type: RecordDetailType, record: any) => void;
  onDelete?: (type: RecordDetailType, record: any) => void;
  onRenewDomain?: (domain: any) => void;
  onDownloadInvoice?: (invoice: any) => void;
  onPrintInvoice?: (invoice: any) => void;
  onInvoiceStatusChange?: (invoice: any, status: string) => Promise<void> | void;
  onConvertLead?: (lead: any) => void;
}

@Injectable({
  providedIn: 'root'
})
export class UiFeedbackService {
  private toastSeq = 0;
  readonly toasts$ = new BehaviorSubject<ToastItem[]>([]);
  readonly confirmState$ = new BehaviorSubject<ConfirmState | null>(null);
  readonly recordDetail$ = new BehaviorSubject<RecordDetailRequest | null>(null);

  toast(message: string, tone: ToastTone = 'info', durationMs = 3600): void {
    const id = ++this.toastSeq;
    const next = [...this.toasts$.value, { id, message, tone }];
    this.toasts$.next(next);
    setTimeout(() => this.dismissToast(id), durationMs);
  }

  dismissToast(id: number): void {
    this.toasts$.next(this.toasts$.value.filter((t) => t.id !== id));
  }

  confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      // Resolve any stale dialog cleanly first
      const prev = this.confirmState$.value;
      if (prev) {
        prev.resolve(false);
      }
      this.confirmState$.next({
        confirmText: 'Confirm',
        cancelText: 'Cancel',
        tone: 'primary',
        ...options,
        resolve
      });
    });
  }

  resolveConfirm(result: boolean): void {
    const current = this.confirmState$.value;
    if (current) {
      this.confirmState$.next(null);
      current.resolve(result);
    }
  }

  openRecordDetail(request: RecordDetailRequest): void {
    this.recordDetail$.next(request);
  }

  closeRecordDetail(): void {
    this.recordDetail$.next(null);
  }
}
