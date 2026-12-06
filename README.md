# BijliAI — Smarter Grievances. Better Electricity Services.

Full-stack AI-powered Consumer Grievance Intelligence, Live Telemetry, and Power Alerts & Notice Board System built for electricity distribution circles in **Odisha, India**.

---

## Core Architecture

- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 + Recharts + Leaflet (OpenStreetMap)
- **Backend:** Node.js + Express + TypeScript (`server.ts`) with Server-Sent Events (SSE)
- **Database:** SQLite (`node:sqlite` WAL mode, foreign keys enforced) with PostgreSQL-compatible relational schema (`docs/schema.postgresql.sql`)
- **AI Engine:** Google Gemini (`@google/genai` -> `gemini-3-flash-preview`) on the backend with automatic, clearly labelled deterministic rule-based fallback (`rule_based_fallback`) when `GEMINI_API_KEY` is not set
- **Authentication & RBAC:** Scrypt password hashing, HMAC-SHA256 JWT tokens kept strictly in JS memory, rate limiting on auth/submission/voting routes, and server-side ownership/role enforcement (`consumer`, `officer`, `admin`)
- **Localization & Theme:** Full **English**, **हिन्दी (Hindi)**, and **ଓଡ଼ିଆ (Odia)** UI support (persisted in `localStorage` + cookie) plus flash-free **Light / Dark Mode**

---

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (copy `.env.example` or export in shell):
   - `GEMINI_API_KEY` *(optional — falls back transparently to labelled rule-based analysis when unset)*
   - `JWT_SECRET` *(optional — generates ephemeral runtime secret if unset)*
   - `PORT=3000`
3. Start development server on port `3000`:
   ```bash
   npm run dev
   ```
4. Run tests and TypeScript lint:
   ```bash
   npm test
   npm run lint
   npm run build
   ```

---

## Demonstration Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| Consumer | `consumer@bijliai.demo` | `Demo@1234` |
| Field Officer (JE) | `officer@bijliai.demo` | `Officer@1234` |
| Administrator | `admin@bijliai.demo` | `Admin@1234` |

> **Honesty & Data Attribution:** Sample complaints and notices are explicitly marked as demonstration records (`is_demo = 1`). Real-time telemetry reflects actual BijliAI database records and does not fabricate DISCOM SCADA/grid outage feeds. Weather advisories query the Open-Meteo Public Forecast API only.

---

## Key Capabilities

- **Power Alerts & Notice Board:** Scrolling ticker, *"Aaj Kya Hoga"* daily schedule panel, live outage restoration countdown, locality search with autocomplete & subscriber stubs, conditional safety alert banner, `/notices` interactive map page, and real-time SSE notice updates.
- **Community Outage Confirmation:** *"Kya aapke area me bhi light nahi hai?"* voting card that tallies 30-minute locality signals and automatically generates a Community Cluster (`CLU-...`) + officer alerts upon crossing threshold (`5` reports).
- **Consumer Portal:** Lodge multilingual grievances (Odia/Hindi/English) with map pin picker and photo upload, track timelines by `BJL-2026-xxxx` code, update profile & meter number, comment, reopen resolved issues, and submit 1–5 ratings.
- **Officer & Admin Dashboards:** Priority & SLA countdown queue, AI/fallback card, similar complaints & cluster merge/split, field inspection notes + resolution proof upload, officer/department/category CRUD, audit log filtering, SLA escalation sweeps, and CSV + PDF exports.

---

## Optional Docker & PostgreSQL Migration

- **Docker:** Build and run with `docker build -t bijliai . && docker run -p 3000:3000 bijliai`.
- **PostgreSQL Switch Guide:** Use the portable DDL in `docs/schema.postgresql.sql` to initialize PostgreSQL and swap SQLite `db.prepare(...)` calls with `pg` parameterized `$1, $2` queries.
