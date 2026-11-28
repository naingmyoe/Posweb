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
  const expText = session.expiresAt > 0 ? dateKeyFromMs(session.expiresAt) : 'Unlimited / Active';
  const isCashier = String(session.role || '').toUpperCase() === 'CASHIER';

  const copyJoinCode = () => {
    if (!session.joinCode) return;
    navigator.clipboard?.writeText(session.joinCode).then(
      () => onNotice(`Join Code (${session.joinCode}) ကို Copy ကူးပြီးပါပြီ။`, 'success'),
      () => {}
    );
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-lg text-slate-900">
              {session.businessName || session.username || 'UN Mobile POS'}
            </h2>
            <p className="text-xs text-slate-500">
              {session.username || ''} • {session.phoneNo || ''}
            </p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
            {session.role || 'ADMIN'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200 tabular-nums">
          <div>
            <span className="text-slate-500">လုပ်ငန်းအမျိုးအစား:</span>{' '}
            <b>{session.businessType || '-'}</b>
          </div>
          <div>
            <span className="text-slate-500">လိပ်စာ:</span> <b>{session.address || '-'}</b>
          </div>
          <div>
            <span className="text-slate-500">သက်တမ်းကုန်ရက်:</span> <b>{expText}</b>
          </div>
          <div>
            <span className="text-slate-500">ကျန်ရက်:</span>{' '}
            <b className="text-emerald-700">
              {session.daysLeft > 0 ? `${session.daysLeft} ရက်` : 'Active'}
            </b>
          </div>
          {session.joinCode && (
            <div className="sm:col-span-2 flex items-center justify-between bg-white p-2.5 rounded-lg border border-slate-200">
              <span>
                Join Code: <b className="font-mono text-indigo-700">{session.joinCode}</b>
              </span>
              <button
                type="button"
                onClick={copyJoinCode}
                className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold"
              >
                Copy
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          {onNavigate && (
            <>
              {!isCashier && (
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold"
                >
                  👥 Accounts စီမံရန်
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
              >
                ⚙️ Settings သို့သွားရန်
              </button>
            </>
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
  );
};
