import React from 'react';
import { dateKeyFromMs } from '../lib/format';
import type { PageKey, UserSession } from '../types';

interface ProfilePageProps {
  session: UserSession;
  onNotice: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onNavigate?: (page: PageKey) => void;
  onLogout: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  session,
  onNotice,
  onNavigate,
  onLogout,
}) => {
  const expText = session.expiresAt > 0 ? dateKeyFromMs(session.expiresAt) : 'အကန့်အသတ်မရှိ (Active)';
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';

  const copyJoinCode = () => {
    if (!session.joinCode) return;
    navigator.clipboard?.writeText(session.joinCode).then(
      () => onNotice(`Join Code (${session.joinCode}) ကို Copy ကူးပြီးပါပြီ။`, 'success'),
      () => {}
    );
  };

  return (
    <div className="max-w-6xl mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        <section className="md:col-span-7 lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
            <div className="min-w-0">
              <h2 className="font-bold text-base sm:text-lg text-slate-900 truncate">
                {session.businessName || session.username || 'UN Mobile POS'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {session.username || ''} • {session.phoneNo || ''}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
              {session.role || 'ADMIN'}
            </span>
          </div>

          <div className="p-5 sm:p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200 tabular-nums">
              <div className="bg-white p-3 rounded-xl border border-slate-100">
                <div className="text-slate-500 text-[11px] mb-0.5">လုပ်ငန်းအမျိုးအစား</div>
                <b className="text-sm text-slate-900">{session.businessType || '-'}</b>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-100">
                <div className="text-slate-500 text-[11px] mb-0.5">လိပ်စာ</div>
                <b className="text-sm text-slate-900">{session.address || '-'}</b>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-100">
                <div className="text-slate-500 text-[11px] mb-0.5">သက်တမ်းကုန်ရက်</div>
                <b className="text-sm text-slate-900">{expText}</b>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-100">
                <div className="text-slate-500 text-[11px] mb-0.5">ကျန်ရက်</div>
                <b className="text-sm text-emerald-700">
                  {session.daysLeft > 0 ? `${session.daysLeft} ရက်` : 'အသုံးပြုနေဆဲ'}
                </b>
              </div>
            </div>
          </div>
        </section>

        <section className="md:col-span-5 lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <h3 className="font-bold text-sm sm:text-base text-slate-900">👤 ပရိုဖိုင် လုပ်ဆောင်ချက်များ</h3>
          </div>
          <div className="p-5 space-y-3 text-xs">
            {session.joinCode && (
              <div className="flex items-center justify-between bg-indigo-50/60 p-3.5 rounded-xl border border-indigo-200">
                <div>
                  <div className="text-[11px] text-slate-500">ချိတ်ဆက်ကုဒ် (Join Code)</div>
                  <b className="font-mono text-base text-indigo-700">{session.joinCode}</b>
                </div>
                <button
                  type="button"
                  onClick={copyJoinCode}
                  className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 font-bold"
                >
                  ကူးယူရန်
                </button>
              </div>
            )}

            {onNavigate && (
              <div className="grid grid-cols-1 gap-2">
                {!isCashier && (
                  <button
                    type="button"
                    onClick={() => onNavigate('accounts')}
                    className="w-full py-2.5 px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold text-left flex items-center justify-between"
                  >
                    <span>👥 အကောင့်များ စီမံရန်</span>
                    <span>›</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold text-left flex items-center justify-between"
                >
                  <span>⚙️ ဆက်တင်များသို့သွားရန်</span>
                  <span>›</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200"
            >
              🚪 အကောင့်ထွက်မည် (Logout)
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
