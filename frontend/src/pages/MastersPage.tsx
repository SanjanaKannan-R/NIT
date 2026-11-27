import { useEffect, useState } from "react";
import { Plus, Tag, Trash2 } from "lucide-react";
import { apiRequest } from "../api/client";
import { BOM, Customer, Item, Supplier } from "../types";
import { formatINR, formatQty, rupeesInputToPaise } from "../utils/format";

interface BomLineDraft {
  item_id: string;
  qty_per_batch: string;
  unit: string;
  line_type: "RAW_MATERIAL" | "PACKAGING";
}

export function MastersPage() {
  const [tab, setTab] = useState<"items" | "boms" | "customers" | "suppliers">("boms");
  const [items, setItems] = useState<Item[]>([]);
  const [boms, setBoms] = useState<BOM[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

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
  const [itemHsn, setItemHsn] = useState("21069099");
  const [itemGstPct, setItemGstPct] = useState("5");
  const [itemPackWeight, setItemPackWeight] = useState("500");
  const [itemPktsPerCarton, setItemPktsPerCarton] = useState("10");
  const [itemPriceInr, setItemPriceInr] = useState("115");
  const [itemStdCostInr, setItemStdCostInr] = useState("");
  const [itemReorder, setItemReorder] = useState("25");
  const [itemShelfLife, setItemShelfLife] = useState("45");

  // Add Supplier form
  const [showAddSup, setShowAddSup] = useState(false);
  const [supName, setSupName] = useState("");
  const [supGstin, setSupGstin] = useState("");
  const [supStateName, setSupStateName] = useState("Tamil Nadu");
  const [supStateCode, setSupStateCode] = useState("33");
  const [supPhone, setSupPhone] = useState("");
  const [supAddress, setSupAddress] = useState("");

  // Add BOM form
  const [showAddBom, setShowAddBom] = useState(false);
  const [bomCode, setBomCode] = useState("");
  const [bomName, setBomName] = useState("");
  const [bomRecipeGroup, setBomRecipeGroup] = useState("MURUKKU_TRADITIONAL");
  const [bomFinishedId, setBomFinishedId] = useState<string>("");
  const [bomYield, setBomYield] = useState("80");
  const [bomTolerancePct, setBomTolerancePct] = useState("3");
  const [bomLines, setBomLines] = useState<BomLineDraft[]>([]);

  // Customer special price modal
  const [priceCust, setPriceCust] = useState<Customer | null>(null);
  const [spItemId, setSpItemId] = useState<string>("");
  const [spPriceInr, setSpPriceInr] = useState("47.50");
  const [spMinQty, setSpMinQty] = useState("100");
  const [spNote, setSpNote] = useState("Bulk Scheme");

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

    const fgList = it.filter((i) => i.category === "FINISHED_GOOD");
    if (!bomFinishedId && fgList.length > 0) {
      setBomFinishedId(String(fgList[0].id));
    }
    if (bomLines.length === 0) {
      const rmFirst = it.find((i) => i.category === "RAW_MATERIAL");
      if (rmFirst) {
        setBomLines([
          { item_id: String(rmFirst.id), qty_per_batch: "40", unit: rmFirst.base_unit, line_type: "RAW_MATERIAL" },
        ]);
      }
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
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
      setBanner({ type: "ok", text: `Customer '${custName}' added.` });
      setShowAddCust(false);
      setCustName("");
      setCustGstin("");
      setCustPhone("");
      await loadAll();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to add customer" });
    }
  }

  async function createItem(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await apiRequest("/api/masters/items", {
        method: "POST",
        body: JSON.stringify({
          sku: itemSku.trim(),
          name: itemName.trim(),
          category: itemCat,
          base_unit: itemUnit.trim(),
          pack_weight_grams: itemCat === "FINISHED_GOOD" && itemPackWeight ? Number(itemPackWeight) : null,
          packets_per_carton: itemCat !== "RAW_MATERIAL" && itemPktsPerCarton ? Number(itemPktsPerCarton) : null,
          hsn_code: itemHsn.trim() || "21069099",
          gst_rate_bps: Math.round((parseFloat(itemGstPct) || 0) * 100),
          selling_price_paise: itemCat === "FINISHED_GOOD" && itemPriceInr ? rupeesInputToPaise(itemPriceInr) : null,
          standard_cost_paise: itemStdCostInr ? rupeesInputToPaise(itemStdCostInr) : null,
          reorder_level: itemReorder || "0",
          shelf_life_days: itemShelfLife ? Number(itemShelfLife) : null,
        }),
      });
      setBanner({ type: "ok", text: `Item '${itemName}' (${itemSku}) created.` });
      setShowAddItem(false);
      setItemSku("");
      setItemName("");
      await loadAll();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to create item" });
    }
  }

  async function createSupplier(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await apiRequest("/api/masters/suppliers", {
        method: "POST",
        body: JSON.stringify({
          name: supName.trim(),
          gstin: supGstin.trim() || null,
          state_name: supStateName.trim(),
          state_code: supStateCode.trim(),
          phone: supPhone.trim() || null,
          address: supAddress.trim() || null,
        }),
      });
      setBanner({ type: "ok", text: `Supplier '${supName}' added.` });
      setShowAddSup(false);
      setSupName("");
      setSupGstin("");
      setSupPhone("");
      setSupAddress("");
      await loadAll();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to add supplier" });
    }
  }

  async function createBom(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (!bomFinishedId || bomLines.length === 0) {
      setBanner({ type: "err", text: "Select a finished product and add at least one BOM line." });
      return;
    }
    try {
      await apiRequest("/api/masters/boms", {
        method: "POST",
        body: JSON.stringify({
          code: bomCode.trim(),
          name: bomName.trim(),
          recipe_group: bomRecipeGroup.trim() || "DEFAULT",
          finished_item_id: Number(bomFinishedId),
          expected_yield_packets: bomYield,
          variance_tolerance_bps: Math.round((parseFloat(bomTolerancePct) || 3) * 100),
          lines: bomLines.map((ln) => ({
            item_id: Number(ln.item_id),
            qty_per_batch: ln.qty_per_batch,
            unit: ln.unit.trim(),
            line_type: ln.line_type,
          })),
        }),
      });
      setBanner({ type: "ok", text: `BOM '${bomName}' (${bomCode}) created.` });
      setShowAddBom(false);
      setBomCode("");
      setBomName("");
      await loadAll();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to create BOM" });
    }
  }

  const finishedItems = items.filter((i) => i.category === "FINISHED_GOOD");
  const componentItems = items.filter((i) => i.category !== "FINISHED_GOOD");

  function addBomLineRow() {
    const fallback = componentItems[0];
    if (!fallback) return;
    setBomLines((prev) => [
      ...prev,
      {
        item_id: String(fallback.id),
        qty_per_batch: "1",
        unit: fallback.base_unit,
        line_type: fallback.category === "PACKAGING" ? "PACKAGING" : "RAW_MATERIAL",
      },
    ]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Master Data (BOMs, Products, Customers & Suppliers)</h1>
          <p className="text-xs text-slate-500">Manage Bills of Materials, HSN/GST rates, pack sizes, customers, and suppliers.</p>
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

      {banner && (
        <div
          className={`rounded-xl px-4 py-2 text-sm border ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          {banner.text}
        </div>
      )}

      {tab === "boms" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAddBom((v) => !v)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Create BOM Recipe
            </button>
          </div>

          {showAddBom && (
            <form onSubmit={createBom} className="bg-white rounded-2xl border border-brand-200 p-4 space-y-3">
              <div className="font-bold text-sm text-slate-900">New Bill of Materials (BOM)</div>
              <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">BOM Code</label>
                  <input value={bomCode} onChange={(e) => setBomCode(e.target.value)} placeholder="BOM-MURUKKU-500" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">BOM Name</label>
                  <input value={bomName} onChange={(e) => setBomName(e.target.value)} placeholder="Murukku 500 g (80-Pkt)" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Recipe Group</label>
                  <input value={bomRecipeGroup} onChange={(e) => setBomRecipeGroup(e.target.value)} placeholder="MURUKKU_TRADITIONAL" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Finished Product</label>
                  <select value={bomFinishedId} onChange={(e) => setBomFinishedId(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" required>
                    {finishedItems.map((fi) => (
                      <option key={fi.id} value={fi.id}>
                        {fi.name} ({fi.sku})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Expected Yield (Pkts)</label>
                  <input type="number" step="0.01" value={bomYield} onChange={(e) => setBomYield(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Tolerance (%)</label>
                  <input type="number" step="0.1" value={bomTolerancePct} onChange={(e) => setBomTolerancePct(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Raw & Packaging Components per Batch</span>
                  <button type="button" onClick={addBomLineRow} className="text-xs font-semibold text-brand-700 hover:underline">
                    + Add Component
                  </button>
                </div>
                {bomLines.map((ln, idx) => (
                  <div key={idx} className="grid sm:grid-cols-5 gap-2 items-center text-xs">
                    <select
                      value={ln.item_id}
                      onChange={(e) => {
                        const chosen = componentItems.find((x) => String(x.id) === e.target.value);
                        setBomLines((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  item_id: e.target.value,
                                  unit: chosen ? chosen.base_unit : row.unit,
                                  line_type: chosen?.category === "PACKAGING" ? "PACKAGING" : "RAW_MATERIAL",
                                }
                              : row
                          )
                        );
                      }}
                      className="sm:col-span-2 rounded-lg border px-2.5 py-1.5"
                    >
                      {componentItems.map((ci) => (
                        <option key={ci.id} value={ci.id}>
                          {ci.name} ({ci.sku})
                        </option>
                      ))}
                    </select>
                    <select
                      value={ln.line_type}
                      onChange={(e) =>
                        setBomLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, line_type: e.target.value as "RAW_MATERIAL" | "PACKAGING" } : row
                          )
                        )
                      }
                      className="rounded-lg border px-2.5 py-1.5"
                    >
                      <option value="RAW_MATERIAL">RAW_MATERIAL</option>
                      <option value="PACKAGING">PACKAGING</option>
                    </select>
                    <input
                      type="number"
                      step="0.001"
                      value={ln.qty_per_batch}
                      onChange={(e) =>
                        setBomLines((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, qty_per_batch: e.target.value } : row))
                        )
                      }
                      placeholder="Qty"
                      className="rounded-lg border px-2.5 py-1.5"
                      required
                    />
                    <div className="flex gap-1.5">
                      <input
                        value={ln.unit}
                        onChange={(e) =>
                          setBomLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row))
                          )
                        }
                        placeholder="Unit"
                        className="w-full rounded-lg border px-2.5 py-1.5"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setBomLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                        title="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddBom(false)} className="px-3 py-1.5 text-xs border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-lg">
                  Save BOM Recipe
                </button>
              </div>
            </form>
          )}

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
            <form onSubmit={createItem} className="bg-white rounded-2xl border border-brand-200 p-4 space-y-3 text-xs">
              <div className="font-bold text-sm text-slate-900">New Product / Material SKU</div>
              <div className="grid sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">SKU</label>
                  <input value={itemSku} onChange={(e) => setItemSku(e.target.value)} placeholder="FG-MURUKKU-500" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Name</label>
                  <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Murukku 500 g" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Category</label>
                  <select
                    value={itemCat}
                    onChange={(e) => {
                      const cat = e.target.value as typeof itemCat;
                      setItemCat(cat);
                      if (cat === "FINISHED_GOOD") setItemUnit("packet");
                      else if (cat === "PACKAGING") setItemUnit("piece");
                      else setItemUnit("kg");
                    }}
                    className="w-full rounded-lg border px-2.5 py-1.5"
                  >
                    <option value="FINISHED_GOOD">FINISHED_GOOD</option>
                    <option value="RAW_MATERIAL">RAW_MATERIAL</option>
                    <option value="PACKAGING">PACKAGING</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Base Unit</label>
                  <input value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} placeholder="packet / kg / litre / piece" className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">HSN Code</label>
                  <input value={itemHsn} onChange={(e) => setItemHsn(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">GST %</label>
                  <input type="number" step="0.1" value={itemGstPct} onChange={(e) => setItemGstPct(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Pack Weight (g)</label>
                  <input type="number" value={itemPackWeight} onChange={(e) => setItemPackWeight(e.target.value)} placeholder="200 / 500" className="w-full rounded-lg border px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Pkts / Carton</label>
                  <input type="number" value={itemPktsPerCarton} onChange={(e) => setItemPktsPerCarton(e.target.value)} placeholder="20" className="w-full rounded-lg border px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Selling Price (₹)</label>
                  <input type="number" step="0.01" value={itemPriceInr} onChange={(e) => setItemPriceInr(e.target.value)} disabled={itemCat !== "FINISHED_GOOD"} className="w-full rounded-lg border px-2.5 py-1.5 disabled:bg-slate-100" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Std Cost (₹)</label>
                  <input type="number" step="0.01" value={itemStdCostInr} onChange={(e) => setItemStdCostInr(e.target.value)} placeholder="Optional" className="w-full rounded-lg border px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Reorder / Shelf (d)</label>
                  <div className="flex gap-1.5">
                    <input type="number" step="0.1" value={itemReorder} onChange={(e) => setItemReorder(e.target.value)} title="Reorder level" className="w-1/2 rounded-lg border px-2 py-1.5" />
                    <input type="number" value={itemShelfLife} onChange={(e) => setItemShelfLife(e.target.value)} title="Shelf life days" className="w-1/2 rounded-lg border px-2 py-1.5" />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddItem(false)} className="px-3 py-1.5 text-xs border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">
                  Save Item
                </button>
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
                  <th className="text-right px-3 py-2.5">Pack / Ctn</th>
                  <th className="text-right px-3 py-2.5">Selling Price</th>
                  <th className="text-right px-3 py-2.5">Reorder</th>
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
                    <td className="px-3 py-2 text-right text-slate-500">
                      {i.pack_weight_grams ? `${i.pack_weight_grams}g` : "-"}
                      {i.packets_per_carton ? ` / ${i.packets_per_carton}` : ""}
                    </td>
                    <td className="px-3 py-2 text-right">{i.selling_price_paise ? formatINR(i.selling_price_paise) : "-"}</td>
                    <td className="px-3 py-2 text-right">{formatQty(i.reorder_level)} {i.base_unit}</td>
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
              <div className="flex gap-1.5">
                <input value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="Phone" className="w-full rounded-lg border px-2.5 py-1.5 text-xs" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">Save</button>
              </div>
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
                  <th className="text-left px-3 py-2.5">Special Schemes</th>
                  <th className="text-left px-3 py-2.5">Phone</th>
                  <th className="text-right px-3 py-2.5">Pricing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-semibold">{c.name}</td>
                    <td className="px-3 py-2">{c.customer_type}</td>
                    <td className="px-3 py-2 font-mono">{c.gstin || "Unregistered"}</td>
                    <td className="px-3 py-2">{c.state_name} ({c.state_code})</td>
                    <td className="px-3 py-2">
                      {c.special_prices.length === 0 ? (
                        <span className="text-slate-400">List Price</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {c.special_prices.map((sp) => {
                            const it = items.find((i) => i.id === sp.item_id);
                            return (
                              <span key={sp.item_id} className="px-2 py-0.5 rounded bg-orange-50 text-brand-700 border border-orange-200 text-[11px] font-semibold">
                                {it?.name || `Item #${sp.item_id}`}: {formatINR(sp.special_price_paise)} (≥{formatQty(sp.min_qty)})
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">{c.phone || "-"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setPriceCust(c);
                          if (!spItemId && finishedItems.length > 0) setSpItemId(String(finishedItems[0].id));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700"
                      >
                        <Tag className="w-3 h-3 text-brand-600" /> Set Price
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "suppliers" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowAddSup((v) => !v)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Add Supplier
            </button>
          </div>

          {showAddSup && (
            <form onSubmit={createSupplier} className="bg-white rounded-2xl border border-brand-200 p-4 grid sm:grid-cols-6 gap-2 text-xs">
              <input value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Supplier Name" className="rounded-lg border px-2.5 py-1.5" required />
              <input value={supGstin} onChange={(e) => setSupGstin(e.target.value)} placeholder="GSTIN (optional)" className="rounded-lg border px-2.5 py-1.5" />
              <input value={supStateName} onChange={(e) => setSupStateName(e.target.value)} placeholder="State Name" className="rounded-lg border px-2.5 py-1.5" required />
              <input value={supStateCode} onChange={(e) => setSupStateCode(e.target.value)} placeholder="State Code (33)" className="rounded-lg border px-2.5 py-1.5" required />
              <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="Phone" className="rounded-lg border px-2.5 py-1.5" />
              <div className="flex gap-1.5">
                <input value={supAddress} onChange={(e) => setSupAddress(e.target.value)} placeholder="Address" className="w-full rounded-lg border px-2.5 py-1.5" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-semibold">Save</button>
              </div>
            </form>
          )}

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
        </div>
      )}

      {priceCust && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBanner(null);
              try {
                await apiRequest("/api/masters/customer-prices", {
                  method: "POST",
                  body: JSON.stringify({
                    customer_id: priceCust.id,
                    item_id: Number(spItemId),
                    special_price_paise: rupeesInputToPaise(spPriceInr),
                    min_qty: spMinQty,
                    scheme_note: spNote.trim() || null,
                  }),
                });
                setBanner({ type: "ok", text: `Saved special price for ${priceCust.name}.` });
                setPriceCust(null);
                await loadAll();
              } catch (err) {
                setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to save customer price" });
              }
            }}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200 text-xs"
          >
            <h3 className="font-bold text-base text-slate-900">Special Price / Scheme — {priceCust.name}</h3>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Finished Product</label>
              <select value={spItemId} onChange={(e) => setSpItemId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" required>
                {finishedItems.map((fi) => (
                  <option key={fi.id} value={fi.id}>
                    {fi.name} (List: {formatINR(fi.selling_price_paise)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Special Rate (₹ / pkt)</label>
                <input type="number" step="0.01" value={spPriceInr} onChange={(e) => setSpPriceInr(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold" required />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Min Qty (Packets)</label>
                <input type="number" step="1" value={spMinQty} onChange={(e) => setSpMinQty(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" required />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Scheme Note (optional)</label>
              <input value={spNote} onChange={(e) => setSpNote(e.target.value)} placeholder="e.g. Distributor 5% Bulk Discount" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPriceCust(null)} className="px-3 py-1.5 rounded-xl border">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-brand-600 text-white font-semibold">
                Save Scheme Rate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
