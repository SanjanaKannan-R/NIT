from decimal import Decimal

from app.utils.money import to_decimal

UNIT_ALIASES = {
    "kg": "kg",
    "kgs": "kg",
    "kilogram": "kg",
    "kilograms": "kg",
    "g": "g",
    "gm": "g",
    "gms": "g",
    "gram": "g",
    "grams": "g",
    "l": "litre",
    "ltr": "litre",
    "litre": "litre",
    "litres": "litre",
    "liter": "litre",
    "liters": "litre",
    "ml": "ml",
    "millilitre": "ml",
    "milliliter": "ml",
    "pc": "piece",
    "pcs": "piece",
    "piece": "piece",
    "pieces": "piece",
    "nos": "piece",
    "pkt": "packet",
    "pkts": "packet",
    "packet": "packet",
    "packets": "packet",
    "ctn": "carton",
    "carton": "carton",
    "cartons": "carton",
    "box": "carton",
    "boxes": "carton",
}


def normalize_unit(unit: str) -> str:
    cleaned = unit.strip().lower()
    if cleaned not in UNIT_ALIASES:
        raise ValueError(f"Unsupported unit: '{unit}'")
    return UNIT_ALIASES[cleaned]


def convert_to_base_unit(
    qty: Decimal | int | float | str,
    from_unit: str,
    base_unit: str,
    packets_per_carton: int | None = None,
) -> Decimal:
    """Convert any compatible quantity into the item's canonical base_unit using exact Decimal arithmetic."""
    q = to_decimal(qty)
    src = normalize_unit(from_unit)
    dst = normalize_unit(base_unit)

    if src == dst:
        return q

    # Mass conversions
    if src == "g" and dst == "kg":
        return q / Decimal("1000")
    if src == "kg" and dst == "g":
        return q * Decimal("1000")

    # Volume conversions
    if src == "ml" and dst == "litre":
        return q / Decimal("1000")
    if src == "litre" and dst == "ml":
        return q * Decimal("1000")

    # Count / packaging conversions
    if src == "carton" and dst == "packet":
        if not packets_per_carton or packets_per_carton <= 0:
            raise ValueError("packets_per_carton is required to convert cartons to packets")
        return q * Decimal(packets_per_carton)
    if src == "packet" and dst == "carton":
        if not packets_per_carton or packets_per_carton <= 0:
            raise ValueError("packets_per_carton is required to convert packets to cartons")
        return q / Decimal(packets_per_carton)

    # Piece <-> Packet equivalence when base unit is piece or packet
    if {src, dst} == {"piece", "packet"}:
        return q
    if src == "carton" and dst == "piece":
        if not packets_per_carton or packets_per_carton <= 0:
            raise ValueError("packets_per_carton is required to convert cartons to pieces")
        return q * Decimal(packets_per_carton)

    raise ValueError(f"Incompatible unit conversion from '{from_unit}' to '{base_unit}'")
