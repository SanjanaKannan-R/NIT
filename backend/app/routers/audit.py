from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import AuditLog, User

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("")
def list_audit_logs(
    limit: int = Query(default=150, ge=1, le=500),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "accountant", "owner")),
):
    logs = db.execute(select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)).scalars().all()
    return [
        {
            "id": log.id,
            "entity_type": log.entity_type,
            "entity_id": log.entity_id,
            "action": log.action,
            "username": log.username,
            "user_role": log.user_role,
            "summary": log.summary,
            "before_state": log.before_state,
            "after_state": log.after_state,
            "created_at": log.created_at.isoformat(),
        }
        for log in logs
    ]
