from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import record_audit
from app.models import (
    BOM,
    Item,
    ProductionOverhead,
    ProductionRun,
    ProductionRunMaterial,
    StockBatch,
    StockLedgerEntry,
    User,
)
from app.services.inventory import consume_stock_fifo, receive_stock_batch
from app.utils.money import round_half_up_int, to_decimal
from app.utils.numbering import next_document_number
from app.utils.units import convert_to_base_unit


def _compute_variance(planned: Decimal, actual: Decimal, tolerance_bps: int) -> tuple[Decimal, bool]:
    if planned == 0:
        return Decimal("0"), False
    pct = ((actual - planned) / planned) * Decimal("100")
    pct_rounded = pct.quantize(Decimal("0.01"))
    tolerance_pct = Decimal(tolerance_bps) / Decimal("100")
    flagged = abs(pct) > tolerance_pct
    return pct_rounded, flagged


def _recalculate_run_costs(db: Session, run: ProductionRun) -> None:
    material_cost = sum(m.fifo_cost_paise for m in run.materials if m.role == "RAW_MATERIAL")
    packaging_cost = sum(m.fifo_cost_paise for m in run.materials if m.role == "PACKAGING")
    overhead_cost = sum(o.amount_paise for o in run.overheads)

    run.material_cost_paise = material_cost
    run.packaging_cost_paise = packaging_cost
    run.overhead_cost_paise = overhead_cost
    run.total_cost_paise = material_cost + packaging_cost + overhead_cost

    if run.actual_good_packets and to_decimal(run.actual_good_packets) > 0:
        run.cost_per_packet_paise = round_half_up_int(
            Decimal(run.total_cost_paise) / to_decimal(run.actual_good_packets)
        )
    else:
        run.cost_per_packet_paise = 0

    # Compute standard cost per expected packet using standard BOM quantities + item standard/earliest cost + run overheads
    bom = run.bom
    std_mat_pack_paise = 0
    for line in bom.lines:
        planned_qty = convert_to_base_unit(
            line.qty_per_batch, line.unit, line.item.base_unit, line.item.packets_per_carton
        ) * to_decimal(run.batches)
        rate = line.item.standard_cost_paise or 0
        # Prefer first matching run material unit cost if available for fair standard benchmark comparison
        matching = next((m for m in run.materials if m.item_id == line.item_id and m.actual_qty_base > 0), None)
        if matching and matching.fifo_cost_paise > 0:
            rate = round_half_up_int(Decimal(matching.fifo_cost_paise) / to_decimal(matching.actual_qty_base))
        std_mat_pack_paise += round_half_up_int(planned_qty * Decimal(rate))

    std_total = std_mat_pack_paise + overhead_cost
    if to_decimal(run.expected_output_packets) > 0:
        run.standard_cost_per_packet_paise = round_half_up_int(
            Decimal(std_total) / to_decimal(run.expected_output_packets)
        )

    # Sync output batch & ledger cost if already completed
    if run.output_batch_id:
        batch = db.get(StockBatch, run.output_batch_id)
        if batch:
            batch.unit_cost_paise = run.cost_per_packet_paise
        ledger_entry = db.execute(
            select(StockLedgerEntry).where(
                StockLedgerEntry.batch_id == run.output_batch_id,
                StockLedgerEntry.movement_type == "PRODUCTION_OUTPUT",
            )
        ).scalar_one_or_none()
        if ledger_entry and run.actual_good_packets:
            ledger_entry.unit_cost_paise = run.cost_per_packet_paise
            ledger_entry.total_cost_paise = round_half_up_int(
                to_decimal(run.actual_good_packets) * Decimal(run.cost_per_packet_paise)
            )


def start_production_run(
    db: Session,
    *,
    bom_id: int,
    batches: Decimal,
    raw_material_issues: list[dict] | None,
    run_date: date | None,
    notes: str | None,
    user: User,
) -> ProductionRun:
    bom = db.get(BOM, bom_id)
    if not bom or not bom.is_active:
        raise ValueError("Active Bill of Materials not found")

    batch_count = to_decimal(batches)
    if batch_count <= 0:
        raise ValueError("Batch count must be greater than zero")

    effective_date = run_date or date.today()
    run_number, _ = next_document_number(db, "PRD", effective_date)
    expected_output = (to_decimal(bom.expected_yield_packets) * batch_count).quantize(Decimal("0.01"))

    run = ProductionRun(
        run_number=run_number,
        bom_id=bom.id,
        finished_item_id=bom.finished_item_id,
        run_date=effective_date,
        batches=batch_count,
        expected_output_packets=expected_output,
        status="IN_PROGRESS",
        notes=notes,
        started_by=user.id,
    )
    db.add(run)
    db.flush()

    valid_rm_ids = {ln.item_id for ln in bom.lines if ln.line_type == "RAW_MATERIAL"}
    override_map: dict[int, tuple[Decimal, str]] = {}
    if raw_material_issues:
        for entry in raw_material_issues:
            item_id = int(entry["item_id"])
            if item_id not in valid_rm_ids:
                raise ValueError(f"Item {item_id} is not a raw material in BOM '{bom.code}'")
            qty_val = to_decimal(entry["qty"])
            if qty_val <= 0:
                raise ValueError("Issued raw material quantity must be greater than zero")
            override_map[item_id] = (qty_val, entry.get("unit", ""))

    for line in bom.lines:
        if line.line_type != "RAW_MATERIAL":
            continue
        item = line.item
        planned_base = convert_to_base_unit(
            line.qty_per_batch, line.unit, item.base_unit, item.packets_per_carton
        ) * batch_count

        if item.id in override_map:
            qty_raw, unit_raw = override_map[item.id]
            use_unit = unit_raw or item.base_unit
            actual_base = convert_to_base_unit(qty_raw, use_unit, item.base_unit, item.packets_per_carton)
        else:
            actual_base = planned_base

        fifo_cost, _ = consume_stock_fifo(
            db,
            item=item,
            qty_base=actual_base,
            movement_type="PRODUCTION_ISSUE",
            source_type="PRODUCTION_RUN",
            source_id=run.id,
            source_ref=run.run_number,
            user=user,
            notes=f"Issued to {run.run_number} ({bom.name})",
        )

        var_pct, var_flagged = _compute_variance(planned_base, actual_base, bom.variance_tolerance_bps)
        db.add(
            ProductionRunMaterial(
                run_id=run.id,
                item_id=item.id,
                role="RAW_MATERIAL",
                planned_qty_base=planned_base,
                actual_qty_base=actual_base,
                wastage_qty_base=Decimal("0"),
                variance_pct=var_pct,
                variance_flagged=var_flagged,
                fifo_cost_paise=fifo_cost,
            )
        )

    db.flush()
    db.refresh(run)
    _recalculate_run_costs(db, run)
    record_audit(
        db,
        entity_type="PRODUCTION_RUN",
        entity_id=run.id,
        action="START",
        user=user,
        summary=f"Started {run.run_number} for {bom.finished_item.name} ({batch_count} batch, expected {expected_output} pkts)",
        after_state={"run_number": run.run_number, "batches": str(batch_count), "expected": str(expected_output)},
    )
    db.flush()
    return run


def complete_production_run(
    db: Session,
    *,
    run_id: int,
    actual_good_packets: Decimal,
    damaged_pouches: Decimal,
    cartons_used: Decimal,
    scrap_kg: Decimal,
    expiry_date: date | None,
    overheads: list[dict] | None,
    notes: str | None,
    user: User,
) -> ProductionRun:
    run = db.get(ProductionRun, run_id)
    if not run:
        raise ValueError("Production run not found")
    if run.status != "IN_PROGRESS":
        raise ValueError(f"Production run {run.run_number} is already {run.status}")

    good_pkts = to_decimal(actual_good_packets)
    dmg_pouches = to_decimal(damaged_pouches)
    cartons = to_decimal(cartons_used)
    scrap = to_decimal(scrap_kg)

    if good_pkts <= 0:
        raise ValueError("Actual good packets must be greater than zero")
    if dmg_pouches < 0 or cartons < 0 or scrap < 0:
        raise ValueError("Damaged pouches, cartons used, and scrap cannot be negative")

    bom = run.bom
    run.actual_good_packets = good_pkts
    run.damaged_pouches = dmg_pouches
    run.cartons_used = cartons
    run.scrap_kg = scrap
    if notes:
        run.notes = f"{run.notes}\n{notes}".strip() if run.notes else notes

    y_var_pct, y_var_flagged = _compute_variance(
        to_decimal(run.expected_output_packets), good_pkts, bom.variance_tolerance_bps
    )
    run.yield_variance_pct = y_var_pct
    run.yield_variance_flagged = y_var_flagged

    # Deduct packaging items per BOM
    for line in bom.lines:
        if line.line_type != "PACKAGING":
            continue
        item = line.item
        planned_base = convert_to_base_unit(
            line.qty_per_batch, line.unit, item.base_unit, item.packets_per_carton
        ) * to_decimal(run.batches)

        is_carton = "carton" in item.name.lower() or "ctn" in item.sku.lower()
        if is_carton:
            good_used = cartons
            wastage_used = Decimal("0")
        else:
            good_used = good_pkts
            wastage_used = dmg_pouches

        total_used = good_used + wastage_used
        total_fifo_cost = 0

        if good_used > 0:
            cost_good, _ = consume_stock_fifo(
                db,
                item=item,
                qty_base=good_used,
                movement_type="PRODUCTION_ISSUE",
                source_type="PRODUCTION_RUN",
                source_id=run.id,
                source_ref=run.run_number,
                user=user,
                notes=f"Packaging used in {run.run_number}",
            )
            total_fifo_cost += cost_good

        if wastage_used > 0:
            cost_waste, _ = consume_stock_fifo(
                db,
                item=item,
                qty_base=wastage_used,
                movement_type="PRODUCTION_WASTAGE",
                source_type="PRODUCTION_RUN",
                source_id=run.id,
                source_ref=run.run_number,
                user=user,
                notes=f"Damaged packaging in {run.run_number}",
            )
            total_fifo_cost += cost_waste

        var_pct, var_flagged = _compute_variance(planned_base, total_used, bom.variance_tolerance_bps)
        db.add(
            ProductionRunMaterial(
                run_id=run.id,
                item_id=item.id,
                role="PACKAGING",
                planned_qty_base=planned_base,
                actual_qty_base=total_used,
                wastage_qty_base=wastage_used,
                variance_pct=var_pct,
                variance_flagged=var_flagged,
                fifo_cost_paise=total_fifo_cost,
            )
        )

    if overheads:
        for ov in overheads:
            db.add(
                ProductionOverhead(
                    run_id=run.id,
                    category=ov["category"],
                    description=ov["description"],
                    amount_paise=int(ov["amount_paise"]),
                    allocation_rule="DIRECT_PER_RUN",
                    recorded_by=user.id,
                )
            )

    db.flush()
    db.refresh(run)
    _recalculate_run_costs(db, run)

    finished_item = run.finished_item
    exp_date = expiry_date
    if exp_date is None and finished_item.shelf_life_days:
        exp_date = run.run_date + timedelta(days=finished_item.shelf_life_days)

    out_batch, _ = receive_stock_batch(
        db,
        item=finished_item,
        qty_base=good_pkts,
        unit_cost_paise=run.cost_per_packet_paise,
        batch_number=run.run_number.replace("/", "-"),
        received_date=run.run_date,
        expiry_date=exp_date,
        movement_type="PRODUCTION_OUTPUT",
        source_type="PRODUCTION_RUN",
        source_id=run.id,
        source_ref=run.run_number,
        user=user,
        notes=f"Produced {good_pkts} good packets ({dmg_pouches} pouches damaged, {cartons} cartons)",
    )
    run.output_batch_id = out_batch.id
    run.status = "COMPLETED"
    run.completed_by = user.id
    run.completed_at = datetime.now(timezone.utc)

    record_audit(
        db,
        entity_type="PRODUCTION_RUN",
        entity_id=run.id,
        action="COMPLETE",
        user=user,
        summary=(
            f"Completed {run.run_number}: {good_pkts} good pkts "
            f"(yield var {y_var_pct}%), {dmg_pouches} damaged pouches, {cartons} cartons, "
            f"cost/pkt ₹{run.cost_per_packet_paise / 100:.2f}"
        ),
        after_state={
            "actual_good_packets": str(good_pkts),
            "damaged_pouches": str(dmg_pouches),
            "cartons_used": str(cartons),
            "yield_variance_pct": str(y_var_pct),
            "cost_per_packet_paise": run.cost_per_packet_paise,
        },
    )
    db.flush()
    return run


def add_run_overhead(
    db: Session,
    *,
    run_id: int,
    category: str,
    description: str,
    amount_paise: int,
    user: User,
) -> ProductionRun:
    run = db.get(ProductionRun, run_id)
    if not run:
        raise ValueError("Production run not found")
    if amount_paise <= 0:
        raise ValueError("Overhead amount must be positive")

    before = {
        "overhead_cost_paise": run.overhead_cost_paise,
        "total_cost_paise": run.total_cost_paise,
        "cost_per_packet_paise": run.cost_per_packet_paise,
    }
    ov = ProductionOverhead(
        run_id=run.id,
        category=category,
        description=description,
        amount_paise=amount_paise,
        allocation_rule="DIRECT_PER_RUN",
        recorded_by=user.id,
    )
    db.add(ov)
    db.flush()
    db.refresh(run)
    _recalculate_run_costs(db, run)

    record_audit(
        db,
        entity_type="PRODUCTION_RUN",
        entity_id=run.id,
        action="ADD_OVERHEAD",
        user=user,
        summary=f"Added {category} overhead ₹{amount_paise / 100:.2f} ({description}) to {run.run_number}",
        before_state=before,
        after_state={
            "overhead_cost_paise": run.overhead_cost_paise,
            "total_cost_paise": run.total_cost_paise,
            "cost_per_packet_paise": run.cost_per_packet_paise,
        },
    )
    db.flush()
    return run
