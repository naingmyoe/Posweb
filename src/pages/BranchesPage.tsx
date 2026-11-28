import React, { useEffect, useMemo, useState } from 'react';
import { fetchBranchesDataApi } from '../lib/api';
import {
  dateKeyFromMs,
  fmtMoney,
  formatDateTimeDisplay,
  getExpiryStatus,
  isLowStockProduct,
  monthKeyFromMs,
} from '../lib/format';
import type {
  BranchAnalyticsPayload,
  BranchStockAdjustmentRaw,
  BranchVoucherRaw,
  OrderRecord,
  PageKey,
  UserSession,
} from '../types';

type BranchDateMode = 'ALL' | 'TODAY' | '7D' | 'MONTH' | 'DAY' | 'CAL_MONTH' | 'YEAR' | 'CUSTOM';

interface BranchesPageProps {
  session: UserSession;
  onNavigate: (page: PageKey) => void;
  onViewBranchVoucher: (order: OrderRecord) => void;
}

const STOCK_OUT_DEFAULTS = ['အဝယ်ပြန်ပေး', 'ပျက်စီး', 'ပျောက်ဆုံး', 'လက်ဆောင်', 'အခြား'];
const STOCK_IN_DEFAULTS = ['အရောင်းပြန်ပေး', 'လက်ဆောင်', 'အခြား'];

export const BranchesPage: React.FC<BranchesPageProps> = ({
  session,
  onNavigate,
  onViewBranchVoucher,
}) => {
  const [selectedManager, setSelectedManager] = useState('ALL');
  const [dateMode, setDateMode] = useState<BranchDateMode>('ALL');
  const [dayValue, setDayValue] = useState(dateKeyFromMs());
  const [monthValue, setMonthValue] = useState(monthKeyFromMs());
  const [yearValue, setYearValue] = useState(String(new Date().getFullYear()));
  const [customStart, setCustomStart] = useState(dateKeyFromMs());
  const [customEnd, setCustomEnd] = useState(dateKeyFromMs());

  const [tabIdx, setTabIdx] = useState(0);
  const [branchSearch, setBranchSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [expireOnly, setExpireOnly] = useState(false);
  const [adjTypeFilter, setAdjTypeFilter] = useState<'ALL' | 'STOCK_IN' | 'STOCK_OUT'>('ALL');
  const [adjReasonFilter, setAdjReasonFilter] = useState('ALL');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<BranchAnalyticsPayload | null>(null);
  const [stockAdjDetail, setStockAdjDetail] = useState<BranchStockAdjustmentRaw | null>(null);
  const [debtModalParty, setDebtModalParty] = useState<{ name: string; isSupplier: boolean } | null>(null);

  const loadData = async (mgr = selectedManager) => {
    if (session.role !== 'ADMIN') return;
    setLoading(true);
    setError('');
    const res = await fetchBranchesDataApi(session.phoneNo, mgr, session);
    setLoading(false);
    if (res.ok && res.data) {
      setPayload(res.data);
    } else {
      setError(res.data?.message || 'ဆိုင်ခွဲ Data များ ရယူ၍ မရပါ');
    }
  };

  useEffect(() => {
    loadData(selectedManager);
  }, [selectedManager]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

    if (dateMode === 'TODAY') return { start: startOfDay(now), end: Number.MAX_SAFE_INTEGER };
    if (dateMode === '7D') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { start: startOfDay(d), end: Number.MAX_SAFE_INTEGER };
    }
    if (dateMode === 'MONTH') {
      return { start: startOfDay(new Date(now.getFullYear(), now.getMonth(), 1)), end: Number.MAX_SAFE_INTEGER };
    }
    if (dateMode === 'DAY') {
      const base = dayValue ? new Date(`${dayValue}T00:00:00`) : now;
      if (!Number.isNaN(base.getTime())) return { start: startOfDay(base), end: endOfDay(base) };
    }
    if (dateMode === 'CAL_MONTH') {
      const [yStr, mStr] = monthValue.split('-');
      const y = Number(yStr) || now.getFullYear();
      const m = (Number(mStr) || now.getMonth() + 1) - 1;
      return {
        start: new Date(y, m, 1, 0, 0, 0, 0).getTime(),
        end: new Date(y, m + 1, 0, 23, 59, 59, 999).getTime(),
      };
    }
    if (dateMode === 'YEAR') {
      const y = Number(yearValue) || now.getFullYear();
      return {
        start: new Date(y, 0, 1, 0, 0, 0, 0).getTime(),
        end: new Date(y, 11, 31, 23, 59, 59, 999).getTime(),
      };
    }
    if (dateMode === 'CUSTOM') {
      const sTs = customStart ? new Date(`${customStart}T00:00:00`).getTime() : 0;
      const eTs = customEnd ? new Date(`${customEnd}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;
      return { start: Number.isNaN(sTs) ? 0 : sTs, end: Number.isNaN(eTs) ? Number.MAX_SAFE_INTEGER : eTs };
    }
    return { start: 0, end: Number.MAX_SAFE_INTEGER };
  }, [dateMode, dayValue, monthValue, yearValue, customStart, customEnd]);

  const d = useMemo(() => {
    const branches = payload?.branches || [];
    const q = branchSearch.trim().toLowerCase();
    const rawVouchers = payload?.vouchers || [];
    const filteredVouchers = rawVouchers.filter((v) => {
      const ts = Number(v.timestamp) || 0;
      return ts >= dateBounds.start && ts <= dateBounds.end;
    });

    const allSalesInRange = filteredVouchers.filter((v) => !v.isPurchase);
    const allPurchasesInRange = filteredVouchers.filter((v) => Boolean(v.isPurchase));

    const matchVoucherQ = (v: BranchVoucherRaw) =>
      !q ||
      String(v.receiptNo || '').toLowerCase().includes(q) ||
      String(v.customerName || '').toLowerCase().includes(q) ||
      String(v.cashierName || '').toLowerCase().includes(q) ||
      String(v.branchName || '').toLowerCase().includes(q);

    const salesVouchers = allSalesInRange.filter(matchVoucherQ);
    const purchaseVouchers = allPurchasesInRange.filter(matchVoucherQ);

    const allExpensesInRange = (payload?.expenses || []).filter((e) => {
      const ts = Number(e.timestamp) || 0;
      return ts >= dateBounds.start && ts <= dateBounds.end;
    });
    const filteredExpenses = allExpensesInRange.filter(
      (e) =>
        !q ||
        String(e.categoryName || '').toLowerCase().includes(q) ||
        String(e.description || '').toLowerCase().includes(q) ||
        String(e.branchName || '').toLowerCase().includes(q)
    );

    const allProductsAll = payload?.products || [];
    const filteredProducts = allProductsAll.filter((p) => {
      const matchQ =
        !q ||
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.groupName || '').toLowerCase().includes(q) ||
        String(p.barcode || '').toLowerCase().includes(q) ||
        String(p.branchName || '').toLowerCase().includes(q);
      const matchLow = !lowStockOnly || isLowStockProduct(p);
      const expSt = getExpiryStatus(p);
      const matchExp = !expireOnly || expSt.status === 'expired' || expSt.status === 'soon';
      return matchQ && matchLow && matchExp;
    });

    const filteredCustomers = (payload?.customers || []).filter(
      (c) =>
        !q ||
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q) ||
        String(c.branchName || '').toLowerCase().includes(q)
    );
    const filteredSuppliers = (payload?.suppliers || []).filter(
      (s) =>
        !q ||
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q) ||
        String(s.branchName || '').toLowerCase().includes(q)
    );
    const filteredPayments = (payload?.payments || []).filter(
      (pm) =>
        !q ||
        String(pm.method || '').toLowerCase().includes(q) ||
        String(pm.branchName || '').toLowerCase().includes(q)
    );
    const filteredCashiers = (payload?.cashiers || []).filter(
      (c) =>
        !q ||
        String(c.username || '').toLowerCase().includes(q) ||
        String(c.phoneNo || '').toLowerCase().includes(q) ||
        String(c.branchName || '').toLowerCase().includes(q)
    );

    const totalSalesAmount = allSalesInRange.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0);
    const totalPurchaseAmount = allPurchasesInRange.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0);
    const totalExpenseAmount = allExpensesInRange.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const totalCogs = allSalesInRange.reduce(
      (s, v) =>
        s +
        (v.items || []).reduce(
          (cs, it) => cs + (Number(it.purchasePrice) || 0) * (Number(it.quantity) || 0),
          0
        ),
      0
    );
    const netProfit = totalSalesAmount - totalCogs - totalExpenseAmount;
    const totalStockQty = allProductsAll.reduce((s, p) => s + (Number(p.quantity) || 0), 0);
    const totalStockPurchaseValue = allProductsAll.reduce(
      (s, p) => s + (Number(p.quantity) || 0) * (Number(p.purchasePrice) || 0),
      0
    );
    const totalStockSellingValue = allProductsAll.reduce(
      (s, p) => s + (Number(p.quantity) || 0) * (Number(p.sellingPrice) || 0),
      0
    );
    const totalReceivable = rawVouchers
      .filter((v) => !v.isPurchase && (Number(v.balanceAmount) || 0) > 0)
      .reduce((s, v) => s + (Number(v.balanceAmount) || 0), 0);
    const totalPayable = rawVouchers
      .filter((v) => Boolean(v.isPurchase) && (Number(v.balanceAmount) || 0) > 0)
      .reduce((s, v) => s + (Number(v.balanceAmount) || 0), 0);

    const buildDebtGrouped = (isPurch: boolean) => {
      const map: Record<
        string,
        { name: string; totalBalance: number; vouchers: BranchVoucherRaw[]; branchNames: Set<string> }
      > = {};
      rawVouchers
        .filter(
          (v) =>
            Boolean(v.isPurchase) === isPurch &&
            v.isCompleted !== false &&
            (Number(v.balanceAmount) || 0) > 0 &&
            String(v.customerName || '').trim()
        )
        .forEach((v) => {
          const displayName = String(v.customerName).trim();
          const key = displayName.toLowerCase();
          if (!map[key]) {
            map[key] = { name: displayName, totalBalance: 0, vouchers: [], branchNames: new Set() };
          }
          map[key].totalBalance += Number(v.balanceAmount) || 0;
          map[key].vouchers.push(v);
          if (v.branchName) map[key].branchNames.add(v.branchName);
        });
      return Object.values(map)
        .filter(
          (g) =>
            !q ||
            g.name.toLowerCase().includes(q) ||
            Array.from(g.branchNames).some((bn) => bn.toLowerCase().includes(q)) ||
            g.vouchers.some((v) => String(v.receiptNo || '').toLowerCase().includes(q))
        )
        .map((g) => ({
          ...g,
          branchList: Array.from(g.branchNames),
          vouchers: g.vouchers.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)),
        }))
        .sort((a, b) => b.totalBalance - a.totalBalance);
    };

    const customerDebtGrouped = buildDebtGrouped(false);
    const supplierDebtGrouped = buildDebtGrouped(true);

    const allStockAdjInRange = (payload?.stockAdjustments || []).filter((sa) => {
      const ts = Number(sa.timestamp) || 0;
      return ts >= dateBounds.start && ts <= dateBounds.end;
    });
    const baseReasons =
      adjTypeFilter === 'STOCK_IN'
        ? STOCK_IN_DEFAULTS
        : adjTypeFilter === 'STOCK_OUT'
          ? STOCK_OUT_DEFAULTS
          : Array.from(new Set([...STOCK_OUT_DEFAULTS, ...STOCK_IN_DEFAULTS]));
    const dataReasons = allStockAdjInRange
      .filter((sa) => adjTypeFilter === 'ALL' || sa.adjustmentType === adjTypeFilter)
      .map((sa) => String(sa.reasonTitle || '').trim())
      .filter(Boolean);
    const stockAdjReasonOptions = ['ALL', ...Array.from(new Set([...baseReasons, ...dataReasons]))];
    const effectiveReason = stockAdjReasonOptions.includes(adjReasonFilter) ? adjReasonFilter : 'ALL';

    const filteredStockAdjustments = allStockAdjInRange
      .filter((sa) => {
        const matchType = adjTypeFilter === 'ALL' || sa.adjustmentType === adjTypeFilter;
        const matchReason = effectiveReason === 'ALL' || sa.reasonTitle === effectiveReason;
        const matchQ =
          !q ||
          String(sa.productName || '').toLowerCase().includes(q) ||
          String(sa.reasonTitle || '').toLowerCase().includes(q) ||
          String(sa.description || '').toLowerCase().includes(q) ||
          String(sa.adjustedBy || '').toLowerCase().includes(q) ||
          String(sa.branchName || '').toLowerCase().includes(q);
        return matchType && matchReason && matchQ;
      })
      .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

    return {
      branches,
      allSalesInRange,
      allPurchasesInRange,
      salesVouchers,
      purchaseVouchers,
      allExpensesInRange,
      filteredExpenses,
      allProductsAll,
      filteredProducts,
      filteredCustomers,
      filteredSuppliers,
      filteredPayments,
      filteredCashiers,
      totalSalesAmount,
      totalPurchaseAmount,
      totalExpenseAmount,
      netProfit,
      totalStockQty,
      totalStockPurchaseValue,
      totalStockSellingValue,
      totalReceivable,
      totalPayable,
      customerDebtGrouped,
      supplierDebtGrouped,
      allStockAdjInRange,
      filteredStockAdjustments,
      stockAdjReasonOptions,
      effectiveReason,
    };
  }, [payload, branchSearch, dateBounds, lowStockOnly, expireOnly, adjTypeFilter, adjReasonFilter]);

  if (String(session.role || '').toUpperCase() !== 'ADMIN') {
    return (
      <div className="max-w-lg mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
        <div className="text-3xl">🏬</div>
        <h2 className="font-bold text-base text-slate-900">ဆိုင်ခွဲများ (Branches)</h2>
        <p className="text-xs text-slate-500">
          Main Admin အကောင့်ဖြင့်သာ ဆိုင်ခွဲစာရင်းအားလုံးကို ကြည့်ရှုနိုင်ပါသည်။ ဝန်ထမ်း/Manager ချိတ်ဆက်ရန်
          Accounts စာမျက်နှာကို အသုံးပြုပါ။
        </p>
        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          Accounts သို့ သွားမည်
        </button>
      </div>
    );
  }

  const convertToOrderRecord = (v: BranchVoucherRaw): OrderRecord => ({
    clientOrderId: v.receiptNo,
    syncStatus: 'synced',
    createdAt: v.timestamp,
    branchName: v.branchName,
    branchPhone: v.branchPhone,
    voucher: {
      receiptNo: v.receiptNo,
      timestamp: v.timestamp,
      cashierName: v.cashierName,
      totalAmount: v.totalAmount,
      totalItems: v.totalItems,
      customerName: v.customerName,
      paymentMethod: v.paymentMethod,
      isCompleted: v.isCompleted,
      isPurchase: v.isPurchase,
      isDeleted: false,
      paidAmount: v.paidAmount,
      changeAmount: v.changeAmount,
      balanceAmount: v.balanceAmount,
      discount: v.discount,
      fee: v.fee,
      note: v.note,
    },
    items: v.items || [],
  });

  const tabTitles = [
    'အနှစ်ချုပ်',
    `အရောင်း (${d.allSalesInRange.length})`,
    `အဝယ် (${d.allPurchasesInRange.length})`,
    `ကုန်စည်များ (${d.allProductsAll.length})`,
    `ကုန်ကျစရိတ် (${d.allExpensesInRange.length})`,
    `Customer အကြွေး (${d.customerDebtGrouped.length})`,
    `Supplier အကြွေး (${d.supplierDebtGrouped.length})`,
    'Customer / ငွေပေးချေ',
    'Supplier / ဝန်ထမ်း',
    `လက်ကျန်ပြုပြင်မှု (${d.allStockAdjInRange.length})`,
  ];

  const dateModes: Array<{ k: BranchDateMode; l: string }> = [
    { k: 'ALL', l: 'အားလုံး' },
    { k: 'TODAY', l: 'ယနေ့' },
    { k: '7D', l: '၇ ရက်' },
    { k: 'MONTH', l: 'ယခုလ' },
    { k: 'DAY', l: 'ရက်ရွေး' },
    { k: 'CAL_MONTH', l: 'လရွေး' },
    { k: 'YEAR', l: 'နှစ်ရွေး' },
    { k: 'CUSTOM', l: 'ရက်အပိုင်းအခြား' },
  ];

  const curYr = new Date().getFullYear();
  const yearList = [curYr, curYr - 1, curYr - 2, curYr - 3, curYr - 4];

  const renderVoucherRow = (v: BranchVoucherRaw, idx: number) => {
    const bal = Number(v.balanceAmount) || 0;
    return (
      <button
        key={`${v.branchPhone}_${v.receiptNo}_${idx}`}
        type="button"
        onClick={() => onViewBranchVoucher(convertToOrderRecord(v))}
        className="w-full text-left p-3.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 transition flex items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-bold text-sm text-indigo-700">{v.receiptNo || '-'}</span>
            {v.branchName && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                🏬 {v.branchName}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
              {v.paymentMethod || 'CASH'}
            </span>
            {bal > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 tabular-nums">
                ကျန်: {fmtMoney(bal)}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 tabular-nums">
            <span>👤 {v.customerName || 'Not Register'}</span>
            <span>• 📅 {formatDateTimeDisplay(v.timestamp)}</span>
            {v.cashierName && <span>• 🧑‍💻 {v.cashierName}</span>}
          </div>
        </div>
        <div className="text-right shrink-0 tabular-nums">
          <div className="font-bold text-sm sm:text-base text-slate-900">{fmtMoney(v.totalAmount)}</div>
          <div className="text-[11px] text-indigo-600 font-semibold mt-0.5">အသေးစိတ် ›</div>
        </div>
      </button>
    );
  };

  const activeDebtPerson = debtModalParty
    ? (debtModalParty.isSupplier ? d.supplierDebtGrouped : d.customerDebtGrouped).find(
        (x) => x.name === debtModalParty.name
      )
    : null;

  return (
    <div className="space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900">
              🏬 ဆိုင်ခွဲများ ({d.branches.length})
            </h2>
            <p className="text-xs text-slate-500">
              All Manager နှင့် ဆိုင်ခွဲတစ်ခုချင်းစီ၏ အရောင်း၊ အဝယ်၊ Stock နှင့် အကြွေးများကို ကြည့်ရှုနိုင်ပါသည်
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedManager}
              onChange={(e) => setSelectedManager(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800"
            >
              <option value="ALL">All Manager ({d.branches.length} ဆိုင်ခွဲ)</option>
              {d.branches.map((b) => (
                <option key={b.phoneNo} value={b.phoneNo}>
                  {b.branchName || b.businessName || b.phoneNo}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => loadData(selectedManager)}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold"
            >
              {loading ? '⏳ ဆွဲနေသည်...' : '🔄 Refresh'}
            </button>
          </div>
        </div>

        {/* Branch Selector Pills */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-50/80 border-b border-slate-200 flex items-center gap-2 overflow-x-auto scrollbar-thin">
          <button
            type="button"
            onClick={() => setSelectedManager('ALL')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 ${
              selectedManager === 'ALL'
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            All Manager ({d.branches.length})
          </button>
          {d.branches.map((b) => {
            const isSel = selectedManager === b.phoneNo;
            const isOn = String(b.status || '').toLowerCase() === 'on';
            return (
              <button
                key={b.phoneNo}
                type="button"
                onClick={() => setSelectedManager(b.phoneNo)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 flex items-center gap-1.5 ${
                  isSel ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${isOn ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                <span>{b.branchName || b.businessName || b.username}</span>
              </button>
            );
          })}
        </div>

        {/* Date Filter Bar */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
            {dateModes.map((dm) => (
              <button
                key={dm.k}
                type="button"
                onClick={() => setDateMode(dm.k)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                  dateMode === dm.k
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {dm.l}
              </button>
            ))}
          </div>
          {dateMode === 'DAY' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">ရက်စွဲရွေးရန်:</span>
              <input
                type="date"
                value={dayValue}
                onChange={(e) => setDayValue(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          )}
          {dateMode === 'CAL_MONTH' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">လရွေးရန်:</span>
              <input
                type="month"
                value={monthValue}
                onChange={(e) => setMonthValue(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
              />
            </div>
          )}
          {dateMode === 'YEAR' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">နှစ်ရွေးရန်:</span>
              <select
                value={yearValue}
                onChange={(e) => setYearValue(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {yearList.map((y) => (
                  <option key={y} value={String(y)}>
                    {y} ခုနှစ်
                  </option>
                ))}
              </select>
            </div>
          )}
          {dateMode === 'CUSTOM' && (
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
              />
              <span>မှ</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
              />
              <span>ထိ</span>
            </div>
          )}
        </div>

        {/* 10 Tabs */}
        <div className="px-4 sm:px-6 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto scrollbar-thin">
          {tabTitles.map((title, idx) => (
            <button
              key={title}
              type="button"
              onClick={() => setTabIdx(idx)}
              className={`px-3.5 py-2.5 text-xs font-bold border-b-2 shrink-0 transition ${
                tabIdx === idx
                  ? 'border-indigo-600 text-indigo-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {title}
            </button>
          ))}
        </div>

        {tabIdx >= 1 && tabIdx <= 9 && (
          <div className="px-4 sm:px-6 pt-3">
            <input
              type="text"
              value={branchSearch}
              onChange={(e) => setBranchSearch(e.target.value)}
              placeholder="ရှာဖွေရန် (အမည် / ပြေစာ / ဆိုင်ခွဲ)..."
              className="w-full sm:w-80 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        <div className="p-4 sm:p-6">
          {error && (
            <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {error}
            </div>
          )}

          {loading && !payload ? (
            <div className="py-12 text-center text-xs text-slate-500">ဆိုင်ခွဲ Data များ ရယူနေပါသည်...</div>
          ) : tabIdx === 0 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 tabular-nums">
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-100">
                  <div className="text-[11px] font-semibold text-indigo-700">
                    စုစုပေါင်းအရောင်း ({d.allSalesInRange.length})
                  </div>
                  <div className="font-bold text-base text-indigo-900 mt-1">{fmtMoney(d.totalSalesAmount)}</div>
                </div>
                <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-100">
                  <div className="text-[11px] font-semibold text-purple-700">
                    စုစုပေါင်းအဝယ် ({d.allPurchasesInRange.length})
                  </div>
                  <div className="font-bold text-base text-purple-900 mt-1">
                    {fmtMoney(d.totalPurchaseAmount)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100">
                  <div className="text-[11px] font-semibold text-rose-700">
                    ကုန်ကျစရိတ် ({d.allExpensesInRange.length})
                  </div>
                  <div className="font-bold text-base text-rose-900 mt-1">{fmtMoney(d.totalExpenseAmount)}</div>
                </div>
                <div
                  className={`p-3.5 rounded-xl border ${
                    d.netProfit >= 0 ? 'bg-emerald-50 border-emerald-100' : 'bg-rose-50 border-rose-200'
                  }`}
                >
                  <div
                    className={`text-[11px] font-semibold ${
                      d.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    အသားတင်အမြတ်
                  </div>
                  <div
                    className={`font-bold text-base mt-1 ${
                      d.netProfit >= 0 ? 'text-emerald-900' : 'text-rose-900'
                    }`}
                  >
                    {fmtMoney(d.netProfit)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-100">
                  <div className="text-[11px] font-semibold text-amber-800">
                    Stock အရောင်းတန်ဖိုး ({d.totalStockQty})
                  </div>
                  <div className="font-bold text-base text-amber-900 mt-1">
                    {fmtMoney(d.totalStockSellingValue)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-semibold">Stock အဝယ်တန်ဖိုး</span>
                  <b className="text-slate-900">{fmtMoney(d.totalStockPurchaseValue)}</b>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between">
                  <span className="text-amber-800 font-semibold">ရရန်အကြွေး (Receivable)</span>
                  <b className="text-amber-900">{fmtMoney(d.totalReceivable)}</b>
                </div>
                <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex items-center justify-between">
                  <span className="text-rose-800 font-semibold">ပေးရန်အကြွေး (Payable)</span>
                  <b className="text-rose-900">{fmtMoney(d.totalPayable)}</b>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-slate-900">
                    🏬 ဆိုင်ခွဲများ အနှစ်ချုပ် ({d.branches.length})
                  </h3>
                  {selectedManager !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setSelectedManager('ALL')}
                      className="text-xs font-bold text-indigo-700 hover:underline"
                    >
                      All Manager ပြန်ကြည့်မည်
                    </button>
                  )}
                </div>

                {d.branches.length === 0 ? (
                  <div className="text-center py-10 text-xs text-slate-400 rounded-2xl border border-slate-200">
                    ချိတ်ဆက်ထားသော ဆိုင်ခွဲ Manager မရှိသေးပါ။ <b>Accounts</b> စာမျက်နှာမှတစ်ဆင့် Manager Join Code
                    ထည့်သွင်း ချိတ်ဆက်နိုင်ပါသည်။
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {d.branches.map((b) => {
                      const isOn = String(b.status || '').toLowerCase() === 'on';
                      const isSel = selectedManager === b.phoneNo;
                      return (
                        <button
                          key={b.phoneNo}
                          type="button"
                          onClick={() => setSelectedManager(b.phoneNo)}
                          className={`text-left p-4 rounded-2xl border transition space-y-2.5 ${
                            isSel
                              ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200'
                              : 'border-slate-200 bg-white hover:border-indigo-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm sm:text-base text-slate-900 truncate">
                                {b.branchName || b.businessName || b.username}
                              </div>
                              <div className="text-xs text-slate-500 mt-0.5">
                                👤 {b.username} • <span className="font-mono">{b.phoneNo}</span>
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                isOn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {isOn ? '● Active' : '○ OFF'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100 tabular-nums">
                            <div>
                              <span className="text-slate-500 block">အရောင်း</span>
                              <b className="text-indigo-700">{fmtMoney(b.salesTotal)}</b>
                            </div>
                            <div>
                              <span className="text-slate-500 block">အဝယ်</span>
                              <b className="text-purple-700">{fmtMoney(b.purchasesTotal)}</b>
                            </div>
                            <div>
                              <span className="text-slate-500 block">စရိတ်</span>
                              <b className="text-rose-600">{fmtMoney(b.expensesTotal)}</b>
                            </div>
                            <div>
                              <span className="text-slate-500 block">ပစ္စည်း</span>
                              <b className="text-slate-800">{b.productsCount || 0} မျိုး</b>
                            </div>
                            <div>
                              <span className="text-slate-500 block">ဝန်ထမ်း</span>
                              <b className="text-slate-800">{b.cashiersCount || 0} ဦး</b>
                            </div>
                            <div>
                              <span className="text-slate-500 block">အကြွေး</span>
                              <b className="text-amber-700">{fmtMoney(b.receivableTotal)}</b>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : tabIdx === 1 ? (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-between text-xs font-bold text-indigo-900 tabular-nums">
                <span>ပြေစာ {d.salesVouchers.length} စောင်</span>
                <span>
                  စုစုပေါင်း:{' '}
                  {fmtMoney(d.salesVouchers.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0))}
                </span>
              </div>
              {d.salesVouchers.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">အရောင်းပြေစာ မတွေ့ပါ</div>
              ) : (
                <div className="space-y-2">{d.salesVouchers.map(renderVoucherRow)}</div>
              )}
            </div>
          ) : tabIdx === 2 ? (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-between text-xs font-bold text-purple-900 tabular-nums">
                <span>အဝယ်ပြေစာ {d.purchaseVouchers.length} စောင်</span>
                <span>
                  စုစုပေါင်း:{' '}
                  {fmtMoney(d.purchaseVouchers.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0))}
                </span>
              </div>
              {d.purchaseVouchers.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">အဝယ်ပြေစာ မတွေ့ပါ</div>
              ) : (
                <div className="space-y-2">{d.purchaseVouchers.map(renderVoucherRow)}</div>
              )}
            </div>
          ) : tabIdx === 3 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLowStockOnly((x) => !x)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                      lowStockOnly
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-rose-700 border-rose-200'
                    }`}
                  >
                    Low Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpireOnly((x) => !x)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                      expireOnly
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white text-amber-800 border-amber-200'
                    }`}
                  >
                    Expire နီး/ကုန်
                  </button>
                </div>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {d.filteredProducts.length} / {d.allProductsAll.length} မျိုး
                </span>
              </div>

              {d.filteredProducts.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">ကုန်ပစ္စည်း မတွေ့ပါ</div>
              ) : (
                <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                  {d.filteredProducts.map((p, idx) => {
                    const low = isLowStockProduct(p);
                    const exp = getExpiryStatus(p);
                    return (
                      <div
                        key={`${p.branchPhone}_${p.id}_${idx}`}
                        className="p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-slate-900">{p.name}</span>
                            {p.branchName && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                                {p.branchName}
                              </span>
                            )}
                            {low && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700">
                                Low Stock
                              </span>
                            )}
                            {(exp.status === 'expired' || exp.status === 'soon') && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800">
                                {exp.label}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {p.groupName ? `${p.groupName} • ` : ''}ဝယ်: {fmtMoney(p.purchasePrice)} • ရောင်း:{' '}
                            <b className="text-indigo-700">{fmtMoney(p.sellingPrice)}</b>
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className={`font-bold text-sm ${low ? 'text-rose-600' : 'text-slate-900'}`}>
                            {p.quantity || 0} {p.unit || ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : tabIdx === 4 ? (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-between text-xs font-bold text-rose-900 tabular-nums">
                <span>စရိတ် {d.filteredExpenses.length} ခု</span>
                <span>
                  စုစုပေါင်း:{' '}
                  {fmtMoney(d.filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0))}
                </span>
              </div>
              {d.filteredExpenses.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">ကုန်ကျစရိတ် မတွေ့ပါ</div>
              ) : (
                <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                  {d.filteredExpenses.map((e, idx) => (
                    <div
                      key={`${e.branchPhone}_${e.timestamp}_${idx}`}
                      className="p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">{e.categoryName || '-'}</span>
                          {e.branchName && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                              {e.branchName}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {e.description ? `${e.description} • ` : ''}
                          {e.dateString || dateKeyFromMs(e.timestamp)} • {e.paymentMethod || 'CASH'}
                        </div>
                      </div>
                      <div className="font-bold text-sm text-rose-600 shrink-0 tabular-nums">
                        {fmtMoney(e.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : tabIdx === 5 || tabIdx === 6 ? (
            (() => {
              const isSup = tabIdx === 6;
              const list = isSup ? d.supplierDebtGrouped : d.customerDebtGrouped;
              const totalDebt = list.reduce((s, x) => s + x.totalBalance, 0);
              return (
                <div className="space-y-3">
                  <div
                    className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-xs font-bold tabular-nums ${
                      isSup
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <span>
                      {isSup ? 'Supplier အကြွေး စုစုပေါင်း' : 'Customer အကြွေး စုစုပေါင်း'} ({list.length}{' '}
                      ဦး)
                    </span>
                    <span className="text-sm">{fmtMoney(totalDebt)}</span>
                  </div>
                  {list.length === 0 ? (
                    <div className="text-center py-12 text-xs text-slate-400">အကြွေးစာရင်း မရှိပါ</div>
                  ) : (
                    <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                      {list.map((row) => (
                        <button
                          key={row.name}
                          type="button"
                          onClick={() => setDebtModalParty({ name: row.name, isSupplier: isSup })}
                          className="w-full text-left p-3.5 hover:bg-indigo-50/40 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 truncate">{row.name}</div>
                            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-1.5 tabular-nums">
                              <span>ပြေစာ {row.vouchers.length} စောင်</span>
                              {row.branchList.length > 0 && <span>• {row.branchList.join(', ')}</span>}
                            </div>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <div className={`font-bold text-sm ${isSup ? 'text-rose-600' : 'text-amber-700'}`}>
                              {fmtMoney(row.totalBalance)}
                            </div>
                            <div className="text-[11px] text-indigo-600 font-semibold">အသေးစိတ် ›</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()
          ) : tabIdx === 7 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <h4 className="font-bold text-sm text-slate-900">
                  👥 ဈေးဝယ်သူများ ({d.filteredCustomers.length})
                </h4>
                {d.filteredCustomers.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center">Customer မရှိပါ</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {d.filteredCustomers.map((c, idx) => (
                      <div
                        key={`${c.branchPhone}_${c.id}_${idx}`}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-800">{c.name}</div>
                          <div className="text-slate-500">
                            {c.phone ? `📞 ${c.phone}` : ''} {c.branchName ? `• 🏬 ${c.branchName}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <h4 className="font-bold text-sm text-slate-900">
                  💳 ငွေပေးချေမှုနည်းလမ်းများ ({d.filteredPayments.length})
                </h4>
                {d.filteredPayments.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center">Payment Method မရှိပါ</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {d.filteredPayments.map((pm, idx) => (
                      <div
                        key={`${pm.branchPhone}_${pm.method}_${idx}`}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="font-bold text-slate-800">{pm.method || '-'}</div>
                        <div className="text-slate-500 tabular-nums">
                          {pm.branchName ? `${pm.branchName} • ` : ''}
                          {pm.amount !== undefined && (
                            <b className="text-indigo-700">{fmtMoney(pm.amount)}</b>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tabIdx === 8 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <h4 className="font-bold text-sm text-slate-900">
                  🚚 ကုန်သွင်းသူများ ({d.filteredSuppliers.length})
                </h4>
                {d.filteredSuppliers.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center">Supplier မရှိပါ</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {d.filteredSuppliers.map((sp, idx) => (
                      <div
                        key={`${sp.branchPhone}_${sp.id}_${idx}`}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-800">{sp.name}</div>
                          <div className="text-slate-500">
                            {sp.phone ? `📞 ${sp.phone}` : ''} {sp.branchName ? `• 🏬 ${sp.branchName}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <h4 className="font-bold text-sm text-slate-900">
                  🧑‍💻 ဆိုင်ခွဲ Cashier များ ({d.filteredCashiers.length})
                </h4>
                {d.filteredCashiers.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center">Cashier မရှိပါ</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {d.filteredCashiers.map((c) => {
                      const isOn = String(c.status || '').toLowerCase() === 'on';
                      return (
                        <div
                          key={c.phoneNo}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-bold text-slate-800">
                              {c.username} <span className="font-mono text-slate-500">({c.phoneNo})</span>
                            </div>
                            <div className="text-slate-500">{c.branchName ? `🏬 ${c.branchName}` : ''}</div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isOn ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {isOn ? 'Active' : c.status || 'Pending'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      ['ALL', 'အားလုံး'],
                      ['STOCK_OUT', 'ထုတ် (Stock Out)'],
                      ['STOCK_IN', 'သွင်း (Stock In)'],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAdjTypeFilter(k)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                        adjTypeFilter === k
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <select
                  value={d.effectiveReason}
                  onChange={(e) => setAdjReasonFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                >
                  {d.stockAdjReasonOptions.map((r) => (
                    <option key={r} value={r}>
                      {r === 'ALL' ? 'အကြောင်းပြချက် အားလုံး' : r}
                    </option>
                  ))}
                </select>
              </div>
              {d.filteredStockAdjustments.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">လက်ကျန်ပြုပြင်မှု မှတ်တမ်း မရှိပါ</div>
              ) : (
                <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                  {d.filteredStockAdjustments.map((sa, idx) => {
                    const isIn = sa.adjustmentType === 'STOCK_IN';
                    return (
                      <button
                        key={`${sa.branchPhone}_${sa.timestamp}_${idx}`}
                        type="button"
                        onClick={() => setStockAdjDetail(sa)}
                        className="w-full text-left p-3.5 hover:bg-slate-50 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {isIn ? `+${sa.quantity} (IN)` : `-${sa.quantity} (OUT)`}
                            </span>
                            <span className="font-bold text-sm text-slate-900">{sa.productName}</span>
                            {sa.branchName && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                                {sa.branchName}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {sa.reasonTitle || '-'} • {formatDateTimeDisplay(sa.timestamp)}{' '}
                            {sa.adjustedBy ? `• 👤 ${sa.adjustedBy}` : ''}
                          </div>
                        </div>
                        <div className="text-xs font-semibold text-slate-600 shrink-0 tabular-nums">
                          {sa.beforeQuantity} → <b>{sa.afterQuantity}</b>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {debtModalParty && (
        <div className="fixed inset-0 z-[55] bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-xl max-h-[88vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <div className="font-bold text-base text-slate-900">{debtModalParty.name}</div>
                <div className="text-xs text-slate-500 tabular-nums">
                  ကျန်ငွေ စုစုပေါင်း:{' '}
                  <b className="text-rose-600">{fmtMoney(activeDebtPerson?.totalBalance || 0)}</b>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDebtModalParty(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2 scrollbar-thin">
              {(activeDebtPerson?.vouchers || []).map((v) => (
                <button
                  key={`${v.branchPhone}_${v.receiptNo}`}
                  type="button"
                  onClick={() => {
                    setDebtModalParty(null);
                    onViewBranchVoucher(convertToOrderRecord(v));
                  }}
                  className="w-full text-left p-3 rounded-xl border border-slate-200 hover:bg-indigo-50/40 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-mono font-bold text-indigo-700">
                      {v.receiptNo}{' '}
                      {v.branchName && <span className="text-purple-700">({v.branchName})</span>}
                    </div>
                    <div className="text-slate-500 mt-0.5 tabular-nums">
                      {formatDateTimeDisplay(v.timestamp)} • စုစုပေါင်း: {fmtMoney(v.totalAmount)}
                    </div>
                  </div>
                  <div className="font-bold text-rose-600 shrink-0 tabular-nums">
                    ကျန်: {fmtMoney(v.balanceAmount)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {stockAdjDetail && (
        <div className="fixed inset-0 z-[55] bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-900">လက်ကျန်ပြုပြင်မှု အသေးစိတ်</h3>
              <button
                type="button"
                onClick={() => setStockAdjDetail(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-500">ပစ္စည်းအမည်:</span>
                <b>{stockAdjDetail.productName}</b>
              </div>
              {stockAdjDetail.branchName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">ဆိုင်ခွဲ:</span>
                  <b className="text-purple-700">{stockAdjDetail.branchName}</b>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">အမျိုးအစား:</span>
                <b
                  className={
                    stockAdjDetail.adjustmentType === 'STOCK_IN' ? 'text-emerald-700' : 'text-rose-700'
                  }
                >
                  {stockAdjDetail.adjustmentType === 'STOCK_IN' ? 'Stock In (+)' : 'Stock Out (-)'}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">အရေအတွက်:</span>
                <b>
                  {stockAdjDetail.quantity} ({stockAdjDetail.beforeQuantity} → {stockAdjDetail.afterQuantity})
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">အကြောင်းပြချက်:</span>
                <b>{stockAdjDetail.reasonTitle || '-'}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">ပြုပြင်သူ:</span>
                <b>{stockAdjDetail.adjustedBy || '-'}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">ရက်စွဲ:</span>
                <b>{formatDateTimeDisplay(stockAdjDetail.timestamp)}</b>
              </div>
              {stockAdjDetail.description && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">
                  {stockAdjDetail.description}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
