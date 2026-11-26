from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.config import settings
from app.database import get_db
from app.models import Invoice, Payment, SalesOrder, User
from app.schemas import CreditNoteCreateIn, DispatchCreateIn, PaymentCreateIn
from app.services.exports import generate_invoice_pdf
from app.services.sales import (
    cancel_invoice_with_credit_note,
    dispatch_invoice,
    record_payment,
)
from app.utils.money import to_decimal

router = APIRouter(prefix="/api/invoices", tags=["invoices"])


def _serialize_invoice(inv: Invoice) -> dict:
    outstanding = inv.total_paise - inv.paid_paise if inv.status != "CANCELLED" else 0
    return {
        "id": inv.id,
        "invoice_number": inv.invoice_number,
        "financial_year": inv.financial_year,
        "order_id": inv.order_id,
        "order_number": inv.order.order_number,
        "customer_id": inv.customer_id,
        "customer_name": inv.customer.name,
        "customer_phone": inv.customer.phone,
        "customer_email": inv.customer.email,
        "customer_gstin": inv.customer.gstin,
        "invoice_date": inv.invoice_date.isoformat(),
        "due_date": inv.due_date.isoformat(),
        "place_of_supply": f"{inv.place_of_supply_state} ({inv.place_of_supply_code})",
        "is_interstate": inv.is_interstate,
        "supplier_gstin": settings.factory_gstin,
        "taxable_value_paise": inv.taxable_value_paise,
        "cgst_paise": inv.cgst_paise,
        "sgst_paise": inv.sgst_paise,
        "igst_paise": inv.igst_paise,
        "total_paise": inv.total_paise,
        "paid_paise": inv.paid_paise,
        "outstanding_paise": outstanding,
        "status": inv.status,
        "dispatch_status": inv.dispatch_status,
        "lines": [
            {
                "id": ln.id,
                "item_id": ln.item_id,
                "item_name": ln.item.name,
                "hsn_code": ln.hsn_code,
                "qty_packets": str(ln.qty_packets),
                "dispatched_qty_packets": str(ln.dispatched_qty_packets),
                "unit_price_paise": ln.unit_price_paise,
                "taxable_value_paise": ln.taxable_value_paise,
                "gst_rate_bps": ln.gst_rate_bps,
                "cgst_paise": ln.cgst_paise,
                "sgst_paise": ln.sgst_paise,
                "igst_paise": ln.igst_paise,
                "total_paise": ln.total_paise,
            }
            for ln in inv.lines
        ],
        "dispatches": [
            {
                "id": d.id,
                "dispatch_number": d.dispatch_number,
                "dispatch_date": d.dispatch_date.isoformat(),
                "vehicle_or_courier": d.vehicle_or_courier,
                "batches": [
                    {
                        "batch_number": dl.batch.batch_number,
                        "expiry_date": dl.batch.expiry_date.isoformat() if dl.batch.expiry_date else None,
                        "qty_packets": str(dl.qty_packets),
                    }
                    for dl in d.lines
                ],
            }
            for d in inv.dispatches
        ],
        "credit_notes": [
            {
                "id": cn.id,
                "credit_note_number": cn.credit_note_number,
                "credit_date": cn.credit_date.isoformat(),
                "reason": cn.reason,
                "total_paise": cn.total_paise,
            }
            for cn in inv.credit_notes
        ],
        "payments": [
            {
                "id": p.id,
                "payment_number": p.payment_number,
                "payment_date": p.payment_date.isoformat(),
                "amount_paise": p.amount_paise,
                "mode": p.mode,
                "reference_no": p.reference_no,
            }
            for p in inv.payments
        ],
    }


@router.get("")
def list_invoices(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin", "accountant", "owner")),
):
    stmt = select(Invoice).order_by(Invoice.id.desc())
    if user.role == "salesman":
        stmt = stmt.join(SalesOrder, Invoice.order_id == SalesOrder.id).where(SalesOrder.salesman_id == user.id)
    invoices = db.execute(stmt).scalars().all()
    return [_serialize_invoice(inv) for inv in invoices]


@router.get("/{invoice_id}/pdf")
def download_invoice_pdf(
    invoice_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin", "accountant", "owner")),
):
    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if user.role == "salesman" and inv.order.salesman_id != user.id:
        raise HTTPException(status_code=403, detail="Cannot access another salesman's invoice")

    pdf_bytes = generate_invoice_pdf(inv)
    safe_name = inv.invoice_number.replace("/", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'},
    )


@router.post("/{invoice_id}/dispatch", status_code=201)
def api_dispatch_invoice(
    invoice_id: int,
    payload: DispatchCreateIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        line_map = None
        if payload and payload.lines:
            line_map = {ln.invoice_line_id: to_decimal(ln.qty_packets) for ln in payload.lines}
        dsp = dispatch_invoice(
            db,
            invoice_id=invoice_id,
            line_quantities=line_map,
            dispatch_date=payload.dispatch_date if payload else None,
            vehicle_or_courier=payload.vehicle_or_courier if payload else None,
            notes=payload.notes if payload else None,
            user=user,
        )
        db.commit()
        inv = db.get(Invoice, invoice_id)
        return _serialize_invoice(inv)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{invoice_id}/cancel")
def api_cancel_invoice(
    invoice_id: int,
    payload: CreditNoteCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        cn = cancel_invoice_with_credit_note(
            db,
            invoice_id=invoice_id,
            reason=payload.reason,
            restock_returned=payload.restock_returned,
            credit_date=payload.credit_date,
            user=user,
        )
        db.commit()
        inv = db.get(Invoice, invoice_id)
        return {
            "credit_note_number": cn.credit_note_number,
            "invoice": _serialize_invoice(inv),
        }
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/payments/list")
def list_payments(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    payments = db.execute(select(Payment).order_by(Payment.id.desc())).scalars().all()
    return [
        {
            "id": p.id,
            "payment_number": p.payment_number,
            "payment_date": p.payment_date.isoformat(),
            "customer_id": p.customer_id,
            "customer_name": p.customer.name,
            "invoice_id": p.invoice_id,
            "invoice_number": p.invoice.invoice_number,
            "amount_paise": p.amount_paise,
            "mode": p.mode,
            "reference_no": p.reference_no,
            "notes": p.notes,
        }
        for p in payments
    ]


@router.post("/payments", status_code=201)
def api_record_payment(
    payload: PaymentCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        pay = record_payment(
            db,
            invoice_id=payload.invoice_id,
            amount_paise=payload.amount_paise,
            payment_date=payload.payment_date,
            mode=payload.mode,
            reference_no=payload.reference_no,
            notes=payload.notes,
            user=user,
        )
        db.commit()
        db.refresh(pay)
        return {
            "id": pay.id,
            "payment_number": pay.payment_number,
            "invoice_id": pay.invoice_id,
            "amount_paise": pay.amount_paise,
            "invoice_outstanding_paise": pay.invoice.total_paise - pay.invoice.paid_paise,
        }
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
