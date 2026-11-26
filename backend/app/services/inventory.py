from datetime import date
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.auth import record_audit
from app.models import Item, StockBatch, StockLedgerEntry, User
from app.utils.money import compute_line_cost_paise, to_decimal


def get_item_balance(db: Session, item_id: int) -> Decimal:
    """Compute item balance strictly as SUM(qty_delta) from the stock ledger."""
    total = db.execute(
        select(func.coalesce(func.sum(StockLedgerEntry.qty_delta), 0)).where(StockLedgerEntry.item_id == item_id)
    ).scalar_one()
    return to_decimal(total)


def get_all_item_balances(db: Session, category: str | None = None) -> list[dict]:
    """Return ledger-derived balances, batch valuation, and low-stock flags for all items."""
    stmt = select(Item).where(Item.is_active.is_(True)).order_by(Item.category, Item.name)
    if category:
        stmt = stmt.where(Item.category == category)
    items = db.execute(stmt).scalars().all()

    ledger_rows = db.execute(
        select(
            StockLedgerEntry.item_id,
            func.coalesce(func.sum(StockLedgerEntry.qty_delta), 0),
        ).group_by(StockLedgerEntry.item_id)
    ).all()
    balance_map = {row[0]: to_decimal(row[1]) for row in ledger_rows}

    batches = db.execute(
        select(StockBatch)
        .where(StockBatch.remaining_qty > 0)
        .order_by(
            case((StockBatch.expiry_date.is_(None), 1), else_=0).asc(),
            StockBatch.expiry_date.asc(),
            StockBatch.received_date.asc(),
            StockBatch.id.asc(),
        )
    ).scalars().all()

    batch_map: dict[int, list[StockBatch]] = {}
    for b in batches:
        batch_map.setdefault(b.item_id, []).append(b)

    result = []
    for item in items:
        qty = balance_map.get(item.id, Decimal("0"))
        item_batches = batch_map.get(item.id, [])
        stock_value_paise = sum(compute_line_cost_paise(b.remaining_qty, b.unit_cost_paise) for b in item_batches)
        earliest_expiry = next((b.expiry_date for b in item_batches if b.expiry_date is not None), None)
        is_low_stock = item.reorder_level > 0 and qty <= to_decimal(item.reorder_level)
        result.append(
            {
                "item": item,
                "balance": qty,
                "stock_value_paise": stock_value_paise,
                "active_batches_count": len(item_batches),
                "earliest_expiry": earliest_expiry,
                "is_low_stock": is_low_stock,
                "batches": item_batches,
            }
        )
    return result


def receive_stock_batch(
    db: Session,
    *,
    item: Item,
    qty_base: Decimal,
    unit_cost_paise: int,
    batch_number: str,
    received_date: date,
    expiry_date: date | None,
    movement_type: str,
    source_type: str,
    source_id: int,
    source_ref: str,
    user: User,
    notes: str | None = None,
) -> tuple[StockBatch, StockLedgerEntry]:
    """Create a stock batch and append a corresponding positive ledger movement."""
    qty = to_decimal(qty_base)
    if qty <= 0:
        raise ValueError("Receipt quantity must be greater than zero")

    batch = StockBatch(
        batch_number=batch_number,
        item_id=item.id,
        received_date=received_date,
        expiry_date=expiry_date,
        initial_qty=qty,
        remaining_qty=qty,
        unit_cost_paise=unit_cost_paise,
        source_type=source_type,
        source_id=source_id,
        source_ref=source_ref,
    )
    db.add(batch)
    db.flush()

    total_cost_paise = compute_line_cost_paise(qty, unit_cost_paise)
    ledger = StockLedgerEntry(
        item_id=item.id,
        batch_id=batch.id,
        movement_type=movement_type,
        qty_delta=qty,
        unit_cost_paise=unit_cost_paise,
        total_cost_paise=total_cost_paise,
        source_type=source_type,
        source_id=source_id,
        source_ref=source_ref,
        notes=notes,
        created_by=user.id,
    )
    db.add(ledger)
    db.flush()
    return batch, ledger


def _consume_batches(
    db: Session,
    *,
    item: Item,
    qty_base: Decimal,
    movement_type: str,
    source_type: str,
    source_id: int,
    source_ref: str,
    user: User,
    strategy: str,
    notes: str | None = None,
) -> tuple[int, list[tuple[StockBatch, Decimal, int]]]:
    """Consume stock from batches using FIFO or FEFO and record negative ledger entries."""
    needed = to_decimal(qty_base)
    if needed <= 0:
        return 0, []

    current_balance = get_item_balance(db, item.id)
    if current_balance < needed:
        raise ValueError(
            f"Insufficient stock for {item.name}: required {needed} {item.base_unit}, available {current_balance} {item.base_unit}"
        )

    stmt = select(StockBatch).where(StockBatch.item_id == item.id, StockBatch.remaining_qty > 0)
    if strategy == "FEFO":
        stmt = stmt.order_by(
            case((StockBatch.expiry_date.is_(None), 1), else_=0).asc(),
            StockBatch.expiry_date.asc(),
            StockBatch.received_date.asc(),
            StockBatch.id.asc(),
        )
    else:  # FIFO
        stmt = stmt.order_by(StockBatch.received_date.asc(), StockBatch.id.asc())

    batches = db.execute(stmt).scalars().all()
    remaining_to_issue = needed
    total_cost_paise = 0
    allocations: list[tuple[StockBatch, Decimal, int]] = []

    for batch in batches:
        if remaining_to_issue <= 0:
            break
        avail = to_decimal(batch.remaining_qty)
        take = min(avail, remaining_to_issue)
        batch.remaining_qty = avail - take
        line_cost = compute_line_cost_paise(take, batch.unit_cost_paise)
        total_cost_paise += line_cost

        ledger = StockLedgerEntry(
            item_id=item.id,
            batch_id=batch.id,
            movement_type=movement_type,
            qty_delta=-take,
            unit_cost_paise=batch.unit_cost_paise,
            total_cost_paise=-line_cost,
            source_type=source_type,
            source_id=source_id,
            source_ref=source_ref,
            notes=notes,
            created_by=user.id,
        )
        db.add(ledger)
        allocations.append((batch, take, line_cost))
        remaining_to_issue -= take

    if remaining_to_issue > 0:
        raise ValueError(
            f"Batch balance mismatch for {item.name}: short by {remaining_to_issue} {item.base_unit}"
        )

    db.flush()
    return total_cost_paise, allocations


def consume_stock_fifo(
    db: Session,
    *,
    item: Item,
    qty_base: Decimal,
    movement_type: str,
    source_type: str,
    source_id: int,
    source_ref: str,
    user: User,
    notes: str | None = None,
) -> tuple[int, list[tuple[StockBatch, Decimal, int]]]:
    """Consume raw/packaging stock in strict FIFO order."""
    return _consume_batches(
        db,
        item=item,
        qty_base=qty_base,
        movement_type=movement_type,
        source_type=source_type,
        source_id=source_id,
        source_ref=source_ref,
        user=user,
        strategy="FIFO",
        notes=notes,
    )


def consume_stock_fefo(
    db: Session,
    *,
    item: Item,
    qty_base: Decimal,
    movement_type: str,
    source_type: str,
    source_id: int,
    source_ref: str,
    user: User,
    notes: str | None = None,
) -> tuple[int, list[tuple[StockBatch, Decimal, int]]]:
    """Consume finished goods in FEFO (First-Expiry-First-Out) order."""
    return _consume_batches(
        db,
        item=item,
        qty_base=qty_base,
        movement_type=movement_type,
        source_type=source_type,
        source_id=source_id,
        source_ref=source_ref,
        user=user,
        strategy="FEFO",
        notes=notes,
    )


def record_stock_adjustment(
    db: Session,
    *,
    item: Item,
    qty_delta: Decimal,
    reason: str,
    user: User,
    unit_cost_paise: int | None = None,
) -> StockLedgerEntry:
    """Adjust stock up or down via ledger + batch reconciliation with audit trail."""
    delta = to_decimal(qty_delta)
    if delta == 0:
        raise ValueError("Adjustment quantity cannot be zero")

    before_balance = get_item_balance(db, item.id)
    adj_ref = f"ADJ/{date.today().isoformat()}"

    if delta > 0:
        cost = unit_cost_paise if unit_cost_paise is not None else (item.standard_cost_paise or 0)
        _, ledger = receive_stock_batch(
            db,
            item=item,
            qty_base=delta,
            unit_cost_paise=cost,
            batch_number=f"ADJ-{item.sku}-{date.today().strftime('%Y%m%d')}",
            received_date=date.today(),
            expiry_date=None,
            movement_type="ADJUSTMENT",
            source_type="STOCK_ADJUSTMENT",
            source_id=item.id,
            source_ref=adj_ref,
            user=user,
            notes=reason,
        )
    else:
        _, allocations = consume_stock_fifo(
            db,
            item=item,
            qty_base=-delta,
            movement_type="ADJUSTMENT",
            source_type="STOCK_ADJUSTMENT",
            source_id=item.id,
            source_ref=adj_ref,
            user=user,
            notes=reason,
        )
        ledger = db.execute(
            select(StockLedgerEntry)
            .where(StockLedgerEntry.item_id == item.id, StockLedgerEntry.batch_id == allocations[0][0].id)
            .order_by(StockLedgerEntry.id.desc())
        ).scalars().first()

    after_balance = get_item_balance(db, item.id)
    record_audit(
        db,
        entity_type="STOCK_ADJUSTMENT",
        entity_id=item.id,
        action="ADJUST",
        user=user,
        summary=f"Adjusted {item.name} by {delta} {item.base_unit}: {reason}",
        before_state={"balance": str(before_balance)},
        after_state={"balance": str(after_balance)},
    )
    return ledger


def reconcile_inventory(db: Session) -> list[dict]:
    """Verify ledger sum matches batch remaining sum for every active item."""
    items = db.execute(select(Item)).scalars().all()
    discrepancies = []
    for item in items:
        ledger_sum = get_item_balance(db, item.id)
        batch_sum = to_decimal(
            db.execute(
                select(func.coalesce(func.sum(StockBatch.remaining_qty), 0)).where(StockBatch.item_id == item.id)
            ).scalar_one()
        )
        if ledger_sum != batch_sum:
            discrepancies.append(
                {
                    "item_id": item.id,
                    "sku": item.sku,
                    "name": item.name,
                    "ledger_sum": str(ledger_sum),
                    "batch_sum": str(batch_sum),
                }
            )
    return discrepancies
