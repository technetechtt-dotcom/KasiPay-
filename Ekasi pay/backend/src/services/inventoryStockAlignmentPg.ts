import type { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export type StockDriftRow = {
  productId: string;
  merchantId: string;
  name: string;
  onHand: number;
  movementNet: number;
  delta: number;
};

export type CashDriftRow = {
  merchantId: string;
  salesCashCents: string;
  tillNetCents: string;
  deltaCents: string;
};

export type InventoryAlignmentReport = {
  ok: boolean;
  generatedAt: string;
  stock: {
    productsChecked: number;
    driftedProducts: number;
    drifts: StockDriftRow[];
  };
  cash: {
    merchantsChecked: number;
    driftedMerchants: number;
    drifts: CashDriftRow[];
  };
  walletSales: {
    salesChecked: number;
    missingPostings: number;
    amountMismatch: number;
  };
};

/**
 * products.stock must equal net stock_movements (in − out).
 * Adjustment rows are treated as absolute corrections already reflected in later
 * in/out events; only in/out contribute to the movement net.
 */
export async function inventoryStockAlignmentPg(
  database: Db,
  opts?: { merchantId?: string; limit?: number },
): Promise<InventoryAlignmentReport> {
  const limit = opts?.limit ?? 200;
  const merchantFilter = opts?.merchantId ? [opts.merchantId] : [];

  const stockQ = await database.query<{
    product_id: string;
    merchant_id: string;
    name: string;
    on_hand: number;
    movement_net: string;
  }>(
    `SELECT p.id AS product_id,
            p.merchant_id,
            p.name,
            p.stock AS on_hand,
            COALESCE(m.net, 0)::text AS movement_net
       FROM products p
       LEFT JOIN (
         SELECT product_id,
                merchant_id,
                SUM(CASE
                      WHEN type = 'in' THEN quantity
                      WHEN type = 'out' THEN -quantity
                      ELSE 0
                    END)::bigint AS net
           FROM stock_movements
          GROUP BY product_id, merchant_id
       ) m ON m.product_id = p.id AND m.merchant_id = p.merchant_id
      WHERE ($1::text IS NULL OR p.merchant_id = $1)
        AND p.stock <> COALESCE(m.net, 0)
      ORDER BY abs(p.stock - COALESCE(m.net, 0)) DESC, p.id
      LIMIT $2`,
    [opts?.merchantId ?? null, limit],
  );

  const stockCountQ = await database.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM products
      WHERE ($1::text IS NULL OR merchant_id = $1)`,
    [opts?.merchantId ?? null],
  );

  const cashTable = await database.query<{ exists: boolean }>(
    `SELECT to_regclass('public.merchant_cash_events') IS NOT NULL AS exists`,
  );

  let cashDrifts: CashDriftRow[] = [];
  let cashMerchants = 0;
  if (cashTable.rows[0]?.exists) {
    const cashQ = await database.query<{
      merchant_id: string;
      sales_cash_cents: string;
      till_net_cents: string;
      delta_cents: string;
    }>(
      `WITH sales_cash AS (
         SELECT merchant_id,
                COALESCE(SUM(total_cents), 0)::bigint AS cents
           FROM sales
          WHERE payment_method = 'cash'
            AND voided_at IS NULL
            AND ($1::text IS NULL OR merchant_id = $1)
          GROUP BY merchant_id
       ),
       till AS (
         SELECT merchant_id,
                COALESCE(SUM(CASE
                  WHEN direction = 'in' THEN amount_cents
                  WHEN direction = 'out' THEN -amount_cents
                  ELSE 0
                END), 0)::bigint AS cents
           FROM merchant_cash_events
          WHERE source IN ('sale_cash', 'sale_void', 'opening', 'adjustment')
            AND ($1::text IS NULL OR merchant_id = $1)
          GROUP BY merchant_id
       ),
       merchants AS (
         SELECT merchant_id FROM sales_cash
         UNION
         SELECT merchant_id FROM till
       )
       SELECT m.merchant_id,
              COALESCE(s.cents, 0)::text AS sales_cash_cents,
              COALESCE(t.cents, 0)::text AS till_net_cents,
              (COALESCE(t.cents, 0) - COALESCE(s.cents, 0))::text AS delta_cents
         FROM merchants m
         LEFT JOIN sales_cash s ON s.merchant_id = m.merchant_id
         LEFT JOIN till t ON t.merchant_id = m.merchant_id
        WHERE COALESCE(t.cents, 0) <> COALESCE(s.cents, 0)
        ORDER BY abs(COALESCE(t.cents, 0) - COALESCE(s.cents, 0)) DESC
        LIMIT $2`,
      [opts?.merchantId ?? null, limit],
    );
    cashDrifts = cashQ.rows.map((r) => ({
      merchantId: r.merchant_id,
      salesCashCents: r.sales_cash_cents,
      tillNetCents: r.till_net_cents,
      deltaCents: r.delta_cents,
    }));
    const merchantsQ = await database.query<{ count: string }>(
      `SELECT count(DISTINCT merchant_id)::text AS count FROM sales
        WHERE payment_method = 'cash' AND ($1::text IS NULL OR merchant_id = $1)`,
      [opts?.merchantId ?? null],
    );
    cashMerchants = Number(merchantsQ.rows[0]?.count ?? '0');
  }

  const walletSalesQ = await database.query<{
    sales_checked: string;
    missing_postings: string;
    amount_mismatch: string;
  }>(
    `WITH wallet_sales AS (
       SELECT id, merchant_id, total_cents
         FROM sales
        WHERE payment_method = 'wallet'
          AND voided_at IS NULL
          AND total_cents > 0
          AND ($1::text IS NULL OR merchant_id = $1)
     ),
     posted AS (
       SELECT s.id AS sale_id,
              s.total_cents,
              t.amount_cents
         FROM wallet_sales s
         LEFT JOIN transactions t
           ON t.type = 'payment'
          AND t.description = 'Sale ' || s.id
     )
     SELECT count(*)::text AS sales_checked,
            count(*) FILTER (WHERE amount_cents IS NULL)::text AS missing_postings,
            count(*) FILTER (
              WHERE amount_cents IS NOT NULL AND amount_cents <> total_cents
            )::text AS amount_mismatch
       FROM posted`,
    [opts?.merchantId ?? null],
  );

  const wallet = walletSalesQ.rows[0] ?? {
    sales_checked: '0',
    missing_postings: '0',
    amount_mismatch: '0',
  };

  const drifts: StockDriftRow[] = stockQ.rows.map((r) => {
    const movementNet = Number(r.movement_net);
    return {
      productId: r.product_id,
      merchantId: r.merchant_id,
      name: r.name,
      onHand: r.on_hand,
      movementNet,
      delta: r.on_hand - movementNet,
    };
  });

  void merchantFilter;

  return {
    ok:
      drifts.length === 0 &&
      cashDrifts.length === 0 &&
      Number(wallet.missing_postings) === 0 &&
      Number(wallet.amount_mismatch) === 0,
    generatedAt: new Date().toISOString(),
    stock: {
      productsChecked: Number(stockCountQ.rows[0]?.count ?? '0'),
      driftedProducts: drifts.length,
      drifts,
    },
    cash: {
      merchantsChecked: cashMerchants,
      driftedMerchants: cashDrifts.length,
      drifts: cashDrifts,
    },
    walletSales: {
      salesChecked: Number(wallet.sales_checked),
      missingPostings: Number(wallet.missing_postings),
      amountMismatch: Number(wallet.amount_mismatch),
    },
  };
}
