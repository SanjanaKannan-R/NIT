from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit, require_roles
from app.database import get_db
from app.models import BOM, BOMLine, Customer, CustomerPrice, Item, Supplier, User
from app.schemas import BOMCreate, CustomerCreate, CustomerPriceIn, ItemCreate, SupplierCreate
from app.services.inventory import get_item_balance

router = APIRouter(prefix="/api/masters", tags=["masters"])


def _serialize_item(item: Item, balance: str | None = None) -> dict:
    return {
        "id": item.id,
        "sku": item.sku,
        "name": item.name,
        "category": item.category,
        "base_unit": item.base_unit,
        "pack_weight_grams": item.pack_weight_grams,
        "packets_per_carton": item.packets_per_carton,
        "hsn_code": item.hsn_code,
        "gst_rate_bps": item.gst_rate_bps,
        "selling_price_paise": item.selling_price_paise,
        "standard_cost_paise": item.standard_cost_paise,
        "reorder_level": str(item.reorder_level),
        "shelf_life_days": item.shelf_life_days,
        "current_balance": balance,
    }


@router.get("/items")
def list_items(
    category: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Item).where(Item.is_active.is_(True)).order_by(Item.category, Item.name)
    if user.role == "salesman":
        stmt = stmt.where(Item.category == "FINISHED_GOOD")
    elif category:
        stmt = stmt.where(Item.category == category)

    items = db.execute(stmt).scalars().all()
    return [_serialize_item(i, str(get_item_balance(db, i.id))) for i in items]


@router.post("/items", status_code=201)
def create_item(
    payload: ItemCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    existing = db.execute(select(Item).where(Item.sku == payload.sku)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail=f"SKU '{payload.sku}' already exists")
    item = Item(**payload.model_dump())
    db.add(item)
    db.flush()
    record_audit(
        db,
        entity_type="ITEM",
        entity_id=item.id,
        action="CREATE",
        user=user,
        summary=f"Created item {item.sku} ({item.name})",
    )
    db.commit()
    db.refresh(item)
    return _serialize_item(item, "0")


@router.get("/customers")
def list_customers(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Customer).order_by(Customer.name)
    if user.role == "salesman":
        stmt = stmt.where(or_(Customer.assigned_salesman_id == user.id, Customer.assigned_salesman_id.is_(None)))
    customers = db.execute(stmt).scalars().all()
    prices = db.execute(select(CustomerPrice).where(CustomerPrice.is_active.is_(True))).scalars().all()
    price_map: dict[int, list[dict]] = {}
    for cp in prices:
        price_map.setdefault(cp.customer_id, []).append(
            {
                "item_id": cp.item_id,
                "special_price_paise": cp.special_price_paise,
                "min_qty": str(cp.min_qty),
                "scheme_note": cp.scheme_note,
            }
        )

    return [
        {
            "id": c.id,
            "name": c.name,
            "customer_type": c.customer_type,
            "gstin": c.gstin,
            "state_name": c.state_name,
            "state_code": c.state_code,
            "phone": c.phone,
            "email": c.email,
            "address": c.address,
            "assigned_salesman_id": c.assigned_salesman_id,
            "special_prices": price_map.get(c.id, []),
        }
        for c in customers
    ]


@router.post("/customers", status_code=201)
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    existing = db.execute(select(Customer).where(Customer.name == payload.name)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail=f"Customer '{payload.name}' already exists")
    cust = Customer(**payload.model_dump())
    db.add(cust)
    db.flush()
    record_audit(
        db,
        entity_type="CUSTOMER",
        entity_id=cust.id,
        action="CREATE",
        user=user,
        summary=f"Created customer {cust.name} ({cust.state_name})",
    )
    db.commit()
    db.refresh(cust)
    return {
        "id": cust.id,
        "name": cust.name,
        "customer_type": cust.customer_type,
        "gstin": cust.gstin,
        "state_name": cust.state_name,
        "state_code": cust.state_code,
        "phone": cust.phone,
        "email": cust.email,
        "address": cust.address,
    }


@router.get("/suppliers")
def list_suppliers(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    suppliers = db.execute(select(Supplier).order_by(Supplier.name)).scalars().all()
    return [
        {
            "id": s.id,
            "name": s.name,
            "gstin": s.gstin,
            "state_name": s.state_name,
            "state_code": s.state_code,
            "phone": s.phone,
            "address": s.address,
        }
        for s in suppliers
    ]


@router.post("/suppliers", status_code=201)
def create_supplier(
    payload: SupplierCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    existing = db.execute(select(Supplier).where(Supplier.name == payload.name)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail=f"Supplier '{payload.name}' already exists")
    sup = Supplier(**payload.model_dump())
    db.add(sup)
    db.flush()
    record_audit(
        db,
        entity_type="SUPPLIER",
        entity_id=sup.id,
        action="CREATE",
        user=user,
        summary=f"Created supplier {sup.name}",
    )
    db.commit()
    db.refresh(sup)
    return {"id": sup.id, "name": sup.name, "gstin": sup.gstin, "state_name": sup.state_name, "state_code": sup.state_code}


def _serialize_bom(bom: BOM) -> dict:
    return {
        "id": bom.id,
        "code": bom.code,
        "name": bom.name,
        "recipe_group": bom.recipe_group,
        "finished_item_id": bom.finished_item_id,
        "finished_item_name": bom.finished_item.name,
        "expected_yield_packets": str(bom.expected_yield_packets),
        "variance_tolerance_pct": f"{bom.variance_tolerance_bps / 100:.2f}",
        "lines": [
            {
                "id": ln.id,
                "item_id": ln.item_id,
                "item_name": ln.item.name,
                "sku": ln.item.sku,
                "base_unit": ln.item.base_unit,
                "qty_per_batch": str(ln.qty_per_batch),
                "unit": ln.unit,
                "line_type": ln.line_type,
            }
            for ln in bom.lines
        ],
    }


@router.get("/boms")
def list_boms(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    boms = db.execute(select(BOM).where(BOM.is_active.is_(True)).order_by(BOM.name)).scalars().all()
    return [_serialize_bom(b) for b in boms]


@router.post("/boms", status_code=201)
def create_bom(
    payload: BOMCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    existing = db.execute(select(BOM).where(BOM.code == payload.code)).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail=f"BOM code '{payload.code}' already exists")
    bom = BOM(
        code=payload.code,
        name=payload.name,
        recipe_group=payload.recipe_group,
        finished_item_id=payload.finished_item_id,
        expected_yield_packets=payload.expected_yield_packets,
        variance_tolerance_bps=payload.variance_tolerance_bps,
    )
    db.add(bom)
    db.flush()
    for ln in payload.lines:
        db.add(
            BOMLine(
                bom_id=bom.id,
                item_id=ln.item_id,
                qty_per_batch=ln.qty_per_batch,
                unit=ln.unit,
                line_type=ln.line_type,
            )
        )
    db.flush()
    db.refresh(bom)
    record_audit(
        db,
        entity_type="BOM",
        entity_id=bom.id,
        action="CREATE",
        user=user,
        summary=f"Created BOM {bom.code} ({bom.name})",
    )
    db.commit()
    db.refresh(bom)
    return _serialize_bom(bom)


@router.post("/customer-prices", status_code=201)
def upsert_customer_price(
    payload: CustomerPriceIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin")),
):
    cust = db.get(Customer, payload.customer_id)
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")
    item = db.get(Item, payload.item_id)
    if not item or item.category != "FINISHED_GOOD":
        raise HTTPException(status_code=404, detail="Finished good item not found")

    existing = db.execute(
        select(CustomerPrice).where(
            CustomerPrice.customer_id == cust.id,
            CustomerPrice.item_id == item.id,
        )
    ).scalar_one_or_none()

    if existing:
        existing.special_price_paise = payload.special_price_paise
        existing.min_qty = payload.min_qty
        existing.scheme_note = payload.scheme_note
        existing.is_active = True
        cp = existing
    else:
        cp = CustomerPrice(
            customer_id=cust.id,
            item_id=item.id,
            special_price_paise=payload.special_price_paise,
            min_qty=payload.min_qty,
            scheme_note=payload.scheme_note,
            is_active=True,
        )
        db.add(cp)
    db.flush()
    record_audit(
        db,
        entity_type="CUSTOMER_PRICE",
        entity_id=cp.id,
        action="UPSERT",
        user=user,
        summary=f"Set special price ₹{cp.special_price_paise / 100:.2f} for {cust.name} / {item.name} (min {cp.min_qty} pkts)",
    )
    db.commit()
    db.refresh(cp)
    return {
        "id": cp.id,
        "customer_id": cp.customer_id,
        "item_id": cp.item_id,
        "special_price_paise": cp.special_price_paise,
        "min_qty": str(cp.min_qty),
        "scheme_note": cp.scheme_note,
    }
