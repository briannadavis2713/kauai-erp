# Kauai Energy — Mini-ERP (GSCM 401)

A working mini-ERP for **Kauai Energy**, a Hawaiian-inspired energy-drink maker: Phoenix production plant plus Chicago, Austin, Miami and Seattle distribution centers.

- **Frontend:** plain HTML/CSS/JavaScript (no build step), hosted on GitHub Pages
- **Backend:** Supabase (Postgres + Auth + Realtime), Row Level Security on every table
- **Libraries (CDN):** supabase-js, Chart.js, JsBarcode (Code128 labels), html5-qrcode (phone camera)
- **Built with:** Claude Code (see *About this System* page in the app)

```
index.html            sign-in            portal.html      customer portal
dashboard.html        exec dashboard     pos.html         point of sale
sales-orders.html     sales orders       returns.html     returns & exchanges
inventory.html        inventory          labels.html      barcode label sheet
production.html       production orders  mrp.html         MRP
purchasing.html       purchase orders    suppliers.html   supplier scorecard
planning.html         ROP / EOQ / periodic review
financials.html       P&L, valuation, turnover          reports.html   manager reports
forecast.html         forecast + what-if  settings.html   settings     about.html   tools used
help.html             how-to guide       wraps.html      printable can wraps   js/assistant.js  "Ask Mr. Right" chatbot
sql/update_v2.sql     upgrade an existing database (Açaí, secret drink, Dr. Wright login)
sql/schema.sql        tables + RLS       sql/functions.sql  business logic, views, policies, realtime
sql/seed.sql          deterministic starting data       sql/users.sql  optional: creates the 14 logins
test/                 local test harness (not needed on GitHub Pages, safe to keep)
```

---

## Setup — what you do by hand (about 30 minutes)

### 1. Create the Supabase project
1. Go to <https://supabase.com> → **Start your project** → sign in with GitHub.
2. **New project** → name `kauai-erp`, pick a strong database password (save it), region **West US**, Free plan → **Create**. Wait ~2 minutes.

### 2. Run the SQL (in this exact order)
In the Supabase dashboard: **SQL Editor → New query**. For each file, open it in GitHub/your editor, copy *all* of it, paste, click **Run**, and wait for "Success".

| # | File | What it does |
|---|------|--------------|
| 1 | `sql/schema.sql` | Creates every table, turns on Row Level Security, sets the business day to Mountain Time |
| 2 | `sql/functions.sql` | All business logic (POS, receiving, production, MRP…), views, security policies, realtime |
| 3 | `sql/seed.sql` | 27 items, BOMs, 6 suppliers, 10 customers, 7 months of sales history, PO/production history, open orders (~20 s) |
| 4 | `sql/users.sql` | **Edit the password on line 16 first.** Creates all 14 logins, already confirmed |

If step 4 errors (Supabase occasionally changes its auth tables), create the users by hand instead: **Authentication → Users → Add user → Create new user**, enter each email below with your password, tick **Auto Confirm User**. Then run `select sync_profiles();` in the SQL Editor.

| Role | Email |
|------|-------|
| Manager | `manager@kauaienergy.test` |
| Professor (manager) | `drwright@kauaienergy.test` |
| Cashier | `cashier@kauaienergy.test` |
| Warehouse | `warehouse@kauaienergy.test` |
| Production | `production@kauaienergy.test` |
| Customers (portal) | `walmart@customer.test`, `amazon@customer.test`, `costco@customer.test`, `target@customer.test`, `kroger@customer.test`, `wholefoods@customer.test`, `7eleven@customer.test`, `circlek@customer.test`, `smiths@customer.test`, `maverik@customer.test` |

Roles come from the `user_role_map` table. A new email gets a role automatically if it's in that table.

### 3. Lock down sign-ups (recommended)
**Authentication → Sign In / Providers → Email**: keep Email enabled, turn **off "Allow new users to sign up"**. (Strangers couldn't do anything anyway, because they'd have no role.)

### 4. Check Realtime
**Database → Publications → `supabase_realtime`** should list `inventory`, `sales_orders`, `purchase_orders`, `production_orders`, `returns`, `supplier_invoices`, `settings`, `suppliers`. `functions.sql` adds them. If the list is empty, toggle them on there.

### 5. Connect the website to Supabase
**Project Settings → API Keys** (older dashboards: **Settings → API**). Copy:
- **Project URL**, like `https://abcdxyz.supabase.co`
- the **anon public** key (or the newer **publishable** key, `sb_publishable_…`). **Never** use the `service_role` / secret key.

Paste both into `js/config.js`.

### 6. Put it on GitHub Pages
1. On GitHub: **New repository** → name `kauai-erp` → **Public** → Create.
2. **Add file → Upload files** → drag in everything from this folder (keep the folder structure) → **Commit changes**.
   *(Or with git: `git init && git add . && git commit -m "Kauai Energy ERP" && git branch -M main && git remote add origin https://github.com/<you>/kauai-erp.git && git push -u origin main`.)*
3. Repo **Settings → Pages** → Source **Deploy from a branch** → Branch `main`, folder `/ (root)` → **Save**.
4. After 1–2 minutes the site is live at `https://<your-username>.github.io/kauai-erp/`.
5. Back in Supabase: **Authentication → URL Configuration → Site URL** = that address.

### 7. Smoke-test before the demo
- Sign in as each role (cashier sees POS; customer lands on the portal).
- **Barcode Labels → Print labels**, cut them out and bring them to the demo.
- On a phone, open the site → POS → **Camera** → scan a label (camera needs the HTTPS GitHub Pages URL).
- USB scanner: plug it in, open POS, scan. It types the code and presses Enter.
- Open the Dashboard on a laptop and the POS on a phone, then ring a sale. The dashboard updates without a refresh.
- **The night before the demo:** Settings → **Extend sales history to today** (manager).

### Updating a database that's already set up (v2)
Run `sql/update_v2.sql` in the SQL Editor, then re-run `sql/functions.sql`. This adds the Açaí spelling, the secret drink "Choose the Wright", and Dr. Wright's login (same password as the manager account).

### Reset the demo data
Re-run `schema.sql → functions.sql → seed.sql → users.sql` in that order. All data and logins are rebuilt.

---

## How it was tested
`test/` contains a local harness that runs the real SQL in Postgres, with a stand-in for Supabase Auth:
- `test/verify.py`: 56 business checks run **as the real roles**: POS math, WAC/COGS, returns to quarantine, backorders, transfers, cycle counts, PO receipt/scorecard, EOQ/ROP hand check, production yield, MRP explosion/netting, P&L, turnover, portal, security. See `docs/verification-checklist.txt`.
- `test/ui_test.py`: headless-browser click-through of every page and flow (50 checks). See `docs/ui-test-results.txt`.
