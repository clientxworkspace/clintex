import { Injectable } from '@angular/core';

const KEYS = {
  API_URL: 'clientx_pwa_api_url',
  TOKEN: 'clientx_pwa_token',
  EMAIL: 'clientx_pwa_email'
};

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

  async login(email: string, password: string, apiUrl?: string): Promise<void> {
    if (apiUrl) {
      this.setApiBaseUrl(apiUrl);
    }
    const res = await fetch(`${this.getApiBaseUrl()}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.trim(),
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
