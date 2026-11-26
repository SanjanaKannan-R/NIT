from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import ProductionRun, User
from app.schemas import OverheadIn, ProductionRunCompleteIn, ProductionRunStartIn
from app.services.planning import get_production_plan_from_pending_orders
from app.services.production import add_run_overhead, complete_production_run, start_production_run

router = APIRouter(prefix="/api/production", tags=["production"])


def _serialize_run(r: ProductionRun) -> dict:
    selling_price = r.finished_item.selling_price_paise or 0
    margin_paise = selling_price - r.cost_per_packet_paise if r.cost_per_packet_paise > 0 else 0
    margin_pct = round((margin_paise / selling_price) * 100, 2) if selling_price > 0 and r.cost_per_packet_paise > 0 else 0.0
    return {
        "id": r.id,
        "run_number": r.run_number,
        "bom_id": r.bom_id,
        "bom_name": r.bom.name,
        "finished_item_id": r.finished_item_id,
        "finished_item_name": r.finished_item.name,
        "run_date": r.run_date.isoformat(),
        "batches": str(r.batches),
        "expected_output_packets": str(r.expected_output_packets),
        "actual_good_packets": str(r.actual_good_packets) if r.actual_good_packets is not None else None,
        "damaged_pouches": str(r.damaged_pouches),
        "cartons_used": str(r.cartons_used),
        "scrap_kg": str(r.scrap_kg),
        "yield_variance_pct": str(r.yield_variance_pct) if r.yield_variance_pct is not None else None,
        "yield_variance_flagged": r.yield_variance_flagged,
        "material_cost_paise": r.material_cost_paise,
        "packaging_cost_paise": r.packaging_cost_paise,
        "overhead_cost_paise": r.overhead_cost_paise,
        "total_cost_paise": r.total_cost_paise,
        "cost_per_packet_paise": r.cost_per_packet_paise,
        "standard_cost_per_packet_paise": r.standard_cost_per_packet_paise,
        "selling_price_paise": selling_price,
        "margin_per_packet_paise": margin_paise,
        "margin_pct": margin_pct,
        "status": r.status,
        "notes": r.notes,
        "materials": [
            {
                "id": m.id,
                "item_id": m.item_id,
                "item_name": m.item.name,
                "base_unit": m.item.base_unit,
                "role": m.role,
                "planned_qty_base": str(m.planned_qty_base),
                "actual_qty_base": str(m.actual_qty_base),
                "wastage_qty_base": str(m.wastage_qty_base),
                "variance_pct": str(m.variance_pct),
                "variance_flagged": m.variance_flagged,
                "fifo_cost_paise": m.fifo_cost_paise,
            }
            for m in r.materials
        ],
        "overheads": [
            {
                "id": o.id,
                "category": o.category,
                "description": o.description,
                "amount_paise": o.amount_paise,
                "allocation_rule": o.allocation_rule,
            }
            for o in r.overheads
        ],
    }


@router.get("/runs")
def list_runs(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "accountant", "owner")),
):
    runs = db.execute(select(ProductionRun).order_by(ProductionRun.id.desc())).scalars().all()
    return [_serialize_run(r) for r in runs]


@router.post("/runs/start", status_code=201)
def api_start_run(
    payload: ProductionRunStartIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production")),
):
    try:
        run = start_production_run(
            db,
            bom_id=payload.bom_id,
            batches=payload.batches,
            raw_material_issues=[m.model_dump() for m in payload.raw_materials] if payload.raw_materials else None,
            run_date=payload.run_date,
            notes=payload.notes,
            user=user,
        )
        db.commit()
        db.refresh(run)
        return _serialize_run(run)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/runs/{run_id}/complete")
def api_complete_run(
    run_id: int,
    payload: ProductionRunCompleteIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production")),
):
    try:
        run = complete_production_run(
            db,
            run_id=run_id,
            actual_good_packets=payload.actual_good_packets,
            damaged_pouches=payload.damaged_pouches,
            cartons_used=payload.cartons_used,
            scrap_kg=payload.scrap_kg,
            expiry_date=payload.expiry_date,
            overheads=[o.model_dump() for o in payload.overheads] if payload.overheads else None,
            notes=payload.notes,
            user=user,
        )
        db.commit()
        db.refresh(run)
        return _serialize_run(run)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/runs/{run_id}/overheads")
def api_add_overhead(
    run_id: int,
    payload: OverheadIn,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production")),
):
    try:
        run = add_run_overhead(
            db,
            run_id=run_id,
            category=payload.category,
            description=payload.description,
            amount_paise=payload.amount_paise,
            user=user,
        )
        db.commit()
        db.refresh(run)
        return _serialize_run(run)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/plan")
def api_production_plan(
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "production", "owner", "accountant")),
):
    plan = get_production_plan_from_pending_orders(db)
    return [
        {
            **row,
            "available_stock_packets": str(row["available_stock_packets"]),
            "pending_order_demand_packets": str(row["pending_order_demand_packets"]),
            "net_deficit_packets": str(row["net_deficit_packets"]),
            "expected_yield_per_batch": str(row["expected_yield_per_batch"]),
            "planned_output_packets": str(row["planned_output_packets"]),
        }
        for row in plan
    ]
