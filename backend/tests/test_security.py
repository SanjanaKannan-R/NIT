from datetime import datetime, timedelta, timezone
import io

import jwt
from openpyxl import load_workbook
import pytest

from app.config import DEV_DEFAULT_JWT_SECRET, Settings, settings
from app.services.exports import export_table_csv, export_table_pdf, export_table_xlsx
from tests.conftest import auth_headers


def test_salesman_idor_and_price_tampering_blocked(client):
    sales_a_hdr = auth_headers(client, "salesman_a")
    sales_b_hdr = auth_headers(client, "salesman_b")
    admin_hdr = auth_headers(client, "admin")

    # Salesman A should only see customers assigned to A (or unassigned), never Distributor B
    a_customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=sales_a_hdr).json()}
    assert "Retailer A" in a_customers
    assert "Distributor B" not in a_customers

    all_customers = {c["name"]: c for c in client.get("/api/masters/customers", headers=admin_hdr).json()}
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=admin_hdr).json()}
    fg_id = items["FG-MURUKKU-200"]["id"]
    dist_b_id = all_customers["Distributor B"]["id"]
    ret_a_id = all_customers["Retailer A"]["id"]

    # Salesman A cannot place an order for Salesman B's customer
    cross_order = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={"customer_id": dist_b_id, "lines": [{"item_id": fg_id, "qty": "5", "unit": "packet"}]},
    )
    assert cross_order.status_code == 400
    assert "not assigned" in cross_order.json()["detail"].lower()

    # Salesman cannot override official price list rate (e.g., 1 paisa)
    tampered_price = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={
            "customer_id": ret_a_id,
            "lines": [{"item_id": fg_id, "qty": "5", "unit": "packet", "unit_price_paise": 1}],
        },
    )
    assert tampered_price.status_code == 400
    assert "override" in tampered_price.json()["detail"].lower()

    # Salesman B cannot hijack Salesman A's client_order_id
    r_a = client.post(
        "/api/orders",
        headers=sales_a_hdr,
        json={
            "customer_id": ret_a_id,
            "client_order_id": "unique-salesman-a-uuid",
            "created_offline": True,
            "lines": [{"item_id": fg_id, "qty": "5", "unit": "packet"}],
        },
    )
    assert r_a.status_code == 201
    r_b_collision = client.post(
        "/api/orders",
        headers=sales_b_hdr,
        json={
            "customer_id": dist_b_id,
            "client_order_id": "unique-salesman-a-uuid",
            "created_offline": True,
            "lines": [{"item_id": fg_id, "qty": "5", "unit": "packet"}],
        },
    )
    assert r_b_collision.status_code == 400


def test_negative_quantities_and_invalid_inputs_rejected(client):
    admin_hdr = auth_headers(client, "admin")
    prod_hdr = auth_headers(client, "production")
    items = {i["sku"]: i for i in client.get("/api/masters/items", headers=admin_hdr).json()}
    suppliers = {s["name"]: s for s in client.get("/api/masters/suppliers", headers=admin_hdr).json()}
    boms = client.get("/api/masters/boms", headers=admin_hdr).json()

    # Negative purchase quantity rejected at schema validation
    bad_pur = client.post(
        "/api/purchases",
        headers=prod_hdr,
        json={
            "supplier_id": suppliers["Cauvery Agro Mills"]["id"],
            "supplier_invoice_no": "BAD-001",
            "lines": [{"item_id": items["RM-FLOUR"]["id"], "qty": "-10", "unit": "kg", "rate_per_base_paise": 4500}],
        },
    )
    assert bad_pur.status_code == 422

    # Negative raw material issue or non-BOM item rejected
    bad_run = client.post(
        "/api/production/runs/start",
        headers=prod_hdr,
        json={
            "bom_id": boms[0]["id"],
            "batches": "1",
            "raw_materials": [{"item_id": items["RM-FLOUR"]["id"], "qty": "-5", "unit": "kg"}],
        },
    )
    assert bad_run.status_code == 422

    # Invalid customer GST state code rejected
    bad_cust = client.post(
        "/api/masters/customers",
        headers=admin_hdr,
        json={"name": "Bad State", "customer_type": "RETAILER", "state_name": "TN", "state_code": "XX"},
    )
    assert bad_cust.status_code == 422

    # Excessive query limit rejected
    assert client.get("/api/audit?limit=5000", headers=admin_hdr).status_code == 422


def test_jwt_hardening_logout_revocation_and_password_change(client):
    # Forged / missing-claims token returns 401 cleanly (never 500)
    bad_sub_token = jwt.encode(
        {
            "sub": "not-an-int",
            "type": "access",
            "jti": "abc",
            "iss": "kaveri-erp",
            "aud": "kaveri-erp-web",
            "iat": datetime.now(timezone.utc),
            "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {bad_sub_token}"}).status_code == 401

    # Missing issuer/audience token rejected
    legacy_token = jwt.encode(
        {"sub": "1", "exp": datetime.now(timezone.utc) + timedelta(minutes=10)},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {legacy_token}"}).status_code == 401

    # Logout revokes current JWT immediately
    hdr = auth_headers(client, "salesman_a")
    assert client.get("/api/auth/me", headers=hdr).status_code == 200
    assert client.post("/api/auth/logout", headers=hdr).status_code == 200
    assert client.get("/api/auth/me", headers=hdr).status_code == 401

    # Password rotation revokes old token and enforces min length
    hdr2 = auth_headers(client, "salesman_b")
    weak_pw = client.post(
        "/api/auth/change-password",
        headers=hdr2,
        json={"current_password": "demo123", "new_password": "short"},
    )
    assert weak_pw.status_code == 422

    pw_resp = client.post(
        "/api/auth/change-password",
        headers=hdr2,
        json={"current_password": "demo123", "new_password": "StrongPassword!99"},
    )
    assert pw_resp.status_code == 200
    new_token = pw_resp.json()["access_token"]
    assert client.get("/api/auth/me", headers=hdr2).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_token}"}).status_code == 200


def test_login_rate_limiting(client):
    for _ in range(settings.login_rate_limit_attempts):
        resp = client.post("/api/auth/login", json={"username": "admin", "password": "wrong-password"})
        assert resp.status_code == 401

    blocked = client.post("/api/auth/login", json={"username": "admin", "password": "wrong-password"})
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers


def test_spreadsheet_formula_injection_and_pdf_escaping():
    headers = ["Party", "Amount", "Reason"]
    rows = [
        ["=HYPERLINK(\"http://evil.example\",\"click\")", "-187.50", "+cmd|'/C calc'!A0"],
        ["@SUM(1+1)", "500.00", "Normal <script>&<b>text</b>"],
    ]

    csv_text = export_table_csv(headers, rows).decode("utf-8-sig")
    assert "'=HYPERLINK" in csv_text
    assert "'+cmd" in csv_text
    assert "'@SUM" in csv_text
    assert ",-187.50," in csv_text

    xlsx_bytes = export_table_xlsx("Test", headers, rows)
    wb = load_workbook(io.BytesIO(xlsx_bytes))
    ws = wb.active
    assert ws["A2"].value.startswith("'=")
    assert ws["B2"].value == "-187.50"
    assert ws["C2"].value.startswith("'+")
    assert ws["A3"].value.startswith("'@")

    pdf_bytes = export_table_pdf("Report <Title> & Audit", "Period <2026> & Beyond", headers, rows)
    assert pdf_bytes[:4] == b"%PDF"


def test_security_headers_cors_and_production_secret_guard(client):
    resp = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
    assert resp.status_code == 200
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "DENY"
    assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert resp.headers.get("Cache-Control") == "no-store"
    assert "access-control-allow-origin" not in {k.lower() for k in resp.headers.keys()}

    allowed_resp = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert allowed_resp.headers.get("access-control-allow-origin") == "http://localhost:5173"

    with pytest.raises(RuntimeError):
        Settings(environment="production", jwt_secret=DEV_DEFAULT_JWT_SECRET).validate_security_config()
