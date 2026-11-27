from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    # Roles: salesman, admin, production, accountant, owner
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Item(Base):
    __tablename__ = "items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sku: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    # RAW_MATERIAL | PACKAGING | FINISHED_GOOD
    base_unit: Mapped[str] = mapped_column(String(24), nullable=False)
    # kg | litre | piece | packet
    pack_weight_grams: Mapped[int | None] = mapped_column(Integer, nullable=True)
    packets_per_carton: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hsn_code: Mapped[str] = mapped_column(String(16), nullable=False, default="21069099")
    gst_rate_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=500)  # 500 = 5.00%
    selling_price_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    standard_cost_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    reorder_level: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    shelf_life_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, unique=True)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    state_name: Mapped[str] = mapped_column(String(64), nullable=False, default="Tamil Nadu")
    state_code: Mapped[str] = mapped_column(String(4), nullable=False, default="33")
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Customer(Base):
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, unique=True)
    customer_type: Mapped[str] = mapped_column(String(24), nullable=False, default="RETAILER")
    # RETAILER | DISTRIBUTOR
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    state_name: Mapped[str] = mapped_column(String(64), nullable=False)
    state_code: Mapped[str] = mapped_column(String(4), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    email: Mapped[str | None] = mapped_column(String(120), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    assigned_salesman_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    credit_limit_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=5000000)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    assigned_salesman: Mapped[User | None] = relationship("User", foreign_keys=[assigned_salesman_id])


class CustomerPrice(Base):
    __tablename__ = "customer_prices"
    __table_args__ = (UniqueConstraint("customer_id", "item_id", name="uq_customer_item_price"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    special_price_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    min_qty: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("1"))
    scheme_note: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class BOM(Base):
    __tablename__ = "boms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    recipe_group: Mapped[str] = mapped_column(String(64), nullable=False, default="DEFAULT")
    finished_item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    expected_yield_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    variance_tolerance_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=300)  # 3.00%
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    finished_item: Mapped[Item] = relationship("Item", foreign_keys=[finished_item_id])
    lines: Mapped[list["BOMLine"]] = relationship(
        "BOMLine", back_populates="bom", cascade="all, delete-orphan", order_by="BOMLine.id"
    )


class BOMLine(Base):
    __tablename__ = "bom_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bom_id: Mapped[int] = mapped_column(ForeignKey("boms.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    qty_per_batch: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit: Mapped[str] = mapped_column(String(24), nullable=False)
    line_type: Mapped[str] = mapped_column(String(24), nullable=False)  # RAW_MATERIAL | PACKAGING

    bom: Mapped[BOM] = relationship("BOM", back_populates="lines")
    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class StockBatch(Base):
    __tablename__ = "stock_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_number: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    received_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    initial_qty: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    remaining_qty: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[int] = mapped_column(Integer, nullable=False)
    source_ref: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class StockLedgerEntry(Base):
    __tablename__ = "stock_ledger"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False, index=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("stock_batches.id"), nullable=True, index=True)
    movement_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    # OPENING | PURCHASE | PRODUCTION_ISSUE | PRODUCTION_WASTAGE | PRODUCTION_OUTPUT | DISPATCH | SALES_RETURN | ADJUSTMENT
    qty_delta: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    total_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[int] = mapped_column(Integer, nullable=False)
    source_ref: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])
    batch: Mapped[StockBatch | None] = relationship("StockBatch", foreign_keys=[batch_id])


class Purchase(Base):
    __tablename__ = "purchases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    purchase_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"), nullable=False)
    supplier_invoice_no: Mapped[str] = mapped_column(String(64), nullable=False)
    purchase_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    subtotal_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    tax_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    supplier: Mapped[Supplier] = relationship("Supplier", foreign_keys=[supplier_id])
    lines: Mapped[list["PurchaseLine"]] = relationship(
        "PurchaseLine", back_populates="purchase", cascade="all, delete-orphan"
    )


class PurchaseLine(Base):
    __tablename__ = "purchase_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id", ondelete="CASCADE"), nullable=False)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    qty_input: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit_input: Mapped[str] = mapped_column(String(24), nullable=False)
    qty_base: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    rate_per_base_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    gst_rate_bps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    line_taxable_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    line_tax_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    line_total_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    batch_number: Mapped[str] = mapped_column(String(64), nullable=False)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("stock_batches.id"), nullable=True)

    purchase: Mapped[Purchase] = relationship("Purchase", back_populates="lines")
    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class ProductionRun(Base):
    __tablename__ = "production_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    bom_id: Mapped[int] = mapped_column(ForeignKey("boms.id"), nullable=False)
    finished_item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    run_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    batches: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    expected_output_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    actual_good_packets: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    damaged_pouches: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    cartons_used: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    scrap_kg: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    yield_variance_pct: Mapped[Decimal | None] = mapped_column(Numeric(10, 4), nullable=True)
    yield_variance_flagged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    material_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    packaging_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    overhead_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    cost_per_packet_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    standard_cost_per_packet_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    status: Mapped[str] = mapped_column(String(24), nullable=False, default="IN_PROGRESS", index=True)
    # IN_PROGRESS | COMPLETED
    output_batch_id: Mapped[int | None] = mapped_column(ForeignKey("stock_batches.id"), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    bom: Mapped[BOM] = relationship("BOM", foreign_keys=[bom_id])
    finished_item: Mapped[Item] = relationship("Item", foreign_keys=[finished_item_id])
    materials: Mapped[list["ProductionRunMaterial"]] = relationship(
        "ProductionRunMaterial", back_populates="run", cascade="all, delete-orphan"
    )
    overheads: Mapped[list["ProductionOverhead"]] = relationship(
        "ProductionOverhead", back_populates="run", cascade="all, delete-orphan"
    )


class ProductionRunMaterial(Base):
    __tablename__ = "production_run_materials"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("production_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    role: Mapped[str] = mapped_column(String(24), nullable=False)  # RAW_MATERIAL | PACKAGING
    planned_qty_base: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    actual_qty_base: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    wastage_qty_base: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    variance_pct: Mapped[Decimal] = mapped_column(Numeric(10, 4), nullable=False, default=Decimal("0"))
    variance_flagged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fifo_cost_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    run: Mapped[ProductionRun] = relationship("ProductionRun", back_populates="materials")
    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class ProductionOverhead(Base):
    __tablename__ = "production_overheads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("production_runs.id", ondelete="CASCADE"), nullable=True, index=True)
    overhead_month: Mapped[str | None] = mapped_column(String(7), nullable=True)  # YYYY-MM for shared monthly pools
    category: Mapped[str] = mapped_column(String(32), nullable=False)  # LABOUR | GAS_POWER | OTHER
    description: Mapped[str] = mapped_column(String(160), nullable=False)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    allocation_rule: Mapped[str] = mapped_column(String(48), nullable=False, default="DIRECT_PER_RUN")
    recorded_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    run: Mapped[ProductionRun | None] = relationship("ProductionRun", back_populates="overheads")


class SalesOrder(Base):
    __tablename__ = "sales_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    client_order_id: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    salesman_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    order_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="SUBMITTED", index=True)
    # SUBMITTED | APPROVED | REJECTED | INVOICED | PARTIALLY_DISPATCHED | DISPATCHED
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_offline: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    customer: Mapped[Customer] = relationship("Customer", foreign_keys=[customer_id])
    salesman: Mapped[User] = relationship("User", foreign_keys=[salesman_id])
    lines: Mapped[list["SalesOrderLine"]] = relationship(
        "SalesOrderLine", back_populates="order", cascade="all, delete-orphan"
    )


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("sales_orders.id", ondelete="CASCADE"), nullable=False)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    qty_input: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit_input: Mapped[str] = mapped_column(String(24), nullable=False, default="packet")
    qty_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    unit_price_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    gst_rate_bps: Mapped[int] = mapped_column(Integer, nullable=False)

    order: Mapped[SalesOrder] = relationship("SalesOrder", back_populates="lines")
    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    financial_year: Mapped[str] = mapped_column(String(16), nullable=False)
    order_id: Mapped[int] = mapped_column(ForeignKey("sales_orders.id"), nullable=False, unique=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    place_of_supply_state: Mapped[str] = mapped_column(String(64), nullable=False)
    place_of_supply_code: Mapped[str] = mapped_column(String(4), nullable=False)
    is_interstate: Mapped[bool] = mapped_column(Boolean, nullable=False)

    taxable_value_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    cgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    sgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    igst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    paid_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    status: Mapped[str] = mapped_column(String(24), nullable=False, default="POSTED", index=True)
    # POSTED | PARTIALLY_PAID | PAID | CANCELLED
    dispatch_status: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING")
    # PENDING | PARTIAL | DISPATCHED
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    order: Mapped[SalesOrder] = relationship("SalesOrder", foreign_keys=[order_id])
    customer: Mapped[Customer] = relationship("Customer", foreign_keys=[customer_id])
    lines: Mapped[list["InvoiceLine"]] = relationship(
        "InvoiceLine", back_populates="invoice", cascade="all, delete-orphan"
    )
    credit_notes: Mapped[list["CreditNote"]] = relationship("CreditNote", back_populates="invoice")
    dispatches: Mapped[list["Dispatch"]] = relationship("Dispatch", back_populates="invoice")
    payments: Mapped[list["Payment"]] = relationship("Payment", back_populates="invoice")


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    hsn_code: Mapped[str] = mapped_column(String(16), nullable=False)
    qty_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)
    dispatched_qty_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("0"))
    unit_price_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    taxable_value_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    gst_rate_bps: Mapped[int] = mapped_column(Integer, nullable=False)
    cgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    sgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    igst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)

    invoice: Mapped[Invoice] = relationship("Invoice", back_populates="lines")
    item: Mapped[Item] = relationship("Item", foreign_keys=[item_id])


class CreditNote(Base):
    __tablename__ = "credit_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    credit_note_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id"), nullable=False, index=True)
    credit_date: Mapped[date] = mapped_column(Date, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    taxable_value_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    cgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    sgst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    igst_paise: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    restock_returned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    issued_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship("Invoice", back_populates="credit_notes")


class Dispatch(Base):
    __tablename__ = "dispatches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dispatch_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id"), nullable=False, index=True)
    dispatch_date: Mapped[date] = mapped_column(Date, nullable=False)
    vehicle_or_courier: Mapped[str | None] = mapped_column(String(120), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    dispatched_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship("Invoice", back_populates="dispatches")
    lines: Mapped[list["DispatchLine"]] = relationship(
        "DispatchLine", back_populates="dispatch", cascade="all, delete-orphan"
    )


class DispatchLine(Base):
    __tablename__ = "dispatch_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dispatch_id: Mapped[int] = mapped_column(ForeignKey("dispatches.id", ondelete="CASCADE"), nullable=False)
    invoice_line_id: Mapped[int] = mapped_column(ForeignKey("invoice_lines.id"), nullable=False)
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id"), nullable=False)
    batch_id: Mapped[int] = mapped_column(ForeignKey("stock_batches.id"), nullable=False)
    qty_packets: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)

    dispatch: Mapped[Dispatch] = relationship("Dispatch", back_populates="lines")
    batch: Mapped[StockBatch] = relationship("StockBatch", foreign_keys=[batch_id])


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    payment_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), nullable=False, index=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id"), nullable=False, index=True)
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    mode: Mapped[str] = mapped_column(String(24), nullable=False, default="UPI")  # CASH | UPI | BANK_TRANSFER | CHEQUE
    reference_no: Mapped[str | None] = mapped_column(String(80), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    invoice: Mapped[Invoice] = relationship("Invoice", back_populates="payments")
    customer: Mapped[Customer] = relationship("Customer", foreign_keys=[customer_id])


class DocumentSequence(Base):
    __tablename__ = "document_sequences"
    __table_args__ = (UniqueConstraint("doc_type", "financial_year", name="uq_doc_type_fy"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_type: Mapped[str] = mapped_column(String(16), nullable=False)
    financial_year: Mapped[str] = mapped_column(String(16), nullable=False)
    last_number: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entity_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    entity_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)
    user_role: Mapped[str] = mapped_column(String(32), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    before_state: Mapped[str | None] = mapped_column(Text, nullable=True)
    after_state: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    revoked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
