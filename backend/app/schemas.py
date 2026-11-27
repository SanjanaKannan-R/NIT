from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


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
    sku: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=2, max_length=160)
    category: Literal["RAW_MATERIAL", "PACKAGING", "FINISHED_GOOD"]
    base_unit: str = Field(..., min_length=1, max_length=24)
    pack_weight_grams: int | None = Field(default=None, gt=0, le=100000)
    packets_per_carton: int | None = Field(default=None, gt=0, le=10000)
    hsn_code: str = Field(default="21069099", min_length=4, max_length=16)
    gst_rate_bps: int = Field(default=500, ge=0, le=10000)
    selling_price_paise: int | None = Field(default=None, ge=0, le=100_000_000)
    standard_cost_paise: int | None = Field(default=None, ge=0, le=100_000_000)
    reorder_level: Decimal = Field(default=Decimal("0"), ge=0)
    shelf_life_days: int | None = Field(default=None, gt=0, le=3650)


class CustomerCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    customer_type: Literal["RETAILER", "DISTRIBUTOR"] = "RETAILER"
    gstin: str | None = Field(default=None, max_length=20)
    state_name: str = Field(..., min_length=2, max_length=64)
    state_code: str = Field(..., pattern=r"^\d{2}$")
    phone: str | None = Field(default=None, max_length=32)
    email: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=500)
    assigned_salesman_id: int | None = Field(default=None, gt=0)


class SupplierCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    gstin: str | None = Field(default=None, max_length=20)
    state_name: str = Field(default="Tamil Nadu", min_length=2, max_length=64)
    state_code: str = Field(default="33", pattern=r"^\d{2}$")
    phone: str | None = Field(default=None, max_length=32)
    address: str | None = Field(default=None, max_length=500)


class BOMLineIn(BaseModel):
    item_id: int = Field(..., gt=0)
    qty_per_batch: Decimal = Field(..., gt=0)
    unit: str = Field(..., min_length=1, max_length=24)
    line_type: Literal["RAW_MATERIAL", "PACKAGING"]


class BOMCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=2, max_length=160)
    recipe_group: str = Field(default="DEFAULT", min_length=2, max_length=64)
    finished_item_id: int = Field(..., gt=0)
    expected_yield_packets: Decimal = Field(..., gt=0)
    variance_tolerance_bps: int = Field(default=300, ge=0, le=10000)
    lines: list[BOMLineIn] = Field(..., min_length=1, max_length=100)


class PurchaseLineIn(BaseModel):
    item_id: int = Field(..., gt=0)
    qty: Decimal = Field(..., gt=0)
    unit: str = Field(..., min_length=1, max_length=24)
    rate_per_base_paise: int = Field(..., ge=0, le=100_000_000)
    gst_rate_bps: int = Field(default=0, ge=0, le=10000)
    batch_number: str | None = Field(default=None, max_length=64)
    expiry_date: date | None = None


class PurchaseCreate(BaseModel):
    supplier_id: int = Field(..., gt=0)
    supplier_invoice_no: str = Field(..., min_length=1, max_length=64)
    purchase_date: date | None = None
    notes: str | None = Field(default=None, max_length=500)
    lines: list[PurchaseLineIn] = Field(..., min_length=1, max_length=100)


class RawMaterialIssueIn(BaseModel):
    item_id: int = Field(..., gt=0)
    qty: Decimal = Field(..., gt=0)
    unit: str | None = Field(default=None, max_length=24)


class ProductionRunStartIn(BaseModel):
    bom_id: int = Field(..., gt=0)
    batches: Decimal = Field(default=Decimal("1"), gt=0, le=10000)
    run_date: date | None = None
    raw_materials: list[RawMaterialIssueIn] | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=500)


class OverheadIn(BaseModel):
    category: Literal["LABOUR", "GAS_POWER", "OTHER"]
    description: str = Field(..., min_length=1, max_length=160)
    amount_paise: int = Field(..., gt=0, le=100_000_000)


class ProductionRunCompleteIn(BaseModel):
    actual_good_packets: Decimal = Field(..., gt=0)
    damaged_pouches: Decimal = Field(default=Decimal("0"), ge=0)
    cartons_used: Decimal = Field(default=Decimal("0"), ge=0)
    scrap_kg: Decimal = Field(default=Decimal("0"), ge=0)
    expiry_date: date | None = None
    overheads: list[OverheadIn] | None = Field(default=None, max_length=50)
    notes: str | None = Field(default=None, max_length=500)


class OrderLineIn(BaseModel):
    item_id: int = Field(..., gt=0)
    qty: Decimal = Field(..., gt=0)
    unit: str = Field(default="packet", min_length=1, max_length=24)
    unit_price_paise: int | None = Field(default=None, ge=0, le=100_000_000)


class SalesOrderCreate(BaseModel):
    customer_id: int = Field(..., gt=0)
    order_date: date | None = None
    lines: list[OrderLineIn] = Field(..., min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=500)
    client_order_id: str | None = Field(default=None, max_length=80)
    created_offline: bool = False


class SalesOrderBatchSyncIn(BaseModel):
    orders: list[SalesOrderCreate] = Field(..., min_length=1, max_length=100)


class SalesOrderUpdateIn(BaseModel):
    lines: list[OrderLineIn] = Field(..., min_length=1, max_length=200)
    notes: str | None = Field(default=None, max_length=500)


class OrderRejectIn(BaseModel):
    reason: str = Field(..., min_length=2, max_length=500)


class InvoiceCreateIn(BaseModel):
    invoice_date: date | None = None


class CreditNoteCreateIn(BaseModel):
    reason: str = Field(..., min_length=2, max_length=500)
    restock_returned: bool = False
    credit_date: date | None = None


class DispatchLineIn(BaseModel):
    invoice_line_id: int = Field(..., gt=0)
    qty_packets: Decimal = Field(..., gt=0)


class DispatchCreateIn(BaseModel):
    dispatch_date: date | None = None
    vehicle_or_courier: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=500)
    lines: list[DispatchLineIn] | None = Field(default=None, max_length=200)


class PaymentCreateIn(BaseModel):
    invoice_id: int = Field(..., gt=0)
    amount_paise: int = Field(..., gt=0, le=1_000_000_000)
    payment_date: date | None = None
    mode: Literal["CASH", "UPI", "BANK_TRANSFER", "CHEQUE"] = "UPI"
    reference_no: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=500)


class StockAdjustmentIn(BaseModel):
    item_id: int = Field(..., gt=0)
    qty_delta: Decimal
    reason: str = Field(..., min_length=3, max_length=500)
    unit_cost_paise: int | None = Field(default=None, ge=0, le=100_000_000)


class CustomerPriceIn(BaseModel):
    customer_id: int = Field(..., gt=0)
    item_id: int = Field(..., gt=0)
    special_price_paise: int = Field(..., gt=0, le=100_000_000)
    min_qty: Decimal = Field(default=Decimal("1"), gt=0)
    scheme_note: str | None = Field(default=None, max_length=160)
