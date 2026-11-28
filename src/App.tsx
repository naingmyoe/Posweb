import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AppShell, isPageAllowedForRole } from './components/AppShell';
import { AuthView } from './components/AuthView';
import {
  checkRemoteAccountStatus,
  clearAllLocalData,
  getSavedSession,
} from './lib/api';
import {
  getAllBranches,
  getAllCustomers,
  getAllExpenseCategories,
  getAllExpenses,
  getAllGroups,
  getAllOrdersHistory,
  getAllPayments,
  getAllStockAdjustments,
  getAllSuppliers,
  getAllUnits,
  getCachedProducts,
  pullProductsFromServer,
  runFullSync,
} from './lib/sync';
import { AccountsPage } from './pages/AccountsPage';
import { BranchesPage } from './pages/BranchesPage';
import { DashboardPage } from './pages/DashboardPage';
import { DebtPage } from './pages/DebtPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { MasterCrudPage } from './pages/MasterCrudPage';
import { OrdersListPage } from './pages/OrdersListPage';
import { PosPage } from './pages/PosPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReceiptDetailPage } from './pages/ReceiptDetailPage';
import { ReportsPages } from './pages/ReportsPages';
import { SettingsPage } from './pages/SettingsPage';
import { StockPages } from './pages/StockPages';
import type {
  ConfirmModalState,
  ExpenseCategory,
  ExpenseRecord,
  MasterItem,
  NoticeState,
  OrderRecord,
  PageKey,
  Product,
  StockAdjustment,
  UserSession,
} from './types';

function readInitialPageFromUrl(role?: string): PageKey {
  try {
    const hash = window.location.hash;
    const m = hash.match(/page=([a-z0-9_]+)/i);
    if (m?.[1]) {
      const p = m[1] as PageKey;
      if (isPageAllowedForRole(p, role)) return p;
    }
    const saved = localStorage.getItem('unpos_active_page');
    if (saved && isPageAllowedForRole(saved as PageKey, role)) return saved as PageKey;
  } catch {
    // ignore
  }
  const r = String(role || 'ADMIN').toUpperCase();
  return r === 'CASHIER' ? 'pos' : 'dashboard';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<UserSession | null>(null);
  const [authStatusMsg, setAuthStatusMsg] = useState('');
  const [authJoinCode, setAuthJoinCode] = useState('');

  const [activePage, setActivePage] = useState<PageKey>(readInitialPageFromUrl);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [syncing, setSyncing] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustment[]>([]);
  const [groups, setGroups] = useState<MasterItem[]>([]);
  const [units, setUnits] = useState<MasterItem[]>([]);
  const [payments, setPayments] = useState<MasterItem[]>([]);
  const [customers, setCustomers] = useState<MasterItem[]>([]);
  const [suppliers, setSuppliers] = useState<MasterItem[]>([]);
  const [branches, setBranches] = useState<MasterItem[]>([]);

  const [selectedReceiptOrder, setSelectedReceiptOrder] = useState<OrderRecord | null>(null);
  const [receiptReturnPage, setReceiptReturnPage] = useState<PageKey>('sales_list');
  const [readOnlyBranchVoucher, setReadOnlyBranchVoucher] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null);
  const [initialOrdersMonth, setInitialOrdersMonth] = useState('');
  const [initialOrdersDay, setInitialOrdersDay] = useState('');
  const [posCartCount, setPosCartCount] = useState(0);
  const [purchaseCartCount, setPurchaseCartCount] = useState(0);

  const [notice, setNotice] = useState<NoticeState | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'OK',
    cancelLabel: 'Cancel',
    onConfirm: () => {},
  });

  const showNotice = useCallback((message: string, type: NoticeState['type'] = 'info') => {
    setNotice({ id: Date.now(), type, message });
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 5000);
  }, []);

  const refreshLocalData = useCallback(async () => {
    const [p, o, exp, ec, sa, g, u, pay, c, sp, br] = await Promise.all([
      getCachedProducts(),
      getAllOrdersHistory(),
      getAllExpenses(),
      getAllExpenseCategories(),
      getAllStockAdjustments(),
      getAllGroups(),
      getAllUnits(),
      getAllPayments(),
      getAllCustomers(),
      getAllSuppliers(),
      getAllBranches(),
    ]);
    setProducts(p);
    setOrders(o);
    setExpenses(exp);
    setExpenseCategories(ec);
    setStockAdjustments(sa);
    setGroups(g);
    setUnits(u);
    setPayments(pay);
    setCustomers(c);
    setSuppliers(sp);
    setBranches(br);
  }, []);

  const clearAllLocalState = useCallback(() => {
    setProducts([]);
    setOrders([]);
    setExpenses([]);
    setExpenseCategories([]);
    setStockAdjustments([]);
    setGroups([]);
    setUnits([]);
    setPayments([]);
    setCustomers([]);
    setSuppliers([]);
    setBranches([]);
    setSelectedReceiptOrder(null);
    setEditingOrder(null);
    setPosCartCount(0);
    setPurchaseCartCount(0);
    setInitialOrdersMonth('');
    setInitialOrdersDay('');
  }, []);

  const navigate = useCallback(
    (page: PageKey) => {
      const target = isPageAllowedForRole(page, session?.role) ? page : 'pos';
      setActivePage(target);
      if (target !== 'sales_list' && target !== 'purchase_list') {
        setInitialOrdersMonth('');
        setInitialOrdersDay('');
      }
      if (target !== 'receipt_detail') {
        localStorage.setItem('unpos_active_page', target);
        window.history.replaceState(null, '', `#page=${target}`);
      }
    },
    [session?.role]
  );

  // Hydrate initial session & verify authoritative server role before unlocking UI
  useEffect(() => {
    let mounted = true;
    (async () => {
      const saved = await getSavedSession();
      if (!mounted) return;
      if (saved?.authToken) {
        const st = await checkRemoteAccountStatus(saved);
        if (!mounted) return;
        if (st.ok && st.session) {
          setSession(st.session);
          setActivePage((prev) => (isPageAllowedForRole(prev, st.session!.role) ? prev : readInitialPageFromUrl(st.session!.role)));
          await refreshLocalData();
          if (navigator.onLine) {
            await runFullSync(st.session, { pull: true });
            await refreshLocalData();
          }
        } else if (st.offline) {
          setSession(saved);
          setActivePage((prev) => (isPageAllowedForRole(prev, saved.role) ? prev : readInitialPageFromUrl(saved.role)));
          await refreshLocalData();
        } else {
          await clearAllLocalData();
          clearAllLocalState();
          setAuthStatusMsg(st.message || 'အကောင့် ခေတ္တပိတ်ထားပါသည် / သက်တမ်းကုန်ဆုံးပါသည်');
          setAuthJoinCode(st.session?.joinCode || '');
          setSession(null);
        }
      }
      if (mounted) setBooting(false);
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLocalData, clearAllLocalState]);

  // Network & 15s background sync + authoritative server role re-verification
  useEffect(() => {
    const syncAndVerify = async () => {
      if (!navigator.onLine || !session?.authToken) return;
      const st = await checkRemoteAccountStatus(session);
      if (!st.ok && !st.offline) {
        await clearAllLocalData();
        clearAllLocalState();
        setAuthStatusMsg(st.message || 'အကောင့် ခေတ္တပိတ်ထားပါသည် / သက်တမ်းကုန်ဆုံးပါသည်');
        setAuthJoinCode(st.session?.joinCode || '');
        setSession(null);
        return;
      }
      if (st.offline) {
        return;
      }
      const activeSess = st.session || session;
      if (st.session && st.session.role !== session.role) {
        setSession(st.session);
        setActivePage((prev) => (isPageAllowedForRole(prev, st.session!.role) ? prev : 'pos'));
      }
      await runFullSync(activeSess, { pull: true });
      await refreshLocalData();
    };

    const onOnline = () => {
      setIsOnline(true);
      syncAndVerify();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        syncAndVerify();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    const timer = window.setInterval(() => {
      syncAndVerify();
    }, 15000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVis);
      window.clearInterval(timer);
    };
  }, [session, refreshLocalData, clearAllLocalState]);

  const pendingCount = useMemo(() => {
    return (
      orders.filter((o) => o.syncStatus !== 'synced').length +
      expenses.filter((e) => e.syncStatus !== 'synced').length +
      stockAdjustments.filter((sa) => sa.syncStatus !== 'synced').length +
      groups.filter((g) => g.syncStatus !== 'synced').length +
      units.filter((u) => u.syncStatus !== 'synced').length +
      payments.filter((p) => p.syncStatus !== 'synced').length +
      customers.filter((c) => c.syncStatus !== 'synced').length +
      suppliers.filter((s) => s.syncStatus !== 'synced').length +
      expenseCategories.filter((ec) => ec.syncStatus !== 'synced').length
    );
  }, [orders, expenses, stockAdjustments, groups, units, payments, customers, suppliers, expenseCategories]);

  const shellCounts = useMemo(() => {
    const validOrders = orders.filter((o) => !o.voucher?.isDeleted);
    const saleOrders = validOrders.filter((o) => !o.voucher?.isPurchase);
    const purchaseOrders = validOrders.filter((o) => Boolean(o.voucher?.isPurchase));
    return {
      products: products.length,
      groups: groups.length,
      units: units.length,
      payments: payments.length,
      customers: customers.length,
      suppliers: suppliers.length,
      branches: branches.length,
      saleOrders: saleOrders.length,
      purchaseOrders: purchaseOrders.length,
      custDebt: saleOrders.filter((o) => Number(o.voucher?.balanceAmount || 0) > 0).length,
      supDebt: purchaseOrders.filter((o) => Number(o.voucher?.balanceAmount || 0) > 0).length,
      expenses: expenses.length,
      expenseCategories: expenseCategories.length,
      stockAdjustments: stockAdjustments.length,
      posCart: posCartCount,
      purchaseCart: purchaseCartCount,
      accounts: branches.length,
    };
  }, [
    orders,
    products.length,
    groups.length,
    units.length,
    payments.length,
    customers.length,
    suppliers.length,
    branches.length,
    expenses.length,
    expenseCategories.length,
    stockAdjustments.length,
    posCartCount,
    purchaseCartCount,
  ]);

  const handleSyncNow = async () => {
    if (!session) return;
    setSyncing(true);
    const res = await runFullSync(session, { pull: true });
    await refreshLocalData();
    setSyncing(false);
    if (res.ok) {
      showNotice('Cloud Sync အောင်မြင်ပြီးပါပြီ', 'success');
    } else if (!res.busy) {
      showNotice(res.message || 'Sync မအောင်မြင်ပါ', 'warning');
    }
  };

  const handlePullCloud = async () => {
    if (!session) return;
    setSyncing(true);
    const res = await pullProductsFromServer(session);
    await refreshLocalData();
    setSyncing(false);
    if (res.ok) {
      showNotice(`Server မှ Data များ (${res.count || 0} products) ပြန်ဆွဲပြီးပါပြီ`, 'success');
    } else {
      showNotice(res.message || 'Pull မအောင်မြင်ပါ', 'error');
    }
  };

  const handleLogout = () => {
    setConfirmModal({
      open: true,
      title: 'အကောင့်မှ ထွက်မည်လား?',
      message: 'လက်ရှိ Session နှင့် Local Data များအားလုံးကို ရှင်းလင်းပြီး Login စာမျက်နှာသို့ ပြန်သွားပါမည်။',
      confirmLabel: 'ထွက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        await clearAllLocalData();
        clearAllLocalState();
        setActivePage('pos');
        window.history.replaceState(null, '', window.location.pathname);
        setSession(null);
        setAuthStatusMsg('');
        setAuthJoinCode('');
      },
    });
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center gap-2 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-[#3B1F9F]" />
        <p className="text-xs font-bold">UN Mobile POS ဖွင့်နေပါသည်...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <AuthView
        initialStatusMessage={authStatusMsg}
        initialJoinCode={authJoinCode}
        onAuthenticated={async (newSess) => {
          setSession(newSess);
          setAuthStatusMsg('');
          setAuthJoinCode('');
          navigate(String(newSess.role).toUpperCase() === 'CASHIER' ? 'pos' : 'dashboard');
          await refreshLocalData();
          if (navigator.onLine) {
            await runFullSync(newSess, { pull: true });
            await refreshLocalData();
          }
        }}
      />
    );
  }

  const openReceiptDetail = (order: OrderRecord, returnTo: PageKey, readOnlyBranch = false) => {
    setSelectedReceiptOrder(order);
    setReceiptReturnPage(returnTo);
    setReadOnlyBranchVoucher(readOnlyBranch);
    navigate('receipt_detail');
  };

  const renderPage = () => {
    const safePage: PageKey = isPageAllowedForRole(activePage, session.role)
      ? activePage
      : String(session.role).toUpperCase() === 'CASHIER'
        ? 'pos'
        : 'dashboard';
    switch (safePage) {
      case 'dashboard':
        return (
          <DashboardPage
            session={session}
            products={products}
            orders={orders}
            expenses={expenses}
            customers={customers}
            suppliers={suppliers}
            onNavigate={navigate}
            onOpenOrderReceipt={(o) => openReceiptDetail(o, 'dashboard', false)}
          />
        );
      case 'pos':
        return (
          <PosPage
            key="sale"
            mode="sale"
            session={session}
            products={products}
            groups={groups}
            payments={payments}
            customers={customers}
            suppliers={suppliers}
            editingOrder={editingOrder}
            onClearEditingOrder={() => setEditingOrder(null)}
            onCartCountChange={setPosCartCount}
            onOrderSaved={async () => {
              await refreshLocalData();
            }}
            onProductUpdated={refreshLocalData}
            onNotice={showNotice}
          />
        );
      case 'purchase_pos':
        return (
          <PosPage
            key="purchase"
            mode="purchase"
            session={session}
            products={products}
            groups={groups}
            payments={payments}
            customers={customers}
            suppliers={suppliers}
            editingOrder={editingOrder}
            onClearEditingOrder={() => setEditingOrder(null)}
            onCartCountChange={setPurchaseCartCount}
            onOrderSaved={async () => {
              await refreshLocalData();
            }}
            onProductUpdated={refreshLocalData}
            onNotice={showNotice}
          />
        );
      case 'sales_list':
        return (
          <OrdersListPage
            mode="sale"
            orders={orders}
            customers={customers}
            suppliers={suppliers}
            payments={payments}
            initialMonthFilter={initialOrdersMonth}
            initialDayFilter={initialOrdersDay}
            onSelectOrder={(o) => openReceiptDetail(o, 'sales_list', false)}
          />
        );
      case 'purchase_list':
        return (
          <OrdersListPage
            mode="purchase"
            orders={orders}
            customers={customers}
            suppliers={suppliers}
            payments={payments}
            initialMonthFilter={initialOrdersMonth}
            onSelectOrder={(o) => openReceiptDetail(o, 'purchase_list', false)}
          />
        );
      case 'receipt_detail':
        return selectedReceiptOrder ? (
          <ReceiptDetailPage
            order={selectedReceiptOrder}
            session={session}
            readOnlyBranch={readOnlyBranchVoucher}
            onBack={() => navigate(receiptReturnPage)}
            onEditOrder={(orderToEdit) => {
              setEditingOrder(orderToEdit);
              navigate(orderToEdit.voucher.isPurchase ? 'purchase_pos' : 'pos');
            }}
            onDeleted={refreshLocalData}
            onUpdatedOrder={(updated) => {
              setSelectedReceiptOrder(updated);
              refreshLocalData();
            }}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        ) : (
          <OrdersListPage
            mode="sale"
            orders={orders}
            customers={customers}
            suppliers={suppliers}
            payments={payments}
            onSelectOrder={(o) => openReceiptDetail(o, 'sales_list', false)}
          />
        );
      case 'customer_debt':
        return (
          <DebtPage
            mode="receivable"
            session={session}
            orders={orders}
            onRefresh={refreshLocalData}
            onSelectOrder={(o) => openReceiptDetail(o, 'customer_debt', false)}
            onNotice={showNotice}
          />
        );
      case 'supplier_debt':
        return (
          <DebtPage
            mode="payable"
            session={session}
            orders={orders}
            onRefresh={refreshLocalData}
            onSelectOrder={(o) => openReceiptDetail(o, 'supplier_debt', false)}
            onNotice={showNotice}
          />
        );
      case 'expenses':
        return (
          <ExpensesPage
            mode="expenses"
            session={session}
            expenses={expenses}
            categories={expenseCategories}
            payments={payments}
            onRefresh={refreshLocalData}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        );
      case 'expense_categories':
        return (
          <ExpensesPage
            mode="categories"
            session={session}
            expenses={expenses}
            categories={expenseCategories}
            payments={payments}
            onRefresh={refreshLocalData}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        );
      case 'products':
        return (
          <ProductsPage
            session={session}
            products={products}
            groups={groups}
            units={units}
            onRefresh={refreshLocalData}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        );
      case 'groups':
      case 'units':
      case 'payments':
      case 'customers':
      case 'suppliers':
      case 'branches': {
        if (safePage === 'branches') {
          return (
            <BranchesPage
              session={session}
              onNavigate={navigate}
              onViewBranchVoucher={(o) => openReceiptDetail(o, 'branches', true)}
            />
          );
        }
        const itemsMap = {
          groups,
          units,
          payments,
          customers,
          suppliers,
          branches,
        };
        return (
          <MasterCrudPage
            storeName={safePage}
            session={session}
            items={itemsMap[safePage]}
            products={products}
            onRefresh={refreshLocalData}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        );
      }
      case 'stock_balance':
      case 'stock_purchase_value':
      case 'stock_selling_value':
      case 'stock_adjustment_history':
        return (
          <StockPages
            activePage={safePage}
            session={session}
            products={products}
            adjustments={stockAdjustments}
            onRefresh={refreshLocalData}
            onNotice={showNotice}
          />
        );
      case 'sales_summary':
      case 'sales_calendar':
      case 'sales_monthly':
      case 'purchase_monthly':
      case 'sales_by_product':
      case 'sales_by_customer':
      case 'profit_loss':
        return (
          <ReportsPages
            activePage={safePage}
            orders={orders}
            expenses={expenses}
            products={products}
            onSelectOrder={(o) => openReceiptDetail(o, safePage, false)}
            onOpenMonthOrders={(mode, monthKey) => {
              setInitialOrdersDay('');
              setInitialOrdersMonth(monthKey);
              navigate(mode === 'purchase' ? 'purchase_list' : 'sales_list');
            }}
          />
        );
      case 'accounts':
        return (
          <AccountsPage
            session={session}
            onNotice={showNotice}
            onConfirm={(cfg) => setConfirmModal({ ...cfg, open: true })}
          />
        );
      case 'settings':
        return (
          <SettingsPage
            session={session}
            products={products}
            orders={orders}
            customers={customers}
            suppliers={suppliers}
            expenses={expenses}
            stockAdjustments={stockAdjustments}
            pendingCount={pendingCount}
            onSyncNow={handleSyncNow}
            onPullCloud={handlePullCloud}
            onRefreshData={refreshLocalData}
            onNotice={showNotice}
          />
        );
      case 'profile':
        return (
          <ProfilePage
            session={session}
            onNotice={showNotice}
            onNavigate={navigate}
            onLogout={handleLogout}
          />
        );
      default:
        return null;
    }
  };

  const todayKey = new Date().toISOString().slice(0, 10);

  return (
    <AppShell
      session={session}
      activePage={activePage}
      isOnline={isOnline}
      syncing={syncing}
      pendingCount={pendingCount}
      counts={shellCounts}
      notice={notice}
      confirmModal={confirmModal}
      onDismissNotice={() => setNotice(null)}
      onCloseConfirm={() => setConfirmModal((c) => ({ ...c, open: false }))}
      onNavigate={navigate}
      onOpenTodaySales={() => {
        const d = new Date();
        const localToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
        setInitialOrdersMonth('');
        setInitialOrdersDay(localToday || todayKey);
        navigate('sales_list');
      }}
      onSyncNow={handleSyncNow}
      onPullCloud={handlePullCloud}
      onLogout={handleLogout}
    >
      {renderPage()}
    </AppShell>
  );
}
