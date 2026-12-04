import csv
import io
from flask import Flask, render_template, request, jsonify, Response

app = Flask(__name__, template_folder='static/templates')


def simplify_debts(members, expenses, settled_transactions):
    # builds a net balance for each person, then greedily pairs
    # the biggest debtor with the biggest creditor to minimise transfers
    balances = {m: 0.0 for m in members}

    for exp in expenses:
        payer  = exp.get("payer")
        amount = float(exp.get("amount", 0))
        splits = exp.get("splits", {})

        if payer in balances:
            balances[payer] += amount

        for member, share in splits.items():
            if member in balances:
                balances[member] -= float(share)

    # factor in payments that are already marked as settled
    for tx in settled_transactions:
        sender   = tx.get("from")
        receiver = tx.get("to")
        amount   = float(tx.get("amount", 0))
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


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/settle", methods=["POST"])
def calculate_settlements():
    data    = request.get_json(silent=True) or {}
    members = data.get("members", [])
    expenses = data.get("expenses", [])
    settled  = data.get("settled", [])

    if not isinstance(members, list):
        return jsonify({"error": "Invalid members format"}), 400

    # empty group is fine — just return zeroed data
    if not members:
        return jsonify({"total_spend": 0.0, "balances": {}, "transfers": []})

    balances, transfers = simplify_debts(members, expenses, settled)
    total_spend = round(sum(float(e.get("amount", 0)) for e in expenses), 2)

    return jsonify({"total_spend": total_spend, "balances": balances, "transfers": transfers})


@app.route("/api/export/csv", methods=["POST"])
def export_csv():
    data       = request.get_json(silent=True) or {}
    group_name = data.get("group_name", "SplitLedger_Group")
    expenses   = data.get("expenses", [])

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Date", "Description", "Category", "Paid By", "Total Amount", "Split Breakdown"])

    for exp in expenses:
        splits_str = "; ".join([f"{k}: {v}" for k, v in exp.get("splits", {}).items()])
        writer.writerow([
            exp.get("date", ""),
            exp.get("title", ""),
            exp.get("category", ""),
            exp.get("payer", ""),
            exp.get("amount", 0),
            splits_str
        ])

    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment;filename={group_name.replace(' ', '_')}_expenses.csv"}
    )


if __name__ == "__main__":
    # 0.0.0.0 lets your phone access the server on the same Wi-Fi
    app.run(host="0.0.0.0", port=5000, debug=True)
