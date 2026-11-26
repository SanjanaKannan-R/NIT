import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { apiRequest } from "../api/client";
import { BOM, Customer, Item, Supplier } from "../types";
import { formatINR, formatQty, rupeesInputToPaise } from "../utils/format";

export function MastersPage() {
  const [tab, setTab] = useState<"items" | "boms" | "customers" | "suppliers">("boms");
  const [items, setItems] = useState<Item[]>([]);
  const [boms, setBoms] = useState<BOM[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Add Customer form
  const [showAddCust, setShowAddCust] = useState(false);
  const [custName, setCustName] = useState("");
  const [custType, setCustType] = useState<"RETAILER" | "DISTRIBUTOR">("RETAILER");
  const [custGstin, setCustGstin] = useState("");
  const [custStateName, setCustStateName] = useState("Tamil Nadu");
  const [custStateCode, setCustStateCode] = useState("33");
  const [custPhone, setCustPhone] = useState("");

  // Add Item form
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemSku, setItemSku] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemCat, setItemCat] = useState<"FINISHED_GOOD" | "RAW_MATERIAL" | "PACKAGING">("FINISHED_GOOD");
  const [itemUnit, setItemUnit] = useState("packet");
  const [itemPriceInr, setItemPriceInr] = useState("115");

  async function loadAll() {
    const [it, bm, cu, su] = await Promise.all([
      apiRequest<Item[]>("/api/masters/items"),
      apiRequest<BOM[]>("/api/masters/boms"),
      apiRequest<Customer[]>("/api/masters/customers"),
      apiRequest<Supplier[]>("/api/masters/suppliers"),
    ]);
    setItems(it);
    setBoms(bm);
    setCustomers(cu);
    setSuppliers(su);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createCustomer(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest("/api/masters/customers", {
      method: "POST",
      body: JSON.stringify({
        name: custName,
        customer_type: custType,
        gstin: custGstin || null,
        state_name: custStateName,
        state_code: custStateCode,
        phone: custPhone || null,
      }),
    });
    setMsg(`Customer '${custName}' added.`);
    setShowAddCust(false);
    setCustName("");
    await loadAll();
  }

  async function createItem(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest("/api/masters/items", {
      method: "POST",
      body: JSON.stringify({
        sku: itemSku,
        name: itemName,
        category: itemCat,
        base_unit: itemUnit,
        selling_price_paise: itemCat === "FINISHED_GOOD" ? rupeesInputToPaise(itemPriceInr) : null,
        gst_rate_bps: 500,
        hsn_code: "21069099",
        packets_per_carton: itemCat === "FINISHED_GOOD" ? 20 : null,
      }),
    });
    setMsg(`Item '${itemName}' (${itemSku}) created.`);
    setShowAddItem(false);
    setItemSku("");
    setItemName("");
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Master Data (BOMs, Products, Customers & Suppliers)</h1>
          <p className="text-xs text-slate-500">Manage Bills of Materials, HSN/GST rates, price lists, and GSTIN masters.</p>
        </div>

        <div className="flex gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
          {(["boms", "items", "customers", "suppliers"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                tab === t ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t === "boms" ? "BOM Recipes" : t}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 text-sm">{msg}</div>}

      {tab === "boms" && (
        <div className="space-y-3">
          {boms.map((b) => (
            <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <div className="font-bold text-base text-slate-900">{b.name}</div>
                  <div className="text-xs text-slate-500">
                    Code: {b.code} • Recipe Group: {b.recipe_group} • Finished SKU: {b.finished_item_name}
                  </div>
                </div>
                <div className="text-right text-xs">
                  <div className="font-bold text-brand-700">Expected Yield: {formatQty(b.expected_yield_packets)} pkts / batch</div>
                  <div className="text-slate-500">Variance Tolerance: ±{b.variance_tolerance_pct}%</div>
                </div>
              </div>
              <table className="w-full text-xs border border-slate-200 rounded-xl overflow-hidden">
                <thead className="bg-slate-50 text-slate-600 border-b">
                  <tr>
                    <th className="text-left px-3 py-2">Component</th>
                    <th className="text-left px-3 py-2">Type</th>
                    <th className="text-right px-3 py-2">Qty / Batch</th>
                    <th className="text-left px-3 py-2">Unit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {b.lines.map((ln) => (
                    <tr key={ln.id}>
                      <td className="px-3 py-2 font-medium">{ln.item_name}</td>
                      <td className="px-3 py-2 text-slate-500">{ln.line_type}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatQty(ln.qty_per_batch)}</td>
                      <td className="px-3 py-2">{ln.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {tab === "items" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAddItem((v) => !v)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Add Product / Material
            </button>
          </div>
          {showAddItem && (
            <form onSubmit={createItem} className="bg-white rounded-2xl border border-brand-200 p-4 grid sm:grid-cols-5 gap-3">
              <input value={itemSku} onChange={(e) => setItemSku(e.target.value)} placeholder="SKU (e.g. FG-MRK-500)" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Name (e.g. Murukku 500 g)" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <select value={itemCat} onChange={(e) => setItemCat(e.target.value as typeof itemCat)} className="rounded-lg border px-2.5 py-1.5 text-xs">
                <option value="FINISHED_GOOD">FINISHED_GOOD</option>
                <option value="RAW_MATERIAL">RAW_MATERIAL</option>
                <option value="PACKAGING">PACKAGING</option>
              </select>
              <input value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} placeholder="Base unit (packet/kg)" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <div className="flex gap-2">
                <input type="number" value={itemPriceInr} onChange={(e) => setItemPriceInr(e.target.value)} placeholder="Sell ₹" className="w-24 rounded-lg border px-2.5 py-1.5 text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">Save</button>
              </div>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2.5">SKU</th>
                  <th className="text-left px-3 py-2.5">Name</th>
                  <th className="text-left px-3 py-2.5">Category</th>
                  <th className="text-left px-3 py-2.5">HSN</th>
                  <th className="text-right px-3 py-2.5">GST %</th>
                  <th className="text-right px-3 py-2.5">Selling Price</th>
                  <th className="text-right px-3 py-2.5">Ledger Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2 font-mono">{i.sku}</td>
                    <td className="px-3 py-2 font-semibold">{i.name}</td>
                    <td className="px-3 py-2">{i.category}</td>
                    <td className="px-3 py-2 font-mono">{i.hsn_code}</td>
                    <td className="px-3 py-2 text-right">{(i.gst_rate_bps / 100).toFixed(1)}%</td>
                    <td className="px-3 py-2 text-right">{i.selling_price_paise ? formatINR(i.selling_price_paise) : "-"}</td>
                    <td className="px-3 py-2 text-right font-semibold">{formatQty(i.current_balance)} {i.base_unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "customers" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAddCust((v) => !v)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Add Customer
            </button>
          </div>
          {showAddCust && (
            <form onSubmit={createCustomer} className="bg-white rounded-2xl border border-brand-200 p-4 grid sm:grid-cols-6 gap-2">
              <input value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Customer Name" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <select value={custType} onChange={(e) => setCustType(e.target.value as typeof custType)} className="rounded-lg border px-2.5 py-1.5 text-xs">
                <option value="RETAILER">RETAILER</option>
                <option value="DISTRIBUTOR">DISTRIBUTOR</option>
              </select>
              <input value={custGstin} onChange={(e) => setCustGstin(e.target.value)} placeholder="GSTIN (optional)" className="rounded-lg border px-2.5 py-1.5 text-xs" />
              <input value={custStateName} onChange={(e) => setCustStateName(e.target.value)} placeholder="State Name" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <input value={custStateCode} onChange={(e) => setCustStateCode(e.target.value)} placeholder="State Code (33/29)" className="rounded-lg border px-2.5 py-1.5 text-xs" required />
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">Save</button>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2.5">Name</th>
                  <th className="text-left px-3 py-2.5">Type</th>
                  <th className="text-left px-3 py-2.5">GSTIN</th>
                  <th className="text-left px-3 py-2.5">Place of Supply</th>
                  <th className="text-left px-3 py-2.5">Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-semibold">{c.name}</td>
                    <td className="px-3 py-2">{c.customer_type}</td>
                    <td className="px-3 py-2 font-mono">{c.gstin || "Unregistered"}</td>
                    <td className="px-3 py-2">{c.state_name} ({c.state_code})</td>
                    <td className="px-3 py-2">{c.phone || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "suppliers" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b text-slate-600">
              <tr>
                <th className="text-left px-3 py-2.5">Supplier Name</th>
                <th className="text-left px-3 py-2.5">GSTIN</th>
                <th className="text-left px-3 py-2.5">State</th>
                <th className="text-left px-3 py-2.5">Phone</th>
                <th className="text-left px-3 py-2.5">Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-semibold">{s.name}</td>
                  <td className="px-3 py-2 font-mono">{s.gstin || "-"}</td>
                  <td className="px-3 py-2">{s.state_name} ({s.state_code})</td>
                  <td className="px-3 py-2">{s.phone || "-"}</td>
                  <td className="px-3 py-2 text-slate-600">{s.address || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
