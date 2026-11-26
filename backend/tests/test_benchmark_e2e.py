from decimal import Decimal

from tests.conftest import auth_headers


def test_section_5_benchmark_end_to_end(client):
    prod_hdr = auth_headers(client, "production")
    admin_hdr = auth_headers(client, "admin")
    sales_a_hdr = auth_headers(client, "salesman_a")
    sales_b_hdr = auth_headers(client, "salesman_b")
    auditor_hdr = auth_headers(client, "auditor")
    owner_hdr = auth_headers(client, "owner")

    # Fetch master IDs
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=admin_hdr).json()}
    customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=admin_hdr).json()}
    suppliers = {s["name"]: s for s in client.get("/api/masters/suppliers", headers=admin_hdr).json()}
    boms = client.get("/api/masters/boms", headers=admin_hdr).json()
    murukku_bom = next(b for b in boms if b["code"] == "BOM-MURUKKU-200")

    flour_id = items["RM-FLOUR"]["id"]
    oil_id = items["RM-OIL"]["id"]
    spice_id = items["RM-SPICE"]["id"]
    pouch_id = items["PKG-POUCH-200"]["id"]
    carton_id = items["PKG-CARTON-20"]["id"]
    murukku_id = items["FG-MURUKKU-200"]["id"]

    # Step 1: Record a purchase of 60 kg flour at Rs 45/kg
    pur_resp = client.post(
        "/api/purchases",
        headers=prod_hdr,
        json={
            "supplier_id": suppliers["Cauvery Agro Mills"]["id"],
            "supplier_invoice_no": "CAM-2026-101",
            "lines": [
                {
                    "item_id": flour_id,
                    "qty": "60",
                    "unit": "kg",
                    "rate_per_base_paise": 4500,
                    "gst_rate_bps": 0,
                }
            ],
        },
    )
    assert pur_resp.status_code == 201, pur_resp.text
    assert pur_resp.json()["total_paise"] == 270000

    # Step 2: Start one production run of Murukku 200 g (40 kg flour, 10.5 L oil, 1.2 kg spice mix)
    start_resp = client.post(
        "/api/production/runs/start",
        headers=prod_hdr,
        json={
            "bom_id": murukku_bom["id"],
            "batches": "1",
            "raw_materials": [
                {"item_id": flour_id, "qty": "40", "unit": "kg"},
                {"item_id": oil_id, "qty": "10.5", "unit": "litre"},
                {"item_id": spice_id, "qty": "1.2", "unit": "kg"},
            ],
        },
    )
    assert start_resp.status_code == 201, start_resp.text
    run_id = start_resp.json()["id"]

    # Verify oil variance (+5%, flagged) and FIFO flour cost (40 * Rs 42 = Rs 1,680)
    run_mats = {m["item_id"]: m for m in start_resp.json()["materials"]}
    assert Decimal(run_mats[oil_id]["variance_pct"]) == Decimal("5.00")
    assert run_mats[oil_id]["variance_flagged"] is True
    assert run_mats[flour_id]["fifo_cost_paise"] == 168000
    assert run_mats[oil_id]["fifo_cost_paise"] == 147000
    assert run_mats[spice_id]["fifo_cost_paise"] == 24000

    # Step 3: Record actual output of 188 good packets, 6 pouches damaged, and 9 cartons used
    comp_resp = client.post(
        f"/api/production/runs/{run_id}/complete",
        headers=prod_hdr,
        json={
            "actual_good_packets": "188",
            "damaged_pouches": "6",
            "cartons_used": "9",
            "scrap_kg": "0",
        },
    )
    assert comp_resp.status_code == 200, comp_resp.text
    comp_data = comp_resp.json()
    assert Decimal(comp_data["yield_variance_pct"]) == Decimal("-6.00")
    assert comp_data["yield_variance_flagged"] is True

    # Check inventory balances after Step 3
    balances = {b["item_id"]: b for b in client.get("/api/inventory/balances", headers=admin_hdr).json()}
    assert Decimal(balances[flour_id]["balance"]) == Decimal("120")
    assert Decimal(balances[oil_id]["balance"]) == Decimal("19.5")
    assert balances[oil_id]["is_low_stock"] is True
    assert Decimal(balances[spice_id]["balance"]) == Decimal("3.8")
    assert Decimal(balances[pouch_id]["balance"]) == Decimal("306")
    assert Decimal(balances[carton_id]["balance"]) == Decimal("21")
    assert Decimal(balances[murukku_id]["balance"]) == Decimal("238")

    # Step 4: Salesman A, on mobile, places order for Retailer A (Tamil Nadu): 150 packets
    ord_a_resp = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={
            "customer_id": customers["Retailer A"]["id"],
            "lines": [{"item_id": murukku_id, "qty": "150", "unit": "packet"}],
        },
    )
    assert ord_a_resp.status_code == 201, ord_a_resp.text
    ord_a_id = ord_a_resp.json()["id"]

    # Step 5: Admin approves, raises GST invoice (CGST+SGST), and records dispatch
    inv_a_resp = client.post(f"/api/orders/{ord_a_id}/invoice", headers=admin_hdr)
    assert inv_a_resp.status_code == 201, inv_a_resp.text
    inv_a = inv_a_resp.json()
    assert inv_a["taxable_value_paise"] == 750000
    assert inv_a["cgst_paise"] == 18750
    assert inv_a["sgst_paise"] == 18750
    assert inv_a["igst_paise"] == 0
    assert inv_a["total_paise"] == 787500
    assert inv_a["is_interstate"] is False

    dsp_a_resp = client.post(f"/api/invoices/{inv_a['invoice_id']}/dispatch", headers=admin_hdr)
    assert dsp_a_resp.status_code == 201, dsp_a_resp.text
    assert dsp_a_resp.json()["dispatch_status"] == "DISPATCHED"

    # Finished goods after Retailer A dispatch = 238 - 150 = 88 packets
    balances_after_dsp = {b["item_id"]: b for b in client.get("/api/inventory/balances", headers=admin_hdr).json()}
    assert Decimal(balances_after_dsp[murukku_id]["balance"]) == Decimal("88")

    # Step 6: Salesman B places order for Distributor B (Karnataka): 120 packets
    ord_b_resp = client.post(
        "/api/orders",
        headers=sales_b_hdr,
        json={
            "customer_id": customers["Distributor B"]["id"],
            "lines": [{"item_id": murukku_id, "qty": "120", "unit": "packet"}],
        },
    )
    assert ord_b_resp.status_code == 201, ord_b_resp.text
    ord_b_id = ord_b_resp.json()["id"]

    # Admin checks orders: Distributor B shows shortage of 32 packets and IGST regime
    admin_orders = {o["id"]: o for o in client.get("/api/orders", headers=admin_hdr).json()}
    cov_b = admin_orders[ord_b_id]["stock_coverage"]
    assert cov_b["all_covered"] is False
    assert cov_b["tax_regime"] == "IGST"
    assert Decimal(cov_b["lines"][0]["available_packets"]) == Decimal("88")
    assert Decimal(cov_b["lines"][0]["shortage_packets"]) == Decimal("32")
    assert cov_b["preview_taxable_paise"] == 600000
    assert cov_b["preview_igst_paise"] == 30000
    assert cov_b["preview_total_paise"] == 630000

    # Trying to approve Distributor B order while short must fail cleanly
    fail_approve = client.post(f"/api/orders/{ord_b_id}/approve", headers=admin_hdr)
    assert fail_approve.status_code == 400
    assert "32" in fail_approve.json()["detail"]

    # Production planner recommends 1 batch for the 32-packet deficit
    plan = client.get("/api/production/plan", headers=prod_hdr).json()
    assert Decimal(plan[0]["net_deficit_packets"]) == Decimal("32")
    assert plan[0]["recommended_batches"] == 1

    # Step 7: Record payment of Rs 4,000 from Retailer A
    pay_resp = client.post(
        "/api/invoices/payments",
        headers=admin_hdr,
        json={
            "invoice_id": inv_a["invoice_id"],
            "amount_paise": 400000,
            "mode": "UPI",
            "reference_no": "UPI-RETA-4000",
        },
    )
    assert pay_resp.status_code == 201, pay_resp.text
    assert pay_resp.json()["invoice_outstanding_paise"] == 387500  # Rs 3,875.00

    # Step 8: Add labour Rs 1,200 and gas/power Rs 600, then check cost per packet
    ov1 = client.post(
        f"/api/production/runs/{run_id}/overheads",
        headers=prod_hdr,
        json={"category": "LABOUR", "description": "Frying & packing labour", "amount_paise": 120000},
    )
    assert ov1.status_code == 200
    ov2 = client.post(
        f"/api/production/runs/{run_id}/overheads",
        headers=prod_hdr,
        json={"category": "GAS_POWER", "description": "LPG & fryer power", "amount_paise": 60000},
    )
    assert ov2.status_code == 200
    cost_data = ov2.json()
    assert cost_data["material_cost_paise"] == 339000
    assert cost_data["packaging_cost_paise"] == 62000
    assert cost_data["overhead_cost_paise"] == 180000
    assert cost_data["total_cost_paise"] == 581000
    assert cost_data["cost_per_packet_paise"] == 3090  # Rs 30.90/packet

    # Step 9: Pull all reports from Section 4.6 & export XLSX / CSV / PDF + Invoice PDF
    for endpoint in ["sales", "gst", "purchases", "stock", "production", "payments"]:
        r = client.get(f"/api/reports/{endpoint}", headers=auditor_hdr)
        assert r.status_code == 200, f"{endpoint}: {r.text}"

    owner_dash = client.get("/api/reports/owner-dashboard", headers=owner_hdr)
    assert owner_dash.status_code == 200
    assert owner_dash.json()["total_outstanding_paise"] == 387500

    for rep_type in [
        "sales",
        "gst",
        "purchases",
        "stock_summary",
        "stock_ledger",
        "production",
        "production_materials",
        "payments",
        "payments_collections",
    ]:
        xlsx_r = client.get(f"/api/reports/export/{rep_type}?fmt=xlsx", headers=auditor_hdr)
        assert xlsx_r.status_code == 200
        assert xlsx_r.content[:2] == b"PK"

        csv_r = client.get(f"/api/reports/export/{rep_type}?fmt=csv", headers=auditor_hdr)
        assert csv_r.status_code == 200

        pdf_r = client.get(f"/api/reports/export/{rep_type}?fmt=pdf", headers=auditor_hdr)
        assert pdf_r.status_code == 200
        assert pdf_r.content[:4] == b"%PDF"

    prod_rep = client.get("/api/reports/production", headers=auditor_hdr)
    assert prod_rep.status_code == 200
    assert Decimal(prod_rep.json()["runs"][0]["scrap_kg"]) == Decimal("0")
    assert len(prod_rep.json()["runs"][0]["materials"]) == 5

    # Verify creating a second pack size (500 g) sharing the MURUKKU_TRADITIONAL recipe group
    fg_500 = client.post(
        "/api/masters/items",
        headers=admin_hdr,
        json={
            "sku": "FG-MURUKKU-500",
            "name": "Murukku 500 g",
            "category": "FINISHED_GOOD",
            "base_unit": "packet",
            "pack_weight_grams": 500,
            "packets_per_carton": 10,
            "hsn_code": "21069099",
            "gst_rate_bps": 500,
            "selling_price_paise": 11500,
        },
    )
    assert fg_500.status_code == 201
    bom_500 = client.post(
        "/api/masters/boms",
        headers=admin_hdr,
        json={
            "code": "BOM-MURUKKU-500",
            "name": "Murukku 500 g (80-Packet Batch)",
            "recipe_group": "MURUKKU_TRADITIONAL",
            "finished_item_id": fg_500.json()["id"],
            "expected_yield_packets": "80",
            "variance_tolerance_bps": 300,
            "lines": [
                {"item_id": flour_id, "qty_per_batch": "40", "unit": "kg", "line_type": "RAW_MATERIAL"},
                {"item_id": oil_id, "qty_per_batch": "10", "unit": "litre", "line_type": "RAW_MATERIAL"},
            ],
        },
    )
    assert bom_500.status_code == 201
    assert bom_500.json()["recipe_group"] == "MURUKKU_TRADITIONAL"

    inv_pdf = client.get(f"/api/invoices/{inv_a['invoice_id']}/pdf", headers=admin_hdr)
    assert inv_pdf.status_code == 200
    assert inv_pdf.content[:4] == b"%PDF"

    # Verify ledger-vs-batch reconciliation has zero discrepancies
    rec = client.get("/api/inventory/reconcile", headers=auditor_hdr)
    assert rec.status_code == 200
    assert rec.json()["reconciled"] is True
