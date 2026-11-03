/**
 * Prove products.stock, stock_movements, cash till events, and wallet sale
 * postings agree. Read-only.
 *
 *   DATABASE_URL=... npm run inventory:reconcile
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString) throw new Error('DATABASE_URL is required.');
const hostname = new URL(connectionString).hostname;
const local = ['localhost', '127.0.0.1', '::1'].includes(hostname);
const client = new pg.Client({
  connectionString,
  ssl: local
    ? false
    : {
        rejectUnauthorized:
          process.env.PG_SSL_REJECT_UNAUTHORIZED?.toLowerCase() !== 'false',
      },
});

await client.connect();

try {
  // Prefer compiled JS after build; fall back to inline SQL if tsx/dist unavailable.
  let report;
  try {
    const mod = await import('../dist/services/inventoryStockAlignmentPg.js');
    report = await mod.inventoryStockAlignmentPg(client);
  } catch {
    const stock = await client.query(`
      SELECT p.id AS product_id, p.merchant_id, p.name, p.stock AS on_hand,
             COALESCE(m.net, 0)::int AS movement_net
        FROM products p
        LEFT JOIN (
          SELECT product_id, merchant_id,
                 SUM(CASE WHEN type = 'in' THEN quantity
                          WHEN type = 'out' THEN -quantity ELSE 0 END)::bigint AS net
            FROM stock_movements GROUP BY product_id, merchant_id
        ) m ON m.product_id = p.id AND m.merchant_id = p.merchant_id
       WHERE p.stock <> COALESCE(m.net, 0)
       ORDER BY abs(p.stock - COALESCE(m.net, 0)) DESC
       LIMIT 200`);
    const cashExists = await client.query(
      `SELECT to_regclass('public.merchant_cash_events') IS NOT NULL AS exists`,
    );
    let cashDrifts = [];
    if (cashExists.rows[0]?.exists) {
      const cash = await client.query(`
        WITH sales_cash AS (
          SELECT merchant_id, COALESCE(SUM(total_cents),0)::bigint AS cents
            FROM sales WHERE payment_method = 'cash' AND voided_at IS NULL
           GROUP BY merchant_id
        ),
        till AS (
          SELECT merchant_id,
                 COALESCE(SUM(CASE WHEN direction='in' THEN amount_cents
                                   WHEN direction='out' THEN -amount_cents ELSE 0 END),0)::bigint AS cents
            FROM merchant_cash_events GROUP BY merchant_id
        )
        SELECT coalesce(s.merchant_id, t.merchant_id) AS merchant_id,
               COALESCE(s.cents,0)::text AS sales_cash_cents,
               COALESCE(t.cents,0)::text AS till_net_cents,
               (COALESCE(t.cents,0) - COALESCE(s.cents,0))::text AS delta_cents
          FROM sales_cash s FULL OUTER JOIN till t ON t.merchant_id = s.merchant_id
         WHERE COALESCE(s.cents,0) <> COALESCE(t.cents,0)
         LIMIT 200`);
      cashDrifts = cash.rows;
    }
    const wallet = await client.query(`
      WITH wallet_sales AS (
        SELECT id, total_cents FROM sales
         WHERE payment_method = 'wallet' AND voided_at IS NULL AND total_cents > 0
      ),
      posted AS (
        SELECT s.id, s.total_cents, t.amount_cents
          FROM wallet_sales s
          LEFT JOIN transactions t
            ON t.type = 'payment' AND t.description = 'Sale ' || s.id
      )
      SELECT count(*)::int AS sales_checked,
             count(*) FILTER (WHERE amount_cents IS NULL)::int AS missing_postings,
             count(*) FILTER (WHERE amount_cents IS NOT NULL AND amount_cents <> total_cents)::int AS amount_mismatch
        FROM posted`);
    report = {
      ok:
        stock.rows.length === 0 &&
        cashDrifts.length === 0 &&
        (wallet.rows[0]?.missing_postings ?? 0) === 0 &&
        (wallet.rows[0]?.amount_mismatch ?? 0) === 0,
      generatedAt: new Date().toISOString(),
      stock: {
        driftedProducts: stock.rows.length,
        drifts: stock.rows,
      },
      cash: { driftedMerchants: cashDrifts.length, drifts: cashDrifts },
      walletSales: wallet.rows[0] ?? {},
    };
  }

  console.log(JSON.stringify(report, null, 2));
  const outDir = path.join(process.cwd(), 'evidence');
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(
    outDir,
    `inventory-reconcile-${report.generatedAt.replace(/[:.]/g, '-')}.json`,
  );
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.error(`[inventory:reconcile] wrote ${outPath}`);
  if (!report.ok) process.exitCode = 2;
} finally {
  await client.end();
}
