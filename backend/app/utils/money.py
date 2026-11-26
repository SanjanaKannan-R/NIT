from decimal import Decimal, ROUND_HALF_UP


def to_decimal(value: Decimal | int | float | str) -> Decimal:
    """Convert numeric input safely via string to Decimal without float drift."""
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round_half_up_int(value: Decimal) -> int:
    """Round a Decimal to the nearest integer using standard commercial half-up rounding."""
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def rupees_to_paise(rupees: Decimal | int | str) -> int:
    """Convert rupee amount to integer paise cleanly."""
    dec = to_decimal(rupees)
    return round_half_up_int(dec * Decimal("100"))


def paise_to_rupees(paise: int) -> Decimal:
    """Convert integer paise to exact Decimal rupees (2 decimal places)."""
    return (Decimal(paise) / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def format_inr(paise: int) -> str:
    """Format integer paise as Indian Rupees string."""
    sign = "-" if paise < 0 else ""
    abs_val = abs(paise)
    rupees = abs_val // 100
    rem_paise = abs_val % 100
    s = str(rupees)
    if len(s) > 3:
        last3 = s[-3:]
        rest = s[:-3]
        groups = []
        while len(rest) > 2:
            groups.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.append(rest)
        formatted_rupees = ",".join(reversed(groups)) + "," + last3
    else:
        formatted_rupees = s
    return f"{sign}₹{formatted_rupees}.{rem_paise:02d}"


def compute_line_cost_paise(qty: Decimal, rate_per_unit_paise: int) -> int:
    """Multiply Decimal quantity by integer paise rate and round half-up to integer paise."""
    return round_half_up_int(to_decimal(qty) * Decimal(rate_per_unit_paise))
