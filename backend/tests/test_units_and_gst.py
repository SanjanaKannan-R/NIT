from datetime import date
from decimal import Decimal
import pytest

from app.utils.gst import calculate_line_gst, get_indian_financial_year
from app.utils.money import format_inr, rupees_to_paise
from app.utils.units import convert_to_base_unit


def test_unit_conversions():
    assert convert_to_base_unit(500, "g", "kg") == Decimal("0.5")
    assert convert_to_base_unit(Decimal("1.25"), "kg", "g") == Decimal("1250")
    assert convert_to_base_unit(500, "ml", "litre") == Decimal("0.5")
    assert convert_to_base_unit(3, "carton", "packet", packets_per_carton=20) == Decimal("60")
    assert convert_to_base_unit(40, "packet", "carton", packets_per_carton=20) == Decimal("2")
    with pytest.raises(ValueError):
        convert_to_base_unit(10, "kg", "litre")


def test_indian_financial_year_boundaries():
    assert get_indian_financial_year(date(2026, 3, 31)) == "2025-26"
    assert get_indian_financial_year(date(2026, 4, 1)) == "2026-27"
    assert get_indian_financial_year(date(2026, 11, 26)) == "2026-27"


def test_gst_integer_paisa_math():
    # Intra-state Tamil Nadu (33): 150 * Rs 50 = Rs 7500 + 2.5% CGST + 2.5% SGST
    intra = calculate_line_gst(Decimal("150"), 5000, 500, "33", "33")
    assert intra.is_interstate is False
    assert intra.taxable_value_paise == 750000
    assert intra.cgst_paise == 18750
    assert intra.sgst_paise == 18750
    assert intra.igst_paise == 0
    assert intra.total_paise == 787500

    # Inter-state Karnataka (29): 120 * Rs 50 = Rs 6000 + 5% IGST
    inter = calculate_line_gst(Decimal("120"), 5000, 500, "29", "33")
    assert inter.is_interstate is True
    assert inter.taxable_value_paise == 600000
    assert inter.cgst_paise == 0
    assert inter.sgst_paise == 0
    assert inter.igst_paise == 30000
    assert inter.total_paise == 630000


def test_money_formatting():
    assert rupees_to_paise("187.50") == 18750
    assert format_inr(787500) == "₹7,875.00"
    assert format_inr(123456789) == "₹12,34,567.89"
