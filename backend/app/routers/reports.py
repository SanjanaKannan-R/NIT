from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import User
from app.services.exports import export_table_csv, export_table_pdf, export_table_xlsx
from app.services.reports import (
    get_gst_summary_report,
    get_owner_dashboard,
    get_payments_and_receivables_report,
    get_production_report,
    get_purchase_report,
    get_sales_report,
    get_stock_report,
)
from app.utils.money import paise_to_rupees

router = APIRouter(prefix="/api/reports", tags=["reports"])


def _fmt_rs(paise: int) -> str:
    return f"{paise_to_rupees(paise):.2f}"


@router.get("/owner-dashboard")
def api_owner_dashboard(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "owner", "accountant")),
):
    return get_owner_dashboard(db)


@router.get("/sales")
def api_sales_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    return get_sales_report(db, start_date, end_date)


@router.get("/gst")
def api_gst_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    return get_gst_summary_report(db, start_date, end_date)


@router.get("/purchases")
def api_purchase_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner", "production")),
):
    return get_purchase_report(db, start_date, end_date)


@router.get("/stock")
def api_stock_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner", "production")),
):
    return get_stock_report(db, start_date, end_date)


@router.get("/production")
def api_production_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner", "production")),
):
    return get_production_report(db, start_date, end_date)


@router.get("/payments")
def api_payments_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    return get_payments_and_receivables_report(db, start_date, end_date)


@router.get("/export/{report_type}")
def api_export_report(
    report_type: str,
    fmt: str = "xlsx",
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    fmt = fmt.lower()
    if fmt not in ("xlsx", "csv", "pdf"):
        raise HTTPException(status_code=400, detail="Unsupported format. Use xlsx, csv, or pdf")

    if report_type == "sales":
        data = get_sales_report(db, start_date, end_date)
        title = "Sales Register"
        headers = ["Invoice No", "Date", "Customer", "Type", "Place of Supply", "Regime", "Taxable (INR)", "CGST", "SGST", "IGST", "Total (INR)", "Paid", "Outstanding", "Status"]
        rows = [
            [
                r["invoice_number"], r["invoice_date"], r["customer_name"], r["customer_type"],
                r["place_of_supply"], r["supply_type"], _fmt_rs(r["taxable_paise"]),
                _fmt_rs(r["cgst_paise"]), _fmt_rs(r["sgst_paise"]), _fmt_rs(r["igst_paise"]),
                _fmt_rs(r["total_paise"]), _fmt_rs(r["paid_paise"]), _fmt_rs(r["outstanding_paise"]), r["status"],
            ]
            for r in data["register"]
        ]
    elif report_type == "gst":
        data = get_gst_summary_report(db, start_date, end_date)
        title = "GSTR-1 / GSTR-3B Outward Supplies Summary"
        headers = [
            "Section / HSN",
            "Description / Party",
            "GSTIN / UQC",
            "POS / GST %",
            "Date / Qty",
            "Taxable (INR)",
            "CGST (INR)",
            "SGST (INR)",
            "IGST (INR)",
            "Total (INR)",
        ]
        rows = []
        for b in data["gstr1"]["b2b_registered"]:
            rows.append([
                "GSTR-1 B2B",
                f"{b['invoice_number']} - {b['recipient_name']}",
                b["recipient_gstin"] or "-",
                b["place_of_supply"],
                b["invoice_date"],
                _fmt_rs(b["taxable_paise"]),
                _fmt_rs(b["cgst_paise"]),
                _fmt_rs(b["sgst_paise"]),
                _fmt_rs(b["igst_paise"]),
                _fmt_rs(b["total_paise"]),
            ])
        for b in data["gstr1"]["b2c_unregistered"]:
            rows.append([
                "GSTR-1 B2C",
                f"{b['invoice_number']} - {b['recipient_name']}",
                "Unregistered",
                b["place_of_supply"],
                b["invoice_date"],
                _fmt_rs(b["taxable_paise"]),
                _fmt_rs(b["cgst_paise"]),
                _fmt_rs(b["sgst_paise"]),
                _fmt_rs(b["igst_paise"]),
                _fmt_rs(b["total_paise"]),
            ])
        for cn in data["gstr1"]["credit_notes"]:
            rows.append([
                "GSTR-1 CN",
                f"{cn['credit_note_number']} (Inv {cn['original_invoice_number']})",
                cn["reason"],
                "-",
                cn["credit_date"],
                f"-{_fmt_rs(cn['taxable_paise'])}",
                f"-{_fmt_rs(cn['cgst_paise'])}",
                f"-{_fmt_rs(cn['sgst_paise'])}",
                f"-{_fmt_rs(cn['igst_paise'])}",
                f"-{_fmt_rs(cn['total_paise'])}",
            ])
        for h in data["gstr1"]["hsn_summary"]:
            rows.append([
                f"HSN {h['hsn_code']}",
                h["description"],
                h["uqc"],
                f"{h['gst_rate_pct']}%",
                h["total_qty"],
                _fmt_rs(h["taxable_paise"]),
                _fmt_rs(h["cgst_paise"]),
                _fmt_rs(h["sgst_paise"]),
                _fmt_rs(h["igst_paise"]),
                _fmt_rs(h["total_paise"]),
            ])
        g3 = data["gstr3b_table_3_1_a"]
        rows.append([
            "GSTR-3B 3.1(a)",
            "Total Outward Taxable Supplies",
            "",
            "",
            "",
            _fmt_rs(g3["taxable_value_paise"]),
            _fmt_rs(g3["cgst_paise"]),
            _fmt_rs(g3["sgst_paise"]),
            _fmt_rs(g3["igst_paise"]),
            _fmt_rs(g3["taxable_value_paise"] + g3["total_tax_paise"]),
        ])
    elif report_type == "purchases":
        data = get_purchase_report(db, start_date, end_date)
        title = "Purchase Register"
        headers = ["Purchase No", "Date", "Supplier", "Supplier Inv", "Item", "Qty", "Unit", "Rate (INR)", "Taxable (INR)", "Tax (INR)", "Total (INR)", "Batch"]
        rows = [
            [
                r["purchase_number"], r["purchase_date"], r["supplier_name"], r["supplier_invoice_no"],
                r["item_name"], r["qty_base"], r["base_unit"], _fmt_rs(r["rate_per_base_paise"]),
                _fmt_rs(r["taxable_paise"]), _fmt_rs(r["tax_paise"]), _fmt_rs(r["total_paise"]), r["batch_number"],
            ]
            for r in data["register"]
        ]
    elif report_type == "stock_summary":
        data = get_stock_report(db, start_date, end_date)
        title = "Stock Summary (Opening + Receipts - Issues +/- Adj = Closing)"
        headers = ["SKU", "Item", "Category", "Unit", "Opening", "Receipts", "Issues/Sales", "Adjustments", "Closing", "Reorder Level", "Low Stock"]
        rows = [
            [
                r["sku"], r["name"], r["category"], r["base_unit"], r["opening_balance"],
                r["receipts"], r["issues_or_sales"], r["adjustments"], r["closing_balance"],
                r["reorder_level"], "YES" if r["is_low_stock"] else "NO",
            ]
            for r in data["summary"]
        ]
    elif report_type == "stock_ledger":
        data = get_stock_report(db, start_date, end_date)
        title = "Stock Ledger (Every Movement & Source Document)"
        headers = ["Timestamp", "SKU", "Item", "Movement", "Batch", "Qty Delta", "Unit", "Unit Cost (INR)", "Total Cost (INR)", "Source Doc", "Notes"]
        rows = [
            [
                r["created_at"][:19], r["sku"], r["item_name"], r["movement_type"], r["batch_number"] or "-",
                r["qty_delta"], r["base_unit"], _fmt_rs(r["unit_cost_paise"]), _fmt_rs(r["total_cost_paise"]),
                r["source_ref"], r["notes"] or "",
            ]
            for r in data["ledger"]
        ]
    elif report_type == "production":
        data = get_production_report(db, start_date, end_date)
        title = "Production Variance & Costing Report"
        headers = [
            "Run No", "Date", "Product", "Status", "Batches", "Expected Pkts", "Actual Good Pkts",
            "Damaged Pouches", "Cartons", "Scrap (kg)", "Yield Var %", "Mat+Pkg (INR)", "Overhead (INR)",
            "Total Cost", "Cost/Pkt", "Sell Price", "Margin %", "Materials (Actual/Planned)",
        ]
        rows = [
            [
                r["run_number"], r["run_date"], r["product_name"], r["status"], r["batches"],
                r["expected_output_packets"], r["actual_good_packets"] or "-", r["damaged_pouches"], r["cartons_used"],
                r["scrap_kg"], r["yield_variance_pct"] or "-", _fmt_rs(r["material_cost_paise"] + r["packaging_cost_paise"]),
                _fmt_rs(r["overhead_cost_paise"]), _fmt_rs(r["total_cost_paise"]), _fmt_rs(r["cost_per_packet_paise"]),
                _fmt_rs(r["selling_price_paise"]), f"{r['margin_pct']}%",
                "; ".join(
                    f"{m['item_name']}: {m['actual_qty']}/{m['planned_qty']} {m['unit']} ({m['variance_pct']}%{'!' if m['variance_flagged'] else ''})"
                    for m in r["materials"]
                ),
            ]
            for r in data["runs"]
        ]
    elif report_type == "production_materials":
        data = get_production_report(db, start_date, end_date)
        title = "Production Material Consumption (Planned vs Actual & Wastage)"
        headers = [
            "Run No", "Date", "Product", "Material", "Role", "Unit",
            "Planned Qty", "Actual Qty", "Wastage Qty", "Variance %", "Flagged", "FIFO Cost (INR)",
        ]
        rows = [
            [
                r["run_number"], r["run_date"], r["product_name"], m["item_name"], m["role"], m["unit"],
                m["planned_qty"], m["actual_qty"], m["wastage_qty"], m["variance_pct"],
                "YES" if m["variance_flagged"] else "NO", _fmt_rs(m["fifo_cost_paise"]),
            ]
            for r in data["runs"]
            for m in r["materials"]
        ]
    elif report_type == "payments":
        data = get_payments_and_receivables_report(db, start_date, end_date)
        title = "Receivables & Ageing Report"
        headers = ["Customer", "Type", "Invoiced (INR)", "Paid (INR)", "Outstanding (INR)", "0-30 Days", "31-60 Days", "61-90 Days", "90+ Days", "Open Invoices"]
        rows = [
            [
                r["customer_name"], r["customer_type"], _fmt_rs(r["total_invoiced_paise"]),
                _fmt_rs(r["total_paid_paise"]), _fmt_rs(r["total_outstanding_paise"]),
                _fmt_rs(r["bucket_0_30_paise"]), _fmt_rs(r["bucket_31_60_paise"]),
                _fmt_rs(r["bucket_61_90_paise"]), _fmt_rs(r["bucket_90_plus_paise"]), r["open_invoices_count"],
            ]
            for r in data["receivables_ageing"]
        ]
    elif report_type == "payments_collections":
        data = get_payments_and_receivables_report(db, start_date, end_date)
        title = "Payments & Collections Register"
        headers = ["Payment No", "Date", "Customer", "Invoice No", "Mode", "Reference No", "Amount (INR)"]
        rows = [
            [
                c["payment_number"], c["payment_date"], c["customer_name"], c["invoice_number"],
                c["mode"], c["reference_no"], _fmt_rs(c["amount_paise"]),
            ]
            for c in data["collections"]
        ]
    else:
        raise HTTPException(status_code=404, detail=f"Unknown report_type '{report_type}'")

    period_label = f"Period: {data['start_date']} to {data['end_date']}"
    filename = f"{report_type}_{data['start_date']}_{data['end_date']}.{fmt}"

    if fmt == "csv":
        content = export_table_csv(headers, rows)
        media = "text/csv"
    elif fmt == "xlsx":
        content = export_table_xlsx(report_type, headers, rows)
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        content = export_table_pdf(title, period_label, headers, rows)
        media = "application/pdf"

    return Response(
        content=content,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
