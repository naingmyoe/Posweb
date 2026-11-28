import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { loginUser, registerUser } from '../lib/api';
import { PWAInstallButton } from './PWAInstallButton';
import type { UserRole, UserSession } from '../types';

interface AuthViewProps {
  initialStatusMessage?: string;
  initialJoinCode?: string;
  onAuthenticated: (session: UserSession) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialStatusMessage = '',
  initialJoinCode = '',
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [phoneNo, setPhoneNo] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [regUsername, setRegUsername] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regBusinessType, setRegBusinessType] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regRole, setRegRole] = useState<UserRole>('ADMIN');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(initialStatusMessage);
  const [joinCodeBox, setJoinCodeBox] = useState(initialJoinCode);
  const [successMsg, setSuccessMsg] = useState('');

  const isRegister = tab === 'register';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setJoinCodeBox('');

    if (!phoneNo.trim() || !password) {
      setErrorMsg('ဖုန်းနံပါတ်နှင့် စကားဝှက် ဖြည့်သွင်းပါ');
      return;
    }

    setLoading(true);
    const res = await loginUser({ phoneNo: phoneNo.trim(), password });
    setLoading(false);

    if (res.ok && res.session) {
      onAuthenticated(res.session);
      return;
    }
    setErrorMsg(res.message || 'Login မအောင်မြင်ပါ');
    if (res.joinCode) setJoinCodeBox(res.joinCode);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setJoinCodeBox('');

    if (!phoneNo.trim() || !regUsername.trim() || !password) {
      setErrorMsg('ဖုန်းနံပါတ်၊ အသုံးပြုသူအမည်နှင့် စကားဝှက် မဖြစ်မနေ ဖြည့်ပါ');
      return;
    }

    setLoading(true);
    const res = await registerUser({
      phoneNo: phoneNo.trim(),
      username: regUsername.trim(),
      businessName: regBusinessName.trim(),
      businessType: regBusinessType.trim(),
      address: regAddress.trim(),
      role: regRole,
      password,
    });
    setLoading(false);

    if (res.ok && res.session) {
      if (res.status === 'on' && res.session.authToken) {
        onAuthenticated(res.session);
      } else {
        setSuccessMsg(res.message);
        if (res.session.joinCode) {
          setJoinCodeBox(res.session.joinCode);
        }
        setTab('login');
      }
      return;
    }
    setErrorMsg(res.message || 'အကောင့်ဖွင့်ခြင်း မအောင်မြင်ပါ');
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 bg-slate-100">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex justify-end mb-1 empty:hidden">
          <PWAInstallButton />
        </div>
        <div className="text-center mb-5">
          <img src="/icon.svg" alt="UN Mobile POS" className="w-14 h-14 rounded-2xl mx-auto mb-2.5 shadow-sm" />
          <h1 className="text-2xl font-bold text-indigo-700">UN Mobile Pos</h1>
          <p className="text-xs text-slate-500 mt-1">Web POS</p>
        </div>

        {(errorMsg || successMsg) && (
          <div
            className={`mb-4 p-3 rounded-xl border text-sm ${
              successMsg
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="font-semibold">
              {successMsg ? 'အခြေအနေ (Success)' : 'အခြေအနေ (notice)'}
            </div>
            <div className="mt-0.5 text-xs sm:text-sm">{successMsg || errorMsg}</div>
            {joinCodeBox && (
              <div className="mt-2 p-2 bg-white rounded-lg border border-amber-200 font-mono text-center text-base font-bold text-indigo-700">
                Join Code: {joinCodeBox}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl mb-5">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setErrorMsg('');
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition ${
              !isRegister ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            Login ဝင်ရန်
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg('');
            }}
            className={`py-2 rounded-lg text-sm font-semibold transition ${
              isRegister ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
            }`}
          >
            အကောင့်အသစ်ဖွင့်ရန်
          </button>
        </div>

        <form onSubmit={isRegister ? handleRegister : handleLogin} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ဖုန်းနံပါတ် (Phone No)</label>
            <input
              type="text"
              required
              value={phoneNo}
              onChange={(e) => setPhoneNo(e.target.value)}
              placeholder="ဖုန်းနံပါတ်"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
            />
          </div>

          {isRegister && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">အမည် (Username)</label>
                <input
                  type="text"
                  required
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder="အမည်"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">အကောင့်အမျိုးအစား (Role)</label>
                <select
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                >
                  <option value="ADMIN">ADMIN (ဆိုင်ရှင် / Main Admin)</option>
                  <option value="MANAGER">MANAGER (ဆိုင်ခွဲ Manager)</option>
                  <option value="CASHIER">CASHIER (Cashier)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">ဆိုင်အမည် (Business Name)</label>
                <input
                  type="text"
                  value={regBusinessName}
                  onChange={(e) => setRegBusinessName(e.target.value)}
                  placeholder="ဆိုင်အမည်"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">လုပ်ငန်းအမျိုးအစား</label>
                  <input
                    type="text"
                    value={regBusinessType}
                    onChange={(e) => setRegBusinessType(e.target.value)}
                    placeholder="လုပ်ငန်းအမျိုးအစား"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">လိပ်စာ</label>
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    placeholder="လိပ်စာ"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">စကားဝှက် (Password)</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                aria-label="Toggle Password Visibility"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold transition"
          >
            {loading
              ? 'လုပ်ဆောင်နေပါသည်...'
              : isRegister
                ? 'Register လုပ်မည်'
                : 'Login ဝင်မည်'}
          </button>
        </form>
      </div>
    </div>
  );
};
