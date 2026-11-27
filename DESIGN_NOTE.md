# Technical Design Note — Kaveri Snacks Order-to-Audit ERP

**Architecture Goal:** Single-entry traceability across two linked operational loops (**Sales** and **Production**) converging on an append-only **Stock Ledger**, **Batch Store**, and **Audit Log**.

- **Precision Rules:** Money is stored as **integer paise** (`BigInteger`, `*_paise`), tax/tolerance percentages as **basis points** (`*_bps`, e.g., `500` = `5.00%`), and physical quantities as `Numeric(18, 6)` mapped to Python `Decimal` with commercial `ROUND_HALF_UP` rounding (`app/utils/money.py`).
- **FY Document Sequencing & Immutability:** `DOCUMENT_SEQUENCES` assigns collision-safe FY numbers (`ORD/2026-27/0001`, `INV/...`, `PRD/...`, `DSP/...`, `PAY/...`, `CN/...`). Posted invoices cannot be deleted—cancellations issue sequential `CREDIT_NOTES` with optional stock return. Edits, approvals, adjustments, and overheads write before/after JSON snapshots to `AUDIT_LOGS`.

---

## 1. Data Model & ER Diagram

```mermaid
erDiagram
    USERS ||--o{ SALES_ORDERS : places
    CUSTOMERS ||--o{ SALES_ORDERS : orders
    CUSTOMERS ||--o{ CUSTOMER_PRICES : special_rates
    ITEMS ||--o{ CUSTOMER_PRICES : sku_rate
    SALES_ORDERS ||--o{ SALES_ORDER_LINES : lines
    SALES_ORDERS ||--o| INVOICES : bills_to
    INVOICES ||--o{ INVOICE_LINES : lines
    INVOICES ||--o{ DISPATCHES : ships
    DISPATCHES ||--o{ DISPATCH_LINES : picks_batch
    INVOICES ||--o{ PAYMENTS : collects
    INVOICES ||--o{ CREDIT_NOTES : reverses

    ITEMS ||--o{ BOMS : finished_sku
    BOMS ||--o{ BOM_LINES : recipe_items
    SUPPLIERS ||--o{ PURCHASES : supplies
    PURCHASES ||--o{ PURCHASE_LINES : creates_lots
    BOMS ||--o{ PRODUCTION_RUNS : executes
    PRODUCTION_RUNS ||--o{ PRODUCTION_RUN_MATERIALS : variance_log
    PRODUCTION_RUNS ||--o{ PRODUCTION_OVERHEADS : absorbs_cost

    ITEMS ||--o{ STOCK_BATCHES : tracks_lots
    ITEMS ||--o{ STOCK_LEDGER : appends_deltas
    STOCK_BATCHES ||--o{ STOCK_LEDGER : lot_trace
    STOCK_BATCHES ||--o{ DISPATCH_LINES : fefo_allocation
```

*(Governance & auth tables omitted from diagram for clarity: `DOCUMENT_SEQUENCES`, `AUDIT_LOGS`, `REVOKED_TOKENS`.)*

---

## 2. Ledger-Derived Stock, Coverage & BOM Consumption

### Stock Integrity Invariant (`app/services/inventory.py`)
No `Item` row stores a mutable `stock_on_hand` column. Current stock is always derived dynamically from movements:

```text
Balance(item) = SUM(stock_ledger.qty_delta)
Reconciliation: SUM(stock_ledger.qty_delta) == SUM(stock_batches.remaining_qty)
```

- **Receipts** (`OPENING`, `PURCHASE`, `PRODUCTION_OUTPUT`, `SALES_RETURN`) insert a `StockBatch` and append a positive `StockLedgerEntry`.
- **Issues** (`PRODUCTION_ISSUE`, `PRODUCTION_WASTAGE`, `DISPATCH`) deduct `StockBatch.remaining_qty` and append a negative `StockLedgerEntry` linked by `(source_type, source_id, source_ref)`.
- `/api/inventory/reconcile` verifies the ledger-vs-batch invariant across every active item.

### Stock Coverage & Order-Driven Planning (`sales.py`, `planning.py`)
Before approving or invoicing any order, `check_order_stock_coverage` evaluates free sellable stock:

```text
Free Available = Physical Balance − Committed Qty (Approved Orders + Pending Dispatches)
```

Insufficient stock flags the shortage (`32 pkts` for Distributor B) and blocks full approval. `get_production_plan_from_pending_orders` converts open `net_deficit_packets` into recommended batches via `ceil(net_deficit_packets / expected_yield_packets)`.

### Unit Conversion & BOM Run Lifecycle (`app/utils/units.py`, `app/services/production.py`)
`convert_to_base_unit` converts `kg ↔ g`, `litre ↔ ml`, and `carton ↔ packet/piece` (using `Item.packets_per_carton`) in exact `Decimal` into each SKU's canonical `base_unit`.

1. **Start Run (`start_production_run`)**: Computes `Planned = qty_per_batch × batches`, accepts actual issued RM overrides, consumes raw stock in **FIFO**, and records `PRODUCTION_ISSUE`.
2. **Complete Run (`complete_production_run`)**: Issues good packaging (`PRODUCTION_ISSUE` for good pouches/cartons), logs damaged pouches (`PRODUCTION_WASTAGE`), and receives `actual_good_packets` into an expiry-dated finished batch (`PRODUCTION_OUTPUT`).
3. **Variance Check (`_compute_variance`)**: Flags yield or material variance whenever magnitude exceeds tolerance:
   ```text
   Variance (%) = ((Actual − Planned) / Planned) × 100
   Flagged      = |Variance (%)| > (variance_tolerance_bps / 100)   [default ±3.00%]
   ```
4. **Multi-Pack Extensibility**: `BOM.recipe_group` groups pack sizes (e.g., `200 g` and `500 g` under `MURUKKU_TRADITIONAL`) sharing one base recipe family.

---

## 3. Costing & Valuation Method

### Inventory Valuation: FIFO (Consumption) + FEFO (Dispatch)
- **FIFO (`received_date ASC, id ASC`)** for raw materials and packaging keeps accounting cost aligned with physical food-lot rotation and purchase prices.
- **FEFO (`expiry_date ASC NULLS LAST, received_date ASC, id ASC`)** on finished-goods dispatch prioritizes older expiring stock first (in Section 5, `50` opening packets expiring in 30 days dispatch before `100` fresh batch packets expiring in 45 days).

### Overhead Allocation & Unit Cost (`_recalculate_run_costs`)
Direct floor overheads (`LABOUR`, `GAS_POWER`, `OTHER`) allocate **100% directly to the production run** (`DIRECT_PER_RUN`) and divide across **actual good saleable packets produced** (so yield loss and pouch damage increase actual unit cost).

**Section 5 Worked Calculation (`PRD/2026-27/0001`):**
- **Raw Materials (FIFO):** `40 kg` opening Flour `@ ₹42` (`₹1,680`) + `10.5 L` Oil `@ ₹140` (`₹1,470`) + `1.2 kg` Spice `@ ₹200` (`₹240`) = **`₹3,390.00`** *(new purchase `60 kg @ ₹45` stays intact in closing stock)*.
- **Packaging (FIFO):** `194` Pouches (`188 good + 6 damaged`) `@ ₹2.50` (`₹485`) + `9` Cartons `@ ₹15` (`₹135`) = **`₹620.00`**.
- **Direct Overheads:** Labour `₹1,200` + Gas/Power `₹600` = **`₹1,800.00`**.

```text
Actual Cost / Packet = (₹3,390 + ₹620 + ₹1,800) / 188 = ₹5,810 / 188 = ₹30.90
Gross Margin         = ₹50.00 − ₹30.90 = ₹19.10 / packet (38.20%)
```

Compared against zero-wastage standard BOM cost (`(₹3,970 + ₹1,800) / 200 = ₹28.85/pkt`), wastage and `+0.5 L` excess oil add **`+₹2.05/pkt`**.

---

## 4. GST Compliance & Offline Security Boundaries

- **Place of Supply (`app/utils/gst.py`):** Factory registered in Tamil Nadu (`33`). Intra-state (`33 → 33`) splits 5% GST evenly into `2.5% CGST + 2.5% SGST`; inter-state (`33 → 29`) applies `5% IGST`.
- **RBAC, Price Integrity & Offline Sync:** `require_roles` + `RevokedToken` enforce endpoint isolation; salesmen cannot override catalog/customer-specific rates server-side; offline orders sync idempotently via unique `client_order_id`.
