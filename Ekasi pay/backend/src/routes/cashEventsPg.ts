import { randomUUID } from 'node:crypto';

import { Router } from 'express';
import { z } from 'zod';

import { getPgPool } from '../dbPg.js';
import { formatCents, nonnegativeMoneyNumber, parseZarToCents } from '../money.js';
import { idempotentPg } from '../middleware/idempotencyPg.js';
import { requireApprovedMerchant } from '../middleware/requireApprovedMerchant.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireMerchantIdPg } from '../services/merchantPg.js';

export const cashEventsRouterPg = Router();
cashEventsRouterPg.use(requireAuth, requireApprovedMerchant);

type CashEventRow = {
  id: string;
  merchant_id: string;
  direction: 'in' | 'out';
  amount_cents: string;
  source: string;
  sale_id: string | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
};

function toDto(row: CashEventRow) {
  return {
    id: row.id,
    merchantId: row.merchant_id,
    direction: row.direction,
    amount: formatCents(BigInt(row.amount_cents)),
    amountCents: row.amount_cents,
    source: row.source,
    saleId: row.sale_id,
    reference: row.reference,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

async function tableReady(): Promise<boolean> {
  const pool = getPgPool();
  const q = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass('public.merchant_cash_events') IS NOT NULL AS exists`,
  );
  return Boolean(q.rows[0]?.exists);
}

cashEventsRouterPg.get('/cash-events', async (req, res) => {
  const pool = getPgPool();
  let merchantId: string;
  try {
    merchantId = await requireMerchantIdPg(pool, req.auth!.userId);
  } catch {
    return res.status(403).json({ error: 'Merchant profile required' });
  }

  if (!(await tableReady())) {
    return res.json({
      events: [],
      summary: { in: '0.00', out: '0.00', net: '0.00' },
      tableReady: false,
    });
  }

  const rows = await pool.query<CashEventRow>(
    `SELECT id, merchant_id, direction, amount_cents::text AS amount_cents, source, sale_id,
            reference, notes, created_at
       FROM merchant_cash_events
      WHERE merchant_id = $1
      ORDER BY created_at DESC
      LIMIT 500`,
    [merchantId],
  );

  let inCents = 0n;
  let outCents = 0n;
  for (const row of rows.rows) {
    const amount = BigInt(row.amount_cents);
    if (row.direction === 'in') inCents += amount;
    else outCents += amount;
  }

  return res.json({
    events: rows.rows.map(toDto),
    summary: {
      in: formatCents(inCents),
      out: formatCents(outCents),
      net: formatCents(inCents - outCents),
    },
    tableReady: true,
  });
});

const adjustBody = z.object({
  direction: z.enum(['in', 'out']),
  amount: nonnegativeMoneyNumber,
  notes: z.string().max(500).optional(),
  reference: z.string().max(120).optional(),
});

cashEventsRouterPg.post(
  '/cash-events',
  idempotentPg('POST /cash-events'),
  async (req, res) => {
    const parsed = adjustBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }
    if (!(await tableReady())) {
      return res.status(503).json({
        error: 'Cash till ledger not migrated yet. Run migrate:up (025).',
      });
    }

    const pool = getPgPool();
    let merchantId: string;
    try {
      merchantId = await requireMerchantIdPg(pool, req.auth!.userId);
    } catch {
      return res.status(403).json({ error: 'Merchant profile required' });
    }

    const amountCents = parseZarToCents(parsed.data.amount, { allowZero: false });
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    await pool.query(
      `INSERT INTO merchant_cash_events
         (id, merchant_id, direction, amount_cents, source, sale_id, reference, notes, created_at)
       VALUES ($1, $2, $3, $4, 'adjustment', NULL, $5, $6, $7)`,
      [
        id,
        merchantId,
        parsed.data.direction,
        amountCents.toString(),
        parsed.data.reference ?? null,
        parsed.data.notes ?? 'Manual till adjustment',
        createdAt,
      ],
    );

    const row = await pool.query<CashEventRow>(
      `SELECT id, merchant_id, direction, amount_cents::text AS amount_cents, source, sale_id,
              reference, notes, created_at
         FROM merchant_cash_events WHERE id = $1`,
      [id],
    );
    return res.status(201).json({ event: toDto(row.rows[0]) });
  },
);
