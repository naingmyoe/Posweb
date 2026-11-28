import React, { useEffect, useState } from 'react';
import {
  fetchLinkedCashiers,
  fetchLinkedManagers,
  joinCashierByCode,
  joinManagerByCode,
  removeCashierApi,
  removeManagerApi,
  toggleManagerStatusApi,
} from '../lib/api';
import type { ConfirmModalState, StaffAccount, UserSession } from '../types';

interface AccountsPageProps {
  session: UserSession;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onConfirm: (cfg: Omit<ConfirmModalState, 'open'>) => void;
}

export const AccountsPage: React.FC<AccountsPageProps> = ({ session, onNotice, onConfirm }) => {
  const role = String(session.role || 'ADMIN').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const isCashier = role === 'CASHIER';

  const [cashiers, setCashiers] = useState<StaffAccount[]>([]);
  const [managers, setManagers] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(false);

  const [joinMode, setJoinMode] = useState<'cashier' | 'manager' | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [togglingPhone, setTogglingPhone] = useState<string | null>(null);

  const loadAll = async () => {
    if (!navigator.onLine || isCashier) return;
    setLoading(true);
    const cRes = await fetchLinkedCashiers(session.phoneNo, session);
    if (cRes.ok) setCashiers(cRes.cashiers as StaffAccount[]);
    if (isAdmin) {
      const mRes = await fetchLinkedManagers(session.phoneNo, session);
      if (mRes.ok) setManagers(mRes.managers as StaffAccount[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, [session.phoneNo]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim();
    if (!code) return;
    if (!/^\d{6}$/.test(code)) {
      setJoinError('ဂဏန်း ၆ လုံးပါသော Join Code ထည့်ပါ');
      return;
    }
    const isMgr = joinMode === 'manager';
    setSubmitting(true);
    setJoinError('');
    const res = isMgr
      ? await joinManagerByCode(code, session.phoneNo, session)
      : await joinCashierByCode(code, session.phoneNo, session);
    setSubmitting(false);
    if (res.ok) {
      setJoinMode(null);
      setJoinCode('');
      onNotice(
        res.data?.message || (isMgr ? 'Manager ချိတ်ဆက်ပြီးပါပြီ။' : 'Cashier ချိတ်ဆက်ပြီးပါပြီ။'),
        'success'
      );
      await loadAll();
    } else {
      setJoinError(res.data?.message || 'Join Code မမှန်ကန်ပါ');
    }
  };

  const handleToggleManager = async (mgr: StaffAccount) => {
    const isOn = String(mgr.status || '').toLowerCase() === 'on';
    const nextStatus = isOn ? 'off' : 'on';
    setTogglingPhone(mgr.phoneNo);
    const res = await toggleManagerStatusApi(session.phoneNo, mgr.phoneNo, nextStatus, session);
    setTogglingPhone(null);
    if (res.ok) {
      onNotice(res.data?.message || 'Manager status ပြောင်းပြီးပါပြီ', 'success');
      await loadAll();
    } else {
      onNotice(res.data?.message || 'Status ပြောင်း၍ မရပါ', 'error');
    }
  };

  const handleRemoveManager = (mgr: StaffAccount) => {
    const mName = mgr.businessName || mgr.username || mgr.phoneNo;
    onConfirm({
      title: 'Remove Manager Account?',
      message: `"${mName}" (${mgr.phoneNo}) နှင့် ဆိုင်ခွဲ Data များကို ဖယ်ရှားမှာ သေချာပါသလား?`,
      confirmLabel: 'Remove',
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        const res = await removeManagerApi(session.phoneNo, mgr.phoneNo, session);
        if (res.ok) {
          onNotice(res.data?.message || 'Manager ဖယ်ရှားပြီးပါပြီ', 'success');
          await loadAll();
        } else {
          onNotice(res.data?.message || 'ဖယ်ရှား၍ မရပါ', 'error');
        }
      },
    });
  };

  const handleRemoveCashier = (c: StaffAccount) => {
    onConfirm({
      title: 'Remove Cashier Account?',
      message: `"${c.username}" (${c.phoneNo}) ကို ဖယ်ရှားမှာ သေချာပါသလား?`,
      confirmLabel: 'Remove',
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        const res = await removeCashierApi(session.phoneNo, c.phoneNo, session);
        if (res.ok) {
          onNotice(res.data?.message || 'Cashier ဖယ်ရှားပြီးပါပြီ', 'success');
          await loadAll();
        } else {
          onNotice(res.data?.message || 'ဖယ်ရှား၍ မရပါ', 'error');
        }
      },
    });
  };

  const totalShopAccounts = 1 + (isCashier ? 0 : cashiers.length);

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="font-bold text-base sm:text-lg text-slate-900">👥 အကောင့်များ</h2>
            <p className="text-xs text-slate-500">
              Cashier နှင့် Branch Manager အကောင့်များကို Join Code ဖြင့် ချိတ်ဆက်စီမံရန်
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!isCashier && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setJoinMode('cashier');
                    setJoinCode('');
                    setJoinError('');
                  }}
                  className="py-2 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs transition"
                >
                  + Cashier ထည့်ရန်
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setJoinMode('manager');
                      setJoinCode('');
                      setJoinError('');
                    }}
                    className="py-2 px-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-2xs transition"
                  >
                    + Manager ထည့်ရန်
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadAll}
                  disabled={loading}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold"
                >
                  {loading ? '⏳ ဖွင့်နေသည်...' : '🔄 ပြန်စစ်မည်'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-6">
          <div className={`grid grid-cols-1 ${isAdmin ? 'lg:grid-cols-12' : ''} gap-5 items-start`}>
            {/* Left / Main Column: Current Account + Cashiers */}
            <div className={`${isAdmin ? 'lg:col-span-6' : ''} space-y-4`}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-800">
                  {role === 'MANAGER' ? 'ဆိုင်ခွဲ' : 'ဆိုင်'}အတွင်း အကောင့် ({totalShopAccounts}) ခု
                </h3>
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{session.username || 'အသုံးပြုသူ'}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">
                      {role}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      ဖွင့်ထား
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    <span className="font-mono">{session.phoneNo || ''}</span>
                    {session.businessName && ` • 🏪 ${session.businessName}`}
                  </div>
                </div>
                <span className="text-[11px] font-bold text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-200">
                  လက်ရှိအကောင့်
                </span>
              </div>

              {!isCashier &&
                (cashiers.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 rounded-2xl border border-slate-200">
                    ချိတ်ဆက်ထားသော Cashier အကောင့် မရှိသေးပါ
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2.5">
                    {cashiers.map((c) => {
                      const isOn = String(c.status || '').toLowerCase() === 'on';
                      return (
                        <div
                          key={c.phoneNo}
                          className="p-3.5 rounded-2xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">{c.username}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                CASHIER
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isOn ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {isOn ? 'ဖွင့်ထား' : c.status || 'စောင့်ဆိုင်း'}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500">
                              <span className="font-mono">{c.phoneNo}</span>
                              {c.joinCode && (
                                <>
                                  {' '}
                                  • Code: <b className="font-mono">{c.joinCode}</b>
                                </>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveCashier(c)}
                            className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold shrink-0"
                          >
                            ဖယ်ရှားမည်
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
            </div>

            {/* Right Column: Branch Managers (Admin Only) */}
            {isAdmin && (
              <div className="lg:col-span-6 pt-3 lg:pt-0 border-t lg:border-t-0 lg:border-l border-slate-200 lg:pl-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-slate-800">
                    🏬 ဆိုင်ခွဲ Manager များ ({managers.length} ဆိုင်ခွဲ)
                  </h3>
                </div>
                {managers.length === 0 ? (
                  <div className="text-center py-8 px-4 text-xs text-slate-400 rounded-2xl border border-slate-200">
                    ချိတ်ဆက်ထားသော Branch Manager မရှိသေးပါ။ &quot;+ Manager ထည့်ရန်&quot; ကိုနှိပ်ပြီး ဂဏန်း ၆ လုံး Join Code ထည့်ပါ။
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2.5">
                    {managers.map((m) => {
                      const isOn = String(m.status || '').toLowerCase() === 'on';
                      const isBusyToggle = togglingPhone === m.phoneNo;
                      return (
                        <div
                          key={m.phoneNo}
                          className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">
                                {m.businessName || m.username}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isOn ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {isOn ? 'ဖွင့်ထား (ON)' : 'ပိတ်ထား (OFF)'}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap gap-x-3">
                              <span>👤 {m.username}</span>
                              <span className="font-mono">📞 {m.phoneNo}</span>
                              {m.joinCode && (
                                <span>
                                  Code: <b className="font-mono text-indigo-700">{m.joinCode}</b>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusyToggle}
                              onClick={() => handleToggleManager(m)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                isOn
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {isBusyToggle ? 'ပြောင်းနေသည်...' : isOn ? 'ပိတ်မည်' : 'ဖွင့်မည်'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveManager(m)}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                            >
                              ဖယ်ရှားမည်
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {joinMode && (
        <div className="fixed inset-0 z-[60] bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-900">
                👥 {joinMode === 'manager' ? 'Manager အကောင့်ထည့်ရန်' : 'Cashier အကောင့်ထည့်ရန်'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setJoinMode(null);
                  setJoinError('');
                }}
                className="w-8 h-8 rounded-lg hover:bg-slate-200 font-bold flex items-center justify-center"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleJoinSubmit} className="p-5 space-y-3.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                {joinMode === 'manager'
                  ? 'Manager Account မှ ထုတ်ပေးသော ၆ လုံး Code ကို ရိုက်ထည့်ပါ။ (Cashier Code ထည့်၍ မရပါ)'
                  : 'Cashier Account မှ ထုတ်ပေးသော ၆ လုံး Code ကို ရိုက်ထည့်ပါ။ (Manager Code ထည့်၍ မရပါ)'}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {joinMode === 'manager' ? 'Manager Join Code (6 digits)' : 'Cashier Join Code (6 digits)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setJoinError('');
                  }}
                  placeholder="Join Code"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-base tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {joinError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {joinError}
                </div>
              )}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setJoinMode(null);
                    setJoinError('');
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold"
                >
                  {submitting ? 'ချိတ်ဆက်နေသည်...' : joinMode === 'manager' ? 'Manager ချိတ်ဆက်မည်' : 'Cashier ချိတ်ဆက်မည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
