# Order-to-Audit System — Kaveri Traditional Snacks Pvt. Ltd.

A working prototype unifying field sales ordering, GST invoicing, FEFO dispatch, BOM-driven production runs, ledger-based stock management, FIFO costing, and monthly auditor reports in a single-entry system.

## 1. Tech Stack & Rationale

- **Backend**: **Python (FastAPI + SQLAlchemy 2 + Pydantic v2)** with **SQLite** (WAL mode + foreign keys, PostgreSQL-compatible schema). Python's built-in `Decimal` and integer-paisa (`BigInteger`) arithmetic guarantee zero floating-point rounding drift in quantities and GST/costing math, while `openpyxl` and `reportlab` generate auditor-ready `.xlsx` and `.pdf` documents natively.
- **Frontend**: **React 18 + TypeScript + Vite + Tailwind CSS**, structured as a responsive **PWA** with an offline order capture queue (`localStorage` + idempotent `client_order_id` sync) so field salesmen can place orders on weak networks in under 60 seconds.

---

## 2. Quick Start (Single-Command Run)

### Option A: Local Single-Command Runner (Recommended without Docker)

Prerequisites: Python 3.11+ with `uv`, Node.js 18+ with `npm`.

- **Windows (PowerShell)**:
  ```powershell
  .\run.ps1
  ```
- **Linux / macOS**:
  ```bash
  chmod +x run.sh && ./run.sh
  ```

Open **http://127.0.0.1:5173** (API docs available at **http://127.0.0.1:8000/docs**).

### Option B: Docker Compose

```bash
docker compose up --build
```

### Reset & Re-Seed Section 5 Master Data

To reset the database cleanly to the exact Section 5 opening state at any time:

```bash
cd backend
uv run python -m app.seed --reset
```

### Run Automated Test Suite

```bash
cd backend
uv run pytest -v
```

---

## 3. Demo Test Logins (All Roles)

All demo accounts use password **`demo123`** (1-click quick login cards are also shown on the login screen):

| Username | Role | Device / View Focus |
|---|---|---|
| `salesman_a` | `salesman` | Mobile PWA — Retailer A (Tamil Nadu) orders & offline queue |
| `salesman_b` | `salesman` | Mobile PWA — Distributor B (Karnataka) orders |
| `admin` | `admin` | Desktop — Order verification, GST billing, FEFO dispatch, payments, masters |
| `production` | `production` | Floor Tablet — Purchases, BOM production runs, variance & costing |
| `auditor` | `accountant` | Desktop (Read-Only) — Monthly reports, GSTR-1/3B, audit trail & exports |
| `owner` | `owner` | Executive — KPIs, stock & variance alerts, cost/packet, receivables |

---

## 4. Implemented Features vs Section 6 Scope

### Must Have
- [x] Role-based login & strict backend + UI RBAC isolation across all 5 roles
- [x] Masters for Products/Raw/Packaging Items, Customers, Suppliers, and Bills of Materials (BOM)
- [x] Mobile-friendly sub-60s order entry and Admin order verification queue (edit qty/price, approve/reject)
- [x] Live finished-goods stock coverage check before order approval
- [x] GST-compliant Tax Invoice PDF (GSTIN, HSN, taxable value, CGST/SGST vs IGST by place of supply, FY numbering `INV/2026-27/0001`) + WhatsApp & Email share links
- [x] BOM Production Run that deducts raw/packaging stock and adds finished goods automatically via ledger entries
- [x] Planned vs actual material consumption & yield variance calculation with >3% threshold flagging
- [x] Ledger-derived Stock Summary (`Opening + Receipts - Issues +/- Adjustments = Closing`) & full Stock Ledger
- [x] Sales register, Stock report, and all auditor reports exportable to Excel (`.xlsx`), CSV, and PDF

### Should Have
- [x] Purchases & supplier records with batch & expiry tracking
- [x] Customer payments recorded against invoices, outstanding balance & ageing buckets (`0-30`, `31-60`, `61-90`, `90+` days)
- [x] Cost per packet with FIFO raw/packaging valuation + direct run overheads + margin against selling price
- [x] GST Outward Supplies summary mapped to GSTR-1 (B2B, B2C, Credit Notes, HSN) & GSTR-3B Table 3.1(a)
- [x] Variance alerts (>3% tolerance) on production and owner screens
- [x] Owner executive summary dashboard
- [x] Audit trail for edits, approvals, production runs, adjustments, and Credit Note invoice cancellations

### Stretch Goals Implemented
- [x] **Offline order capture with sync**: Salesman PWA caches catalog/prices locally, queues orders offline with UUID `client_order_id`, and syncs idempotently when online (includes a header toggle to simulate weak network in demos)
- [x] **Batch & expiry tracking + FEFO dispatch**: All receipts/production outputs create dated batches; finished-goods dispatches automatically pick earliest-expiry batches first (`FEFO`), while raw materials consume `FIFO`
- [x] **Reorder levels & low-stock alerts**: Alerts when balance <= reorder level (e.g., Cooking oil drops to `19.5 L <= 20 L` reorder level)
- [x] **Order-driven production planning**: Aggregates open order demand vs finished-goods stock to recommend exact batch counts (e.g., `32` packet deficit → recommend `1 batch` of `200` packets)

---

## 5. Section 5 Benchmark Scenario Results

Running the 9 benchmark steps cleanly yields:

| Check | Expected (PDF) | System Output | Notes |
|---|---|---|---|
| Flour closing balance | `120 kg` (`100 + 60 - 40`) | `120 kg` | FIFO keeps `60 kg @ ₹42` + `60 kg @ ₹45` |
| Oil closing balance | `19.5 L` | `19.5 L` | Triggers Low-Stock Alert (`≤ 20 L` reorder level) |
| Spice mix closing balance | — | `3.8 kg` | `5 - 1.2` |
| Pouches closing balance | `306` (`188 used + 6 damaged`) | `306` | `188` `PRODUCTION_ISSUE` + `6` `PRODUCTION_WASTAGE` |
| Cartons closing balance | — | `21` | `30 - 9` |
| Finished goods after run | `238 packets` (`50 + 188`) | `238 packets` | Opening `50` + Run `188` |
| Finished goods after Retailer A dispatch | `88 packets` | `88 packets` | FEFO takes `50` opening + `100` fresh batch |
| Yield variance | `188 vs 200`, `-6%`, flagged | `-6.00%`, **Flagged** | Exceeds `±3.00%` BOM tolerance |
| Oil consumption variance | `+5%`, flagged | `+5.00%`, **Flagged** | `10.5 L` vs `10.0 L` standard |
| Retailer A invoice | `₹7,500 + ₹187.50 CGST + ₹187.50 SGST = ₹7,875` | `₹7,500.00 + ₹187.50 + ₹187.50 = ₹7,875.00` | Intra-state TN (`33` → `33`) |
| Retailer A outstanding | `₹3,875` | `₹3,875.00` | After `₹4,000.00` payment |
| Distributor B order | Shortage of `32 packets` flagged; IGST applies | Shortage `32 pkts` flagged; full approval blocked; **IGST 5%** (`₹6,000 + ₹300 = ₹6,300` preview) | Inter-state TN (`33`) → KA (`29`) |
| Cost per packet | Valuation + overhead rule stated | **`₹30.90` / packet** (Margin `₹19.10`, `38.20%`) | FIFO material (`₹3,390`) + packaging (`₹620`) + direct overheads (`₹1,800`) = `₹5,810 / 188` |

---

## 6. Documented Assumptions & Known Gaps

### Assumptions
1. **Inventory Valuation (FIFO)**: Raw materials and packaging are consumed in strict First-In, First-Out order (`received_date ASC, id ASC`). Under FIFO, the 40 kg flour issued in Step 2 comes from opening stock (`₹42/kg` = `₹1,680`), while the new purchase (`60 kg @ ₹45/kg`) remains in closing stock.
2. **Overhead Allocation Rule**: Direct run overheads (labour `₹1,200` + gas/power `₹600`) are absorbed 100% by that production run and divided across **actual good packets produced** (`188`), so yield losses increase actual unit cost (`₹30.90` vs `₹28.85` standard BOM cost).
3. **Cartons & Loose Packets**: 188 good packets packed into 9 full cartons (`9 × 20 = 180`), with 8 loose packets accounted at the packet SKU level.
4. **Finished Goods FEFO**: Seeded opening stock of 50 packets expires earlier (`+30 days`) than newly produced packets (`+45 days`), demonstrating First-Expiry-First-Out batch picking on dispatch.
5. **GST & HSN**: Factory is registered in Tamil Nadu (`33`); `Murukku 200 g` uses HSN `21069099` at `5%` GST per Section 5 instructions.

### Known Gaps
- Tally XML export, NIC e-Invoice/e-Way Bill API integration, Tamil floor UI translation, and salesman GPS check-in (optional Stretch Goals) are omitted to keep the core Order-to-Audit workflow focused and verifiable.
- Monthly pooled fixed overheads (rent/admin salaries across multiple runs) have schema support (`overhead_month` on `ProductionOverhead`), while the UI exposes direct per-run overhead entry.
