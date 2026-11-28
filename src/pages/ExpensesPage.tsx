import React, { useEffect, useMemo, useState } from 'react';
import {
  buildUniquePaymentOptions,
  dateKeyFromMs,
  fmtMoney,
  getCurrencySymbol,
  normalizePaymentLabel,
} from '../lib/format';
import {
  deleteExpenseCategoryItem,
  deleteExpenseRecord,
  saveExpenseCategoryItem,
  saveExpenseRecord,
} from '../lib/sync';
import type {
  ConfirmModalState,
  ExpenseCategory,
  ExpenseRecord,
  MasterItem,
  UserSession,
} from '../types';

interface ExpensesPageProps {
  mode: 'expenses' | 'categories';
  session: UserSession;
  expenses: ExpenseRecord[];
  categories: ExpenseCategory[];
  payments: MasterItem[];
  openCreateSignal?: number;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (cfg: Omit<ConfirmModalState, 'open'>) => void;
}

export const ExpensesPage: React.FC<ExpensesPageProps> = ({
  mode,
  session,
  expenses,
  categories,
  payments,
  openCreateSignal = 0,
  onRefresh,
  onNotice,
  onConfirm,
}) => {
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const currency = getCurrencySymbol();

  // Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<ExpenseRecord | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expPay, setExpPay] = useState('Cash');
  const [expDate, setExpDate] = useState(dateKeyFromMs());
  const [expNote, setExpNote] = useState('');

  // Category Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<ExpenseCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [saving, setSaving] = useState(false);

  const categoryDropdownOptions = useMemo(() => {
    const names = categories.map((c) => String(c.name || '').trim()).filter(Boolean);
    if (expCategory && !names.some((n) => n.toLowerCase() === expCategory.toLowerCase())) {
      names.push(expCategory);
    }
    if (names.length === 0) {
      names.push('အထွေထွေ');
    }
    return Array.from(new Set(names));
  }, [categories, expCategory]);

  const paymentDropdownOptions = useMemo(
    () => buildUniquePaymentOptions(['Cash', ...payments.map((pm) => pm.name), expPay], false),
    [payments, expPay]
  );

  const openExpenseModal = (exp: ExpenseRecord | null) => {
    setEditingExp(exp);
    setExpTitle(exp?.title || '');
    setExpCategory(exp?.category || categories[0]?.name || 'အထွေထွေ');
    setExpAmount(exp ? String(exp.amount) : '');
    setExpPay(normalizePaymentLabel(exp?.paymentMethod || payments[0]?.name || 'Cash') || 'Cash');
    setExpDate(exp ? dateKeyFromMs(exp.createdAt) : dateKeyFromMs());
    setExpNote(exp?.note || '');
    setExpModalOpen(true);
  };

  useEffect(() => {
    if (mode === 'expenses' && openCreateSignal > 0) {
      openExpenseModal(null);
    }
  }, [openCreateSignal, mode]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return expenses;
    return expenses.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.note.toLowerCase().includes(q)
    );
  }, [expenses, search]);

  const filteredCats = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, search]);

  const totalExpenseAmount = useMemo(
    () => filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    [filteredExpenses]
  );

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveExpenseRecord({
      session,
      existingExpense: editingExp,
      title: expTitle,
      category: expCategory || expTitle,
      amount: Number(expAmount) || 0,
      paymentMethod: expPay,
      dateStr: expDate,
      note: expNote,
    });
    setSaving(false);

    if (res.ok) {
      setExpModalOpen(false);
      await onRefresh();
      onNotice(
        res.cloudSynced ? 'အသုံးစရိတ် သိမ်းပြီး Cloud Sync လုပ်ပြီးပါပြီ' : 'အသုံးစရိတ် သိမ်းဆည်းပြီးပါပြီ',
        'success'
      );
    } else {
      onNotice(res.message || 'သိမ်းဆည်း၍မရပါ', 'error');
    }
  };

  const handleDeleteExpense = (exp: ExpenseRecord) => {
    onConfirm({
      title: 'အသုံးစရိတ် ဖျက်မည်',
      message: `"${exp.title}" (${fmtMoney(exp.amount)}) ကို ဖျက်မှာ သေချာပါသလား?`,
      confirmLabel: 'ဖျက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        await deleteExpenseRecord({ session, expense: exp });
        await onRefresh();
        onNotice('အသုံးစရိတ် ဖျက်ပြီးပါပြီ', 'success');
      },
    });
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveExpenseCategoryItem({ id: editingCat?.id, name: catName }, session);
    setSaving(false);
    if (res.ok) {
      setCatModalOpen(false);
      await onRefresh();
      onNotice('ခေါင်းစဉ် သိမ်းဆည်းပြီးပါပြီ', 'success');
    } else {
      onNotice(res.message || 'သိမ်းဆည်း၍မရပါ', 'error');
    }
  };

  const handleDeleteCategory = (cat: ExpenseCategory) => {
    onConfirm({
      title: 'ခေါင်းစဉ် ဖျက်မည်',
      message: `"${cat.name}" ခေါင်းစဉ်ကို ဖျက်မှာ သေချာပါသလား?`,
      confirmLabel: 'ဖျက်မည်',
      cancelLabel: 'မလုပ်တော့ပါ',
      destructive: true,
      onConfirm: async () => {
        await deleteExpenseCategoryItem(cat.id, session, cat.name);
        await onRefresh();
        onNotice(`ခေါင်းစဉ် (${cat.name}) ကို ဖျက်ပြီးပါပြီ`, 'success');
      },
    });
  };

  if (mode === 'categories') {
    return (
      <>
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-bold text-base sm:text-lg text-slate-900">ကုန်ကျစရိတ် ခေါင်းစဉ်များ</h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 tabular-nums">
                {filteredCats.length} ခု
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ခေါင်းစဉ် ရှာရန်..."
                className="flex-1 sm:w-56 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  setEditingCat(null);
                  setCatName('');
                  setCatModalOpen(true);
                }}
                className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shrink-0"
              >
                + ခေါင်းစဉ် အသစ်ထည့်ရန်
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {filteredCats.length === 0 ? (
              <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
                ခေါင်းစဉ် မရှိသေးပါ။
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                {filteredCats.map((c) => {
                  const matched = expenses.filter(
                    (e) => String(e.category || '').trim().toLowerCase() === String(c.name || '').trim().toLowerCase()
                  );
                  const total = matched.reduce((s, e) => s + (Number(e.amount) || 0), 0);
                  return (
                    <div key={c.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">{c.name}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 tabular-nums">
                            {matched.length} ကြိမ်
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 tabular-nums">
                            {fmtMoney(total)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCat(c);
                            setCatName(c.name);
                            setCatModalOpen(true);
                          }}
                          className="px-3 py-2 sm:py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold border border-amber-200"
                        >
                          ပြင်ရန်
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(c)}
                          className="px-3 py-2 sm:py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200"
                        >
                          🗑️ ဖျက်မည်
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {catModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                <h3 className="font-bold text-sm text-slate-900">
                  {editingCat ? 'ခေါင်းစဉ် ပြင်ဆင်ရန်' : '+ ခေါင်းစဉ်အသစ် ထည့်ရန်'}
                </h3>
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleSaveCategory} className="p-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ခေါင်းစဉ်အမည် *</label>
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="ခေါင်းစဉ် အမည်"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setCatModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold text-slate-700"
                  >
                    မလုပ်တော့ပါ
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {saving ? 'သိမ်းနေသည်...' : 'သိမ်းမည်'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-bold text-base sm:text-lg text-slate-900">အသုံးစရိတ်စာရင်း</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 tabular-nums">
              စုစုပေါင်း: {fmtMoney(totalExpenseAmount)} ({filteredExpenses.length} ခု)
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="အသုံးစရိတ် ရှာရန်..."
              className="flex-1 sm:w-60 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              onClick={() => openExpenseModal(null)}
              className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-2xs transition shrink-0"
            >
              + အသုံးစရိတ် အသစ်ထည့်ရန်
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {filteredExpenses.length === 0 ? (
            <div className="text-center py-14 text-sm text-slate-400 rounded-2xl border border-slate-200">
              အသုံးစရိတ် မှတ်တမ်း မရှိသေးပါ။
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filteredExpenses.map((e) => {
                const id = String(e.expenseId);
                const isExpanded = !!expandedIds[id];
                const dt = new Date(Number(e.createdAt) || Date.now());
                const dateText = `${String(dt.getDate()).padStart(2, '0')}/${String(
                  dt.getMonth() + 1
                ).padStart(2, '0')}/${dt.getFullYear()}`;

                return (
                  <div key={id} className="p-3.5 hover:bg-slate-50/70 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-base shrink-0">
                          🧾
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-slate-900">{e.title}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700">
                              {e.category || 'General'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {dateText} • {e.paymentMethod || 'CASH'}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="font-bold text-sm sm:text-base text-rose-600 tabular-nums">
                          {fmtMoney(e.amount)}
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))}
                          className="text-[11px] font-semibold text-indigo-700 hover:underline mt-0.5"
                        >
                          {isExpanded ? 'Show Less ∧' : 'Show More ∨'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 p-2.5 rounded-xl">
                        <div className="text-slate-600">
                          {e.note ? (
                            <>
                              <b>မှတ်ချက်:</b> {e.note}
                            </>
                          ) : (
                            <span className="text-slate-400">မှတ်ချက် မရှိပါ</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openExpenseModal(e)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 font-bold border border-amber-200"
                          >
                            ✏️ ပြင်ရန်
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(e)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold"
                          >
                            🗑️ ဖျက်မည်
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {expModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <h3 className="font-bold text-base text-slate-900">
                {editingExp ? 'အသုံးစရိတ် ပြင်ဆင်ရန်' : '+ အသုံးစရိတ်အသစ် ထည့်ရန်'}
              </h3>
              <button
                type="button"
                onClick={() => setExpModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200/70 text-slate-600 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">အကြောင်းအရာ *</label>
                <input
                  type="text"
                  required
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="အကြောင်းအရာ"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ခေါင်းစဉ် (Category) *</label>
                  <select
                    required
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm bg-white"
                  >
                    {categoryDropdownOptions.map((catNameOpt) => (
                      <option key={catNameOpt} value={catNameOpt}>
                        {catNameOpt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    ငွေပမာဏ ({currency}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ငွေပေးချေမှု</label>
                  <select
                    value={expPay}
                    onChange={(e) => setExpPay(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm bg-white"
                  >
                    {paymentDropdownOptions.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ရက်စွဲ</label>
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">မှတ်ချက်</label>
                <input
                  type="text"
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder="မှတ်ချက်"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-sm"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setExpModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm transition disabled:opacity-50"
                >
                  {saving ? 'သိမ်းနေသည်...' : 'သိမ်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
