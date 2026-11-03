import {
  KPCard,
  KPAvatar,
  PageTransition,
  KPBadge,
  KPButton } from
'../../components/shared/UIComponents';
import {
  Package,
  ShieldAlert,
  BookOpen,
  LogOut,
  ChevronRight,
  Settings,
  HelpCircle,
  Receipt,
  BarChart3,
  FileText,
  Coins,
  Truck,
  Users,
  ShoppingBag,
  ShoppingCart,
  Zap,
  Activity,
  Tags,
  Shield,
  Mic,
  ShieldCheck,
  Wallet,
  Download,
  History,
  Banknote,
  ArrowLeftRight,
  UserCog,
  ClipboardCheck,
  Store,
} from
'lucide-react';
import type {
  User,
  Merchant,
  FoodSafetyAlert,
  Language,
} from '../../types';
import type { WorkspaceMode } from '../../hooks/useAppState';
import { useTranslations } from '../../hooks/useTranslations';
import type { CustomerProductVisibility } from '../../lib/productVisibility';
import { HIDDEN_CUSTOMER_PRODUCTS } from '../../lib/productVisibility';
export const MorePage = ({
  user,
  merchant,
  showMerchantWorkspace,
  canUseMerchantWorkspace,
  workspaceMode,
  setWorkspaceMode,
  agentWithoutMerchantProfile,
  productVisibility = HIDDEN_CUSTOMER_PRODUCTS,
  alerts,
  language = 'en',
  navigate,
  logout,
}: {
  user: User;
  merchant: Merchant;
  showMerchantWorkspace: boolean;
  canUseMerchantWorkspace: boolean;
  workspaceMode: WorkspaceMode;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  agentWithoutMerchantProfile: boolean;
  /** Ops-gated products — disabled entries are omitted from the menu. */
  productVisibility?: CustomerProductVisibility;
  alerts: FoodSafetyAlert[];
  language?: Language;
  navigate: (p: string) => void;
  logout: () => void;
}) => {
  const { t } = useTranslations(language);
  const showFullShopTools = showMerchantWorkspace;
  const unreadCritical = alerts.filter(
    (a) => !a.isRead && a.severity === 'critical'
  ).length;

  return (
    <PageTransition className="min-h-0 h-full bg-slate-50">
      <div className="flex-1 min-h-0 overflow-y-auto px-6 pt-12 pb-28">
      <h2 className="text-xl font-bold text-slate-900 mb-6">More</h2>

      {/* Profile Summary */}
      <KPCard className="mb-8 p-4 flex items-center gap-4">
        <KPAvatar name={user.name} size="lg" />
        <div>
          <h3 className="font-bold text-slate-900">{user.name}</h3>
          <p className="text-sm text-slate-500 mb-1">{merchant.businessName}</p>
          {workspaceMode === 'wallet' ?
            <KPBadge variant="neutral">Wallet view</KPBadge>
          : agentWithoutMerchantProfile ?
            <KPBadge variant="warning">Agent · no shop linked</KPBadge>
          : user.role === 'agent' ?
            <KPBadge variant="success">Verified Agent</KPBadge>
          : user.role === 'merchant' ?
            <KPBadge variant="success">Merchant</KPBadge>
          :
            <KPBadge variant="neutral">Wallet</KPBadge>
          }
        </div>
      </KPCard>

      {canUseMerchantWorkspace ? (
      <KPCard className="mb-8 p-4 border border-slate-200 bg-white">
        <p className="text-xs text-slate-600 mb-3 leading-relaxed">
          {workspaceMode === 'merchant' ?
            'Merchant mode: shop, stock, POS, and business tools.'
          : 'Wallet mode: Community & Services only. Switch to Merchant mode for shop tools.'}
        </p>
        <KPButton
          type="button"
          variant={workspaceMode === 'merchant' ? 'outline' : 'primary'}
          onClick={() =>
            setWorkspaceMode(workspaceMode === 'merchant' ? 'wallet' : 'merchant')
          }>
          {workspaceMode === 'merchant' ?
            'Switch to wallet mode'
          : 'Switch to merchant mode'}
        </KPButton>
      </KPCard>
      ) : null}

      {agentWithoutMerchantProfile && !showMerchantWorkspace ?
        <>
          <h3 className="text-sm font-bold text-slate-500 mb-3 uppercase tracking-wider">
            Agent workspace
          </h3>
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8">
            {productVisibility.cashSend ? (
              <button
                type="button"
                onClick={() => navigate('send')}
                className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <Wallet className="w-4 h-4" />
                  </div>
                  <span className="font-medium text-slate-700">Cash Send</span>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-300" />
              </button>
            ) : null}
            {productVisibility.cashSend ? (
<button
              type="button"
              onClick={() => navigate('commissions')}
              className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">Commissions</span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
) : null}
            <button
              type="button"
              onClick={() => navigate('history')}
              className="w-full flex items-center justify-between p-4 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">Activity & history</span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
          </div>
        </>
      : null}

      {/* Shop Management — merchant mode only */}
      {showFullShopTools && (
        <>
      <h3 className="text-sm font-bold text-slate-500 mb-3 uppercase tracking-wider">
        {t('more.shopManagement')}
      </h3>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8">
        <button
          onClick={() => navigate('shop')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShoppingCart className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Point of Sale (Shop)</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('food-safety')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50 relative">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">
              Food Safety & Compliance
            </span>
          </div>
          <div className="flex items-center gap-2">
            {unreadCritical > 0 &&
            <span className="bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {unreadCritical} New
              </span>
            }
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </div>
        </button>

        {productVisibility.merchantCredit ? (
          <button
            onClick={() => navigate('credit-book')}
            className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
            
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Credit Book (Izikweletu)
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        <button
          onClick={() => navigate('voice-notes')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center">
              <Mic className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Voice Notes</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('supplier-orders')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Supplier Orders</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('inventory')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">
              Inventory & Stock
            </span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          type="button"
          onClick={() => navigate('money-stock-flow')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div className="text-left">
              <span className="font-medium text-slate-700 block">
                Money & stock flow
              </span>
              <span className="text-xs text-slate-500">
                Track and adjust what comes in and goes out
              </span>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('record-purchase-slip')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Record purchase slip</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('expenses')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-red-50 text-red-600 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">
              Expenses & Profit
            </span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('business-health')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Business Health</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('analytics')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">
              Advanced Analytics
            </span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('price-comparison')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Tags className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Smart Pricing</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('reports')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">
              Financial Reports
            </span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>

        <button
          onClick={() => navigate('layby')}
          className="w-full flex items-center justify-between p-4 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Layby Orders</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>
      </div>
        </>
      )}

      {showFullShopTools && !agentWithoutMerchantProfile && productVisibility.cashSend ?
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8">
          <button
            onClick={() => navigate('float-cash')}
            className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Banknote className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Float &amp; payout cash
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
          <button
            onClick={() => navigate('commissions')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <Coins className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Agent Commissions
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        </div>
      : null}

      {/* Community & Services — wallet mode only; ops-disabled products omitted */}
      {!showMerchantWorkspace ? (
        <>
      <h3 className="text-sm font-bold text-slate-500 mb-3 uppercase tracking-wider">
        {t('more.communityServices')}
      </h3>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8 divide-y divide-slate-100">
        {productVisibility.walletTransfer ? (
<button
          onClick={() => navigate('transfer')}
          className="w-full flex items-center justify-between p-4 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Wallet Transfer</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>
) : null}

        {productVisibility.cashSend ? (
          <button
            onClick={() => navigate('send')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">Cash Send</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        {productVisibility.cashSend ? (
          <button
            onClick={() => navigate('receive')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                <Download className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">Collect Cash</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        {productVisibility.utilities ? (
          <button
            onClick={() => navigate('buy')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center">
                <Zap className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Buy airtime / electricity
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        {productVisibility.stokvel ? (
          <button
            onClick={() => navigate('stokvel')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Community Stokvel
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        {productVisibility.insurance ? (
          <button
            onClick={() => navigate('insurance')}
            className="w-full flex items-center justify-between p-4 active:bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Shield className="w-4 h-4" />
              </div>
              <span className="font-medium text-slate-700">
                Micro-Insurance
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-300" />
          </button>
        ) : null}

        <button
          onClick={() => navigate('loadshedding')}
          className="w-full flex items-center justify-between p-4 active:bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">Load Shedding</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>
      </div>
        </>
      ) : null}

      {/* Admin Tools (if admin) */}
      {user.role === 'admin' &&
      <>
          <h3 className="text-sm font-bold text-slate-500 mb-3 uppercase tracking-wider">
            Admin Tools
          </h3>
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8">
            <button
            onClick={() => navigate('admin')}
            className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
            
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">
                  System Dashboard
                </span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
            <button
            onClick={() => navigate('ledger')}
            className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
            
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <BookOpen className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">
                  Immutable Ledger
                </span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
            <button
              type="button"
              onClick={() => navigate('users')}
              className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <UserCog className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">User management</span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
            <button
              type="button"
              onClick={() => navigate('compliance')}
              className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">Compliance flags</span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
            <button
              type="button"
              onClick={() => navigate('claims')}
              className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <Shield className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">Insurance claims</span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
            <button
              type="button"
              onClick={() => navigate('merchant-approvals')}
              className="w-full flex items-center justify-between p-4 active:bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
                  <Store className="w-4 h-4" />
                </div>
                <span className="font-medium text-slate-700">
                  Merchant approvals
                </span>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-300" />
            </button>
          </div>
        </>
      }

      {/* Settings */}
      <h3 className="text-sm font-bold text-slate-500 mb-3 uppercase tracking-wider">
        Settings
      </h3>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden mb-8">
        <button
          onClick={() => navigate('settings')}
          className="w-full flex items-center justify-between p-4 border-b border-slate-100 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">{t('settings.title')}</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>
        <button
          onClick={() => navigate('help')}
          className="w-full flex items-center justify-between p-4 active:bg-slate-50">
          
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
              <HelpCircle className="w-4 h-4" />
            </div>
            <span className="font-medium text-slate-700">{t('settings.help')}</span>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-300" />
        </button>
      </div>

      <button
        onClick={logout}
        className="w-full flex items-center justify-center gap-2 p-4 text-red-600 font-medium bg-red-50 rounded-2xl active:bg-red-100 transition-colors">
        
        <LogOut className="w-5 h-5" />
        {t('more.signOut')}
      </button>
      </div>
    </PageTransition>);

};