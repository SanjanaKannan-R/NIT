from decimal import Decimal
import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BOM, Invoice, Item, SalesOrder
from app.services.inventory import get_all_item_balances, get_item_balance
from app.utils.money import to_decimal


def get_production_plan_from_pending_orders(db: Session) -> list[dict]:
    """Stretch goal: calculate batches needed to fulfill all pending orders & undispatched invoices."""
    boms = db.execute(select(BOM).where(BOM.is_active.is_(True))).scalars().all()
    bom_by_item = {b.finished_item_id: b for b in boms}

    # Aggregate open demand from SUBMITTED & APPROVED orders
    demand_by_item: dict[int, Decimal] = {}
    open_orders = db.execute(
        select(SalesOrder).where(SalesOrder.status.in_(["SUBMITTED", "APPROVED"]))
    ).scalars().all()
    for ord_obj in open_orders:
        for line in ord_obj.lines:
            demand_by_item[line.item_id] = demand_by_item.get(line.item_id, Decimal("0")) + to_decimal(
                line.qty_packets
            )

    # Also include un-dispatched invoice demand
    pending_invoices = db.execute(
        select(Invoice).where(
            Invoice.status != "CANCELLED",
            Invoice.dispatch_status.in_(["PENDING", "PARTIAL"]),
        )
    ).scalars().all()
    for inv in pending_invoices:
        for line in inv.lines:
            rem = to_decimal(line.qty_packets) - to_decimal(line.dispatched_qty_packets)
            if rem > 0:
                demand_by_item[line.item_id] = demand_by_item.get(line.item_id, Decimal("0")) + rem

    fg_items = db.execute(select(Item).where(Item.category == "FINISHED_GOOD", Item.is_active.is_(True))).scalars().all()

    plan = []
    for item in fg_items:
        pending_demand = demand_by_item.get(item.id, Decimal("0"))
        available = get_item_balance(db, item.id)
        net_deficit = max(Decimal("0"), pending_demand - available)
        bom = bom_by_item.get(item.id)
        batches_needed = 0
        expected_yield_per_batch = Decimal("0")
        if bom and net_deficit > 0 and to_decimal(bom.expected_yield_packets) > 0:
            expected_yield_per_batch = to_decimal(bom.expected_yield_packets)
            batches_needed = math.ceil(net_deficit / expected_yield_per_batch)
        elif bom:
            expected_yield_per_batch = to_decimal(bom.expected_yield_packets)

        plan.append(
            {
                "finished_item_id": item.id,
                "finished_item_name": item.name,
                "sku": item.sku,
                "bom_id": bom.id if bom else None,
                "bom_name": bom.name if bom else None,
                "available_stock_packets": available,
                "pending_order_demand_packets": pending_demand,
                "net_deficit_packets": net_deficit,
                "expected_yield_per_batch": expected_yield_per_batch,
                "recommended_batches": batches_needed,
                "planned_output_packets": Decimal(batches_needed) * expected_yield_per_batch,
            }
        )
    return plan


def get_low_stock_alerts(db: Session) -> list[dict]:
    """Stretch goal: return raw, packaging, and finished items at or below reorder level."""
    balances = get_all_item_balances(db)
    alerts = []
    for row in balances:
        item = row["item"]
        bal = row["balance"]
        reorder = to_decimal(item.reorder_level)
        if row["is_low_stock"]:
            alerts.append(
                {
                    "item_id": item.id,
                    "sku": item.sku,
                    "name": item.name,
                    "category": item.category,
                    "base_unit": item.base_unit,
                    "current_balance": bal,
                    "reorder_level": reorder,
                    "shortfall": max(Decimal("0"), reorder - bal),
                }
            )
    return alerts
