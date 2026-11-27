# Kaveri Snacks — Order-to-Audit ERP

Single-entry ERP connecting field sales ordering, GST billing, FEFO dispatch, BOM production, FIFO inventory costing, and monthly audit reports for **Kaveri Traditional Snacks Pvt. Ltd.**

## Tech Stack & Why

- **Backend**: Python (FastAPI, SQLAlchemy 2, Pydantic v2, SQLite WAL) using integer-paisa & `Decimal` math to avoid rounding drift, JWT RBAC, and native Excel/CSV/PDF exports (`openpyxl`, `reportlab`).
- **Frontend**: React 18, TypeScript, Vite, and Tailwind CSS built as a lightweight mobile-first PWA so field salesmen can log orders offline on weak networks and sync automatically.

## Quick Start

**Prerequisites:** Python 3.11+ (`uv`) and Node.js 18+ (`npm`).

- **Windows:**
  ```powershell
  .\run.ps1
  ```
- **Linux / macOS:**
  ```bash
  chmod +x run.sh && ./run.sh
  ```
- **Docker:**
  ```bash
  docker compose up --build
  ```

Open **http://127.0.0.1:5173** (Swagger API docs: **http://127.0.0.1:8000/docs**).

### Reset Seed Data & Run Tests

```bash
cd backend
uv run python -m app.seed --reset   # Reset database to clean opening stock
uv run pytest -v                    # Run automated & security tests
```

## Demo Accounts

Password for all demo users: **`demo123`** (1-click cards are also on the login page).

| Username | Role | Primary View |
|---|---|---|
| `salesman_a` | `salesman` | Mobile PWA — Retailer A (Tamil Nadu, intra-state CGST+SGST) |
| `salesman_b` | `salesman` | Mobile PWA — Distributor B (Karnataka, inter-state IGST) |
| `admin` | `admin` | Desktop — Order verification, GST billing, FEFO dispatch, payments, masters |
| `production` | `production` | Floor View — Raw material purchases, BOM runs, variance & costing |
| `auditor` | `accountant` | Read-Only — Monthly audit reports, GSTR-1/3B, audit trail & exports |
| `owner` | `owner` | Executive Summary — Live sales, collections, alerts & unit margins |

## Features Implemented (Section 6 Tiers)

- **Must Have**: Role-based login (`salesman`, `admin`, `production`, `accountant`, `owner`), product/customer/BOM masters, mobile sub-60s order entry, admin verification + stock coverage checks, GST tax invoice PDFs (`CGST+SGST` / `IGST`) + WhatsApp/Email links, BOM production runs with auto stock ledger updates, variance flags (`±3%`), and `.xlsx`/`.csv`/`.pdf` reports.
- **Should Have**: Supplier purchases, partial customer payments & ageing (`0-30`, `31-60`, `61-90`, `90+`), FIFO + direct-overhead unit costing (`₹30.90/pkt`), GSTR-1/3B summary, variance/owner dashboards, and Credit Note audit trail.
- **Stretch Goals**: Offline order queue with idempotent sync (`localStorage`), batch/expiry tracking with FEFO dispatch, low-stock reorder alerts (`Oil ≤ 20 L`), and order-driven batch planning (`Make 1 batch`).

## Benchmark Results & Notes

- **Verified Section 5 Numbers**: Flour `120 kg`, Oil `19.5 L` (`LOW STOCK`), Pouches `306`, Cartons `21`, Murukku `238 -> 88 pkts` after dispatch; Yield variance `-6.00%` & Oil variance `+5.00%` flagged; Retailer A invoice `₹7,875.00` (`₹3,875.00` due after `₹4,000.00` UPI); Distributor B `32 pkt` shortage blocks full approval (`Make 1 batch`); Actual unit cost **`₹30.90/pkt`** (`38.20%` margin).
- **Assumptions**: Raw/packaging issue follows FIFO; direct overheads allocate 100% across actual good packets produced (`188`); finished goods dispatch follows FEFO (`50` opening + `100` fresh); loose packets beyond full cartons (`9 × 20`) are tracked per packet.
- **Known Gaps**: Tally XML export, NIC e-Invoice/e-Way Bill API integration, Tamil translation, and salesman GPS check-in are not included. Monthly pooled overhead UI is minimal (`overhead_month` exists in schema).
