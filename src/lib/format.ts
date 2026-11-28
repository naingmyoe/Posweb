import type {
  MasterStoreName,
  OrderRecord,
  Product,
  UnitOption,
  VoucherItemRecord,
} from '../types';

export function normalizePaymentLabel(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'cash') return 'Cash';
  if (lower === 'credit') return 'Credit';
  return trimmed;
}

export function isProtectedPaymentMethod(raw: unknown): boolean {
  const lower = String(raw ?? '').trim().toLowerCase();
  return lower === 'cash' || lower === 'credit';
}

export function buildUniquePaymentOptions(sources: Array<unknown>, ensureDefaults = true): string[] {
  const map = new Map<string, string>();
  for (const src of sources) {
    const norm = normalizePaymentLabel(src);
    if (!norm) continue;
    const key = norm.toLowerCase();
    if (!map.has(key)) {
      map.set(key, norm);
    }
  }
  if (ensureDefaults) {
    if (!map.has('cash')) {
      const entries = Array.from(map.entries());
      map.clear();
      map.set('cash', 'Cash');
      for (const [k, v] of entries) map.set(k, v);
    }
    if (!map.has('credit')) {
      map.set('credit', 'Credit');
    }
  }
  return Array.from(map.values());
}

export function getCurrencySymbol(): string {
  try {
    const val = localStorage.getItem('unpos_currency');
    return val && val.trim() ? val.trim() : 'Ks';
  } catch {
    return 'Ks';
  }
}

export function setCurrencySymbol(symbol: string): string {
  const clean = String(symbol || '').trim() || 'Ks';
  localStorage.setItem('unpos_currency', clean);
  return clean;
}

export function fmtMoney(val: unknown): string {
  const num = Number(val) || 0;
  return `${Math.round(num).toLocaleString('en-US')} ${getCurrencySymbol()}`;
}

export function fmtNum(val: unknown): string {
  const num = Number(val) || 0;
  return num.toLocaleString('en-US');
}

export function dateKeyFromMs(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function monthKeyFromMs(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatDateTimeDisplay(ts: number): string {
  const d = new Date(Number(ts) || Date.now());
  return `${dateKeyFromMs(d.getTime())} ${d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })}`;
}

export function normalizeExpiryMillis(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '' || raw === 0) return 0;
  if (typeof raw === 'number') return raw > 0 ? raw : 0;
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) {
    const num = Number(s);
    return num > 0 ? num : 0;
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatExpiryInput(raw: unknown): string {
  const ms = normalizeExpiryMillis(raw);
  if (!ms) {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return '';
  }
  return dateKeyFromMs(ms);
}

export function getExpiryStatus(productOrExpiry: Product | number | string): {
  status: 'none' | 'expired' | 'soon' | 'ok';
  daysLeft: number | null;
  label: string;
} {
  const raw =
    typeof productOrExpiry === 'object' && productOrExpiry !== null
      ? productOrExpiry.expireDate
      : productOrExpiry;
  const alertDays =
    typeof productOrExpiry === 'object' && productOrExpiry !== null
      ? Math.max(0, Number(productOrExpiry.expireAlertDays) || 30)
      : 30;
  const ms = normalizeExpiryMillis(raw);
  if (!ms) return { status: 'none', daysLeft: null, label: '' };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(ms);
  exp.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) {
    return { status: 'expired', daysLeft: diffDays, label: `သက်တမ်းကုန် (${dateKeyFromMs(ms)})` };
  }
  if (diffDays <= alertDays) {
    return { status: 'soon', daysLeft: diffDays, label: `${diffDays} ရက်ကျန် (${dateKeyFromMs(ms)})` };
  }
  return { status: 'ok', daysLeft: diffDays, label: dateKeyFromMs(ms) };
}

export function isLowStockProduct(p: Product): boolean {
  if (p.trackStock === false) return false;
  const stock = Number(p.quantity) || 0;
  const alert = Number(p.alertQuantity) || 0;
  return alert > 0 && stock <= alert;
}

export function isExpiringOrExpiredProduct(p: Product): boolean {
  const st = getExpiryStatus(p);
  return st.status === 'expired' || st.status === 'soon';
}

export function getProductUnitOptions(product: Product): UnitOption[] {
  const baseUnit = String(product?.unit || 'Pc').trim() || 'Pc';
  const baseSell = Number(product?.sellingPrice) || 0;
  const baseBuy = Number(product?.purchasePrice) || 0;

  const list: UnitOption[] = [
    {
      unitName: baseUnit,
      conversionFactor: 1,
      sellingPrice: baseSell,
      purchasePrice: baseBuy,
    },
  ];

  const rawTiers = Array.isArray(product?.unitPrices) ? product.unitPrices : [];
  for (const t of rawTiers) {
    const uName = String(t?.unitName || '').trim();
    const factor = Math.max(1, parseInt(String(t?.conversionFactor || 1), 10) || 1);
    if (!uName || factor <= 1) continue;
    list.push({
      unitName: uName,
      conversionFactor: factor,
      sellingPrice: Number(t?.sellingPrice) || baseSell * factor,
      purchasePrice: Number(t?.purchasePrice) || baseBuy * factor,
    });
  }
  return list;
}

export function extractOrderItemsSafe(order: Partial<OrderRecord> | null | undefined): VoucherItemRecord[] {
  if (!order) return [];
  const raw = Array.isArray(order.items) ? order.items : [];
  return raw.map((it) => {
    const qty = Number(it.quantity) || 1;
    const sell = Number(it.sellingPrice) || 0;
    const buy = Number(it.purchasePrice) || 0;
    const total = Number(it.lineTotal) || qty * (order.voucher?.isPurchase ? buy : sell);
    return {
      productId: Number(it.productId) || 0,
      productName: String(it.productName || 'Item'),
      quantity: qty,
      purchasePrice: buy,
      sellingPrice: sell,
      lineTotal: total,
      unitName: String(it.unitName || ''),
      conversionFactor: Math.max(1, Number(it.conversionFactor) || 1),
    };
  });
}

export const MASTER_CONFIGS: Record<
  MasterStoreName,
  {
    title: string;
    subtitle: string;
    itemLabel: string;
    hasPhone: boolean;
    hasAddress: boolean;
    hasNote: boolean;
    placeholder: string;
  }
> = {
  groups: {
    title: 'အုပ်စုများ (Groups)',
    subtitle: 'ကုန်ပစ္စည်း အမျိုးအစား/အုပ်စုများ စီမံရန်',
    itemLabel: 'အုပ်စုအမည်',
    hasPhone: false,
    hasAddress: false,
    hasNote: false,
    placeholder: 'ဥပမာ - အချိုရည် / ဆေးဝါး / အဝတ်အထည်',
  },
  units: {
    title: 'ယူနစ်များ (Units)',
    subtitle: 'Pc, Box, Pack, Bottle စသည့် ယူနစ်များ',
    itemLabel: 'ယူနစ်အမည်',
    hasPhone: false,
    hasAddress: false,
    hasNote: false,
    placeholder: 'ဥပမာ - Pc / Box / Pack / Dozen',
  },
  payments: {
    title: 'ငွေပေးချေမှုနည်းလမ်း (Payment Methods)',
    subtitle: 'CASH, KBZ Pay, Wave Pay, AYA Pay စသည်များ',
    itemLabel: 'ငွေပေးချေမှုအမည်',
    hasPhone: false,
    hasAddress: false,
    hasNote: false,
    placeholder: 'ဥပမာ - CASH / KBZ Pay / Wave Pay',
  },
  customers: {
    title: 'ဖောက်သည်များ (Customers)',
    subtitle: 'ဖောက်သည်စာရင်းနှင့် ဆက်သွယ်ရန် ဖုန်းနံပါတ်များ',
    itemLabel: 'ဖောက်သည်အမည်',
    hasPhone: true,
    hasAddress: true,
    hasNote: true,
    placeholder: 'ဖောက်သည်အမည်',
  },
  suppliers: {
    title: 'ပေးသွင်းသူများ (Suppliers)',
    subtitle: 'ကုန်ပစ္စည်း ပေးသွင်းသူ/ဒိုင်စာရင်းများ',
    itemLabel: 'ပေးသွင်းသူအမည်',
    hasPhone: true,
    hasAddress: true,
    hasNote: true,
    placeholder: 'ပေးသွင်းသူ / ကုမ္ပဏီအမည်',
  },
  branches: {
    title: 'ဆိုင်ခွဲစာရင်း (Branches)',
    subtitle: 'ဆိုင်ခွဲမှတ်တမ်းများ',
    itemLabel: 'ဆိုင်ခွဲအမည်',
    hasPhone: true,
    hasAddress: true,
    hasNote: false,
    placeholder: 'ဆိုင်ခွဲအမည်',
  },
};

export function triggerFileDownload(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const esc = (v: string | number | boolean | null | undefined) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const lines = [headers.map(esc).join(',')];
  rows.forEach((r) => lines.push(r.map(esc).join(',')));
  return '\uFEFF' + lines.join('\n');
}
