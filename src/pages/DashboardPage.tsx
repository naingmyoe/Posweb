import React from 'react';
import { normalizePaymentLabel } from '../lib/format';
import type { ExpenseRecord, MasterItem, OrderRecord, PageKey, Product, UserSession } from '../types';

interface DashboardPageProps {
  session: UserSession;
  products: Product[];
  orders: OrderRecord[];
  expenses: ExpenseRecord[];
  customers: MasterItem[];
  suppliers: MasterItem[];
  onNavigate: (page: PageKey) => void;
  onOpenOrderReceipt: (order: OrderRecord) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  session,
  products,
  orders,
  expenses,
  customers,
  suppliers,
  onNavigate,
  onOpenOrderReceipt,
}) => {
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';

  const saleOrders = orders.filter((o) => !o.voucher?.isPurchase && !o.voucher?.isDeleted);
  const purchaseOrders = orders.filter((o) => Boolean(o.voucher?.isPurchase) && !o.voucher?.isDeleted);

  const totalSalesRevenue = saleOrders.reduce((sum, o) => sum + (Number(o.voucher?.totalAmount) || 0), 0);
  const totalExpensesAmount = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const totalStockCount = products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);

  // Calculate top-selling products
  const productSalesMap = new Map<string, { name: string; qty: number; revenue: number; unit: string }>();
  for (const o of saleOrders) {
    for (const it of o.items || []) {
      const key = String(it.productId || it.productName || '').trim().toLowerCase();
      if (!key) continue;
      const existing = productSalesMap.get(key) || {
        name: it.productName || 'Unknown Product',
        qty: 0,
        revenue: 0,
        unit: it.unitName || 'Pc',
      };
      existing.qty += Number(it.quantity) || 1;
      existing.revenue += Number(it.lineTotal) || 0;
      productSalesMap.set(key, existing);
    }
  }

  const topSellingProducts = Array.from(productSalesMap.values())
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 8);

  const recentSales = saleOrders.slice(0, 6);

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Top Banner Card */}
      <div className="rounded-3xl bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-800 text-white p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="absolute right-4 -bottom-6 text-white/10 text-9xl font-black select-none pointer-events-none">
          POS
        </div>
        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-xs font-bold text-indigo-100">
            <span>👑 {session.role} Dashboard</span>
            <span>•</span>
            <span>{session.businessType || 'General Store'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            {session.businessName || 'UN Mobile POS'}
          </h1>
          <p className="text-xs sm:text-sm text-indigo-100 max-w-xl">
            မင်္ဂလာပါ၊ <span className="font-bold text-white">{session.username}</span>။ ယနေ့ ဆိုင်၏ အရောင်းအဝယ်၊ ကုန်ပစ္စည်းလက်ကျန်နှင့် စာရင်းအချက်အလက်များကို တစ်နေရာတည်းတွင် ကြည့်ရှုနိုင်ပါသည်။
          </p>
        </div>
      </div>

      {/* Statistics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-1">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">စုစုပေါင်း အရောင်းငွေ</div>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 tabular-nums">
            {totalSalesRevenue.toLocaleString()} <span className="text-xs font-normal text-slate-500">Ks</span>
          </div>
          <div className="text-[11px] text-slate-400">{saleOrders.length} ခုသော ဘောင်ချာများ</div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-1">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">ကုန်ပစ္စည်း မျိုးစုံ</div>
          <div className="text-lg sm:text-2xl font-black text-indigo-600 tabular-nums">
            {products.length} <span className="text-xs font-normal text-slate-500">မျိုး</span>
          </div>
          <div className="text-[11px] text-slate-400">လက်ကျန် စုစုပေါင်း: {totalStockCount.toLocaleString()}</div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-1">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">ကုန်ကျစရိတ် စုစုပေါင်း</div>
          <div className="text-lg sm:text-2xl font-black text-rose-600 tabular-nums">
            {totalExpensesAmount.toLocaleString()} <span className="text-xs font-normal text-slate-500">Ks</span>
          </div>
          <div className="text-[11px] text-slate-400">{expenses.length} ခုသော စရိတ်မှတ်တမ်း</div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-1">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">ဈေးဝယ်သူ & ကုန်သွင်းသူ</div>
          <div className="text-lg sm:text-2xl font-black text-purple-600 tabular-nums">
            {customers.length + suppliers.length} <span className="text-xs font-normal text-slate-500">ဦး</span>
          </div>
          <div className="text-[11px] text-slate-400">Customer {customers.length} · Supplier {suppliers.length}</div>
        </div>
      </div>

      {/* Quick Action Shortcuts */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-3">
        <div className="font-bold text-sm text-slate-900">⚡ အမြန်ဝင်ရောက်ရန် (Quick Actions)</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="p-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center gap-2.5 transition text-left"
          >
            <span className="text-xl">🛒</span>
            <div>
              <div>POS အရောင်း</div>
              <div className="text-[10px] font-normal text-indigo-500">ဘောင်ချာစတင်ရန်</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="p-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs flex items-center gap-2.5 transition text-left"
          >
            <span className="text-xl">🛍️</span>
            <div>
              <div>ကုန်ပစ္စည်းများ</div>
              <div className="text-[10px] font-normal text-emerald-500">ပစ္စည်းအသစ်ထည့်ရန်</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sales_list')}
            className="p-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-xs flex items-center gap-2.5 transition text-left"
          >
            <span className="text-xl">🧾</span>
            <div>
              <div>အရောင်းစာရင်း</div>
              <div className="text-[10px] font-normal text-amber-600">ဘောင်ချာမှတ်တမ်းများ</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sales_summary')}
            className="p-3 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-xs flex items-center gap-2.5 transition text-left"
          >
            <span className="text-xl">📊</span>
            <div>
              <div>အရောင်းချုပ်</div>
              <div className="text-[10px] font-normal text-purple-500">အစီရင်ခံစာများ</div>
            </div>
          </button>
        </div>
      </div>

      {/* Two Columns: Top Selling Products & Recent Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Top-Selling Products */}
        <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm sm:text-base text-slate-900">🔥 အရောင်းရဆုံး ကုန်ပစ္စည်းများ (Top Selling)</h3>
            <button
              type="button"
              onClick={() => onNavigate('sales_by_product')}
              className="text-xs font-bold text-indigo-600 hover:underline"
            >
              အားလုံးကြည့်ရန် ›
            </button>
          </div>
          {topSellingProducts.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">အရောင်းမှတ်တမ်း မရှိသေးပါ။</div>
          ) : (
            <div className="space-y-2">
              {topSellingProducts.map((p, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-xs shrink-0">
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">
                        ရောင်းချပြီး: <b className="text-indigo-600">{p.qty}</b> {p.unit}
                      </div>
                    </div>
                  </div>
                  <div className="font-bold text-emerald-600 tabular-nums shrink-0">
                    {p.revenue.toLocaleString()} Ks
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Sales Vouchers */}
        <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm sm:text-base text-slate-900">🧾 နောက်ဆုံးအရောင်း ဘောင်ချာများ</h3>
            <button
              type="button"
              onClick={() => onNavigate('sales_list')}
              className="text-xs font-bold text-indigo-600 hover:underline"
            >
              အားလုံးကြည့်ရန် ›
            </button>
          </div>
          {recentSales.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">အရောင်းဘောင်ချာ မရှိသေးပါ။</div>
          ) : (
            <div className="space-y-2">
              {recentSales.map((ord) => {
                const v = ord.voucher;
                const dateStr = new Date(v.timestamp || ord.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <button
                    key={ord.clientOrderId}
                    type="button"
                    onClick={() => onOpenOrderReceipt(ord)}
                    className="w-full p-3 rounded-xl bg-slate-50 hover:bg-indigo-50/50 border border-slate-100 hover:border-indigo-200 flex items-center justify-between gap-3 text-left transition text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{v.receiptNo}</span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] text-slate-600">
                          {normalizePaymentLabel(v.paymentMethod)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        Customer: {v.customerName || 'Not Register'} · {dateStr}
                      </div>
                    </div>
                    <div className="font-black text-indigo-600 tabular-nums shrink-0">
                      {(v.totalAmount || 0).toLocaleString()} Ks
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
