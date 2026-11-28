import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ACCENT_OPTIONS,
  applyAppearanceToDocument,
  getSavedAppearance,
  saveAppearance,
  type AppearancePrefs,
} from '../lib/theme';
import { PWAInstallButton } from './PWAInstallButton';
import type { ConfirmModalState, NoticeState, PageKey, UserSession } from '../types';

export interface ShellCounts {
  products: number;
  groups: number;
  units: number;
  payments: number;
  customers: number;
  suppliers: number;
  branches: number;
  saleOrders: number;
  purchaseOrders: number;
  custDebt: number;
  supDebt: number;
  expenses: number;
  expenseCategories: number;
  stockAdjustments: number;
  posCart: number;
  purchaseCart: number;
  accounts: number;
}

interface DrawerNavItem {
  icon: string;
  label: string;
  action: string;
  pageKey?: PageKey;
  badge?: number;
}

interface DrawerNavSection {
  key: string;
  title: string;
  items: DrawerNavItem[];
}

export function isPageAllowedForRole(page: PageKey, role?: string): boolean {
  const r = String(role || 'ADMIN').toUpperCase();
  if (r === 'CASHIER') {
    return ['pos', 'stock_balance', 'settings', 'profile'].includes(page);
  }
  if (r === 'MANAGER' && page === 'branches') {
    return false;
  }
  return true;
}

interface AppShellProps {
  session: UserSession;
  activePage: PageKey;
  isOnline?: boolean;
  syncing?: boolean;
  pendingCount?: number;
  counts: ShellCounts;
  notice: NoticeState | null;
  confirmModal: ConfirmModalState;
  onDismissNotice: () => void;
  onCloseConfirm: () => void;
  onNavigate: (page: PageKey) => void;
  onOpenTodaySales: () => void;
  onSyncNow?: () => void;
  onPullCloud?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  session,
  activePage,
  counts,
  notice,
  confirmModal,
  onDismissNotice,
  onCloseConfirm,
  onNavigate,
  onOpenTodaySales,
  onLogout,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearancePrefs>(getSavedAppearance);
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);
  const savedDrawerScrollTopRef = useRef<number>(0);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
    saveAppearance(appearance);
  }, [appearance]);

  const activeAccent =
    ACCENT_OPTIONS.find((a) => a.key === appearance.accentKey) || ACCENT_OPTIONS[0];
  const isDark = appearance.themeMode === 'dark';

  const closeDrawer = () => {
    if (drawerScrollRef.current) {
      savedDrawerScrollTopRef.current = drawerScrollRef.current.scrollTop;
    }
    setDrawerOpen(false);
  };

  useLayoutEffect(() => {
    if (drawerOpen && drawerScrollRef.current) {
      drawerScrollRef.current.scrollTop = savedDrawerScrollTopRef.current;
    }
  }, [drawerOpen]);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {
      basic: true,
      sales: true,
      purchase: false,
      credit: false,
      expenseCost: false,
      stockCheck: false,
      reports: false,
      settingsGroup: false,
    };
    try {
      const saved = localStorage.getItem('unpos_open_nav_sections');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return { ...defaults, ...parsed };
        }
      }
    } catch {
      // ignore storage errors
    }
    return defaults;
  });

  const role = String(session.role || 'ADMIN').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const isCashier = role === 'CASHIER';

  const basicItems: DrawerNavItem[] = [
    { icon: '📊', label: 'ဒက်ရှ်ဘုတ် (Dashboard)', action: 'page_dashboard', pageKey: 'dashboard' },
    { icon: '🛍️', label: 'ကုန်ပစ္စည်းများ', action: 'page_products', pageKey: 'products', badge: counts.products },
    { icon: '📦', label: 'ကုန်ပစ္စည်း အမျိုးအစား', action: 'page_groups', pageKey: 'groups', badge: counts.groups },
    { icon: '🏷️', label: 'ယူနစ်များ', action: 'page_units', pageKey: 'units', badge: counts.units },
    { icon: '💳', label: 'ငွေပေးချေမှုများ', action: 'page_payments', pageKey: 'payments', badge: counts.payments },
    { icon: '👥', label: 'ဈေးဝယ်သူများ', action: 'page_customers', pageKey: 'customers', badge: counts.customers },
    { icon: '🚚', label: 'ကုန်သွင်းသူများ', action: 'page_suppliers', pageKey: 'suppliers', badge: counts.suppliers },
    ...(isAdmin
      ? [
          {
            icon: '🏬',
            label: 'ဆိုင်ခွဲများ',
            action: 'page_branches',
            pageKey: 'branches' as PageKey,
            badge: counts.branches > 0 ? counts.branches : undefined,
          },
        ]
      : []),
  ];

  const salesItems: DrawerNavItem[] = [
    { icon: '🛒', label: 'အရောင်း (POS)', action: 'page_pos', pageKey: 'pos', badge: counts.posCart > 0 ? counts.posCart : undefined },
    { icon: '🧾', label: 'အရောင်းစာရင်း', action: 'page_sales_list', pageKey: 'sales_list', badge: counts.saleOrders },
    { icon: '📅', label: 'အရောင်းပြက္ခဒိန်', action: 'page_sales_calendar', pageKey: 'sales_calendar' },
  ];

  const purchaseItems: DrawerNavItem[] = [
    { icon: '🛍️', label: 'အဝယ်ဖွင့်မည်', action: 'page_purchase_pos', pageKey: 'purchase_pos', badge: counts.purchaseCart > 0 ? counts.purchaseCart : undefined },
    { icon: '🕒', label: 'အဝယ်စာရင်း', action: 'page_purchase_list', pageKey: 'purchase_list', badge: counts.purchaseOrders },
    { icon: '📊', label: 'လအလိုက်အဝယ်', action: 'page_purchase_monthly', pageKey: 'purchase_monthly' },
  ];

  const creditItems: DrawerNavItem[] = [
    { icon: '👤', label: 'ဈေးဝယ်သူ အကြွေးစာရင်း', action: 'page_customer_debt', pageKey: 'customer_debt', badge: counts.custDebt > 0 ? counts.custDebt : undefined },
    { icon: '🏭', label: 'ကုန်သွင်းသူ အကြွေးစာရင်း', action: 'page_supplier_debt', pageKey: 'supplier_debt', badge: counts.supDebt > 0 ? counts.supDebt : undefined },
  ];

  const expenseCostItems: DrawerNavItem[] = [
    { icon: '📄', label: 'ကုန်ကျစရိတ် များ', action: 'page_expenses', pageKey: 'expenses', badge: counts.expenses },
    { icon: '🗂️', label: 'ကုန်ကျစရိတ် ခေါင်းစဉ်', action: 'page_expense_categories', pageKey: 'expense_categories', badge: counts.expenseCategories },
  ];

  const stockCheckItems: DrawerNavItem[] = [
    { icon: '📦', label: 'ကုန်ပစ္စည်း လက်ကျန်', action: 'page_stock_balance', pageKey: 'stock_balance' },
    { icon: '📥', label: 'ကုန်ပစ္စည်း လက်ကျန် အဝယ်တန်ဖိုး', action: 'page_stock_purchase_value', pageKey: 'stock_purchase_value' },
    { icon: '📤', label: 'ကုန်ပစ္စည်း လက်ကျန် အရောင်းတန်ဖိုး', action: 'page_stock_selling_value', pageKey: 'stock_selling_value' },
    { icon: '📝', label: 'လက်ကျန်ပြုပြင်ခြင်း မှတ်တမ်း', action: 'page_stock_adjustment_history', pageKey: 'stock_adjustment_history', badge: counts.stockAdjustments },
  ];

  const reportItems: DrawerNavItem[] = [
    { icon: '📆', label: 'နေ့စဉ်အရောင်း စာရင်း', action: 'page_sales_list_today', pageKey: 'sales_list' },
    { icon: '🗓️', label: 'အရောင်းပြက္ခဒိန်', action: 'page_sales_calendar', pageKey: 'sales_calendar' },
    { icon: '📈', label: 'လအလိုက်အရောင်းစာရင်း', action: 'page_sales_monthly', pageKey: 'sales_monthly' },
    { icon: '🥧', label: 'ကုန်ပစ္စည်း အလိုက်', action: 'page_sales_by_product', pageKey: 'sales_by_product' },
    { icon: '🧑‍💼', label: 'Customer အလိုက်', action: 'page_sales_by_customer', pageKey: 'sales_by_customer' },
    { icon: '📉', label: 'အမြတ်စာရင်း (Profit/Loss)', action: 'page_profit_loss', pageKey: 'profit_loss' },
    { icon: '📊', label: 'အရောင်းချုပ်', action: 'page_sales_summary', pageKey: 'sales_summary' },
  ];

  const settingsGroupItems: DrawerNavItem[] = isCashier
    ? [
        { icon: '⚙️', label: 'ဆက်တင်များ', action: 'page_settings', pageKey: 'settings' },
        { icon: '👤', label: 'ပရိုဖိုင်', action: 'page_profile', pageKey: 'profile' },
      ]
    : [
        { icon: '👥', label: 'အကောင့်များ', action: 'page_accounts', pageKey: 'accounts', badge: counts.accounts > 0 ? counts.accounts : undefined },
        { icon: '⚙️', label: 'ဆက်တင်များ', action: 'page_settings', pageKey: 'settings' },
        { icon: '👤', label: 'ပရိုဖိုင်', action: 'page_profile', pageKey: 'profile' },
      ];

  const sections: DrawerNavSection[] = isCashier
    ? [
        { key: 'sales', title: 'အရောင်း', items: [salesItems[0]] },
        { key: 'stockCheck', title: 'လက်ကျန်စစ်ဆေးရန်', items: [stockCheckItems[0]] },
        { key: 'settingsGroup', title: 'ပြင်ဆင်ခြင်း', items: settingsGroupItems },
      ]
    : [
        { key: 'basic', title: 'အခြေခံအချက်အလက်', items: basicItems },
        { key: 'sales', title: 'အရောင်း', items: salesItems },
        { key: 'purchase', title: 'အဝယ်ကဏ္ဍ', items: purchaseItems },
        { key: 'credit', title: 'အကြွေးစာရင်း', items: creditItems },
        { key: 'expenseCost', title: 'ကုန်ကျစရိတ်များ', items: expenseCostItems },
        { key: 'stockCheck', title: 'လက်ကျန်စစ်ဆေးရန်များ', items: stockCheckItems },
        { key: 'reports', title: 'အစီရင်ခံစာများ', items: reportItems },
        { key: 'settingsGroup', title: 'ပြင်ဆင်ခြင်း', items: settingsGroupItems },
      ];

  const toggleSection = (key: string) => {
    setOpenSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('unpos_open_nav_sections', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleAction = (it: DrawerNavItem) => {
    closeDrawer();
    if (it.action === 'page_sales_list_today') {
      onOpenTodaySales();
      return;
    }
    if (it.pageKey) {
      onNavigate(it.pageKey);
    }
  };

  const handleBottomPage = (page: PageKey) => {
    closeDrawer();
    onNavigate(page);
  };

  const renderAccordionList = () => (
    <>
      {sections.map((sec) => {
        const isOpen = !!openSections[sec.key];
        return (
          <div key={sec.key} className="border-b border-slate-100 last:border-b-0 py-1.5">
            <button
              type="button"
              onClick={() => toggleSection(sec.key)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-purple-50/70 text-left"
            >
              <span className="font-bold text-sm text-slate-800 flex items-center gap-2">
                <span className="inline-block w-1 h-3.5 rounded bg-indigo-600" />
                <span>{sec.title}</span>
              </span>
              <span className="text-slate-600 text-xs font-bold">{isOpen ? '∧' : '∨'}</span>
            </button>

            {isOpen && (
              <div className="mt-1 pl-3 pr-1 space-y-1">
                {sec.items.map((it) => {
                  const active = it.pageKey && activePage === it.pageKey && it.action !== 'page_sales_list_today';
                  return (
                    <button
                      key={it.action}
                      type="button"
                      onClick={() => handleAction(it)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-50 text-indigo-700 font-bold'
                          : 'text-slate-700 hover:bg-indigo-50 hover:text-indigo-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span>{it.icon}</span>
                        <span className="truncate">{it.label}</span>
                      </span>
                      {it.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 shrink-0 tabular-nums">
                          {it.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </>
  );

  return (
    <div className="min-h-screen w-full bg-slate-100 flex flex-col">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-5 lg:px-6 py-2.5 flex items-center justify-between gap-2.5 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open Menu Drawer"
            className="lg:hidden w-10 h-10 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-800 hover:text-indigo-700 font-bold text-lg flex items-center justify-center shrink-0"
          >
            ☰
          </button>
          <img
            src="/icon.svg"
            alt="UN Mobile POS"
            className="w-8 h-8 rounded-xl shrink-0 shadow-2xs"
          />
          <div className="min-w-0">
            <span className="font-bold text-base sm:text-lg text-indigo-700 truncate block leading-tight">
              UN Mobile Pos
            </span>
            <span className="text-[10px] text-slate-500 hidden sm:block truncate">
              {session.businessName || session.username} ({role})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 justify-end relative">
          <PWAInstallButton />

          <button
            type="button"
            onClick={() => handleBottomPage('pos')}
            className={`hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
              activePage === 'pos'
                ? 'bg-indigo-600 text-white'
                : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
            }`}
          >
            🛒 အရောင်း{counts.posCart > 0 ? ` (${counts.posCart})` : ''}
          </button>

          {/* Theme Color Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((prev) => !prev)}
              aria-label="Theme Color Settings"
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 min-h-[36px]"
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-white/80 shadow-2xs shrink-0"
                style={{ backgroundColor: activeAccent.hex }}
              />
              <span className="hidden sm:inline">{activeAccent.label}</span>
              <span className="sm:hidden">Color</span>
            </button>

            {themeMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setThemeMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-slate-200 shadow-2xl p-3.5 z-40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      🎨 Theme Color ({activeAccent.label})
                    </span>
                    <button
                      type="button"
                      onClick={() => setThemeMenuOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 px-1"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-6 gap-2 pt-0.5">
                    {ACCENT_OPTIONS.map((opt) => {
                      const selected = opt.key === appearance.accentKey;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          title={opt.label}
                          aria-label={`Theme Color ${opt.label}`}
                          onClick={() =>
                            setAppearance((prev) => ({ ...prev, accentKey: opt.key }))
                          }
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold transition-transform ${
                            selected ? 'ring-2 ring-offset-2 ring-slate-400 scale-110' : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: opt.hex }}
                        >
                          {selected ? '✓' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Dark / Light Mode Toggle */}
          <button
            type="button"
            onClick={() =>
              setAppearance((prev) => ({
                ...prev,
                themeMode: prev.themeMode === 'dark' ? 'light' : 'dark',
              }))
            }
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 min-h-[36px]"
          >
            <span className="text-sm leading-none">{isDark ? '☀️' : '🌙'}</span>
            <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex w-full">
        {/* Desktop Persistent Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 xl:w-72 shrink-0 bg-white border-r border-slate-200 sticky top-[61px] h-[calc(100vh-61px)]">
          <div className="flex-1 overflow-y-auto p-2.5 scrollbar-thin">
            {renderAccordionList()}
          </div>
          <div className="p-3 border-t border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={onLogout}
              className="w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
            >
              Logout ထွက်ရန်
            </button>
          </div>
        </aside>

        {/* Right Content Column */}
        <div className="flex-1 min-w-0 flex flex-col">
          <main className="w-full flex-1 px-3 sm:px-5 lg:px-6 pt-4 pb-6">
            {children}
          </main>
        </div>
      </div>

      {/* Floating Top Glass Toast Notification */}
      {notice && (
        <div
          key={notice.id}
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 z-[95] w-[calc(100%-24px)] max-w-md animate-toast-drop"
        >
          {(() => {
            const palette =
              notice.type === 'error'
                ? {
                    bg: 'linear-gradient(135deg, rgba(127, 29, 29, 0.92) 0%, rgba(15, 23, 42, 0.94) 100%)',
                    border: 'rgba(251, 113, 133, 0.45)',
                    accent: '#fb7185',
                    icon: '✕',
                    title: 'Error',
                  }
                : notice.type === 'warning'
                  ? {
                      bg: 'linear-gradient(135deg, rgba(120, 53, 15, 0.92) 0%, rgba(15, 23, 42, 0.94) 100%)',
                      border: 'rgba(251, 191, 36, 0.45)',
                      accent: '#fbbf24',
                      icon: '!',
                      title: 'Warning',
                    }
                  : notice.type === 'info'
                    ? {
                        bg: 'linear-gradient(135deg, rgba(30, 58, 138, 0.92) 0%, rgba(15, 23, 42, 0.94) 100%)',
                        border: 'rgba(96, 165, 250, 0.45)',
                        accent: '#60a5fa',
                        icon: '✓',
                        title: 'Notice',
                      }
                    : {
                        bg: 'linear-gradient(135deg, rgba(6, 78, 59, 0.92) 0%, rgba(15, 23, 42, 0.94) 100%)',
                        border: 'rgba(52, 211, 153, 0.45)',
                        accent: '#34d399',
                        icon: '✓',
                        title: 'Successful',
                      };
            return (
              <div
                className="rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md flex items-start justify-between gap-3"
                style={{
                  background: palette.bg,
                  border: `1px solid ${palette.border}`,
                  color: '#f8fafc',
                }}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="text-base font-extrabold leading-5 shrink-0 mt-0.5"
                    style={{ color: palette.accent }}
                    aria-hidden="true"
                  >
                    {palette.icon}
                  </span>
                  <div className="min-w-0">
                    <div
                      className="text-sm font-bold leading-snug"
                      style={{ color: palette.accent }}
                    >
                      {palette.title}
                    </div>
                    <div className="text-xs sm:text-sm font-medium text-white/95 mt-0.5 break-words leading-snug">
                      {notice.message}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissNotice}
                  aria-label="Close notification"
                  className="text-sm font-bold px-1 py-0.5 rounded-lg opacity-80 hover:opacity-100 shrink-0"
                  style={{ color: palette.accent }}
                >
                  ✕
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/45 flex">
          <aside className="w-80 max-w-[85vw] bg-white h-full shadow-2xl border-r border-slate-200 flex flex-col">
            <div className="px-4 py-4 border-b border-slate-200 bg-purple-50/70 flex items-center justify-between">
              <div className="min-w-0">
                <div className="font-bold text-base text-indigo-700 truncate">UN Mobile Pos</div>
                <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                  {session.businessName || session.username}
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div
              ref={drawerScrollRef}
              onScroll={(e) => {
                savedDrawerScrollTopRef.current = e.currentTarget.scrollTop;
              }}
              className="flex-1 overflow-y-auto p-2 scrollbar-thin"
            >
              {renderAccordionList()}
            </div>

            <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  closeDrawer();
                  onLogout();
                }}
                className="w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
              >
                Logout ထွက်ရန်
              </button>
            </div>
          </aside>
          <div className="flex-1" onClick={closeDrawer} aria-hidden="true" />
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal.open && (
        <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="font-bold text-sm sm:text-base text-slate-900">{confirmModal.title}</h3>
            </div>
            <div className="p-5 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {confirmModal.message}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCloseConfirm}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold min-h-[40px]"
              >
                {confirmModal.cancelLabel || 'မလုပ်တော့ပါ'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  onCloseConfirm();
                  await fn();
                }}
                className={`px-4 py-2 rounded-xl ${
                  confirmModal.destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
                } text-white text-xs font-bold min-h-[40px]`}
              >
                {confirmModal.confirmLabel || 'သေချာပါသည်'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
