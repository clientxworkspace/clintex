import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { DatabaseService } from './database.service';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unauthenticated';

export interface CloudSyncStatus {
  state: SyncState;
  isOnline: boolean;
  isAuthenticated: boolean;
  lastSyncAt: string | null;
  pendingCount: number;
  message: string;
  apiBaseUrl: string;
  userEmail: string | null;
}

export interface CloudSearchResults {
  query: string;
  clients: any[];
  domains: any[];
  invoices: any[];
  income: any[];
  leads: any[];
}

const STORAGE_KEYS = {
  API_URL: 'clientx_cloud_api_url',
  TOKEN: 'clientx_cloud_token',
  USER_EMAIL: 'clientx_cloud_email',
  AUTO_SYNC: 'clientx_cloud_auto_sync'
};

@Injectable({
  providedIn: 'root'
})
export class CloudSyncService implements OnDestroy {
  private readonly defaultApiUrl = 'https://clintex.vercel.app';
  private syncTimer: any = null;
  private retryTimer: any = null;
  private retryCount = 0;
  private periodicTimer: any = null;
  private localSub?: Subscription;
  private isSyncInProgress = false;

  readonly status$ = new BehaviorSubject<CloudSyncStatus>({
    state: navigator.onLine ? 'unauthenticated' : 'offline',
    isOnline: navigator.onLine,
    isAuthenticated: false,
    lastSyncAt: null,
    pendingCount: 0,
    message: navigator.onLine ? 'Not connected to cloud account' : 'Offline — working locally with SQLite',
    apiBaseUrl: this.getApiBaseUrl(),
    userEmail: localStorage.getItem(STORAGE_KEYS.USER_EMAIL)
  });

  private onlineHandler = () => {
    this.zone.run(() => {
      this.updateStatus({ isOnline: true });
      if (this.isAutoSyncEnabled() && this.getToken()) {
        this.scheduleSync(500);
      } else {
        this.updateStatus({
          state: this.getToken() ? 'idle' : 'unauthenticated',
          message: this.getToken() ? 'Back online — ready to sync' : 'Online — sign in to enable cloud sync'
        });
      }
    });
  };

  private offlineHandler = () => {
    this.zone.run(() => {
      this.clearTimers();
      this.updateStatus({
        isOnline: false,
        state: 'offline',
        message: 'Offline — changes saved locally to SQLite'
      });
    });
  };

  constructor(private db: DatabaseService, private zone: NgZone) {
    window.addEventListener('online', this.onlineHandler);
    window.addEventListener('offline', this.offlineHandler);
    this.initialize();
  }

  private async initialize() {
    const lastSyncAt = await this.db.getSyncMeta('last_sync_at');
    const pendingCount = await this.db.getPendingCount();
    const token = this.getToken();

    this.updateStatus({
      lastSyncAt,
      pendingCount,
      isAuthenticated: Boolean(token),
      state: !navigator.onLine ? 'offline' : token ? 'idle' : 'unauthenticated',
      message: !navigator.onLine
        ? 'Offline — working locally with SQLite'
        : token
        ? lastSyncAt
          ? 'Connected to cloud'
          : 'Connected — initial sync pending'
        : 'Sign in to enable automatic cloud sync'
    });

    this.localSub = this.db.localChange$.subscribe(async () => {
      const count = await this.db.getPendingCount();
      this.updateStatus({ pendingCount: count });
      if (navigator.onLine && this.getToken() && this.isAutoSyncEnabled()) {
        this.scheduleSync(1500);
      }
    });

    // Periodic background sync every 2 minutes when online and authenticated
    this.periodicTimer = setInterval(() => {
      if (navigator.onLine && this.getToken() && this.isAutoSyncEnabled() && !this.isSyncInProgress) {
        this.syncNow();
      }
    }, 120000);

    if (navigator.onLine && token && this.isAutoSyncEnabled()) {
      this.scheduleSync(2000);
    }
  }

  ngOnDestroy() {
    window.removeEventListener('online', this.onlineHandler);
    window.removeEventListener('offline', this.offlineHandler);
    this.clearTimers();
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    this.localSub?.unsubscribe();
  }

  private clearTimers() {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleSync(delayMs: number) {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncNow();
    }, delayMs);
  }

  private updateStatus(patch: Partial<CloudSyncStatus>) {
    this.status$.next({
      ...this.status$.value,
      ...patch
    });
  }

  private normalizeApiUrl(url: string): string {
    return (url || this.defaultApiUrl)
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/api(\/health)?$/i, '');
  }

  getApiBaseUrl(): string {
    return this.normalizeApiUrl(localStorage.getItem(STORAGE_KEYS.API_URL) || this.defaultApiUrl);
  }

  setApiBaseUrl(url: string) {
    const cleaned = this.normalizeApiUrl(url);
    localStorage.setItem(STORAGE_KEYS.API_URL, cleaned);
    this.updateStatus({ apiBaseUrl: cleaned });
  }

  isAutoSyncEnabled(): boolean {
    const val = localStorage.getItem(STORAGE_KEYS.AUTO_SYNC);
    return val === null ? true : val === 'true';
  }

  setAutoSyncEnabled(enabled: boolean) {
    localStorage.setItem(STORAGE_KEYS.AUTO_SYNC, String(enabled));
  }

  getToken(): string | null {
    return localStorage.getItem(STORAGE_KEYS.TOKEN);
  }

  private async request(path: string, options: RequestInit = {}): Promise<any> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const token = this.getToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> || {})
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${this.getApiBaseUrl()}${path}`, {
        ...options,
        headers,
        signal: controller.signal
      });

      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) {
          this.logout(false);
        }
        throw new Error(body.error || `Request failed (${response.status})`);
      }
      return body;
    } finally {
      clearTimeout(timeout);
    }
  }

  async login(email: string, password: string, apiBaseUrl?: string): Promise<void> {
    if (apiBaseUrl) {
      this.setApiBaseUrl(apiBaseUrl);
    }

    const normalizedEmail = email.trim().toLowerCase();
    const res = await this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: normalizedEmail,
        password,
        clientType: 'desktop'
      })
    });

    localStorage.setItem(STORAGE_KEYS.TOKEN, res.token);
    localStorage.setItem(STORAGE_KEYS.USER_EMAIL, res.user.email);

    await this.cacheOfflineCredential(res.user.email, password);

    this.updateStatus({
      isAuthenticated: true,
      userEmail: res.user.email,
      state: navigator.onLine ? 'idle' : 'offline',
      message: 'Signed in — syncing with MongoDB Atlas...'
    });

    await this.syncNow();
  }

  private async cacheOfflineCredential(email: string, password: string): Promise<void> {
    try {
      let record: { email: string; salt: string; hash: string };
      if (window.electronAPI?.hashSecret) {
        const hashed = await window.electronAPI.hashSecret(password);
        record = { email: email.toLowerCase(), salt: hashed.salt, hash: hashed.hash };
      } else {
        const enc = new TextEncoder().encode(`clientx:${email.toLowerCase()}:${password}`);
        const digest = await crypto.subtle.digest('SHA-256', enc);
        const hashHex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        record = { email: email.toLowerCase(), salt: 'web', hash: hashHex };
      }
      await this.db.setSyncMeta('offline_auth', JSON.stringify(record));
    } catch (err) {
      console.warn('Unable to cache offline credential:', err);
    }
  }

  async verifyOfflineCredential(email: string, password: string): Promise<boolean> {
    const raw = await this.db.getSyncMeta('offline_auth');
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.email !== email.trim().toLowerCase()) return false;
      if (parsed.salt === 'web') {
        const enc = new TextEncoder().encode(`clientx:${parsed.email}:${password}`);
        const digest = await crypto.subtle.digest('SHA-256', enc);
        const hashHex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        return hashHex === parsed.hash;
      }
      if (window.electronAPI?.verifySecret) {
        return await window.electronAPI.verifySecret({
          secret: password,
          salt: parsed.salt,
          hash: parsed.hash
        });
      }
      return false;
    } catch {
      return false;
    }
  }

  async signInWorkspace(usernameOrEmail: string, password: string): Promise<{ mode: 'online' | 'offline' }> {
    const email = usernameOrEmail.trim().toLowerCase();
    if (!email || !password) {
      throw new Error('Please enter username and password.');
    }

    if (navigator.onLine) {
      try {
        await this.login(email, password);
        return { mode: 'online' };
      } catch (err: any) {
        // Only fall back to offline verifier if this is a network/server reachability issue, not wrong credentials
        const msg = String(err?.message || '');
        const isAuthRejection = msg.includes('Invalid email or password') || msg.includes('401');
        if (isAuthRejection) {
          throw err;
        }
        const okOffline = await this.verifyOfflineCredential(email, password);
        if (okOffline) {
          localStorage.setItem(STORAGE_KEYS.USER_EMAIL, email);
          this.updateStatus({
            userEmail: email,
            state: 'offline',
            message: 'Signed in offline — working locally with SQLite'
          });
          return { mode: 'offline' };
        }
        throw err;
      }
    }

    const hasOffline = await this.db.getSyncMeta('offline_auth');
    if (!hasOffline) {
      throw new Error('First-time sign in requires an internet connection. After signing in once, offline login works automatically.');
    }
    const valid = await this.verifyOfflineCredential(email, password);
    if (!valid) {
      throw new Error('Invalid username or password for offline access.');
    }
    localStorage.setItem(STORAGE_KEYS.USER_EMAIL, email);
    this.updateStatus({
      userEmail: email,
      state: 'offline',
      message: 'Offline — signed in locally with SQLite'
    });
    return { mode: 'offline' };
  }

  logout(updateMsg = true) {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_EMAIL);
    this.clearTimers();
    this.updateStatus({
      isAuthenticated: false,
      userEmail: null,
      state: navigator.onLine ? 'unauthenticated' : 'offline',
      message: updateMsg ? 'Signed out of cloud sync' : 'Session expired — please sign in again'
    });
  }

  async testCloudHealth(): Promise<{ status: string; database: string }> {
    return await this.request('/api/health', { method: 'GET' });
  }

  /**
   * Perform full bi-directional sync (Push local pending -> Pull remote updates).
   */
  async syncNow(forceFullUpload = false): Promise<{ pushed: number; pulled: number; message: string }> {
    if (!navigator.onLine) {
      this.updateStatus({
        isOnline: false,
        state: 'offline',
        message: 'Cannot sync while offline'
      });
      return { pushed: 0, pulled: 0, message: 'Offline' };
    }

    if (!this.getToken()) {
      this.updateStatus({
        isAuthenticated: false,
        state: 'unauthenticated',
        message: 'Sign in to Cloud Sync in Settings'
      });
      return { pushed: 0, pulled: 0, message: 'Unauthenticated' };
    }

    if (this.isSyncInProgress) {
      return { pushed: 0, pulled: 0, message: 'Sync already in progress' };
    }

    this.isSyncInProgress = true;
    this.updateStatus({ state: 'syncing', message: 'Synchronizing with cloud...' });

    try {
      // 1. Push pending local records (or all records if forced)
      const pendingPayload = await this.db.getRecordsForSync(!forceFullUpload);
      const totalLocalToPush =
        pendingPayload.clients.length +
        pendingPayload.domains.length +
        pendingPayload.income.length +
        pendingPayload.invoices.length +
        pendingPayload.leads.length;

      let pushedCount = 0;
      if (totalLocalToPush > 0) {
        const pushRes = await this.request('/api/sync/push', {
          method: 'POST',
          body: JSON.stringify(pendingPayload)
        });
        pushedCount = pushRes.applied || 0;
        await this.db.markRecordsSynced(pendingPayload);
      }

      // 2. Pull cloud updates since last sync
      const lastSyncAt = forceFullUpload ? null : await this.db.getSyncMeta('last_sync_at');
      const pullQuery = lastSyncAt ? `?since=${encodeURIComponent(lastSyncAt)}` : '';
      const pullRes = await this.request(`/api/sync/pull${pullQuery}`, { method: 'GET' });

      const importSummary = await this.db.applyIncomingRecords(pullRes, { markAsSynced: true });
      const pulledCount = importSummary.inserted + importSummary.updated;

      const syncTimestamp = pullRes.serverTime || new Date().toISOString();
      await this.db.setSyncMeta('last_sync_at', syncTimestamp);
      const remainingPending = await this.db.getPendingCount();

      this.retryCount = 0;
      const msg =
        pushedCount > 0 || pulledCount > 0
          ? `Synced (${pushedCount} uploaded, ${pulledCount} downloaded)`
          : 'Up to date with MongoDB Atlas';

      if (pushedCount > 0) {
        await this.db.appendSyncHistory({
          direction: 'SQLite → MongoDB Atlas',
          recordType: forceFullUpload ? 'Full Workspace Sync' : 'Pending Changes',
          recordsProcessed: pushedCount,
          status: 'synced',
          message: msg
        });
      }
      if (pulledCount > 0) {
        await this.db.appendSyncHistory({
          direction: 'MongoDB Atlas → SQLite',
          recordType: 'Cloud Updates',
          recordsProcessed: pulledCount,
          status: 'synced',
          message: msg
        });
      }
      if (pushedCount === 0 && pulledCount === 0) {
        await this.db.appendSyncHistory({
          direction: 'Automated Cloud Check',
          recordType: 'All Collections',
          recordsProcessed: 0,
          status: 'synced',
          message: msg
        });
      }

      this.updateStatus({
        state: 'synced',
        lastSyncAt: syncTimestamp,
        pendingCount: remainingPending,
        message: msg
      });

      return { pushed: pushedCount, pulled: pulledCount, message: msg };
    } catch (err: any) {
      console.error('Cloud sync failed:', err);
      const pendingCount = await this.db.getPendingCount();
      await this.db.appendSyncHistory({
        direction: 'SQLite ↔ MongoDB Atlas',
        recordType: 'Sync Attempt',
        recordsProcessed: 0,
        status: 'error',
        message: err.message || 'Network error'
      }).catch(() => {});
      this.updateStatus({
        state: 'error',
        pendingCount,
        message: `Sync failed: ${err.message || 'Network error'}`
      });

      // Schedule exponential backoff retry (up to 3 retries)
      if (navigator.onLine && this.getToken() && this.retryCount < 3) {
        this.retryCount += 1;
        const backoffMs = Math.min(30000, 3000 * Math.pow(2, this.retryCount - 1));
        this.retryTimer = setTimeout(() => this.syncNow(), backoffMs);
      }

      return { pushed: 0, pulled: 0, message: err.message || 'Sync failed' };
    } finally {
      this.isSyncInProgress = false;
    }
  }

  async searchCloud(query: string): Promise<CloudSearchResults> {
    const q = encodeURIComponent(query.trim());
    return await this.request(`/api/search?q=${q}`, { method: 'GET' });
  }
}
