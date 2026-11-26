import argparse
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.database import Base, SessionLocal, engine
from app.models import BOM, BOMLine, Customer, CustomerPrice, Item, Supplier, User
from app.services.inventory import receive_stock_batch


def seed_database(db: Session, reset: bool = False) -> None:
    if reset:
        Base.metadata.drop_all(bind=engine)
        Base.metadata.create_all(bind=engine)

    existing_user = db.execute(select(User).limit(1)).scalar_one_or_none()
    if existing_user is not None and not reset:
        return

    demo_pw = hash_password("demo123")
    salesman_a = User(username="salesman_a", full_name="Salesman A (Karthik)", role="salesman", password_hash=demo_pw)
    salesman_b = User(username="salesman_b", full_name="Salesman B (Priya)", role="salesman", password_hash=demo_pw)
    admin = User(username="admin", full_name="Factory Admin (Meena)", role="admin", password_hash=demo_pw)
    production = User(
        username="production", full_name="Production Supervisor (Murugan)", role="production", password_hash=demo_pw
    )
    auditor = User(
        username="auditor", full_name="External Auditor (CA Sundaram)", role="accountant", password_hash=demo_pw
    )
    owner = User(username="owner", full_name="Factory Owner (Ramesh)", role="owner", password_hash=demo_pw)

    db.add_all([salesman_a, salesman_b, admin, production, auditor, owner])
    db.flush()

    # Suppliers
    sup_mills = Supplier(
        name="Cauvery Agro Mills",
        gstin="33AAACC4455D1Z8",
        state_name="Tamil Nadu",
        state_code="33",
        phone="+91 431 240 8899",
        address="Gandhi Market Road, Tiruchirappalli, TN",
    )
    sup_pack = Supplier(
        name="Trichy Flexi Packaging",
        gstin="33AABCT9988F1Z1",
        state_name="Tamil Nadu",
        state_code="33",
        phone="+91 431 241 7766",
        address="SIDCO Industrial Estate, Tiruchirappalli, TN",
    )
    db.add_all([sup_mills, sup_pack])
    db.flush()

    # Customers from Section 5
    retailer_a = Customer(
        name="Retailer A",
        customer_type="RETAILER",
        gstin=None,
        state_name="Tamil Nadu",
        state_code="33",
        phone="+91 98424 11101",
        email="retailera@example.com",
        address="18 Big Bazaar Street, Tiruchirappalli, Tamil Nadu 620008",
        assigned_salesman_id=salesman_a.id,
    )
    distributor_b = Customer(
        name="Distributor B",
        customer_type="DISTRIBUTOR",
        gstin="29AABCD5678E1Z2",
        state_name="Karnataka",
        state_code="29",
        phone="+91 98450 22202",
        email="distributorb@example.com",
        address="42 APMC Yard, Yeshwanthpur, Bengaluru, Karnataka 560022",
        assigned_salesman_id=salesman_b.id,
    )
    db.add_all([retailer_a, distributor_b])
    db.flush()

    # Items (Section 5 master data)
    flour = Item(
        sku="RM-FLOUR",
        name="Flour",
        category="RAW_MATERIAL",
        base_unit="kg",
        hsn_code="11010000",
        gst_rate_bps=0,
        standard_cost_paise=4200,  # ₹42.00
        reorder_level=Decimal("50"),
        shelf_life_days=180,
    )
    oil = Item(
        sku="RM-OIL",
        name="Cooking oil",
        category="RAW_MATERIAL",
        base_unit="litre",
        hsn_code="15121910",
        gst_rate_bps=500,
        standard_cost_paise=14000,  # ₹140.00
        reorder_level=Decimal("20"),
        shelf_life_days=180,
    )
    spice = Item(
        sku="RM-SPICE",
        name="Salt and spice mix",
        category="RAW_MATERIAL",
        base_unit="kg",
        hsn_code="09109990",
        gst_rate_bps=500,
        standard_cost_paise=20000,  # ₹200.00
        reorder_level=Decimal("2"),
        shelf_life_days=180,
    )
    pouch_200 = Item(
        sku="PKG-POUCH-200",
        name="200 g pouch",
        category="PACKAGING",
        base_unit="piece",
        hsn_code="39232990",
        gst_rate_bps=1800,
        standard_cost_paise=250,  # ₹2.50
        reorder_level=Decimal("250"),
    )
    carton = Item(
        sku="PKG-CARTON-20",
        name="Carton (holds 20 packets)",
        category="PACKAGING",
        base_unit="piece",
        packets_per_carton=20,
        hsn_code="48191010",
        gst_rate_bps=1800,
        standard_cost_paise=1500,  # ₹15.00
        reorder_level=Decimal("15"),
    )
    murukku_200 = Item(
        sku="FG-MURUKKU-200",
        name="Murukku 200 g",
        category="FINISHED_GOOD",
        base_unit="packet",
        pack_weight_grams=200,
        packets_per_carton=20,
        hsn_code="21069099",
        gst_rate_bps=500,  # 5% GST
        selling_price_paise=5000,  # ₹50.00 before tax
        standard_cost_paise=2885,  # ₹28.85 reference standard cost (incl. sample overheads)
        reorder_level=Decimal("60"),
        shelf_life_days=45,
    )

    db.add_all([flour, oil, spice, pouch_200, carton, murukku_200])
    db.flush()

    # BOM for Murukku 200 g (1 batch = 200 packets expected)
    bom = BOM(
        code="BOM-MURUKKU-200",
        name="Murukku 200 g (200-Packet Batch)",
        recipe_group="MURUKKU_TRADITIONAL",
        finished_item_id=murukku_200.id,
        expected_yield_packets=Decimal("200"),
        variance_tolerance_bps=300,  # 3%
    )
    db.add(bom)
    db.flush()

    db.add_all(
        [
            BOMLine(bom_id=bom.id, item_id=flour.id, qty_per_batch=Decimal("40"), unit="kg", line_type="RAW_MATERIAL"),
            BOMLine(bom_id=bom.id, item_id=oil.id, qty_per_batch=Decimal("10"), unit="litre", line_type="RAW_MATERIAL"),
            BOMLine(
                bom_id=bom.id, item_id=spice.id, qty_per_batch=Decimal("1.2"), unit="kg", line_type="RAW_MATERIAL"
            ),
            BOMLine(
                bom_id=bom.id, item_id=pouch_200.id, qty_per_batch=Decimal("200"), unit="piece", line_type="PACKAGING"
            ),
            BOMLine(
                bom_id=bom.id, item_id=carton.id, qty_per_batch=Decimal("10"), unit="piece", line_type="PACKAGING"
            ),
        ]
    )

    # Opening Stock via Ledger + Batches (Section 5 exact opening quantities & rates)
    today = date.today()
    opening_date = today - timedelta(days=1)

    receive_stock_batch(
        db,
        item=flour,
        qty_base=Decimal("100"),
        unit_cost_paise=4200,
        batch_number="OPN-FLOUR-01",
        received_date=opening_date,
        expiry_date=opening_date + timedelta(days=180),
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=flour.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: Flour 100 kg @ Rs 42/kg",
    )
    receive_stock_batch(
        db,
        item=oil,
        qty_base=Decimal("30"),
        unit_cost_paise=14000,
        batch_number="OPN-OIL-01",
        received_date=opening_date,
        expiry_date=opening_date + timedelta(days=180),
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=oil.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: Cooking oil 30 L @ Rs 140/L",
    )
    receive_stock_batch(
        db,
        item=spice,
        qty_base=Decimal("5"),
        unit_cost_paise=20000,
        batch_number="OPN-SPICE-01",
        received_date=opening_date,
        expiry_date=opening_date + timedelta(days=180),
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=spice.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: Spice mix 5 kg @ Rs 200/kg",
    )
    receive_stock_batch(
        db,
        item=pouch_200,
        qty_base=Decimal("500"),
        unit_cost_paise=250,
        batch_number="OPN-POUCH-01",
        received_date=opening_date,
        expiry_date=None,
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=pouch_200.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: 200g pouches 500 pcs @ Rs 2.50",
    )
    receive_stock_batch(
        db,
        item=carton,
        qty_base=Decimal("30"),
        unit_cost_paise=1500,
        batch_number="OPN-CARTON-01",
        received_date=opening_date,
        expiry_date=None,
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=carton.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: Cartons 30 pcs @ Rs 15",
    )
    receive_stock_batch(
        db,
        item=murukku_200,
        qty_base=Decimal("50"),
        unit_cost_paise=2885,
        batch_number="OPN-MRK200-01",
        received_date=opening_date,
        expiry_date=opening_date + timedelta(days=30),  # Earlier expiry than new production (45d) for FEFO demo
        movement_type="OPENING",
        source_type="OPENING_BALANCE",
        source_id=murukku_200.id,
        source_ref="OPENING-2026",
        user=admin,
        notes="Section 5 opening stock: Finished Murukku 200g 50 packets",
    )

    db.commit()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed Section 5 benchmark master data")
    parser.add_argument("--reset", action="store_true", help="Drop and recreate tables before seeding")
    args = parser.parse_args()

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as session:
        seed_database(session, reset=args.reset)
    print("Seed completed successfully (Section 5 master data ready).")
