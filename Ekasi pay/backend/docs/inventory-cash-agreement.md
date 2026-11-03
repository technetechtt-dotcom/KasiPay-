# Inventory and cash agreement

Last updated: 2026-11-03.

This document defines how POS sales, stock, physical cash, and wallet money
must stay aligned. Corrections are append-only movements / events / reversals —
never silent edits of historical balances.

## Invariants

1. **Stock on-hand = movement net**  
   For every product:  
   `products.stock = Σ(stock_movements in) − Σ(stock_movements out)`  
   (same merchant). Adjustment API calls are stored as in/out deltas.

2. **Every stock change writes a movement**  
   - Sale / void: `salesPg` updates stock + `stock_movements` in one TX  
   - Restock / purchase slip: `stockIntakePg`  
   - Product create / stock patch: `productsPg` writes `initial` / `manual`  
   - Direct `POST /api/stock-movements`: updates `products.stock` in the same TX

3. **Cash sales capture till events**  
   Non-void cash sales insert `merchant_cash_events` (`source = sale_cash`).  
   Voids insert `sale_void` outs.  
   Till net must equal sum of non-voided cash sale totals.

4. **Wallet sales post the ledger**  
   Wallet sales call `postBetweenWalletsPg` with description `Sale {id}`.  
   Voids reverse that posting. Amount must equal `sales.total_cents`.

5. **Statements exclude voids**  
   Income statement, analytics summary, and client fallback reports ignore
   `voided_at IS NOT NULL`. COGS uses cost captured on the sale line when present.

## Prove agreement

```bash
cd backend
DATABASE_URL=... npm run migrate:up          # includes 025_merchant_cash_events
DATABASE_URL=... npm run inventory:reconcile # exit 2 on drift
DATABASE_URL=... npm run ledger:reconcile
DATABASE_URL=... npm run money:reconcile
```

Merchant API: `GET /api/reports/inventory-integrity`  
Till ledger: `GET/POST /api/cash-events` (list + manual cash in/out adjustments)  
App screen: **More → Money & stock flow** (and Inventory banner) — adjust and
review money in/out and stock in/out in one place.  
Income statement also returns `revenueByPaymentMethod` and
`excludesVoidedSales: true`.

## What this is not

- Physical till cash is **not** the same as `merchant_float` (Cash Send liquidity).
- Safeguarding client-funds bank reconciles remain in
  [safeguarding-reconciliation.md](./safeguarding-reconciliation.md).
- Historical drift before migration `025` may need a one-time stock recount +
  opening movements; do not invent correcting journals for client funds.
