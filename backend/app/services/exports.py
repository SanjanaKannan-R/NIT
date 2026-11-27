import csv
import io
import re
from xml.sax.saxutils import escape as xml_escape

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.config import settings
from app.models import Invoice
from app.utils.money import paise_to_rupees

_SAFE_NEGATIVE_NUMBER_RE = re.compile(r"^-\d+(?:\.\d+)?$")


def _sanitize_spreadsheet_cell(value):
    """Neutralize CSV/Excel formula injection (CWE-1236) while keeping plain negative numbers intact."""
    if not isinstance(value, str):
        return value
    stripped = value.lstrip(" ")
    if stripped and stripped[0] in ("=", "+", "-", "@", "\t", "\r"):
        if _SAFE_NEGATIVE_NUMBER_RE.fullmatch(stripped):
            return value
        return f"'{value}"
    if value and value[0] in ("\t", "\r"):
        return f"'{value}"
    return value


def _rs(paise: int) -> str:
    return f"Rs. {paise_to_rupees(paise):,.2f}"


def generate_invoice_pdf(invoice: Invoice) -> bytes:
    """Generate a GST-compliant Tax Invoice PDF using ReportLab with XML-escaped text."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm, bottomMargin=14 * mm)
    styles = getSampleStyleSheet()
    elements = []

    title_style = styles["Title"]
    title_style.fontSize = 15
    normal = styles["Normal"]
    normal.fontSize = 9

    elements.append(Paragraph(f"<b>TAX INVOICE</b> — {xml_escape(settings.factory_legal_name)}", title_style))
    elements.append(
        Paragraph(
            f"{xml_escape(settings.factory_address)}<br/>"
            f"<b>GSTIN:</b> {xml_escape(settings.factory_gstin)} | "
            f"<b>State:</b> {xml_escape(settings.factory_state_name)} ({xml_escape(settings.factory_state_code)}) | "
            f"<b>Ph:</b> {xml_escape(settings.factory_phone)}",
            normal,
        )
    )
    elements.append(Spacer(1, 6 * mm))

    cust = invoice.customer
    meta_data = [
        ["Invoice No:", invoice.invoice_number, "Invoice Date:", invoice.invoice_date.isoformat()],
        ["Financial Year:", invoice.financial_year, "Due Date:", invoice.due_date.isoformat()],
        ["Order Ref:", invoice.order.order_number, "Place of Supply:", f"{invoice.place_of_supply_state} ({invoice.place_of_supply_code})"],
        ["Bill To:", f"{cust.name} ({cust.customer_type})", "Customer GSTIN:", cust.gstin or "Unregistered"],
        ["Customer Address:", cust.address or "-", "Status:", invoice.status],
    ]
    meta_table = Table(meta_data, colWidths=[30 * mm, 60 * mm, 32 * mm, 58 * mm])
    meta_table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.grey),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.lightgrey),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(meta_table)
    elements.append(Spacer(1, 6 * mm))

    headers = ["#", "Product / Description", "HSN", "Qty (Pkts)", "Rate", "Taxable", "GST %", "CGST", "SGST", "IGST", "Total"]
    rows = [headers]
    for idx, ln in enumerate(invoice.lines, start=1):
        rows.append(
            [
                str(idx),
                ln.item.name,
                ln.hsn_code,
                f"{ln.qty_packets:.0f}",
                _rs(ln.unit_price_paise),
                _rs(ln.taxable_value_paise),
                f"{ln.gst_rate_bps / 100:.1f}%",
                _rs(ln.cgst_paise),
                _rs(ln.sgst_paise),
                _rs(ln.igst_paise),
                _rs(ln.total_paise),
            ]
        )

    rows.append(
        [
            "",
            "TOTAL",
            "",
            "",
            "",
            _rs(invoice.taxable_value_paise),
            "",
            _rs(invoice.cgst_paise),
            _rs(invoice.sgst_paise),
            _rs(invoice.igst_paise),
            _rs(invoice.total_paise),
        ]
    )

    col_w = [7 * mm, 38 * mm, 16 * mm, 14 * mm, 16 * mm, 19 * mm, 11 * mm, 14 * mm, 14 * mm, 13 * mm, 18 * mm]
    items_table = Table(rows, colWidths=col_w)
    items_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#f1f5f9")),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
                ("BOX", (0, 0), (-1, -1), 0.7, colors.black),
                ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.grey),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(items_table)
    elements.append(Spacer(1, 6 * mm))

    outstanding = max(0, invoice.total_paise - invoice.paid_paise) if invoice.status != "CANCELLED" else 0
    elements.append(
        Paragraph(
            f"<b>Paid:</b> {_rs(invoice.paid_paise)} &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"<b>Balance Due:</b> {_rs(outstanding)} &nbsp;&nbsp;|&nbsp;&nbsp; "
            f"<b>Supply Regime:</b> {'Inter-State IGST' if invoice.is_interstate else 'Intra-State CGST + SGST'}",
            normal,
        )
    )
    elements.append(Spacer(1, 8 * mm))
    elements.append(
        Paragraph(
            f"<i>For {xml_escape(settings.factory_legal_name)} — Authorised Signatory (System Generated GST Tax Invoice)</i>",
            normal,
        )
    )

    doc.build(elements)
    return buf.getvalue()


def export_table_csv(headers: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([_sanitize_spreadsheet_cell(str(h)) for h in headers])
    for row in rows:
        writer.writerow([_sanitize_spreadsheet_cell(c) for c in row])
    return buf.getvalue().encode("utf-8-sig")


def export_table_xlsx(sheet_name: str, headers: list[str], rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]

    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")

    ws.append([_sanitize_spreadsheet_cell(str(h)) for h in headers])
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = header_font
        cell.fill = header_fill

    for row in rows:
        ws.append([_sanitize_spreadsheet_cell(c) for c in row])

    for col in ws.columns:
        max_len = max((len(str(cell.value or "")) for cell in col), default=10)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 42)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_table_pdf(title: str, subtitle: str, headers: list[str], rows: list[list]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=12 * mm,
        bottomMargin=12 * mm,
    )
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"<b>{xml_escape(title)}</b>", styles["Heading2"]),
        Paragraph(xml_escape(subtitle), styles["Normal"]),
        Spacer(1, 4 * mm),
    ]

    safe_rows = [[str(c) for c in headers]]
    for r in rows:
        safe_rows.append([str(c) for c in r])

    if len(safe_rows) == 1:
        safe_rows.append(["No records found for selected period"] + [""] * (len(headers) - 1))

    table = Table(safe_rows, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.black),
                ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.grey),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("PADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    elements.append(table)
    doc.build(elements)
    return buf.getvalue()
