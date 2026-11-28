import React, { useMemo, useState } from 'react';
import { fmtMoney, formatDateTimeDisplay, getCurrencySymbol } from '../lib/format';
import { repayVoucherDebt } from '../lib/sync';
import type { OrderRecord, UserSession } from '../types';

interface DebtPageProps {
  mode: 'receivable' | 'payable';
  session: UserSession;
  orders: OrderRecord[];
  onRefresh: () => Promise<void>;
  onSelectOrder: (order: OrderRecord) => void;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const DebtPage: React.FC<DebtPageProps> = ({
  mode,
  session,
  orders,
  onRefresh,
  onSelectOrder,
  onNotice,
}) => {
  const isSupplier = mode === 'payable';
  const currency = getCurrencySymbol();
  const [search, setSearch] = useState('');
  const [selectedParty, setSelectedParty] = useState<string | null>(null);
  const [repayTarget, setRepayTarget] = useState<OrderRecord | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const debtOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          !o.voucher?.isDeleted &&
          Boolean(o.voucher?.isPurchase) === isSupplier &&
          Number(o.voucher?.balanceAmount || 0) > 0
      ),
    [orders, isSupplier]
  );

  const partyGroups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; totalDebt: number; totalOriginal: number; vouchers: OrderRecord[] }
    >();
    debtOrders.forEach((o) => {
      const name = String(o.voucher?.customerName || 'Not Register').trim() || 'Not Register';
      if (!map.has(name)) {
        map.set(name, { name, totalDebt: 0, totalOriginal: 0, vouchers: [] });
      }
      const g = map.get(name)!;
      g.totalDebt += Number(o.voucher?.balanceAmount) || 0;
      g.totalOriginal += Number(o.voucher?.totalAmount) || 0;
      g.vouchers.push(o);
    });

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((g) => !q || g.name.toLowerCase().includes(q))
      .sort((a, b) => b.totalDebt - a.totalDebt);
  }, [debtOrders, search]);

  const totalDebtAll = useMemo(
    () => partyGroups.reduce((s, g) => s + g.totalDebt, 0),
    [partyGroups]
  );
  const voucherCount = useMemo(
    () => partyGroups.reduce((s, g) => s + g.vouchers.length, 0),
    [partyGroups]
  );

  const activePartyGroup = useMemo(
    () => (selectedParty ? partyGroups.find((g) => g.name === selectedParty) || null : null),
    [partyGroups, selectedParty]
  );

  const handleRepaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    setSaving(true);
    const res = await repayVoucherDebt({
      session,
      order: repayTarget,
      repayAmount: Number(repayAmount) || 0,
    });
    setSaving(false);

    if (res.ok) {
      setRepayTarget(null);
      setRepayAmount('');
      await onRefresh();
      onNotice(
        `အကြွေး ${fmtMoney(res.actualRepay)} ပေးချေပြီးပါပြီ (ကျန်: ${fmtMoney(res.newBalance)})`,
        'success'
      );
    } else {
      onNotice(res.message || 'ငွေဆပ်၍ မရပါ', 'error');
    }
  };

  // Repay screen (inline APK-style view)
  if (repayTarget && Boolean(repayTarget.voucher?.isPurchase) === isSupplier) {
    const v = repayTarget.voucher;
    const rNo = v.receiptNo || repayTarget.clientOrderId || '-';
    const totalAmt = Number(v.totalAmount) || 0;
    const paidAmt = Number(v.paidAmount) || 0;
    const bal = Math.max(0, Number(v.balanceAmount) || 0);

    return (
      <div className="max-w-xl mx-auto space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shadow-2xs">
          <button
            type="button"
            onClick={() => setRepayTarget(null)}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold flex items-center gap-1.5 min-h-[42px]"
          >
            ← နောက်သို့
          </button>
          <div className="text-right min-w-0">
            <div className="text-[11px] font-bold text-[#3B1F9F]">အကြွေးငွေပေးချေရန်</div>
            <div className="font-mono font-bold text-xs sm:text-sm text-slate-900 truncate">#{rNo}</div>
          </div>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 bg-[#F0ECFC] border-b border-[#D3C2FE] flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#3B1F9F]">{v.customerName || 'Not Register'}</div>
              <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                {formatDateTimeDisplay(v.timestamp || repayTarget.createdAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectOrder(repayTarget)}
              className="px-3 py-1.5 rounded-xl bg-white border border-[#D3C2FE] text-xs font-bold text-[#3B1F9F]"
            >
              ဘောက်ချာကြည့်ရန် ↗
            </button>
          </div>

          <form onSubmit={handleRepaySubmit} className="p-5 space-y-4 text-xs sm:text-sm">
            <div className="space-y-2 tabular-nums">
              <div className="bg-[#F2F0F7] rounded-xl px-4 py-2.5 flex justify-between font-bold text-slate-700">
                <span>စုစုပေါင်း ကျသင့်ငွေ :</span>
                <span>{fmtMoney(totalAmt)}</span>
              </div>
              <div className="bg-[#F2F0F7] rounded-xl px-4 py-2.5 flex justify-between font-bold text-emerald-700">
                <span>ပေးပြီးငွေ :</span>
                <span>{fmtMoney(paidAmt)}</span>
              </div>
              <div className="bg-rose-50 rounded-xl px-4 py-2.5 flex justify-between font-extrabold text-rose-700 border border-rose-200">
                <span>လက်ရှိကျန်ငွေ :</span>
                <span>{fmtMoney(bal)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ပေးချေမည့် ငွေပမာဏ ({currency}) *
              </label>
              <input
                type="number"
                min={1}
                max={bal}
                step="any"
                required
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                placeholder="0"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 text-base font-extrabold text-[#3B1F9F] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#3B1F9F]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRepayAmount(String(bal))}
                className="px-3.5 py-2 rounded-xl bg-[#F0ECFC] hover:bg-[#D3C2FE] text-[#3B1F9F] text-xs font-bold tabular-nums"
              >
                အပြည့် ({bal.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => setRepayAmount(String(Math.round(bal / 2)))}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold tabular-nums"
              >
                တစ်ဝက် ({Math.round(bal / 2).toLocaleString()})
              </button>
            </div>

            <div className="pt-2 flex gap-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-sm shadow-sm"
              >
                {saving ? 'သိမ်းနေသည်...' : '✓ ငွေဆပ်မည်'}
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  // Party detail inline screen
  if (selectedParty) {
    const vouchers = activePartyGroup?.vouchers || [];
    const totalDebt = activePartyGroup?.totalDebt || 0;

    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shadow-2xs">
          <button
            type="button"
            onClick={() => {
              setRepayTarget(null);
              setSelectedParty(null);
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold flex items-center gap-1.5 min-h-[42px]"
          >
            ← နောက်သို့
          </button>
          <div className="text-right min-w-0">
            <div className="text-[11px] font-semibold text-slate-500">
              {isSupplier ? 'ကုန်သွင်းသူ အကြွေးအသေးစိတ်' : 'ဈေးဝယ်သူ အကြွေးအသေးစိတ်'}
            </div>
            <div className="font-bold text-sm sm:text-base text-slate-900 truncate">{selectedParty}</div>
          </div>
        </div>

        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-rose-50 border-b border-rose-100 flex items-center justify-between text-xs sm:text-sm font-bold text-rose-800 tabular-nums">
            <span>စုစုပေါင်း ကျန်ငွေ</span>
            <span className="text-base sm:text-lg">{fmtMoney(totalDebt)}</span>
          </div>

          <div className="p-4 sm:p-5 space-y-3">
            {vouchers.length === 0 ? (
              <div className="text-center py-10 text-xs sm:text-sm text-slate-400">
                အကြွေးအားလုံး ပေးချေပြီးပါပြီ။
              </div>
            ) : (
              vouchers.map((o) => {
                const v = o.voucher;
                const rNo = v.receiptNo || o.clientOrderId;
                return (
                  <div
                    key={o.clientOrderId}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectOrder(o)}
                        className="font-mono font-bold text-sm text-[#3B1F9F] hover:underline"
                      >
                        {rNo} ↗
                      </button>
                      <span className="text-slate-500 tabular-nums">
                        {formatDateTimeDisplay(v.timestamp || o.createdAt)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs bg-white p-2.5 rounded-xl border border-slate-200 tabular-nums">
                      <div>
                        စုစုပေါင်း
                        <br />
                        <b>{fmtMoney(v.totalAmount)}</b>
                      </div>
                      <div>
                        ပေးပြီး
                        <br />
                        <b className="text-emerald-700">{fmtMoney(v.paidAmount)}</b>
                      </div>
                      <div>
                        ကျန်ငွေ
                        <br />
                        <b className="text-rose-600">{fmtMoney(v.balanceAmount)}</b>
                      </div>
                    </div>
                    {v.note && (
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 whitespace-pre-line">
                        {v.note}
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectOrder(o)}
                        className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs"
                      >
                        🧾 ဘောက်ချာ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepayTarget(o);
                          setRepayAmount(String(Math.max(0, Number(v.balanceAmount) || 0)));
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                      >
                        💵 ငွေဆပ်ရန်
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    );
  }

  // Main grouped debt list
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-bold text-base sm:text-lg text-slate-900">
            {isSupplier ? 'ကုန်သွင်းသူ အကြွေးစာရင်း (ပေးရန်)' : 'ဈေးဝယ်သူ အကြွေးစာရင်း (ရရန်)'}
          </h2>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 tabular-nums">
            စုစုပေါင်း: {fmtMoney(totalDebtAll)}
          </span>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 tabular-nums">
            {partyGroups.length} ဦး • ပြေစာ {voucherCount} စောင်
          </span>
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`${isSupplier ? 'ကုန်သွင်းသူ' : 'ဈေးဝယ်သူ'} အမည်ရှာရန်...`}
          className="w-full sm:w-64 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <div className="p-4 sm:p-6">
        {partyGroups.length === 0 ? (
          <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
            {isSupplier
              ? 'ပေးရန်ကျန်ရှိသည့် ကုန်သွင်းသူ အကြွေးစာရင်း မရှိပါ။'
              : 'ရရန်ကျန်ရှိသည့် ဈေးဝယ်သူ အကြွေးစာရင်း မရှိပါ။'}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {partyGroups.map((g) => (
              <button
                key={g.name}
                type="button"
                onClick={() => {
                  setRepayTarget(null);
                  setSelectedParty(g.name);
                  window.scrollTo(0, 0);
                }}
                className="w-full text-left p-4 flex items-center justify-between gap-3 hover:bg-rose-50/40 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl ${
                      isSupplier ? 'bg-purple-50 text-purple-700' : 'bg-amber-50 text-amber-700'
                    } flex items-center justify-center font-bold shrink-0`}
                  >
                    {isSupplier ? '🏭' : '👤'}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate">{g.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      အကြွေးကျန် ပြေစာ {g.vouchers.length} စောင်
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="font-bold text-sm sm:text-base text-rose-600">{fmtMoney(g.totalDebt)}</div>
                  <div className="text-[11px] text-indigo-600 font-semibold">အသေးစိတ် / ငွေဆပ် ›</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
