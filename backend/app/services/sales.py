from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import record_audit
from app.config import settings
from app.models import (
    CreditNote,
    Customer,
    CustomerPrice,
    Dispatch,
    DispatchLine,
    Invoice,
    InvoiceLine,
    Item,
    Payment,
    SalesOrder,
    SalesOrderLine,
    User,
)
from app.services.inventory import consume_stock_fefo, get_item_balance, receive_stock_batch
from app.utils.gst import calculate_line_gst
from app.utils.money import to_decimal
from app.utils.numbering import next_document_number
from app.utils.units import convert_to_base_unit


def resolve_customer_price_paise(db: Session, customer_id: int, item: Item, qty_packets: Decimal) -> int:
    special = db.execute(
        select(CustomerPrice).where(
            CustomerPrice.customer_id == customer_id,
            CustomerPrice.item_id == item.id,
            CustomerPrice.is_active.is_(True),
            CustomerPrice.min_qty <= qty_packets,
        )
    ).scalar_one_or_none()
    if special is not None:
        return special.special_price_paise
    if item.selling_price_paise is None:
        raise ValueError(f"Item '{item.name}' does not have a configured selling price")
    return item.selling_price_paise


def _get_committed_qty(db: Session, item_id: int, exclude_order_id: int | None = None) -> Decimal:
    """Total packets committed by APPROVED orders (not yet invoiced) or POSTED invoices (not yet dispatched)."""
    committed = Decimal("0")

    # Approved orders waiting to be invoiced
    approved_stmt = select(SalesOrder).where(SalesOrder.status == "APPROVED")
    if exclude_order_id is not None:
        approved_stmt = approved_stmt.where(SalesOrder.id != exclude_order_id)
    for ord_obj in db.execute(approved_stmt).scalars().all():
        for line in ord_obj.lines:
            if line.item_id == item_id:
                committed += to_decimal(line.qty_packets)

    # Active invoices waiting to be dispatched
    inv_stmt = select(Invoice).where(
        Invoice.status != "CANCELLED",
        Invoice.dispatch_status.in_(["PENDING", "PARTIAL"]),
    )
    if exclude_order_id is not None:
        inv_stmt = inv_stmt.where(Invoice.order_id != exclude_order_id)
    for inv in db.execute(inv_stmt).scalars().all():
        for line in inv.lines:
            if line.item_id == item_id:
                remaining = to_decimal(line.qty_packets) - to_decimal(line.dispatched_qty_packets)
                if remaining > 0:
                    committed += remaining
    return committed


def check_order_stock_coverage(db: Session, order: SalesOrder) -> dict:
    """Evaluate stock sufficiency and GST preview before approval/invoicing."""
    customer = order.customer
    is_interstate = customer.state_code.strip() != settings.factory_state_code.strip()
    lines_info = []
    all_covered = True
    total_taxable = 0
    total_cgst = 0
    total_sgst = 0
    total_igst = 0

    for line in order.lines:
        physical = get_item_balance(db, line.item_id)
        committed = _get_committed_qty(db, line.item_id, exclude_order_id=order.id)
        free_avail = max(Decimal("0"), physical - committed)
        ordered = to_decimal(line.qty_packets)
        shortage = max(Decimal("0"), ordered - free_avail)
        if shortage > 0:
            all_covered = False

        gst = calculate_line_gst(
            ordered,
            line.unit_price_paise,
            line.gst_rate_bps,
            customer.state_code,
        )
        total_taxable += gst.taxable_value_paise
        total_cgst += gst.cgst_paise
        total_sgst += gst.sgst_paise
        total_igst += gst.igst_paise

        lines_info.append(
            {
                "line_id": line.id,
                "item_id": line.item_id,
                "item_name": line.item.name,
                "ordered_packets": ordered,
                "physical_stock_packets": physical,
                "committed_other_packets": committed,
                "available_packets": free_avail,
                "shortage_packets": shortage,
                "is_covered": shortage == 0,
            }
        )

    return {
        "order_id": order.id,
        "order_number": order.order_number,
        "all_covered": all_covered,
        "place_of_supply": f"{customer.state_name} ({customer.state_code})",
        "tax_regime": "IGST" if is_interstate else "CGST + SGST",
        "preview_taxable_paise": total_taxable,
        "preview_cgst_paise": total_cgst,
        "preview_sgst_paise": total_sgst,
        "preview_igst_paise": total_igst,
        "preview_total_paise": total_taxable + total_cgst + total_sgst + total_igst,
        "lines": lines_info,
    }


def create_sales_order(
    db: Session,
    *,
    customer_id: int,
    lines: list[dict],
    order_date: date | None,
    notes: str | None,
    client_order_id: str | None,
    created_offline: bool,
    user: User,
) -> tuple[SalesOrder, bool]:
    """Create a salesman order with offline idempotency via client_order_id. Returns (order, created_new)."""
    if client_order_id:
        existing = db.execute(
            select(SalesOrder).where(SalesOrder.client_order_id == client_order_id)
        ).scalar_one_or_none()
        if existing is not None:
            if user.role == "salesman" and existing.salesman_id != user.id:
                raise ValueError("Order conflict: client_order_id belongs to another salesman")
            return existing, False

    customer = db.get(Customer, customer_id)
    if not customer:
        raise ValueError("Customer not found")
    if user.role == "salesman" and customer.assigned_salesman_id not in (None, user.id):
        raise ValueError("Customer is not assigned to this salesman")
    if not lines:
        raise ValueError("Order must contain at least one line item")

    eff_date = order_date or date.today()
    order_number, _ = next_document_number(db, "ORD", eff_date)

    order = SalesOrder(
        order_number=order_number,
        client_order_id=client_order_id,
        customer_id=customer.id,
        salesman_id=user.id,
        order_date=eff_date,
        status="SUBMITTED",
        notes=notes,
        created_offline=created_offline,
        synced_at=datetime.now(timezone.utc) if created_offline else None,
    )
    db.add(order)
    db.flush()

    for ln in lines:
        item = db.get(Item, int(ln["item_id"]))
        if not item or item.category != "FINISHED_GOOD":
            raise ValueError(f"Finished good item {ln['item_id']} not found")
        qty_in = to_decimal(ln["qty"])
        if qty_in <= 0:
            raise ValueError("Order quantity must be positive")
        unit_in = ln.get("unit") or "packet"
        qty_packets = convert_to_base_unit(qty_in, unit_in, "packet", item.packets_per_carton)
        if user.role == "salesman":
            if ln.get("unit_price_paise") is not None:
                raise ValueError("Salesmen cannot override official price list rates")
            unit_price = resolve_customer_price_paise(db, customer.id, item, qty_packets)
        else:
            unit_price = (
                int(ln["unit_price_paise"])
                if ln.get("unit_price_paise") is not None
                else resolve_customer_price_paise(db, customer.id, item, qty_packets)
            )
        db.add(
            SalesOrderLine(
                order_id=order.id,
                item_id=item.id,
                qty_input=qty_in,
                unit_input=unit_in,
                qty_packets=qty_packets,
                unit_price_paise=unit_price,
                gst_rate_bps=item.gst_rate_bps,
            )
        )

    db.flush()
    db.refresh(order)
    record_audit(
        db,
        entity_type="SALES_ORDER",
        entity_id=order.id,
        action="CREATE_OFFLINE_SYNC" if created_offline else "CREATE",
        user=user,
        summary=f"Order {order.order_number} placed for {customer.name}",
        after_state={"order_number": order.order_number, "customer_id": customer.id},
    )
    db.flush()
    return order, True


def update_sales_order(
    db: Session,
    *,
    order_id: int,
    lines: list[dict],
    notes: str | None,
    user: User,
) -> SalesOrder:
    order = db.get(SalesOrder, order_id)
    if not order:
        raise ValueError("Sales order not found")
    if order.status not in ("SUBMITTED", "APPROVED"):
        raise ValueError(f"Cannot edit order in status '{order.status}'")

    before = {
        "lines": [
            {"item_id": l.item_id, "qty_packets": str(l.qty_packets), "unit_price_paise": l.unit_price_paise}
            for l in order.lines
        ],
        "notes": order.notes,
    }

    order.lines.clear()
    db.flush()

    for ln in lines:
        item = db.get(Item, int(ln["item_id"]))
        if not item or item.category != "FINISHED_GOOD":
            raise ValueError(f"Finished good item {ln['item_id']} not found")
        qty_in = to_decimal(ln["qty"])
        if qty_in <= 0:
            raise ValueError("Quantity must be positive")
        unit_in = ln.get("unit") or "packet"
        qty_packets = convert_to_base_unit(qty_in, unit_in, "packet", item.packets_per_carton)
        unit_price = int(ln["unit_price_paise"])
        order.lines.append(
            SalesOrderLine(
                order_id=order.id,
                item_id=item.id,
                qty_input=qty_in,
                unit_input=unit_in,
                qty_packets=qty_packets,
                unit_price_paise=unit_price,
                gst_rate_bps=item.gst_rate_bps,
            )
        )

    if notes is not None:
        order.notes = notes
    db.flush()
    db.refresh(order)

    after = {
        "lines": [
            {"item_id": l.item_id, "qty_packets": str(l.qty_packets), "unit_price_paise": l.unit_price_paise}
            for l in order.lines
        ],
        "notes": order.notes,
    }
    record_audit(
        db,
        entity_type="SALES_ORDER",
        entity_id=order.id,
        action="UPDATE",
        user=user,
        summary=f"Admin edited order {order.order_number}",
        before_state=before,
        after_state=after,
    )
    db.flush()
    return order


def approve_sales_order(db: Session, *, order_id: int, user: User) -> SalesOrder:
    order = db.get(SalesOrder, order_id)
    if not order:
        raise ValueError("Sales order not found")
    if order.status != "SUBMITTED":
        raise ValueError(f"Only SUBMITTED orders can be approved (current: {order.status})")

    coverage = check_order_stock_coverage(db, order)
    if not coverage["all_covered"]:
        shortages = [
            f"{ln['item_name']}: short by {ln['shortage_packets']} pkts (avail {ln['available_packets']})"
            for ln in coverage["lines"]
            if not ln["is_covered"]
        ]
        raise ValueError("Insufficient finished-goods stock: " + "; ".join(shortages))

    order.status = "APPROVED"
    order.verified_by = user.id
    order.verified_at = datetime.now(timezone.utc)
    record_audit(
        db,
        entity_type="SALES_ORDER",
        entity_id=order.id,
        action="APPROVE",
        user=user,
        summary=f"Approved order {order.order_number}",
    )
    db.flush()
    return order


def reject_sales_order(db: Session, *, order_id: int, reason: str, user: User) -> SalesOrder:
    order = db.get(SalesOrder, order_id)
    if not order:
        raise ValueError("Sales order not found")
    if order.status not in ("SUBMITTED", "APPROVED"):
        raise ValueError(f"Cannot reject order in status '{order.status}'")

    order.status = "REJECTED"
    order.rejection_reason = reason
    order.verified_by = user.id
    order.verified_at = datetime.now(timezone.utc)
    record_audit(
        db,
        entity_type="SALES_ORDER",
        entity_id=order.id,
        action="REJECT",
        user=user,
        summary=f"Rejected order {order.order_number}: {reason}",
    )
    db.flush()
    return order


def create_invoice_for_order(
    db: Session,
    *,
    order_id: int,
    invoice_date: date | None,
    user: User,
) -> Invoice:
    order = db.get(SalesOrder, order_id)
    if not order:
        raise ValueError("Sales order not found")

    if order.status == "SUBMITTED":
        approve_sales_order(db, order_id=order_id, user=user)
        db.refresh(order)
    elif order.status != "APPROVED":
        raise ValueError(f"Order must be APPROVED to raise an invoice (current: {order.status})")

    existing_inv = db.execute(select(Invoice).where(Invoice.order_id == order.id)).scalar_one_or_none()
    if existing_inv:
        return existing_inv

    eff_date = invoice_date or date.today()
    inv_number, fy = next_document_number(db, "INV", eff_date)
    customer = order.customer
    is_interstate = customer.state_code.strip() != settings.factory_state_code.strip()

    inv = Invoice(
        invoice_number=inv_number,
        financial_year=fy,
        order_id=order.id,
        customer_id=customer.id,
        invoice_date=eff_date,
        due_date=eff_date + timedelta(days=30),
        place_of_supply_state=customer.state_name,
        place_of_supply_code=customer.state_code,
        is_interstate=is_interstate,
        taxable_value_paise=0,
        cgst_paise=0,
        sgst_paise=0,
        igst_paise=0,
        total_paise=0,
        paid_paise=0,
        status="POSTED",
        dispatch_status="PENDING",
        created_by=user.id,
    )
    db.add(inv)
    db.flush()

    sum_taxable = 0
    sum_cgst = 0
    sum_sgst = 0
    sum_igst = 0
    sum_total = 0

    for line in order.lines:
        gst = calculate_line_gst(
            to_decimal(line.qty_packets),
            line.unit_price_paise,
            line.gst_rate_bps,
            customer.state_code,
        )
        inv_line = InvoiceLine(
            invoice_id=inv.id,
            item_id=line.item_id,
            hsn_code=line.item.hsn_code,
            qty_packets=line.qty_packets,
            dispatched_qty_packets=Decimal("0"),
            unit_price_paise=line.unit_price_paise,
            taxable_value_paise=gst.taxable_value_paise,
            gst_rate_bps=gst.gst_rate_bps,
            cgst_paise=gst.cgst_paise,
            sgst_paise=gst.sgst_paise,
            igst_paise=gst.igst_paise,
            total_paise=gst.total_paise,
        )
        db.add(inv_line)
        sum_taxable += gst.taxable_value_paise
        sum_cgst += gst.cgst_paise
        sum_sgst += gst.sgst_paise
        sum_igst += gst.igst_paise
        sum_total += gst.total_paise

    inv.taxable_value_paise = sum_taxable
    inv.cgst_paise = sum_cgst
    inv.sgst_paise = sum_sgst
    inv.igst_paise = sum_igst
    inv.total_paise = sum_total
    order.status = "INVOICED"

    record_audit(
        db,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="CREATE",
        user=user,
        summary=(
            f"Raised GST Invoice {inv.invoice_number} for {customer.name} "
            f"(Total ₹{inv.total_paise / 100:.2f}, {'IGST' if is_interstate else 'CGST+SGST'})"
        ),
        after_state={
            "invoice_number": inv.invoice_number,
            "taxable_paise": inv.taxable_value_paise,
            "cgst_paise": inv.cgst_paise,
            "sgst_paise": inv.sgst_paise,
            "igst_paise": inv.igst_paise,
            "total_paise": inv.total_paise,
        },
    )
    db.flush()
    db.refresh(inv)
    return inv


def dispatch_invoice(
    db: Session,
    *,
    invoice_id: int,
    line_quantities: dict[int, Decimal] | None,
    dispatch_date: date | None,
    vehicle_or_courier: str | None,
    notes: str | None,
    user: User,
) -> Dispatch:
    """Dispatch full or partial invoice quantities using FEFO batch selection."""
    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise ValueError("Invoice not found")
    if inv.status == "CANCELLED":
        raise ValueError("Cannot dispatch a cancelled invoice")
    if inv.dispatch_status == "DISPATCHED":
        raise ValueError(f"Invoice {inv.invoice_number} is already fully dispatched")

    eff_date = dispatch_date or date.today()
    dsp_number, _ = next_document_number(db, "DSP", eff_date)

    dispatch = Dispatch(
        dispatch_number=dsp_number,
        invoice_id=inv.id,
        dispatch_date=eff_date,
        vehicle_or_courier=vehicle_or_courier,
        notes=notes,
        dispatched_by=user.id,
    )
    db.add(dispatch)
    db.flush()

    any_dispatched = False
    for inv_line in inv.lines:
        remaining_on_line = to_decimal(inv_line.qty_packets) - to_decimal(inv_line.dispatched_qty_packets)
        if remaining_on_line <= 0:
            continue

        if line_quantities and inv_line.id in line_quantities:
            qty_to_ship = to_decimal(line_quantities[inv_line.id])
        else:
            qty_to_ship = remaining_on_line

        if qty_to_ship <= 0:
            continue
        if qty_to_ship > remaining_on_line:
            raise ValueError(
                f"Cannot dispatch {qty_to_ship} packets for {inv_line.item.name}; only {remaining_on_line} pending"
            )

        _, allocations = consume_stock_fefo(
            db,
            item=inv_line.item,
            qty_base=qty_to_ship,
            movement_type="DISPATCH",
            source_type="DISPATCH",
            source_id=dispatch.id,
            source_ref=dispatch.dispatch_number,
            user=user,
            notes=f"Dispatched for {inv.invoice_number} ({inv.customer.name})",
        )
        for batch, taken_qty, _ in allocations:
            db.add(
                DispatchLine(
                    dispatch_id=dispatch.id,
                    invoice_line_id=inv_line.id,
                    item_id=inv_line.item_id,
                    batch_id=batch.id,
                    qty_packets=taken_qty,
                )
            )
        inv_line.dispatched_qty_packets = to_decimal(inv_line.dispatched_qty_packets) + qty_to_ship
        any_dispatched = True

    if not any_dispatched:
        raise ValueError("No pending quantities to dispatch")

    all_done = all(
        to_decimal(l.dispatched_qty_packets) >= to_decimal(l.qty_packets) for l in inv.lines
    )
    inv.dispatch_status = "DISPATCHED" if all_done else "PARTIAL"
    inv.order.status = "DISPATCHED" if all_done else "PARTIALLY_DISPATCHED"

    record_audit(
        db,
        entity_type="DISPATCH",
        entity_id=dispatch.id,
        action="DISPATCH",
        user=user,
        summary=f"Dispatched {dispatch.dispatch_number} against {inv.invoice_number} ({inv.dispatch_status})",
    )
    db.flush()
    db.refresh(dispatch)
    return dispatch


def cancel_invoice_with_credit_note(
    db: Session,
    *,
    invoice_id: int,
    reason: str,
    restock_returned: bool,
    credit_date: date | None,
    user: User,
) -> CreditNote:
    """Cancel a posted invoice strictly via Credit Note (never deleting posted invoices)."""
    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise ValueError("Invoice not found")
    if inv.status == "CANCELLED":
        raise ValueError("Invoice is already cancelled")
    if inv.paid_paise > 0:
        raise ValueError("Cannot cancel an invoice with recorded payments; settle or refund first")

    eff_date = credit_date or date.today()
    cn_number, _ = next_document_number(db, "CN", eff_date)

    cn = CreditNote(
        credit_note_number=cn_number,
        invoice_id=inv.id,
        credit_date=eff_date,
        reason=reason,
        taxable_value_paise=inv.taxable_value_paise,
        cgst_paise=inv.cgst_paise,
        sgst_paise=inv.sgst_paise,
        igst_paise=inv.igst_paise,
        total_paise=inv.total_paise,
        restock_returned=restock_returned,
        issued_by=user.id,
    )
    db.add(cn)
    db.flush()

    if restock_returned:
        for inv_line in inv.lines:
            shipped = to_decimal(inv_line.dispatched_qty_packets)
            if shipped > 0:
                receive_stock_batch(
                    db,
                    item=inv_line.item,
                    qty_base=shipped,
                    unit_cost_paise=inv_line.item.standard_cost_paise or inv_line.unit_price_paise,
                    batch_number=f"RET-{cn.credit_note_number.replace('/', '-')}",
                    received_date=eff_date,
                    expiry_date=eff_date + timedelta(days=inv_line.item.shelf_life_days or 30),
                    movement_type="SALES_RETURN",
                    source_type="CREDIT_NOTE",
                    source_id=cn.id,
                    source_ref=cn.credit_note_number,
                    user=user,
                    notes=f"Returned via {cn.credit_note_number} ({reason})",
                )

    before_status = inv.status
    inv.status = "CANCELLED"
    record_audit(
        db,
        entity_type="INVOICE",
        entity_id=inv.id,
        action="CANCEL_CREDIT_NOTE",
        user=user,
        summary=f"Cancelled {inv.invoice_number} via Credit Note {cn.credit_note_number}: {reason}",
        before_state={"status": before_status},
        after_state={"status": "CANCELLED", "credit_note_number": cn.credit_note_number},
    )
    db.flush()
    return cn


def record_payment(
    db: Session,
    *,
    invoice_id: int,
    amount_paise: int,
    payment_date: date | None,
    mode: str,
    reference_no: str | None,
    notes: str | None,
    user: User,
) -> Payment:
    inv = db.get(Invoice, invoice_id)
    if not inv:
        raise ValueError("Invoice not found")
    if inv.status == "CANCELLED":
        raise ValueError("Cannot record payment against a cancelled invoice")
    if amount_paise <= 0:
        raise ValueError("Payment amount must be positive")

    outstanding = inv.total_paise - inv.paid_paise
    if amount_paise > outstanding:
        raise ValueError(
            f"Payment ₹{amount_paise / 100:.2f} exceeds invoice outstanding ₹{outstanding / 100:.2f}"
        )

    eff_date = payment_date or date.today()
    pay_number, _ = next_document_number(db, "PAY", eff_date)

    pay = Payment(
        payment_number=pay_number,
        customer_id=inv.customer_id,
        invoice_id=inv.id,
        payment_date=eff_date,
        amount_paise=amount_paise,
        mode=mode,
        reference_no=reference_no,
        notes=notes,
        recorded_by=user.id,
    )
    db.add(pay)
    db.flush()

    inv.paid_paise += amount_paise
    inv.status = "PAID" if inv.paid_paise >= inv.total_paise else "PARTIALLY_PAID"

    record_audit(
        db,
        entity_type="PAYMENT",
        entity_id=pay.id,
        action="PAYMENT",
        user=user,
        summary=(
            f"Recorded payment {pay.payment_number} of ₹{amount_paise / 100:.2f} "
            f"for {inv.invoice_number} (Outstanding: ₹{(inv.total_paise - inv.paid_paise) / 100:.2f})"
        ),
        after_state={
            "payment_number": pay.payment_number,
            "amount_paise": amount_paise,
            "invoice_outstanding_paise": inv.total_paise - inv.paid_paise,
        },
    )
    db.flush()
    return pay
