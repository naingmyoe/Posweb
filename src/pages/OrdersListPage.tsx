import React, { useEffect, useMemo, useState } from 'react';
import {
  buildUniquePaymentOptions,
  dateKeyFromMs,
  extractOrderItemsSafe,
  fmtMoney,
  formatDateTimeDisplay,
  monthKeyFromMs,
  normalizePaymentLabel,
} from '../lib/format';
import type { MasterItem, OrderRecord } from '../types';

interface OrdersListPageProps {
  mode: 'sale' | 'purchase';
  orders: OrderRecord[];
  customers: MasterItem[];
  suppliers: MasterItem[];
  payments: MasterItem[];
  initialMonthFilter?: string;
  initialDayFilter?: string;
  onSelectOrder: (order: OrderRecord) => void;
}

export const OrdersListPage: React.FC<OrdersListPageProps> = ({
  mode,
  orders,
  customers,
  suppliers,
  payments,
  initialMonthFilter = '',
  initialDayFilter = '',
  onSelectOrder,
}) => {
  const isPurchase = mode === 'purchase';
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState('ALL');
  const [payFilter, setPayFilter] = useState('ALL');
  const [dateMode, setDateMode] = useState<'ALL' | 'DAY' | 'MONTH' | 'YEAR'>(() => {
    if (initialDayFilter) return 'DAY';
    if (initialMonthFilter) return 'MONTH';
    return 'ALL';
  });
  const [dayValue, setDayValue] = useState(() => initialDayFilter || dateKeyFromMs());
  const [monthValue, setMonthValue] = useState(() => initialMonthFilter || monthKeyFromMs());
  const [yearValue, setYearValue] = useState(() => String(new Date().getFullYear()));

  useEffect(() => {
    if (initialDayFilter) {
      setDateMode('DAY');
      setDayValue(initialDayFilter);
    } else if (initialMonthFilter) {
      setDateMode('MONTH');
      setMonthValue(initialMonthFilter);
    }
  }, [initialDayFilter, initialMonthFilter]);

  const scopedOrders = useMemo(
    () => orders.filter((o) => Boolean(o.voucher?.isPurchase) === isPurchase && !o.voucher?.isDeleted),
    [orders, isPurchase]
  );

  const partyOptions = useMemo(() => {
    return Array.from(
      new Set([
        'Not Register',
        ...(isPurchase ? suppliers : customers).map((x) => String(x.name || '').trim()).filter(Boolean),
        ...scopedOrders.map((o) => String(o.voucher?.customerName || '').trim()).filter(Boolean),
      ])
    );
  }, [scopedOrders, customers, suppliers, isPurchase]);

  const paymentOptions = useMemo(() => {
    return buildUniquePaymentOptions(
      [
        ...payments.map((pm) => pm.name),
        ...scopedOrders.map((o) => o.voucher?.paymentMethod),
      ],
      false
    );
  }, [scopedOrders, payments]);

  const yearOptions = useMemo(() => {
    const curY = new Date().getFullYear();
    const set = new Set<string>([String(curY), String(curY - 1), String(curY - 2)]);
    scopedOrders.forEach((o) => {
      const ts = Number(o.voucher?.timestamp || o.createdAt || 0);
      if (ts > 0) set.add(String(new Date(ts).getFullYear()));
    });
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [scopedOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      const v = o.voucher;
      const rNo = String(v.receiptNo || o.clientOrderId || '').toLowerCase();
      const cName = String(v.customerName || 'Not Register').trim();
      const pMethod = normalizePaymentLabel(v.paymentMethod || 'Cash') || 'Cash';
      const ts = Number(v.timestamp || o.createdAt || 0);

      if (q && !rNo.includes(q) && !cName.toLowerCase().includes(q)) return false;
      if (partyFilter !== 'ALL' && cName !== partyFilter) return false;
      if (payFilter !== 'ALL' && pMethod.toLowerCase() !== normalizePaymentLabel(payFilter).toLowerCase()) {
        return false;
      }

      if (ts > 0 && dateMode !== 'ALL') {
        if (dateMode === 'DAY' && dayValue && dateKeyFromMs(ts) !== dayValue) return false;
        if (dateMode === 'MONTH' && monthValue && monthKeyFromMs(ts) !== monthValue) return false;
        if (dateMode === 'YEAR' && yearValue && String(new Date(ts).getFullYear()) !== yearValue) return false;
      }
      return true;
    });
  }, [scopedOrders, search, partyFilter, payFilter, dateMode, dayValue, monthValue, yearValue]);

  const totalAmountSum = useMemo(
    () => filtered.reduce((sum, o) => sum + (Number(o.voucher?.totalAmount) || 0), 0),
    [filtered]
  );

  const hasActiveFilter = partyFilter !== 'ALL' || payFilter !== 'ALL' || dateMode !== 'ALL' || search.trim() !== '';

  const resetFilters = () => {
    setSearch('');
    setPartyFilter('ALL');
    setPayFilter('ALL');
    setDateMode('ALL');
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-bold text-base sm:text-lg text-slate-900">
            {isPurchase ? 'အဝယ်စာရင်း' : 'အရောင်းစာရင်း'}
          </h2>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${
              isPurchase ? 'bg-purple-50 text-purple-700' : 'bg-indigo-50 text-indigo-700'
            }`}
          >
            ပြေစာ {filtered.length} စောင်
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${
              isPurchase ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            စုစုပေါင်း: {fmtMoney(totalAmountSum)}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isPurchase ? 'ပြေစာ / Supplier ရှာရန်...' : 'ပြေစာနံပါတ် ရှာရန်...'}
            className="w-full sm:w-60 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div className="px-4 sm:px-6 py-3 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className={`${isPurchase ? 'text-purple-600' : 'text-indigo-600'} text-sm`}>
            {isPurchase ? '🚚' : '👤'}
          </span>
          <select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
            className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none"
          >
            <option value="ALL">{isPurchase ? 'ကုန်သွင်းသူ အားလုံး' : 'ဈေးဝယ်သူ အားလုံး'}</option>
            {partyOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-emerald-600 text-sm">💳</span>
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value)}
            className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none"
          >
            <option value="ALL">ငွေပေးချေမှု အားလုံး</option>
            {paymentOptions.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs flex-wrap">
          <span className="text-amber-600 text-sm">📅</span>
          <select
            value={dateMode}
            onChange={(e) => setDateMode(e.target.value as 'ALL' | 'DAY' | 'MONTH' | 'YEAR')}
            className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none"
          >
            <option value="ALL">ရက်စွဲ အားလုံး</option>
            <option value="DAY">ရက်အလိုက် (Day)</option>
            <option value="MONTH">လအလိုက် (Month)</option>
            <option value="YEAR">နှစ်အလိုက် (Year)</option>
          </select>

          {dateMode === 'DAY' && (
            <input
              type="date"
              value={dayValue}
              onChange={(e) => setDayValue(e.target.value)}
              className="ml-1 px-2 py-0.5 rounded-lg border border-slate-300 text-xs text-slate-800 bg-slate-50"
            />
          )}
          {dateMode === 'MONTH' && (
            <input
              type="month"
              value={monthValue}
              onChange={(e) => setMonthValue(e.target.value)}
              className="ml-1 px-2 py-0.5 rounded-lg border border-slate-300 text-xs text-slate-800 bg-slate-50"
            />
          )}
          {dateMode === 'YEAR' && (
            <select
              value={yearValue}
              onChange={(e) => setYearValue(e.target.value)}
              className="ml-1 px-2 py-0.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-slate-50"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y} ခုနှစ်
                </option>
              ))}
            </select>
          )}
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={resetFilters}
            className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
          >
            ✕ Reset
          </button>
        )}
      </div>

      <div className="p-4 sm:p-6">
        {filtered.length === 0 ? (
          <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
            {isPurchase ? 'အဝယ်ပြေစာ မရှိသေးပါ။' : 'ရောင်းထားသည့် ပြေစာစာရင်း မရှိသေးပါ။'}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {filtered.map((o) => {
              const v = o.voucher;
              const rNo = v.receiptNo || o.clientOrderId || '-';
              const ts = Number(v.timestamp || o.createdAt || 0);
              const itemsArr = extractOrderItemsSafe(o);
              const itemCount = itemsArr.length > 0 ? itemsArr.length : Number(v.totalItems) || 0;
              const bal = Number(v.balanceAmount) || 0;

              return (
                <button
                  key={o.clientOrderId}
                  type="button"
                  onClick={() => onSelectOrder(o)}
                  className={`w-full text-left p-3.5 flex items-center justify-between gap-3 ${
                    isPurchase ? 'hover:bg-purple-50/40' : 'hover:bg-indigo-50/40'
                  } transition`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-base shrink-0 ${
                        isPurchase ? 'bg-purple-50 text-purple-700' : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {isPurchase ? '📥' : '🧾'}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-mono font-bold text-sm ${
                            isPurchase ? 'text-purple-700' : 'text-indigo-700'
                          }`}
                        >
                          {rNo}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {normalizePaymentLabel(v.paymentMethod || 'Cash') || 'Cash'}
                        </span>
                        {bal > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 tabular-nums">
                            ကျန်: {fmtMoney(bal)}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                        <span>
                          {isPurchase ? '🚚' : '👤'} {v.customerName || 'Not Register'}
                        </span>
                        <span>• 📅 {formatDateTimeDisplay(ts)}</span>
                        <span>• ပစ္စည်း {itemCount} ခု</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-bold text-sm sm:text-base text-slate-900">
                      {fmtMoney(v.totalAmount)}
                    </div>
                    <div
                      className={`text-[11px] font-semibold mt-0.5 ${
                        isPurchase ? 'text-purple-700' : 'text-indigo-600'
                      }`}
                    >
                      အသေးစိတ် ›
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
