# SplitLedger

> **A group expense tracker and settlement calculator built with Flask and vanilla JavaScript.**

SplitLedger helps friend groups, roommates, and travel companions log shared expenses, view live balances, and settle up with the fewest possible transfers. No sign-up or database required — all group data is stored locally in your browser.

---

## Features

| Feature | Description |
|---|---|
| **Multiple Groups** | Create separate groups with an optional icon and manage them from the sidebar |
| **Empty-State Start** | Starts clean with no pre-filled sample trip or dummy members |
| **Flexible Splits** | Log expenses with equal, exact (`₹`), or percentage (`%`) splits |
| **Member Management** | Add members upfront, mid-expense via the payer dropdown, or retroactively split past expenses |
| **One-Tap WhatsApp Share** | Optional WhatsApp number when creating a group opens a pre-filled `wa.me` message in one tap |
| **Minimum-Transfer Settlement** | Computes net balances and simplifies debts into the minimum number of payments |
| **Mark Paid** | Record completed settlements directly from the **Settle up** panel or popup |
| **Section Popups** | Click **Expenses**, **Settle up**, or **Members** in the sidebar to inspect and act in a focused modal |
| **Excel Export (`.xlsx`)** | Generates a styled native `.xlsx` workbook with branding, website URL, expenses, total `SUM` formula, member balances, and settle-up plan |
| **Light & Dark Themes** | Warm paper light mode and charcoal dark mode with saved preference |
| **Mobile Ready** | Slide-over navigation drawer, bottom-sheet modals, touch-friendly controls, and local Wi-Fi access |
| **Print & Reset** | Print-friendly summary view plus options to clear expenses, reset the active group, or wipe all data |

---

## Layout Overview

```
┌──────────────┬────────────────────────────────────────────────┐
│ SplitLedger  │  Dinner with Friends           [+ Add Expense] │
│              │  3 members                                     │
│ ▣ Overview   │                                                │
│ ≡ Expenses   │  [Total spent]  [Group Members]  [Status]      │
│ ⇄ Settle up  │                                                │
│ ◎ Members    │  Expenses (Who paid what)  │ Settle up         │
│ ↓ Export     │  • Pizza & Drinks   ₹300   │ Priyanshu owes    │
│              │  • Cab Ride         ₹198   │ Rohit  ₹166.00    │
│ + Add member │                            │      [Mark Paid]  │
│ ⎙ Print      │                                                │
│              │  Balances                                      │
│ GROUPS       │  • Priyanshu               -₹166.00            │
│ • Dinner     │  • Rohit                   +₹100.00            │
│ + New group  │  • Abhijeet                +₹66.00             │
└──────────────┴────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3 · Flask 3.0 |
| **Excel Export** | Pure Python standard library OOXML `.xlsx` generator (`zipfile` + XML) |
| **Frontend** | Vanilla JavaScript (ES6+) · Inter font |
| **Storage** | Browser `localStorage` |
| **Production Server** | Gunicorn (`gunicorn app:app`) |

---

## Run Locally

### Prerequisites
- Python 3.9 or higher
- `pip`

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_NAME/SplitLedger.git
cd SplitLedger

# 2. Install dependencies
pip install -r requirements.txt

# 3. Start the server
python app.py
```

Open **http://localhost:5000** in your browser.

**Access from a mobile device on the same Wi-Fi:**
```text
http://YOUR_PC_IP:5000
```
*(Run `ipconfig` on Windows or `ifconfig` / `ip addr` on macOS/Linux to find your local IPv4 address.)*

> **Note on local HTTP downloads:** When testing over a local `http://192.168.x.x:5000` address, Chrome may show an *"Insecure download blocked"* prompt on `.xlsx` downloads—click **Keep** locally. Once deployed over `https://`, files download without warning.

---

## Project Structure

```text
SplitLedger/
├── app.py                        # Flask routes, debt-simplification engine, and .xlsx builder
├── requirements.txt              # Flask and Gunicorn dependencies
├── README.md
├── .gitignore
└── static/
    ├── css/
    │   └── style.css             # Light/dark themes, responsive layout, drawer, and bottom sheets
    ├── js/
    │   └── app.js                # State management, split validation, WhatsApp & Excel export
    └── templates/
        └── index.html            # Main dashboard, modals, and section popup bridge
```

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Serves the main dashboard |
| `POST` | `/api/settle` | Computes net balances, total spend, and minimum settlement transfers |
| `POST` | `/api/export/excel` | Generates and returns a formatted `.xlsx` workbook (also aliased at `/api/export/csv`) |

### `POST /api/settle`

**Request body:**
```json
{
  "members": ["Rohit", "Abhijeet", "Priyanshu"],
  "expenses": [
    {
      "payer": "Rohit",
      "amount": 300,
      "splits": { "Rohit": 100, "Abhijeet": 100, "Priyanshu": 100 }
    }
  ],
  "settled": []
}
```

**Response:**
```json
{
  "total_spend": 300.0,
  "balances": { "Rohit": 200.0, "Abhijeet": -100.0, "Priyanshu": -100.0 },
  "transfers": [
    { "from": "Abhijeet", "to": "Rohit", "amount": 100.0 },
    { "from": "Priyanshu", "to": "Rohit", "amount": 100.0 }
  ]
}
```

---

## How the Settlement Engine Works

`simplify_debts()` in `app.py` minimizes the number of transfers:

1. Computes each member's net balance (`total paid - total share`, adjusted for any payments already marked paid).
2. Separates positive balances (**creditors**) and negative balances (**debtors**).
3. Repeatedly matches the largest debtor with the largest creditor for `min(debt, credit)` until all balances reach zero.

---

## Deploy to Render

1. Push the repository to GitHub.
2. On [render.com](https://render.com), choose **New Web Service** and connect the repository.
3. Configure:
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `gunicorn app:app`
4. Deploy — Render supplies `PORT` automatically and serves the app over HTTPS.

---

## How to Use

1. **Create a group** — click **Create a group** (or **+ New group**), enter a name, optionally add members and a WhatsApp number, then submit.
2. **Add expenses** — click **+ Add Expense**, enter the description, amount, category, payer (or add a new member inline), and split mode.
3. **Review or settle up** — view **Expenses**, **Settle up with Friends**, and **Balances** on the overview or open each in a focused popup from the sidebar.
4. **Mark Paid** — click **Mark Paid** on any suggested transfer once settled.
5. **Export Excel** — click **Export Excel** in the sidebar to download the formatted `.xlsx` report.

---

## License

MIT License — free to use, modify, and share.
