import React, { useEffect, useState } from 'react';
import { extractOrderItemsSafe, fmtMoney, formatDateTimeDisplay, getCurrencySymbol, normalizePaymentLabel } from '../lib/format';
import { idbPut } from '../lib/idb';
import { getThermalPrinterState, printReceiptSmart } from '../lib/printer';
import { deletePosOrderRecord, fetchSingleVoucherDetailsFromServer } from '../lib/sync';
import type { ConfirmModalState, OrderRecord, UserSession } from '../types';

interface ReceiptDetailPageProps {
  order: OrderRecord;
  session: UserSession;
  readOnlyBranch?: boolean;
  onBack: () => void;
  onEditOrder: (order: OrderRecord) => void;
  onDeleted: () => Promise<void>;
  onUpdatedOrder: (order: OrderRecord) => void;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (cfg: Omit<ConfirmModalState, 'open'>) => void;
}

export const ReceiptDetailPage: React.FC<ReceiptDetailPageProps> = ({
  order,
  session,
  readOnlyBranch = false,
  onBack,
  onEditOrder,
  onDeleted,
  onUpdatedOrder,
  onNotice,
  onConfirm,
}) => {
  const [loadingItems, setLoadingItems] = useState(false);
  const btState = getThermalPrinterState();
  const currency = getCurrencySymbol();
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';

  useEffect(() => {
    let active = true;
    const loadMissingItems = async () => {
      if (readOnlyBranch || (order.items && order.items.length > 0) || !navigator.onLine) return;
      setLoadingItems(true);
      const fetched = await fetchSingleVoucherDetailsFromServer(session, order.voucher.receiptNo);
      if (active && fetched && fetched.length > 0) {
        const updated: OrderRecord = { ...order, items: fetched };
        await idbPut('orders', updated).catch(() => {});
        onUpdatedOrder(updated);
      }
      if (active) setLoadingItems(false);
    };
    loadMissingItems();
    return () => {
      active = false;
    };
  }, [order.clientOrderId]);

  const v = order.voucher;
  const isPurchase = Boolean(v.isPurchase);
  const rNo = v.receiptNo || order.clientOrderId || '';
  const ts = Number(v.timestamp || order.createdAt || 0);
  const items = extractOrderItemsSafe(order);
  const disc = Number(v.discount) || 0;
  const fee = Number(v.fee) || 0;
  const totalAmt = Number(v.totalAmount) || 0;
  const subTotal = Math.max(0, totalAmt + disc - fee);
  const paidAmt = Number(v.paidAmount ?? totalAmt) || 0;
  const changeAmt = Number(v.changeAmount) || 0;
  const balAmt = Number(v.balanceAmount) || 0;

  const handleEdit = () => {
    onConfirm({
      title: isPurchase ? 'အဝယ်ဘောင်ချာ ပြင်ဆင်မည်' : 'အရောင်းဘောင်ချာ ပြင်ဆင်မည်',
      message: `ပြေစာ #${rNo} ကို ပြင်ဆင်မှာ သေချာပါသလား?`,
      confirmLabel: 'ပြင်မည်',
      cancelLabel: 'မပြင်တော့ပါ',
      destructive: false,
      onConfirm: () => {
        onEditOrder(order);
      },
    });
  };

  const handleDelete = () => {
    onConfirm({
      title: 'ပြေစာ ဖျက်မည်',
      message: `ပြေစာ #${rNo} ကို ဖျက်မှာ သေချာပါသလား? (Stock များကို ပြန်ညှိပေးပါမည်)`,
      confirmLabel: 'ဖျက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        await deletePosOrderRecord({ session, order });
        await onDeleted();
        onNotice(`ပြေစာ #${rNo} ကို ဖျက်ပြီးပါပြီ`, 'success');
        onBack();
      },
    });
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Top Action Bar (APK ReceiptDetailScreen Header) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold flex items-center gap-1.5 shrink-0 min-h-[42px]"
          >
            ← နောက်သို့
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-slate-900">
                {isPurchase ? '🛍️ အဝယ်ပြေစာ' : '🧾 ပြေစာ'}
              </span>
              {order.branchName && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F0ECFC] text-[#3B1F9F]">
                  🏬 {order.branchName}
                </span>
              )}
            </div>
            <div className="font-mono text-xs text-slate-500 truncate">#{rNo}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() =>
              printReceiptSmart(order, {
                session,
                onNotice: (msg, isErr) => onNotice(msg, isErr ? 'error' : 'success'),
              })
            }
            className="px-3.5 py-2 rounded-xl bg-[#3B1F9F] hover:bg-[#2E1680] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 min-h-[42px] shadow-2xs"
          >
            🖨️ {btState.connected ? 'BT Print' : 'Print'}
          </button>

          {!readOnlyBranch && !isCashier && (
            <>
              <button
                type="button"
                onClick={handleEdit}
                className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs sm:text-sm font-bold border border-amber-200 min-h-[42px]"
              >
                ✏️ ပြင်ရန်
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs sm:text-sm font-bold border border-rose-200 min-h-[42px]"
              >
                🗑️ ဖျက်မည်
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Receipt Paper Card (APK ReceiptDetailScreen Body) */}
      <article className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Centered Total Hero */}
        <div className="px-6 py-6 sm:py-8 text-center border-b border-slate-200 bg-gradient-to-b from-[#F0ECFC]/60 to-white">
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight tabular-nums">
            {fmtMoney(totalAmt)}
          </div>
          <div className="text-xs font-semibold text-slate-500 mt-1">စုစုပေါင်း ကျသင့်ငွေ</div>
          <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold tabular-nums ${
                balAmt > 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {balAmt > 0 ? `အကြွေး • ကျန်ငွေ ${fmtMoney(balAmt)}` : '✓ ငွေရှင်းပြီး (Paid)'}
            </span>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
              {normalizePaymentLabel(v.paymentMethod)}
            </span>
          </div>
        </div>

        {/* Metadata Section */}
        <div className="px-5 sm:px-7 py-4 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
          <div className="flex justify-between sm:block">
            <span className="text-slate-500 sm:block sm:text-xs">ရက်စွဲ နှင့် အချိန်</span>
            <span className="font-bold text-slate-900 tabular-nums">{formatDateTimeDisplay(ts)}</span>
          </div>
          <div className="flex justify-between sm:block">
            <span className="text-slate-500 sm:block sm:text-xs">
              {isPurchase ? 'ကုန်သွင်းသူ (Supplier)' : 'ဈေးဝယ်သူ (Customer)'}
            </span>
            <span className="font-bold text-slate-900">{v.customerName || 'Not Register'}</span>
          </div>
          <div className="flex justify-between sm:block">
            <span className="text-slate-500 sm:block sm:text-xs">စာရင်းသွင်းသူ (Cashier)</span>
            <span className="font-bold text-slate-900">{v.cashierName || '-'}</span>
          </div>
          <div className="flex justify-between sm:block">
            <span className="text-slate-500 sm:block sm:text-xs">ပြေစာနံပါတ်</span>
            <span className="font-mono font-bold text-[#3B1F9F]">#{rNo}</span>
          </div>
        </div>

        {/* Itemized Rows (APK Header: အမည် | ဈေးနှုန်း | သင့်ငွေ) */}
        <div className="px-5 sm:px-7 py-3 bg-slate-50/80 border-b border-slate-200 grid grid-cols-12 gap-2 text-xs font-bold text-slate-600">
          <div className="col-span-6">အမည် ({items.length} မျိုး)</div>
          <div className="col-span-3 text-right">ဈေးနှုန်း</div>
          <div className="col-span-3 text-right">သင့်ငွေ</div>
        </div>

        <div className="divide-y divide-slate-100">
          {loadingItems ? (
            <div className="p-8 text-center text-[#3B1F9F] font-semibold text-sm">
              ပစ္စည်းအသေးစိတ် ဆွဲယူနေပါသည်...
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">ပစ္စည်းအသေးစိတ် မရှိပါ</div>
          ) : (
            items.map((it, idx) => {
              const qty = Number(it.quantity) || 1;
              const price = isPurchase
                ? Number(it.purchasePrice || it.sellingPrice || 0)
                : Number(it.sellingPrice || 0);
              const lineTotal = Number(it.lineTotal) || qty * price;
              return (
                <div
                  key={`${it.productId}_${idx}`}
                  className="px-5 sm:px-7 py-3.5 grid grid-cols-12 gap-2 items-center hover:bg-slate-50/60"
                >
                  <div className="col-span-6 min-w-0">
                    <div className="font-bold text-xs sm:text-sm text-slate-900 break-words">
                      {idx + 1}. {it.productName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {qty} {it.unitName}
                    </div>
                  </div>
                  <div className="col-span-3 text-right text-xs text-slate-600 font-medium tabular-nums">
                    {price.toLocaleString()} {currency}
                  </div>
                  <div className="col-span-3 text-right font-bold text-xs sm:text-sm text-slate-900 tabular-nums">
                    {fmtMoney(lineTotal)}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Totals Summary */}
        <div className="px-5 sm:px-7 py-4 bg-slate-50 border-t border-slate-200 space-y-2 text-xs sm:text-sm tabular-nums">
          {(disc > 0 || fee > 0) && (
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{fmtMoney(subTotal)}</span>
            </div>
          )}
          {disc > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>လျှော့ဈေး (Discount)</span>
              <span className="text-rose-600">-{fmtMoney(disc)}</span>
            </div>
          )}
          {fee > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>ဝန်ဆောင်ခ (Fee)</span>
              <span>+{fmtMoney(fee)}</span>
            </div>
          )}
          <div className="flex justify-between text-base sm:text-lg font-extrabold pt-2 border-t border-slate-200">
            <span className="text-slate-900">စုစုပေါင်း ကျသင့်ငွေ</span>
            <span className="text-[#3B1F9F]">{fmtMoney(totalAmt)}</span>
          </div>
          <div className="flex justify-between items-center text-emerald-700 font-bold">
            <span>ပေးပြီးငွေ (Paid)</span>
            <span>{fmtMoney(paidAmt)}</span>
          </div>
          <div
            className={`flex justify-between items-center font-bold ${
              balAmt > 0 ? 'text-rose-600' : 'text-slate-600'
            }`}
          >
            <span>ကျန်ငွေ (Balance)</span>
            <span>{fmtMoney(balAmt)}</span>
          </div>
          {changeAmt > 0 && (
            <div className="flex justify-between text-emerald-700 font-bold">
              <span>ပြန်အမ်းငွေ (Change)</span>
              <span>{fmtMoney(changeAmt)}</span>
            </div>
          )}
        </div>

        {v.note && (
          <div className="px-5 sm:px-7 py-3.5 bg-amber-50/60 border-t border-amber-200 text-slate-700 whitespace-pre-line text-xs sm:text-sm">
            <b>မှတ်ချက်:</b> {v.note}
          </div>
        )}

        <div className="px-5 sm:px-7 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>Cashier: {v.cashierName || '-'}</span>
          <span className="font-mono">#{rNo}</span>
        </div>
      </article>
    </div>
  );
};
