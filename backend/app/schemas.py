from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str

    model_config = {"from_attributes": True}


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ItemCreate(BaseModel):
    sku: str
    name: str
    category: str  # RAW_MATERIAL | PACKAGING | FINISHED_GOOD
    base_unit: str
    pack_weight_grams: int | None = None
    packets_per_carton: int | None = None
    hsn_code: str = "21069099"
    gst_rate_bps: int = 500
    selling_price_paise: int | None = None
    standard_cost_paise: int | None = None
    reorder_level: Decimal = Decimal("0")
    shelf_life_days: int | None = None


class CustomerCreate(BaseModel):
    name: str
    customer_type: str = "RETAILER"
    gstin: str | None = None
    state_name: str
    state_code: str
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    assigned_salesman_id: int | None = None


class SupplierCreate(BaseModel):
    name: str
    gstin: str | None = None
    state_name: str = "Tamil Nadu"
    state_code: str = "33"
    phone: str | None = None
    address: str | None = None


class BOMLineIn(BaseModel):
    item_id: int
    qty_per_batch: Decimal
    unit: str
    line_type: str  # RAW_MATERIAL | PACKAGING


class BOMCreate(BaseModel):
    code: str
    name: str
    recipe_group: str = "DEFAULT"
    finished_item_id: int
    expected_yield_packets: Decimal
    variance_tolerance_bps: int = 300
    lines: list[BOMLineIn]


class PurchaseLineIn(BaseModel):
    item_id: int
    qty: Decimal
    unit: str
    rate_per_base_paise: int
    gst_rate_bps: int = 0
    batch_number: str | None = None
    expiry_date: date | None = None


class PurchaseCreate(BaseModel):
    supplier_id: int
    supplier_invoice_no: str
    purchase_date: date | None = None
    notes: str | None = None
    lines: list[PurchaseLineIn]


class RawMaterialIssueIn(BaseModel):
    item_id: int
    qty: Decimal
    unit: str | None = None


class ProductionRunStartIn(BaseModel):
    bom_id: int
    batches: Decimal = Decimal("1")
    run_date: date | None = None
    raw_materials: list[RawMaterialIssueIn] | None = None
    notes: str | None = None


class OverheadIn(BaseModel):
    category: str  # LABOUR | GAS_POWER | OTHER
    description: str
    amount_paise: int


class ProductionRunCompleteIn(BaseModel):
    actual_good_packets: Decimal
    damaged_pouches: Decimal = Decimal("0")
    cartons_used: Decimal = Decimal("0")
    scrap_kg: Decimal = Decimal("0")
    expiry_date: date | None = None
    overheads: list[OverheadIn] | None = None
    notes: str | None = None


class OrderLineIn(BaseModel):
    item_id: int
    qty: Decimal
    unit: str = "packet"
    unit_price_paise: int | None = None


class SalesOrderCreate(BaseModel):
    customer_id: int
    order_date: date | None = None
    lines: list[OrderLineIn]
    notes: str | None = None
    client_order_id: str | None = None
    created_offline: bool = False


class SalesOrderBatchSyncIn(BaseModel):
    orders: list[SalesOrderCreate]


class SalesOrderUpdateIn(BaseModel):
    lines: list[OrderLineIn]
    notes: str | None = None


class OrderRejectIn(BaseModel):
    reason: str = Field(..., min_length=2)


class InvoiceCreateIn(BaseModel):
    invoice_date: date | None = None


class CreditNoteCreateIn(BaseModel):
    reason: str = Field(..., min_length=2)
    restock_returned: bool = False
    credit_date: date | None = None


class DispatchLineIn(BaseModel):
    invoice_line_id: int
    qty_packets: Decimal


class DispatchCreateIn(BaseModel):
    dispatch_date: date | None = None
    vehicle_or_courier: str | None = None
    notes: str | None = None
    lines: list[DispatchLineIn] | None = None


class PaymentCreateIn(BaseModel):
    invoice_id: int
    amount_paise: int
    payment_date: date | None = None
    mode: str = "UPI"
    reference_no: str | None = None
    notes: str | None = None


class StockAdjustmentIn(BaseModel):
    item_id: int
    qty_delta: Decimal
    reason: str = Field(..., min_length=3)
    unit_cost_paise: int | None = None


class CustomerPriceIn(BaseModel):
    customer_id: int
    item_id: int
    special_price_paise: int = Field(..., gt=0)
    min_qty: Decimal = Decimal("1")
    scheme_note: str | None = None
