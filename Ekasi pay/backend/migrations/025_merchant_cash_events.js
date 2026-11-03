/**
 * Append-only till/cash events so physical cash sales and voids are captured
 * alongside inventory movements and wallet postings.
 */
export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS merchant_cash_events (
      id TEXT PRIMARY KEY,
      merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE RESTRICT,
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
      source TEXT NOT NULL CHECK (source IN (
        'sale_cash',
        'sale_void',
        'adjustment',
        'opening'
      )),
      sale_id TEXT,
      reference TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
    );

    CREATE INDEX IF NOT EXISTS merchant_cash_events_merchant_idx
      ON merchant_cash_events (merchant_id, created_at DESC);

    CREATE UNIQUE INDEX IF NOT EXISTS merchant_cash_events_sale_source_uidx
      ON merchant_cash_events (sale_id, source)
      WHERE sale_id IS NOT NULL;

    -- Backfill till events from historical non-voided cash sales so
    -- till net agrees with statement cash revenue after deploy.
    INSERT INTO merchant_cash_events
      (id, merchant_id, direction, amount_cents, source, sale_id, reference, notes, created_at)
    SELECT gen_random_uuid()::text,
           s.merchant_id,
           'in',
           s.total_cents,
           'sale_cash',
           s.id,
           COALESCE(s.receipt_number, s.id),
           'Backfill from sales (migration 025)',
           s.created_at
      FROM sales s
     WHERE s.payment_method = 'cash'
       AND s.voided_at IS NULL
       AND s.total_cents > 0
       AND NOT EXISTS (
         SELECT 1 FROM merchant_cash_events e
          WHERE e.sale_id = s.id AND e.source = 'sale_cash'
       );
  `);
};

export const down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS merchant_cash_events_sale_source_uidx;
    DROP INDEX IF EXISTS merchant_cash_events_merchant_idx;
    DROP TABLE IF EXISTS merchant_cash_events;
  `);
};
