import React, { useMemo, useState } from 'react';
import {
  dateKeyFromMs,
  extractOrderItemsSafe,
  fmtMoney,
  formatDateTimeDisplay,
  normalizePaymentLabel,
} from '../lib/format';
import type { ExpenseRecord, OrderRecord, PageKey, Product } from '../types';

type ReportRange = 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'YEAR' | 'CUSTOM';

interface ReportsPagesProps {
  activePage: Extract<
    PageKey,
    | 'sales_summary'
    | 'sales_calendar'
    | 'sales_monthly'
    | 'purchase_monthly'
    | 'sales_by_product'
    | 'sales_by_customer'
    | 'profit_loss'
  >;
  orders: OrderRecord[];
  expenses: ExpenseRecord[];
  products: Product[];
  onSelectOrder: (order: OrderRecord) => void;
  onOpenMonthOrders: (mode: 'sale' | 'purchase', monthKey: string) => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const ReportsPages: React.FC<ReportsPagesProps> = ({
  activePage,
  orders,
  expenses,
  products,
  onSelectOrder,
  onOpenMonthOrders,
}) => {
  const [range, setRange] = useState<ReportRange>('ALL');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [reportSearch, setReportSearch] = useState('');

  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedCalDate, setSelectedCalDate] = useState<string>(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  );
  const [monthlyYear, setMonthlyYear] = useState(now.getFullYear());
  const [drilldown, setDrilldown] = useState<{ title: string; orders: OrderRecord[] } | null>(null);

  const isInRange = (ts: number) => {
    if (range === 'ALL') return true;
    const today = new Date();
    let startMs = 0;
    let endMs = Number.MAX_SAFE_INTEGER;
    if (range === 'TODAY') {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
      startMs = d.getTime();
      endMs = d.getTime() + 86400000 - 1;
    } else if (range === '7D') {
      startMs = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6, 0, 0, 0, 0).getTime();
    } else if (range === 'MONTH') {
      startMs = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0, 0).getTime();
    } else if (range === 'YEAR') {
      startMs = new Date(today.getFullYear(), 0, 1, 0, 0, 0, 0).getTime();
    } else if (range === 'CUSTOM') {
      if (customStart) {
        const [y, m, day] = customStart.split('-').map(Number);
        startMs = new Date(y, (m || 1) - 1, day || 1, 0, 0, 0, 0).getTime();
      }
      if (customEnd) {
        const [y, m, day] = customEnd.split('-').map(Number);
        endMs = new Date(y, (m || 1) - 1, day || 1, 23, 59, 59, 999).getTime();
      }
    }
    return ts >= startMs && ts <= endMs;
  };

  const salesOrders = useMemo(
    () => orders.filter((o) => !o.voucher?.isDeleted && !o.voucher?.isPurchase),
    [orders]
  );
  const purchaseOrders = useMemo(
    () => orders.filter((o) => !o.voucher?.isDeleted && Boolean(o.voucher?.isPurchase)),
    [orders]
  );

  const scopedSales = useMemo(
    () => salesOrders.filter((o) => isInRange(Number(o.voucher?.timestamp || o.createdAt || 0))),
    [salesOrders, range, customStart, customEnd]
  );
  const scopedPurchases = useMemo(
    () => purchaseOrders.filter((o) => isInRange(Number(o.voucher?.timestamp || o.createdAt || 0))),
    [purchaseOrders, range, customStart, customEnd]
  );
  const scopedExpenses = useMemo(
    () => expenses.filter((e) => isInRange(Number(e.createdAt) || 0)),
    [expenses, range, customStart, customEnd]
  );

  const prodCostLookup = useMemo(() => {
    const m = new Map<string, number>();
    products.forEach((p) => {
      m.set(String(p.name || '').trim().toLowerCase(), Number(p.purchasePrice) || 0);
    });
    return m;
  }, [products]);

  const renderRangeBar = () => (
    <div className="px-4 sm:px-6 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center gap-2">
      {(
        [
          ['ALL', 'အားလုံး'],
          ['TODAY', 'ယနေ့'],
          ['7D', '၇ ရက်'],
          ['MONTH', 'ယခုလ'],
          ['YEAR', 'ယခုနှစ်'],
          ['CUSTOM', 'ရက်စွဲရွေး'],
        ] as const
      ).map(([k, lbl]) => (
        <button
          key={k}
          type="button"
          onClick={() => setRange(k)}
          className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
            range === k
              ? 'bg-indigo-600 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          {lbl}
        </button>
      ))}
      {range === 'CUSTOM' && (
        <div className="flex items-center gap-1.5 ml-1">
          <input
            type="date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
          />
          <span className="text-xs text-slate-500">-</span>
          <input
            type="date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
          />
        </div>
      )}
    </div>
  );

  const renderDrilldownModal = () => {
    if (!drilldown) return null;
    const total = drilldown.orders.reduce((s, o) => s + (Number(o.voucher?.totalAmount) || 0), 0);
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
        <div className="bg-white w-full max-w-lg max-h-[88vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div>
              <div className="font-bold text-sm sm:text-base text-slate-900">{drilldown.title}</div>
              <div className="text-xs text-slate-500 tabular-nums">
                ပြေစာ {drilldown.orders.length} စောင် • စုစုပေါင်း:{' '}
                <b className="text-indigo-700">{fmtMoney(total)}</b>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrilldown(null)}
              className="w-8 h-8 rounded-lg hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center"
            >
              ✕
            </button>
          </div>

          <div className="p-4 overflow-y-auto divide-y divide-slate-100 scrollbar-thin">
            {drilldown.orders.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">ပြေစာစာရင်း မရှိပါ</div>
            ) : (
              drilldown.orders.map((o) => {
                const v = o.voucher;
                const rNo = v.receiptNo || o.clientOrderId;
                return (
                  <button
                    key={o.clientOrderId}
                    type="button"
                    onClick={() => {
                      setDrilldown(null);
                      onSelectOrder(o);
                    }}
                    className="w-full text-left py-3 px-2 flex items-center justify-between gap-2 hover:bg-indigo-50/40 rounded-lg"
                  >
                    <div>
                      <div className="font-mono font-bold text-xs text-indigo-700">{rNo}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {v.customerName || 'Not Register'} •{' '}
                        {formatDateTimeDisplay(v.timestamp || o.createdAt)}
                      </div>
                    </div>
                    <div className="font-bold text-xs sm:text-sm text-slate-900 tabular-nums">
                      {fmtMoney(v.totalAmount)}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  };

  // 1. Sales Summary
  if (activePage === 'sales_summary') {
    const totalSales = scopedSales.reduce((s, o) => s + (Number(o.voucher?.totalAmount) || 0), 0);
    const totalPurchases = scopedPurchases.reduce((s, o) => s + (Number(o.voucher?.totalAmount) || 0), 0);
    const totalExpenses = scopedExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalReceivable = scopedSales.reduce((s, o) => s + (Number(o.voucher?.balanceAmount) || 0), 0);
    const totalPayable = scopedPurchases.reduce((s, o) => s + (Number(o.voucher?.balanceAmount) || 0), 0);
    const avgOrder = scopedSales.length > 0 ? Math.round(totalSales / scopedSales.length) : 0;

    const payMap = new Map<string, number>();
    scopedSales.forEach((o) => {
      const pm = normalizePaymentLabel(o.voucher?.paymentMethod || 'Cash') || 'Cash';
      payMap.set(pm, (payMap.get(pm) || 0) + (Number(o.voucher?.totalAmount) || 0));
    });
    const payRows = Array.from(payMap.entries()).sort((a, b) => b[1] - a[1]);

    const dayMap = new Map<string, { label: string; total: number }>();
    scopedSales.forEach((o) => {
      const ts = Number(o.voucher?.timestamp || o.createdAt || 0);
      if (!ts) return;
      const d = new Date(ts);
      const label = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      const sortKey = dateKeyFromMs(ts);
      if (!dayMap.has(sortKey)) dayMap.set(sortKey, { label, total: 0 });
      dayMap.get(sortKey)!.total += Number(o.voucher?.totalAmount) || 0;
    });
    const dailyTrend = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-14)
      .map((x) => x[1]);
    const maxDayTotal = Math.max(1, ...dailyTrend.map((d) => d.total));

    const prodMap = new Map<string, { name: string; qty: number; rev: number }>();
    scopedSales.forEach((o) => {
      extractOrderItemsSafe(o).forEach((it) => {
        const name = String(it.productName || 'Item').trim();
        if (!prodMap.has(name)) prodMap.set(name, { name, qty: 0, rev: 0 });
        const p = prodMap.get(name)!;
        const q = Number(it.quantity) || 0;
        p.qty += q;
        p.rev += Number(it.lineTotal) || q * (Number(it.sellingPrice) || 0);
      });
    });
    const topProducts = Array.from(prodMap.values())
      .sort((a, b) => b.rev - a.rev)
      .slice(0, 10);

    return (
      <div className="space-y-4">
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">အရောင်းချုပ် (Sales Summary)</h2>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              ပြေစာ {scopedSales.length} စောင်
            </span>
          </div>

          {renderRangeBar()}

          <div className="p-4 sm:p-6 grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-100">
              <div className="text-xs font-semibold text-indigo-700">စုစုပေါင်း အရောင်း</div>
              <div className="font-bold text-lg text-indigo-900 mt-1">{fmtMoney(totalSales)}</div>
              <div className="text-[11px] text-indigo-600 mt-0.5">ပျမ်းမျှ: {fmtMoney(avgOrder)} / စောင်</div>
            </div>
            <div className="p-4 rounded-2xl bg-purple-50 border border-purple-100">
              <div className="text-xs font-semibold text-purple-700">စုစုပေါင်း အဝယ်</div>
              <div className="font-bold text-lg text-purple-900 mt-1">{fmtMoney(totalPurchases)}</div>
              <div className="text-[11px] text-purple-600 mt-0.5">{scopedPurchases.length} စောင်</div>
            </div>
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-100">
              <div className="text-xs font-semibold text-rose-700">အသုံးစရိတ် စုစုပေါင်း</div>
              <div className="font-bold text-lg text-rose-800 mt-1">{fmtMoney(totalExpenses)}</div>
              <div className="text-[11px] text-rose-600 mt-0.5">{scopedExpenses.length} ကြိမ်</div>
            </div>
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-100">
              <div className="text-xs font-semibold text-amber-800">အကြွေး (ရရန် / ပေးရန်)</div>
              <div className="font-bold text-sm text-amber-900 mt-1">ရရန်: {fmtMoney(totalReceivable)}</div>
              <div className="text-xs font-bold text-rose-700 mt-0.5">ပေးရန်: {fmtMoney(totalPayable)}</div>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="font-bold text-sm text-slate-900">နေ့စဉ် အရောင်းနှုန်းထား (Daily Sales)</h3>
            {dailyTrend.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">အရောင်းဒေတာ မရှိသေးပါ</div>
            ) : (
              <div className="flex items-end gap-2 h-44 pt-4 border-b border-slate-200 overflow-x-auto">
                {dailyTrend.map((d) => {
                  const hPct = Math.max(8, Math.round((d.total / maxDayTotal) * 100));
                  return (
                    <div
                      key={d.label}
                      className="flex-1 min-w-[34px] flex flex-col items-center gap-1 h-full justify-end"
                    >
                      <div className="text-[9px] font-bold text-slate-500 truncate max-w-full tabular-nums">
                        {(d.total / 1000).toFixed(0)}k
                      </div>
                      <div
                        className="w-full max-w-[28px] bg-indigo-600 rounded-t-lg transition-all"
                        style={{ height: `${hPct}%` }}
                      />
                      <div className="text-[10px] font-semibold text-slate-600 pb-1 tabular-nums">{d.label}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="font-bold text-sm text-slate-900">ငွေပေးချေမှု အမျိုးအစားအလိုက်</h3>
            {payRows.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">အရောင်းဒေတာ မရှိသေးပါ</div>
            ) : (
              <div className="space-y-2.5">
                {payRows.map(([pm, amt]) => {
                  const pct = totalSales > 0 ? Math.round((amt / totalSales) * 100) : 0;
                  return (
                    <div key={pm} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold tabular-nums">
                        <span className="text-slate-700">
                          {pm} ({pct}%)
                        </span>
                        <span className="text-indigo-700 font-bold">{fmtMoney(amt)}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h3 className="font-bold text-sm text-slate-900">အရောင်းရဆုံး Top 10 ကုန်ပစ္စည်းများ</h3>
          {topProducts.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">ကုန်ပစ္စည်း အရောင်းဒေတာ မရှိသေးပါ</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {topProducts.map((p, i) => (
                <div
                  key={p.name}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{p.name}</div>
                      <div className="text-slate-500 tabular-nums">အရေအတွက်: {p.qty.toLocaleString()}</div>
                    </div>
                  </div>
                  <div className="font-bold text-indigo-700 shrink-0 tabular-nums">{fmtMoney(p.rev)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  // 2. Sales Calendar
  if (activePage === 'sales_calendar') {
    const firstWeekday = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === calYear && today.getMonth() === calMonth;

    const dailyMap = new Map<number, { total: number; count: number; orders: OrderRecord[] }>();
    let monthTotal = 0;
    let monthCount = 0;

    salesOrders.forEach((o) => {
      const ts = Number(o.voucher?.timestamp || o.createdAt || 0);
      if (!ts) return;
      const d = new Date(ts);
      if (d.getFullYear() === calYear && d.getMonth() === calMonth) {
        const dayNum = d.getDate();
        if (!dailyMap.has(dayNum)) dailyMap.set(dayNum, { total: 0, count: 0, orders: [] });
        const entry = dailyMap.get(dayNum)!;
        const amt = Number(o.voucher?.totalAmount) || 0;
        entry.total += amt;
        entry.count += 1;
        entry.orders.push(o);
        monthTotal += amt;
        monthCount += 1;
      }
    });

    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);

    const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-`;
    const activeCalDate = selectedCalDate.startsWith(monthPrefix)
      ? selectedCalDate
      : isCurrentMonth
        ? `${monthPrefix}${String(today.getDate()).padStart(2, '0')}`
        : `${monthPrefix}01`;
    const activeDayNum = Number(activeCalDate.slice(8, 10)) || 1;
    const activeDayInfo = dailyMap.get(activeDayNum);
    const activeDayOrders = activeDayInfo?.orders || [];
    const activeDayTotal = activeDayInfo?.total || 0;

    return (
      <div className="space-y-4">
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-base sm:text-lg text-slate-900">
                အရောင်းပြက္ခဒိန် ({MONTH_NAMES[calMonth]} {calYear})
              </h2>
              <div className="text-xs text-slate-500 tabular-nums">
                လစဉ်စုစုပေါင်း: <b className="text-indigo-700">{fmtMoney(monthTotal)}</b> ({monthCount} စောင်)
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const prev = new Date(calYear, calMonth - 1, 1);
                  const py = prev.getFullYear();
                  const pm = prev.getMonth();
                  setCalYear(py);
                  setCalMonth(pm);
                  const t = new Date();
                  if (py === t.getFullYear() && pm === t.getMonth()) {
                    setSelectedCalDate(`${py}-${String(pm + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`);
                  } else {
                    setSelectedCalDate(`${py}-${String(pm + 1).padStart(2, '0')}-01`);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold"
              >
                ‹ ရှေ့လ
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = new Date();
                  const ty = t.getFullYear();
                  const tm = t.getMonth();
                  setCalYear(ty);
                  setCalMonth(tm);
                  setSelectedCalDate(`${ty}-${String(tm + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`);
                }}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold"
              >
                ယနေ့
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = new Date(calYear, calMonth + 1, 1);
                  const ny = next.getFullYear();
                  const nm = next.getMonth();
                  setCalYear(ny);
                  setCalMonth(nm);
                  const t = new Date();
                  if (ny === t.getFullYear() && nm === t.getMonth()) {
                    setSelectedCalDate(`${ny}-${String(nm + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`);
                  } else {
                    setSelectedCalDate(`${ny}-${String(nm + 1).padStart(2, '0')}-01`);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold"
              >
                နောက်လ ›
              </button>
            </div>
          </div>

          <div className="p-3 sm:p-5">
            <div className="grid grid-cols-7 gap-1.5 mb-1.5">
              {DAY_HEADERS.map((dh, idx) => (
                <div
                  key={dh}
                  className={`text-center text-[11px] font-bold py-1.5 rounded-lg ${
                    idx === 0 ? 'text-rose-600 bg-rose-50/60' : 'text-slate-600 bg-slate-50'
                  }`}
                >
                  {dh}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {cells.map((dayNum, idx) => {
                if (!dayNum) {
                  return <div key={`empty_${idx}`} className="min-h-[68px] sm:min-h-[82px] rounded-xl bg-slate-50/40" />;
                }
                const info = dailyMap.get(dayNum);
                const isToday = isCurrentMonth && today.getDate() === dayNum;
                const dateKey = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const isSelected = activeCalDate === dateKey;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => setSelectedCalDate(dateKey)}
                    className={`min-h-[68px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition ${
                      isSelected
                        ? 'border-indigo-600 ring-2 ring-indigo-500/40 bg-indigo-50/80'
                        : isToday
                          ? 'border-indigo-400 bg-indigo-50/40'
                          : info
                            ? 'border-emerald-200 bg-emerald-50/30 hover:bg-emerald-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          isSelected || isToday ? 'text-indigo-700' : 'text-slate-800'
                        }`}
                      >
                        {dayNum}
                      </span>
                      {info && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-600 text-white tabular-nums">
                          {info.count}
                        </span>
                      )}
                    </div>
                    {info ? (
                      <div className="text-[10px] sm:text-xs font-bold text-emerald-700 truncate w-full tabular-nums">
                        {Number(info.total).toLocaleString()}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-300">-</div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Inline Selected Day Sales List */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/80">
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900">
                {activeCalDate} အရောင်းပြေစာများ
              </h3>
              <div className="text-xs text-slate-500 tabular-nums">
                ပြေစာ {activeDayOrders.length} စောင် • စုစုပေါင်း:{' '}
                <b className="text-indigo-700">{fmtMoney(activeDayTotal)}</b>
              </div>
            </div>
          </div>

          <div className="p-3 sm:p-4 divide-y divide-slate-100">
            {activeDayOrders.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {activeCalDate} ရက်နေ့တွင် အရောင်းပြေစာ မရှိပါ
              </div>
            ) : (
              activeDayOrders.map((o) => {
                const v = o.voucher;
                const rNo = v.receiptNo || o.clientOrderId;
                return (
                  <button
                    key={o.clientOrderId}
                    type="button"
                    onClick={() => onSelectOrder(o)}
                    className="w-full text-left py-3 px-2.5 flex items-center justify-between gap-2 hover:bg-indigo-50/50 rounded-xl transition"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-xs text-indigo-700 truncate">{rNo}</div>
                      <div className="text-[11px] text-slate-500 truncate tabular-nums">
                        {v.customerName || 'Not Register'} •{' '}
                        {formatDateTimeDisplay(v.timestamp || o.createdAt)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-xs sm:text-sm text-slate-900 tabular-nums">
                        {fmtMoney(v.totalAmount)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {normalizePaymentLabel(v.paymentMethod || 'Cash') || 'Cash'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>
    );
  }

  // 3. Monthly Sales / Purchase
  if (activePage === 'sales_monthly' || activePage === 'purchase_monthly') {
    const isPurchase = activePage === 'purchase_monthly';
    const source = isPurchase ? purchaseOrders : salesOrders;
    const monthlyData = MONTH_NAMES.map((name, idx) => ({ idx, name, total: 0, count: 0 }));

    source.forEach((o) => {
      const ts = Number(o.voucher?.timestamp || o.createdAt || 0);
      if (!ts) return;
      const d = new Date(ts);
      if (d.getFullYear() === monthlyYear) {
        const m = d.getMonth();
        monthlyData[m].total += Number(o.voucher?.totalAmount) || 0;
        monthlyData[m].count += 1;
      }
    });

    const yearTotal = monthlyData.reduce((s, m) => s + m.total, 0);
    const maxMonth = Math.max(1, ...monthlyData.map((m) => m.total));

    return (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900">
              {isPurchase ? 'လအလိုက်အဝယ်စာရင်း' : 'လအလိုက်အရောင်းစာရင်း'}
            </h2>
            <div className="text-xs text-slate-500 tabular-nums">
              {monthlyYear} ခုနှစ် {isPurchase ? 'စုစုပေါင်းအဝယ်' : 'စုစုပေါင်းအရောင်း'}:{' '}
              <b className={isPurchase ? 'text-purple-700' : 'text-indigo-700'}>{fmtMoney(yearTotal)}</b>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMonthlyYear((y) => y - 1)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold"
            >
              ‹ {monthlyYear - 1}
            </button>
            <span
              className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                isPurchase ? 'bg-purple-50 text-purple-700' : 'bg-indigo-50 text-indigo-700'
              }`}
            >
              {monthlyYear} ခုနှစ်
            </span>
            <button
              type="button"
              onClick={() => setMonthlyYear((y) => y + 1)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold"
            >
              {monthlyYear + 1} ›
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {monthlyData.map((m) => {
            const pct = m.total > 0 ? Math.max(4, Math.round((m.total / maxMonth) * 100)) : 0;
            const mStr = `${monthlyYear}-${String(m.idx + 1).padStart(2, '0')}`;
            return (
              <button
                key={mStr}
                type="button"
                onClick={() => onOpenMonthOrders(isPurchase ? 'purchase' : 'sale', mStr)}
                className={`text-left p-4 rounded-2xl border border-slate-200 ${
                  isPurchase
                    ? 'hover:border-purple-400 hover:bg-purple-50/30'
                    : 'hover:border-indigo-400 hover:bg-indigo-50/30'
                } transition space-y-2`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-slate-800">{m.name}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 tabular-nums">
                    {m.count} စောင်
                  </span>
                </div>
                <div
                  className={`font-bold text-base tabular-nums ${
                    isPurchase ? 'text-purple-700' : 'text-indigo-700'
                  }`}
                >
                  {fmtMoney(m.total)}
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${isPurchase ? 'bg-purple-600' : 'bg-indigo-600'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  // 4. Sales by Product
  if (activePage === 'sales_by_product') {
    const q = reportSearch.trim().toLowerCase();
    const map = new Map<
      string,
      { name: string; qty: number; revenue: number; voucherNos: Set<string>; orders: OrderRecord[] }
    >();
    scopedSales.forEach((o) => {
      extractOrderItemsSafe(o).forEach((it) => {
        const name = String(it.productName || 'Item').trim();
        if (!map.has(name)) {
          map.set(name, { name, qty: 0, revenue: 0, voucherNos: new Set(), orders: [] });
        }
        const g = map.get(name)!;
        const qty = Number(it.quantity) || 0;
        const lineTotal = Number(it.lineTotal) || qty * (Number(it.sellingPrice) || 0);
        g.qty += qty;
        g.revenue += lineTotal;
        const rNo = o.voucher?.receiptNo || o.clientOrderId;
        if (!g.voucherNos.has(rNo)) {
          g.voucherNos.add(rNo);
          g.orders.push(o);
        }
      });
    });

    const rows = Array.from(map.values())
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => b.revenue - a.revenue);
    const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
    const totalQty = rows.reduce((s, r) => s + r.qty, 0);

    return (
      <>
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <h2 className="font-bold text-base sm:text-lg text-slate-900">ကုန်ပစ္စည်း အလိုက် အရောင်း</h2>
              <div className="flex items-center gap-2 flex-wrap tabular-nums">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
                  {totalQty.toLocaleString()} ခု
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700">
                  {fmtMoney(totalRev)}
                </span>
              </div>
            </div>
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="ပစ္စည်းအမည် ရှာရန်..."
              className="w-full sm:w-64 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {renderRangeBar()}

          <div className="p-4 sm:p-6">
            {rows.length === 0 ? (
              <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
                အရောင်းမှတ်တမ်း မရှိသေးပါ။
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {rows.map((r, idx) => (
                  <button
                    key={r.name}
                    type="button"
                    onClick={() => setDrilldown({ title: `Product: ${r.name}`, orders: r.orders })}
                    className="w-full text-left p-3.5 flex items-center justify-between gap-3 hover:bg-indigo-50/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
                        #{idx + 1}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 truncate">{r.name}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          ရောင်းရသည့်အရေအတွက်: <b className="text-slate-800">{r.qty.toLocaleString()}</b> • ပြေစာ{' '}
                          {r.orders.length} စောင်
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-bold text-sm text-indigo-700">{fmtMoney(r.revenue)}</div>
                      <div className="text-[11px] text-slate-400">ပြေစာများ ›</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
        {renderDrilldownModal()}
      </>
    );
  }

  // 5. Sales by Customer
  if (activePage === 'sales_by_customer') {
    const q = reportSearch.trim().toLowerCase();
    const map = new Map<string, { name: string; total: number; debt: number; orders: OrderRecord[] }>();
    scopedSales.forEach((o) => {
      const v = o.voucher;
      const cName = String(v.customerName || 'Not Register').trim() || 'Not Register';
      if (!map.has(cName)) map.set(cName, { name: cName, total: 0, debt: 0, orders: [] });
      const g = map.get(cName)!;
      g.total += Number(v.totalAmount) || 0;
      g.debt += Number(v.balanceAmount) || 0;
      g.orders.push(o);
    });
    const rows = Array.from(map.values())
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => b.total - a.total);
    const totalSales = rows.reduce((s, r) => s + r.total, 0);

    return (
      <>
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <h2 className="font-bold text-base sm:text-lg text-slate-900">Customer အလိုက် အရောင်း</h2>
              <div className="flex items-center gap-2 flex-wrap tabular-nums">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
                  {rows.length} ဦး
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700">
                  {fmtMoney(totalSales)}
                </span>
              </div>
            </div>
            <input
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="ဈေးဝယ်သူအမည် ရှာရန်..."
              className="w-full sm:w-64 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {renderRangeBar()}

          <div className="p-4 sm:p-6">
            {rows.length === 0 ? (
              <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
                Customer အရောင်းမှတ်တမ်း မရှိသေးပါ။
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {rows.map((r) => (
                  <button
                    key={r.name}
                    type="button"
                    onClick={() => setDrilldown({ title: `Customer: ${r.name}`, orders: r.orders })}
                    className="w-full text-left p-3.5 flex items-center justify-between gap-3 hover:bg-indigo-50/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold shrink-0">
                        👤
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 truncate">{r.name}</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          ပြေစာ {r.orders.length} စောင်
                          {r.debt > 0 && (
                            <>
                              {' '}
                              • <span className="text-rose-600 font-bold">အကြွေး: {fmtMoney(r.debt)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-bold text-sm text-indigo-700">{fmtMoney(r.total)}</div>
                      <div className="text-[11px] text-slate-400">ပြေစာများ ›</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
        {renderDrilldownModal()}
      </>
    );
  }

  // 6. Profit & Loss
  const q = reportSearch.trim().toLowerCase();
  let totalSales = 0;
  let totalDiscount = 0;
  let totalCost = 0;
  let totalGrossSalesFromItems = 0;
  const prodProfitMap = new Map<string, { name: string; qty: number; rev: number; cost: number; profit: number }>();

  scopedSales.forEach((o) => {
    const v = o.voucher;
    totalSales += Number(v.totalAmount) || 0;
    totalDiscount += Number(v.discount) || 0;

    extractOrderItemsSafe(o).forEach((it) => {
      const name = String(it.productName || 'Item').trim();
      const qty = Number(it.quantity) || 0;
      const sell = Number(it.sellingPrice) || 0;
      const factor = Math.max(1, Number(it.conversionFactor) || 1);
      let buy = Number(it.purchasePrice) || 0;
      if (buy <= 0) {
        buy = (prodCostLookup.get(name.toLowerCase()) || 0) * factor;
      }
      const rev = Number(it.lineTotal) || qty * sell;
      const cost = qty * buy;
      const profit = rev - cost;

      totalGrossSalesFromItems += rev;
      totalCost += cost;

      if (!prodProfitMap.has(name)) {
        prodProfitMap.set(name, { name, qty: 0, rev: 0, cost: 0, profit: 0 });
      }
      const pr = prodProfitMap.get(name)!;
      pr.qty += qty;
      pr.rev += rev;
      pr.cost += cost;
      pr.profit += profit;
    });
  });

  const totalExpenses = scopedExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const grossProfit =
    (totalGrossSalesFromItems > 0 ? totalGrossSalesFromItems : totalSales) - totalCost - totalDiscount;
  const netProfit = grossProfit - totalExpenses;
  const prodList = Array.from(prodProfitMap.values())
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .sort((a, b) => b.profit - a.profit);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-base sm:text-lg text-slate-900">အမြတ် / အရှုံး စာရင်း (Profit &amp; Loss)</h2>
        <input
          type="text"
          value={reportSearch}
          onChange={(e) => setReportSearch(e.target.value)}
          placeholder="ပစ္စည်း ရှာရန်..."
          className="w-full sm:w-60 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {renderRangeBar()}

      <div className="p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-100">
            <div className="text-[11px] font-semibold text-indigo-700">စုစုပေါင်း အရောင်း</div>
            <div className="font-bold text-base text-indigo-900 mt-1">{fmtMoney(totalSales)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-600">အရင်းတန်ဖိုး (COGS)</div>
            <div className="font-bold text-base text-slate-900 mt-1">{fmtMoney(totalCost)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-100">
            <div className="text-[11px] font-semibold text-emerald-700">အကြမ်းအမြတ် (Gross)</div>
            <div className="font-bold text-base text-emerald-800 mt-1">{fmtMoney(grossProfit)}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100">
            <div className="text-[11px] font-semibold text-rose-700">အသုံးစရိတ် (Expenses)</div>
            <div className="font-bold text-base text-rose-700 mt-1">{fmtMoney(totalExpenses)}</div>
          </div>
          <div
            className={`col-span-2 lg:col-span-1 p-3.5 rounded-xl ${
              netProfit >= 0 ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
            }`}
          >
            <div className="text-[11px] font-semibold opacity-90">အသားတင်အမြတ် (Net Profit)</div>
            <div className="font-bold text-base mt-1">{fmtMoney(netProfit)}</div>
          </div>
        </div>

        <div>
          <h3 className="font-bold text-sm text-slate-800 mb-2.5">ကုန်ပစ္စည်း တစ်ခုချင်းစီ အမြတ်စာရင်း</h3>
          {prodList.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400 rounded-2xl border border-slate-200">
              ကုန်ပစ္စည်း အရောင်းမှတ်တမ်း မရှိသေးပါ။
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {prodList.map((r) => (
                <div key={r.name} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate">{r.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3 tabular-nums">
                      <span>
                        အရေအတွက်: <b>{r.qty.toLocaleString()}</b>
                      </span>
                      <span>• ရောင်းရငွေ: {fmtMoney(r.rev)}</span>
                      <span>• အရင်း: {fmtMoney(r.cost)}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[10px] text-slate-500">အမြတ်</div>
                    <div className={`font-bold text-sm ${r.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {fmtMoney(r.profit)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
