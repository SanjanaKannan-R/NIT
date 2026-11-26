from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import Invoice, SalesOrder, User
from app.schemas import (
    InvoiceCreateIn,
    OrderRejectIn,
    SalesOrderBatchSyncIn,
    SalesOrderCreate,
    SalesOrderUpdateIn,
)
from app.services.sales import (
    approve_sales_order,
    check_order_stock_coverage,
    create_invoice_for_order,
    create_sales_order,
    reject_sales_order,
    update_sales_order,
)
from app.utils.gst import calculate_line_gst
from app.utils.money import to_decimal

router = APIRouter(prefix="/api/orders", tags=["orders"])


def _serialize_order(db: Session, ord_obj: SalesOrder, include_coverage: bool = True) -> dict:
    inv = db.execute(select(Invoice).where(Invoice.order_id == ord_obj.id)).scalar_one_or_none()
    cust = ord_obj.customer

    subtotal_paise = 0
    tax_paise = 0
    lines_out = []
    for ln in ord_obj.lines:
        gst = calculate_line_gst(
            to_decimal(ln.qty_packets),
            ln.unit_price_paise,
            ln.gst_rate_bps,
            cust.state_code,
        )
        subtotal_paise += gst.taxable_value_paise
        tax_paise += gst.cgst_paise + gst.sgst_paise + gst.igst_paise
        lines_out.append(
            {
                "id": ln.id,
                "item_id": ln.item_id,
                "item_name": ln.item.name,
                "sku": ln.item.sku,
                "qty_input": str(ln.qty_input),
                "unit_input": ln.unit_input,
                "qty_packets": str(ln.qty_packets),
                "unit_price_paise": ln.unit_price_paise,
                "gst_rate_bps": ln.gst_rate_bps,
                "taxable_paise": gst.taxable_value_paise,
                "total_paise": gst.total_paise,
            }
        )

    coverage = check_order_stock_coverage(db, ord_obj) if include_coverage else None
    if coverage:
        for line_cov in coverage["lines"]:
            for k in ("ordered_packets", "physical_stock_packets", "committed_other_packets", "available_packets", "shortage_packets"):
                line_cov[k] = str(line_cov[k])

    return {
        "id": ord_obj.id,
        "order_number": ord_obj.order_number,
        "client_order_id": ord_obj.client_order_id,
        "customer_id": ord_obj.customer_id,
        "customer_name": cust.name,
        "customer_type": cust.customer_type,
        "customer_state": f"{cust.state_name} ({cust.state_code})",
        "salesman_id": ord_obj.salesman_id,
        "salesman_name": ord_obj.salesman.full_name,
        "order_date": ord_obj.order_date.isoformat(),
        "status": ord_obj.status,
        "notes": ord_obj.notes,
        "rejection_reason": ord_obj.rejection_reason,
        "created_offline": ord_obj.created_offline,
        "synced_at": ord_obj.synced_at.isoformat() if ord_obj.synced_at else None,
        "created_at": ord_obj.created_at.isoformat(),
        "subtotal_paise": subtotal_paise,
        "tax_paise": tax_paise,
        "estimated_total_paise": subtotal_paise + tax_paise,
        "invoice_id": inv.id if inv else None,
        "invoice_number": inv.invoice_number if inv else None,
        "lines": lines_out,
        "stock_coverage": coverage,
    }


@router.get("")
def list_orders(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin", "owner", "accountant")),
):
    stmt = select(SalesOrder).order_by(SalesOrder.id.desc())
    if user.role == "salesman":
        stmt = stmt.where(SalesOrder.salesman_id == user.id)
    orders = db.execute(stmt).scalars().all()
    include_cov = user.role in ("admin", "owner", "accountant")
    return [_serialize_order(db, o, include_coverage=include_cov) for o in orders]


@router.get("/salesman-summary")
def salesman_customer_sales(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin", "owner")),
):
    stmt = select(SalesOrder).where(SalesOrder.status != "REJECTED")
    if user.role == "salesman":
        stmt = stmt.where(SalesOrder.salesman_id == user.id)
    orders = db.execute(stmt).scalars().all()

    by_customer: dict[int, dict] = {}
    for ord_obj in orders:
        cust = ord_obj.customer
        row = by_customer.setdefault(
            cust.id,
            {
                "customer_id": cust.id,
                "customer_name": cust.name,
                "customer_type": cust.customer_type,
                "state": cust.state_name,
                "order_count": 0,
                "total_packets": 0,
                "total_value_paise": 0,
            },
        )
        row["order_count"] += 1
        for ln in ord_obj.lines:
            gst = calculate_line_gst(
                to_decimal(ln.qty_packets), ln.unit_price_paise, ln.gst_rate_bps, cust.state_code
            )
            row["total_packets"] += int(to_decimal(ln.qty_packets))
            row["total_value_paise"] += gst.total_paise
    return list(by_customer.values())


@router.post("", status_code=201)
def api_create_order(
    payload: SalesOrderCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin")),
):
    try:
        ord_obj, created = create_sales_order(
            db,
            customer_id=payload.customer_id,
            lines=[l.model_dump() for l in payload.lines],
            order_date=payload.order_date,
            notes=payload.notes,
            client_order_id=payload.client_order_id,
            created_offline=payload.created_offline,
            user=user,
        )
        db.commit()
        db.refresh(ord_obj)
        res = _serialize_order(db, ord_obj, include_coverage=(user.role == "admin"))
        res["deduplicated"] = not created
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sync")
def api_sync_offline_orders(
    payload: SalesOrderBatchSyncIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("salesman", "admin")),
):
    results = []
    try:
        for item in payload.orders:
            ord_obj, created = create_sales_order(
                db,
                customer_id=item.customer_id,
                lines=[l.model_dump() for l in item.lines],
                order_date=item.order_date,
                notes=item.notes,
                client_order_id=item.client_order_id,
                created_offline=True,
                user=user,
            )
            results.append(
                {
                    "client_order_id": item.client_order_id,
                    "order_number": ord_obj.order_number,
                    "order_id": ord_obj.id,
                    "created": created,
                }
            )
        db.commit()
        return {"synced_count": len(results), "results": results}
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/{order_id}")
def api_update_order(
    order_id: int,
    payload: SalesOrderUpdateIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        ord_obj = update_sales_order(
            db,
            order_id=order_id,
            lines=[l.model_dump() for l in payload.lines],
            notes=payload.notes,
            user=user,
        )
        db.commit()
        db.refresh(ord_obj)
        return _serialize_order(db, ord_obj, include_coverage=True)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{order_id}/approve")
def api_approve_order(
    order_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        ord_obj = approve_sales_order(db, order_id=order_id, user=user)
        db.commit()
        db.refresh(ord_obj)
        return _serialize_order(db, ord_obj, include_coverage=True)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{order_id}/reject")
def api_reject_order(
    order_id: int,
    payload: OrderRejectIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        ord_obj = reject_sales_order(db, order_id=order_id, reason=payload.reason, user=user)
        db.commit()
        db.refresh(ord_obj)
        return _serialize_order(db, ord_obj, include_coverage=True)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{order_id}/invoice", status_code=201)
def api_invoice_order(
    order_id: int,
    payload: InvoiceCreateIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    try:
        inv = create_invoice_for_order(
            db,
            order_id=order_id,
            invoice_date=payload.invoice_date if payload else None,
            user=user,
        )
        db.commit()
        db.refresh(inv)
        return {
            "invoice_id": inv.id,
            "invoice_number": inv.invoice_number,
            "order_id": inv.order_id,
            "taxable_value_paise": inv.taxable_value_paise,
            "cgst_paise": inv.cgst_paise,
            "sgst_paise": inv.sgst_paise,
            "igst_paise": inv.igst_paise,
            "total_paise": inv.total_paise,
            "is_interstate": inv.is_interstate,
            "status": inv.status,
        }
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
