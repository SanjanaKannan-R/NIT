# Technical Design Note — Kaveri Snacks Order-to-Audit ERP

## 1. Architecture & Data Model

The system enforces **single-entry traceability**: every business event writes once at the source and flows deterministically into an append-only **Stock Ledger**, **Batch Store**, **GST Invoices/Receivables**, and **Audit Log**.

- **Monetary Precision**: All currency amounts are stored as **integer paise** (`BigInteger`, `*_paise`), and tax/rate percentages in **basis points** (`*_bps`, e.g., `500` = `5.00%`), eliminating floating-point drift.
- **Quantity Precision**: All physical quantities use `Numeric(18, 6)` mapped to Python `Decimal`.

```mermaid
erDiagram
    USERS ||--o{ SALES_ORDERS : places
    CUSTOMERS ||--o{ SALES_ORDERS : receives
    SALES_ORDERS ||--o{ SALES_ORDER_LINES : contains
    SALES_ORDERS ||--o| INVOICES : converts_to
    INVOICES ||--o{ INVOICE_LINES : contains
    INVOICES ||--o{ DISPATCHES : ships_via
    INVOICES ||--o{ PAYMENTS : collects
    INVOICES ||--o{ CREDIT_NOTES : cancelled_by

    ITEMS ||--o{ BOMS : finished_sku
    BOMS ||--o{ BOM_LINES : requires
    ITEMS ||--o{ STOCK_BATCHES : tracks_lots
    ITEMS ||--o{ STOCK_LEDGER : appends_movements
    STOCK_BATCHES ||--o{ STOCK_LEDGER : lot_trace

    SUPPLIERS ||--o{ PURCHASES : supplies
    PURCHASES ||--o{ PURCHASE_LINES : creates_batches
    BOMS ||--o{ PRODUCTION_RUNS : executes
    PRODUCTION_RUNS ||--o{ PRODUCTION_RUN_MATERIALS : consumes
    PRODUCTION_RUNS ||--o{ PRODUCTION_OVERHEADS : absorbs
```

---

## 2. Ledger-Derived Stock & Unit Conversion

### Stock Integrity Invariant
No item row stores a mutable `stock_on_hand` number. Current stock for any item is always derived from the ledger:

$$\text{Balance}(i) = \sum \text{qty\_delta} \quad \text{across } \texttt{stock\_ledger}$$

Every receipt (`OPENING`, `PURCHASE`, `PRODUCTION_OUTPUT`, `SALES_RETURN`) creates both a `StockBatch` and a positive `StockLedgerEntry`. Every issue (`PRODUCTION_ISSUE`, `PRODUCTION_WASTAGE`, `DISPATCH`) deducts from `StockBatch.remaining_qty` and appends a negative `StockLedgerEntry` linked by `source_type`, `source_id`, and `source_ref`. Reconciliation continuously verifies $\sum \texttt{stock\_ledger.qty\_delta} = \sum \texttt{stock\_batches.remaining\_qty}$.

### Unit Conversion & BOM Consumption
`app/utils/units.py` converts inputs (`kg`/`g`, `litre`/`ml`, `piece`/`packet`/`carton`) via exact `Decimal` ratios into each item's canonical `base_unit` (`kg`, `litre`, `piece`, `packet`).

When a **Production Run** executes for $B$ batches:
1. **Start Run**: Each raw-material `BOMLine` computes $\text{Planned} = \text{qty\_per\_batch} \times B$. Actual issued quantities are converted to `base_unit` and deducted via **FIFO** (`received_date ASC, id ASC`).
2. **Complete Run**: Actual good packets ($Y_{\text{act}}$), damaged pouches ($W$), and cartons used are recorded. Packaging is deducted (`PRODUCTION_ISSUE` for good packets/cartons + `PRODUCTION_WASTAGE` for damaged pouches), and $+Y_{\text{act}}$ packets enter finished goods (`PRODUCTION_OUTPUT`) with a batch expiry date.
3. **Variance Check**: For both yield and each BOM material:
   $$\text{Variance \%} = \frac{\text{Actual} - \text{Planned}}{\text{Planned}} \times 100$$
   Any item where $|\text{Variance \%}| > 3.00\%$ (configurable per BOM via `variance_tolerance_bps`) is automatically flagged on Floor, Owner, and Production reports.

---

## 3. Costing & Valuation Method

### Valuation: FIFO (First-In, First-Out)
We chose **FIFO** because packaged food manufacturing tracks physical lot age and expiry; FIFO aligns accounting cost flow with physical inventory rotation (while finished-goods dispatch uses **FEFO** — First-Expiry-First-Out — to minimize shelf-life spoilage).

- In the Section 5 benchmark, Flour has opening stock `100 kg @ ₹42/kg` followed by a new purchase `60 kg @ ₹45/kg`. Issuing `40 kg` consumes strictly from the `₹42/kg` opening lot (`₹1,680.00`), leaving `60 kg @ ₹42` and `60 kg @ ₹45` in closing stock (`120 kg`).
- Cooking oil (`10.5 L @ ₹140 = ₹1,470`) + Spice mix (`1.2 kg @ ₹200 = ₹240`) + Flour (`₹1,680`) = **`₹3,390.00`** raw material cost.
- Packaging (`188 + 6 = 194` pouches `@ ₹2.50 = ₹485` + `9` cartons `@ ₹15 = ₹135`) = **`₹620.00`**.

### Overhead Allocation & Cost per Packet
Direct floor overheads recorded on a run (Labour `₹1,200` + Gas/Power `₹600` = **`₹1,800.00`**) are allocated 100% to that run and spread across **actual good saleable packets produced** (`188`), so yield loss and damaged packaging are reflected in true unit cost:

$$\text{Cost per Packet} = \frac{₹3,390 + ₹620 + ₹1,800}{188} = \frac{₹5,810}{188} = ₹30.9043 \approx ₹30.90$$

Against a `₹50.00` pre-tax selling price, the run yields a **`₹19.10` (`38.20%`) gross margin per packet**, compared against a theoretical zero-wastage standard BOM cost of **`₹28.85` / packet** (`₹5,770 / 200`).

---

## 4. GST Compliance & Audit Trail

- **Place of Supply**: Factory state is Tamil Nadu (`33`). Intra-state orders (`33 → 33`) split 5% GST into `2.5% CGST + 2.5% SGST`; inter-state orders (`33 → 29`) apply `5% IGST`.
- **Immutability**: Posted invoices (`INV/2026-27/...`) are never deleted; cancellations generate sequential Credit Notes (`CN/2026-27/...`) with optional sales-return restocking. All edits, approvals, adjustments, and overhead changes are captured in `audit_logs` with user, role, timestamp, and before/after JSON snapshots.
