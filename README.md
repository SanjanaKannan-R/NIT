# Kaveri Snacks — Order-to-Audit ERP

A single-entry ERP unifying **field ordering, GST billing, FEFO dispatch, BOM production, FIFO inventory costing, and monthly audit reports** for **Kaveri Traditional Snacks Pvt. Ltd.**

> **Key Docs:** [Technical Design Note & ER Diagram](DESIGN_NOTE.md) · 
**Demo Video:** (https://drive.google.com/file/d/1OBv-SsrPILnJrN9dCoO3LANPdWZB6iXR/view?usp=sharing)

---

## How It Works (Single-Entry Flow)

```text
SALES LOOP:       Salesman (Mobile PWA) ─► Admin Approval ─► GST Invoice ─► FEFO Dispatch (stock -) ─► Payments & Ageing
                                                                                 ▲
PRODUCTION LOOP:  RM Purchase ─► FIFO Raw Stock ─► BOM Run ─► FG Batch Output (stock +) ─► Variance & Cost/Packet
                                                                                 │
AUDIT OUTPUT:     Ledger-Derived Stock (SUM qty_delta) + Immutable Audit Log ─► GSTR-1/3B & Excel / CSV / PDF Reports
```

---

## Why This Stack

- **Backend (`FastAPI` + `SQLAlchemy 2` + `SQLite WAL`)**: Uses **integer paise** (`BigInteger`) and **`Decimal`** quantities so tax, FIFO costing, and stock ledgers never suffer floating-point drift, with built-in Excel/PDF exports (`openpyxl`, `reportlab`).
- **Frontend (`React 18` + `TypeScript` + `Vite` + `Tailwind CSS`)**: Structured as a lightweight **mobile-first PWA** so salesmen can take orders in under 60 seconds even offline, while factory admin, floor supervisors, auditors, and the owner share one live database.

---

## Quick Start

**Prerequisites:** Python 3.11+ (`uv`) and Node.js 18+ (`npm`) — or Docker.

| Environment | Command | URLs |
|---|---|---|
| **Windows** | `.\run.ps1` | App: http://127.0.0.1:5173 |
| **Linux / macOS** | `chmod +x run.sh && ./run.sh` | API Docs: http://127.0.0.1:8000/docs |
| **Docker** | `docker compose up --build` | App: http://127.0.0.1:5173 |

### Reset Benchmark Data & Run Tests

```bash
cd backend
uv run python -m app.seed --reset   # Reset database to Section 5 opening stock
uv run pytest -v                    # Run benchmark, RBAC, security, GST & unit tests (15 tests)
```

---

## Demo Test Logins

Password for all accounts: **`demo123`** _(or click any quick-login card on the Sign-In page)_.

| Username | Role | What They Do |
|---|---|---|
| `salesman_a` | `salesman` | Mobile PWA — Place intra-state TN orders (Retailer A), test offline queue & sync |
| `salesman_b` | `salesman` | Mobile PWA — Place inter-state KA orders (Distributor B) |
| `admin` | `admin` | Desktop — Verify/edit orders, raise GST invoices/PDFs, FEFO dispatch, payments, masters |
| `production` | `production` | Floor View — Log purchases, start/complete BOM runs, record wastage & run overheads |
| `auditor` | `accountant` | Read-Only — Filter monthly reports, GSTR-1/3B, audit trail & export `.xlsx` / `.csv` / `.pdf` |
| `owner` | `owner` | Executive Summary — Live sales, collections, receivables, alerts & packet margins |

---

## Implemented Features (Section 6 Scope)

### Must Have
- Role-based login & strict API/UI access across 5 roles (`salesman`, `admin`, `production`, `accountant`, `owner`)
- Masters for Products, Raw/Packaging Items, Customers (with special pricing/schemes), Suppliers, and BOMs
- Mobile sub-60s salesman ordering + Admin verification queue with stock coverage checks
- GST Tax Invoice PDFs (GSTIN, HSN, FY numbering, CGST+SGST vs IGST) + WhatsApp & Email share links
- BOM production runs that auto-deduct raw/packaging stock and add finished packets via ledger movements
- Planned vs actual material consumption and yield variance calculation with tolerance flagging (`±3%`)
- Ledger-derived Stock Summary (`Opening + Receipts - Issues +/- Adj = Closing`) & full Stock Ledger
- Date-filtered Sales Register & Stock Reports exportable to **Excel (`.xlsx`), CSV, and PDF**

### Should Have
- Supplier purchases with batch numbers & expiry dates
- Customer payments against invoices, outstanding dues & ageing buckets (`0-30`, `31-60`, `61-90`, `90+` days)
- FIFO raw/packaging + direct overhead unit costing (`cost/packet` and `% margin` vs sell price)
- GSTR-1 (B2B, B2C, Credit Notes, HSN) & GSTR-3B Table 3.1(a) outward supply summary
- Tolerance breach alerts on Production, Owner, and Report screens + Executive Owner Dashboard

### Stretch Goals Completed
- **Offline Order Capture & Sync**: Local catalog cache + `localStorage` queue with idempotent `client_order_id` sync
- **Batch & Expiry Tracking + FEFO Dispatch**: Receipts/runs create expiry-dated batches; dispatches consume earliest-expiry first
- **Reorder Alerts**: Automatic low-stock alerts when ledger balance `<= reorder_level`
- **Order-Driven Production Planning**: Calculates net packet deficit across pending demand and recommends batch count

---

## Section 5 Benchmark Verification

| Benchmark Check | Expected | System Output | Notes |
|---|---|---|---|
| **Flour closing balance** | `120 kg` | `120 kg` | FIFO issues `40 kg @ ₹42`; `60 kg @ ₹42` + `60 kg @ ₹45` stay in stock |
| **Cooking oil closing balance** | `19.5 L` | `19.5 L` | Triggers **LOW STOCK** alert (`<= 20 L` reorder level) |
| **Pouches / Cartons / Spice** | `306 pouches` | `306` / `21` / `3.8 kg` | `188` used + `6` damaged pouches; `9` cartons used; `1.2 kg` spice used |
| **Murukku 200 g stock** | `238 -> 88 pkts` | `238 -> 88 pkts` | `50` opening + `188` produced; FEFO dispatches `50` opening + `100` fresh |
| **Variances flagged** | Yield `-6%`, Oil `+5%` | `-6.00%`, `+5.00%` | Both exceed BOM `±3.00%` tolerance and raise alerts |
| **Retailer A invoice (TN -> TN)** | `₹7,875` (`₹3,875` due) | `₹7,875.00` (`₹3,875.00` due) | `₹7,500.00 + ₹187.50 CGST + ₹187.50 SGST`; `₹4,000.00` UPI recorded |
| **Distributor B order (TN -> KA)** | `32 pkt` shortage; IGST | `32 pkts` short; **IGST 5%** | Full approval blocked; preview `₹6,300.00`; planner suggests **Make 1 batch** |
| **Cost per packet & margin** | State rule + figure | **`₹30.90/pkt`** (`38.20%`) | `(₹3,390 FIFO RM + ₹620 Pkg + ₹1,800 OH) / 188 good pkts`; sell `₹50.00` |

---

## Assumptions & Known Gaps

- **FIFO Raw / FEFO Dispatch**: Raw materials and packaging consume FIFO (`received_date ASC`); finished goods dispatch FEFO (`expiry_date ASC`) so older stock ships first (`50` opening + `100` fresh).
- **Overhead Rule**: Direct overheads (`₹1,200` labour + `₹600` gas/power = `₹1,800`) allocate 100% across **actual good packets produced (`188`)** so wastage increases unit cost (`₹30.90` vs `₹28.85` std BOM).
- **Cartons & Loose Packets**: `188` good packets pack into `9` full cartons (`9 × 20 = 180`), with `8` loose packets tracked in packet inventory.
- **Known Gaps (Unpicked Stretch Goals)**: Salesman GPS visit log, Tally XML export, NIC e-Invoice/e-Way Bill API, Tamil UI translation, and a dedicated monthly pooled fixed-overhead allocator UI (`overhead_month` exists in schema) are not included.
