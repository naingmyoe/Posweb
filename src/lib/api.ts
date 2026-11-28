import { IDB_STORES, idbClear, idbDelete, idbGet, idbPut } from './idb';
import type { BranchAnalyticsPayload, StaffAccount, UserRole, UserSession } from '../types';

export type GatewayOp =
  | 'a01'
  | 'a02'
  | 'a03'
  | 'a04'
  | 'b01'
  | 'f01'
  | 'f02'
  | 'f03'
  | 'f04'
  | 'f05'
  | 'f06'
  | 'f07'
  | 's01'
  | 's02'
  | 's03'
  | 's04'
  | 's05'
  | 's06'
  | 's07'
  | 's08'
  | 's09'
  | 's10'
  | 's11'
  | 's12'
  | 's13'
  | 's14'
  | 's15'
  | 's16'
  | 's17'
  | 's18'
  | 's19'
  | 's20'
  | 's21'
  | 's22';

let inMemorySession: UserSession | null = null;

export function getDeviceId(): string {
  let devId = '';
  try {
    devId = localStorage.getItem('un_web_device_id') || localStorage.getItem('unpos_device_id') || '';
    if (!devId) {
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
          : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      devId = `web_${rand}`;
    }
    localStorage.setItem('un_web_device_id', devId);
    localStorage.setItem('unpos_device_id', devId);
  } catch {
    devId = 'web_fallback';
  }
  return devId;
}

export function getWebDeviceModel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android/i.test(ua)) return 'Android Web';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Web';
  if (/Windows/i.test(ua)) return 'Windows Web';
  if (/Mac/i.test(ua)) return 'Mac Web';
  return 'Web Browser';
}

function canonicalSessionPayload(s: UserSession): string {
  return [
    String(s.authToken || ''),
    String(s.phoneNo || ''),
    String(s.role || 'ADMIN').toUpperCase(),
    String(s.adminPhone || ''),
    String(s.status || 'on'),
    String(s.expiresAt || 0),
    String(s.deviceId || ''),
  ].join('|');
}

async function getOrCreateHmacKey(createIfMissing: boolean): Promise<CryptoKey | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const stored = await idbGet<{ key: string; value: CryptoKey }>('meta', 'session_hmac_key');
    if (stored?.value) return stored.value;
    if (!createIfMissing) return null;
    const generated = await crypto.subtle.generateKey(
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
    await idbPut('meta', { key: 'session_hmac_key', value: generated });
    return generated;
  } catch {
    return null;
  }
}

async function signSessionPayload(s: UserSession): Promise<string> {
  const key = await getOrCreateHmacKey(true);
  if (!key || typeof TextEncoder === 'undefined') return '';
  try {
    const data = new TextEncoder().encode(canonicalSessionPayload(s));
    const sigBuf = await crypto.subtle.sign('HMAC', key, data);
    const bytes = new Uint8Array(sigBuf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  } catch {
    return '';
  }
}

async function verifySessionSignature(s: UserSession, sig?: string): Promise<boolean> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return true;
  if (!sig) return false;
  const key = await getOrCreateHmacKey(false);
  if (!key || typeof TextEncoder === 'undefined') return false;
  try {
    const bin = atob(sig);
    const sigBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) sigBytes[i] = bin.charCodeAt(i);
    const data = new TextEncoder().encode(canonicalSessionPayload(s));
    return await crypto.subtle.verify('HMAC', key, sigBytes, data);
  } catch {
    return false;
  }
}

export async function clearAllLocalData(): Promise<void> {
  inMemorySession = null;
  try {
    await Promise.all(IDB_STORES.map((store) => idbClear(store).catch(() => {})));
  } catch {
    // ignore idb errors
  }
  try {
    const keysToRemove = [
      'unpos_session_backup',
      'unpos_api_base',
      'unpos_active_page',
      'unpos_open_nav_sections',
      'unpos_pos_view_mode',
      'unpos_product_view_mode',
    ];
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export async function getSavedSession(): Promise<UserSession | null> {
  if (inMemorySession?.authToken && inMemorySession?.phoneNo) {
    return inMemorySession;
  }
  // Remove any legacy insecure localStorage token copy
  try {
    localStorage.removeItem('unpos_session_backup');
  } catch {
    // ignore
  }
  try {
    const rec = await idbGet<{ key: string; value: UserSession; sig?: string }>('meta', 'session');
    if (rec?.value?.authToken && rec?.value?.phoneNo) {
      const valid = await verifySessionSignature(rec.value, rec.sig);
      if (!valid) {
        // Tampered or unsigned local session — wipe everything and require fresh login
        await clearAllLocalData();
        return null;
      }
      inMemorySession = rec.value;
      return rec.value;
    }
  } catch {
    // ignore idb error
  }
  return null;
}

export async function saveSession(sessionObj: UserSession): Promise<UserSession> {
  inMemorySession = sessionObj;
  try {
    localStorage.removeItem('unpos_session_backup');
  } catch {
    // ignore
  }
  try {
    const sig = await signSessionPayload(sessionObj);
    await idbPut('meta', { key: 'session', value: sessionObj, sig });
  } catch {
    // ignore
  }
  return sessionObj;
}

export async function clearSavedSession(): Promise<void> {
  inMemorySession = null;
  try {
    await idbDelete('meta', 'session');
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem('unpos_session_backup');
  } catch {
    // ignore
  }
}

const EXPLICIT_ACTIVE_STATUSES = new Set(['on', 'active', 'true', '1', 'ok']);
const EXPLICIT_DISABLED_STATUSES = new Set([
  'off',
  'disabled',
  'suspended',
  'blocked',
  'expired',
  'inactive',
  'deleted',
  'banned',
  'false',
  '0',
]);

export function isSessionStatusActive(status: unknown): boolean {
  return EXPLICIT_ACTIVE_STATUSES.has(String(status ?? '').trim().toLowerCase());
}

export function isExplicitAccountDisabledStatus(status: unknown): boolean {
  return EXPLICIT_DISABLED_STATUSES.has(String(status ?? '').trim().toLowerCase());
}

export async function apiFetch<T = Record<string, unknown>>(
  op: GatewayOp,
  options: {
    payload?: Record<string, unknown>;
    query?: Record<string, string>;
    headers?: Record<string, string>;
  } = {},
  sessionOverride: UserSession | null = null,
  timeoutMs = 15000
): Promise<{ statusCode: number; data: T & { success?: boolean; message?: string; status?: string }; networkError: boolean }> {
  const sess = sessionOverride || (await getSavedSession());
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Device-Id': sess?.deviceId || getDeviceId(),
    ...(options.headers || {}),
  };
  if (sess?.authToken) {
    headers['Authorization'] = `Bearer ${sess.authToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('/api/_gw', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        op,
        payload: options.payload ?? {},
        query: options.query,
      }),
      signal: controller.signal,
    });
    let data = {} as T & { success?: boolean; message?: string; status?: string };
    let parseFailed = false;
    try {
      const text = await res.text();
      if (text) {
        data = JSON.parse(text) as T & { success?: boolean; message?: string; status?: string };
      }
    } catch {
      parseFailed = true;
    }
    if (parseFailed && !res.ok) {
      return {
        statusCode: res.status || 502,
        data: {
          success: false,
          message: 'Server response format error',
        } as T & { success?: boolean; message?: string; status?: string },
        networkError: false,
      };
    }
    return { statusCode: res.status, data, networkError: false };
  } catch (err: unknown) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      statusCode: 0,
      data: {
        success: false,
        message: isTimeout
          ? 'Server မှ အချိန်ကြာသည်အထိ အကြောင်းပြန်မှု မရပါ (Timeout)'
          : 'Server သို့ ချိတ်ဆက်၍ မရပါ',
      } as T & { success?: boolean; message?: string; status?: string },
      networkError: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

function normalizeUserSession(
  raw: Record<string, unknown>,
  fallback: Partial<UserSession> = {},
  deviceId = ''
): UserSession {
  const u = (raw?.user as Record<string, unknown>) || {};
  const roleStr = String(u.role || u.role_name || raw?.role || fallback.role || 'ADMIN').toUpperCase();
  const role: UserRole = roleStr === 'CASHIER' ? 'CASHIER' : roleStr === 'MANAGER' ? 'MANAGER' : 'ADMIN';
  const rawStatus = raw?.status ?? u.status ?? fallback.status ?? 'on';
  const normalizedStatus = isSessionStatusActive(rawStatus)
    ? 'on'
    : String(rawStatus || 'on').trim().toLowerCase();
  return {
    authToken: String(raw?.authToken || fallback.authToken || ''),
    phoneNo: String(u.phoneNo || u.phone_no || raw?.phoneNo || fallback.phoneNo || '').trim(),
    username: String(u.username || raw?.username || fallback.username || 'User'),
    businessName: String(u.businessName ?? u.business_name ?? raw?.businessName ?? fallback.businessName ?? ''),
    businessType: String(u.businessType ?? u.business_type ?? raw?.businessType ?? fallback.businessType ?? ''),
    address: String(u.address ?? raw?.address ?? fallback.address ?? ''),
    role,
    status: normalizedStatus,
    joinCode: String(u.joinCode ?? u.join_code ?? raw?.joinCode ?? fallback.joinCode ?? ''),
    adminPhone: String(u.adminPhone ?? u.admin_phone ?? raw?.adminPhone ?? fallback.adminPhone ?? ''),
    expiresAt: Number(raw?.expiresAt ?? u.expiresAt ?? u.expires_at ?? fallback.expiresAt ?? 0) || 0,
    daysLeft: Number(raw?.daysLeft ?? u.daysLeft ?? fallback.daysLeft ?? 0) || 0,
    maxDevices: Number(raw?.maxDevices ?? u.maxDevices ?? u.max_devices ?? fallback.maxDevices ?? 5) || 5,
    deviceId: deviceId || fallback.deviceId || getDeviceId(),
    updatedAt: Date.now(),
  };
}

export async function loginUser({
  phoneNo,
  password,
}: {
  phoneNo: string;
  password: string;
}): Promise<{
  ok: boolean;
  status?: string;
  message?: string;
  joinCode?: string;
  session?: UserSession;
}> {
  const deviceId = getDeviceId();
  const phoneModel = getWebDeviceModel();

  const { statusCode, data, networkError } = await apiFetch<Record<string, unknown>>(
    'a01',
    {
      payload: {
        phoneNo: String(phoneNo || '').trim(),
        password: String(password || ''),
        deviceId,
        phoneModel,
      },
    },
    null
  );

  if (networkError) {
    return { ok: false, status: 'offline', message: data.message };
  }

  if (statusCode === 200 && data.success && data.authToken && data.user) {
    const sessData = normalizeUserSession(data, {}, deviceId);
    await clearAllLocalData();
    await saveSession(sessData);
    return { ok: true, session: sessData };
  }

  const rawUser = data.user as Record<string, unknown> | undefined;
  return {
    ok: false,
    status: String(data.status || 'error'),
    message: String(data.message || 'Login မအောင်မြင်ပါ'),
    joinCode: String(rawUser?.joinCode || rawUser?.join_code || data.joinCode || ''),
  };
}

export async function registerUser({
  phoneNo,
  username,
  businessName,
  businessType,
  address,
  role,
  password,
}: {
  phoneNo: string;
  username: string;
  businessName: string;
  businessType: string;
  address: string;
  role: UserRole;
  password: string;
}): Promise<{
  ok: boolean;
  status?: string;
  message: string;
  session?: UserSession;
}> {
  const deviceId = getDeviceId();
  const phoneModel = getWebDeviceModel();
  const finalRole: UserRole = ['ADMIN', 'MANAGER', 'CASHIER'].includes(role) ? role : 'ADMIN';

  const { statusCode, data, networkError } = await apiFetch<Record<string, unknown>>(
    'a02',
    {
      payload: {
        phoneNo: String(phoneNo || '').trim(),
        username: String(username || '').trim(),
        businessName: String(businessName || '').trim(),
        businessType: String(businessType || '').trim(),
        address: String(address || '').trim(),
        role: finalRole,
        password: String(password || ''),
        deviceId,
        phoneModel,
      },
    },
    null
  );

  if (networkError) {
    return { ok: false, status: 'offline', message: String(data.message || 'Offline') };
  }

  if (statusCode === 200 && data.success) {
    const sessData = normalizeUserSession(
      data,
      {
        phoneNo: String(phoneNo || '').trim(),
        username: String(username || '').trim(),
        businessName: String(businessName || '').trim(),
        businessType: String(businessType || '').trim(),
        address: String(address || '').trim(),
        role: finalRole,
      },
      deviceId
    );
    if (isSessionStatusActive(sessData.status) && sessData.authToken) {
      await clearAllLocalData();
      await saveSession(sessData);
    }
    return {
      ok: true,
      status: sessData.status,
      message: String(data.message || 'Register အောင်မြင်ပါသည်'),
      session: sessData,
    };
  }

  return {
    ok: false,
    status: String(data.status || 'error'),
    message: String(data.message || 'Register မအောင်မြင်ပါ'),
  };
}

export async function checkRemoteAccountStatus(sess: UserSession | null): Promise<{
  ok: boolean;
  offline?: boolean;
  status?: string;
  message?: string;
  session?: UserSession;
}> {
  if (!sess?.phoneNo) {
    return { ok: false, status: 'not_found', message: 'Session မရှိပါ' };
  }
  const localActive = isSessionStatusActive(sess.status);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: localActive, offline: true, session: sess };
  }

  const { statusCode, data, networkError } = await apiFetch<Record<string, unknown>>(
    'a03',
    {
      payload: {
        phoneNo: sess.phoneNo,
        deviceId: sess.deviceId || getDeviceId(),
        phoneModel: getWebDeviceModel(),
      },
    },
    sess
  );

  // Treat network failures, proxy/upstream 5xx, rate-limit (429), and unparseable proxy error pages
  // as temporary connectivity/server issues rather than account suspension.
  if (
    networkError ||
    statusCode === 0 ||
    statusCode === 429 ||
    statusCode >= 500 ||
    data.message === 'Server response format error'
  ) {
    return { ok: localActive, offline: true, session: sess, message: data.message };
  }

  const rawUser = data.user as Record<string, unknown> | undefined;
  const rawResponseStatus = data.status ?? rawUser?.status;
  const rawStatusLower = String(rawResponseStatus ?? '').trim().toLowerCase();

  if (statusCode === 401 || statusCode === 403 || statusCode === 404 || rawStatusLower === 'not_found') {
    await clearAllLocalData();
    return {
      ok: false,
      status: String(rawResponseStatus || 'not_found'),
      message: String(data.message || 'အကောင့် Session သက်တမ်းကုန်ဆုံးသွားပါသည် သို့မဟုတ် မရှိတော့ပါ'),
    };
  }

  const updated = normalizeUserSession(data, sess, sess.deviceId);

  if (isExplicitAccountDisabledStatus(rawResponseStatus)) {
    await saveSession(updated);
    return {
      ok: false,
      status: updated.status || 'off',
      message: String(data.message || 'အကောင့် ခေတ္တပိတ်ထားပါသည် / သက်တမ်းကုန်ဆုံးပါသည်'),
      session: updated,
    };
  }

  if (statusCode === 200 && data.success) {
    await saveSession(updated);
    return { ok: true, session: updated };
  }

  // Non-authoritative failure (e.g. transient 200 { success: false } or 4xx glitch without disabled status):
  // keep local session active instead of unexpectedly logging the user out.
  return {
    ok: localActive,
    offline: true,
    session: sess,
    message: data.message,
  };
}

export async function changeUserPassword(
  sess: UserSession,
  oldPassword: string,
  newPassword: string
): Promise<{ ok: boolean; message: string }> {
  const { statusCode, data } = await apiFetch(
    'a04',
    {
      payload: {
        phoneNo: sess?.phoneNo,
        oldPassword,
        newPassword,
      },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, message: String(data.message || '') };
}

export async function joinCashierByCode(joinCode: string, adminPhone: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch<{ cashier?: StaffAccount }>(
    'f01',
    {
      payload: { joinCode: String(joinCode || '').trim(), adminPhone },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, data };
}

export async function joinManagerByCode(joinCode: string, adminPhone: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch<{ manager?: StaffAccount }>(
    'f02',
    {
      payload: { joinCode: String(joinCode || '').trim(), adminPhone },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, data };
}

export async function fetchLinkedCashiers(phoneNo: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch<{ cashiers?: StaffAccount[] }>(
    'f03',
    { query: { phoneNo: phoneNo || '' } },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, cashiers: data.cashiers || [], data };
}

export async function fetchLinkedManagers(phoneNo: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch<{ managers?: StaffAccount[] }>(
    'f04',
    { query: { phoneNo: phoneNo || '' } },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, managers: data.managers || [], data };
}

export async function toggleManagerStatusApi(
  adminPhone: string,
  managerPhone: string,
  newStatus: 'on' | 'off',
  sess: UserSession
) {
  const { statusCode, data } = await apiFetch(
    'f05',
    {
      payload: { adminPhone, managerPhone, newStatus },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, data };
}

export async function removeManagerApi(adminPhone: string, managerPhone: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch(
    'f06',
    {
      payload: { adminPhone, managerPhone },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, data };
}

export async function removeCashierApi(adminPhone: string, cashierPhone: string, sess: UserSession) {
  const { statusCode, data } = await apiFetch(
    'f07',
    {
      payload: { adminPhone, cashierPhone },
    },
    sess
  );
  return { ok: statusCode === 200 && !!data.success, data };
}

export async function fetchBranchesDataApi(
  adminPhone: string,
  managerPhone = 'ALL',
  sess?: UserSession
): Promise<{ ok: boolean; data: BranchAnalyticsPayload & { success?: boolean; message?: string } }> {
  const { statusCode, data } = await apiFetch<BranchAnalyticsPayload>(
    'b01',
    {
      payload: { adminPhone, managerPhone },
    },
    sess || null,
    25000
  );
  return { ok: statusCode === 200 && !!data.success, data };
}
