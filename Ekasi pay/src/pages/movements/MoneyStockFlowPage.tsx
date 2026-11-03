import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Package,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  KPAmount,
  KPButton,
  KPCard,
  PageTransition,
} from '../../components/shared/UIComponents';
import {
  addMoney,
  formatMoney,
  subtractMoney,
  type Money,
} from '../../money';
import {
  apiCreateCashEvent,
  apiCreateStockMovement,
  apiGetCashEvents,
  type CashTillEvent,
} from '../../services/api';
import type { Expense, Product, Sale, StockMovement, Transaction, Wallet } from '../../types';

type Tab = 'money' | 'stock';

export function MoneyStockFlowPage({
  products,
  stockMovements,
  sales,
  expenses,
  transactions,
  wallet,
  navigate,
  onRefresh,
  onRestock,
}: {
  products: Product[];
  stockMovements: StockMovement[];
  sales: Sale[];
  expenses: Expense[];
  transactions: Transaction[];
  wallet: Wallet;
  navigate: (p: string) => void;
  onRefresh: () => Promise<void> | void;
  onRestock: (productId: string, quantity: number) => Promise<boolean | void> | boolean | void;
}) {
  const [tab, setTab] = useState<Tab>('money');
  const [cashEvents, setCashEvents] = useState<CashTillEvent[]>([]);
  const [cashSummary, setCashSummary] = useState<{
    in: Money;
    out: Money;
    net: Money;
  } | null>(null);
  const [loadingCash, setLoadingCash] = useState(true);

  const [cashDirection, setCashDirection] = useState<'in' | 'out'>('in');
  const [cashAmount, setCashAmount] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [savingCash, setSavingCash] = useState(false);

  const [stockProductId, setStockProductId] = useState('');
  const [stockDirection, setStockDirection] = useState<'in' | 'out'>('in');
  const [stockQty, setStockQty] = useState('1');
  const [stockReason, setStockReason] = useState<
    'restock' | 'damage' | 'expired' | 'theft' | 'manual'
  >('manual');
  const [savingStock, setSavingStock] = useState(false);

  const loadCash = async () => {
    setLoadingCash(true);
    try {
      const res = await apiGetCashEvents();
      setCashEvents(res.events);
      setCashSummary(res.summary);
    } catch {
      setCashEvents([]);
      setCashSummary(null);
    } finally {
      setLoadingCash(false);
    }
  };

  useEffect(() => {
    void loadCash();
  }, []);

  const activeSales = useMemo(
    () => sales.filter((s) => !s.voidedAt),
    [sales],
  );

  const localMoneyIn = useMemo(() => {
    const cashSales = activeSales
      .filter((s) => s.paymentMethod === 'cash')
      .reduce((sum, s) => addMoney(sum, s.total), '0.00' as Money);
    const walletIn = transactions
      .filter((t) => t.toWalletId === wallet.id && t.fromWalletId !== wallet.id)
      .reduce((sum, t) => addMoney(sum, t.amount), '0.00' as Money);
    return addMoney(cashSales, walletIn);
  }, [activeSales, transactions, wallet.id]);

  const localMoneyOut = useMemo(() => {
    const expenseOut = expenses.reduce(
      (sum, e) => addMoney(sum, e.amount),
      '0.00' as Money,
    );
    const walletOut = transactions
      .filter((t) => t.fromWalletId === wallet.id && t.toWalletId !== wallet.id)
      .reduce((sum, t) => addMoney(sum, t.amount), '0.00' as Money);
    return addMoney(expenseOut, walletOut);
  }, [expenses, transactions, wallet.id]);

  const moneyIn = cashSummary?.in ?? localMoneyIn;
  const moneyOut = cashSummary
    ? addMoney(cashSummary.out, localMoneyOut)
    : localMoneyOut;
  // When till API is present, till net is cash only; still show wallet+expenses in list below.
  const displayMoneyIn = cashSummary ? cashSummary.in : localMoneyIn;
  const displayMoneyOut = cashSummary ? cashSummary.out : localMoneyOut;
  const displayMoneyNet = cashSummary
    ? cashSummary.net
    : subtractMoney(localMoneyIn, localMoneyOut);

  const unitsIn = stockMovements
    .filter((m) => m.type === 'in')
    .reduce((sum, m) => sum + m.quantity, 0);
  const unitsOut = stockMovements
    .filter((m) => m.type === 'out')
    .reduce((sum, m) => sum + m.quantity, 0);

  const moneyFeed = useMemo(() => {
    const fromTill = cashEvents.map((e) => ({
      id: `cash-${e.id}`,
      kind: 'till' as const,
      direction: e.direction,
      title:
        e.source === 'sale_cash'
          ? 'Cash sale'
          : e.source === 'sale_void'
            ? 'Cash sale voided'
            : e.source === 'adjustment'
              ? 'Till adjustment'
              : e.source,
      detail: e.notes || e.reference || e.source,
      amount: e.amount,
      at: e.createdAt,
    }));
    const fromWallet = transactions.map((t) => {
      const outgoing = t.fromWalletId === wallet.id;
      return {
        id: `tx-${t.id}`,
        kind: 'wallet' as const,
        direction: (outgoing ? 'out' : 'in') as 'in' | 'out',
        title: t.type.replace(/_/g, ' '),
        detail: t.description || t.status,
        amount: t.amount,
        at: t.createdAt,
      };
    });
    const fromExpenses = expenses.map((e) => ({
      id: `exp-${e.id}`,
      kind: 'expense' as const,
      direction: 'out' as const,
      title: `Expense · ${e.category}`,
      detail: e.description,
      amount: e.amount,
      at: e.createdAt,
    }));
    // If till API empty, derive cash sales so the feed is never blank.
    const derivedCash =
      cashEvents.length === 0
        ? activeSales
            .filter((s) => s.paymentMethod === 'cash')
            .map((s) => ({
              id: `sale-cash-${s.id}`,
              kind: 'till' as const,
              direction: 'in' as const,
              title: 'Cash sale',
              detail: `${s.items.length} items · ${s.paymentMethod}`,
              amount: s.total,
              at: s.createdAt,
            }))
        : [];
    return [...fromTill, ...fromWallet, ...fromExpenses, ...derivedCash].sort(
      (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
    );
  }, [cashEvents, transactions, expenses, activeSales, wallet.id]);

  const handleCashAdjust = async () => {
    const amount = cashAmount.trim();
    if (!amount || Number(amount) <= 0) {
      toast.error('Enter a valid amount');
      return;
    }
    setSavingCash(true);
    try {
      await apiCreateCashEvent({
        direction: cashDirection,
        amount,
        notes: cashNotes.trim() || undefined,
      });
      toast.success(
        cashDirection === 'in' ? 'Cash in recorded' : 'Cash out recorded',
      );
      setCashAmount('');
      setCashNotes('');
      await loadCash();
      await onRefresh();
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'Could not save cash movement',
      );
    } finally {
      setSavingCash(false);
    }
  };

  const handleStockAdjust = async () => {
    const product = products.find((p) => p.id === stockProductId);
    const qty = Number.parseInt(stockQty, 10);
    if (!product) {
      toast.error('Choose a product');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('Enter a valid quantity');
      return;
    }
    setSavingStock(true);
    try {
      if (stockDirection === 'in' && stockReason === 'restock') {
        const ok = await Promise.resolve(onRestock(product.id, qty));
        if (ok === false) throw new Error('Restock failed');
      } else {
        await apiCreateStockMovement({
          productId: product.id,
          productName: product.name,
          type: stockDirection,
          quantity: qty,
          reason: stockReason,
          costPriceAtTime: product.costPrice,
          notes: `Manual ${stockDirection} · ${stockReason}`,
        });
        await onRefresh();
      }
      toast.success(
        stockDirection === 'in'
          ? `Stock in: +${qty} ${product.name}`
          : `Stock out: −${qty} ${product.name}`,
      );
      setStockQty('1');
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : 'Could not adjust stock',
      );
    } finally {
      setSavingStock(false);
    }
  };

  void moneyIn;
  void moneyOut;

  return (
    <PageTransition className="min-h-0 h-full bg-slate-50">
      <div className="bg-white px-6 pt-12 pb-4 shadow-sm z-10 shrink-0">
        <div className="flex items-center mb-4">
          <button
            type="button"
            onClick={() => navigate('more')}
            className="p-2 -ml-2 text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <h2 className="text-xl font-bold ml-2 text-slate-900">
            Money & stock flow
          </h2>
          <button
            type="button"
            onClick={() => {
              void loadCash();
              void onRefresh();
            }}
            className="ml-auto p-2 text-slate-500 hover:text-slate-900"
            title="Refresh"
          >
            <RefreshCw className={`w-5 h-5 ${loadingCash ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="flex p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('money')}
            className={`flex-1 py-2 text-sm font-medium rounded-lg ${
              tab === 'money'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-500'
            }`}
          >
            Money in / out
          </button>
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`flex-1 py-2 text-sm font-medium rounded-lg ${
              tab === 'stock'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-500'
            }`}
          >
            Stock in / out
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-6 pb-nav space-y-4">
        {tab === 'money' ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <KPCard className="p-3 text-center">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                  In
                </p>
                <KPAmount
                  amount={displayMoneyIn}
                  className="text-emerald-600 font-bold text-sm"
                />
              </KPCard>
              <KPCard className="p-3 text-center">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                  Out
                </p>
                <KPAmount
                  amount={displayMoneyOut}
                  className="text-red-600 font-bold text-sm"
                />
              </KPCard>
              <KPCard className="p-3 text-center">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                  Net
                </p>
                <KPAmount
                  amount={displayMoneyNet}
                  className="text-slate-900 font-bold text-sm"
                />
              </KPCard>
            </div>

            <KPCard className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-slate-800 font-semibold">
                <Banknote className="w-4 h-4" />
                Adjust till cash
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCashDirection('in')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${
                    cashDirection === 'in'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Cash in
                </button>
                <button
                  type="button"
                  onClick={() => setCashDirection('out')}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${
                    cashDirection === 'out'
                      ? 'bg-slate-800 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Cash out
                </button>
              </div>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="Amount (R)"
                value={cashAmount}
                onChange={(e) => setCashAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Note (optional)"
                value={cashNotes}
                onChange={(e) => setCashNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <KPButton
                onClick={() => void handleCashAdjust()}
                disabled={savingCash}
                className="w-full"
              >
                {savingCash ? 'Saving…' : 'Save cash movement'}
              </KPButton>
            </KPCard>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Recent money movements
              </p>
              {moneyFeed.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No money movements yet
                </p>
              ) : (
                moneyFeed.slice(0, 80).map((item) => (
                  <KPCard
                    key={item.id}
                    className="!p-3 flex items-center gap-3"
                  >
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center ${
                        item.direction === 'in'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {item.direction === 'in' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {item.detail}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-semibold tabular-nums ${
                          item.direction === 'in'
                            ? 'text-emerald-600'
                            : 'text-slate-800'
                        }`}
                      >
                        {item.direction === 'in' ? '+' : '−'}R
                        {formatMoney(item.amount)}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {new Date(item.at).toLocaleDateString()}
                      </p>
                    </div>
                  </KPCard>
                ))
              )}
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <KPCard className="p-4">
                <div className="flex items-center gap-2 text-emerald-700 mb-1">
                  <Plus className="w-4 h-4" />
                  <span className="text-xs font-semibold uppercase">
                    Stock in
                  </span>
                </div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums">
                  {unitsIn}
                </p>
                <p className="text-xs text-slate-500">units received</p>
              </KPCard>
              <KPCard className="p-4">
                <div className="flex items-center gap-2 text-slate-600 mb-1">
                  <Package className="w-4 h-4" />
                  <span className="text-xs font-semibold uppercase">
                    Stock out
                  </span>
                </div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums">
                  {unitsOut}
                </p>
                <p className="text-xs text-slate-500">units sold / removed</p>
              </KPCard>
            </div>

            <KPCard className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-slate-800 font-semibold">
                <Package className="w-4 h-4" />
                Adjust stock
              </div>
              <select
                value={stockProductId}
                onChange={(e) => setStockProductId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (on hand {p.stock})
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStockDirection('in');
                    setStockReason('restock');
                  }}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${
                    stockDirection === 'in'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Stock in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStockDirection('out');
                    setStockReason('manual');
                  }}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium ${
                    stockDirection === 'out'
                      ? 'bg-slate-800 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Stock out
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  placeholder="Qty"
                />
                <select
                  value={stockReason}
                  onChange={(e) =>
                    setStockReason(
                      e.target.value as
                        | 'restock'
                        | 'damage'
                        | 'expired'
                        | 'theft'
                        | 'manual',
                    )
                  }
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="restock">Restock</option>
                  <option value="manual">Manual</option>
                  <option value="damage">Damage</option>
                  <option value="expired">Expired</option>
                  <option value="theft">Theft</option>
                </select>
              </div>
              <KPButton
                onClick={() => void handleStockAdjust()}
                disabled={savingStock}
                className="w-full"
              >
                {savingStock ? 'Saving…' : 'Save stock movement'}
              </KPButton>
              <button
                type="button"
                onClick={() => navigate('record-purchase-slip')}
                className="w-full text-sm text-emerald-700 font-medium py-2"
              >
                Record supplier purchase slip →
              </button>
            </KPCard>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Recent stock movements
              </p>
              {stockMovements.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No stock movements yet
                </p>
              ) : (
                stockMovements.slice(0, 80).map((m) => (
                  <KPCard key={m.id} className="!p-3 flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center ${
                        m.type === 'in'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.type === 'in' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {m.productName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {m.reason}
                        {m.notes ? ` · ${m.notes}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-semibold tabular-nums ${
                          m.type === 'in'
                            ? 'text-emerald-600'
                            : 'text-slate-800'
                        }`}
                      >
                        {m.type === 'in' ? '+' : '−'}
                        {m.quantity}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {new Date(m.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </KPCard>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </PageTransition>
  );
}
