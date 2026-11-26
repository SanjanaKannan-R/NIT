from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import record_audit, require_roles
from app.database import get_db
from app.models import Item, Purchase, PurchaseLine, Supplier, User
from app.schemas import PurchaseCreate
from app.services.inventory import receive_stock_batch
from app.utils.money import compute_line_cost_paise, round_half_up_int, to_decimal
from app.utils.numbering import next_document_number
from app.utils.units import convert_to_base_unit

router = APIRouter(prefix="/api/purchases", tags=["purchases"])


def _serialize_purchase(p: Purchase) -> dict:
    return {
        "id": p.id,
        "purchase_number": p.purchase_number,
        "supplier_id": p.supplier_id,
        "supplier_name": p.supplier.name,
        "supplier_invoice_no": p.supplier_invoice_no,
        "purchase_date": p.purchase_date.isoformat(),
        "subtotal_paise": p.subtotal_paise,
        "tax_paise": p.tax_paise,
        "total_paise": p.total_paise,
        "notes": p.notes,
        "lines": [
            {
                "id": ln.id,
                "item_id": ln.item_id,
                "item_name": ln.item.name,
                "qty_input": str(ln.qty_input),
                "unit_input": ln.unit_input,
                "qty_base": str(ln.qty_base),
                "base_unit": ln.item.base_unit,
                "rate_per_base_paise": ln.rate_per_base_paise,
                "gst_rate_bps": ln.gst_rate_bps,
                "line_taxable_paise": ln.line_taxable_paise,
                "line_tax_paise": ln.line_tax_paise,
                "line_total_paise": ln.line_total_paise,
                "batch_number": ln.batch_number,
                "expiry_date": ln.expiry_date.isoformat() if ln.expiry_date else None,
            }
            for ln in p.lines
        ],
    }


@router.get("")
def list_purchases(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    purchases = db.execute(select(Purchase).order_by(Purchase.purchase_date.desc(), Purchase.id.desc())).scalars().all()
    return [_serialize_purchase(p) for p in purchases]


@router.post("", status_code=201)
def create_purchase(
    payload: PurchaseCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production")),
):
    supplier = db.get(Supplier, payload.supplier_id)
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
    if not payload.lines:
        raise HTTPException(status_code=400, detail="Purchase must contain at least one line")

    eff_date = payload.purchase_date or date.today()
    pur_num, _ = next_document_number(db, "PUR", eff_date)

    purchase = Purchase(
        purchase_number=pur_num,
        supplier_id=supplier.id,
        supplier_invoice_no=payload.supplier_invoice_no,
        purchase_date=eff_date,
        subtotal_paise=0,
        tax_paise=0,
        total_paise=0,
        notes=payload.notes,
        created_by=user.id,
    )
    db.add(purchase)
    db.flush()

    subtotal = 0
    total_tax = 0

    for idx, ln in enumerate(payload.lines, start=1):
        item = db.get(Item, ln.item_id)
        if not item:
            raise HTTPException(status_code=404, detail=f"Item {ln.item_id} not found")

        try:
            qty_base = convert_to_base_unit(ln.qty, ln.unit, item.base_unit, item.packets_per_carton)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        line_taxable = compute_line_cost_paise(qty_base, ln.rate_per_base_paise)
        line_tax = round_half_up_int(Decimal(line_taxable) * Decimal(ln.gst_rate_bps) / Decimal("10000"))
        line_total = line_taxable + line_tax

        batch_no = ln.batch_number or f"{pur_num.replace('/', '-')}-{idx}"
        exp = ln.expiry_date
        if exp is None and item.shelf_life_days:
            exp = eff_date + timedelta(days=item.shelf_life_days)

        batch, _ = receive_stock_batch(
            db,
            item=item,
            qty_base=qty_base,
            unit_cost_paise=ln.rate_per_base_paise,
            batch_number=batch_no,
            received_date=eff_date,
            expiry_date=exp,
            movement_type="PURCHASE",
            source_type="PURCHASE",
            source_id=purchase.id,
            source_ref=purchase.purchase_number,
            user=user,
            notes=f"Purchased from {supplier.name} (Inv: {payload.supplier_invoice_no})",
        )

        db.add(
            PurchaseLine(
                purchase_id=purchase.id,
                item_id=item.id,
                qty_input=to_decimal(ln.qty),
                unit_input=ln.unit,
                qty_base=qty_base,
                rate_per_base_paise=ln.rate_per_base_paise,
                gst_rate_bps=ln.gst_rate_bps,
                line_taxable_paise=line_taxable,
                line_tax_paise=line_tax,
                line_total_paise=line_total,
                batch_number=batch_no,
                expiry_date=exp,
                batch_id=batch.id,
            )
        )
        subtotal += line_taxable
        total_tax += line_tax

    purchase.subtotal_paise = subtotal
    purchase.tax_paise = total_tax
    purchase.total_paise = subtotal + total_tax

    record_audit(
        db,
        entity_type="PURCHASE",
        entity_id=purchase.id,
        action="CREATE",
        user=user,
        summary=f"Recorded purchase {purchase.purchase_number} from {supplier.name} (Total ₹{purchase.total_paise / 100:.2f})",
    )
    db.commit()
    db.refresh(purchase)
    return _serialize_purchase(purchase)
