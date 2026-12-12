# ClientX Ecosystem

ClientX is an offline-first client, domain, income, invoice, and lead management system with automatic MongoDB Atlas cloud backup/sync and a strictly read-only Mobile PWA.

## Project Structure

- `desktop/` — Existing Angular 17 + Electron 30 + SQLite desktop application (primary offline-first app with auto/manual cloud sync, cloud search, and encrypted/plain JSON & CSV backup/restore).
- `backend/` — Node.js + Express REST API connected to MongoDB Atlas (Vercel-ready).
- `mobile-pwa/` — Strictly read-only Angular Progressive Web App for viewing clients, domains, renewals, income, invoices, and leads on mobile (Vercel-ready).

## Quick Start

### 1. Backend (`/backend`)
```bash
cd backend
cp .env.example .env
npm install
npm start
```

### 2. Desktop (`/desktop`)
```bash
cd desktop
npm install
npm run dev
```

### 3. Mobile PWA (`/mobile-pwa`)
```bash
cd mobile-pwa
npm install
npm start
```
