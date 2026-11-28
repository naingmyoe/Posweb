import React, { useMemo, useState } from 'react';
import { isProtectedPaymentMethod } from '../lib/format';
import {
  deleteBranchItem,
  deleteCustomerItem,
  deleteGroupItem,
  deletePaymentItem,
  deleteSupplierItem,
  deleteUnitItem,
  saveBranchItem,
  saveCustomerItem,
  saveGroupItem,
  savePaymentItem,
  saveSupplierItem,
  saveUnitItem,
} from '../lib/sync';
import type { ConfirmModalState, MasterItem, MasterStoreName, Product, UserSession } from '../types';

const UI_MASTER_CONFIGS: Record<
  MasterStoreName,
  {
    title: string;
    addBtnLabel: string;
    dialogAddTitle: string;
    dialogEditTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    hasContactFields: boolean;
    emptyText: string;
  }
> = {
  groups: {
    title: 'ကုန်ပစ္စည်း အမျိုးအစားများ',
    addBtnLabel: '+ အမျိုးအစား အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ကုန်ပစ္စည်း အမျိုးအစားအသစ် ထည့်ရန်',
    dialogEditTitle: 'ကုန်ပစ္စည်း အမျိုးအစား ပြင်ဆင်ရန်',
    nameLabel: 'အမျိုးအစား အမည် *',
    namePlaceholder: 'အမျိုးအစား အမည်',
    hasContactFields: false,
    emptyText: 'ကုန်ပစ္စည်း အမျိုးအစား မရှိသေးပါ။',
  },
  units: {
    title: 'ယူနစ်များ',
    addBtnLabel: '+ ယူနစ် အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ယူနစ်အသစ် ထည့်ရန်',
    dialogEditTitle: 'ယူနစ် ပြင်ဆင်ရန်',
    nameLabel: 'ယူနစ် အမည် *',
    namePlaceholder: 'ယူနစ် အမည်',
    hasContactFields: false,
    emptyText: 'ယူနစ် မရှိသေးပါ။',
  },
  payments: {
    title: 'ငွေပေးချေမှုများ',
    addBtnLabel: '+ ငွေပေးချေမှု အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ငွေပေးချေမှုအသစ် ထည့်ရန်',
    dialogEditTitle: 'ငွေပေးချေမှု ပြင်ဆင်ရန်',
    nameLabel: 'ငွေပေးချေမှု အမည် *',
    namePlaceholder: 'ငွေပေးချေမှု အမည်',
    hasContactFields: false,
    emptyText: 'ငွေပေးချေမှု မရှိသေးပါ။',
  },
  customers: {
    title: 'ဈေးဝယ်သူများ',
    addBtnLabel: '+ ဈေးဝယ်သူ အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ဈေးဝယ်သူအသစ် ထည့်ရန်',
    dialogEditTitle: 'ဈေးဝယ်သူ အချက်အလက် ပြင်ဆင်ရန်',
    nameLabel: 'ဈေးဝယ်သူ အမည် *',
    namePlaceholder: 'ဈေးဝယ်သူ အမည်',
    hasContactFields: true,
    emptyText: 'ဈေးဝယ်သူ စာရင်း မရှိသေးပါ။',
  },
  suppliers: {
    title: 'ကုန်သွင်းသူများ',
    addBtnLabel: '+ ကုန်သွင်းသူ အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ကုန်သွင်းသူအသစ် ထည့်ရန်',
    dialogEditTitle: 'ကုန်သွင်းသူ အချက်အလက် ပြင်ဆင်ရန်',
    nameLabel: 'ကုန်သွင်းသူ / ကုမ္ပဏီ အမည် *',
    namePlaceholder: 'ကုန်သွင်းသူ အမည်',
    hasContactFields: true,
    emptyText: 'ကုန်သွင်းသူ စာရင်း မရှိသေးပါ။',
  },
  branches: {
    title: 'ဆိုင်ခွဲများ',
    addBtnLabel: '+ ဆိုင်ခွဲ အသစ်ထည့်ရန်',
    dialogAddTitle: '+ ဆိုင်ခွဲအသစ် ထည့်ရန်',
    dialogEditTitle: 'ဆိုင်ခွဲ အချက်အလက် ပြင်ဆင်ရန်',
    nameLabel: 'ဆိုင်ခွဲ အမည် *',
    namePlaceholder: 'ဆိုင်ခွဲ အမည်',
    hasContactFields: true,
    emptyText: 'ဆိုင်ခွဲ စာရင်း မရှိသေးပါ။',
  },
};

interface MasterCrudPageProps {
  storeName: MasterStoreName;
  session: UserSession;
  items: MasterItem[];
  products?: Product[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (cfg: Omit<ConfirmModalState, 'open'>) => void;
}

export const MasterCrudPage: React.FC<MasterCrudPageProps> = ({
  storeName,
  session,
  items,
  products = [],
  onRefresh,
  onNotice,
  onConfirm,
}) => {
  const cfg = UI_MASTER_CONFIGS[storeName];
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItem | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.phone || '').toLowerCase().includes(q) ||
        (it.address || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const openModal = (item: MasterItem | null) => {
    setEditingItem(item);
    setName(item?.name || '');
    setPhone(item?.phone || '');
    setAddress(item?.address || '');
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload: Partial<MasterItem> = {
      id: editingItem?.id,
      numericId: editingItem?.numericId,
      createdAt: editingItem?.createdAt,
      name: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
    };

    let res: { ok: boolean; message?: string; cloudSynced?: boolean } = { ok: false };
    if (storeName === 'groups') res = await saveGroupItem(payload, session);
    else if (storeName === 'units') res = await saveUnitItem(payload, session);
    else if (storeName === 'payments') res = await savePaymentItem(payload, session);
    else if (storeName === 'customers') res = await saveCustomerItem(payload, session);
    else if (storeName === 'suppliers') res = await saveSupplierItem(payload, session);
    else if (storeName === 'branches') res = await saveBranchItem(payload);

    setSaving(false);
    if (res.ok) {
      setDialogOpen(false);
      await onRefresh();
      onNotice(res.cloudSynced ? 'သိမ်းဆည်းပြီး Cloud Sync လုပ်ပြီးပါပြီ' : 'သိမ်းဆည်းပြီးပါပြီ', 'success');
    } else {
      onNotice(res.message || 'သိမ်းဆည်း၍မရပါ', 'error');
    }
  };

  const handleDelete = (item: MasterItem) => {
    if (storeName === 'payments' && isProtectedPaymentMethod(item.name)) {
      onNotice('Cash နှင့် Credit သည် Default ငွေပေးချေမှု ဖြစ်သောကြောင့် ဖျက်ခွင့် မရှိပါ', 'warning');
      return;
    }
    onConfirm({
      title: 'ဖျက်မည်',
      message: `"${item.name}" ကို ဖျက်မှာ သေချာပါသလား?`,
      confirmLabel: 'ဖျက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        setDialogOpen(false);
        let res: { ok: boolean; message?: string } = { ok: true };
        if (storeName === 'groups') res = await deleteGroupItem(item.id, session, item.name);
        else if (storeName === 'units') res = await deleteUnitItem(item.id, session, item.name);
        else if (storeName === 'payments') res = await deletePaymentItem(item.id, session, item.name);
        else if (storeName === 'customers') res = await deleteCustomerItem(item.id, session, item.name);
        else if (storeName === 'suppliers') res = await deleteSupplierItem(item.id, session, item.name);
        else if (storeName === 'branches') res = await deleteBranchItem(item.id);

        await onRefresh();
        if (res.ok) {
          onNotice(`"${item.name}" ကို ဖျက်ပြီးပါပြီ`, 'success');
        } else {
          onNotice(res.message || 'ဖျက်၍မရပါ', 'error');
        }
      },
    });
  };

  return (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">{cfg.title}</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 tabular-nums">
              {filtered.length} ခု
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ရှာရန်..."
              className="flex-1 sm:w-60 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => openModal(null)}
              className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-2xs transition shrink-0"
            >
              {cfg.addBtnLabel}
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {filtered.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
              {cfg.emptyText}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filtered.map((item) => {
                const isDefaultPayment = storeName === 'payments' && isProtectedPaymentMethod(item.name);
                const productCountInGroup =
                  storeName === 'groups'
                    ? products.filter(
                        (p) =>
                          String(p.groupName || '').trim().toLowerCase() ===
                          String(item.name || '').trim().toLowerCase()
                      ).length
                    : null;
                return (
                  <div key={item.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">{item.name}</span>
                        {productCountInGroup !== null && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 tabular-nums">
                            ပစ္စည်း {productCountInGroup} မျိုး
                          </span>
                        )}
                      </div>
                      {cfg.hasContactFields && (item.phone || item.address) && (
                        <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-4">
                          {item.phone && <span>📞 {item.phone}</span>}
                          {item.address && <span>📍 {item.address}</span>}
                        </div>
                      )}
                    </div>
                    {!isDefaultPayment && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="px-3 py-2 sm:py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold border border-amber-200"
                        >
                          ပြင်ရန်
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="px-3 py-2 sm:py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200"
                        >
                          🗑️ ဖျက်မည်
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {dialogOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <h3 className="font-bold text-base text-slate-900">
                {editingItem ? cfg.dialogEditTitle : cfg.dialogAddTitle}
              </h3>
              <div className="flex items-center gap-1.5">
                {editingItem && (
                  <button
                    type="button"
                    onClick={() => handleDelete(editingItem)}
                    title="ဖျက်မည်"
                    className="w-9 h-9 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center transition"
                  >
                    🗑️
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="w-9 h-9 rounded-lg hover:bg-slate-200/70 text-slate-600 font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{cfg.nameLabel}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={cfg.namePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {cfg.hasContactFields && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">ဖုန်းနံပါတ် (Phone)</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="ဖုန်းနံပါတ်"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">လိပ်စာ (Address)</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="လိပ်စာ"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm transition disabled:opacity-50"
                >
                  {saving ? 'သိမ်းနေသည်...' : editingItem ? 'ပြင်ဆင်ချက် သိမ်းမည်' : 'သိမ်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
