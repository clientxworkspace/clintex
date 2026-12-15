import { Injectable } from '@angular/core';

const KEYS = {
  API_URL: 'clientx_pwa_api_url',
  TOKEN: 'clientx_pwa_token',
  EMAIL: 'clientx_pwa_email',
  OFFLINE_SNAPSHOT: 'clientx_pwa_offline_snapshot',
  OFFLINE_AUTH: 'clientx_pwa_offline_auth'
};

export interface MobileSnapshot {
  cachedAt: string;
  stats: any;
  upcomingRenewals: any[];
  recentIncome: any[];
  clients: any[];
  domains: any[];
  income: any[];
  totalIncome: number;
  invoices: any[];
  leads: any[];
}

@Injectable({
  providedIn: 'root'
})
export class MobileApiService {
  private readonly defaultApiUrl = 'https://clintex.vercel.app';

  private normalizeApiUrl(url: string): string {
    return (url || this.defaultApiUrl)
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/api(\/health)?$/i, '');
  }

  getApiBaseUrl(): string {
    return this.normalizeApiUrl(localStorage.getItem(KEYS.API_URL) || this.defaultApiUrl);
  }

  setApiBaseUrl(url: string) {
    const cleaned = this.normalizeApiUrl(url);
    localStorage.setItem(KEYS.API_URL, cleaned);
  }

  getToken(): string | null {
    return localStorage.getItem(KEYS.TOKEN);
  }

  getUserEmail(): string | null {
    return localStorage.getItem(KEYS.EMAIL);
  }

  isAuthenticated(): boolean {
    return Boolean(this.getToken());
  }

  logout() {
    localStorage.removeItem(KEYS.TOKEN);
    localStorage.removeItem(KEYS.EMAIL);
  }

  private async hashCredential(email: string, password: string): Promise<string> {
    const enc = new TextEncoder().encode(`clientx-pwa:${email.trim().toLowerCase()}:${password}`);
    const digest = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  private async getJson(path: string): Promise<any> {
    const token = this.getToken();
    const res = await fetch(`${this.getApiBaseUrl()}${path}`, {
      method: 'GET',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        this.logout();
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async login(email: string, password: string, apiUrl?: string): Promise<{ offline: boolean }> {
    if (apiUrl) {
      this.setApiBaseUrl(apiUrl);
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (!navigator.onLine) {
      const ok = await this.verifyOfflineLogin(normalizedEmail, password);
      if (!ok) {
        throw new Error('Offline sign-in unavailable. Connect to the internet for your first sign-in.');
      }
      localStorage.setItem(KEYS.TOKEN, 'offline-cached-session');
      localStorage.setItem(KEYS.EMAIL, normalizedEmail);
      return { offline: true };
    }

    try {
      const res = await fetch(`${this.getApiBaseUrl()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizedEmail,
          password,
          clientType: 'mobile'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      localStorage.setItem(KEYS.TOKEN, data.token);
      localStorage.setItem(KEYS.EMAIL, data.user.email);
      const hash = await this.hashCredential(data.user.email, password);
      localStorage.setItem(KEYS.OFFLINE_AUTH, JSON.stringify({ email: data.user.email, hash }));
      return { offline: false };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('Invalid email or password') || msg.includes('Authentication failed')) {
        throw err;
      }
      const ok = await this.verifyOfflineLogin(normalizedEmail, password);
      if (ok) {
        localStorage.setItem(KEYS.TOKEN, 'offline-cached-session');
        localStorage.setItem(KEYS.EMAIL, normalizedEmail);
        return { offline: true };
      }
      throw err;
    }
  }

  private async verifyOfflineLogin(email: string, password: string): Promise<boolean> {
    const raw = localStorage.getItem(KEYS.OFFLINE_AUTH);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.email !== email) return false;
      const hash = await this.hashCredential(email, password);
      return hash === parsed.hash;
    } catch {
      return false;
    }
  }

  saveOfflineSnapshot(snapshot: MobileSnapshot) {
    try {
      localStorage.setItem(KEYS.OFFLINE_SNAPSHOT, JSON.stringify(snapshot));
    } catch (err) {
      console.warn('Unable to save offline snapshot:', err);
    }
  }

  getOfflineSnapshot(): MobileSnapshot | null {
    const raw = localStorage.getItem(KEYS.OFFLINE_SNAPSHOT);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MobileSnapshot;
    } catch {
      return null;
    }
  }

  buildOfflineClientDetail(uuid: string): any | null {
    const snap = this.getOfflineSnapshot();
    if (!snap) return null;
    const client = (snap.clients || []).find((c) => c.uuid === uuid);
    if (!client) return null;
    return {
      client,
      domains: (snap.domains || []).filter((d) => d.client_uuid === uuid),
      income: (snap.income || []).filter((i) => i.client_uuid === uuid),
      invoices: (snap.invoices || []).filter((inv) => inv.client_uuid === uuid),
      leads: (snap.leads || []).filter((l) => l.client_uuid === uuid)
    };
  }

  getOverview() {
    return this.getJson('/api/mobile/overview');
  }

  getClients(query = '') {
    const suffix = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
    return this.getJson(`/api/mobile/clients${suffix}`);
  }

  getClientDetail(uuid: string) {
    return this.getJson(`/api/mobile/clients/${encodeURIComponent(uuid)}`);
  }

  getDomains() {
    return this.getJson('/api/mobile/domains');
  }

  getIncome() {
    return this.getJson('/api/mobile/income');
  }

  getInvoices() {
    return this.getJson('/api/mobile/invoices');
  }

  getLeads() {
    return this.getJson('/api/mobile/leads');
  }
}
