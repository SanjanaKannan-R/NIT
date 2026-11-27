from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import Item, StockLedgerEntry, User
from app.schemas import StockAdjustmentIn
from app.services.inventory import get_all_item_balances, reconcile_inventory, record_stock_adjustment
from app.services.planning import get_low_stock_alerts

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


@router.get("/balances")
def list_balances(
    category: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    rows = get_all_item_balances(db, category=category)
    return [
        {
            "item_id": r["item"].id,
            "sku": r["item"].sku,
            "name": r["item"].name,
            "category": r["item"].category,
            "base_unit": r["item"].base_unit,
            "balance": str(r["balance"]),
            "reorder_level": str(r["item"].reorder_level),
            "is_low_stock": r["is_low_stock"],
            "stock_value_paise": r["stock_value_paise"],
            "active_batches_count": r["active_batches_count"],
            "earliest_expiry": r["earliest_expiry"].isoformat() if r["earliest_expiry"] else None,
            "batches": [
                {
                    "id": b.id,
                    "batch_number": b.batch_number,
                    "received_date": b.received_date.isoformat(),
                    "expiry_date": b.expiry_date.isoformat() if b.expiry_date else None,
                    "initial_qty": str(b.initial_qty),
                    "remaining_qty": str(b.remaining_qty),
                    "unit_cost_paise": b.unit_cost_paise,
                    "source_ref": b.source_ref,
                }
                for b in r["batches"]
            ],
        }
        for r in rows
    ]


@router.get("/ledger")
def list_ledger(
    item_id: int | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    stmt = select(StockLedgerEntry).order_by(StockLedgerEntry.id.desc()).limit(limit)
    if item_id is not None:
        stmt = stmt.where(StockLedgerEntry.item_id == item_id)
    entries = db.execute(stmt).scalars().all()
    return [
        {
            "id": e.id,
            "created_at": e.created_at.isoformat(),
            "item_id": e.item_id,
            "sku": e.item.sku,
            "item_name": e.item.name,
            "category": e.item.category,
            "base_unit": e.item.base_unit,
            "batch_number": e.batch.batch_number if e.batch else None,
            "movement_type": e.movement_type,
            "qty_delta": str(e.qty_delta),
            "unit_cost_paise": e.unit_cost_paise,
            "total_cost_paise": e.total_cost_paise,
            "source_type": e.source_type,
            "source_id": e.source_id,
            "source_ref": e.source_ref,
            "notes": e.notes,
        }
        for e in entries
    ]


@router.get("/alerts")
def low_stock_alerts(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    alerts = get_low_stock_alerts(db)
    return [
        {
            **a,
            "current_balance": str(a["current_balance"]),
            "reorder_level": str(a["reorder_level"]),
            "shortfall": str(a["shortfall"]),
        }
        for a in alerts
    ]


@router.post("/adjustments", status_code=201)
def api_adjust_stock(
    payload: StockAdjustmentIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    item = db.get(Item, payload.item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    try:
        ledger = record_stock_adjustment(
            db,
            item=item,
            qty_delta=payload.qty_delta,
            reason=payload.reason,
            user=user,
            unit_cost_paise=payload.unit_cost_paise,
        )
        db.commit()
        return {"ledger_id": ledger.id, "item_id": item.id, "qty_delta": str(ledger.qty_delta)}
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/reconcile")
def api_reconcile(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    discrepancies = reconcile_inventory(db)
    return {"reconciled": len(discrepancies) == 0, "discrepancies": discrepancies}
