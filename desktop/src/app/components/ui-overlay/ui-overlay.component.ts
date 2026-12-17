import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { UiFeedbackService, ToastItem, ConfirmState } from '../../services/ui-feedback.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-ui-overlay',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    <!-- Toast Notifications Stack -->
    <div class="toast-stack" *ngIf="toasts.length > 0">
      <div
        *ngFor="let t of toasts"
        class="toast-item"
        [ngClass]="'toast-' + t.tone"
        (click)="ui.dismissToast(t.id)">
        <span class="toast-icon">
          <app-icon
            [name]="t.tone === 'success' ? 'check-circle' : t.tone === 'error' ? 'alert-circle' : t.tone === 'warning' ? 'alert-triangle' : 'info'"
            [size]="16">
          </app-icon>
        </span>
        <span class="toast-msg">{{ t.message }}</span>
        <button type="button" class="toast-close" (click)="ui.dismissToast(t.id); $event.stopPropagation()">
          <app-icon name="x" [size]="14"></app-icon>
        </button>
      </div>
    </div>

    <!-- Non-blocking In-App Confirmation Dialog (replaces native confirm() which breaks Electron input focus) -->
    <div class="confirm-backdrop" *ngIf="confirmState" (click)="ui.resolveConfirm(false)">
      <div class="confirm-card" (click)="$event.stopPropagation()">
        <div class="confirm-header">
          <div class="confirm-icon" [ngClass]="'tone-' + (confirmState.tone || 'primary')">
            <app-icon
              [name]="confirmState.tone === 'danger' ? 'alert-triangle' : confirmState.tone === 'warning' ? 'alert-circle' : 'info'"
              [size]="20">
            </app-icon>
          </div>
          <div>
            <h3>{{ confirmState.title }}</h3>
            <p>{{ confirmState.message }}</p>
          </div>
        </div>
        <div class="confirm-footer">
          <button type="button" class="btn btn-secondary" (click)="ui.resolveConfirm(false)">
            {{ confirmState.cancelText || 'Cancel' }}
          </button>
          <button
            type="button"
            class="btn"
            [ngClass]="confirmState.tone === 'danger' ? 'btn-danger' : 'btn-primary'"
            (click)="ui.resolveConfirm(true)">
            {{ confirmState.confirmText || 'Confirm' }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .toast-stack {
      position: fixed;
      bottom: 52px;
      right: 24px;
      z-index: 100020;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 390px;
      pointer-events: none;
    }
    .toast-item {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--bg-card);
      border: 1px solid var(--border);
      box-shadow: 0 12px 30px rgba(2, 6, 23, 0.22);
      color: var(--text-dark);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      animation: toastSlideIn 0.25s cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes toastSlideIn {
      from { opacity: 0; transform: translateY(10px) scale(0.96); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .toast-icon { display: flex; flex-shrink: 0; }
    .toast-success { border-left: 4px solid #10b981; }
    .toast-success .toast-icon { color: #10b981; }
    .toast-error { border-left: 4px solid #ef4444; }
    .toast-error .toast-icon { color: #ef4444; }
    .toast-warning { border-left: 4px solid #f59e0b; }
    .toast-warning .toast-icon { color: #f59e0b; }
    .toast-info { border-left: 4px solid #3b82f6; }
    .toast-info .toast-icon { color: #3b82f6; }
    .toast-msg { flex: 1; line-height: 1.4; }
    .toast-close {
      background: none;
      border: none;
      color: var(--text-dark-muted);
      cursor: pointer;
      display: flex;
      padding: 2px;
    }

    .confirm-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.62);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 100010;
      padding: 20px;
    }
    .confirm-card {
      width: 100%;
      max-width: 440px;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 16px;
      box-shadow: 0 24px 48px rgba(2, 6, 23, 0.35);
      overflow: hidden;
      animation: toastSlideIn 0.2s ease-out;
    }
    .confirm-header {
      padding: 22px 22px 16px 22px;
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .confirm-icon {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .confirm-icon.tone-danger { background: rgba(239, 68, 68, 0.14); color: #ef4444; }
    .confirm-icon.tone-warning { background: rgba(245, 158, 11, 0.14); color: #f59e0b; }
    .confirm-icon.tone-primary { background: rgba(37, 99, 235, 0.14); color: #3b82f6; }
    .confirm-header h3 {
      margin: 0 0 6px 0;
      font-size: 16px;
      font-weight: 700;
      color: var(--text-dark);
    }
    .confirm-header p {
      margin: 0;
      font-size: 13px;
      color: var(--text-dark-secondary);
      line-height: 1.5;
      white-space: pre-line;
    }
    .confirm-footer {
      padding: 14px 22px;
      background: var(--bg-surface-alt, #f8fafc);
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
  `]
})
export class UiOverlayComponent implements OnInit, OnDestroy {
  toasts: ToastItem[] = [];
  confirmState: ConfirmState | null = null;
  private subs: Subscription[] = [];

  constructor(public ui: UiFeedbackService) {}

  ngOnInit(): void {
    this.subs.push(
      this.ui.toasts$.subscribe((t) => (this.toasts = t)),
      this.ui.confirmState$.subscribe((c) => (this.confirmState = c))
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
