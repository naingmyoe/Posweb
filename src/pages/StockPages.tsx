import React, { useMemo, useState } from 'react';
import {
  fmtMoney,
  fmtNum,
  formatDateTimeDisplay,
  getExpiryStatus,
  getProductUnitOptions,
  isExpiringOrExpiredProduct,
  isLowStockProduct,
} from '../lib/format';
import { adjustProductStock, resolveProductImageUrl } from '../lib/sync';
import type { PageKey, Product, StockAdjustment, UserSession } from '../types';

interface StockPagesProps {
  activePage: Extract<
    PageKey,
    'stock_balance' | 'stock_purchase_value' | 'stock_selling_value' | 'stock_adjustment_history'
  >;
  session: UserSession;
  products: Product[];
  adjustments: StockAdjustment[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

const STOCK_IN_REASONS = ['ပစ္စည်းအသစ်ထပ်ဝင်', 'ပြန်အမ်းပစ္စည်း', 'စာရင်းတိုက်စစ် (ပို)', 'အခြား'];
const STOCK_OUT_REASONS = ['ပစ္စည်းပျက်စီး', 'သက်တမ်းကုန်ဆုံး', 'ပျောက်ဆုံး', 'ဆိုင်သုံး', 'စာရင်းတိုက်စစ် (လျော့)', 'အခြား'];

function getMultiUnitStockLabels(product: Product): string[] {
  const tiers = getProductUnitOptions(product)
    .filter((u) => u.conversionFactor > 1)
    .sort((a, b) => a.conversionFactor - b.conversionFactor);
  if (tiers.length === 0) return [];

  const qty = Number(product.quantity) || 0;
  const absQty = Math.abs(qty);
  const sign = qty < 0 ? '-' : '';
  const baseUnit = String(product.unit || 'Pc').trim() || 'Pc';

  return tiers.map((t) => {
    const whole = Math.floor(absQty / t.conversionFactor);
    const rem = Number((absQty % t.conversionFactor).toFixed(2));
    if (rem === 0) {
      return `${sign}${whole.toLocaleString()} ${t.unitName}`;
    }
    return `${sign}${whole.toLocaleString()} ${t.unitName} + ${rem.toLocaleString()} ${baseUnit}`;
  });
}

export const StockPages: React.FC<StockPagesProps> = ({
  activePage,
  session,
  products,
  adjustments,
  onRefresh,
  onNotice,
}) => {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN' | 'OUT' | 'LOW' | 'EXP'>('ALL');
  const [adjSearch, setAdjSearch] = useState('');
  const [adjTypeFilter, setAdjTypeFilter] = useState<'ALL' | 'STOCK_IN' | 'STOCK_OUT'>('ALL');
  const [adjReasonFilter, setAdjReasonFilter] = useState('ALL');

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjType, setAdjType] = useState<'STOCK_IN' | 'STOCK_OUT'>('STOCK_OUT');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState(STOCK_OUT_REASONS[0]);
  const [adjDesc, setAdjDesc] = useState('');
  const [saving, setSaving] = useState(false);

  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'IN' && (Number(p.quantity) || 0) <= 0) return false;
      if (stockFilter === 'OUT' && (Number(p.quantity) || 0) > 0) return false;
      if (stockFilter === 'LOW' && !isLowStockProduct(p)) return false;
      if (stockFilter === 'EXP' && !isExpiringOrExpiredProduct(p)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.groupName.toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter]);

  const totalUnits = useMemo(
    () => filteredProducts.reduce((s, p) => s + (Number(p.quantity) || 0), 0),
    [filteredProducts]
  );
  const totalPurchaseVal = useMemo(
    () => filteredProducts.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.purchasePrice) || 0), 0),
    [filteredProducts]
  );
  const totalSellingVal = useMemo(
    () => filteredProducts.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.sellingPrice) || 0), 0),
    [filteredProducts]
  );

  const reasonOptions = useMemo(() => {
    const set = new Set<string>();
    adjustments.forEach((a) => {
      if (a.reasonTitle?.trim()) set.add(a.reasonTitle.trim());
    });
    return Array.from(set).sort();
  }, [adjustments]);

  const filteredAdjustments = useMemo(() => {
    const q = adjSearch.trim().toLowerCase();
    return adjustments.filter((a) => {
      if (adjTypeFilter !== 'ALL' && a.adjustmentType !== adjTypeFilter) return false;
      if (adjReasonFilter !== 'ALL' && String(a.reasonTitle || '').trim() !== adjReasonFilter) return false;
      if (!q) return true;
      return (
        String(a.productName || '').toLowerCase().includes(q) ||
        String(a.reasonTitle || '').toLowerCase().includes(q) ||
        String(a.description || '').toLowerCase().includes(q) ||
        String(a.adjustedBy || '').toLowerCase().includes(q)
      );
    });
  }, [adjustments, adjTypeFilter, adjReasonFilter, adjSearch]);

  const inSum = useMemo(
    () =>
      filteredAdjustments
        .filter((x) => x.adjustmentType === 'STOCK_IN')
        .reduce((s, x) => s + (Number(x.quantity) || 0), 0),
    [filteredAdjustments]
  );
  const outSum = useMemo(
    () =>
      filteredAdjustments
        .filter((x) => x.adjustmentType !== 'STOCK_IN')
        .reduce((s, x) => s + (Number(x.quantity) || 0), 0),
    [filteredAdjustments]
  );

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCashier || activePage !== 'stock_balance') {
      onNotice('လက်ကျန်ပြင်ဆင်ခွင့် မရှိပါ', 'error');
      return;
    }
    if (!adjustProduct) return;
    setSaving(true);
    const res = await adjustProductStock({
      session,
      product: adjustProduct,
      adjustmentType: adjType,
      quantity: Number(adjQty) || 0,
      reasonTitle: adjReason,
      description: adjDesc,
    });
    setSaving(false);

    if (res.ok) {
      const pName = adjustProduct.name;
      setAdjustProduct(null);
      await onRefresh();
      onNotice(
        `"${pName}" လက်ကျန် (${res.adjustment?.beforeQuantity ?? '-'} → ${res.adjustment?.afterQuantity ?? '-'}) ပြင်ဆင်ပြီးပါပြီ။`,
        'success'
      );
    } else {
      onNotice(res.message || 'သိမ်း၍ မရပါ', 'error');
    }
  };

  if (isCashier && activePage !== 'stock_balance') {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-2 max-w-lg mx-auto">
        <div className="text-3xl">🔒</div>
        <h2 className="font-bold text-base text-slate-900">ဝင်ရောက်ခွင့် မရှိပါ</h2>
        <p className="text-xs text-slate-500">
          Cashier အကောင့်ဖြင့် ကုန်ပစ္စည်း လက်ကျန် (Stock Balance) ကိုသာ ကြည့်ရှုနိုင်ပါသည်။
        </p>
      </section>
    );
  }

  if (activePage === 'stock_adjustment_history') {
    return (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">လက်ကျန်ပြုပြင်ခြင်း မှတ်တမ်း</h2>
            <div className="flex items-center gap-2 flex-wrap tabular-nums">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700">
                +In: {inSum.toLocaleString()}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700">
                -Out: {outSum.toLocaleString()}
              </span>
            </div>
          </div>

          <input
            type="text"
            value={adjSearch}
            onChange={(e) => setAdjSearch(e.target.value)}
            placeholder="ပစ္စည်း / အကြောင်းအရင်း ရှာရန်..."
            className="w-full sm:w-64 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="px-4 sm:px-6 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
          {(
            [
              ['ALL', 'အားလုံး'],
              ['STOCK_IN', '+ Stock In'],
              ['STOCK_OUT', '- Stock Out'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setAdjTypeFilter(k)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                adjTypeFilter === k
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {lbl}
            </button>
          ))}

          <select
            value={adjReasonFilter}
            onChange={(e) => setAdjReasonFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="ALL">အကြောင်းအရင်း အားလုံး</option>
            {reasonOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="p-4 sm:p-6">
          {filteredAdjustments.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
              လက်ကျန်ပြုပြင်ထားသည့် မှတ်တမ်း မရှိသေးပါ။
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filteredAdjustments.map((a) => {
                const isIn = a.adjustmentType === 'STOCK_IN';
                return (
                  <div key={a.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl ${
                          isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        } flex items-center justify-center font-bold text-sm shrink-0`}
                      >
                        {isIn ? '+IN' : '-OUT'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">{a.productName}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {a.reasonTitle || '-'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3 tabular-nums">
                          <span>
                            {a.beforeQuantity} → <b className="text-slate-800">{a.afterQuantity}</b>
                          </span>
                          <span>• 📅 {formatDateTimeDisplay(a.timestamp)}</span>
                          {a.adjustedBy && <span>• 👤 {a.adjustedBy}</span>}
                        </div>
                        {a.description && (
                          <div className="text-[11px] text-slate-600 mt-0.5">{a.description}</div>
                        )}
                      </div>
                    </div>
                    <div
                      className={`text-right font-bold text-sm shrink-0 tabular-nums ${
                        isIn ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {a.quantity}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }

  const pageTitle =
    activePage === 'stock_purchase_value'
      ? 'ကုန်ပစ္စည်း လက်ကျန် အဝယ်တန်ဖိုး'
      : activePage === 'stock_selling_value'
        ? 'ကုန်ပစ္စည်း လက်ကျန် အရောင်းတန်ဖိုး'
        : 'ကုန်ပစ္စည်း လက်ကျန်';

  const modalReasons = adjType === 'STOCK_IN' ? STOCK_IN_REASONS : STOCK_OUT_REASONS;

  return (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">{pageTitle}</h2>
            <div className="flex items-center gap-2 flex-wrap tabular-nums">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
                {filteredProducts.length} မျိုး • {totalUnits.toLocaleString()} ခု
              </span>
              {activePage === 'stock_purchase_value' && !isCashier && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-50 text-purple-700">
                  အဝယ်တန်ဖိုး: {fmtMoney(totalPurchaseVal)}
                </span>
              )}
              {activePage === 'stock_selling_value' && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700">
                  အရောင်းတန်ဖိုး: {fmtMoney(totalSellingVal)}
                </span>
              )}
            </div>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ပစ္စည်း / Barcode ရှာရန်..."
            className="w-full sm:w-64 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="px-4 sm:px-6 py-2.5 bg-slate-50/80 border-b border-slate-200 flex items-center gap-2 overflow-x-auto scrollbar-thin">
          {(
            [
              ['ALL', 'အားလုံး'],
              ['IN', 'လက်ကျန်ရှိ'],
              ['OUT', 'ပြတ်လပ် (0)'],
              ['LOW', 'အနည်းဆုံးသတိပေး'],
              ['EXP', 'သက်တမ်းကုန်/နီး'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setStockFilter(k)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                stockFilter === k
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-6">
          {filteredProducts.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
              ကိုက်ညီသော ကုန်ပစ္စည်း မရှိပါ။
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filteredProducts.map((p) => {
                const qty = Number(p.quantity) || 0;
                const buyVal = qty * (Number(p.purchasePrice) || 0);
                const sellVal = qty * (Number(p.sellingPrice) || 0);
                const low = isLowStockProduct(p);
                const exp = getExpiryStatus(p);
                const imgSrc = resolveProductImageUrl(p.imageUri);
                const multiUnitStocks = getMultiUnitStockLabels(p);
                return (
                  <div
                    key={p.productKey}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                        {imgSrc ? (
                          <img src={imgSrc} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-lg">📦</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">{p.name}</span>
                          {qty <= 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                              Out of Stock
                            </span>
                          )}
                          {low && qty > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800">
                              Low Stock (≤{p.alertQuantity})
                            </span>
                          )}
                          {exp.status !== 'none' && exp.status !== 'ok' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700">
                              {exp.label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                          <span>
                            Stock: <b className="text-slate-900">{qty.toLocaleString()} {p.unit || ''}</b>
                          </span>
                          {multiUnitStocks.length > 0 && (
                            <span className="hidden sm:inline-flex flex-wrap items-center gap-1.5">
                              {multiUnitStocks.map((label, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-100"
                                >
                                  {label}
                                </span>
                              ))}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right tabular-nums">
                        {activePage === 'stock_purchase_value' && !isCashier ? (
                          <>
                            <div className="text-[11px] text-slate-500">အဝယ်တန်ဖိုး</div>
                            <div className="font-bold text-sm text-purple-700">{fmtMoney(buyVal)}</div>
                          </>
                        ) : activePage === 'stock_selling_value' ? (
                          <>
                            <div className="text-[11px] text-slate-500">အရောင်းတန်ဖိုး</div>
                            <div className="font-bold text-sm text-emerald-700">{fmtMoney(sellVal)}</div>
                          </>
                        ) : (
                          <>
                            <div
                              className={`font-bold text-base ${
                                qty <= 0 ? 'text-rose-600' : 'text-indigo-700'
                              }`}
                            >
                              {fmtNum(qty)}
                            </div>
                            <div className="text-[10px] text-slate-500">{p.unit || ''}</div>
                          </>
                        )}
                      </div>
                      {!isCashier && activePage === 'stock_balance' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustProduct(p);
                            setAdjType('STOCK_OUT');
                            setAdjQty('');
                            setAdjReason(STOCK_OUT_REASONS[0]);
                            setAdjDesc('');
                          }}
                          className="px-2.5 py-2 sm:py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold border border-indigo-200"
                        >
                          +/- ပြင်ရန်
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {!isCashier && activePage === 'stock_balance' && adjustProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <div className="text-[11px] text-slate-500 font-semibold">လက်ကျန် ပြုပြင်ရန်</div>
                <div className="font-bold text-sm text-slate-900">{adjustProduct.name}</div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAdjustSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between font-semibold tabular-nums">
                <span>လက်ရှိလက်ကျန်</span>
                <span className="text-indigo-700 font-bold">
                  {Number(adjustProduct.quantity) || 0} {adjustProduct.unit || 'Pc'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdjType('STOCK_IN');
                    setAdjReason(STOCK_IN_REASONS[0]);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    adjType === 'STOCK_IN'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  + Stock In (ပေါင်း)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjType('STOCK_OUT');
                    setAdjReason(STOCK_OUT_REASONS[0]);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    adjType === 'STOCK_OUT'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  - Stock Out (နုတ်)
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  အရေအတွက် ({adjustProduct.unit || 'Pc'}) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="any"
                  required
                  placeholder="0"
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  အကြောင်းအရင်း (Reason) *
                </label>
                <select
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {modalReasons.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">မှတ်ချက် (Description)</label>
                <input
                  type="text"
                  placeholder="မှတ်ချက်"
                  value={adjDesc}
                  onChange={(e) => setAdjDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAdjustProduct(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold text-slate-700"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold"
                >
                  {saving ? 'သိမ်းနေသည်...' : 'သိမ်းဆည်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
