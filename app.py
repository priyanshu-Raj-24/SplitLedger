import io
import os
import re
import zipfile
from datetime import datetime
from urllib.parse import quote
from xml.sax.saxutils import escape
from flask import Flask, render_template, request, jsonify, Response

app = Flask(__name__, template_folder='static/templates')


def simplify_debts(members, expenses, settled_transactions):
    # build net balances, then match largest debtor to largest creditor to minimize transfers
    balances = {m: 0.0 for m in members}

    for exp in expenses:
        payer  = exp.get("payer")
        amount = float(exp.get("amount") or 0)
        splits = exp.get("splits") or {}

        if payer in balances:
            balances[payer] += amount

        for member, share in splits.items():
            if member in balances:
                balances[member] -= float(share or 0)

    # adjust balances for payments already marked as paid
    for tx in settled_transactions:
        sender   = tx.get("from")
        receiver = tx.get("to")
        amount   = float(tx.get("amount") or 0)
        if sender in balances and receiver in balances:
            balances[sender]   += amount
            balances[receiver] -= amount

    debtors   = []
    creditors = []
    for member, bal in balances.items():
        bal = round(bal, 2)
        if bal < -0.01:
            debtors.append([member, -bal])
        elif bal > 0.01:
            creditors.append([member, bal])

    transactions = []
    while debtors and creditors:
        debtors.sort(key=lambda x: x[1], reverse=True)
        creditors.sort(key=lambda x: x[1], reverse=True)

        debtor,   debt_amt = debtors[0]
        creditor, cred_amt = creditors[0]

        settle_amt = round(min(debt_amt, cred_amt), 2)
        if settle_amt > 0:
            transactions.append({"from": debtor, "to": creditor, "amount": settle_amt})

        debtors[0][1]   = round(debt_amt - settle_amt, 2)
        creditors[0][1] = round(cred_amt - settle_amt, 2)

        if debtors[0][1]   <= 0.01: debtors.pop(0)
        if creditors[0][1] <= 0.01: creditors.pop(0)

    return {k: round(v, 2) for k, v in balances.items()}, transactions


def _xml_text(value):
    # strip XML-illegal control characters before escaping
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(value))
    return escape(cleaned)


def _col_letter(idx):
    letters = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


def build_xlsx_report(group_name, members, expenses, settled, site_url=""):
    balances, transfers = simplify_debts(members, expenses, settled)
    total_spend = round(sum(float(e.get("amount", 0) or 0) for e in expenses), 2)
    exported_on = datetime.now().strftime("%Y-%m-%d %H:%M")

    # track rows as lists of (col_idx_1based, kind, value, style_id)
    rows = []
    merges = []
    col_widths = {1: 15, 2: 26, 3: 16, 4: 18, 5: 17, 6: 44}

    def add_row(cells, height=None):
        r_num = len(rows) + 1
        rows.append((r_num, cells, height))
        for col_i, kind, val, _ in cells:
            if col_i in col_widths and kind == "s":
                text_len = max((len(line) for line in str(val).splitlines()), default=0)
                if not any(m.startswith(f"{_col_letter(col_i)}{r_num}:") for m in merges):
                    col_widths[col_i] = min(64, max(col_widths[col_i], text_len + 4))
        return r_num

    # row 1: branded header banner
    merges.append("A1:F1")
    add_row([
        (1, "s", "SplitLedger — Group Expense Report", 1),
        (2, "s", "", 1), (3, "s", "", 1), (4, "s", "", 1), (5, "s", "", 1), (6, "s", "", 1),
    ], height=28)

    # rows 2-3: group & website summary block
    add_row([
        (1, "s", "Group", 2),
        (2, "s", group_name, 3),
        (3, "s", "Members", 2),
        (4, "s", f"{len(members)} ({', '.join(members)})" if members else "0", 3),
        (5, "s", "Total Spent", 2),
        (6, "n", total_spend, 9),
    ], height=22)

    add_row([
        (1, "s", "Website", 2),
        (2, "s", site_url or "SplitLedger Web App", 3),
        (3, "s", "Exported", 2),
        (4, "s", exported_on, 3),
        (5, "s", "Status", 2),
        (6, "s", f"{len(transfers)} payment(s) pending" if transfers else "All settled up", 3),
    ], height=22)

    # spacer
    add_row([], height=10)

    # expenses section
    add_row([(1, "s", "Expenses", 4)], height=22)
    add_row([
        (1, "s", "Date", 5),
        (2, "s", "Description", 5),
        (3, "s", "Category", 5),
        (4, "s", "Paid By", 5),
        (5, "s", "Amount", 5),
        (6, "s", "Split Breakdown", 5),
    ], height=22)

    exp_start = len(rows) + 1
    for exp in expenses:
        amt = round(float(exp.get("amount") or 0), 2)
        splits_dict = exp.get("splits") or {}
        splits_str = "; ".join(f"{k}: ₹{float(v or 0):.2f}" for k, v in splits_dict.items())
        add_row([
            (1, "s", exp.get("date", ""), 6),
            (2, "s", exp.get("title", ""), 6),
            (3, "s", exp.get("category", ""), 6),
            (4, "s", exp.get("payer", ""), 6),
            (5, "n", amt, 7),
            (6, "s", splits_str, 6),
        ])
    exp_end = len(rows)

    if expenses:
        add_row([
            (1, "s", "Total", 8),
            (2, "s", f"{len(expenses)} expense(s)", 8),
            (3, "s", "", 8),
            (4, "s", "", 8),
            (5, "f", (f"SUM(E{exp_start}:E{exp_end})", total_spend), 9),
            (6, "s", "", 8),
        ], height=21)
    else:
        add_row([(1, "s", "No expenses recorded.", 12)])

    # spacer
    add_row([], height=12)

    # member balances section
    add_row([(1, "s", "Member Balances", 4)], height=22)
    add_row([
        (1, "s", "Member", 5),
        (2, "s", "Net Balance", 5),
        (3, "s", "Status", 5),
    ], height=22)

    for m in members:
        bal = round(balances.get(m, 0.0), 2)
        if bal > 0.01:
            bal_style, status_txt = 10, "Gets back"
        elif bal < -0.01:
            bal_style, status_txt = 11, "Needs to settle up"
        else:
            bal_style, status_txt = 13, "Settled"
        add_row([
            (1, "s", m, 6),
            (2, "n", bal, bal_style),
            (3, "s", status_txt, 6),
        ])

    # spacer
    add_row([], height=12)

    # settle-up plan section
    add_row([(1, "s", "Settle Up Plan", 4)], height=22)
    add_row([
        (1, "s", "From", 5),
        (2, "s", "To", 5),
        (3, "s", "Amount", 5),
        (4, "s", "Status", 5),
    ], height=22)

    if transfers:
        for tx in transfers:
            add_row([
                (1, "s", tx["from"], 6),
                (2, "s", tx["to"], 6),
                (3, "n", round(float(tx["amount"]), 2), 7),
                (4, "s", "Pending", 6),
            ])
    else:
        add_row([(1, "s", "Everyone is settled up.", 12)])

    cols_xml = "".join(
        f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>'
        for i, w in sorted(col_widths.items())
    )

    row_xml_parts = []
    for r_num, cells, height in rows:
        ht_attr = f' ht="{height}" customHeight="1"' if height else ""
        if not cells:
            row_xml_parts.append(f'<row r="{r_num}"{ht_attr}/>')
            continue
        cell_parts = []
        for col_i, kind, val, style_id in cells:
            ref = f"{_col_letter(col_i)}{r_num}"
            if kind == "n":
                cell_parts.append(f'<c r="{ref}" s="{style_id}"><v>{float(val):.2f}</v></c>')
            elif kind == "f":
                formula, cached = val
                cell_parts.append(f'<c r="{ref}" s="{style_id}"><f>{_xml_text(formula)}</f><v>{float(cached):.2f}</v></c>')
            else:
                cell_parts.append(
                    f'<c r="{ref}" t="inlineStr" s="{style_id}"><is><t>{_xml_text(val)}</t></is></c>'
                )
        row_xml_parts.append(f'<row r="{r_num}"{ht_attr}>{"".join(cell_parts)}</row>')

    merges_xml = (
        f'<mergeCells count="{len(merges)}">'
        + "".join(f'<mergeCell ref="{m}"/>' for m in merges)
        + "</mergeCells>"
    ) if merges else ""

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<dimension ref="A1:F{len(rows)}"/>'
        '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
        '<sheetFormatPr defaultRowHeight="19"/>'
        f'<cols>{cols_xml}</cols>'
        f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
        f'{merges_xml}'
        '</worksheet>'
    )

    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<numFmts count="2">'
        '<numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0.00"/>'
        '<numFmt numFmtId="165" formatCode="+&quot;₹&quot;#,##0.00;-&quot;₹&quot;#,##0.00;&quot;₹&quot;0.00"/>'
        '</numFmts>'
        '<fonts count="6">'
        '<font><sz val="11"/><color rgb="FF1B1C19"/><name val="Calibri"/></font>'
        '<font><b/><sz val="14"/><color rgb="FF18271C"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF18271C"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF275138"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FFC14D36"/><name val="Calibri"/></font>'
        '<font><sz val="10"/><color rgb="FF6E706A"/><name val="Calibri"/></font>'
        '</fonts>'
        '<fills count="4">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFB7D3BC"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFEFECE4"/></patternFill></fill>'
        '</fills>'
        '<borders count="3">'
        '<border><left/><right/><top/><bottom/><diagonal/></border>'
        '<border>'
        '<left style="thin"><color rgb="FFD5D2CA"/></left>'
        '<right style="thin"><color rgb="FFD5D2CA"/></right>'
        '<top style="thin"><color rgb="FFD5D2CA"/></top>'
        '<bottom style="thin"><color rgb="FFD5D2CA"/></bottom>'
        '<diagonal/>'
        '</border>'
        '<border>'
        '<left style="thin"><color rgb="FF99BC9F"/></left>'
        '<right style="thin"><color rgb="FF99BC9F"/></right>'
        '<top style="thin"><color rgb="FF99BC9F"/></top>'
        '<bottom style="thin"><color rgb="FF99BC9F"/></bottom>'
        '<diagonal/>'
        '</border>'
        '</borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="14">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" indent="1"/></xf>'
        '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="2" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>'
        '<xf numFmtId="165" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>'
        '<xf numFmtId="165" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>'
        '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        '<xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>'
        '</cellXfs>'
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        '</styleSheet>'
    )

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '</Types>'
    )

    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )

    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="SplitLedger Report" sheetId="1" r:id="rId1"/></sheets>'
        '</workbook>'
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/settle", methods=["POST"])
def calculate_settlements():
    data     = request.get_json(silent=True) or {}
    members  = data.get("members", [])
    expenses = data.get("expenses", [])
    settled  = data.get("settled", [])

    if not isinstance(members, list):
        return jsonify({"error": "Invalid members format"}), 400

    # empty group returns zeroed balances instead of an error
    if not members:
        return jsonify({"total_spend": 0.0, "balances": {}, "transfers": []})

    balances, transfers = simplify_debts(members, expenses, settled)
    total_spend = round(sum(float(e.get("amount", 0)) for e in expenses), 2)

    return jsonify({"total_spend": total_spend, "balances": balances, "transfers": transfers})


@app.route("/api/export/excel", methods=["POST"])
@app.route("/api/export/csv", methods=["POST"])
def export_excel():
    data       = request.get_json(silent=True) or {}
    group_name = str(data.get("group_name") or "SplitLedger_Group")
    members    = data.get("members") or []
    expenses   = data.get("expenses") or []
    settled    = data.get("settled") or []
    site_url   = str(data.get("site_url") or request.host_url.rstrip("/"))

    xlsx_bytes = build_xlsx_report(group_name, members, expenses, settled, site_url)

    # keep Content-Disposition pure latin-1/ASCII so emoji group names never crash send_header
    safe_ascii = re.sub(r"[^A-Za-z0-9_-]+", "_", group_name).strip("_") or "SplitLedger_Group"
    utf8_name  = quote(f"{group_name.replace(' ', '_')}_SplitLedger.xlsx")

    return Response(
        xlsx_bytes,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename=\"{safe_ascii}_SplitLedger.xlsx\"; filename*=UTF-8''{utf8_name}"
        }
    )


if __name__ == "__main__":
    # bind to 0.0.0.0 so devices on local Wi-Fi or cloud hosts can reach the app
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)
