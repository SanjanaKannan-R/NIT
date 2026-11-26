export type UserRole = "salesman" | "admin" | "production" | "accountant" | "owner";

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
}

export interface Item {
  id: number;
  sku: string;
  name: string;
  category: "RAW_MATERIAL" | "PACKAGING" | "FINISHED_GOOD";
  base_unit: string;
  pack_weight_grams: number | null;
  packets_per_carton: number | null;
  hsn_code: string;
  gst_rate_bps: number;
  selling_price_paise: number | null;
  standard_cost_paise: number | null;
  reorder_level: string;
  shelf_life_days: number | null;
  current_balance: string | null;
}

export interface Customer {
  id: number;
  name: string;
  customer_type: "RETAILER" | "DISTRIBUTOR";
  gstin: string | null;
  state_name: string;
  state_code: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  assigned_salesman_id: number | null;
  special_prices: Array<{
    item_id: number;
    special_price_paise: number;
    min_qty: string;
    scheme_note: string | null;
  }>;
}

export interface Supplier {
  id: number;
  name: string;
  gstin: string | null;
  state_name: string;
  state_code: string;
  phone: string | null;
  address: string | null;
}

export interface BOM {
  id: number;
  code: string;
  name: string;
  recipe_group: string;
  finished_item_id: number;
  finished_item_name: string;
  expected_yield_packets: string;
  variance_tolerance_pct: string;
  lines: Array<{
    id: number;
    item_id: number;
    item_name: string;
    sku: string;
    base_unit: string;
    qty_per_batch: string;
    unit: string;
    line_type: "RAW_MATERIAL" | "PACKAGING";
  }>;
}

export interface StockCoverageLine {
  line_id: number;
  item_id: number;
  item_name: string;
  ordered_packets: string;
  physical_stock_packets: string;
  committed_other_packets: string;
  available_packets: string;
  shortage_packets: string;
  is_covered: boolean;
}

export interface SalesOrder {
  id: number;
  order_number: string;
  client_order_id: string | null;
  customer_id: number;
  customer_name: string;
  customer_type: string;
  customer_state: string;
  salesman_id: number;
  salesman_name: string;
  order_date: string;
  status: string;
  notes: string | null;
  rejection_reason: string | null;
  created_offline: boolean;
  created_at: string;
  subtotal_paise: number;
  tax_paise: number;
  estimated_total_paise: number;
  invoice_id: number | null;
  invoice_number: string | null;
  lines: Array<{
    id: number;
    item_id: number;
    item_name: string;
    sku: string;
    qty_input: string;
    unit_input: string;
    qty_packets: string;
    unit_price_paise: number;
    gst_rate_bps: number;
    taxable_paise: number;
    total_paise: number;
  }>;
  stock_coverage: {
    all_covered: boolean;
    place_of_supply: string;
    tax_regime: string;
    preview_taxable_paise: number;
    preview_cgst_paise: number;
    preview_sgst_paise: number;
    preview_igst_paise: number;
    preview_total_paise: number;
    lines: StockCoverageLine[];
  } | null;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  financial_year: string;
  order_id: number;
  order_number: string;
  customer_id: number;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  customer_gstin: string | null;
  invoice_date: string;
  due_date: string;
  place_of_supply: string;
  is_interstate: boolean;
  supplier_gstin: string;
  taxable_value_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_paise: number;
  paid_paise: number;
  outstanding_paise: number;
  status: string;
  dispatch_status: string;
  lines: Array<{
    id: number;
    item_id: number;
    item_name: string;
    hsn_code: string;
    qty_packets: string;
    dispatched_qty_packets: string;
    unit_price_paise: number;
    taxable_value_paise: number;
    gst_rate_bps: number;
    cgst_paise: number;
    sgst_paise: number;
    igst_paise: number;
    total_paise: number;
  }>;
  dispatches: Array<{
    id: number;
    dispatch_number: string;
    dispatch_date: string;
    vehicle_or_courier: string | null;
    batches: Array<{ batch_number: string; expiry_date: string | null; qty_packets: string }>;
  }>;
  credit_notes: Array<{
    id: number;
    credit_note_number: string;
    credit_date: string;
    reason: string;
    total_paise: number;
  }>;
  payments: Array<{
    id: number;
    payment_number: string;
    payment_date: string;
    amount_paise: number;
    mode: string;
    reference_no: string | null;
  }>;
}

export interface ProductionRun {
  id: number;
  run_number: string;
  bom_id: number;
  bom_name: string;
  finished_item_id: number;
  finished_item_name: string;
  run_date: string;
  batches: string;
  expected_output_packets: string;
  actual_good_packets: string | null;
  damaged_pouches: string;
  cartons_used: string;
  scrap_kg: string;
  yield_variance_pct: string | null;
  yield_variance_flagged: boolean;
  material_cost_paise: number;
  packaging_cost_paise: number;
  overhead_cost_paise: number;
  total_cost_paise: number;
  cost_per_packet_paise: number;
  standard_cost_per_packet_paise: number;
  selling_price_paise: number;
  margin_per_packet_paise: number;
  margin_pct: number;
  status: "IN_PROGRESS" | "COMPLETED";
  notes: string | null;
  materials: Array<{
    id: number;
    item_id: number;
    item_name: string;
    base_unit: string;
    role: string;
    planned_qty_base: string;
    actual_qty_base: string;
    wastage_qty_base: string;
    variance_pct: string;
    variance_flagged: boolean;
    fifo_cost_paise: number;
  }>;
  overheads: Array<{
    id: number;
    category: string;
    description: string;
    amount_paise: number;
    allocation_rule: string;
  }>;
}

export interface InventoryBalance {
  item_id: number;
  sku: string;
  name: string;
  category: string;
  base_unit: string;
  balance: string;
  reorder_level: string;
  is_low_stock: boolean;
  stock_value_paise: number;
  active_batches_count: number;
  earliest_expiry: string | null;
  batches: Array<{
    id: number;
    batch_number: string;
    received_date: string;
    expiry_date: string | null;
    initial_qty: string;
    remaining_qty: string;
    unit_cost_paise: number;
    source_ref: string;
  }>;
}
