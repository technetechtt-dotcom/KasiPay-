/**
 * Local stock overlays when the hosted API rejects cash sales (e.g.
 * FINANCIAL_POSTING_DISABLED) or the sale is queued offline. Applied on top of
 * server product stock until a successful sync clears them.
 */
const KEY = 'kasiPay.pendingStockDeltas.v1';

export type StockDeltaMap = Record<string, number>;

export function readPendingStockDeltas(): StockDeltaMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: StockDeltaMap = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
        out[id] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writePendingStockDeltas(map: StockDeltaMap): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned: StockDeltaMap = {};
    for (const [id, value] of Object.entries(map)) {
      if (value !== 0) cleaned[id] = value;
    }
    if (Object.keys(cleaned).length === 0) {
      window.localStorage.removeItem(KEY);
    } else {
      window.localStorage.setItem(KEY, JSON.stringify(cleaned));
    }
  } catch {
    /* ignore quota */
  }
}

export function addPendingStockDelta(productId: string, delta: number): StockDeltaMap {
  const map = readPendingStockDeltas();
  const next = (map[productId] ?? 0) + delta;
  if (next === 0) delete map[productId];
  else map[productId] = next;
  writePendingStockDeltas(map);
  return map;
}

export function clearPendingStockDeltas(productIds: string[]): void {
  if (productIds.length === 0) return;
  const map = readPendingStockDeltas();
  for (const id of productIds) delete map[id];
  writePendingStockDeltas(map);
}

export function applyPendingStockDeltas<T extends { id: string; stock: number }>(
  products: T[],
): T[] {
  const map = readPendingStockDeltas();
  if (Object.keys(map).length === 0) return products;
  return products.map((p) => {
    const delta = map[p.id];
    if (!delta) return p;
    return { ...p, stock: Math.max(0, p.stock + delta) };
  });
}
