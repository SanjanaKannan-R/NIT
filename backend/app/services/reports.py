from datetime import date, datetime, time, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    CreditNote,
    Customer,
    Invoice,
    Item,
    Payment,
    ProductionRun,
    Purchase,
    SalesOrder,
    StockLedgerEntry,
)
from app.services.inventory import get_all_item_balances
from app.services.planning import get_low_stock_alerts, get_production_plan_from_pending_orders
from app.utils.money import paise_to_rupees, round_half_up_int, to_decimal


def _date_bounds(start_date: date | None, end_date: date | None) -> tuple[date, date]:
    today = date.today()
    s = start_date or today.replace(day=1)
    e = end_date or today
    return s, e


def get_sales_report(db: Session, start_date: date | None = None, end_date: date | None = None) -> dict:
    s, e = _date_bounds(start_date, end_date)
    invoices = db.execute(
        select(Invoice)
        .where(Invoice.invoice_date >= s, Invoice.invoice_date <= e)
        .order_by(Invoice.invoice_date.asc(), Invoice.id.asc())
    ).scalars().all()

    register = []
    by_customer: dict[int, dict] = {}
    by_product: dict[int, dict] = {}

    total_taxable = 0
    total_tax = 0
    total_invoice_value = 0

    for inv in invoices:
        tax_amt = inv.cgst_paise + inv.sgst_paise + inv.igst_paise
        outstanding = inv.total_paise - inv.paid_paise if inv.status != "CANCELLED" else 0
        register.append(
            {
                "invoice_id": inv.id,
                "invoice_number": inv.invoice_number,
                "invoice_date": inv.invoice_date.isoformat(),
                "customer_id": inv.customer_id,
                "customer_name": inv.customer.name,
                "customer_type": inv.customer.customer_type,
                "customer_gstin": inv.customer.gstin or "Unregistered",
                "place_of_supply": f"{inv.place_of_supply_state} ({inv.place_of_supply_code})",
                "supply_type": "Inter-State (IGST)" if inv.is_interstate else "Intra-State (CGST+SGST)",
                "taxable_paise": inv.taxable_value_paise,
                "cgst_paise": inv.cgst_paise,
                "sgst_paise": inv.sgst_paise,
                "igst_paise": inv.igst_paise,
                "total_paise": inv.total_paise,
                "paid_paise": inv.paid_paise,
                "outstanding_paise": outstanding,
                "status": inv.status,
                "dispatch_status": inv.dispatch_status,
            }
        )

        if inv.status == "CANCELLED":
            continue

        total_taxable += inv.taxable_value_paise
        total_tax += tax_amt
        total_invoice_value += inv.total_paise

        c_entry = by_customer.setdefault(
            inv.customer_id,
            {
                "customer_id": inv.customer_id,
                "customer_name": inv.customer.name,
                "customer_type": inv.customer.customer_type,
                "invoice_count": 0,
                "taxable_paise": 0,
                "tax_paise": 0,
                "total_paise": 0,
                "paid_paise": 0,
                "outstanding_paise": 0,
            },
        )
        c_entry["invoice_count"] += 1
        c_entry["taxable_paise"] += inv.taxable_value_paise
        c_entry["tax_paise"] += tax_amt
        c_entry["total_paise"] += inv.total_paise
        c_entry["paid_paise"] += inv.paid_paise
        c_entry["outstanding_paise"] += inv.total_paise - inv.paid_paise

        for line in inv.lines:
            p_entry = by_product.setdefault(
                line.item_id,
                {
                    "item_id": line.item_id,
                    "sku": line.item.sku,
                    "product_name": line.item.name,
                    "hsn_code": line.hsn_code,
                    "qty_packets": Decimal("0"),
                    "taxable_paise": 0,
                    "tax_paise": 0,
                    "total_paise": 0,
                },
            )
            p_entry["qty_packets"] += to_decimal(line.qty_packets)
            p_entry["taxable_paise"] += line.taxable_value_paise
            p_entry["tax_paise"] += line.cgst_paise + line.sgst_paise + line.igst_paise
            p_entry["total_paise"] += line.total_paise

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "summary": {
            "active_invoices": sum(1 for i in invoices if i.status != "CANCELLED"),
            "cancelled_invoices": sum(1 for i in invoices if i.status == "CANCELLED"),
            "total_taxable_paise": total_taxable,
            "total_tax_paise": total_tax,
            "total_value_paise": total_invoice_value,
        },
        "register": register,
        "by_customer": list(by_customer.values()),
        "by_product": [
            {**v, "qty_packets": str(v["qty_packets"])} for v in by_product.values()
        ],
    }


def get_gst_summary_report(db: Session, start_date: date | None = None, end_date: date | None = None) -> dict:
    """Outward supply summary shaped to map directly to GSTR-1 and GSTR-3B."""
    s, e = _date_bounds(start_date, end_date)
    invoices = db.execute(
        select(Invoice)
        .where(Invoice.invoice_date >= s, Invoice.invoice_date <= e)
        .order_by(Invoice.invoice_date.asc(), Invoice.id.asc())
    ).scalars().all()
    credit_notes = db.execute(
        select(CreditNote).where(CreditNote.credit_date >= s, CreditNote.credit_date <= e)
    ).scalars().all()

    b2b = []
    b2c = []
    hsn_map: dict[tuple[str, int], dict] = {}

    gstr3b_taxable = 0
    gstr3b_cgst = 0
    gstr3b_sgst = 0
    gstr3b_igst = 0

    for inv in invoices:
        if inv.status == "CANCELLED":
            continue
        row = {
            "invoice_number": inv.invoice_number,
            "invoice_date": inv.invoice_date.isoformat(),
            "recipient_name": inv.customer.name,
            "recipient_gstin": inv.customer.gstin,
            "place_of_supply": f"{inv.place_of_supply_code}-{inv.place_of_supply_state}",
            "taxable_paise": inv.taxable_value_paise,
            "cgst_paise": inv.cgst_paise,
            "sgst_paise": inv.sgst_paise,
            "igst_paise": inv.igst_paise,
            "total_paise": inv.total_paise,
        }
        if inv.customer.gstin:
            b2b.append(row)
        else:
            b2c.append(row)

        gstr3b_taxable += inv.taxable_value_paise
        gstr3b_cgst += inv.cgst_paise
        gstr3b_sgst += inv.sgst_paise
        gstr3b_igst += inv.igst_paise

        for ln in inv.lines:
            key = (ln.hsn_code, ln.gst_rate_bps)
            h_row = hsn_map.setdefault(
                key,
                {
                    "hsn_code": ln.hsn_code,
                    "description": ln.item.name,
                    "uqc": "PAC",
                    "gst_rate_pct": f"{ln.gst_rate_bps / 100:.2f}",
                    "total_qty": Decimal("0"),
                    "taxable_paise": 0,
                    "cgst_paise": 0,
                    "sgst_paise": 0,
                    "igst_paise": 0,
                    "total_paise": 0,
                },
            )
            h_row["total_qty"] += to_decimal(ln.qty_packets)
            h_row["taxable_paise"] += ln.taxable_value_paise
            h_row["cgst_paise"] += ln.cgst_paise
            h_row["sgst_paise"] += ln.sgst_paise
            h_row["igst_paise"] += ln.igst_paise
            h_row["total_paise"] += ln.total_paise

    cn_rows = [
        {
            "credit_note_number": cn.credit_note_number,
            "credit_date": cn.credit_date.isoformat(),
            "original_invoice_number": cn.invoice.invoice_number,
            "reason": cn.reason,
            "taxable_paise": cn.taxable_value_paise,
            "cgst_paise": cn.cgst_paise,
            "sgst_paise": cn.sgst_paise,
            "igst_paise": cn.igst_paise,
            "total_paise": cn.total_paise,
        }
        for cn in credit_notes
    ]

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "supplier_gstin": settings.factory_gstin,
        "supplier_state": f"{settings.factory_state_code}-{settings.factory_state_name}",
        "gstr1": {
            "b2b_registered": b2b,
            "b2c_unregistered": b2c,
            "credit_notes": cn_rows,
            "hsn_summary": [{**v, "total_qty": str(v["total_qty"])} for v in hsn_map.values()],
        },
        "gstr3b_table_3_1_a": {
            "description": "Outward taxable supplies (other than zero rated, nil rated and exempted)",
            "taxable_value_paise": gstr3b_taxable,
            "igst_paise": gstr3b_igst,
            "cgst_paise": gstr3b_cgst,
            "sgst_paise": gstr3b_sgst,
            "total_tax_paise": gstr3b_igst + gstr3b_cgst + gstr3b_sgst,
        },
    }


def get_purchase_report(db: Session, start_date: date | None = None, end_date: date | None = None) -> dict:
    s, e = _date_bounds(start_date, end_date)
    purchases = db.execute(
        select(Purchase)
        .where(Purchase.purchase_date >= s, Purchase.purchase_date <= e)
        .order_by(Purchase.purchase_date.asc(), Purchase.id.asc())
    ).scalars().all()

    rows = []
    total_subtotal = 0
    total_tax = 0
    total_val = 0

    for p in purchases:
        total_subtotal += p.subtotal_paise
        total_tax += p.tax_paise
        total_val += p.total_paise
        for ln in p.lines:
            rows.append(
                {
                    "purchase_id": p.id,
                    "purchase_number": p.purchase_number,
                    "purchase_date": p.purchase_date.isoformat(),
                    "supplier_name": p.supplier.name,
                    "supplier_gstin": p.supplier.gstin or "Unregistered",
                    "supplier_invoice_no": p.supplier_invoice_no,
                    "item_name": ln.item.name,
                    "category": ln.item.category,
                    "qty_base": str(ln.qty_base),
                    "base_unit": ln.item.base_unit,
                    "rate_per_base_paise": ln.rate_per_base_paise,
                    "taxable_paise": ln.line_taxable_paise,
                    "tax_paise": ln.line_tax_paise,
                    "total_paise": ln.line_total_paise,
                    "batch_number": ln.batch_number,
                }
            )

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "summary": {
            "purchase_count": len(purchases),
            "subtotal_paise": total_subtotal,
            "tax_paise": total_tax,
            "total_paise": total_val,
        },
        "register": rows,
    }


def get_stock_report(db: Session, start_date: date | None = None, end_date: date | None = None) -> dict:
    s, e = _date_bounds(start_date, end_date)
    start_dt = datetime.combine(s, time.min, tzinfo=timezone.utc)
    end_dt = datetime.combine(e, time.max, tzinfo=timezone.utc)

    items = db.execute(select(Item).where(Item.is_active.is_(True)).order_by(Item.category, Item.name)).scalars().all()
    entries = db.execute(
        select(StockLedgerEntry)
        .where(StockLedgerEntry.created_at <= end_dt)
        .order_by(StockLedgerEntry.created_at.asc(), StockLedgerEntry.id.asc())
    ).scalars().all()

    summary_rows = []
    for item in items:
        opening = Decimal("0")
        receipts = Decimal("0")
        issues = Decimal("0")
        adjustments = Decimal("0")

        for ent in entries:
            if ent.item_id != item.id:
                continue
            ent_dt = ent.created_at if ent.created_at.tzinfo else ent.created_at.replace(tzinfo=timezone.utc)
            q = to_decimal(ent.qty_delta)
            if ent_dt < start_dt or ent.movement_type == "OPENING":
                opening += q
            elif ent.movement_type in ("PURCHASE", "PRODUCTION_OUTPUT", "SALES_RETURN"):
                receipts += q
            elif ent.movement_type in ("PRODUCTION_ISSUE", "PRODUCTION_WASTAGE", "DISPATCH"):
                issues += abs(q)
            elif ent.movement_type == "ADJUSTMENT":
                adjustments += q

        closing = opening + receipts - issues + adjustments
        summary_rows.append(
            {
                "item_id": item.id,
                "sku": item.sku,
                "name": item.name,
                "category": item.category,
                "base_unit": item.base_unit,
                "opening_balance": str(opening),
                "receipts": str(receipts),
                "issues_or_sales": str(issues),
                "adjustments": str(adjustments),
                "closing_balance": str(closing),
                "reorder_level": str(item.reorder_level),
                "is_low_stock": item.reorder_level > 0 and closing <= to_decimal(item.reorder_level),
            }
        )

    ledger_rows = []
    for ent in entries:
        ent_dt = ent.created_at if ent.created_at.tzinfo else ent.created_at.replace(tzinfo=timezone.utc)
        if ent_dt >= start_dt and ent_dt <= end_dt:
            ledger_rows.append(
                {
                    "id": ent.id,
                    "created_at": ent_dt.isoformat(),
                    "item_id": ent.item_id,
                    "sku": ent.item.sku,
                    "item_name": ent.item.name,
                    "category": ent.item.category,
                    "base_unit": ent.item.base_unit,
                    "batch_number": ent.batch.batch_number if ent.batch else None,
                    "movement_type": ent.movement_type,
                    "qty_delta": str(ent.qty_delta),
                    "unit_cost_paise": ent.unit_cost_paise,
                    "total_cost_paise": ent.total_cost_paise,
                    "source_type": ent.source_type,
                    "source_ref": ent.source_ref,
                    "notes": ent.notes,
                }
            )

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "summary": summary_rows,
        "ledger": list(reversed(ledger_rows)),
    }


def get_production_report(db: Session, start_date: date | None = None, end_date: date | None = None) -> dict:
    s, e = _date_bounds(start_date, end_date)
    runs = db.execute(
        select(ProductionRun)
        .where(ProductionRun.run_date >= s, ProductionRun.run_date <= e)
        .order_by(ProductionRun.run_date.asc(), ProductionRun.id.asc())
    ).scalars().all()

    rows = []
    for r in runs:
        selling_price = r.finished_item.selling_price_paise or 0
        margin_paise = selling_price - r.cost_per_packet_paise if r.cost_per_packet_paise > 0 else 0
        margin_pct = (
            round(float(Decimal(margin_paise) * Decimal("100") / Decimal(selling_price)), 2)
            if selling_price > 0 and r.cost_per_packet_paise > 0
            else 0.0
        )
        rows.append(
            {
                "run_id": r.id,
                "run_number": r.run_number,
                "run_date": r.run_date.isoformat(),
                "product_name": r.finished_item.name,
                "bom_name": r.bom.name,
                "status": r.status,
                "batches": str(r.batches),
                "expected_output_packets": str(r.expected_output_packets),
                "actual_good_packets": str(r.actual_good_packets) if r.actual_good_packets is not None else None,
                "damaged_pouches": str(r.damaged_pouches),
                "cartons_used": str(r.cartons_used),
                "scrap_kg": str(r.scrap_kg),
                "yield_variance_pct": str(r.yield_variance_pct) if r.yield_variance_pct is not None else None,
                "yield_variance_flagged": r.yield_variance_flagged,
                "material_cost_paise": r.material_cost_paise,
                "packaging_cost_paise": r.packaging_cost_paise,
                "overhead_cost_paise": r.overhead_cost_paise,
                "total_cost_paise": r.total_cost_paise,
                "cost_per_packet_paise": r.cost_per_packet_paise,
                "standard_cost_per_packet_paise": r.standard_cost_per_packet_paise,
                "selling_price_paise": selling_price,
                "margin_per_packet_paise": margin_paise,
                "margin_pct": margin_pct,
                "materials": [
                    {
                        "item_name": m.item.name,
                        "role": m.role,
                        "unit": m.item.base_unit,
                        "planned_qty": str(m.planned_qty_base),
                        "actual_qty": str(m.actual_qty_base),
                        "wastage_qty": str(m.wastage_qty_base),
                        "variance_pct": str(m.variance_pct),
                        "variance_flagged": m.variance_flagged,
                        "fifo_cost_paise": m.fifo_cost_paise,
                    }
                    for m in r.materials
                ],
            }
        )

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "runs": rows,
    }


def get_payments_and_receivables_report(
    db: Session, start_date: date | None = None, end_date: date | None = None
) -> dict:
    s, e = _date_bounds(start_date, end_date)
    payments = db.execute(
        select(Payment)
        .where(Payment.payment_date >= s, Payment.payment_date <= e)
        .order_by(Payment.payment_date.asc(), Payment.id.asc())
    ).scalars().all()

    collections = [
        {
            "payment_id": p.id,
            "payment_number": p.payment_number,
            "payment_date": p.payment_date.isoformat(),
            "customer_name": p.customer.name,
            "invoice_number": p.invoice.invoice_number,
            "amount_paise": p.amount_paise,
            "mode": p.mode,
            "reference_no": p.reference_no or "-",
        }
        for p in payments
    ]

    # Open receivables across all unpaid non-cancelled invoices as of today
    today = date.today()
    open_invoices = db.execute(
        select(Invoice).where(Invoice.status.in_(["POSTED", "PARTIALLY_PAID"]))
    ).scalars().all()

    customer_ageing: dict[int, dict] = {}
    for inv in open_invoices:
        outstanding = inv.total_paise - inv.paid_paise
        if outstanding <= 0:
            continue
        age_days = max(0, (today - inv.invoice_date).days)
        c_row = customer_ageing.setdefault(
            inv.customer_id,
            {
                "customer_id": inv.customer_id,
                "customer_name": inv.customer.name,
                "customer_type": inv.customer.customer_type,
                "total_invoiced_paise": 0,
                "total_paid_paise": 0,
                "total_outstanding_paise": 0,
                "bucket_0_30_paise": 0,
                "bucket_31_60_paise": 0,
                "bucket_61_90_paise": 0,
                "bucket_90_plus_paise": 0,
                "open_invoices_count": 0,
            },
        )
        c_row["total_invoiced_paise"] += inv.total_paise
        c_row["total_paid_paise"] += inv.paid_paise
        c_row["total_outstanding_paise"] += outstanding
        c_row["open_invoices_count"] += 1

        if age_days <= 30:
            c_row["bucket_0_30_paise"] += outstanding
        elif age_days <= 60:
            c_row["bucket_31_60_paise"] += outstanding
        elif age_days <= 90:
            c_row["bucket_61_90_paise"] += outstanding
        else:
            c_row["bucket_90_plus_paise"] += outstanding

    return {
        "start_date": s.isoformat(),
        "end_date": e.isoformat(),
        "total_collected_paise": sum(p.amount_paise for p in payments),
        "total_outstanding_paise": sum(v["total_outstanding_paise"] for v in customer_ageing.values()),
        "collections": collections,
        "receivables_ageing": list(customer_ageing.values()),
    }


def get_owner_dashboard(db: Session) -> dict:
    today = date.today()
    month_start = today.replace(day=1)

    today_orders = db.execute(select(SalesOrder).where(SalesOrder.order_date == today)).scalars().all()
    pending_orders = db.execute(select(SalesOrder).where(SalesOrder.status == "SUBMITTED")).scalars().all()

    balances = get_all_item_balances(db)
    low_stock_alerts = get_low_stock_alerts(db)
    prod_plan = get_production_plan_from_pending_orders(db)

    completed_runs = db.execute(
        select(ProductionRun)
        .where(ProductionRun.status == "COMPLETED")
        .order_by(ProductionRun.id.desc())
    ).scalars().all()

    variance_alerts = []
    cost_summary = []
    seen_products = set()

    for r in completed_runs:
        if r.yield_variance_flagged:
            variance_alerts.append(
                {
                    "run_id": r.id,
                    "run_number": r.run_number,
                    "run_date": r.run_date.isoformat(),
                    "product_name": r.finished_item.name,
                    "type": "YIELD_VARIANCE",
                    "item_name": r.finished_item.name,
                    "variance_pct": str(r.yield_variance_pct),
                    "detail": f"Yield {r.actual_good_packets} vs {r.expected_output_packets} expected packets",
                }
            )
        for m in r.materials:
            if m.variance_flagged:
                variance_alerts.append(
                    {
                        "run_id": r.id,
                        "run_number": r.run_number,
                        "run_date": r.run_date.isoformat(),
                        "product_name": r.finished_item.name,
                        "type": "CONSUMPTION_VARIANCE",
                        "item_name": m.item.name,
                        "variance_pct": str(m.variance_pct),
                        "detail": f"{m.actual_qty_base} vs {m.planned_qty_base} {m.item.base_unit} planned",
                    }
                )
        if r.finished_item_id not in seen_products:
            seen_products.add(r.finished_item_id)
            sell = r.finished_item.selling_price_paise or 0
            margin = sell - r.cost_per_packet_paise
            margin_pct = round(float(Decimal(margin) * Decimal("100") / Decimal(sell)), 2) if sell > 0 else 0.0
            cost_summary.append(
                {
                    "product_id": r.finished_item_id,
                    "product_name": r.finished_item.name,
                    "latest_run": r.run_number,
                    "cost_per_packet_paise": r.cost_per_packet_paise,
                    "standard_cost_per_packet_paise": r.standard_cost_per_packet_paise,
                    "selling_price_paise": sell,
                    "margin_per_packet_paise": margin,
                    "margin_pct": margin_pct,
                }
            )

    receivables = get_payments_and_receivables_report(db, month_start, today)
    sales_mtd = get_sales_report(db, month_start, today)

    return {
        "as_of": today.isoformat(),
        "today_orders_count": len(today_orders),
        "pending_approval_count": len(pending_orders),
        "mtd_sales_paise": sales_mtd["summary"]["total_value_paise"],
        "mtd_collections_paise": receivables["total_collected_paise"],
        "total_outstanding_paise": receivables["total_outstanding_paise"],
        "stock_snapshot": [
            {
                "item_id": b["item"].id,
                "name": b["item"].name,
                "category": b["item"].category,
                "balance": str(b["balance"]),
                "base_unit": b["item"].base_unit,
                "stock_value_paise": b["stock_value_paise"],
                "is_low_stock": b["is_low_stock"],
            }
            for b in balances
        ],
        "low_stock_alerts": low_stock_alerts,
        "variance_alerts": variance_alerts,
        "cost_per_packet_summary": cost_summary,
        "receivables_ageing": receivables["receivables_ageing"],
        "production_plan": [
            {
                "finished_item_name": p["finished_item_name"],
                "available_stock_packets": str(p["available_stock_packets"]),
                "pending_order_demand_packets": str(p["pending_order_demand_packets"]),
                "net_deficit_packets": str(p["net_deficit_packets"]),
                "recommended_batches": p["recommended_batches"],
            }
            for p in prod_plan
        ],
    }
