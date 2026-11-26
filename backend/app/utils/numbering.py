from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DocumentSequence
from app.utils.gst import get_indian_financial_year


def next_document_number(db: Session, doc_type: str, on_date: date | None = None) -> tuple[str, str]:
    """Generate sequential FY-scoped document numbers e.g. ('INV/2026-27/0001', '2026-27')."""
    fy = get_indian_financial_year(on_date)
    seq = db.execute(
        select(DocumentSequence).where(
            DocumentSequence.doc_type == doc_type,
            DocumentSequence.financial_year == fy,
        )
    ).scalar_one_or_none()

    if seq is None:
        seq = DocumentSequence(doc_type=doc_type, financial_year=fy, last_number=1)
        db.add(seq)
        db.flush()
    else:
        seq.last_number += 1
        db.flush()

    return f"{doc_type}/{fy}/{seq.last_number:04d}", fy
