from decimal import Decimal

from tests.conftest import auth_headers


def test_rbac_isolation_and_read_only_auditor(client):
    sales_a_hdr = auth_headers(client, "salesman_a")
    sales_b_hdr = auth_headers(client, "salesman_b")
    auditor_hdr = auth_headers(client, "auditor")
    admin_hdr = auth_headers(client, "admin")

    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=sales_a_hdr).json()}
    # Salesman only sees FINISHED_GOOD items
    assert "RM-FLOUR" not in items
    assert "FG-MURUKKU-200" in items

    customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=sales_a_hdr).json()}

    # Salesman A places an order
    r_a = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={
            "customer_id": customers["Retailer A"]["id"],
            "lines": [{"item_id": items["FG-MURUKKU-200"]["id"], "qty": "10", "unit": "packet"}],
        },
    )
    assert r_a.status_code == 201
    ord_a_id = r_a.json()["id"]

    # Salesman B cannot see Salesman A's order
    b_orders = client.get("/api/orders", headers=sales_b_hdr).json()
    assert all(o["id"] != ord_a_id for o in b_orders)

    # Salesman cannot approve orders, view RM balances, or create items
    assert client.post(f"/api/orders/{ord_a_id}/approve", headers=sales_a_hdr).status_code == 403
    assert client.get("/api/inventory/balances", headers=sales_a_hdr).status_code == 403

    # Accountant/Auditor is strictly read-only
    assert client.get("/api/reports/sales", headers=auditor_hdr).status_code == 200
    assert client.post(f"/api/orders/{ord_a_id}/approve", headers=auditor_hdr).status_code == 403
    assert (
        client.post(
            "/api/inventory/adjustments",
            headers=auditor_hdr,
            json={"item_id": items["FG-MURUKKU-200"]["id"], "qty_delta": "5", "reason": "test"},
        ).status_code
        == 403
    )

    # Admin can approve within opening 50 packets
    assert client.post(f"/api/orders/{ord_a_id}/approve", headers=admin_hdr).status_code == 200


def test_offline_order_sync_idempotency(client):
    sales_a_hdr = auth_headers(client, "salesman_a")
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=sales_a_hdr).json()}
    customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=sales_a_hdr).json()}

    payload = {
        "orders": [
            {
                "customer_id": customers["Retailer A"]["id"],
                "client_order_id": "offline-uuid-1001",
                "created_offline": True,
                "lines": [{"item_id": items["FG-MURUKKU-200"]["id"], "qty": "1", "unit": "carton"}],
            }
        ]
    }
    first = client.post("/api/orders/sync", headers=sales_a_hdr, json=payload)
    assert first.status_code == 200
    assert first.json()["results"][0]["created"] is True

    # Retry same offline payload -> must deduplicate cleanly (1 carton = 20 packets)
    second = client.post("/api/orders/sync", headers=sales_a_hdr, json=payload)
    assert second.status_code == 200
    assert second.json()["results"][0]["created"] is False

    orders = client.get("/api/orders", headers=sales_a_hdr).json()
    matching = [o for o in orders if o["client_order_id"] == "offline-uuid-1001"]
    assert len(matching) == 1
    assert Decimal(matching[0]["lines"][0]["qty_packets"]) == Decimal("20")


def test_credit_note_cancellation_and_restock(client):
    sales_a_hdr = auth_headers(client, "salesman_a")
    admin_hdr = auth_headers(client, "admin")
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=admin_hdr).json()}
    customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=admin_hdr).json()}
    fg_id = items["FG-MURUKKU-200"]["id"]

    ord_resp = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={
            "customer_id": customers["Retailer A"]["id"],
            "lines": [{"item_id": fg_id, "qty": "20", "unit": "packet"}],
        },
    )
    inv_resp = client.post(f"/api/orders/{ord_resp.json()['id']}/invoice", headers=admin_hdr)
    inv_id = inv_resp.json()["invoice_id"]
    client.post(f"/api/invoices/{inv_id}/dispatch", headers=admin_hdr)

    bal_after_dsp = {b["item_id"]: b for b in client.get("/api/inventory/balances", headers=admin_hdr).json()}
    assert Decimal(bal_after_dsp[fg_id]["balance"]) == Decimal("30")

    # Cancel via Credit Note with restock
    cn_resp = client.post(
        f"/api/invoices/{inv_id}/cancel",
        headers=admin_hdr,
        json={"reason": "Customer rejected damaged outer box", "restock_returned": True},
    )
    assert cn_resp.status_code == 200
    assert cn_resp.json()["credit_note_number"].startswith("CN/")
    assert cn_resp.json()["invoice"]["status"] == "CANCELLED"

    bal_after_ret = {b["item_id"]: b for b in client.get("/api/inventory/balances", headers=admin_hdr).json()}
    assert Decimal(bal_after_ret[fg_id]["balance"]) == Decimal("50")

    # Audit log contains cancellation entry
    audits = client.get("/api/audit", headers=admin_hdr).json()
    assert any(a["action"] == "CANCEL_CREDIT_NOTE" for a in audits)


def test_customer_special_price_and_partial_dispatch(client):
    admin_hdr = auth_headers(client, "admin")
    sales_b_hdr = auth_headers(client, "salesman_b")
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=admin_hdr).json()}
    customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=admin_hdr).json()}
    fg_id = items["FG-MURUKKU-200"]["id"]
    dist_b_id = customers["Distributor B"]["id"]

    # Set special customer price Rs 47.50 for >= 20 pkts
    cp_resp = client.post(
        "/api/masters/customer-prices",
        headers=admin_hdr,
        json={
            "customer_id": dist_b_id,
            "item_id": fg_id,
            "special_price_paise": 4750,
            "min_qty": "20",
            "scheme_note": "Distributor Bulk Rate",
        },
    )
    assert cp_resp.status_code == 201

    ord_resp = client.post(
        "/api/orders",
        headers=sales_b_hdr,
        json={
            "customer_id": dist_b_id,
            "lines": [{"item_id": fg_id, "qty": "30", "unit": "packet"}],
        },
    )
    assert ord_resp.status_code == 201
    assert ord_resp.json()["lines"][0]["unit_price_paise"] == 4750

    inv_resp = client.post(f"/api/orders/{ord_resp.json()['id']}/invoice", headers=admin_hdr)
    assert inv_resp.status_code == 201
    inv_id = inv_resp.json()["invoice_id"]

    # Partial dispatch 12 of 30 packets, then remaining 18 packets
    invoices = client.get("/api/invoices", headers=admin_hdr).json()
    inv_line_id = next(i for i in invoices if i["id"] == inv_id)["lines"][0]["id"]
    p1 = client.post(
        f"/api/invoices/{inv_id}/dispatch",
        headers=admin_hdr,
        json={"lines": [{"invoice_line_id": inv_line_id, "qty_packets": "12"}]},
    )
    assert p1.status_code == 201
    assert p1.json()["dispatch_status"] == "PARTIAL"

    p2 = client.post(
        f"/api/invoices/{inv_id}/dispatch",
        headers=admin_hdr,
        json={"lines": [{"invoice_line_id": inv_line_id, "qty_packets": "18"}]},
    )
    assert p2.status_code == 201
    assert p2.json()["dispatch_status"] == "DISPATCHED"
