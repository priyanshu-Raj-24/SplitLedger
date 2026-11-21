# 💸 SplitLedger

> **A smart group expense splitter and settlement tracker — built with Flask & vanilla JavaScript.**

SplitLedger helps friend groups, roommates, and travel squads track shared expenses and settle up with the fewest possible transfers. No sign-up required. All data stored locally in the browser.

---

## ✨ Features

| Feature | Description |
|---|---|
| 🏠 **Multiple Groups** | Create unlimited groups (trips, flat, office, etc.) with custom icons |
| ➕ **Add Expenses** | Log expenses with equal, exact, or percentage splits |
| 👤 **Member Management** | Add members mid-trip, record their past contributions, share group history |
| ⚡ **Smart Settlement** | Minimum-transfer algorithm — settles everyone with fewest payments |
| ✅ **Mark as Paid** | One tap to mark a settlement done; member leaves the balance list |
| 🗑️ **Delete Members** | Remove settled or inactive members cleanly |
| 📥 **Export CSV** | Download full expense log as a spreadsheet |
| 🖨️ **Print View** | Clean print layout with no UI clutter |
| 🔄 **Reset Options** | Clear expenses only / reset group / wipe everything |
| 📱 **Mobile Ready** | Works on phone over local Wi-Fi; responsive sidebar layout |

---

## 🖥️ Screenshots

> Desktop — Sidebar layout with activity table and settle-up panel

```
┌──────────────┬────────────────────────────────────────┐
│   SIDEBAR    │  Goa Trip, Nov 2026    •  4 members    │
│              │                              + Add Exp  │
│  ▣ Overview  │  [₹30,400 Spent] [4 Members] [3 Due]  │
│  ≡ Expenses  │                                         │
│  ⇄ Settle   │  ACTIVITY              │  SETTLE UP     │
│  ◎ Members  │  Hotel  Aarav  ₹8,000  │  Isha → Aarav  │
│  ↓ Export   │  Dinner Meera  ₹2,400  │  Rohan → Aarav │
│              │  Fuel  Rohan  ₹1,200  │                 │
│  Your groups │                         │                 │
│  • Goa Trip  │  WHO'S IN & BALANCES               │
│  + New group │  [Aarav +₹X] [Meera -₹X] [Rohan -₹X]  │
└──────────────┴────────────────────────────────────────┘
```

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3 · Flask 3.0 |
| **Frontend** | Vanilla JavaScript (ES6+) · No frameworks |
| **Styling** | Custom CSS · Inter font · Mobile-first |
| **Storage** | Browser `localStorage` (no database needed) |
| **Server** | Gunicorn (production) |
| **Hosting** | Render.com (free tier) |

---

## 🚀 Run Locally

### Prerequisites
- Python 3.9 or higher
- pip

### Steps

```bash
# 1. Clone the repo
git clone https://github.com/YOUR_NAME/SplitLedger.git
cd SplitLedger

# 2. Install dependencies
pip install -r requirements.txt

# 3. Run the app
python app.py
```

Open **http://localhost:5000** in your browser.

**To access from your phone** (same Wi-Fi):
```
http://YOUR_PC_IP:5000
```
*(Find your IP with `ipconfig` on Windows → look for IPv4 Address)*

---

## 📁 Project Structure

```
SplitLedger/
├── app.py                        # Flask app — settlement engine + REST APIs
├── requirements.txt              # Flask + Gunicorn
├── Procfile                      # Render/Heroku: gunicorn app:app
├── .gitignore
└── static/
    ├── css/
    │   └── style.css             # Full design system (1400+ lines)
    ├── js/
    │   └── app.js                # All frontend logic (721 lines)
    └── templates/
        └── index.html            # Dashboard HTML (sidebar + 4 modals)
```

---

## ⚙️ API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Serves the main dashboard |
| `POST` | `/api/settle` | Runs the settlement engine — returns balances & transfers |
| `POST` | `/api/export/csv` | Returns expense data as a downloadable CSV file |

### `/api/settle` — Request body
```json
{
  "members":  ["Aarav", "Meera", "Rohan"],
  "expenses": [{ "payer": "Aarav", "amount": 8000, "splits": {"Meera": 4000, "Rohan": 4000} }],
  "settled":  []
}
```

### `/api/settle` — Response
```json
{
  "total_spend": 8000.0,
  "balances": { "Aarav": 4000.0, "Meera": -4000.0, "Rohan": 0.0 },
  "transfers": [{ "from": "Meera", "to": "Aarav", "amount": 4000.0 }]
}
```

---

## 🧮 How the Settlement Engine Works

The backend uses a **greedy minimum-transfer algorithm**:

1. Calculate each member's **net balance** (total paid − total owed)
2. Split members into **creditors** (positive balance) and **debtors** (negative)
3. Repeatedly match the **largest debtor** with the **largest creditor**
4. Each match produces one transfer — this minimises total number of payments

This is the same algorithm used by Splitwise and similar apps.

---

## 🌐 Deploy to Render (Free)

1. Push this repo to GitHub
2. Go to [render.com](https://render.com) → **New Web Service**
3. Connect your GitHub repo
4. Set:
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `gunicorn app:app`
   - **Instance Type:** Free
5. Click **Deploy** — live in ~3 minutes!

---

## 📝 How to Use

1. **Create a group** — click `New Group`, add a name, pick an icon, add members
2. **Log expenses** — click `＋ Add Expense`, fill in amount, who paid, how to split
3. **Settle up** — the app calculates who pays whom with minimum transfers
4. **Mark paid** — click `✓ Done` on a settlement row to mark it complete
5. **Export** — click `Export CSV` to download the full expense log

---

## 👨‍💻 Author

Made with ❤️ as a student project.  
Built using **Flask**, **vanilla JavaScript**, and a lot of chai ☕

---

## 📄 License

MIT License — free to use, modify, and share.
