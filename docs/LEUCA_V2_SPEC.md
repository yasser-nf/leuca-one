# Leuca Stock — V2 Technical Specification (for Cursor)

> **Project:** Leuca DZ — eyewear brand (sunglasses + optical frames), Algeria.
> **Live app:** `leuca-stock.vercel.app` (currently "Leuca Sourcing V1").
> **Goal of V2:** turn the V1 catalogue/stock tool into the complete internal ERP for the brand: stock, purchasing & landed cost, pricing, sales (shop + online), expenses, accounting, and partner profit sharing.

---

## 0. Instructions for Cursor (read first)

1. **Inspect the existing repository before writing any code.** Identify the stack (framework, database, ORM, auth, storage) and keep it. Do not introduce a new framework or database.
2. **Do not break V1.** Existing data (suppliers, models, stock entries, settings) must survive. Every schema change goes through a proper migration, with a data migration where needed.
3. **Work phase by phase** (section 4). At the end of each phase: the app builds, migrations run, and the acceptance criteria of that phase pass. Stop and summarise before starting the next phase.
4. **Ask before** any destructive change (dropping a column/table, renaming data, deleting records).
5. Keep the current **UI language (French)**, the current **mobile-first design** and bottom navigation style.
6. All money calculations happen **server-side** and are derived from data. Never store a computed total that can be recomputed, except as an explicit **snapshot** (see 2.4).

---

## 1. Current state (V1) — what already exists

| Screen | Current content |
|---|---|
| **Tableau de bord** | Cards: Modèles actifs, Fournisseurs, Pièces en stock. "Valeur du stock" in DA (≈ $US) = prix d'achat CNY × taux (fees not included). "Sous le seuil d'alerte" list. Rates shown: CNY→DZD, CNY→USD. |
| **Fournisseurs** | List + "Nouveau fournisseur": carte de visite recto/verso, nom*, raison sociale, contact, WeChat, WhatsApp, téléphone, email, plateforme, lien boutique. |
| **Modèles** | Search by name or SKU; filters: catégorie, fournisseur, matière, forme, statut (Actifs hors Arrêté). "Nouveau modèle": photos 1–6 (first = main, auto-compressed ≤1600px/~300KB), fournisseur*, nom commercial*, catégorie* (Soleil…), genre, forme, matière, verre/lentille, taille (mm, e.g. 52-18-145), couleurs* (comma-separated), prix CNY, prix catalogue (optionnel), poids g*, MOQ*, prix vente DZD, alerte stock, réf. fournisseur, packaging, statut (Actif/Arrêté), notes. |
| **Stock** | "Entrée stock (réception)": modèle, couleur, quantité → enregistrer. |
| **Plus** | Paramètres & taux CNY→DZD, Import CSV modèles, Se déconnecter. Note: "V1 — Catalogue + stock manuel. Commandes & coût de revient en V2." |

---

## 2. Global rules

### 2.1 Money & currencies
- Base currency: **DZD**, stored as integers (whole dinars).
- Foreign amounts (CNY, USD) stored as decimals (2 places) **with the exchange rate used**.
- Settings keep the *current* rates (CNY→DZD, USD→DZD, CNY→USD). Every purchase/shipment stores its **own rate snapshot**; changing settings never changes past costs.

### 2.2 Records are never hard-deleted
- Financial and stock records (sales, expenses, stock movements, partner transactions) are **cancelled**, not deleted: `status = cancelled`, `cancelled_by`, `cancelled_at`, `cancel_reason`. Cancelled records stay visible in history.
- Catalogue items (models, suppliers) use soft delete / "Arrêté" status.

### 2.3 Audit log
- Every create / update / cancel on financial, stock or pricing data writes to `audit_log` (user, action, entity, entity_id, before JSON, after JSON, timestamp).

### 2.4 Snapshots
- A sale line stores `unit_price` and `unit_cost` **at the moment of sale**.
- A closed month stores its computed totals and the partners' distribution; it becomes read-only.

### 2.5 Roles
| Role | Can do |
|---|---|
| `partner` (admin) | Everything, including profits, partner accounts, monthly closing, settings. |
| `seller` | POS sales, online orders, customers, stock lookup, small expenses (if allowed). **Cannot see** costs, margins, profits, partner data. |
| `order_confirmer` | Online orders (confirm/cancel, shipping status) only. |

Permissions are enforced **server-side** (API/DB policies), not only by hiding UI.

---

## 3. Data model (target)

Table names in English, `snake_case`. Adapt to the existing ORM. Every table has `id`, `created_at`, `updated_at`, `created_by`.

### 3.1 Catalogue
- **`models`** (existing, extended): add `internal_code` (e.g. `0012`), `type` (`S` = soleil, `O` = optique). Keep all V1 fields.
- **`variants`** (NEW — replaces the comma-separated colours):
  `model_id`, `color_name`, `color_code` (e.g. `BK`), `sku` (unique), `barcode_value` (= sku), `supplier_color_ref`, `photos` (optional, else model photos), `sale_price_shop`, `sale_price_online`, `stock_alert_threshold`, `avg_unit_cost` (weighted average, DZD), `status`.
- **SKU format:** `LDZ-{type}-{internal_code 4 digits}-{color_code}` → e.g. `LDZ-S-0012-BK`. Auto-generated, editable only by partners, unique.
- **Migration:** for each V1 model, split its `couleurs` string into one `variant` per colour; move existing stock entries to the matching variant.

### 3.2 Stock
- **`locations`**: `name`, `kind` (`shop`, `warehouse`, `courier`). Seed: Boutique Bordj El Bahri, Dépôt, Chez le livreur.
- **`stock_movements`** (ledger — the only source of truth for quantities):
  `variant_id`, `location_id`, `quantity` (+/-), `type` (`reception`, `sale`, `return`, `damage`, `adjustment`, `transfer_in`, `transfer_out`, `order_reserved`, `order_released`), `unit_cost` (for receptions), `reference_type` + `reference_id` (shipment, sale, order, inventory count…), `note`.
- Current stock = `SUM(quantity)` per variant/location (view or cached column updated in the same transaction).
- **`inventory_counts`** + **`inventory_count_lines`**: `variant_id`, `expected_qty`, `counted_qty`, `difference`. Validating a count creates `adjustment` movements.

### 3.3 Purchasing & landed cost
- **`shipments`** (a purchase batch from China):
  `supplier_id` (or multiple suppliers via lines), `status` (`ordered`, `paid`, `shipped`, `customs`, `received`), `order_date`, `received_date`, `currency`, `exchange_rate_snapshot`, `allocation_method` (`per_unit` default | `by_value` | `by_weight`), `notes`.
- **`shipment_lines`**: `variant_id`, `quantity`, `unit_price_foreign`, `unit_price_dzd` (computed with snapshot rate).
- **`shipment_costs`**: `shipment_id`, `kind` (`shipping`, `customs`, `clearance`, `local_transport`, `other`), `amount_dzd`, `note`.
- **Receiving a shipment** creates `reception` stock movements with the **landed unit cost**, and updates each variant's `avg_unit_cost` (weighted average).

### 3.4 Sales
- **`customers`**: `name`, `phone` (unique), `wilaya`, `commune`, `address`, `instagram_handle`, `notes`, `is_blacklisted`, `refused_orders_count`.
- **`sales`**: `channel` (`shop`, `instagram`, `website`), `customer_id` (nullable for shop), `status` (`completed`, `cancelled`), `discount_dzd`, `total_dzd`, `payment_method` (`cash`, `cod`, `card`, `transfer`), `cash_register_session_id` (shop), `order_id` (online).
- **`sale_lines`**: `variant_id`, `quantity`, `unit_price` (snapshot), `unit_cost` (snapshot = variant `avg_unit_cost` at sale time), `line_total`.
- **`orders`** (online): `customer_id`, `channel`, `status` (`new`, `confirmed`, `shipped`, `delivered`, `returned`, `cancelled`), `delivery_company_id`, `tracking_number`, `delivery_fee_charged_to_customer`, `delivery_fee_paid_by_us`, `return_fee`, `promo_code`, `campaign_source`, `notes`.
  - `confirmed` → reserve stock (`order_reserved`).
  - `delivered` → create the `sale` (+ `sale_lines`) and release reservation.
  - `returned` / `cancelled` → release reservation; returned items come back to stock (`return`), return fee becomes an expense.
- **`delivery_companies`**: `name` (e.g. Yalidine, ZR Express…), `default_fee`, `return_fee`. API integration is **later**; V2 = manual tracking number + status.
- **`cod_settlements`**: `delivery_company_id`, `date`, `amount_received`, list of covered `order_id`s. Dashboard shows: collected by courier, received by us, **still owed by courier**.

### 3.5 Cash register (shop)
- **`cash_register_sessions`**: `opened_by`, `opening_amount`, `closed_by`, `closing_counted_amount`, `expected_amount` (opening + cash sales − cash expenses − cash withdrawals), `difference`, `status`.

### 3.6 Expenses
- **`expense_categories`** (editable, seeded): Loyer, Salaires, Publicité Meta, Livraison, Retours, Packaging, Électricité/Internet, Shooting/Contenu, Aménagement/Déco, Frais bancaires, Divers.
- **`expenses`**: `category_id`, `amount_dzd`, `date`, `description`, `receipt_photo`, `type` (`fixed`, `variable`, `investment`), `scope` (`shop`, `online`, `shared`), `shop_share_percent` (if shared), `paid_from` (`cash_register`, `business_account`, `partner`), `paid_by_partner_id` (if paid by a partner), `amortize_months` (for investments, default 1), `status`.
- **`recurring_expenses`**: template (`category`, `amount`, `day_of_month`, `scope`) → auto-creates a draft expense each month for confirmation.
- Shipment costs (3.3) are **not** expenses — they go into product cost.

### 3.7 Partners
- **`partners`**: `user_id`, `name`, `profit_share_percent`, `active`. Sum of active `profit_share_percent` must equal 100.
- **`partner_transactions`** (partner current account):
  `partner_id`, `type` (`capital_contribution`, `expense_paid_for_business`, `withdrawal`, `profit_allocation`, `repayment`), `amount_dzd` (signed so balance = SUM), `date`, `reference`, `note`.
  - An expense with `paid_from = partner` automatically creates an `expense_paid_for_business` transaction (business owes the partner).

### 3.8 Monthly closing
- **`monthly_closings`**: `year`, `month`, `status` (`draft`, `closed`), all computed totals (snapshot, see section 5), `reserve_percent`, `reserve_amount`, `distributable_profit`, `closed_by`, `closed_at`.
- **`monthly_closing_shares`**: `closing_id`, `partner_id`, `share_percent`, `share_amount`, `withdrawals_in_month`, `remaining_due`.
- Closing a month creates one `profit_allocation` partner transaction per partner and locks all records dated in that month (edits require reopening, which needs **both partners' confirmation** and is logged).

### 3.9 Pricing
- **`pricing_settings`**: `markup_mode` (`on_cost` | `on_price`), `default_markup_percent`, `expected_monthly_units` (for fixed-cost allocation), `rounding_rule` (e.g. round to nearest 100, or ending in 900/990), `min_margin_alert_percent`.
- **`price_history`**: `variant_id`, `old_shop_price`, `new_shop_price`, `old_online_price`, `new_online_price`, `landed_cost_at_change`, `changed_by`, `reason`.

### 3.10 System
- **`audit_log`** (2.3), **`settings`** (rates, alert thresholds, notification tokens), **`users`** + roles.

---

## 4. Phases

### Phase 1 — Variants, SKU, barcode, stock ledger
- Create `variants`, migrate V1 colours and stock (3.1).
- SKU auto-generation + uniqueness.
- **Label printing:** page that generates a printable sheet of labels (barcode Code128 or QR + SKU + price) for selected variants / a received shipment. Standard label sizes configurable.
- **Search** in "Modèles" and a global search: by name, SKU or partial code (typing `0012` shows all colours of that model).
- **Barcode/QR scanning** with the phone camera (web, e.g. a JS barcode library) → opens the variant card (photos, stock per location, price; cost/margin only for partners).
- Model card shows all colour variants with their own stock.
- `stock_movements` ledger + `locations`; transfers between locations; damage; manual adjustment with reason.
- Inventory count screen (scan to count, then validate differences).
- Dashboard: stock per location, low-stock alerts per variant.

**Acceptance:** all V1 data visible after migration; scanning a printed label opens the right variant; stock = sum of movements.

### Phase 2 — Shipments, landed cost, pricing calculator
- Shipment CRUD with lines, costs and status timeline.
- Landed cost per unit (section 5.1), receiving → stock movements + weighted average cost.
- **Pricing calculator** screen (per variant and for a whole shipment at once):
  inputs (wholesale price + currency + rate, shipment costs, packaging, fixed-cost share, markup) → outputs: landed cost, full cost, suggested shop price, suggested online price, profit per unit, margin %.
  **Reverse mode:** enter a sale price → show real profit and margin.
- Rounding rule applied to suggestions; user can override; changes go to `price_history`.
- Alert when a variant's margin falls below `min_margin_alert_percent` (e.g. after a rate change).
- "Valeur du stock" on dashboard now uses **landed cost** (fees included).
- Supplier comparison: average landed cost and lead time per supplier.

**Acceptance:** a test shipment with 3 variants and 3 cost lines produces correct per-unit landed costs for all 3 allocation methods.

### Phase 3 — Sales: POS, online orders, customers, couriers
- **POS (shop):** scan or search → cart → discount → payment method → receipt (printable / shareable). Requires an open cash register session.
- **Cash register:** open / close with counted cash; difference shown and logged.
- **Online orders:** create (customer phone autocompletes existing customer), status flow (3.4), confirmation call checklist, tracking number, courier.
- **Customer profile:** history, total spent, refused orders; blacklist warning when creating an order.
- **Returns/exchanges** from a sale or an order; stock goes back automatically.
- **COD settlements** per courier; "argent chez le livreur" on dashboard.
- Promo codes (per influencer) and `campaign_source` on orders.

**Acceptance:** one shop sale and one online order (delivered) produce correct stock movements, sales with cost snapshots, and the courier balance.

### Phase 4 — Expenses, partners, P&L, monthly closing
- Expenses CRUD with receipt photo, scope, paid_from (3.6); recurring expenses.
- Partners setup, partner current accounts, contributions and withdrawals (3.7).
- **P&L** (monthly and custom period) per channel and total — formulas in section 5.
- **Monthly closing** wizard: review totals → set reserve % → see each partner's share, withdrawals and remaining due → confirm → lock (3.8).
- **Partner statement:** full history and current balance per partner, exportable (PDF/CSV).
- **Reports:** P&L, cash position (register + bank + courier owed − supplier debts), stock value, profit per shipment, profit per model/variant, slow vs fast movers, break-even units.
- Export CSV for every report.

**Acceptance:** with seeded test data, the P&L, the closing distribution and both partner balances match a hand calculation (include a unit test).

### Phase 5 — Security & notifications
- Roles enforced server-side (2.5).
- Audit log screen (partners only), filterable by user/entity/date.
- Two-factor authentication for partner accounts.
- Daily automatic database backup.
- Telegram (or WhatsApp) notification: new online order, low stock, daily summary (sales, cash, orders pending).

### Phase 6 — Later (do not build now, keep the design open for it)
- **Search by photo of a full model** (for customer photos from Instagram): image embeddings (CLIP / DINOv2) stored in a vector index (e.g. pgvector), return top-3 similar variants with similarity %, learn from corrections.
- **OCR of the SKU text** printed on labels/boxes as a fallback to barcode scanning.
- Courier API integrations (create shipment + tracking sync).
- Loyalty points, "renew your glasses" reminders.
- Optical prescriptions (customer measurements) and lens lab orders.
- E-commerce website connected to this ERP (shared stock).

---

## 5. Calculation rules

### 5.1 Landed cost per unit (per shipment)
```
unit_price_dzd      = unit_price_foreign × exchange_rate_snapshot
total_extra_costs   = SUM(shipment_costs.amount_dzd)

per_unit:  extra_per_unit = total_extra_costs / total_units_in_shipment
by_value:  extra_per_unit = total_extra_costs × (unit_price_dzd / total_goods_value_dzd)
by_weight: extra_per_unit = total_extra_costs × (unit_weight_g / total_weight_g)

landed_unit_cost    = unit_price_dzd + extra_per_unit + packaging_cost_per_unit
```

### 5.2 Weighted average cost on reception
```
new_avg_cost = (current_qty × current_avg_cost + received_qty × landed_unit_cost)
               / (current_qty + received_qty)
```

### 5.3 Suggested sale price
```
fixed_cost_per_unit = monthly_fixed_expenses / expected_monthly_units
full_cost           = landed_unit_cost + fixed_cost_per_unit (+ avg ad cost per order for online)

markup_mode = on_cost : price = full_cost × (1 + markup%)
markup_mode = on_price: price = full_cost / (1 − markup%)

price = apply rounding_rule(price)
profit_per_unit = price − full_cost
margin_percent  = profit_per_unit / price
```
Example: full cost 1,950 DA, 50% markup → `on_cost` = 2,925 DA; `on_price` = 3,900 DA. The UI must show which mode is active.

### 5.4 Profit & loss for a period
```
gross_sales        = SUM(sales.total_dzd)              (completed sales in period)
returns            = value of returned goods in period
net_sales          = gross_sales − returns − discounts
cogs               = SUM(sale_lines.quantity × sale_lines.unit_cost)
gross_profit       = net_sales − cogs
operating_expenses = SUM(expenses in period)            (investments spread over amortize_months;
                                                         includes delivery fees paid by us and return fees)
net_profit         = gross_profit − operating_expenses
```
- Purchases of goods are **not** expenses: they become stock and hit the P&L only through `cogs` when sold.
- Per channel: sales/cogs by `channel`; expenses by `scope` (shared expenses split by `shop_share_percent`).

### 5.5 Monthly distribution
```
reserve_amount        = max(net_profit, 0) × reserve_percent
distributable_profit  = net_profit − reserve_amount
partner_share         = distributable_profit × partner.profit_share_percent
remaining_due         = partner_share − partner_withdrawals_in_month
```
- If `net_profit` is negative: no reserve, negative shares are recorded (loss carried by partners per their percent), clearly shown in red.

### 5.6 Break-even
```
break_even_units = monthly_fixed_expenses / average_profit_per_unit_before_fixed_costs
```

---

## 6. Dashboard (V2)

Partners see:
- Sales today / this month (shop vs online), net profit this month (running).
- Cash in register, money owed by couriers, supplier debts.
- Orders: new / to confirm / shipped / returned this month.
- Stock value (landed cost), low-stock variants, slow movers (no sale in 60 days).
- Current exchange rates.

Sellers see: sales today, orders to process, low-stock list (no money figures except their own sales).

---

## 7. Non-functional

- Mobile-first (most use is on iPhone), fast search, works on slow 4G.
- Images compressed client-side (keep V1 behaviour).
- All lists paginated; all reports exportable to CSV.
- Unit tests for every formula in section 5.
- Seed script with realistic test data (2 partners, 3 suppliers, 10 models × 2–3 colours, 1 shipment, sales, expenses) to validate phases 2–4.
