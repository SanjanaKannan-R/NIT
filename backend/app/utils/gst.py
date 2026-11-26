from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.config import settings
from app.utils.money import round_half_up_int, to_decimal


def get_indian_financial_year(on_date: date | None = None) -> str:
    """Return Indian FY string e.g. '2026-27' (April 1 to March 31)."""
    d = on_date or date.today()
    start_year = d.year if d.month >= 4 else d.year - 1
    end_year_short = (start_year + 1) % 100
    return f"{start_year}-{end_year_short:02d}"


@dataclass(frozen=True)
class GSTBreakdown:
    taxable_value_paise: int
    gst_rate_bps: int
    is_interstate: bool
    cgst_paise: int
    sgst_paise: int
    igst_paise: int
    total_paise: int


def calculate_line_gst(
    qty: Decimal,
    unit_price_paise: int,
    gst_rate_bps: int,
    customer_state_code: str,
    factory_state_code: str | None = None,
) -> GSTBreakdown:
    """Calculate exact integer-paisa GST breakdown based on Place of Supply."""
    f_code = (factory_state_code or settings.factory_state_code).strip()
    c_code = customer_state_code.strip()
    is_interstate = c_code != f_code

    taxable = round_half_up_int(to_decimal(qty) * Decimal(unit_price_paise))

    if is_interstate:
        igst = round_half_up_int(Decimal(taxable) * Decimal(gst_rate_bps) / Decimal("10000"))
        cgst = 0
        sgst = 0
    else:
        # Split GST equally between CGST and SGST
        half_bps = Decimal(gst_rate_bps) / Decimal("2")
        cgst = round_half_up_int(Decimal(taxable) * half_bps / Decimal("10000"))
        sgst = round_half_up_int(Decimal(taxable) * half_bps / Decimal("10000"))
        igst = 0

    total = taxable + cgst + sgst + igst
    return GSTBreakdown(
        taxable_value_paise=taxable,
        gst_rate_bps=gst_rate_bps,
        is_interstate=is_interstate,
        cgst_paise=cgst,
        sgst_paise=sgst,
        igst_paise=igst,
        total_paise=total,
    )
