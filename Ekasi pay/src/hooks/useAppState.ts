import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addMoney,
  compareMoney,
  formatMoney,
  moneyToCents,
  multiplyMoney,
  type MoneyInput,
} from '../money';
import type {
  User,
  Wallet,
  Transaction,
  Product,
  Sale,
  LedgerEntry,
  ComplianceFlag,
  Loan,
  Merchant,
  Expense,
  Language,
  CreditCustomer,
  CreditTransaction,
  Supplier,
  SupplierOrder,
  StokvelGroup,
  LaybyOrder,
  LoadSheddingSlot,
  PriceComparison,
  InsurancePolicy,
  VoiceNote,
  SupplierVerification,
  ExpiryItem,
  FoodSafetyAlert,
  CashSendVoucher,
  StockMovement } from '../types';

import { parseCashSendVoucherReference } from '../lib/cashSendReference';

import {
  ApiError,
  apiApplyLoan,
  apiRepayLoan,
  apiCancelCashSend,
  apiCollectCashSend,
  apiCreateCashSend,
  apiCreateCreditTransaction,
  apiCreateExpiryItem,
  apiCreateInsurancePolicy,
  apiAddLaybyPayment,
  apiCreateLaybyOrder,
  apiFileInsuranceClaim,
  apiUpdateStokvelMembers,
  apiCreateStokvelLoan,
  apiRepayStokvelLoan,
  apiRecordStokvelContribution,
  apiCreatePriceComparison,
  apiCreateStokvelGroup,
  apiCreateSupplier,
  apiCreateSupplierOrder,
  apiCreateExpense,
  apiCreateCreditCustomer,
  apiConfirmCreditOtp,
  apiRequestCreditOtp,
  apiEnsureMerchantProfile,
  apiCreateFoodSafetyAlert,
  apiCreateSale,
  apiVoidSale,
  apiCreateStockMovement,
  apiStockIntake,
  apiCreateVoiceNote,
  apiDeleteVoiceNote,
  apiGetAdminUsers,
  apiAdminListAuditEvents,
  apiGetCashSendMe,
  apiGetComplianceMe,
  apiGetCreditCustomers,
  apiGetCreditTransactions,
  apiGetExpenses,
  apiGetExpiryItems,
  apiGetFoodSafetyAlerts,
  apiGetInsurancePolicies,
  apiGetLaybyOrders,
  apiGetLedger,
  apiGetLoadShedding,
  apiGetLoansMe,
  apiGetMerchantMe,
  apiGetPriceComparisons,
  apiGetProducts,
  apiGetSales,
  apiGetStockMovements,
  apiGetSupplierOrders,
  apiGetSupplierVerifications,
  apiGetSuppliers,
  apiGetStokvelGroups,
  apiGetTransactions,
  apiGetVoiceNotes,
  apiGetWallet,
  apiLogin,
  apiMarkFoodSafetyAlertRead,
  apiPatchSupplierOrder,
  apiPutSupplierVerification,
  apiRegister,
  apiTransfer,
  apiUpdatePin,
  apiUpdateProduct,
  apiGetMe,
  apiLogout,
  clearAuthStorage,
  getToken,
  persistAuth,
  refreshAccessToken,
  type PublicUserDto,
} from '../services/api';
import {
  MERCHANT_PORTAL_PAGE_IDS,
  WALLET_ONLY_PAGE_IDS,
} from '../config/merchantPortalPages';
import { FEATURE_FLAGS } from '../config/featureFlags';
import { toastMutationError } from '../lib/mutationToast';
import { cashSendVoucherPinMessage, isCashSendVoucherPinValid } from '../lib/pinValidation';
import { saIdValidationMessage } from '../lib/saIdValidation';
import {
  enqueueExpense,
  enqueueSale,
  enqueueStockIntake,
  enqueueStockPatch,
  flushOutbox,
  installOutboxAutoFlush,
  outboxSize,
  readQueuedEntries,
} from '../lib/outbox';
import {
  addPendingStockDelta,
  applyPendingStockDeltas,
  clearPendingStockDeltas,
} from '../lib/pendingStockDeltas';
import { clearSenderKycProfile } from '../lib/senderKycProfile';
import { toast } from 'sonner';

export type AuthStep = 'login' | 'register' | 'pin';

const OLD_STATE_KEY = 'kasiPay.state.v1';
const OLD_SESSION_KEY = 'kasiPay.session.v1';
const PREFS_STORAGE = 'kasiPay.prefs.v1';

export type WorkspaceMode = 'merchant' | 'wallet';

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;

type PersistedPrefs = {
  language?: Language;
  hasSeenOnboarding?: boolean;
  workspaceMode?: WorkspaceMode;
};

type AuditEventType =
  | 'auth.login.request'
  | 'auth.login.success'
  | 'auth.login.failed'
  | 'auth.login.locked'
  | 'auth.register.success'
  | 'auth.register.failed'
  | 'auth.logout'
  | 'auth.pin.updated'
  | 'money.send.success'
  | 'money.send.failed'
  | 'sale.create.success'
  | 'sale.create.failed';

type AuditEvent = {
  id: string;
  type: string;
  message: string;
  actorUserId?: string;
  createdAt: string;
};

function readPrefs(): PersistedPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedPrefs;
  } catch {
    return {};
  }
}

const SUPPORTED_LANGUAGES: ReadonlySet<Language> = new Set(['en', 'af', 'tn', 'zu', 'xh']);

function readInitialPrefsLanguage(): Language {
  const prefs = readPrefs().language;
  return prefs && SUPPORTED_LANGUAGES.has(prefs) ? prefs : 'en';
}

function readInitialWorkspaceMode(): WorkspaceMode {
  const m = readPrefs().workspaceMode;
  return m === 'wallet' ? 'wallet' : 'merchant';
}

function migrateLegacyStorage(setLanguage_: (v: Language) => void, setSeen: (v: boolean) => void) {
  if (typeof window === 'undefined') return;
  try {
    const rawOld = window.localStorage.getItem(OLD_STATE_KEY);
    if (rawOld) {
      const p = JSON.parse(rawOld) as {
        language?: Language;
        hasSeenOnboarding?: boolean;
      };
      if (p.language) setLanguage_(p.language);
      if (typeof p.hasSeenOnboarding === 'boolean') setSeen(p.hasSeenOnboarding);
      window.localStorage.removeItem(OLD_STATE_KEY);
    }
    window.localStorage.removeItem(OLD_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

function mapDtoToUser(u: PublicUserDto): User {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role as User['role'],
    kycStatus: u.kycStatus as User['kycStatus'],
    accountTier: u.accountTier as User['accountTier'],
    countryCode: u.countryCode ?? 'ZA',
    createdAt: u.createdAt,
    suspendedAt: u.suspendedAt ?? null,
  };
}

const isBrowser = typeof window !== 'undefined';

export function useAppState() {
  const didMigrate = useRef(false);

  const [language, setLanguage] = useState<Language>(readInitialPrefsLanguage);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(
    () => readPrefs().hasSeenOnboarding ?? false
  );
  const [workspaceMode, setWorkspaceModeState] = useState<WorkspaceMode>(
    readInitialWorkspaceMode
  );
  const [isReady, setIsReady] = useState(false);
  const [isSyncingData, setIsSyncingData] = useState(false);

  const [merchantProfile, setMerchantProfile] = useState<Merchant | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [flags, setFlags] = useState<ComplianceFlag[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  const [creditCustomers, setCreditCustomers] = useState<CreditCustomer[]>(
    []
  );
  const [creditTransactions, setCreditTransactions] = useState<
    CreditTransaction[]>([]);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrder[]>([]);
  const [stokvelGroups, setStokvelGroups] = useState<StokvelGroup[]>([]);
  const [laybyOrders, setLaybyOrders] = useState<LaybyOrder[]>([]);
  const [loadSheddingSchedule, setLoadSheddingSchedule] = useState<
    LoadSheddingSlot[]
  >([]);
  const [priceComparisons, setPriceComparisons] = useState<
    PriceComparison[]
  >([]);
  const [insurancePolicies, setInsurancePolicies] = useState<
    InsurancePolicy[]
  >([]);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [supplierVerifications, setSupplierVerifications] = useState<
    SupplierVerification[]
  >([]);
  const [expiryItems, setExpiryItems] = useState<ExpiryItem[]>([]);
  const [foodSafetyAlerts, setFoodSafetyAlerts] = useState<FoodSafetyAlert[]>(
    []
  );
  const [cashSendVouchers, setCashSendVouchers] = useState<CashSendVoucher[]>(
    []
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [voidedSaleIds, setVoidedSaleIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('kasiPay.voidedSales');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const voidSale = async (saleId: string) => {
    const sale = sales.find((s) => s.id === saleId);
    if (!sale || sale.voidedAt) return false;
    try {
      const { sale: voided } = await apiVoidSale(saleId, 'Merchant void from history');
      setSales((prev) => prev.map((s) => (s.id === saleId ? voided : s)));
      setVoidedSaleIds((prev) => {
        const next = prev.includes(saleId) ? prev : [...prev, saleId];
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('kasiPay.voidedSales', JSON.stringify(next));
        }
        return next;
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Void sale', e);
      return false;
    }
  };

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authStep, setAuthStep] = useState<AuthStep>('login');
  const [tempPhone, setTempPhone] = useState('');
  const [failedPinAttempts, setFailedPinAttempts] = useState(0);
  const [pinLockedUntil, setPinLockedUntil] = useState<number | null>(null);

  const [currentPage, setCurrentPage] = useState<string>('home');

  useEffect(() => {
    if (didMigrate.current || !isBrowser) return;
    didMigrate.current = true;
    migrateLegacyStorage(setLanguage, setHasSeenOnboarding);
  }, []);

  useEffect(() => {
    if (!isBrowser) return;
    window.localStorage.setItem(
      PREFS_STORAGE,
      JSON.stringify({ language, hasSeenOnboarding, workspaceMode })
    );
  }, [language, hasSeenOnboarding, workspaceMode]);

  const [pendingOutbox, setPendingOutbox] = useState(() => outboxSize());
  const refreshAfterMutationRef = useRef<(forUser?: User | null) => Promise<void>>(
    async () => undefined,
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      void flushOutbox().then(async (sent) => {
        setPendingOutbox(outboxSize());
        if (sent > 0) await refreshAfterMutationRef.current();
      });
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    // Queued sales/expenses are real records: never drop them on boot. They
    // sync via the outbox (cash sales and expense capture are accepted even
    // while wallet posting is paused) and are merged into UI state on load.
    setPendingOutbox(outboxSize());

    const cleanup = installOutboxAutoFlush((sent) => {
      setPendingOutbox(outboxSize());
      if (sent > 0) void refreshAfterMutationRef.current();
    });
    const tick = window.setInterval(() => setPendingOutbox(outboxSize()), 1500);
    return () => {
      cleanup();
      window.clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      /**
       * Access tokens live in memory only, so a refresh wipes them. If we don't
       * have one but a refresh token is in sessionStorage, try to mint a fresh
       * access token before giving up — this keeps the user signed in across
       * page reloads without leaking the JWT to localStorage.
       */
      if (!getToken()) {
        const refreshed = await refreshAccessToken();
        if (!refreshed) {
          if (!cancelled) {
            clearAuthStorage();
            setIsReady(true);
          }
          return;
        }
      }
      try {
        const { user } = await apiGetMe();
        if (cancelled) return;
        const mapped = mapDtoToUser(user);
        setCurrentUser(mapped);
        setIsAuthenticated(true);
        if (!cancelled) setIsReady(true);
        setIsSyncingData(true);
        void loadRemoteSnapshot(mapped).finally(() => {
          if (!cancelled) setIsSyncingData(false);
        });
      } catch {
        if (!cancelled) {
          const recovered = await refreshAccessToken();
          if (recovered && !cancelled) {
            try {
              const { user } = await apiGetMe();
              const mapped = mapDtoToUser(user);
              setCurrentUser(mapped);
              setIsAuthenticated(true);
              if (!cancelled) setIsReady(true);
              setIsSyncingData(true);
              void loadRemoteSnapshot(mapped).finally(() => {
                if (!cancelled) setIsSyncingData(false);
              });
            } catch {
              clearAuthStorage();
              setCurrentUser(null);
              setIsAuthenticated(false);
              resetDomainState();
            }
          } else {
            clearAuthStorage();
            setCurrentUser(null);
            setIsAuthenticated(false);
            resetDomainState();
          }
        }
      } finally {
        if (!cancelled) setIsReady(true);
      }
    }
    hydrate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot bootstrap from token only
  }, []);

  function resetDomainState() {
    setMerchantProfile(null);
    setUsers([]);
    setWallets([]);
    setTransactions([]);
    setProducts([]);
    setSales([]);
    setLedger([]);
    setFlags([]);
    setLoans([]);
    setExpenses([]);
    setCreditCustomers([]);
    setCreditTransactions([]);
    setSuppliers([]);
    setSupplierOrders([]);
    setStokvelGroups([]);
    setLaybyOrders([]);
    setLoadSheddingSchedule([]);
    setPriceComparisons([]);
    setInsurancePolicies([]);
    setVoiceNotes([]);
    setSupplierVerifications([]);
    setExpiryItems([]);
    setFoodSafetyAlerts([]);
    setCashSendVouchers([]);
    setStockMovements([]);
  }

  const pushAudit = useCallback((
    type: AuditEventType,
    message: string,
    actorUserId?: string
  ) => {
    setAuditEvents((prev) => {
      const next: AuditEvent = {
        id: `audit_${Math.random().toString(36).slice(2, 11)}`,
        type,
        message,
        actorUserId,
        createdAt: new Date().toISOString(),
      };
      return [next, ...prev].slice(0, FEATURE_FLAGS.maxAuditEvents);
    });
  }, []);

  const normalizePhone = (phone: string) => phone.replace(/\D/g, '');
  const normalizePin = (pin: string) => pin.replace(/\D/g, '').slice(0, 12);
  const normalizeAtmPin = (pin: string) => pin.replace(/\D/g, '').slice(0, 8);

  const isPinLocked = () =>
    pinLockedUntil !== null && Date.now() < pinLockedUntil;
  const isPositiveAmount = (amount: MoneyInput) => {
    try {
      return moneyToCents(amount) > 0n;
    } catch {
      return false;
    }
  };
  const isWalletUsable = (wallet: Wallet | undefined): wallet is Wallet =>
    Boolean(wallet && wallet.status === 'active');

  async function loadRemoteSnapshot(forUser: User) {
    async function fetchOr403<T>(promise: Promise<T>, empty: T): Promise<T> {
      try {
        return await promise;
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) return empty;
        throw e;
      }
    }

    const [
      walletRes,
      txRes,
      ledRes,
      merchantRes,
      sheds,
      supplierRes,
      verifyRes,
      loanRes,
      compRes,
      cashSendRes,
    ] = await Promise.all([
      apiGetWallet(),
      apiGetTransactions(),
      apiGetLedger(),
      apiGetMerchantMe(),
      apiGetLoadShedding(),
      apiGetSuppliers(),
      apiGetSupplierVerifications(),
      apiGetLoansMe(),
      apiGetComplianceMe(),
      apiGetCashSendMe(),
    ]);

    setWallets(walletRes.wallet ? [walletRes.wallet] : []);
    setTransactions(txRes.transactions);
    setLedger(ledRes.ledger);
    setMerchantProfile(merchantRes.merchant);
    setLoadSheddingSchedule(sheds.slots);
    setSuppliers(supplierRes.suppliers);
    setSupplierVerifications(verifyRes.verifications);
    setLoans(loanRes.loans);
    setFlags(compRes.flags);
    setCashSendVouchers(cashSendRes.vouchers);

    if (forUser.role === 'admin') {
      try {
        const [{ users: adminRows }, { events }] = await Promise.all([
          apiGetAdminUsers(),
          apiAdminListAuditEvents(),
        ]);
        setUsers(adminRows.map(mapDtoToUser));
        setAuditEvents(events);
      } catch {
        setUsers([]);
        setAuditEvents([]);
      }
    } else {
      setUsers([]);
      setAuditEvents([]);
    }

    if (!merchantRes.merchant) {
      setProducts([]);
      setSales([]);
      setExpenses([]);
      setCreditCustomers([]);
      setCreditTransactions([]);
      setSupplierOrders([]);
      setStokvelGroups([]);
      setLaybyOrders([]);
      setPriceComparisons([]);
      setInsurancePolicies([]);
      setVoiceNotes([]);
      setExpiryItems([]);
      setFoodSafetyAlerts([]);
      setStockMovements([]);
      return;
    }

    const mid = merchantRes.merchant.id;
    const [
      p,
      s,
      e,
      cc,
      ord,
      stok,
      lay,
      price,
      ins,
      voice,
      exp,
      food,
      mov,
      ctr,
    ] = await Promise.all([
      apiGetProducts(mid),
      apiGetSales(),
      apiGetExpenses(),
      apiGetCreditCustomers(),
      fetchOr403(apiGetSupplierOrders(), { orders: [] }),
      fetchOr403(apiGetStokvelGroups(), { groups: [] }),
      fetchOr403(apiGetLaybyOrders(), { orders: [] }),
      fetchOr403(apiGetPriceComparisons(mid), { comparisons: [] }),
      fetchOr403(apiGetInsurancePolicies(), { policies: [] }),
      fetchOr403(apiGetVoiceNotes(), { notes: [] }),
      fetchOr403(apiGetExpiryItems(), { items: [] }),
      fetchOr403(apiGetFoodSafetyAlerts(), { alerts: [] }),
      fetchOr403(apiGetStockMovements(), { movements: [] }),
      fetchOr403(apiGetCreditTransactions(), { transactions: [] }),
    ]);

    setProducts(applyPendingStockDeltas(p.products));
    // Records captured offline (or while server posting was paused) live in
    // the outbox until they sync. Merge them into state so sales history,
    // reports, analytics and statements include every record immediately —
    // including after a reload — instead of only what the server has so far.
    const queued = readQueuedEntries();
    const queuedSales: Sale[] = queued
      .filter((entry) => entry.kind === 'sale')
      .map((entry) => {
        const payload = (
          entry as Extract<(typeof queued)[number], { kind: 'sale' }>
        ).payload;
        const items = payload.items.map((line) => {
          const product = p.products.find((pr) => pr.id === line.productId);
          const price = formatMoney(line.price);
          return {
            productId: line.productId,
            name: product?.name ?? 'Item',
            quantity: line.quantity,
            price,
            subtotal: multiplyMoney(price, line.quantity),
            costPrice: product?.costPrice,
          };
        });
        return {
          id: entry.id,
          merchantId: mid,
          items,
          total: items.reduce((sum, line) => addMoney(sum, line.subtotal), '0.00'),
          paymentMethod: payload.paymentMethod,
          createdAt: entry.enqueuedAt,
        };
      });
    const queuedExpenses: Expense[] = queued
      .filter((entry) => entry.kind === 'expense')
      .map((entry) => {
        const payload = (
          entry as Extract<(typeof queued)[number], { kind: 'expense' }>
        ).payload;
        return {
          id: entry.id,
          merchantId: mid,
          category: payload.category,
          description: payload.description,
          amount: formatMoney(payload.amount),
          createdAt: entry.enqueuedAt,
        };
      });
    setSales([...queuedSales, ...s.sales]);
    setVoidedSaleIds((prev) => {
      const fromServer = s.sales.filter((sale) => sale.voidedAt).map((sale) => sale.id);
      const next = Array.from(new Set([...prev, ...fromServer]));
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('kasiPay.voidedSales', JSON.stringify(next));
      }
      return next;
    });
    setExpenses([...queuedExpenses, ...e.expenses]);
    setCreditCustomers(cc.customers);
    setCreditTransactions(ctr.transactions);
    setSupplierOrders(ord.orders);
    setStokvelGroups(stok.groups);
    setLaybyOrders(lay.orders);
    setPriceComparisons(price.comparisons);
    setInsurancePolicies(ins.policies);
    setVoiceNotes(voice.notes);
    setExpiryItems(exp.items);
    setFoodSafetyAlerts(food.alerts);
    setStockMovements(mov.movements);
  }

  const refreshAfterMutation = useCallback(
    async (forUser?: User | null) => {
      const u = forUser ?? currentUser;
      if (!u || !getToken()) return;
      await loadRemoteSnapshot(u);
    },
    [currentUser]
  );
  refreshAfterMutationRef.current = refreshAfterMutation;

  const logout = () => {
    pushAudit('auth.logout', 'User logged out', currentUser?.id);
    void (async () => {
      await apiLogout();
      // Drop persisted sender KYC so shared devices don't leak ID/address.
      clearSenderKycProfile();
      resetDomainState();
      setCurrentUser(null);
      setIsAuthenticated(false);
      setAuthStep('login');
      setTempPhone('');
      setFailedPinAttempts(0);
      setPinLockedUntil(null);
      setMerchantProfile(null);
    })();
  };

  /**
   * UI-only transition: cache the phone number and advance to the PIN step.
   * We deliberately do NOT call the server here — that would let an attacker
   * enumerate registered numbers via response-time differences. Real validation
   * happens in `loginStep2` against `/api/login`.
   */
  const loginStep1 = (phone: string) => {
    const cleanedPhone = normalizePhone(phone);
    pushAudit(
      'auth.login.request',
      'Login PIN step opened',
      currentUser?.id
    );
    if (cleanedPhone.length < 10) return false;
    setTempPhone(cleanedPhone);
    setAuthStep('pin');
    setFailedPinAttempts(0);
    return true;
  };

  const loginStep2 = async (pin: string): Promise<boolean> => {
    if (FEATURE_FLAGS.enableAuthLockout && isPinLocked()) {
      pushAudit('auth.login.locked', 'PIN entry rejected: auth lockout active');
      return false;
    }
    const cleanedPin = normalizePin(pin);
    if (cleanedPin.length < 4 || cleanedPin.length > 12) return false;

    try {
      const { token, refreshToken, user } = await apiLogin(tempPhone, cleanedPin);
      persistAuth(token, refreshToken);
      const mapped = mapDtoToUser(user);
      setCurrentUser(mapped);
      setIsAuthenticated(true);
      setAuthStep('login');
      setCurrentPage('home');
      setTempPhone('');
      setFailedPinAttempts(0);
      setPinLockedUntil(null);
      pushAudit('auth.login.success', 'Login successful', mapped.id);
      setIsSyncingData(true);
      void loadRemoteSnapshot(mapped).finally(() => setIsSyncingData(false));
      return true;
    } catch (e) {
      clearAuthStorage();
      setCurrentUser(null);
      setIsAuthenticated(false);
      setFailedPinAttempts((prev) => {
        const next = prev + 1;
        if (FEATURE_FLAGS.enableAuthLockout && next >= MAX_PIN_ATTEMPTS) {
          setPinLockedUntil(Date.now() + PIN_LOCK_MS);
          pushAudit(
            'auth.login.locked',
            'PIN attempts exceeded: lockout applied'
          );
          return 0;
        }
        return next;
      });
      pushAudit('auth.login.failed', 'Login failed: invalid credentials');
      toastMutationError('Sign in', e);
      return false;
    }
  };

  const register = async (
    name: string,
    phone: string,
    pin: string,
    role: 'customer' | 'merchant' | 'agent'
  ): Promise<boolean> => {
    const cleanedPhone = normalizePhone(phone);
    const cleanedPin = normalizePin(pin);
    if (cleanedPhone.length < 10 || cleanedPin.length < 6 || cleanedPin.length > 12) {
      toast.error(
        'Enter at least 10 digits for your mobile number and a 6–12 digit PIN.'
      );
      return false;
    }

    try {
      const displayName = name.trim();
      const { token, refreshToken, user } = await apiRegister({
        name: displayName,
        phone: cleanedPhone,
        pin: cleanedPin,
        role,
        ...(role === 'merchant' ?
          {
            businessName: `${displayName}'s Shop`,
            location: 'South Africa',
            category: 'Retail',
          }
        : {}),
      });
      persistAuth(token, refreshToken);
      const mapped = mapDtoToUser(user);
      setCurrentUser(mapped);
      setIsAuthenticated(true);
      setAuthStep('login');
      setCurrentPage('home');
      pushAudit('auth.register.success', 'Registration successful', mapped.id);
      setIsSyncingData(true);
      void loadRemoteSnapshot(mapped).finally(() => setIsSyncingData(false));
      return true;
    } catch (e) {
      clearAuthStorage();
      setCurrentUser(null);
      setIsAuthenticated(false);
      pushAudit('auth.register.failed', 'Registration failed');
      toastMutationError('Create account', e);
      return false;
    }
  };

  const updateUserPin = async (
    currentPin: string,
    newPin: string
  ): Promise<boolean> => {
    if (
      !currentUser ||
      normalizePin(newPin).length < 6 ||
      normalizePin(newPin).length > 12
    ) return false;
    try {
      await apiUpdatePin(normalizePin(currentPin), normalizePin(newPin));
      pushAudit('auth.pin.updated', 'PIN updated', currentUser.id);
      return true;
    } catch (e) {
      toastMutationError('Update PIN', e);
      return false;
    }
  };

  const navigate = (page: string) => setCurrentPage(page);

  const setWorkspaceMode = useCallback((mode: WorkspaceMode) => {
    setWorkspaceModeState(mode);
    setCurrentPage((prev) => {
      if (mode === 'wallet' && MERCHANT_PORTAL_PAGE_IDS.has(prev)) {
        return 'home';
      }
      if (mode === 'merchant' && WALLET_ONLY_PAGE_IDS.has(prev)) {
        return 'home';
      }
      return prev;
    });
  }, []);

  const completeOnboarding = () => setHasSeenOnboarding(true);

  const getMyWallet = () => wallets.find((w) => w.userId === currentUser?.id);

  const sendMoney = async (
    toPhone: string,
    amount: MoneyInput,
    description: string
  ): Promise<boolean> => {
    const cleanedPhone = normalizePhone(toPhone);
    const fromWallet = getMyWallet();
    if (
      !isPositiveAmount(amount) ||
      !isWalletUsable(fromWallet) ||
      cleanedPhone === currentUser?.phone
    ) {
      pushAudit('money.send.failed', 'Send money failed validation');
      return false;
    }
    try {
      await apiTransfer(cleanedPhone, amount, description);
      pushAudit('money.send.success', 'Money sent successfully', currentUser?.id);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      pushAudit('money.send.failed', 'Send money failed');
      toastMutationError('Send money', e);
      return false;
    }
  };

  const getMyProducts = () =>
    merchantProfile ?
      products.filter((p) => p.merchantId === merchantProfile.id) :
      [];

  const addStockMovement = useCallback(
    async (movement: Omit<StockMovement, 'id' | 'createdAt'>) => {
      if (!merchantProfile) return;
      try {
        const { movement: created } = await apiCreateStockMovement({
          productId: movement.productId,
          productName: movement.productName,
          type: movement.type,
          quantity: movement.quantity,
          reason: movement.reason,
          costPriceAtTime: movement.costPriceAtTime,
        });
        setStockMovements((prev) => [created, ...prev]);
      } catch (e) {
        toastMutationError('Stock movement', e);
        await refreshAfterMutation();
      }
    },
    [merchantProfile, refreshAfterMutation]
  );

  const addProduct = async (productData: {
    name: string;
    costPrice: MoneyInput;
    price: MoneyInput;
    stock: number;
    category: string;
    barcode?: string;
    supplierName?: string;
    slipReference?: string;
  }): Promise<void> => {
    if (!currentUser || merchantProfile === null) return;
    const costPriceMoney = formatMoney(productData.costPrice);
    const priceMoney = formatMoney(productData.price);
    const intakePayload = {
      supplierName: productData.supplierName,
      slipReference: productData.slipReference,
      lines: [
        {
          name: productData.name,
          quantity: productData.stock,
          costPrice: costPriceMoney,
          sellingPrice: priceMoney,
          category: productData.category,
          barcode: productData.barcode,
        },
      ],
      recordExpense:
        productData.stock > 0 && compareMoney(productData.costPrice, 0) > 0,
    };
    const applyLocalTemp = () => {
      const tempId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `temp_${crypto.randomUUID()}`
          : `temp_${Date.now()}`;
      setProducts((prev) => [
        {
          id: tempId,
          merchantId: merchantProfile.id,
          name: productData.name,
          costPrice: costPriceMoney,
          price: priceMoney,
          stock: productData.stock,
          category: productData.category,
          barcode: productData.barcode,
        },
        ...prev,
      ]);
    };
    const queueableNetworkError = (e: unknown) =>
      (e instanceof ApiError && (e.status === 0 || e.status >= 500)) || e instanceof TypeError;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueStockIntake(intakePayload);
      applyLocalTemp();
      setPendingOutbox(outboxSize());
      toast.message('Offline — new product queued and will sync when online.');
      return;
    }

    try {
      const { products: updated } = await apiStockIntake(intakePayload);
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const p of updated) byId.set(p.id, p);
        return [...byId.values()];
      });
      await refreshAfterMutation();
    } catch (e) {
      if (queueableNetworkError(e)) {
        enqueueStockIntake(intakePayload);
        applyLocalTemp();
        setPendingOutbox(outboxSize());
        toast.message('Network hiccup — new product queued for retry.');
        return;
      }
      toastMutationError('Add product', e);
      await refreshAfterMutation();
    }
  };

  const restockProduct = async (
    productId: string,
    quantity: number,
    options?: {
      costPrice?: MoneyInput;
      supplierName?: string;
      slipReference?: string;
      slipTotal?: MoneyInput;
      notes?: string;
      recordExpense?: boolean;
    },
  ): Promise<boolean> => {
    const product = products.find((p) => p.id === productId);
    if (!product) return false;

    const queueableNetworkError = (e: unknown) =>
      (e instanceof ApiError && (e.status === 0 || e.status >= 500)) || e instanceof TypeError;

    if (quantity < 0) {
      const nextStock = Math.max(0, product.stock + quantity);
      const applyLocal = () => {
        setProducts((prev) =>
          prev.map((p) => (p.id === productId ? { ...p, stock: nextStock } : p)),
        );
      };
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueStockPatch(productId, nextStock);
        applyLocal();
        toast.message('Offline — stock change queued and will sync when online.');
        return true;
      }
      try {
        // Product PATCH writes the matching stock_movement server-side so
        // on-hand and movement net stay aligned (do not double-post here).
        const { product: updated } = await apiUpdateProduct(productId, {
          stock: nextStock,
        });
        setProducts((prev) => prev.map((p) => (p.id === productId ? updated : p)));
        await refreshAfterMutation();
        return true;
      } catch (e) {
        if (queueableNetworkError(e)) {
          enqueueStockPatch(productId, nextStock);
          applyLocal();
          toast.message('Network hiccup — stock change queued for retry.');
          return true;
        }
        toastMutationError('Update stock', e);
        await refreshAfterMutation();
        return false;
      }
    }

    if (quantity === 0) return false;

    const costPrice = options?.costPrice ?? product.costPrice;
    const costPriceMoney = formatMoney(costPrice);
    const intakePayload = {
      supplierName: options?.supplierName,
      slipReference: options?.slipReference,
      slipTotal: options?.slipTotal,
      notes: options?.notes,
      recordExpense: options?.recordExpense ?? true,
      lines: [{ productId, quantity, costPrice: costPriceMoney }],
    };
    const applyLocalIntake = () => {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, stock: p.stock + quantity, costPrice: costPriceMoney }
            : p,
        ),
      );
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueStockIntake(intakePayload);
      applyLocalIntake();
      toast.message('Offline — restock queued and will sync when online.');
      return true;
    }

    try {
      const { products: updated } = await apiStockIntake(intakePayload);
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const p of updated) byId.set(p.id, p);
        return [...byId.values()];
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      if (queueableNetworkError(e)) {
        enqueueStockIntake(intakePayload);
        applyLocalIntake();
        toast.message('Network hiccup — restock queued for retry.');
        return true;
      }
      toastMutationError('Update stock', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const recordStockPurchase = async (input: {
    supplierName?: string;
    slipReference?: string;
    slipTotal: MoneyInput;
    notes?: string;
    lines: {
      productId?: string;
      name?: string;
      quantity: number;
      costPrice: MoneyInput;
      sellingPrice?: MoneyInput;
      category?: string;
      barcode?: string;
    }[];
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    const intakePayload = {
      supplierName: input.supplierName,
      slipReference: input.slipReference,
      slipTotal: input.slipTotal,
      notes: input.notes,
      recordExpense: true,
      lines: input.lines,
    };
    const applyLocalLines = () => {
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const line of input.lines) {
          if (!line.productId) continue;
          const existing = byId.get(line.productId);
          if (!existing) continue;
          byId.set(line.productId, {
            ...existing,
            stock: existing.stock + line.quantity,
            costPrice: formatMoney(line.costPrice),
            ...(line.sellingPrice !== undefined
              ? { price: formatMoney(line.sellingPrice) }
              : {}),
          });
        }
        return [...byId.values()];
      });
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (input.lines.some((line) => !line.productId)) {
        toast.error('New products need internet — add them when online, then retry the slip.');
        return false;
      }
      enqueueStockIntake(intakePayload);
      applyLocalLines();
      toast.message('Offline — purchase slip queued and will sync when online.');
      return true;
    }

    try {
      const { products: updated } = await apiStockIntake(intakePayload);
      setProducts((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        for (const p of updated) byId.set(p.id, p);
        return [...byId.values()];
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      const queueable =
        (e instanceof ApiError && (e.status === 0 || e.status >= 500)) ||
        e instanceof TypeError;
      if (queueable && input.lines.every((line) => line.productId)) {
        enqueueStockIntake(intakePayload);
        applyLocalLines();
        toast.message('Network hiccup — purchase slip queued for retry.');
        return true;
      }
      toastMutationError('Record purchase slip', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const makeSale = async (
    rawItems:
      | {productId: string;quantity: number;price: MoneyInput;}[]
      | {product: Product;quantity: number;}[],
    paymentMethod: 'cash' | 'wallet',
    customerPhone?: string,
    discount?: MoneyInput,
  ): Promise<boolean> => {
    if (!currentUser || merchantProfile === null) {
      pushAudit('sale.create.failed', 'Sale failed: no merchant context');
      return false;
    }
    const items = rawItems.map((item) => {
      if ('product' in item) {
        return {
          productId: item.product.id,
          quantity: item.quantity,
          price: item.product.price,
        };
      }
      return item;
    });
    if (items.length === 0) return false;
    if (items.some((item) => !isPositiveAmount(item.price) || item.quantity <= 0)) {
      pushAudit('sale.create.failed', 'Sale failed: invalid item payload');
      return false;
    }
    let walletCustomerPhone: string | undefined;
    if (paymentMethod === 'wallet') {
      const cleaned = normalizePhone(customerPhone ?? '');
      if (cleaned.length < 10) return false;
      walletCustomerPhone = cleaned;
    }

    const salePayload = {
      items,
      paymentMethod,
      customerPhone: walletCustomerPhone,
      discount,
    };

    /** Decrement on-hand immediately so inventory UI matches the sale. */
    const applyLocalCashInventory = () => {
      if (paymentMethod !== 'cash') return;
      const now = new Date().toISOString();
      const saleId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `local-${Date.now()}`;
      for (const line of items) {
        addPendingStockDelta(line.productId, -line.quantity);
      }
      setProducts((prev) =>
        prev.map((p) => {
          const line = items.find((i) => i.productId === p.id);
          if (!line) return p;
          return { ...p, stock: Math.max(0, p.stock - line.quantity) };
        }),
      );
      const builtItems = items.map((line) => {
        const product = products.find((p) => p.id === line.productId);
        const price = formatMoney(line.price);
        return {
          productId: line.productId,
          name: product?.name ?? 'Item',
          quantity: line.quantity,
          price,
          subtotal: multiplyMoney(price, line.quantity),
          costPrice: product?.costPrice,
        };
      });
      const total = builtItems.reduce(
        (sum, line) => addMoney(sum, line.subtotal),
        '0.00',
      );
      setSales((prev) => [
        {
          id: saleId,
          merchantId: merchantProfile.id,
          items: builtItems,
          total,
          paymentMethod: 'cash',
          createdAt: now,
        },
        ...prev,
      ]);
      setStockMovements((prev) => [
        ...builtItems.map((line) => ({
          id: `${saleId}-${line.productId}`,
          productId: line.productId,
          productName: line.name,
          type: 'out' as const,
          quantity: line.quantity,
          reason: 'sale' as const,
          costPriceAtTime: line.costPrice,
          reference: saleId,
          createdAt: now,
        })),
        ...prev,
      ]);
    };

    const postingDisabledCode = (err: unknown): boolean => {
      if (!(err instanceof ApiError) || err.status !== 503) return false;
      const body = err.body;
      if (!body || typeof body !== 'object') return false;
      return (
        (body as { code?: string }).code === 'FINANCIAL_POSTING_DISABLED' ||
        (body as { code?: string }).code === 'OPERATIONAL_POSTING_KILL_SWITCH'
      );
    };

    // Cash sales are safe to queue offline (they only adjust local stock +
    // ledger). Wallet-paid sales need the live wallet check so we refuse
    // to enqueue them and surface a hard error instead.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (paymentMethod === 'wallet') {
        toast.error('Wallet sales need internet — wait for connectivity.');
        return false;
      }
      applyLocalCashInventory();
      enqueueSale(salePayload);
      pushAudit('sale.create.success', 'Sale queued offline', currentUser.id);
      toast.message('Offline — cash sale queued and will sync when online.');
      return true;
    }
    try {
      const created = await apiCreateSale(salePayload);
      if (created.localOnly) {
        applyLocalCashInventory();
        pushAudit(
          'sale.create.success',
          'Cash sale recorded locally (dev proxy)',
          currentUser.id,
        );
        toast.success('Sale recorded — stock updated on this device');
        return true;
      }
      pushAudit(
        'sale.create.success',
        'Sale recorded on server',
        currentUser.id
      );
      clearPendingStockDeltas(items.map((i) => i.productId));
      await refreshAfterMutation();
      return true;
    } catch (e) {
      if (paymentMethod === 'cash' && postingDisabledCode(e)) {
        applyLocalCashInventory();
        // Keep the sale tracked for reports and sync it when posting resumes.
        enqueueSale(salePayload);
        setPendingOutbox(outboxSize());
        pushAudit(
          'sale.create.success',
          'Cash sale kept locally — server money posting paused',
          currentUser.id,
        );
        toast.message(
          'Server money posting is paused. Sale and stock updated on this device and queued to sync.',
        );
        return true;
      }
      const queueable =
        paymentMethod === 'cash' &&
        !postingDisabledCode(e) &&
        ((e instanceof ApiError &&
          (e.status === 0 || e.status >= 500) &&
          e.status !== 503) ||
          e instanceof TypeError);
      if (queueable) {
        applyLocalCashInventory();
        enqueueSale(salePayload);
        pushAudit('sale.create.success', 'Sale queued after network error', currentUser.id);
        toast.message('Network hiccup — cash sale queued for retry.');
        return true;
      }
      pushAudit('sale.create.failed', 'Sale failed on server');
      toastMutationError('Record sale', e);
      return false;
    }
  };

  const createCashSend = async (input: {
    senderPhone: string;
    senderFirstName: string;
    senderLastName: string;
    senderIdDocument: string;
    senderAddress: string;
    recipientFirstName: string;
    recipientLastName: string;
    recipientPhone: string;
    recipientIdDocument?: string;
    amount: MoneyInput;
    pin: string;
  }): Promise<CashSendVoucher | null> => {
    if (!currentUser) {
      toast.error('Sign in to create a Cash Send.');
      return null;
    }
    const cleanedSender = normalizePhone(input.senderPhone);
    if (cleanedSender.length < 10) {
      toast.error('Enter a valid sender cellphone (10 digits).');
      return null;
    }
    if (
      currentUser.phone &&
      normalizePhone(currentUser.phone) === cleanedSender
    ) {
      toast.error(
        'Enter the customer’s cellphone — not your shop account number.',
      );
      return null;
    }
    const atmPin = normalizeAtmPin(input.pin);
    if (!isCashSendVoucherPinValid(atmPin)) {
      toast.error(cashSendVoucherPinMessage(atmPin) ?? 'Enter a valid 4-digit PIN.');
      return null;
    }
    const cleanedRecipient = normalizePhone(input.recipientPhone);
    if (cleanedRecipient.length < 10) {
      toast.error('Enter a valid beneficiary cellphone (10 digits).');
      return null;
    }
    if (cleanedRecipient === cleanedSender) {
      toast.error('Beneficiary cellphone must differ from the sender’s.');
      return null;
    }
    const senderId = input.senderIdDocument.replace(/\D/g, '');
    const recipientId = (input.recipientIdDocument ?? '').replace(/\D/g, '');
    const senderIdMsg = saIdValidationMessage(senderId);
    if (senderIdMsg) {
      toast.error(`Sender: ${senderIdMsg}`);
      return null;
    }
    const recipientIdMsg =
      recipientId.length > 0 ? saIdValidationMessage(recipientId) : null;
    if (recipientIdMsg) {
      toast.error(`Beneficiary: ${recipientIdMsg}`);
      return null;
    }
    if (!isPositiveAmount(input.amount)) {
      toast.error('Enter a valid amount greater than R0.');
      return null;
    }
    const fromWallet = getMyWallet();
    if (!isWalletUsable(fromWallet)) {
      toast.error('Wallet unavailable — try again after refreshing.');
      return null;
    }
    const total = addMoney(input.amount, '10.00');
    if (compareMoney(fromWallet.balance, total) < 0) {
      toast.error('Insufficient wallet balance (including R10 fee).');
      return null;
    }
    try {
      const { voucher, smsSent } = await apiCreateCashSend({
        senderFirstName: input.senderFirstName.trim(),
        senderLastName: input.senderLastName.trim(),
        senderIdDocument: senderId,
        senderPhone: cleanedSender,
        senderAddress: input.senderAddress.trim(),
        recipientFirstName: input.recipientFirstName.trim(),
        recipientLastName: input.recipientLastName.trim(),
        recipientPhone: cleanedRecipient,
        recipientIdDocument: recipientId || '',
        amount: input.amount,
        atmPin,
      });
      setCashSendVouchers((prev) => [voucher, ...prev]);
      await refreshAfterMutation();
      if (smsSent === false) {
        toast.warning(
          'Cash Send created, but the SMS to the sender could not be sent. Share the voucher and PIN manually.',
        );
      }
      return voucher;
    } catch (e) {
      toastMutationError('Cash Send', e);
      await refreshAfterMutation();
      return null;
    }
  };

  const collectCashSend = async (
    referenceNumber: string,
    pin: string,
    scannedIdDocument: string,
    payoutOtp?: string,
  ): Promise<{
    success: boolean;
    reason?: string;
    voucher?: CashSendVoucher;
  }> => {
    const atm = normalizeAtmPin(pin);
    if (!isCashSendVoucherPinValid(atm)) {
      return {
        success: false,
        reason: cashSendVoucherPinMessage(atm) ?? 'PIN must be exactly 4 digits',
      };
    }
    const idDigits = scannedIdDocument.replace(/\D/g, '');
    const idMsg = saIdValidationMessage(idDigits);
    if (idMsg) {
      return { success: false, reason: idMsg };
    }
    const voucherRef = parseCashSendVoucherReference(referenceNumber);
    if (!voucherRef) {
      return { success: false, reason: 'Enter a valid voucher number (CS…) and PIN.' };
    }
    try {
      const { voucher } = await apiCollectCashSend({
        referenceNumber: voucherRef,
        pin: atm,
        scannedIdDocument: idDigits,
        ...(payoutOtp ? { payoutOtp } : {}),
      });
      await refreshAfterMutation();
      return { success: true, voucher };
    } catch (e) {
      const reason =
        e instanceof ApiError ? e.message : 'Verification failed';
      return { success: false, reason };
    }
  };

  const cancelCashSend = async (voucherId: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      await apiCancelCashSend(voucherId);
      setCashSendVouchers((prev) =>
        prev.map((v) =>
          v.id === voucherId ?
            {
              ...v,
              status: 'cancelled',
              cancelReason: 'Cancelled by sender',
            } :
            v
        )
      );
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Cancel Cash Send', e);
      return false;
    }
  };

  const addExpense = async (
    expense: Omit<Expense, 'id' | 'merchantId' | 'createdAt'>
  ): Promise<boolean> => {
    if (!merchantProfile || !isPositiveAmount(expense.amount)) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueExpense(expense);
      toast.message('Offline — expense queued and will sync when online.');
      return true;
    }
    try {
      const { expense: created } = await apiCreateExpense(expense);
      setExpenses((prev) => [created, ...prev]);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
        enqueueExpense(expense);
        toast.message('Network hiccup — expense queued for retry.');
        return true;
      }
      // TypeError = network unreachable in fetch
      if (e instanceof TypeError) {
        enqueueExpense(expense);
        toast.message('Network unreachable — expense queued for retry.');
        return true;
      }
      toastMutationError('Add expense', e);
      await refreshAfterMutation();
      return false;
    }
  };

  /**
   * Returns the user's merchant profile, lazily creating one on the server when
   * missing. Used by merchant-only mutations so users in merchant mode without
   * an onboarded profile (e.g. legacy or customer-role accounts) don't fail
   * silently when they try to save.
   */
  const ensureMerchantProfile = useCallback(async (): Promise<Merchant | null> => {
    if (merchantProfile) return merchantProfile;
    try {
      const { merchant } = await apiEnsureMerchantProfile();
      setMerchantProfile(merchant);
      return merchant;
    } catch (e) {
      toastMutationError('Set up shop profile', e);
      return null;
    }
  }, [merchantProfile]);

  const addCreditTransaction = async (
    customerId: string,
    type: 'purchase' | 'payment',
    amount: MoneyInput,
    description: string,
    verificationToken?: string,
  ): Promise<boolean> => {
    const mp = await ensureMerchantProfile();
    if (!mp) return false;
    if (!isPositiveAmount(amount)) {
      toast.error('Enter an amount greater than R0.');
      return false;
    }
    try {
      await apiCreateCreditTransaction({
        customerId,
        type,
        amount,
        description,
        ...(verificationToken ? { verificationToken } : {}),
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Credit book', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const requestCreditOtp = async (
    phone: string,
    purpose: 'onboard' | 'purchase',
    customerId?: string,
  ) => {
    const cleaned = normalizePhone(phone);
    if (cleaned.length < 9) {
      throw new Error('Enter a phone number with at least 9 digits.');
    }
    return apiRequestCreditOtp({
      phone: cleaned,
      purpose,
      ...(customerId ? { customerId } : {}),
    });
  };

  const confirmCreditOtp = async (input: {
    phone: string;
    purpose: 'onboard' | 'purchase';
    code: string;
    saIdDocument: string;
    customerId?: string;
  }) => {
    const cleaned = normalizePhone(input.phone);
    const idMsg = saIdValidationMessage(input.saIdDocument);
    if (idMsg) {
      throw new Error(idMsg);
    }
    return apiConfirmCreditOtp({
      phone: cleaned,
      purpose: input.purpose,
      code: input.code,
      saIdDocument: input.saIdDocument.replace(/\D/g, ''),
      ...(input.customerId ? { customerId: input.customerId } : {}),
    });
  };

  const addVoiceNote = (
    note: Omit<VoiceNote, 'id' | 'merchantId' | 'createdAt'>
  ) => {
    if (!merchantProfile) return;
    void (async () => {
      try {
        const { note: created } = await apiCreateVoiceNote({
          title: note.title,
          transcript: note.transcript,
          duration: note.duration,
          category: note.category,
        });
        setVoiceNotes((prev) => [created, ...prev]);
      } catch (e) {
        toastMutationError('Voice note', e);
        await refreshAfterMutation();
      }
    })();
  };

  const deleteVoiceNote = (id: string) => {
    void (async () => {
      try {
        await apiDeleteVoiceNote(id);
        setVoiceNotes((prev) => prev.filter((n) => n.id !== id));
      } catch (e) {
        toastMutationError('Delete voice note', e);
        await refreshAfterMutation();
      }
    })();
  };

  const markAlertRead = (id: string) => {
    setFoodSafetyAlerts((prev) =>
      prev.map((alert) => (alert.id === id ? { ...alert, isRead: true } : alert))
    );
    void (async () => {
      try {
        await apiMarkFoodSafetyAlertRead(id);
      } catch (e) {
        toastMutationError('Mark alert read', e);
        await refreshAfterMutation();
      }
    })();
  };

  const createCreditCustomerRecord = async (
    name: string,
    phone: string,
    creditLimit: MoneyInput,
    saIdDocument: string,
    verificationToken: string,
  ): Promise<boolean> => {
    const trimmedName = name.trim();
    const cleaned = normalizePhone(phone);
    if (!trimmedName) {
      toast.error('Enter the customer name.');
      return false;
    }
    if (cleaned.length < 9) {
      toast.error('Enter a phone number with at least 9 digits.');
      return false;
    }
    if (!isPositiveAmount(creditLimit)) {
      toast.error('Set a credit limit greater than R0.');
      return false;
    }
    const idMsg = saIdValidationMessage(saIdDocument);
    if (idMsg) {
      toast.error(idMsg);
      return false;
    }
    const mp = await ensureMerchantProfile();
    if (!mp) return false;
    try {
      await apiCreateCreditCustomer({
        name: trimmedName,
        phone: cleaned,
        creditLimit,
        saIdDocument: saIdDocument.replace(/\D/g, ''),
        verificationToken,
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Credit customer', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addSupplierRecord = async (input: {
    name: string;
    phone: string;
    category: string;
    deliveryDays?: string[];
  }): Promise<boolean> => {
    try {
      await apiCreateSupplier({
        name: input.name.trim(),
        phone: normalizePhone(input.phone),
        category: input.category.trim(),
        deliveryDays: input.deliveryDays?.length ?
          input.deliveryDays :
          ['Mon', 'Wed', 'Fri'],
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Supplier', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const createSupplierOrderRecord = async (input: {
    supplierId: string;
    items: { name: string; quantity: number; unitCost: MoneyInput }[];
    total: MoneyInput;
    expectedDelivery?: string;
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    try {
      await apiCreateSupplierOrder(input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Supplier order', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const updateSupplierOrderStatusRecord = async (
    orderId: string,
    status: 'pending' | 'confirmed' | 'delivered'
  ): Promise<boolean> => {
    try {
      await apiPatchSupplierOrder(orderId, { status });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Supplier order status', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const upsertSupplierVerificationRecord = async (
    supplierId: string,
    body: {
      cipcRegistered: boolean;
      healthDeptApproved: boolean;
      lastInspectionDate: string;
      certificateExpiry: string;
      verificationStatus:
        | 'verified'
        | 'pending'
        | 'unverified'
        | 'flagged';
      riskLevel: 'low' | 'medium' | 'high';
    }
  ): Promise<boolean> => {
    try {
      await apiPutSupplierVerification(supplierId, body);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Supplier verification', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addStokvelGroupRecord = async (input: {
    name: string;
    members: { name: string; phone: string; contributed: MoneyInput }[];
    targetAmount: MoneyInput;
    currentAmount: MoneyInput;
    frequency: 'weekly' | 'monthly';
    nextPayoutDate: string;
  }): Promise<boolean> => {
    const mp = await ensureMerchantProfile();
    if (!mp) return false;
    try {
      await apiCreateStokvelGroup(input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Stokvel group', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const updateStokvelMembers = async (
    id: string,
    members: { name: string; phone: string; contributed: MoneyInput }[],
  ): Promise<boolean> => {
    try {
      await apiUpdateStokvelMembers(id, members);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Stokvel members', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addStokvelLoan = async (
    stokvelId: string,
    input: {
      lenderName: string;
      lenderPhone: string;
      borrowerName: string;
      borrowerPhone: string;
      amount: MoneyInput;
      interestRatePercent: number;
      fromPool?: boolean;
      notes?: string;
    },
  ): Promise<boolean> => {
    try {
      await apiCreateStokvelLoan(stokvelId, input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Stokvel loan', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const repayStokvelLoan = async (
    stokvelId: string,
    loanId: string,
  ): Promise<boolean> => {
    try {
      await apiRepayStokvelLoan(stokvelId, loanId);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Stokvel loan repayment', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const recordStokvelContribution = async (
    stokvelId: string,
    input: {
      memberPhone: string;
      amount: MoneyInput;
      periodMonth: string;
      notes?: string;
    },
  ): Promise<boolean> => {
    try {
      await apiRecordStokvelContribution(stokvelId, input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Stokvel contribution', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const fileInsuranceClaim = async (
    policyId: string,
    body: {
      type: 'stock' | 'fire' | 'theft';
      description: string;
      claimedAmount: MoneyInput;
    },
  ): Promise<boolean> => {
    try {
      await apiFileInsuranceClaim(policyId, body);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Insurance claim', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addLaybyOrderRecord = async (input: {
    customerName: string;
    customerPhone: string;
    itemName: string;
    totalPrice: MoneyInput;
    amountPaid: MoneyInput;
    installments?: { amount: MoneyInput; date: string }[];
    status?: 'active' | 'completed' | 'cancelled';
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    try {
      await apiCreateLaybyOrder(input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Lay-by order', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const recordLaybyInstallment = async (
    id: string,
    amount: MoneyInput,
  ): Promise<boolean> => {
    try {
      await apiAddLaybyPayment(id, amount);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Layby payment', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addTrackedPriceComparison = async (input: {
    productName: string;
    myPrice: MoneyInput;
    avgAreaPrice: MoneyInput;
    lowestAreaPrice: MoneyInput;
    highestAreaPrice: MoneyInput;
    competitors: number;
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    try {
      await apiCreatePriceComparison(input);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Price comparison', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const subscribeMicroInsurancePlan = async (
    plan: 'basic' | 'comprehensive'
  ): Promise<boolean> => {
    const mp = await ensureMerchantProfile();
    if (!mp) return false;
    const due = () =>
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    try {
      if (plan === 'basic') {
        await apiCreateInsurancePolicy({
          provider: 'EkasiShield Basic',
          type: 'stock',
          coverageAmount: 10000,
          monthlyPremium: 50,
          status: 'active',
          nextPaymentDate: due(),
        });
      } else {
        await apiCreateInsurancePolicy({
          provider: 'EkasiShield Comprehensive',
          type: 'theft',
          coverageAmount: 20000,
          monthlyPremium: 85,
          status: 'pending',
          nextPaymentDate: due(),
        });
      }
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Insurance', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const addTrackedExpiryItem = async (input: {
    productName: string;
    category: string;
    batchNumber: string;
    expiryDate: string;
    quantity: number;
    supplierId: string;
    status?: ExpiryItem['status'];
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    try {
      await apiCreateExpiryItem({
        ...input,
        status: input.status ?? 'safe',
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Expiry tracking', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const publishFoodSafetyNotice = async (input: {
    type: 'recall' | 'expiry' | 'supplier' | 'inspection';
    title: string;
    description: string;
    severity: 'critical' | 'warning' | 'info';
    shopWideOnly?: boolean;
  }): Promise<boolean> => {
    if (!merchantProfile) return false;
    try {
      await apiCreateFoodSafetyAlert({
        type: input.type,
        title: input.title,
        description: input.description,
        severity: input.severity,
        merchantScope: input.shopWideOnly !== false,
      });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Food safety alert', e);
      await refreshAfterMutation();
      return false;
    }
  };

  /** Default APR for new working-capital loans until pricing is per-user. */
  const DEFAULT_LOAN_APR = 0.12;
  const requestWorkingCapitalLoan = async (
    amount: MoneyInput,
    interestRate: number = DEFAULT_LOAN_APR,
  ): Promise<boolean> => {
    if (!isPositiveAmount(amount)) return false;
    if (!Number.isFinite(interestRate) || interestRate < 0) return false;
    try {
      await apiApplyLoan({ amount, interestRate });
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Loan request', e);
      await refreshAfterMutation();
      return false;
    }
  };

  const repayLoan = async (
    loanId: string,
    amount: MoneyInput,
  ): Promise<boolean> => {
    if (!isPositiveAmount(amount)) return false;
    try {
      await apiRepayLoan(loanId, amount);
      await refreshAfterMutation();
      return true;
    } catch (e) {
      toastMutationError('Loan repayment', e);
      await refreshAfterMutation();
      return false;
    }
  };

  return {
    isReady,
    isSyncingData,

    /** Merchant profile when `role === 'merchant'` — used instead of embedded mock merchants. */
    merchantProfile,
    setMerchantProfile,

    users,
    wallets,
    transactions,
    products,
    sales,
    ledger,
    flags,
    loans,
    expenses,
    creditCustomers,
    creditTransactions,
    suppliers,
    supplierOrders,
    stokvelGroups,
    laybyOrders,
    loadSheddingSchedule,
    priceComparisons,
    insurancePolicies,
    voiceNotes,
    supplierVerifications,
    expiryItems,
    foodSafetyAlerts,
    cashSendVouchers,
    stockMovements,
    language,
    isOffline,
    pendingOutbox,
    auditEvents,
    currentUser,
    isAuthenticated,
    authStep,
    tempPhone,
    failedPinAttempts,
    pinLockedUntil,
    currentPage,
    setAuthStep,
    workspaceMode,
    setWorkspaceMode,
    loginStep1,
    loginStep2,
    register,
    logout,
    updateUserPin,
    navigate,
    setLanguage,
    hasSeenOnboarding,
    completeOnboarding,
    getMyWallet,
    sendMoney,
    getMyProducts,
    addProduct,
    restockProduct,
    recordStockPurchase,
    makeSale,
    addExpense,
    addCreditTransaction,
    requestCreditOtp,
    confirmCreditOtp,
    addVoiceNote,
    deleteVoiceNote,
    markAlertRead,
    addStockMovement,
    createCashSend,
    collectCashSend,
    cancelCashSend,
    createCreditCustomerRecord,
    addSupplierRecord,
    createSupplierOrderRecord,
    updateSupplierOrderStatusRecord,
    upsertSupplierVerificationRecord,
    addStokvelGroupRecord,
    updateStokvelMembers,
    addStokvelLoan,
    repayStokvelLoan,
    recordStokvelContribution,
    fileInsuranceClaim,
    recordLaybyInstallment,
    addLaybyOrderRecord,
    addTrackedPriceComparison,
    subscribeMicroInsurancePlan,
    addTrackedExpiryItem,
    publishFoodSafetyNotice,
    requestWorkingCapitalLoan,
    repayLoan,
    voidedSaleIds,
    voidSale,

    reloadRemoteData: refreshAfterMutation,
    ensureMerchantProfile,
  };
}
