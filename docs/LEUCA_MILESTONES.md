# Leuca Stock V2 — Milestones

> Companion to `docs/LEUCA_V2_SPEC.md`. Put this file at `docs/LEUCA_MILESTONES.md`.
> **One milestone = one branch = one PR.** Never start a milestone before the previous one is tested and merged into `main`.

## Workflow for every milestone

1. Send the milestone prompt → Cursor replies with a **plan + migration** (no code).
2. Review the plan → send OK (or corrections).
3. Cursor codes → opens a PR (not merged) + test checklist.
4. Apply new migrations in Supabase (in order, one run each) → test on the Vercel preview, on the phone.
5. Fix round if needed (same branch, same PR).
6. Merge into `main` → next milestone.

Status legend: ✅ merged · 🔄 in review · ⏳ next · ⬜ not started

**🚀 = needed before the shop opens.**

---

## Block A — Stock & purchasing

### M1 — Variants, SKU, labels, scan, stock ledger 🚀 🔄
Spec: 3.1, 3.2, Phase 1. **PR #2** (open).
- Variants from V1 colours, SKU `LDZ-{S|O|C|A}-{code}-{color}`.
- Code128 labels, search by name/SKU/partial code, camera scan.
- `stock_movements` ledger, 3 locations, transfers, damage, adjustment, inventory count.
- Dashboard: stock per location, low stock per variant.

### M2 — Shipments & landed cost 🚀 🔄
Spec: 3.3, 5.1, 5.2, Phase 2 (first two bullets). **PR #3** (open, stacked on #2).
- Shipments, lines, costs, timeline, 3 allocation methods, reception → movements + weighted average cost.
- Stock value uses `avg_unit_cost`.
- **Open fix:** block cancel reception if units already left stock; restore exact previous `avg_unit_cost`.

### M3 — Pricing calculator 🚀 ⏳
Spec: 3.9, 5.3, Phase 2 (remaining bullets except supplier comparison).
- `pricing_settings` screen (markup mode, default markup, expected monthly units, rounding rule, min margin alert).
- Calculator per variant and per shipment: landed cost → full cost → suggested shop / online price, profit, margin.
- Reverse mode (enter a price → real profit & margin).
- Apply prices to variants (`sale_price_shop`, `sale_price_online`), override allowed, `price_history`.
- Margin alert list (variants under the minimum margin).
- Fixed-cost share: a manual "monthly fixed expenses" field in settings for now (real expenses arrive in M10).
- Labels (M1) print the shop price from `sale_price_shop`.

---

## Block B — Selling

### M4 — Cash register & POS (shop) 🚀 ⬜
Spec: 3.4 (`sales`, `sale_lines`), 3.5, Phase 3 (POS + cash register), 2.4.
- Open / close register session with counted cash and difference.
- POS: scan or search → cart → discount → payment method → save.
- Sale lines snapshot `unit_price` and `unit_cost` (= `avg_unit_cost`); `sale` stock movement from Boutique.
- Receipt: printable / shareable (WhatsApp image or PDF).
- Cancel a sale (no delete) → stock returns.
- Dashboard: sales today, cash in register.

### M5 — Roles, permissions & audit log 🚀 ⬜
Spec: 2.3, 2.5, Phase 5 (roles + audit log screen).
- Roles `partner`, `seller`, `order_confirmer`, enforced in Supabase RLS / server, not only UI.
- Sellers never receive costs, margins, profits or partner data from the API.
- User management screen (partners invite users and set roles).
- `audit_log` on stock, pricing, sales, shipments + audit screen (partners only).

### M6 — Customers & delivery companies ⬜
Spec: 3.4 (`customers`, `delivery_companies`).
- Customer list / profile (phone unique, wilaya, commune, address, Instagram), history, total spent, blacklist.
- Delivery companies with default fee and return fee.
- Optional customer on a shop sale (from M4).

### M7 — Online orders ⬜
Spec: 3.4 (`orders`), Phase 3 (online orders).
- Create order (phone autocompletes customer, blacklist warning), channel, courier, tracking number, fees.
- Status flow `new → confirmed → shipped → delivered / returned / cancelled`.
- Confirmed → reserve stock; delivered → create sale with snapshots; returned/cancelled → release, returned items back to stock.
- Confirmation call checklist; orders board by status.

### M8 — Returns, exchanges, promo codes ⬜
Spec: Phase 3 (returns/exchanges, promo codes, campaign_source).
- Return / exchange from a shop sale or a delivered order; stock back automatically; refund or exchange difference.
- Promo codes (per influencer, % or fixed, active dates) usable in POS and orders.
- `campaign_source` on orders (which ad / post / influencer).

### M9 — COD settlements ⬜
Spec: 3.4 (`cod_settlements`).
- Record a courier payout and tick the orders it covers.
- Per courier: collected, received, still owed, delivery and return fees.
- Dashboard: "Argent chez le livreur".

---

## Block C — Money & partners

### M10 — Expenses ⬜
Spec: 3.6, Phase 4 (expenses).
- Categories (seeded, editable), expense form with receipt photo, type, scope, paid_from, amortization.
- Cash-register expenses reduce expected cash (M4).
- Recurring expenses → monthly drafts to confirm.
- Pricing (M3) switches from the manual fixed-expenses field to the real monthly fixed expenses.

### M11 — Partners & partner accounts ⬜
Spec: 3.7.
- Partners with profit share % (must total 100) and capital.
- Partner current account: contributions, expenses paid for the business (auto from M10), withdrawals, repayments; running balance.
- Partner statement screen.

### M12 — Profit & loss ⬜
Spec: 5.4.
- P&L per month and custom period, per channel (shop / Instagram / website) and total.
- Net sales, COGS from snapshots, gross profit, expenses by category, net profit.
- Comparison with previous months.

### M13 — Monthly closing ⬜
Spec: 3.8, 5.5.
- Closing wizard: review totals → reserve % → shares, withdrawals, remaining due → confirm.
- Creates `profit_allocation` transactions; locks the month; reopening needs both partners + audit log.
- Unit test against a hand calculation.

### M14 — Reports, exports & V2 dashboard ⬜
Spec: Phase 4 (reports), 5.6, section 6.
- Cash position, stock value, profit per shipment, profit per model/variant, slow vs fast movers, break-even, supplier comparison (avg landed cost, lead time).
- CSV export everywhere, PDF for partner statement.
- Final dashboard for partners and sellers (section 6).

---

## Block D — Hardening

### M15 — Security & notifications ⬜
Spec: Phase 5 (rest), section 7.
- 2FA for partners, daily automatic backup, pagination everywhere.
- Telegram notifications: new order, low stock, daily summary.
- Seed script for test data.

---

## Later (not scheduled) — Phase 6
Search by full photo (embeddings), OCR of SKU, courier APIs, loyalty, optical prescriptions, e-commerce site on the same stock.
